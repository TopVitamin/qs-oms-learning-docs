/**
 * 强盛科技全渠道OMS中台 - 履约发货单三轨与门店O2O熔断重派无头引擎
 * 零 React / Zustand 依赖，涵盖大仓WMS、门店O2O接单/自提/拒单超时熔断重派大仓、虚拟卡券发码
 */

import type {
  DocumentRef,
  FulfillmentOrder,
  LogisticsPackage,
  OmsAction,
  OmsStoreState,
  SalesOrder,
  SalesVoucher,
  StoreRejectReasonCode,
  StoreRejectRecord,
} from '@/types';
import {
  appendAlert,
  appendApiLog,
  appendAuditLog,
  appendJourneyEvent,
  EngineOutcome,
  failResult,
  findCarrier,
  findDefectiveLogicalWarehouse,
  findGoodLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  findStoreOutletByWarehouse,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
  toBizDateStamp,
} from './helpers';
import {
  allocateSnsForOutbound,
  applyInventoryEvent,
  deductFefoBatches,
} from './inventoryEngine';
import {
  evaluateInvoiceDelayRule,
  matchLogisticsCarrier,
  runSourcingEngine,
  type SourcingResult,
} from './strategyEngine';
import { createReceivableBillForOrder } from './financeEngine';

const STORE_REJECT_REASON_LABELS: Record<StoreRejectReasonCode, string> = {
  OUT_OF_STOCK: '门店实物缺货拒单',
  CAPACITY_FULL: '门店客流高峰产能满拒单',
  DAMAGED_DISPLAY: '门店仅剩展机无法发货',
  ACCEPT_TIMEOUT: '超过15分钟接单SLA超时熔断',
};

function generateWaybillNo(state: OmsStoreState, carrierCode: string, ts: string): string {
  const seq = (state.meta.sequenceCounters.WB ?? 10000) + 1;
  state.meta.sequenceCounters.WB = seq;
  const stamp = toBizDateStamp(ts).slice(2);
  const prefix =
    carrierCode === 'SF'
      ? 'SF16'
      : carrierCode === 'JD_LOGISTICS'
        ? 'JDVA'
        : carrierCode === 'ZTO'
          ? 'ZTO7'
          : carrierCode === 'DADA_O2O'
            ? 'DADA'
            : 'QS00';
  return `${prefix}${stamp}${String(seq).padStart(6, '0')}`;
}

function estimateItemsWeightGrams(
  state: OmsStoreState,
  items: Array<{ baseMaterialCode: string; qty: number }>,
): number {
  let total = 0;
  for (const it of items) {
    const mat = findMaterial(state, it.baseMaterialCode);
    total += (mat?.weightGrams ?? 300) * it.qty;
  }
  return Math.max(150, total);
}

function estimateFreightCents(
  state: OmsStoreState,
  carrierCode: string,
  weightGrams: number,
): number {
  const carrier = findCarrier(state, carrierCode);
  const base = carrier?.baseFreightCents ?? 1200;
  const extraKg = carrier?.extraKgFreightCents ?? 400;
  const kg = Math.ceil(weightGrams / 1000);
  return base + Math.max(0, kg - 1) * extraKg;
}

/** 根据寻仓分配结果原子创建履约单（并锁定对应逻辑仓预占库存） */
export function createFulfillmentsFromSourcing(
  draft: OmsStoreState,
  order: SalesOrder,
  sourcing: SourcingResult,
  preferredCarrierCode?: string,
  operator = 'SYSTEM_ENGINE',
  options?: {
    alreadyReservedLogicalWhId?: string;
    deferDispatch?: boolean;
    allowNegativeStock?: boolean;
  },
): { ok: boolean; code: string; message: string; fulfillments: FulfillmentOrder[] } {
  const ts = nowIso();
  const created: FulfillmentOrder[] = [];

  // 预检聚合：按 (logicalWarehouseId, baseMaterialCode) 校验跨多行合计可用量，防止半提交残留预占
  if (!options?.allowNegativeStock) {
    const requiredByWhMat = new Map<string, { lwId: string; code: string; qty: number }>();
    for (const group of sourcing.allocations) {
      if (group.fulfillmentNodeType === 'VIRTUAL') continue;
      if (
        options?.alreadyReservedLogicalWhId &&
        options.alreadyReservedLogicalWhId === group.logicalWarehouseId
      ) {
        continue;
      }
      for (const line of group.lines) {
        const key = `${group.logicalWarehouseId}::${line.baseMaterialCode}`;
        const prev = requiredByWhMat.get(key) ?? {
          lwId: group.logicalWarehouseId,
          code: line.baseMaterialCode,
          qty: 0,
        };
        prev.qty += line.qty;
        requiredByWhMat.set(key, prev);
      }
    }
    for (const req of requiredByWhMat.values()) {
      const inv = draft.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === req.lwId && li.baseMaterialCode === req.code,
      );
      const avail = inv?.availableQty ?? 0;
      if (avail < req.qty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_AVAILABLE_STOCK',
          message: `逻辑仓 ${req.lwId} 物料 ${req.code} 可用库存(${avail})不足以满足本单合计需求(${req.qty})，已整单回滚预占`,
          fulfillments: [],
        };
      }
    }
  }

  for (const group of sourcing.allocations) {
    const foId = nextEntityId(draft, 'FO');
    const foNo = nextSequenceNo(draft, 'FO', ts);
    const foRef: DocumentRef = {
      docType: 'FULFILLMENT',
      docId: foId,
      docNo: foNo,
      label: group.fulfillmentNodeType === 'STORE_O2O' ? '门店履约单' : '履约发货单',
    };

    // 1. 实物单据预占目标逻辑仓（虚拟卡券无需库存预占）
    if (group.fulfillmentNodeType !== 'VIRTUAL') {
      for (const line of group.lines) {
        if (
          options?.alreadyReservedLogicalWhId &&
          options.alreadyReservedLogicalWhId === group.logicalWarehouseId
        ) {
          // 已预占过同逻辑仓，跳过重复锁库
        } else {
          const invRes = applyInventoryEvent(draft, {
            eventType: 'ORDER_RESERVE',
            logicalWarehouseId: group.logicalWarehouseId,
            baseMaterialCode: line.baseMaterialCode,
            qty: line.qty,
            refDoc: foRef,
            operator,
            remark: `销售订单 ${order.orderNo} 寻仓预占`,
            allowNegativeStock: options?.allowNegativeStock,
          });
          if (!invRes.ok) {
            return { ok: false, code: invRes.code, message: invRes.message, fulfillments: [] };
          }
        }
        const origLine = order.items.find((i) => i.lineId === line.lineId);
        if (origLine) {
          origLine.assignedLogicalWarehouseId = group.logicalWarehouseId;
        }
      }
    }

    // 2. 匹配承运商
    const carrierMatch =
      preferredCarrierCode && group.fulfillmentNodeType === 'WAREHOUSE'
        ? { carrierCode: preferredCarrierCode, serviceType: 'MATCHED', reason: '沿用管线物流匹配' }
        : matchLogisticsCarrier(
            order,
            group.physicalWarehouseId,
            group.fulfillmentNodeType,
            draft,
          );

    const estWeight = estimateItemsWeightGrams(draft, group.lines);

    // 3. 按三轨确定履约初始态
    let status: FulfillmentOrder['status'] = 'CREATED';
    let deliveryMode: FulfillmentOrder['deliveryMode'] = 'EXPRESS';
    let storeAcceptDeadlineAt: string | undefined;
    let virtualVoucherCode: string | undefined;
    let dispatchedAt: string | undefined;
    let shippedAt: string | undefined;
    let wmsSyncStatus: FulfillmentOrder['wmsSyncStatus'] = 'NOT_SENT';

    if (group.fulfillmentNodeType === 'VIRTUAL') {
      deliveryMode = 'VIRTUAL_CODE';
      const vSeq = (draft.meta.sequenceCounters.VCODE ?? 5000) + 1;
      draft.meta.sequenceCounters.VCODE = vSeq;
      virtualVoucherCode = `QS-CARE-${toBizDateStamp(ts).slice(2)}-${String(vSeq).padStart(4, '0')}`;
      status = 'SHIPPED';
      dispatchedAt = ts;
      shippedAt = ts;
      wmsSyncStatus = 'CALLBACK_OK';
      for (const line of group.lines) {
        const origLine = order.items.find((i) => i.lineId === line.lineId);
        if (origLine) origLine.shippedQty = origLine.qty;
      }
    } else if (group.fulfillmentNodeType === 'STORE_O2O') {
      deliveryMode = order.orderType === 'O2O_PICKUP' ? 'STORE_PICKUP' : 'INTRA_CITY';
      const outlet = findStoreOutletByWarehouse(draft, group.physicalWarehouseId);
      const slaMin =
        outlet?.acceptSlaMinutes ?? draft.ops.settings.defaultStoreAcceptSlaMinutes ?? 15;
      status = options?.deferDispatch ? 'CREATED' : 'STORE_PENDING_ACCEPT';
      dispatchedAt = options?.deferDispatch ? undefined : ts;
      storeAcceptDeadlineAt = new Date(Date.now() + slaMin * 60_000).toISOString();
      wmsSyncStatus = 'SENT';
    } else {
      deliveryMode = 'EXPRESS';
      status = options?.deferDispatch ? 'CREATED' : 'DISPATCHED_WMS';
      dispatchedAt = options?.deferDispatch ? undefined : ts;
      wmsSyncStatus = options?.deferDispatch ? 'NOT_SENT' : 'SENT';
    }

    const fo: FulfillmentOrder = {
      id: foId,
      fulfillmentNo: foNo,
      orderId: order.id,
      orderNo: order.orderNo,
      shopId: order.shopId,
      fulfillmentNodeType: group.fulfillmentNodeType,
      deliveryMode,
      physicalWarehouseId: group.physicalWarehouseId,
      logicalWarehouseId: group.logicalWarehouseId,
      carrierCode: carrierMatch.carrierCode,
      status,
      wmsSyncStatus,
      estimatedWeightGrams: estWeight,
      items: group.lines.map((l) => ({
        lineId: l.lineId,
        baseMaterialCode: l.baseMaterialCode,
        materialName: l.materialName,
        qty: l.qty,
        shippedQty: group.fulfillmentNodeType === 'VIRTUAL' ? l.qty : 0,
        assignedSns: [],
      })),
      storeAcceptDeadlineAt,
      virtualVoucherCode,
      dispatchedAt,
      shippedAt,
      createdAt: ts,
    };

    foRef.statusText = fo.status;
    draft.orders.fulfillments.unshift(fo);
    if (!order.fulfillmentIds.includes(fo.id)) {
      order.fulfillmentIds.push(fo.id);
    }
    created.push(fo);

    if (group.fulfillmentNodeType === 'WAREHOUSE' && status === 'DISPATCHED_WMS') {
      appendApiLog(draft, {
        channelGroup: 'WMS',
        direction: 'OUTBOUND',
        interfaceName: 'WMS_DISPATCH',
        refDocNo: fo.fulfillmentNo,
        refDoc: foRef,
        status: 'SUCCESS',
        payloadSummary: `下发大仓出库指令至 ${group.warehouseName}，承运商 ${fo.carrierCode}，共 ${fo.items.reduce((s, i) => s + i.qty, 0)} 件`,
        createdAt: ts,
      });
    }

    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'WAREHOUSE_ROUTE',
      title: `寻仓分配至 ${group.warehouseName}（${fo.fulfillmentNo}）`,
      detail: `${group.scoreReason}；承运商：${fo.carrierCode}`,
      status: 'SUCCESS',
      linkedDocs: [foRef],
      operator,
      timestamp: ts,
    });

    if (group.fulfillmentNodeType === 'VIRTUAL') {
      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `虚拟延保卡自动发码完成（${virtualVoucherCode}）`,
        detail: `电子卡券已通过虚拟轨直发并回传平台`,
        status: 'SUCCESS',
        linkedDocs: [foRef],
        operator,
        timestamp: ts,
      });
    }
  }

  return { ok: true, code: 'OK', message: `已创建 ${created.length} 张履约发货单`, fulfillments: created };
}

/** 执行大仓 WMS / 门店出库回传（含 SN 绑定、FEFO 扣减、包裹轨迹、AR 应收单与发票策略检查） */
export function executeWmsOutboundInternal(
  draft: OmsStoreState,
  fulfillment: FulfillmentOrder,
  options?: {
    waybillNo?: string;
    snCodes?: string[];
    operator?: string;
  },
): EngineOutcome<{ fulfillment: FulfillmentOrder; pkg?: LogisticsPackage }> {
  const ts = nowIso();
  const operator = options?.operator ?? 'WMS回传服务';

  const allowedStatuses: FulfillmentOrder['status'][] = [
    'CREATED',
    'DISPATCHED_WMS',
    'PICKING_PACKING',
    'LABEL_PRINTED',
    'STORE_ACCEPTED',
    'STORE_READY_PICKUP',
  ];
  if (!allowedStatuses.includes(fulfillment.status)) {
    return {
      state: draft,
      result: failResult(
        'INVALID_FULFILLMENT_STATUS_FOR_SHIP',
        `履约单 ${fulfillment.fulfillmentNo} 当前状态(${fulfillment.status})不可执行出库回传`,
      ),
    };
  }

  const order = draft.orders.salesOrders.find((o) => o.id === fulfillment.orderId);
  if (!order) {
    return {
      state: draft,
      result: failResult('ORDER_NOT_FOUND', `未找到关联销售订单 ${fulfillment.orderNo}`),
    };
  }

  const foRef: DocumentRef = {
    docType: 'FULFILLMENT',
    docId: fulfillment.id,
    docNo: fulfillment.fulfillmentNo,
    label: fulfillment.fulfillmentNodeType === 'STORE_O2O' ? '门店履约单' : '履约发货单',
    statusText: 'SHIPPED',
  };

  let snCursor = 0;
  const allAssignedSns: string[] = [];

  for (const item of fulfillment.items) {
    const mat = findMaterial(draft, item.baseMaterialCode);
    if (mat?.materialType === 'VIRTUAL_CARD') {
      item.shippedQty = item.qty;
      continue;
    }

    // 1. SN 唯一码严格校验与绑定
    let requestedLineSns: string[] | undefined;
    if (mat?.snManaged && options?.snCodes && options.snCodes.length > 0) {
      requestedLineSns = options.snCodes.slice(snCursor, snCursor + item.qty);
      snCursor += item.qty;
    }

    const snRes = allocateSnsForOutbound(draft, {
      physicalWarehouseId: fulfillment.physicalWarehouseId,
      logicalWarehouseId: fulfillment.logicalWarehouseId,
      baseMaterialCode: item.baseMaterialCode,
      qty: item.qty,
      orderId: order.id,
      fulfillmentId: fulfillment.id,
      requestedSns: requestedLineSns,
      refDoc: foRef,
      operator,
    });
    if (!snRes.ok) {
      return { state: draft, result: failResult(snRes.code, snRes.message) };
    }
    item.assignedSns = snRes.assignedSns;
    allAssignedSns.push(...snRes.assignedSns);

    // 2. FEFO 最早效期批次扣减（仅扣未过期有效批次，批次不足时阻断/告警）
    const hasActiveValidBatches =
      Boolean(mat?.batchManaged) &&
      draft.inventory.batches.some(
        (b) =>
          b.physicalWarehouseId === fulfillment.physicalWarehouseId &&
          b.logicalWarehouseId === fulfillment.logicalWarehouseId &&
          b.baseMaterialCode === item.baseMaterialCode &&
          b.qty > 0,
      );
    const fefoRes = deductFefoBatches(draft, {
      physicalWarehouseId: fulfillment.physicalWarehouseId,
      logicalWarehouseId: fulfillment.logicalWarehouseId,
      baseMaterialCode: item.baseMaterialCode,
      qty: item.qty,
      refDoc: foRef,
      operator,
    });
    if (mat?.batchManaged && hasActiveValidBatches && fefoRes.shortageQty > 0) {
      return {
        state: draft,
        result: failResult(
          'FEFO_VALID_BATCH_INSUFFICIENT',
          `物料 ${item.baseMaterialCode} 在 ${fulfillment.logicalWarehouseId} 未过期可用批次不足（尚缺 ${fefoRes.shortageQty} 件，已自动拦截过期批次出库）`,
        ),
      };
    }
    if (fefoRes.deductedBatches[0]) {
      item.assignedBatchNo = fefoRes.deductedBatches[0].batchNo;
    }

    // 3. 实物与预占同步实扣（availableQty 保持不变！）
    const invRes = applyInventoryEvent(draft, {
      eventType: 'SALE_OUTBOUND',
      logicalWarehouseId: fulfillment.logicalWarehouseId,
      baseMaterialCode: item.baseMaterialCode,
      qty: item.qty,
      refDoc: foRef,
      operator,
      remark: `履约单 ${fulfillment.fulfillmentNo} 称重扫描出库`,
    });
    if (!invRes.ok) {
      return { state: draft, result: failResult(invRes.code, invRes.message) };
    }

    item.shippedQty = item.qty;

    // 回写销售订单行
    const orderLine = order.items.find((l) => l.lineId === item.lineId);
    if (orderLine) {
      orderLine.shippedQty = Math.min(orderLine.qty, orderLine.shippedQty + item.qty);
      orderLine.assignedSns = Array.from(new Set([...orderLine.assignedSns, ...snRes.assignedSns]));
    }
  }

  // 4. 更新履约单状态与电子面单号
  const waybillNo =
    options?.waybillNo ||
    fulfillment.waybillNo ||
    generateWaybillNo(draft, fulfillment.carrierCode, ts);
  fulfillment.waybillNo = waybillNo;
  fulfillment.status = 'SHIPPED';
  fulfillment.shippedAt = ts;
  fulfillment.wmsSyncStatus = 'CALLBACK_OK';
  fulfillment.measuredWeightGrams =
    fulfillment.measuredWeightGrams ?? estimateItemsWeightGrams(draft, fulfillment.items);

  // 5. 生成物流包裹与 3 段仿真轨迹
  const wh = findPhysicalWarehouse(draft, fulfillment.physicalWarehouseId);
  const pkgId = nextEntityId(draft, 'PKG');
  const estFreight = estimateFreightCents(
    draft,
    fulfillment.carrierCode,
    fulfillment.measuredWeightGrams,
  );
  const isSelfPickup = fulfillment.deliveryMode === 'STORE_PICKUP';

  const pkg: LogisticsPackage = {
    id: pkgId,
    waybillNo,
    fulfillmentId: fulfillment.id,
    fulfillmentNo: fulfillment.fulfillmentNo,
    orderId: order.id,
    orderNo: order.orderNo,
    carrierCode: fulfillment.carrierCode,
    status: isSelfPickup ? 'SIGNED' : 'IN_TRANSIT',
    estimatedFreightCents: isSelfPickup ? 0 : estFreight,
    actualWeightGrams: fulfillment.measuredWeightGrams,
    lastUpdateAt: ts,
    traces: isSelfPickup
      ? [
          { time: ts, location: wh?.name ?? '体验店', description: '买家到店核销提货码，当面验收交付完成' },
        ]
      : [
          {
            time: new Date(Date.now() - 12 * 60_000).toISOString(),
            location: `${wh?.city ?? '上海市'} ${wh?.name ?? '中心仓'}`,
            description: `仓内复核打包完成并绑定SN（${allAssignedSns.length > 0 ? allAssignedSns.join(',') : '非SN配件'}）`,
          },
          {
            time: new Date(Date.now() - 5 * 60_000).toISOString(),
            location: `${wh?.city ?? '上海市'} 分拨中心`,
            description: `${fulfillment.carrierCode} 快递员已揽件，称重 ${(fulfillment.measuredWeightGrams / 1000).toFixed(2)}kg`,
          },
          {
            time: ts,
            location: `${wh?.city ?? '上海市'} 干线枢纽`,
            description: `快件已装车发往 ${order.receiverProvince}${order.receiverCity}`,
          },
        ],
  };
  draft.orders.packages.unshift(pkg);

  const pkgRef: DocumentRef = {
    docType: 'PACKAGE',
    docId: pkg.id,
    docNo: pkg.waybillNo,
    label: '物流包裹',
    statusText: pkg.status,
  };

  // 6. 生成销售出库凭证（按本履约单明细行分摊金额计算，杜绝多仓拆单重复记整单金额）
  const totalGoodQty = fulfillment.items.reduce((s, i) => s + i.qty, 0);
  const existingShippedVouchers = draft.orders.salesVouchers.filter(
    (v) => v.orderId === order.id && v.voucherType === 'SALES_OUTBOUND',
  );
  const isFirstShipmentVoucher = existingShippedVouchers.length === 0;

  let foStdGoodsCents = 0;
  let foApportionedGoodsCents = 0;
  for (const fi of fulfillment.items) {
    const orderLine = order.items.find((l) => l.lineId === fi.lineId);
    if (orderLine && orderLine.qty > 0) {
      const ratio = Math.min(1, fi.qty / orderLine.qty);
      foStdGoodsCents += Math.round(orderLine.unitStandardPriceCents * fi.qty);
      foApportionedGoodsCents += Math.round(orderLine.apportionedAmountCents * ratio);
    }
  }
  const foFreightCents = isFirstShipmentVoucher ? order.freightCents : 0;
  const foNetAmountCents = foApportionedGoodsCents + foFreightCents;
  const foGoodsAmountCents = Math.max(foStdGoodsCents, foApportionedGoodsCents);
  const foDiscountCents = Math.max(0, foGoodsAmountCents - foApportionedGoodsCents);

  const voucher: SalesVoucher = {
    id: nextEntityId(draft, 'SV'),
    voucherNo: nextSequenceNo(draft, 'SV', ts),
    voucherType: 'SALES_OUTBOUND',
    orderId: order.id,
    orderNo: order.orderNo,
    shopId: order.shopId,
    warehouseId: fulfillment.physicalWarehouseId,
    goodsAmountCents: foGoodsAmountCents,
    freightCents: foFreightCents,
    discountCents: foDiscountCents,
    netAmountCents: foNetAmountCents,
    goodQty: totalGoodQty,
    defectiveQty: 0,
    occurredAt: ts,
  };
  draft.orders.salesVouchers.unshift(voucher);

  // 7. 聚合主订单状态（必须全部活跃履约单已发且全部订单行 shippedQty >= qty 才算整单已发）
  const activeFulfillments = draft.orders.fulfillments.filter(
    (f) =>
      f.orderId === order.id &&
      f.status !== 'CANCELLED' &&
      f.status !== 'REROUTED_CLOSED',
  );
  const allOrderLinesShipped = order.items.every((l) => l.shippedQty >= l.qty);
  const allShipped =
    activeFulfillments.length > 0 &&
    activeFulfillments.every((f) => f.status === 'SHIPPED') &&
    allOrderLinesShipped;

  const sideEffects: string[] = [
    `履约单 ${fulfillment.fulfillmentNo} 出库完成（运单号 ${waybillNo}）`,
    `逻辑仓 ${fulfillment.logicalWarehouseId} 实物与预占同步扣减 ${totalGoodQty} 件（可用口径保持不变）`,
  ];
  if (allAssignedSns.length > 0) {
    sideEffects.push(`已绑定并出库 SN 唯一码：${allAssignedSns.join('、')}`);
  }

  if (allShipped) {
    order.status = isSelfPickup ? 'COMPLETED' : 'SHIPPED';
    order.shippedAt = ts;
    if (isSelfPickup) order.completedAt = ts;

    // 自动生成财务 AR 应收单
    const arBill = createReceivableBillForOrder(draft, order, 'AR', {
      operator: 'FINANCE_ENGINE',
      timestamp: ts,
    });
    voucher.relatedReceivableId = arBill.id;
    sideEffects.push(`主单推进至 ${order.status}，自动生成应收单 ${arBill.billNo}`);

    // 检查数电延迟开票策略
    const invPolicy = evaluateInvoiceDelayRule(order.shopId, draft);
    if (invPolicy.triggerNode === 'ON_SHIPPED' && invPolicy.delayDays === 0) {
      sideEffects.push('命中发货即开票策略，待开票队列已就绪');
    }
  } else {
    order.status = 'PARTIALLY_SHIPPED';
    sideEffects.push('主单推进至部分发货（PARTIALLY_SHIPPED），等待其余子发货单出库');
  }

  // 8. 写 WMS 回传报文日志与订单溯源事件
  appendApiLog(draft, {
    channelGroup: 'WMS',
    direction: 'INBOUND',
    interfaceName: 'WMS_SHIPMENT_CALLBACK',
    refDocNo: fulfillment.fulfillmentNo,
    refDoc: foRef,
    status: 'SUCCESS',
    payloadSummary: `WMS回传出库：运单 ${waybillNo}，件数 ${totalGoodQty}，SN数 ${allAssignedSns.length}`,
    createdAt: ts,
  });

  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'FULFILLMENT_AND_AFTERSALES',
    title: `仓店已出库回传（运单 ${waybillNo}）`,
    detail: `由 ${wh?.name ?? fulfillment.physicalWarehouseId} 发出 ${totalGoodQty} 件${
      allAssignedSns.length > 0 ? `，绑定SN：${allAssignedSns.join('、')}` : ''
    }`,
    status: 'SUCCESS',
    linkedDocs: [foRef, pkgRef],
    operator,
    timestamp: ts,
  });

  appendAuditLog(draft, {
    module: 'fulfillment',
    action: 'FULFILLMENT_WMS_OUTBOUND',
    operator,
    refDoc: foRef,
    summary: `履约单 ${fulfillment.fulfillmentNo} 完成出库回传（运单 ${waybillNo}，SN ${allAssignedSns.length} 个）`,
    createdAt: ts,
  });

  return {
    state: draft,
    result: okResult(
      'WMS_OUTBOUND_SUCCESS',
      `履约单 ${fulfillment.fulfillmentNo} 出库回传成功（运单号 ${waybillNo}），已同步扣减实物并生成应收单`,
      {
        data: { fulfillment, pkg },
        primaryDoc: foRef,
        sideEffects,
      },
    ),
  };
}

/**
 * 门店缺货拒单 / 15分钟超时熔断原子重派中心大仓事务
 */
export function executeStoreRejectRerouteInternal(
  draft: OmsStoreState,
  fulfillment: FulfillmentOrder,
  reason: StoreRejectReasonCode,
  operator = 'O2O熔断守卫',
): EngineOutcome<{ rejectRecord: StoreRejectRecord; newFulfillment?: FulfillmentOrder }> {
  const ts = nowIso();

  if (fulfillment.fulfillmentNodeType !== 'STORE_O2O') {
    return {
      state: draft,
      result: failResult('NOT_STORE_O2O_FULFILLMENT', `履约单 ${fulfillment.fulfillmentNo} 非门店O2O履约单`),
    };
  }
  if (fulfillment.status !== 'STORE_PENDING_ACCEPT') {
    return {
      state: draft,
      result: failResult(
        'STORE_FULFILLMENT_NOT_PENDING_ACCEPT',
        `门店履约单 ${fulfillment.fulfillmentNo} 当前状态(${fulfillment.status})不支持触发拒单/超时熔断`,
      ),
    };
  }

  const order = draft.orders.salesOrders.find((o) => o.id === fulfillment.orderId);
  if (!order) {
    return { state: draft, result: failResult('ORDER_NOT_FOUND', `未找到主销售单 ${fulfillment.orderNo}`) };
  }

  const storeWh = findPhysicalWarehouse(draft, fulfillment.physicalWarehouseId);
  const storeOutlet = findStoreOutletByWarehouse(draft, fulfillment.physicalWarehouseId);
  const storeName = storeOutlet?.name ?? storeWh?.name ?? fulfillment.physicalWarehouseId;
  const reasonLabel = STORE_REJECT_REASON_LABELS[reason] ?? reason;

  // Step 1: 标记中间态
  fulfillment.status = reason === 'ACCEPT_TIMEOUT' ? 'STORE_TIMEOUT' : 'STORE_REJECTED';

  const oldFoRef: DocumentRef = {
    docType: 'FULFILLMENT',
    docId: fulfillment.id,
    docNo: fulfillment.fulfillmentNo,
    label: '原门店履约单',
    statusText: 'REROUTED_CLOSED',
  };

  // Step 2: 释放门店逻辑仓预占库存 + 写 RESERVE_RELEASE 流水
  for (const item of fulfillment.items) {
    applyInventoryEvent(draft, {
      eventType: 'RESERVE_RELEASE',
      logicalWarehouseId: fulfillment.logicalWarehouseId,
      baseMaterialCode: item.baseMaterialCode,
      qty: item.qty,
      refDoc: oldFoRef,
      operator,
      remark: `${storeName} ${reasonLabel}，释放门店预占库存`,
    });

    if (reason === 'OUT_OF_STOCK' && draft.ops.settings.autoReportShortageOnStoreReject) {
      draft.inventory.stockoutAlerts.unshift({
        id: nextEntityId(draft, 'SOA'),
        logicalWarehouseId: fulfillment.logicalWarehouseId,
        physicalWarehouseId: fulfillment.physicalWarehouseId,
        baseMaterialCode: item.baseMaterialCode,
        shortageQty: item.qty,
        sourceDoc: oldFoRef,
        expireAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        status: 'ACTIVE',
        createdAt: ts,
      });
    }
  }

  // Step 3: 拉黑本单门店仓
  if (!order.excludedWarehouseIds.includes(fulfillment.physicalWarehouseId)) {
    order.excludedWarehouseIds.push(fulfillment.physicalWarehouseId);
  }

  // Step 4: 寻仓强制回落中心大仓（优先门店指定区域兜底大仓 -> 再走全网中心仓寻源）
  const linesToReroute = order.items.filter((oi) =>
    fulfillment.items.some((fi) => fi.lineId === oi.lineId),
  );
  const effectiveLines =
    linesToReroute.length > 0
      ? linesToReroute
      : fulfillment.items.map((fi) => {
          const mat = findMaterial(draft, fi.baseMaterialCode);
          return {
            lineId: fi.lineId,
            salesProductSkuCode: fi.baseMaterialCode,
            baseMaterialCode: fi.baseMaterialCode,
            materialName: fi.materialName ?? mat?.name ?? fi.baseMaterialCode,
            materialType: mat?.materialType ?? 'FINISHED',
            qty: fi.qty,
            shippedQty: 0,
            refundedQty: 0,
            isGift: false,
            isFromBundle: false,
            unitStandardPriceCents: mat?.standardPriceCents ?? 0,
            apportionedAmountCents: 0,
            assignedSns: [],
          };
        });

  const fallbackWhId = storeOutlet?.fallbackCentralWarehouseId;
  const fallbackWh = fallbackWhId ? findPhysicalWarehouse(draft, fallbackWhId) : undefined;
  const fallbackGoodLw = fallbackWh ? findGoodLogicalWarehouse(draft, fallbackWh.id) : undefined;

  let sourcing: SourcingResult;
  const canFallbackWhCover =
    fallbackWh &&
    fallbackGoodLw &&
    effectiveLines.every((l) => {
      const inv = draft.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === fallbackGoodLw.id &&
          li.baseMaterialCode === l.baseMaterialCode,
      );
      return (inv?.availableQty ?? 0) >= l.qty;
    });

  if (canFallbackWhCover && fallbackWh && fallbackGoodLw) {
    sourcing = {
      ok: true,
      allocations: [
        {
          fulfillmentNodeType: 'WAREHOUSE',
          physicalWarehouseId: fallbackWh.id,
          logicalWarehouseId: fallbackGoodLw.id,
          warehouseName: fallbackWh.name,
          lines: effectiveLines,
          scoreReason: `门店熔断回落所属区域中心仓（${fallbackWh.name}）`,
        },
      ],
      shortageItems: [],
      reason: `回落区域中心仓 ${fallbackWh.name}`,
    };
  } else {
    sourcing = runSourcingEngine(order, effectiveLines, draft, undefined, {
      excludeWarehouseIds: order.excludedWarehouseIds,
      forceCentralWarehouseFallback: true,
    });
  }

  let newFulfillment: FulfillmentOrder | undefined;
  let targetWhId = 'NONE';
  let targetWhName = '无可用中心仓（转缺货池）';

  if (sourcing.ok && sourcing.allocations.length > 0) {
    const createdRes = createFulfillmentsFromSourcing(
      draft,
      order,
      sourcing,
      undefined,
      operator,
    );
    if (createdRes.ok && createdRes.fulfillments[0]) {
      newFulfillment = createdRes.fulfillments[0];
      newFulfillment.reroutedFromFulfillmentId = fulfillment.id;
      fulfillment.reroutedToFulfillmentId = newFulfillment.id;
      targetWhId = newFulfillment.physicalWarehouseId;
      targetWhName =
        findPhysicalWarehouse(draft, targetWhId)?.name ?? targetWhId;
      order.status = 'PENDING_SHIPMENT';
    }
  }

  // Step 5: 原门店单闭环 REROUTED_CLOSED
  fulfillment.status = 'REROUTED_CLOSED';
  if (!newFulfillment) {
    order.status = 'OUT_OF_STOCK';
  }

  const rejectRecord: StoreRejectRecord = {
    id: nextEntityId(draft, 'SRJ'),
    fulfillmentId: fulfillment.id,
    fulfillmentNo: fulfillment.fulfillmentNo,
    orderId: order.id,
    orderNo: order.orderNo,
    storeWarehouseId: fulfillment.physicalWarehouseId,
    storeName,
    reasonCode: reason,
    reasonLabel,
    reroutedToWarehouseId: targetWhId,
    reroutedToWarehouseName: targetWhName,
    newFulfillmentId: newFulfillment?.id ?? '',
    newFulfillmentNo: newFulfillment?.fulfillmentNo ?? '-',
    rejectedAt: ts,
  };
  draft.orders.storeRejectRecords.unshift(rejectRecord);

  const newFoRef: DocumentRef | undefined = newFulfillment
    ? {
        docType: 'FULFILLMENT',
        docId: newFulfillment.id,
        docNo: newFulfillment.fulfillmentNo,
        label: '重派中心仓履约单',
        statusText: newFulfillment.status,
      }
    : undefined;

  const branchNote = newFulfillment
    ? `${storeName}${reasonLabel} → 释放门店预占 → 自动重派 ${targetWhName}（新发货单 ${newFulfillment.fulfillmentNo}），主单不掉单`
    : `${storeName}${reasonLabel} → 全网中心仓均缺货，主单转入缺货异常池`;

  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'WAREHOUSE_ROUTE',
    title: `门店熔断改派：${storeName} → ${targetWhName}`,
    detail: branchNote,
    status: newFulfillment ? 'WARNING' : 'ERROR',
    branchNote,
    linkedDocs: newFoRef ? [oldFoRef, newFoRef] : [oldFoRef],
    operator,
    timestamp: ts,
  });

  appendAlert(draft, {
    alertType: 'ALERT_STORE_REROUTE',
    severity: reason === 'ACCEPT_TIMEOUT' ? 'HIGH' : 'MEDIUM',
    title: `门店O2O熔断重派：${storeName}（${order.orderNo}）`,
    detail: branchNote,
    refDoc: newFoRef ?? oldFoRef,
    createdAt: ts,
  });

  appendAuditLog(draft, {
    module: 'fulfillment',
    action: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
    operator,
    refDoc: newFoRef ?? oldFoRef,
    summary: branchNote,
    createdAt: ts,
  });

  return {
    state: draft,
    result: okResult('STORE_REROUTED_TO_WAREHOUSE', branchNote, {
      data: { rejectRecord, newFulfillment },
      primaryDoc: newFoRef ?? oldFoRef,
      sideEffects: [
        `写入门店拒单/超时记录（${reasonLabel}）`,
        `释放 ${storeName} 门店仓预占库存并拉黑本单重路由`,
        newFulfillment
          ? `自动重派至 ${targetWhName} 生成新履约单 ${newFulfillment.fulfillmentNo} 并下发 WMS`
          : '中心仓库存不足，转入缺货池待补货',
        `原门店单 ${fulfillment.fulfillmentNo} 闭环置为 REROUTED_CLOSED`,
      ],
    }),
  };
}

// ==================== 履约中心 Action 处理器 ====================

type FulfillmentAction = Extract<
  OmsAction,
  | { type: 'FULFILLMENT_DISPATCH_WMS' }
  | { type: 'FULFILLMENT_PRINT_WAYBILL' }
  | { type: 'FULFILLMENT_WMS_OUTBOUND' }
  | { type: 'FULFILLMENT_REQUEST_CANCEL' }
  | { type: 'FULFILLMENT_STORE_ACCEPT' }
  | { type: 'FULFILLMENT_STORE_READY_PICKUP' }
  | { type: 'FULFILLMENT_STORE_SHIP' }
  | { type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT' }
  | { type: 'STORE_RETURN_CONFIRM' }
>;

export function handleFulfillmentAction(
  draft: OmsStoreState,
  action: FulfillmentAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'FULFILLMENT_DISPATCH_WMS': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo) {
        return { state: draft, result: failResult('FULFILLMENT_NOT_FOUND', '未找到履约发货单') };
      }
      if (fo.status !== 'CREATED') {
        return {
          state: draft,
          result: failResult('INVALID_STATUS', `履约单 ${fo.fulfillmentNo} 当前状态(${fo.status})无需重复下发`),
        };
      }

      const order = draft.orders.salesOrders.find((o) => o.id === fo.orderId);
      if (fo.fulfillmentNodeType === 'STORE_O2O') {
        const outlet = findStoreOutletByWarehouse(draft, fo.physicalWarehouseId);
        const sla = outlet?.acceptSlaMinutes ?? draft.ops.settings.defaultStoreAcceptSlaMinutes ?? 15;
        fo.status = 'STORE_PENDING_ACCEPT';
        fo.storeAcceptDeadlineAt = new Date(Date.now() + sla * 60_000).toISOString();
      } else {
        fo.status = 'DISPATCHED_WMS';
      }
      fo.wmsSyncStatus = 'SENT';
      fo.dispatchedAt = ts;
      if (order && order.status === 'ROUTED') {
        order.status = 'PENDING_SHIPMENT';
      }

      const refDoc: DocumentRef = {
        docType: 'FULFILLMENT',
        docId: fo.id,
        docNo: fo.fulfillmentNo,
        label: '履约发货单',
        statusText: fo.status,
      };
      appendApiLog(draft, {
        channelGroup: 'WMS',
        direction: 'OUTBOUND',
        interfaceName: 'WMS_DISPATCH',
        refDocNo: fo.fulfillmentNo,
        refDoc,
        status: 'SUCCESS',
        payloadSummary: `手动下发履约单 ${fo.fulfillmentNo} 至 ${fo.physicalWarehouseId}`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('FULFILLMENT_DISPATCHED', `履约单 ${fo.fulfillmentNo} 已下发执行`, {
          primaryDoc: refDoc,
        }),
      };
    }

    case 'FULFILLMENT_PRINT_WAYBILL': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo) {
        return { state: draft, result: failResult('FULFILLMENT_NOT_FOUND', '未找到履约发货单') };
      }
      if (!['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING'].includes(fo.status)) {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_PRINT', `履约单 ${fo.fulfillmentNo} 当前状态(${fo.status})不可打单`),
        };
      }
      if (action.carrierCode) {
        fo.carrierCode = action.carrierCode;
      }
      fo.waybillNo = fo.waybillNo || generateWaybillNo(draft, fo.carrierCode, ts);
      fo.status = 'LABEL_PRINTED';
      fo.labelPrintedAt = ts;
      fo.measuredWeightGrams = estimateItemsWeightGrams(draft, fo.items);

      return {
        state: draft,
        result: okResult(
          'WAYBILL_PRINTED',
          `履约单 ${fo.fulfillmentNo} 已获取电子面单 ${fo.waybillNo} 并完成打单复核`,
          { data: fo },
        ),
      };
    }

    case 'FULFILLMENT_WMS_OUTBOUND': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo) {
        return { state: draft, result: failResult('FULFILLMENT_NOT_FOUND', '未找到履约发货单') };
      }
      return executeWmsOutboundInternal(draft, fo, {
        waybillNo: action.waybillNo,
        snCodes: action.snCodes,
        operator: action.operator,
      });
    }

    case 'FULFILLMENT_REQUEST_CANCEL': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo) {
        return { state: draft, result: failResult('FULFILLMENT_NOT_FOUND', '未找到履约发货单') };
      }
      if (
        !['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED', 'STORE_PENDING_ACCEPT'].includes(
          fo.status,
        )
      ) {
        return {
          state: draft,
          result: failResult(
            'CANNOT_CANCEL_SHIPPED_FULFILLMENT',
            `履约单 ${fo.fulfillmentNo} 当前状态(${fo.status})已出库或已关闭，不可直接撤回`,
          ),
        };
      }

      const foRef: DocumentRef = {
        docType: 'FULFILLMENT',
        docId: fo.id,
        docNo: fo.fulfillmentNo,
        label: '履约发货单',
        statusText: 'CANCELLED',
      };

      const parentOrder = draft.orders.salesOrders.find((o) => o.id === fo.orderId);
      for (const item of fo.items) {
        const relRes = applyInventoryEvent(draft, {
          eventType: 'RESERVE_RELEASE',
          logicalWarehouseId: fo.logicalWarehouseId,
          baseMaterialCode: item.baseMaterialCode,
          qty: item.qty,
          refDoc: foRef,
          operator: action.operator ?? '履约主管',
          remark: action.reason ?? '履约单撤回释放预占',
        });
        if (!relRes.ok) {
          return { state: draft, result: failResult(relRes.code, relRes.message) };
        }
        if (parentOrder) {
          const orderLine = parentOrder.items.find((l) => l.lineId === item.lineId);
          if (orderLine && orderLine.assignedLogicalWarehouseId === fo.logicalWarehouseId) {
            orderLine.assignedLogicalWarehouseId = undefined;
          }
        }
      }

      fo.status = 'CANCELLED';
      fo.wmsSyncStatus = 'CANCEL_SENT';
      fo.wmsInterceptReason = action.reason ?? '手工申请WMS撤回成功';

      appendApiLog(draft, {
        channelGroup: 'WMS',
        direction: 'OUTBOUND',
        interfaceName: 'WMS_CANCEL_REQUEST',
        refDocNo: fo.fulfillmentNo,
        refDoc: foRef,
        status: 'SUCCESS',
        payloadSummary: `WMS撤回成功：${fo.fulfillmentNo}（原因：${fo.wmsInterceptReason}）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('FULFILLMENT_CANCELLED', `履约单 ${fo.fulfillmentNo} 已撤回取消并释放仓内预占库存`, {
          primaryDoc: foRef,
        }),
      };
    }

    case 'FULFILLMENT_STORE_ACCEPT': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo || fo.fulfillmentNodeType !== 'STORE_O2O') {
        return { state: draft, result: failResult('STORE_FO_NOT_FOUND', '未找到门店O2O履约单') };
      }
      if (fo.status !== 'STORE_PENDING_ACCEPT') {
        return {
          state: draft,
          result: failResult('INVALID_STATUS', `门店单 ${fo.fulfillmentNo} 当前状态(${fo.status})不可接单`),
        };
      }
      fo.status = 'STORE_ACCEPTED';
      appendJourneyEvent(draft, {
        orderId: fo.orderId,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `门店已接单备货（${fo.fulfillmentNo}）`,
        detail: `门店 ${fo.physicalWarehouseId} 已在 SLA 窗口内确认接单`,
        status: 'SUCCESS',
        linkedDocs: [
          {
            docType: 'FULFILLMENT',
            docId: fo.id,
            docNo: fo.fulfillmentNo,
            label: '门店履约单',
            statusText: 'STORE_ACCEPTED',
          },
        ],
        operator: action.operator ?? '门店导购',
        timestamp: ts,
      });
      return {
        state: draft,
        result: okResult('STORE_ACCEPTED', `门店已确认接单 ${fo.fulfillmentNo}，进入备货阶段`),
      };
    }

    case 'FULFILLMENT_STORE_READY_PICKUP': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo || fo.status !== 'STORE_ACCEPTED') {
        return { state: draft, result: failResult('INVALID_STATUS', '仅已接单的门店履约单可备货待自提') };
      }
      const codeSeq = ((draft.meta.sequenceCounters.PICKUP ?? 100000) + 1) % 900000;
      draft.meta.sequenceCounters.PICKUP = codeSeq;
      fo.pickupVerifyCode = String(100000 + codeSeq);
      fo.status = 'STORE_READY_PICKUP';
      fo.deliveryMode = 'STORE_PICKUP';
      return {
        state: draft,
        result: okResult(
          'STORE_READY_PICKUP',
          `门店自提备货就绪（提货核销码：${fo.pickupVerifyCode}）`,
          { data: { pickupVerifyCode: fo.pickupVerifyCode } },
        ),
      };
    }

    case 'FULFILLMENT_STORE_SHIP': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo || !['STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(fo.status)) {
        return {
          state: draft,
          result: failResult('INVALID_STATUS', '门店履约单需先确认接单后方可发货或核销自提'),
        };
      }
      if (
        fo.status === 'STORE_READY_PICKUP' &&
        action.pickupVerifyCode &&
        fo.pickupVerifyCode &&
        action.pickupVerifyCode !== fo.pickupVerifyCode
      ) {
        return {
          state: draft,
          result: failResult('PICKUP_CODE_MISMATCH', '自提核销码不正确，请核对买家提货码'),
        };
      }
      return executeWmsOutboundInternal(draft, fo, {
        operator: action.operator ?? '门店店长',
      });
    }

    case 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT': {
      const fo = draft.orders.fulfillments.find(
        (f) => f.id === action.fulfillmentId || f.fulfillmentNo === action.fulfillmentId,
      );
      if (!fo) {
        return { state: draft, result: failResult('FULFILLMENT_NOT_FOUND', '未找到门店履约单') };
      }
      return executeStoreRejectRerouteInternal(draft, fo, action.reason, action.operator);
    }

    case 'STORE_RETURN_CONFIRM': {
      const ret = draft.orders.storeReturnOrders.find((r) => r.id === action.storeReturnId);
      if (!ret) {
        return { state: draft, result: failResult('STORE_RETURN_NOT_FOUND', '未找到门店退货单') };
      }
      if (ret.status === 'COMPLETED') {
        return { state: draft, result: failResult('ALREADY_COMPLETED', '该门店逆向单已完成') };
      }

      const storeGoodLw = findGoodLogicalWarehouse(draft, ret.storeWarehouseId);
      const storeDefectLw = findDefectiveLogicalWarehouse(draft, ret.storeWarehouseId);
      if (!storeGoodLw) {
        return { state: draft, result: failResult('STORE_LW_NOT_FOUND', '门店缺少正品逻辑仓配置') };
      }
      const refDoc: DocumentRef = {
        docType: 'STOCK_DOC',
        docId: ret.id,
        docNo: ret.docNo,
        label: '门店退货/返仓单',
        statusText: 'COMPLETED',
      };

      for (const line of ret.lines) {
        if (ret.docType === 'STORE_CUSTOMER_RETURN') {
          const goodQty = line.goodQty ?? (line.defectiveQty ? Math.max(0, line.qty - line.defectiveQty) : line.qty);
          const defectQty = line.defectiveQty ?? 0;
          if (!Number.isInteger(goodQty) || !Number.isInteger(defectQty) || goodQty < 0 || defectQty < 0) {
            return { state: draft, result: failResult('INVALID_QTY', '门店客退正品/次品数量必须为非负整数') };
          }
          if (goodQty > 0) {
            const goodRes = applyInventoryEvent(draft, {
              eventType: 'RETURN_GOOD_INBOUND',
              logicalWarehouseId: storeGoodLw.id,
              baseMaterialCode: line.baseMaterialCode,
              qty: goodQty,
              refDoc,
              operator: action.operator ?? '门店店长',
              remark: `门店客退正品回库（${ret.docNo}）`,
            });
            if (!goodRes.ok) {
              return { state: draft, result: failResult(goodRes.code, goodRes.message) };
            }
          }
          if (defectQty > 0) {
            if (!storeDefectLw) {
              return { state: draft, result: failResult('STORE_DEFECT_LW_NOT_FOUND', '门店缺少残次逻辑仓配置，无法原子入次品') };
            }
            const defRes = applyInventoryEvent(draft, {
              eventType: 'RETURN_DEFECT_INBOUND',
              logicalWarehouseId: storeDefectLw.id,
              baseMaterialCode: line.baseMaterialCode,
              qty: defectQty,
              refDoc,
              operator: action.operator ?? '门店店长',
              remark: `门店客退次品直入残次仓（${ret.docNo}）`,
            });
            if (!defRes.ok) {
              return { state: draft, result: failResult(defRes.code, defRes.message) };
            }
          }
        } else if (ret.docType === 'STORE_RETURN_TO_CENTRAL' && ret.targetCentralWarehouseId) {
          const targetGoodLw = findGoodLogicalWarehouse(draft, ret.targetCentralWarehouseId);
          if (!targetGoodLw) {
            return { state: draft, result: failResult('TARGET_LW_NOT_FOUND', '目标中心仓缺少正品逻辑仓') };
          }
          const outRes = applyInventoryEvent(draft, {
            eventType: 'TRANSFER_OUT',
            logicalWarehouseId: storeGoodLw.id,
            targetLogicalWarehouseId: targetGoodLw.id,
            baseMaterialCode: line.baseMaterialCode,
            qty: line.qty,
            refDoc,
            operator: action.operator ?? '门店店长',
            remark: `门店返仓调拨出库（${ret.docNo}）`,
          });
          if (!outRes.ok) {
            return {
              state: draft,
              result: failResult(outRes.code, `门店返仓出库失败，已中止中心仓入库：${outRes.message}`),
            };
          }
          const inRes = applyInventoryEvent(draft, {
            eventType: 'TRANSFER_IN',
            logicalWarehouseId: targetGoodLw.id,
            baseMaterialCode: line.baseMaterialCode,
            qty: line.qty,
            refDoc,
            operator: action.operator ?? '中心仓收货员',
            remark: `中心仓接收门店返仓入库（${ret.docNo}）`,
          });
          if (!inRes.ok) {
            return { state: draft, result: failResult(inRes.code, inRes.message) };
          }
        }
      }

      ret.status = 'COMPLETED';
      return {
        state: draft,
        result: okResult('STORE_RETURN_CONFIRMED', `门店逆向单 ${ret.docNo} 已确认完成并记账`),
      };
    }
  }
}
