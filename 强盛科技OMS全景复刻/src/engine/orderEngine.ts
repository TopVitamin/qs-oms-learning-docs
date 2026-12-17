/**
 * 强盛科技全渠道OMS中台 - 销售订单13态主状态机与逆向售后三轨质检拦截引擎
 * 零 React / Zustand 依赖，严格执行 Guard 前置校验、组合礼盒整数分摊、SN防调包强校验与反审约束
 */

import type {
  AfterSalesOrder,
  DocumentRef,
  FulfillmentOrder,
  GwpPromotionAction,
  JourneyRuleBadge,
  OmsAction,
  OmsStoreState,
  OrderInvoiceRequest,
  OrderLineItem,
  OrderObjectLine,
  OrderPaymentRecord,
  PurchaseOrder,
  RawPlatformOrder,
  RecallOrder,
  ReturnQcRecord,
  SalesOrder,
  SalesOrderType,
  SalesVoucher,
  SellerFlagColor,
} from '@/types';
import {
  allocateBasisPointsLargestRemainder,
  appendAlert,
  appendApiLog,
  appendAuditLog,
  appendJourneyEvent,
  apportionCentsByWeights,
  EngineOutcome,
  failResult,
  findDefectiveLogicalWarehouse,
  findGoodLogicalWarehouse,
  findLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  findSalesProduct,
  findShop,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
  safeMaskPhone,
} from './helpers';
import { applyInventoryEvent } from './inventoryEngine';
import {
  evaluateAfterSalesAutoAudit,
  matchLogisticsCarrier,
  runOrderStrategyPipeline,
  runSourcingEngine,
} from './strategyEngine';
import { createFulfillmentsFromSourcing } from './fulfillmentEngine';
import {
  autoTriggerRedInvoiceIfNeeded,
  createReceivableBillForOrder,
  createRefundSettlement,
} from './financeEngine';

// ==================== 组合套装拆解与整数分摊助手 ====================

export interface ExpandedOrderLinesResult {
  items: OrderLineItem[];
  goodsTotalCents: number;
  discountTotalCents: number;
  paidGoodsCents: number;
  bundleSummaryLines: string[];
}

export function expandSalesProductItems(
  draft: OmsStoreState,
  rawItems: Array<{
    salesProductSkuCode: string;
    qty: number;
    overrideDealTotalCents?: number;
    isGift?: boolean;
    latestShipAt?: string;
  }>,
): { ok: boolean; code: string; message: string; expanded?: ExpandedOrderLinesResult } {
  const items: OrderLineItem[] = [];
  const bundleSummaryLines: string[] = [];
  let goodsTotalCents = 0;
  let paidGoodsCents = 0;

  for (const input of rawItems) {
    if (!Number.isInteger(input.qty) || input.qty <= 0) {
      return {
        ok: false,
        code: 'INVALID_ITEM_QTY',
        message: `商品 ${input.salesProductSkuCode} 购买数量必须为正整数`,
      };
    }

    const sp = findSalesProduct(draft, input.salesProductSkuCode);
    if (!sp) {
      // 容错：若直接传入基础物料编码，则按单品展开
      const directMat = findMaterial(draft, input.salesProductSkuCode);
      if (!directMat) {
        return {
          ok: false,
          code: 'SKU_NOT_FOUND',
          message: `未找到销售商品或基础物料 ${input.salesProductSkuCode}`,
        };
      }
      const isGiftLine = Boolean(input.isGift);
      const lineTotal = isGiftLine
        ? 0
        : (input.overrideDealTotalCents ?? directMat.standardPriceCents * input.qty);
      const stdTotal = directMat.standardPriceCents * input.qty;
      goodsTotalCents += Math.max(stdTotal, lineTotal);
      paidGoodsCents += lineTotal;
      items.push({
        lineId: nextEntityId(draft, 'OL'),
        salesProductSkuCode: directMat.code,
        salesProductName: directMat.name,
        baseMaterialCode: directMat.code,
        materialName: directMat.name,
        materialType: directMat.materialType,
        qty: input.qty,
        shippedQty: 0,
        refundedQty: 0,
        isGift: isGiftLine,
        isFromBundle: false,
        unitStandardPriceCents: directMat.standardPriceCents,
        apportionedAmountCents: lineTotal,
        assignedSns: [],
        latestShipAt: input.latestShipAt,
      });
      continue;
    }

    const dealTotalCents = input.isGift
      ? 0
      : (input.overrideDealTotalCents ?? sp.retailPriceCents * input.qty);

    if (sp.salesType === 'BUNDLE' && sp.components.length > 0) {
      // 组合套装按标准价占比（或手工自定义偏离默认占比的 shareRatioBP）整数分摊 + 末行尾差兜底
      const rawStdWeights = sp.components.map((comp) => {
        const mat = findMaterial(draft, comp.baseMaterialCode);
        const stdUnit = mat?.standardPriceCents ?? 0;
        const stdWeight =
          typeof comp.shareWeight === 'number' && comp.shareWeight > 0
            ? comp.shareWeight
            : Math.max(1, stdUnit * comp.qty);
        return { comp, mat, stdUnit, totalQty: comp.qty * input.qty, stdWeight };
      });
      const defaultBps = allocateBasisPointsLargestRemainder(
        rawStdWeights.map((c) => c.stdWeight),
        10000,
      );
      const allHaveExplicitBp = rawStdWeights.every(
        (c) => typeof c.comp.shareRatioBP === 'number' && Number.isFinite(c.comp.shareRatioBP) && c.comp.shareRatioBP >= 0,
      );
      const explicitBpSum = allHaveExplicitBp
        ? rawStdWeights.reduce((s, c) => s + Math.round(c.comp.shareRatioBP!), 0)
        : 0;
      const isCustomExplicitBp =
        allHaveExplicitBp &&
        explicitBpSum === 10000 &&
        rawStdWeights.some((c, idx) => Math.round(c.comp.shareRatioBP!) !== defaultBps[idx]);
      const compMeta = rawStdWeights.map((c) => ({
        ...c,
        weight: isCustomExplicitBp ? Math.round(c.comp.shareRatioBP!) : c.stdWeight,
      }));

      const stdSum = compMeta.reduce((s, c) => s + c.stdUnit * c.totalQty, 0);
      const apportioned = apportionCentsByWeights(
        dealTotalCents,
        compMeta.map((c) => c.weight),
      );

      goodsTotalCents += Math.max(stdSum, dealTotalCents);
      paidGoodsCents += dealTotalCents;

      const breakdown: string[] = [];
      compMeta.forEach((cm, idx) => {
        const shareCents = apportioned[idx] ?? 0;
        items.push({
          lineId: nextEntityId(draft, 'OL'),
          salesProductSkuCode: sp.skuCode,
          salesProductName: sp.name,
          baseMaterialCode: cm.comp.baseMaterialCode,
          materialName: cm.mat?.name ?? cm.comp.baseMaterialCode,
          materialType: cm.mat?.materialType ?? 'FINISHED',
          qty: cm.totalQty,
          shippedQty: 0,
          refundedQty: 0,
          isGift: false,
          isFromBundle: true,
          bundleParentSkuCode: sp.skuCode,
          unitStandardPriceCents: cm.stdUnit,
          apportionedAmountCents: shareCents,
          assignedSns: [],
        });
        breakdown.push(`${cm.comp.baseMaterialCode}×${cm.totalQty}=¥${(shareCents / 100).toFixed(2)}`);
      });

      bundleSummaryLines.push(
        `组合礼盒 ${sp.skuCode}×${input.qty}（实付¥${(dealTotalCents / 100).toFixed(2)}）拆解分摊：${breakdown.join(' + ')}`,
      );
    } else if (sp.salesType === 'MULTI_CHOICE') {
      const chosenCode =
        sp.multiChoicePoolCodes?.find((code) => {
          const totalAvail = draft.inventory.logicalInventories
            .filter((li) => li.baseMaterialCode === code && li.logicalType === 'GOOD_SUPPLY')
            .reduce((s, li) => s + li.availableQty, 0);
          return totalAvail >= input.qty;
        }) ??
        sp.multiChoicePoolCodes?.[0] ??
        sp.components[0]?.baseMaterialCode;

      const mat = chosenCode ? findMaterial(draft, chosenCode) : undefined;
      goodsTotalCents += Math.max((mat?.standardPriceCents ?? sp.retailPriceCents) * input.qty, dealTotalCents);
      paidGoodsCents += dealTotalCents;
      items.push({
        lineId: nextEntityId(draft, 'OL'),
        salesProductSkuCode: sp.skuCode,
        salesProductName: sp.name,
        baseMaterialCode: mat?.code ?? chosenCode ?? sp.skuCode,
        materialName: mat?.name ?? sp.name,
        materialType: mat?.materialType ?? 'FINISHED',
        qty: input.qty,
        shippedQty: 0,
        refundedQty: 0,
        isGift: false,
        isFromBundle: false,
        unitStandardPriceCents: mat?.standardPriceCents ?? sp.retailPriceCents,
        apportionedAmountCents: dealTotalCents,
        assignedSns: [],
      });
    } else {
      const comp = sp.components[0];
      const matCode = comp?.baseMaterialCode ?? sp.skuCode;
      const mat = findMaterial(draft, matCode);
      const totalQty = (comp?.qty ?? 1) * input.qty;
      const stdUnit = mat?.standardPriceCents ?? sp.retailPriceCents;
      goodsTotalCents += Math.max(stdUnit * totalQty, dealTotalCents);
      paidGoodsCents += dealTotalCents;
      items.push({
        lineId: nextEntityId(draft, 'OL'),
        salesProductSkuCode: sp.skuCode,
        salesProductName: sp.name,
        baseMaterialCode: mat?.code ?? matCode,
        materialName: mat?.name ?? sp.name,
        materialType: mat?.materialType ?? (sp.salesType === 'VIRTUAL' ? 'VIRTUAL_CARD' : 'FINISHED'),
        qty: totalQty,
        shippedQty: 0,
        refundedQty: 0,
        isGift: Boolean(input.isGift),
        isFromBundle: false,
        unitStandardPriceCents: stdUnit,
        apportionedAmountCents: dealTotalCents,
        assignedSns: [],
        latestShipAt: input.latestShipAt,
      });
    }
  }

  return {
    ok: true,
    code: 'OK',
    message: '商品拆解分摊完成',
    expanded: {
      items,
      goodsTotalCents,
      discountTotalCents: Math.max(0, goodsTotalCents - paidGoodsCents),
      paidGoodsCents,
      bundleSummaryLines,
    },
  };
}

/** 释放订单当前所有预占库存（跨履约单或订单级预占） */
function releaseOrderReservations(
  draft: OmsStoreState,
  order: SalesOrder,
  operator: string,
  remark: string,
): void {
  const orderRef: DocumentRef = {
    docType: 'SALES_ORDER',
    docId: order.id,
    docNo: order.orderNo,
    label: '销售订单',
    statusText: order.status,
  };

  const activeFulfillments = draft.orders.fulfillments.filter(
    (f) =>
      f.orderId === order.id &&
      f.status !== 'CANCELLED' &&
      f.status !== 'REROUTED_CLOSED' &&
      f.status !== 'SHIPPED',
  );

  if (activeFulfillments.length > 0) {
    for (const fo of activeFulfillments) {
      if (fo.fulfillmentNodeType !== 'VIRTUAL') {
        for (const it of fo.items) {
          applyInventoryEvent(draft, {
            eventType: 'RESERVE_RELEASE',
            logicalWarehouseId: fo.logicalWarehouseId,
            baseMaterialCode: it.baseMaterialCode,
            qty: it.qty,
            refDoc: {
              docType: 'FULFILLMENT',
              docId: fo.id,
              docNo: fo.fulfillmentNo,
              label: '履约单撤单释库',
            },
            operator,
            remark,
          });
        }
      }
      fo.status = 'CANCELLED';
      fo.wmsInterceptReason = remark;
      for (const it of fo.items) {
        const orderLine = order.items.find((l) => l.lineId === it.lineId);
        if (orderLine && orderLine.assignedLogicalWarehouseId === fo.logicalWarehouseId) {
          orderLine.assignedLogicalWarehouseId = undefined;
        }
      }
    }
  } else {
    // 订单停留在 REAUDIT/HOLD/PENDING_AUDIT 期间已预占的逻辑仓释放
    // 若该订单行已关联过已取消/已出库履约单，禁止再次兜底释库以免错扣同仓他单公共预占
    const settledFulfillmentLineIds = new Set<string>();
    for (const fo of draft.orders.fulfillments) {
      if (fo.orderId === order.id && ['CANCELLED', 'SHIPPED', 'REROUTED_CLOSED'].includes(fo.status)) {
        for (const it of fo.items) {
          settledFulfillmentLineIds.add(it.lineId);
        }
      }
    }
    for (const line of order.items) {
      if (line.materialType === 'VIRTUAL_CARD' || !line.assignedLogicalWarehouseId) continue;
      if (!settledFulfillmentLineIds.has(line.lineId)) {
        applyInventoryEvent(draft, {
          eventType: 'RESERVE_RELEASE',
          logicalWarehouseId: line.assignedLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.qty,
          refDoc: orderRef,
          operator,
          remark,
        });
      }
      line.assignedLogicalWarehouseId = undefined;
    }
  }
}

/** 为暂挂订单（REAUDIT/HOLD/PENDING_AUDIT）在候选大仓预占锁定库存 */
function reserveForHeldOrderIfAvailable(
  draft: OmsStoreState,
  order: SalesOrder,
  operator: string,
  remark: string,
): string | undefined {
  const shop = findShop(draft, order.shopId);
  const candidatePwIds = [
    shop?.defaultPhysicalWarehouseId,
    ...draft.master.physicalWarehouses
      .filter((w) => w.type !== 'STORE_WAREHOUSE' && w.status === 'ACTIVE')
      .map((w) => w.id),
  ].filter((id): id is string => Boolean(id));

  const physicalLines = order.items.filter((i) => i.materialType !== 'VIRTUAL_CARD');
  if (physicalLines.length === 0) return undefined;

  for (const pwId of candidatePwIds) {
    const goodLw = findGoodLogicalWarehouse(draft, pwId);
    if (!goodLw) continue;
    const allEnough = physicalLines.every((l) => {
      const inv = draft.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === goodLw.id &&
          li.baseMaterialCode === l.baseMaterialCode,
      );
      return (inv?.availableQty ?? 0) >= l.qty;
    });
    if (allEnough) {
      const orderRef: DocumentRef = {
        docType: 'SALES_ORDER',
        docId: order.id,
        docNo: order.orderNo,
        label: '销售订单',
      };
      for (const l of physicalLines) {
        applyInventoryEvent(draft, {
          eventType: 'ORDER_RESERVE',
          logicalWarehouseId: goodLw.id,
          baseMaterialCode: l.baseMaterialCode,
          qty: l.qty,
          refDoc: orderRef,
          operator,
          remark,
        });
        l.assignedLogicalWarehouseId = goodLw.id;
      }
      return goodLw.id;
    }
  }
  return undefined;
}

/** 将策略管线评估结果原子提交到订单、策略命中计数、赠品台账与履约单 */
export function commitPipelineOnOrder(
  draft: OmsStoreState,
  order: SalesOrder,
  operator = 'SYSTEM_ENGINE',
  options?: { forceCentralWarehouseFallback?: boolean },
): {
  finalStatus: SalesOrder['status'];
  hitRuleCodes: string[];
  sideEffects: string[];
  fulfillments: FulfillmentOrder[];
} {
  const ts = nowIso();
  const pipeline = runOrderStrategyPipeline(order, draft, {
    dryRun: false,
    forceCentralWarehouseFallback: options?.forceCentralWarehouseFallback,
  });

  const sideEffects: string[] = [];
  const hitRuleCodes: string[] = [];

  // 1. 累加命中规则 hitCount 并写 STRATEGY_HIT 溯源事件
  for (const trace of pipeline.traces) {
    if (!trace.matched) continue;
    const rule = draft.strategies.find((r) => r.id === trace.ruleId);
    if (rule) {
      rule.hitCount += 1;
    }
    hitRuleCodes.push(`${trace.ruleCode} ${trace.ruleName}`);

    const outcome: JourneyRuleBadge['outcome'] =
      trace.category === 'SCALPER_GUARD'
        ? 'block'
        : trace.category === 'HOLD_RULE'
          ? 'hold'
          : trace.category === 'GWP_PROMOTION'
            ? 'gift'
            : trace.category === 'WAREHOUSE_ROUTING'
              ? 'route'
              : 'pass';

    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'STRATEGY_HIT',
      title: `命中规则 ${trace.ruleCode}：${trace.ruleName}`,
      detail: `${trace.reasonDetail} → ${trace.actionSummary}`,
      status: outcome === 'block' ? 'ERROR' : outcome === 'hold' ? 'WARNING' : 'SUCCESS',
      hitRuleId: trace.ruleId,
      hitRuleCode: trace.ruleCode,
      hitRuleCategory: trace.category,
      hitRuleName: trace.ruleName,
      hitRuleVersion: trace.version,
      hitRuleOutcome: outcome,
      linkedDocs: [
        {
          docType: 'STRATEGY_RULE',
          docId: trace.ruleId,
          docNo: trace.ruleCode,
          label: trace.ruleName,
        },
      ],
      operator,
      timestamp: ts,
    });
  }

  // 2. 应用标签
  order.tags = pipeline.appliedTags;

  // 3. 落盘 GWP 赠品行、递增 grantedCount 与写赠品发放台账
  for (const gift of pipeline.addedGifts) {
    const alreadyHasGift = order.items.some(
      (i) => i.isGift && i.giftRuleId === gift.ruleId && i.baseMaterialCode === gift.baseMaterialCode,
    );
    if (!alreadyHasGift) {
      const mat = findMaterial(draft, gift.baseMaterialCode);
      order.items.push({
        lineId: nextEntityId(draft, 'OL'),
        salesProductSkuCode: gift.baseMaterialCode,
        salesProductName: gift.materialName,
        baseMaterialCode: gift.baseMaterialCode,
        materialName: gift.materialName,
        materialType: mat?.materialType ?? 'GIFT',
        qty: gift.qty,
        shippedQty: 0,
        refundedQty: 0,
        isGift: true,
        giftRuleId: gift.ruleId,
        isFromBundle: false,
        unitStandardPriceCents: mat?.standardPriceCents ?? 0,
        apportionedAmountCents: 0,
        assignedSns: [],
      });
    }

    const gwpRule = draft.strategies.find((r) => r.id === gift.ruleId);
    if (gwpRule) {
      const act = gwpRule.action as GwpPromotionAction;
      act.grantedCount = (act.grantedCount ?? 0) + 1;
    }

    draft.supplyPromo.giftGrantLedgers.unshift({
      id: nextEntityId(draft, 'GGL'),
      ruleId: gift.ruleId,
      ruleCode: gift.ruleCode,
      ruleName: gift.ruleName,
      orderId: order.id,
      orderNo: order.orderNo,
      shopId: order.shopId,
      giftMaterialCode: gift.baseMaterialCode,
      giftMaterialName: gift.materialName,
      qty: gift.qty,
      rankIndex: gift.rankIndex,
      usedFallbackGift: gift.usedFallbackGift,
      grantedAt: ts,
    });
    sideEffects.push(
      `GWP第${gift.rankIndex}名加赠 ${gift.materialName}×${gift.qty}${
        gift.usedFallbackGift ? '（主赠缺货自动降级备品）' : ''
      }`,
    );
  }

  // 4. 写入告警
  const orderRef: DocumentRef = {
    docType: 'SALES_ORDER',
    docId: order.id,
    docNo: order.orderNo,
    label: '销售订单',
  };
  for (const al of pipeline.alertsToEmit) {
    appendAlert(draft, {
      alertType: al.alertType,
      severity: al.severity,
      title: al.title,
      detail: al.detail,
      refDoc: orderRef,
      createdAt: ts,
    });
  }

  // 5. 按管线终态推进订单并落库预占/履约
  let fulfillments: FulfillmentOrder[] = [];

  if (pipeline.finalStatus === 'REAUDIT') {
    order.status = 'REAUDIT';
    order.reauditReason = pipeline.reauditReason ?? '命中风控规则转人工复审';
    const lockedLw = reserveForHeldOrderIfAvailable(draft, order, operator, '复审池暂锁预占');
    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'INVENTORY_RESERVE',
      title: lockedLw ? `已暂锁预占库存（${lockedLw}），等待复审` : '复审池挂起（未生成发货单）',
      detail: order.reauditReason,
      status: 'WARNING',
      linkedDocs: [orderRef],
      operator,
      timestamp: ts,
    });
    sideEffects.push(`订单拦截进复审池（REAUDIT），${lockedLw ? '暂锁预占库存不推仓' : '未推仓'}`);
  } else if (pipeline.finalStatus === 'HOLD') {
    order.status = 'HOLD';
    order.holdReasonCode = pipeline.holdReasonCode;
    order.holdReasonLabel = pipeline.holdReasonLabel;
    order.holdReleaseAt = pipeline.holdReleaseAt;
    const lockedLw = reserveForHeldOrderIfAvailable(draft, order, operator, 'Hold暂存锁库');
    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'INVENTORY_RESERVE',
      title: `Hold暂存挂起（${pipeline.holdReasonLabel ?? pipeline.holdReasonCode}）`,
      detail: lockedLw ? `已在 ${lockedLw} 锁定预占库存，待到期或人工解Hold` : '待人工解Hold后寻仓',
      status: 'WARNING',
      linkedDocs: [orderRef],
      operator,
      timestamp: ts,
    });
    sideEffects.push(`命中Hold策略挂起（${pipeline.holdReasonLabel ?? pipeline.holdReasonCode}）`);
  } else if (pipeline.finalStatus === 'OUT_OF_STOCK') {
    order.status = 'OUT_OF_STOCK';
    const shortages = pipeline.sourcingResult?.shortageItems ?? [];
    for (const sh of shortages) {
      const defPw =
        findShop(draft, order.shopId)?.defaultPhysicalWarehouseId ?? 'WH-EC-SH';
      const defLw = findGoodLogicalWarehouse(draft, defPw);
      if (defLw) {
        draft.inventory.stockoutAlerts.unshift({
          id: nextEntityId(draft, 'SOA'),
          logicalWarehouseId: defLw.id,
          physicalWarehouseId: defPw,
          baseMaterialCode: sh.baseMaterialCode,
          shortageQty: Math.max(1, sh.requiredQty - sh.maxAvailableQty),
          sourceDoc: orderRef,
          expireAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
          status: 'ACTIVE',
          createdAt: ts,
        });
      }
    }
    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'INVENTORY_RESERVE',
      title: '候选仓可用库存不足，转入缺货异常池',
      detail: pipeline.sourcingResult?.reason ?? '可用库存不足，严格不产生负库存',
      status: 'ERROR',
      linkedDocs: [orderRef],
      operator,
      timestamp: ts,
    });
    sideEffects.push(`进入缺货池（OUT_OF_STOCK），生成 ${shortages.length} 条报缺记录，零负库存`);
  } else if (pipeline.finalStatus === 'PENDING_AUDIT') {
    order.status = 'PENDING_AUDIT';
    const lockedLw = reserveForHeldOrderIfAvailable(draft, order, operator, '待人工审单预占');
    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'INVENTORY_RESERVE',
      title: lockedLw ? `已预占 ${lockedLw}，等待人工审核` : '待人工审单',
      detail: '未命中自动免审放行规则，停留在待审队列',
      status: 'INFO',
      linkedDocs: [orderRef],
      operator,
      timestamp: ts,
    });
    sideEffects.push('订单停留在待审队列（PENDING_AUDIT），等待人工批量审核');
  } else if (pipeline.sourcingResult && pipeline.sourcingResult.allocations.length > 0) {
    // 同步 sourcing 中的 gift lineId 与真实 order.items 对齐
    for (const alloc of pipeline.sourcingResult.allocations) {
      alloc.lines = alloc.lines.map((al) => {
        const real = order.items.find(
          (oi) =>
            oi.lineId === al.lineId ||
            (al.isGift && oi.isGift && oi.baseMaterialCode === al.baseMaterialCode),
        );
        return real ? { ...real, qty: al.qty } : al;
      });
    }

    order.auditedAt = ts;
    order.auditorName = 'AUTO_AUDIT_ENGINE';

    const foRes = createFulfillmentsFromSourcing(
      draft,
      order,
      pipeline.sourcingResult,
      pipeline.matchedCarrierCode,
      operator,
    );
    if (!foRes.ok) {
      order.status = 'OUT_OF_STOCK';
      sideEffects.push(`锁库失败转缺货：${foRes.message}`);
    } else {
      fulfillments = foRes.fulfillments;
      const allVirtualShipped = fulfillments.every((f) => f.status === 'SHIPPED');
      const hasRemainingShortage =
        (pipeline.sourcingResult.shortageItems?.length ?? 0) > 0;

      order.status = allVirtualShipped
        ? 'SHIPPED'
        : hasRemainingShortage
          ? 'PARTIALLY_SHIPPED'
          : 'PENDING_SHIPMENT';

      if (allVirtualShipped) {
        order.shippedAt = ts;
        createReceivableBillForOrder(draft, order, 'AR', { operator, timestamp: ts });
      }

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'INVENTORY_RESERVE',
        title: `已锁定逻辑仓预占库存并重算店铺镜像`,
        detail: `已为 ${fulfillments.map((f) => `${f.logicalWarehouseId}(${f.fulfillmentNo})`).join('、')} 锁定预占`,
        status: 'SUCCESS',
        linkedDocs: fulfillments.map((f) => ({
          docType: 'FULFILLMENT',
          docId: f.id,
          docNo: f.fulfillmentNo,
          label: f.fulfillmentNodeType === 'STORE_O2O' ? '门店履约单' : '履约发货单',
          statusText: f.status,
        })),
        operator,
        timestamp: ts,
      });

      sideEffects.push(
        ...fulfillments.map(
          (f) =>
            `生成${f.fulfillmentNodeType === 'STORE_O2O' ? '门店O2O' : f.fulfillmentNodeType === 'VIRTUAL' ? '虚拟' : '大仓'}履约单 ${f.fulfillmentNo}（${f.physicalWarehouseId} / ${f.carrierCode}）`,
        ),
      );
    }
  }

  return {
    finalStatus: order.status,
    hitRuleCodes,
    sideEffects,
    fulfillments,
  };
}

/** 统一拉单/手工建单入口（归一化 + 组合拆解分摊 + 策略管线执行） */
export function ingestAndRunOrder(
  draft: OmsStoreState,
  params: {
    shopId: string;
    orderType?: SalesOrderType;
    platformOrderNo?: string;
    createSource?: SalesOrder['createSource'];
    sourceCloneOrderNo?: string;
    reshipReasonTag?: string;
    isCod?: boolean;
    salespersonName?: string;
    memberAccount?: string;
    buyerId?: string;
    buyerName: string;
    buyerPhone: string;
    receiverName: string;
    receiverProvince: string;
    receiverCity: string;
    receiverDistrict: string;
    receiverStreet?: string;
    receiverAddress: string;
    receiverTel?: string;
    receiverZip?: string;
    receiverEmail?: string;
    expectedDeliveryTime?: string;
    buyerRemark?: string;
    sellerFlagColor?: SellerFlagColor;
    sellerRemark?: string;
    vasGiftCardNote?: string;
    invoiceRequest?: OrderInvoiceRequest;
    specifiedWarehouseId?: string;
    specifiedCarrierCode?: string;
    tags?: string[];
    freightCents?: number;
    insuredFeeCents?: number;
    platformSubsidyCents?: number;
    orderManualAdjustCents?: number;
    orderObjects?: OrderObjectLine[];
    paymentRecords?: OrderPaymentRecord[];
    items: Array<{
      salesProductSkuCode: string;
      qty: number;
      overrideDealTotalCents?: number;
      isGift?: boolean;
      latestShipAt?: string;
    }>;
    operator?: string;
    forceCentralWarehouseFallback?: boolean;
  },
): EngineOutcome<{
  order: SalesOrder;
  hitRuleCodes: string[];
  fulfillments: FulfillmentOrder[];
}> {
  const ts = nowIso();
  const operator = params.operator ?? 'SYSTEM_ENGINE';
  const shop = findShop(draft, params.shopId);
  if (!shop) {
    return {
      state: draft,
      result: failResult('SHOP_NOT_FOUND', `未找到店铺 ${params.shopId}`),
    };
  }

  const expandedRes = expandSalesProductItems(draft, params.items);
  if (!expandedRes.ok || !expandedRes.expanded) {
    return { state: draft, result: failResult(expandedRes.code, expandedRes.message) };
  }

  const orderId = nextEntityId(draft, 'SO');
  const orderNo = nextSequenceNo(draft, 'SO', ts);
  const platformOrderNo =
    params.platformOrderNo ??
    `${shop.platform.slice(0, 2)}${ts.replace(/\D/g, '').slice(2, 14)}${String(
      draft.meta.sequenceCounters.SO ?? 1,
    ).padStart(3, '0')}`;

  // Guard: platformOrderNo 在同店铺唯一
  const dup = draft.orders.salesOrders.find(
    (o) => o.shopId === shop.id && o.platformOrderNo === platformOrderNo,
  );
  if (dup) {
    return {
      state: draft,
      result: failResult(
        'DUPLICATE_PLATFORM_ORDER',
        `店铺 ${shop.name} 已存在平台单号 ${platformOrderNo}（${dup.orderNo}）`,
      ),
    };
  }

  const freightCents = params.freightCents ?? 0;
  const insuredFeeCents = params.insuredFeeCents ?? 0;
  const platformSubsidyCents = params.platformSubsidyCents ?? 0;
  const orderManualAdjustCents = params.orderManualAdjustCents ?? 0;
  const moneyInputs = [freightCents, insuredFeeCents, platformSubsidyCents, orderManualAdjustCents];
  if (moneyInputs.some((v) => !Number.isSafeInteger(v))) {
    return {
      state: draft,
      result: failResult('INVALID_MONEY_AMOUNT', '订单费用金额超出安全整数分范围'),
    };
  }
  const paidAmountCents = Math.max(
    0,
    expandedRes.expanded.paidGoodsCents +
      freightCents +
      insuredFeeCents -
      platformSubsidyCents +
      orderManualAdjustCents,
  );
  if (!Number.isSafeInteger(paidAmountCents)) {
    return {
      state: draft,
      result: failResult('INVALID_MONEY_AMOUNT', '订单实付合计超出安全整数分范围'),
    };
  }
  if (
    params.paymentRecords &&
    params.paymentRecords.length > 0 &&
    !params.isCod &&
    (params.orderType ?? 'NORMAL') === 'NORMAL'
  ) {
    const paySum = params.paymentRecords.reduce((sum, rec) => sum + rec.amountCents, 0);
    if (!Number.isSafeInteger(paySum) || paySum !== paidAmountCents) {
      return {
        state: draft,
        result: failResult(
          'PAYMENT_AMOUNT_MISMATCH',
          `支付流水合计(${(paySum / 100).toFixed(2)}元)与订单实付(${(paidAmountCents / 100).toFixed(2)}元)不一致`,
        ),
      };
    }
  }
  const maskedPhone = safeMaskPhone(params.buyerPhone);
  const excludedWarehouseIds = params.specifiedWarehouseId
    ? draft.master.physicalWarehouses
        .filter((w) => w.id !== params.specifiedWarehouseId)
        .map((w) => w.id)
    : [];

  const order: SalesOrder = {
    id: orderId,
    orderNo,
    platformOrderNo,
    shopId: shop.id,
    platform: shop.platform,
    orderType: params.orderType ?? 'NORMAL',
    createSource: params.createSource ?? 'MANUAL_CREATE',
    sourceCloneOrderNo: params.sourceCloneOrderNo,
    reshipReasonTag: params.reshipReasonTag,
    isCod: params.isCod,
    salespersonName: params.salespersonName,
    status: 'PENDING_AUDIT',
    buyerId: params.buyerId ?? `BUY-${maskedPhone.replace(/\*/g, '0')}`,
    memberAccount: params.memberAccount ?? params.buyerName,
    buyerName: params.buyerName,
    buyerPhoneMasked: maskedPhone,
    buyerPhonePlain: params.buyerPhone,
    receiverName: params.receiverName,
    receiverProvince: params.receiverProvince,
    receiverCity: params.receiverCity,
    receiverDistrict: params.receiverDistrict,
    receiverStreet: params.receiverStreet,
    receiverAddress: params.receiverAddress,
    receiverTel: params.receiverTel,
    receiverZip: params.receiverZip,
    receiverEmail: params.receiverEmail,
    expectedDeliveryTime: params.expectedDeliveryTime,
    buyerRemark: params.buyerRemark ?? '',
    sellerFlagColor: params.sellerFlagColor,
    sellerRemark: params.sellerRemark ?? '',
    vasGiftCardNote: params.vasGiftCardNote,
    invoiceRequest: params.invoiceRequest,
    tags: params.tags ? [...params.tags] : [],
    excludedWarehouseIds,
    specifiedWarehouseId: params.specifiedWarehouseId,
    specifiedCarrierCode: params.specifiedCarrierCode,
    orderObjects: params.orderObjects,
    items: expandedRes.expanded.items,
    paymentRecords:
      params.paymentRecords ??
      [
        {
          id: `PAY-${orderId}-1`,
          paymentNo: `PAY${platformOrderNo.slice(-10)}`,
          method: params.isCod ? 'COD' : shop.platform === 'JD' ? 'WECHAT_PAY' : 'ALIPAY',
          amountCents: paidAmountCents,
          paidAt: ts,
        },
      ],
    goodsTotalCents: expandedRes.expanded.goodsTotalCents,
    discountTotalCents:
      expandedRes.expanded.discountTotalCents + Math.max(0, -orderManualAdjustCents),
    platformSubsidyCents,
    orderManualAdjustCents,
    insuredFeeCents,
    freightCents,
    paidAmountCents,
    fulfillmentIds: [],
    afterSalesIds: [],
    receivableBillIds: [],
    invoiceIds: [],
    reconciliationStatus: 'UNRECONCILED',
    paidAt: ts,
    latestShipAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
    createdAt: ts,
  };

  draft.orders.salesOrders.unshift(order);

  // 写入 RawPlatformOrder 原始订单池
  const rawId = nextEntityId(draft, 'RAW');
  const rawNo = nextSequenceNo(draft, 'RAW', ts);
  const rawOrder: RawPlatformOrder = {
    id: rawId,
    rawNo,
    platformOrderNo,
    shopId: shop.id,
    platform: shop.platform,
    buyerName: params.buyerName,
    buyerPhoneMasked: maskedPhone,
    receiverProvince: params.receiverProvince,
    receiverCity: params.receiverCity,
    receiverAddress: params.receiverAddress,
    rawSkuSummary: params.items.map((i) => `${i.salesProductSkuCode}×${i.qty}`).join('、'),
    paidAmountCents,
    convertStatus: 'CONVERTED',
    convertedOrderId: order.id,
    rawPayloadJson: JSON.stringify({
      platformOrderNo,
      shopId: shop.id,
      items: params.items,
      paidAmountCents,
    }),
    receivedAt: ts,
  };
  draft.orders.rawOrders.unshift(rawOrder);

  const orderRef: DocumentRef = {
    docType: 'SALES_ORDER',
    docId: order.id,
    docNo: order.orderNo,
    label: '销售订单',
  };
  const rawRef: DocumentRef = {
    docType: 'RAW_ORDER',
    docId: rawOrder.id,
    docNo: rawOrder.rawNo,
    label: '原始平台单',
  };

  // 写节点 1：平台拉单
  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'ORDER_INGEST',
    title: `平台拉单归一化成功（${shop.name}）`,
    detail: `平台单号 ${platformOrderNo}，实付 ¥${(paidAmountCents / 100).toFixed(2)}，收货地 ${params.receiverProvince}${params.receiverCity}`,
    status: 'SUCCESS',
    linkedDocs: [rawRef, orderRef],
    operator,
    timestamp: ts,
  });

  // 写节点 2：商品拆解（组合礼盒精准分摊展示）
  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'BUNDLE_SPLIT',
    title:
      expandedRes.expanded.bundleSummaryLines.length > 0
        ? `组合套装拆解并完成整数分比例分摊（共 ${order.items.length} 行）`
        : `标准销售SKU映射为基础物料（共 ${order.items.length} 行）`,
    detail:
      expandedRes.expanded.bundleSummaryLines.length > 0
        ? expandedRes.expanded.bundleSummaryLines.join('；')
        : order.items
            .map((i) => `${i.baseMaterialCode}×${i.qty}（¥${(i.apportionedAmountCents / 100).toFixed(2)}）`)
            .join('、'),
    status: 'SUCCESS',
    linkedDocs: [orderRef],
    operator,
    timestamp: ts,
  });

  // 执行完整策略管线
  const pipelineOutcome = commitPipelineOnOrder(draft, order, operator, {
    forceCentralWarehouseFallback: params.forceCentralWarehouseFallback,
  });

  orderRef.statusText = order.status;
  appendAuditLog(draft, {
    module: 'orders',
    action: 'INGEST_ORDER',
    operator,
    refDoc: orderRef,
    summary: `创建销售订单 ${order.orderNo}（${shop.name}，¥${(paidAmountCents / 100).toFixed(2)}），终态：${order.status}`,
    createdAt: ts,
  });

  return {
    state: draft,
    result: okResult(
      'ORDER_INGESTED',
      `订单 ${order.orderNo} 已落地，当前状态：${order.status}`,
      {
        data: {
          order,
          hitRuleCodes: pipelineOutcome.hitRuleCodes,
          fulfillments: pipelineOutcome.fulfillments,
        },
        primaryDoc: orderRef,
        sideEffects: [
          `生成销售订单 ${order.orderNo}（${order.items.length} 条物料行）`,
          ...expandedRes.expanded.bundleSummaryLines,
          ...pipelineOutcome.sideEffects,
        ],
      },
    ),
  };
}

// ==================== 销售订单 13 态操作 Action 处理器 ====================

type OrderAction = Extract<
  OmsAction,
  | { type: 'CREATE_MANUAL_ORDER' }
  | { type: 'ORDER_REPLACE_ITEM' }
  | { type: 'ORDER_AUDIT_APPROVE' }
  | { type: 'ORDER_REVERSE_AUDIT' }
  | { type: 'ORDER_HOLD' }
  | { type: 'ORDER_RELEASE_HOLD' }
  | { type: 'ORDER_REAUDIT_APPROVE' }
  | { type: 'ORDER_REAUDIT_CANCEL_SCALPER' }
  | { type: 'ORDER_FIX_EXCEPTION_AND_RERUN' }
  | { type: 'ORDER_RERUN_PIPELINE' }
  | { type: 'ORDER_SPLIT_BY_STOCK' }
  | { type: 'ORDER_MANUAL_SPLIT' }
  | { type: 'ORDER_MERGE' }
  | { type: 'ORDER_CHANGE_WAREHOUSE_CARRIER' }
  | { type: 'ORDER_ADD_TAG' }
  | { type: 'ORDER_REMOVE_TAG' }
  | { type: 'ORDER_CANCEL' }
  | { type: 'ORDER_CONFIRM_RECEIPT' }
  | { type: 'ORDER_CONVERT_SHORTAGE_TO_PO' }
>;

export function handleOrderAction(
  draft: OmsStoreState,
  action: OrderAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'CREATE_MANUAL_ORDER': {
      return ingestAndRunOrder(draft, {
        ...action.payload,
        createSource: action.payload.createSource ?? 'MANUAL_CREATE',
        operator: action.operator ?? '订单运营',
      });
    }

    case 'ORDER_REPLACE_ITEM': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (!['PENDING_AUDIT', 'HOLD', 'REAUDIT', 'EXCEPTION', 'OUT_OF_STOCK'].includes(order.status)) {
        return {
          state: draft,
          result: failResult(
            'REPLACE_BLOCKED_BY_STATUS',
            `订单 ${order.orderNo} 已审核或已下发仓配，请先执行反审核撤回后再替换商品`,
          ),
        };
      }
      const line = order.items.find((l) => l.lineId === action.lineId);
      if (!line) {
        return { state: draft, result: failResult('LINE_NOT_FOUND', '未找到待替换订单明细行') };
      }
      const newMat = findMaterial(draft, action.newBaseMaterialCode);
      if (!newMat) {
        return { state: draft, result: failResult('MATERIAL_NOT_FOUND', '未找到目标替换基础物料') };
      }
      if (line.baseMaterialCode === newMat.code) {
        return { state: draft, result: failResult('SAME_MATERIAL', '目标替换物料与原物料相同') };
      }
      const operator = action.operator ?? '审单员';
      if (line.assignedLogicalWarehouseId && line.materialType !== 'VIRTUAL_CARD') {
        applyInventoryEvent(draft, {
          eventType: 'RESERVE_RELEASE',
          logicalWarehouseId: line.assignedLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.qty,
          refDoc: {
            docType: 'SALES_ORDER',
            docId: order.id,
            docNo: order.orderNo,
            label: '商品替换释库',
          },
          operator,
          remark: `商品替换释放原物料 ${line.baseMaterialCode} 预占`,
        });
        line.assignedLogicalWarehouseId = undefined;
      }

      const oldCode = line.baseMaterialCode;
      const oldName = line.materialName;
      line.baseMaterialCode = newMat.code;
      line.materialName = newMat.name;
      line.materialType = newMat.materialType;
      line.unitStandardPriceCents = newMat.standardPriceCents;
      order.replacementHistory = [
        {
          id: `REP-${Date.now()}`,
          replacedAt: ts,
          operator,
          lineId: line.lineId,
          oldMaterialCode: oldCode,
          oldMaterialName: oldName,
          newMaterialCode: newMat.code,
          newMaterialName: newMat.name,
          qty: line.qty,
          reason: action.reason?.trim() || '审单客服手工等价替换商品',
        },
        ...(order.replacementHistory ?? []),
      ];

      appendAuditLog(draft, {
        module: 'orders',
        action: 'ORDER_REPLACE_ITEM',
        operator,
        refDoc: { docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' },
        summary: `订单 ${order.orderNo} 明细替换：${oldCode} → ${newMat.code}（×${line.qty}），原因：${
          action.reason?.trim() || '人工替换'
        }`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'ORDER_ITEM_REPLACED',
          `已将订单 ${order.orderNo} 中的 ${oldCode} 替换为 ${newMat.code}（${newMat.name}）`,
        ),
      };
    }

    case 'ORDER_AUDIT_APPROVE': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (order.status !== 'PENDING_AUDIT' && order.status !== 'REAUDIT') {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_AUDIT', `订单 ${order.orderNo} 当前状态(${order.status})不可审核通过`),
        };
      }
      if (order.exceptionReason) {
        return {
          state: draft,
          result: failResult('BLOCKED_BY_EXCEPTION', `订单存在未修复异常：${order.exceptionReason}`),
        };
      }

      // 先释放暂审阶段可能持有的旧预占，再走正式寻仓并锁定目标仓预占
      const operator = action.operator ?? '审单员';
      releaseOrderReservations(draft, order, operator, '人工审单重分配预占');

      const routingRule = draft.strategies
        .filter((r) => r.category === 'WAREHOUSE_ROUTING' && r.enabled)
        .sort((a, b) => a.priority - b.priority)[0];
      const sourcing = runSourcingEngine(
        order,
        order.items,
        draft,
        routingRule?.action as Record<string, unknown> | undefined,
        { allowNegativeStock: draft.ops.settings.allowNegativeStockAudit },
      );

      if (!sourcing.ok || sourcing.allocations.length === 0) {
        order.status = 'OUT_OF_STOCK';
        return {
          state: draft,
          result: failResult('OUT_OF_STOCK_ON_AUDIT', `审核拦截：${sourcing.reason}`),
        };
      }

      order.auditedAt = ts;
      order.auditorName = operator;
      order.reauditReason = undefined;

      const foRes = createFulfillmentsFromSourcing(draft, order, sourcing, undefined, operator);
      if (!foRes.ok) {
        return { state: draft, result: failResult(foRes.code, foRes.message) };
      }

      const allVirtualShipped = foRes.fulfillments.every((f) => f.status === 'SHIPPED');
      order.status = allVirtualShipped ? 'SHIPPED' : 'PENDING_SHIPMENT';
      if (allVirtualShipped) {
        order.shippedAt = ts;
        createReceivableBillForOrder(draft, order, 'AR', { operator, timestamp: ts });
      }

      appendAuditLog(draft, {
        module: 'orders',
        action: 'ORDER_AUDIT_APPROVE',
        operator,
        refDoc: { docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' },
        summary: `人工审核通过 ${order.orderNo}，生成 ${foRes.fulfillments.length} 张履约单`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'ORDER_AUDITED',
          `订单 ${order.orderNo} 审核通过，已寻仓生成履约单 ${foRes.fulfillments.map((f) => f.fulfillmentNo).join('、')}`,
          {
            primaryDoc: { docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' },
          },
        ),
      };
    }

    case 'ORDER_REVERSE_AUDIT': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (!['AUDITED', 'PENDING_ROUTING', 'ROUTED', 'PENDING_SHIPMENT'].includes(order.status)) {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_REVERSE_AUDIT', `订单 ${order.orderNo} 当前状态(${order.status})不支持反审核`),
        };
      }

      const activeFulfillments = draft.orders.fulfillments.filter(
        (f) => f.orderId === order.id && f.status !== 'CANCELLED' && f.status !== 'REROUTED_CLOSED',
      );
      const allowStoreAccepted = draft.ops.settings.storeReverseAuditCutoffNode === 'BEFORE_SHIP';
      const allowedReverseStatuses = new Set<FulfillmentOrder['status']>([
        'CREATED',
        'DISPATCHED_WMS',
        'PICKING_PACKING',
        'STORE_PENDING_ACCEPT',
        ...(allowStoreAccepted ? (['STORE_ACCEPTED'] as FulfillmentOrder['status'][]) : []),
      ]);

      const blockedFo = activeFulfillments.find((f) => !allowedReverseStatuses.has(f.status));
      if (blockedFo) {
        return {
          state: draft,
          result: failResult(
            'REVERSE_AUDIT_BLOCKED_BY_WMS',
            `履约单 ${blockedFo.fulfillmentNo} 已处于 ${blockedFo.status}（打单/称重/出库阶段），严禁反审核撤销`,
          ),
        };
      }

      const operator = action.operator ?? '审单主管';
      for (const fo of activeFulfillments) {
        appendApiLog(draft, {
          channelGroup: 'WMS',
          direction: 'OUTBOUND',
          interfaceName: 'WMS_CANCEL_REQUEST',
          refDocNo: fo.fulfillmentNo,
          status: 'SUCCESS',
          payloadSummary: `反审核撤回发货单 ${fo.fulfillmentNo}（原因：${action.reason ?? '运营反审修改'}）`,
          createdAt: ts,
        });
      }

      releaseOrderReservations(draft, order, operator, action.reason ?? '人工反审核释放预占');
      order.status = 'PENDING_AUDIT';
      order.auditedAt = undefined;
      order.auditorName = undefined;

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: '人工反审核撤回成功，回到待审状态',
        detail: `已撤销 ${activeFulfillments.length} 张未出库履约单并释放仓内预占（${action.reason ?? '改仓/改商品'}）`,
        status: 'WARNING',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator,
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult('ORDER_REVERSE_AUDITED', `订单 ${order.orderNo} 已反审核撤销原履约单并释放库存预占`),
      };
    }

    case 'ORDER_HOLD': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (!['PENDING_AUDIT', 'AUDITED', 'ROUTED', 'OUT_OF_STOCK'].includes(order.status)) {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_HOLD', `订单 ${order.orderNo} 状态(${order.status})不可手工Hold挂起`),
        };
      }
      order.status = 'HOLD';
      order.holdReasonCode = action.holdReasonCode;
      order.holdReasonLabel = action.holdReasonLabel ?? action.holdReasonCode;
      order.holdReleaseAt = action.durationMinutes
        ? new Date(Date.now() + action.durationMinutes * 60_000).toISOString()
        : undefined;
      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'STRATEGY_HIT',
        title: `手工Hold挂起（${order.holdReasonLabel}）`,
        detail: `原因码：${action.holdReasonCode}`,
        status: 'WARNING',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator: action.operator ?? '审单员',
        timestamp: ts,
      });
      return {
        state: draft,
        result: okResult('ORDER_HELD', `订单 ${order.orderNo} 已挂起至 Hold 暂存池`),
      };
    }

    case 'ORDER_RELEASE_HOLD': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (order.status !== 'HOLD') {
        return { state: draft, result: failResult('NOT_IN_HOLD', `订单 ${order.orderNo} 当前不处于 Hold 状态`) };
      }
      if (
        !action.bypassPresaleGuard &&
        (order.presaleBalancePaid === false ||
          (order.holdReasonCode === 'HOLD_PRESALE_BALANCE' && order.presaleBalancePaid !== true))
      ) {
        return {
          state: draft,
          result: failResult(
            'PRESALE_BALANCE_UNPAID',
            `预售订单 ${order.orderNo} 尚未付清尾款，禁止从通用Hold池直接放行；请前往「缺货/预售专题」登记尾款到账后再释放。`,
          ),
        };
      }

      const operator = action.operator ?? '审单员';
      releaseOrderReservations(draft, order, operator, '解Hold重跑管线');
      order.holdReasonCode = undefined;
      order.holdReasonLabel = undefined;
      order.holdReleaseAt = undefined;
      order.status = 'PENDING_AUDIT';

      // 解Hold后强制跳过已被人工放行的 HOLD 规则直接寻仓审核
      const routingRule = draft.strategies
        .filter((r) => r.category === 'WAREHOUSE_ROUTING' && r.enabled)
        .sort((a, b) => a.priority - b.priority)[0];
      const sourcing = runSourcingEngine(
        order,
        order.items,
        draft,
        routingRule?.action as Record<string, unknown> | undefined,
      );
      if (sourcing.ok && sourcing.allocations.length > 0) {
        order.auditedAt = ts;
        order.auditorName = operator;
        const foRes = createFulfillmentsFromSourcing(draft, order, sourcing, undefined, operator);
        if (foRes.ok) {
          order.status = foRes.fulfillments.every((f) => f.status === 'SHIPPED')
            ? 'SHIPPED'
            : 'PENDING_SHIPMENT';
        }
      } else {
        order.status = 'OUT_OF_STOCK';
      }

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'STRATEGY_HIT',
        title: '解除Hold挂起并自动重推履约',
        detail: `已解除挂起状态，当前推进至 ${order.status}`,
        status: 'SUCCESS',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator,
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult('HOLD_RELEASED', `订单 ${order.orderNo} 已解除 Hold，推进至 ${order.status}`),
      };
    }

    case 'ORDER_REAUDIT_APPROVE': {
      return handleOrderAction(draft, {
        type: 'ORDER_AUDIT_APPROVE',
        orderId: action.orderId,
        operator: action.operator ?? '风控复审专员',
      });
    }

    case 'ORDER_REAUDIT_CANCEL_SCALPER': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (order.status !== 'REAUDIT') {
        return { state: draft, result: failResult('NOT_IN_REAUDIT', '仅复审订单支持判刷单关闭') };
      }
      const operator = action.operator ?? '风控复审专员';
      releaseOrderReservations(draft, order, operator, '确认黄牛刷单关闭并释放预占');
      order.status = 'CANCELLED';
      if (!order.tags.includes('TAG_SCALPER_CONFIRMED')) {
        order.tags.push('TAG_SCALPER_CONFIRMED');
      }
      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'STRATEGY_HIT',
        title: '复审判定恶意刷单并关闭订单',
        detail: '已关闭订单并全额释放预占库存，恢复店铺可售镜像',
        status: 'ERROR',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator,
        timestamp: ts,
      });
      return {
        state: draft,
        result: okResult('SCALPER_CANCELLED', `订单 ${order.orderNo} 已判定为黄牛刷单并关闭，预占库存已释放`),
      };
    }

    case 'ORDER_FIX_EXCEPTION_AND_RERUN': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (order.status !== 'EXCEPTION') {
        return { state: draft, result: failResult('NOT_IN_EXCEPTION', '该订单当前不处于异常池状态') };
      }
      if (action.receiverName) {
        order.receiverName = action.receiverName;
      }
      if (action.receiverProvince) {
        order.receiverProvince = action.receiverProvince;
      }
      if (action.receiverCity) {
        order.receiverCity = action.receiverCity;
      }
      if (action.receiverDistrict) {
        order.receiverDistrict = action.receiverDistrict;
      }
      if (action.receiverAddress) {
        order.receiverAddress = action.receiverAddress;
      }
      if (action.sellerRemark !== undefined) {
        order.sellerRemark = action.sellerRemark;
      }
      if (action.specifiedCarrierCode) {
        order.specifiedCarrierCode = action.specifiedCarrierCode;
      }
      order.exceptionReason = undefined;
      order.status = 'PENDING_AUDIT';
      const outcome = commitPipelineOnOrder(draft, order, action.operator ?? '异常处理专员');
      return {
        state: draft,
        result: okResult(
          'EXCEPTION_FIXED_AND_RERUN',
          `异常订单 ${order.orderNo} 已修复并重跑策略管线，当前状态：${outcome.finalStatus}`,
          { sideEffects: outcome.sideEffects },
        ),
      };
    }

    case 'ORDER_RERUN_PIPELINE': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (!['PENDING_AUDIT', 'OUT_OF_STOCK', 'EXCEPTION'].includes(order.status)) {
        return {
          state: draft,
          result: failResult('CANNOT_RERUN_PIPELINE', `订单 ${order.orderNo} 当前状态(${order.status})不可重跑策略管线`),
        };
      }
      releaseOrderReservations(draft, order, action.operator ?? '审单员', '重跑策略管线');
      order.status = 'PENDING_AUDIT';
      const outcome = commitPipelineOnOrder(draft, order, action.operator ?? '审单员');
      return {
        state: draft,
        result: okResult(
          'PIPELINE_RERUN_DONE',
          `订单 ${order.orderNo} 已按最新策略重算完成，当前状态：${outcome.finalStatus}`,
          { sideEffects: outcome.sideEffects },
        ),
      };
    }

    case 'ORDER_SPLIT_BY_STOCK': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (order.status !== 'OUT_OF_STOCK' && order.status !== 'PENDING_AUDIT') {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_STOCK_SPLIT', '仅缺货或待审订单可执行按库存拆单'),
        };
      }

      const operator = action.operator ?? '审单员';
      const sourcing = runSourcingEngine(order, order.items, draft, undefined, {
        splitByStockEnabled: true,
      });

      if (sourcing.allocations.length === 0) {
        return {
          state: draft,
          result: failResult('NO_IN_STOCK_ITEMS', '该订单所有商品在全网正品仓均无可用现货，无法按库存拆发，请执行缺货转采购'),
        };
      }

      const foRes = createFulfillmentsFromSourcing(draft, order, sourcing, undefined, operator);
      if (!foRes.ok) {
        return { state: draft, result: failResult(foRes.code, foRes.message) };
      }

      order.auditedAt = ts;
      order.auditorName = operator;
      order.status = sourcing.shortageItems.length > 0 ? 'PARTIALLY_SHIPPED' : 'PENDING_SHIPMENT';

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'WAREHOUSE_ROUTE',
        title: '按库存拆单先发现货成功',
        detail: `已将现货拆分生成 ${foRes.fulfillments.length} 张发货单，剩余缺口 ${sourcing.shortageItems.length} 项待补货`,
        status: 'SUCCESS',
        linkedDocs: foRes.fulfillments.map((f) => ({
          docType: 'FULFILLMENT',
          docId: f.id,
          docNo: f.fulfillmentNo,
          label: '现货子发货单',
        })),
        operator,
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult(
          'ORDER_SPLIT_BY_STOCK_DONE',
          `已按现货库存拆分生成 ${foRes.fulfillments.length} 张履约单先发`,
        ),
      };
    }

    case 'ORDER_MANUAL_SPLIT': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (!['PENDING_AUDIT', 'HOLD', 'OUT_OF_STOCK', 'AUDITED'].includes(order.status)) {
        return { state: draft, result: failResult('INVALID_STATUS_FOR_SPLIT', '已推仓或已出库订单请先反审核后再拆单') };
      }
      const splitSet = new Set(action.splitLineIds);
      const splitLines = order.items.filter((i) => splitSet.has(i.lineId));
      const keepLines = order.items.filter((i) => !splitSet.has(i.lineId));
      if (splitLines.length === 0 || keepLines.length === 0) {
        return { state: draft, result: failResult('INVALID_SPLIT_SELECTION', '拆单必须保留至少 1 行在原单且拆出至少 1 行') };
      }

      const splitPaid = splitLines.reduce((s, l) => s + l.apportionedAmountCents, 0);
      const splitGoods = splitLines.reduce((s, l) => s + l.unitStandardPriceCents * l.qty, 0);
      const childId = nextEntityId(draft, 'SO');
      const childNo = nextSequenceNo(draft, 'SO', ts);

      const childOrder: SalesOrder = {
        ...structuredClone(order),
        id: childId,
        orderNo: childNo,
        platformOrderNo: `${order.platformOrderNo}-S1`,
        items: splitLines,
        goodsTotalCents: Math.max(splitGoods, splitPaid),
        discountTotalCents: Math.max(0, splitGoods - splitPaid),
        freightCents: 0,
        paidAmountCents: splitPaid,
        fulfillmentIds: [],
        afterSalesIds: [],
        receivableBillIds: [],
        invoiceIds: [],
        sellerRemark: `${order.sellerRemark ? `${order.sellerRemark}；` : ''}由 ${order.orderNo} 人工拆单生成`,
        createdAt: ts,
      };

      order.items = keepLines;
      order.paidAmountCents = Math.max(0, order.paidAmountCents - splitPaid);
      order.goodsTotalCents = Math.max(
        order.paidAmountCents,
        keepLines.reduce((s, l) => s + l.unitStandardPriceCents * l.qty, 0),
      );
      order.discountTotalCents = Math.max(0, order.goodsTotalCents - order.paidAmountCents);

      draft.orders.salesOrders.unshift(childOrder);

      return {
        state: draft,
        result: okResult(
          'ORDER_MANUAL_SPLIT_DONE',
          `已将 ${splitLines.length} 行拆出至新子订单 ${childNo}`,
          {
            data: childOrder,
            primaryDoc: { docType: 'SALES_ORDER', docId: childId, docNo: childNo, label: '拆分新订单' },
          },
        ),
      };
    }

    case 'ORDER_MERGE': {
      if (action.orderIds.length < 2) {
        return { state: draft, result: failResult('NEED_AT_LEAST_TWO_ORDERS', '人工合单至少需要勾选 2 笔订单') };
      }
      const targets = action.orderIds
        .map((id) => draft.orders.salesOrders.find((o) => o.id === id || o.orderNo === id))
        .filter((o): o is SalesOrder => Boolean(o));

      if (targets.length < 2) {
        return { state: draft, result: failResult('ORDERS_NOT_FOUND', '部分待合订单不存在') };
      }

      const primary = targets[0];
      const others = targets.slice(1);
      for (const o of targets) {
        if (!['PENDING_AUDIT', 'HOLD', 'AUDITED'].includes(o.status)) {
          return {
            state: draft,
            result: failResult('CANNOT_MERGE_DISPATCHED', `订单 ${o.orderNo} 状态(${o.status})不可合并`),
          };
        }
        if (o.shopId !== primary.shopId || o.receiverAddress !== primary.receiverAddress) {
          return {
            state: draft,
            result: failResult('MERGE_MISMATCH', `订单 ${o.orderNo} 与主单 ${primary.orderNo} 店铺或收货地址不一致，禁止合单`),
          };
        }
      }

      for (const sec of others) {
        primary.items.push(...sec.items);
        primary.goodsTotalCents += sec.goodsTotalCents;
        primary.discountTotalCents += sec.discountTotalCents;
        primary.freightCents += sec.freightCents;
        primary.paidAmountCents += sec.paidAmountCents;
        primary.tags = Array.from(new Set([...primary.tags, ...sec.tags]));
        sec.status = 'CANCELLED';
        sec.sellerRemark = `已合并至主订单 ${primary.orderNo}`;
      }

      return {
        state: draft,
        result: okResult(
          'ORDERS_MERGED',
          `已将 ${others.map((o) => o.orderNo).join('、')} 合并至主单 ${primary.orderNo}`,
          {
            primaryDoc: { docType: 'SALES_ORDER', docId: primary.id, docNo: primary.orderNo, label: '合并后主单' },
          },
        ),
      };
    }

    case 'ORDER_CHANGE_WAREHOUSE_CARRIER': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      }
      if (['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status)) {
        return { state: draft, result: failResult('ORDER_IMMUTABLE', '已发货/已完成/已取消订单不可改仓改物流') };
      }

      const operator = action.operator ?? '审单员';
      if (action.carrierCode) {
        order.specifiedCarrierCode = action.carrierCode;
      }

      const activeFo = draft.orders.fulfillments.find(
        (f) => f.orderId === order.id && !['CANCELLED', 'REROUTED_CLOSED', 'SHIPPED'].includes(f.status),
      );

      if (activeFo) {
        if (action.carrierCode) {
          activeFo.carrierCode = action.carrierCode;
        }
        if (action.physicalWarehouseId && action.physicalWarehouseId !== activeFo.physicalWarehouseId) {
          const newPw = findPhysicalWarehouse(draft, action.physicalWarehouseId);
          const newGoodLw = newPw ? findGoodLogicalWarehouse(draft, newPw.id) : undefined;
          if (!newPw || !newGoodLw) {
            return { state: draft, result: failResult('WAREHOUSE_NOT_FOUND', '目标仓库不存在或无正品逻辑仓') };
          }
          // 先校验目标仓可用库存，再释放原仓并锁新仓
          for (const it of activeFo.items) {
            const targetInv = draft.inventory.logicalInventories.find(
              (li) =>
                li.logicalWarehouseId === newGoodLw.id &&
                li.baseMaterialCode === it.baseMaterialCode,
            );
            if ((targetInv?.availableQty ?? 0) < it.qty) {
              return {
                state: draft,
                result: failResult(
                  'TARGET_WH_SHORTAGE',
                  `目标仓 ${newPw.name} 物料 ${it.baseMaterialCode} 可用库存不足，无法改仓`,
                ),
              };
            }
          }
          const foRef: DocumentRef = {
            docType: 'FULFILLMENT',
            docId: activeFo.id,
            docNo: activeFo.fulfillmentNo,
            label: '改仓履约单',
          };
          for (const it of activeFo.items) {
            applyInventoryEvent(draft, {
              eventType: 'RESERVE_RELEASE',
              logicalWarehouseId: activeFo.logicalWarehouseId,
              baseMaterialCode: it.baseMaterialCode,
              qty: it.qty,
              refDoc: foRef,
              operator,
              remark: `手工改仓至 ${newPw.name} 释放原预占`,
            });
            applyInventoryEvent(draft, {
              eventType: 'ORDER_RESERVE',
              logicalWarehouseId: newGoodLw.id,
              baseMaterialCode: it.baseMaterialCode,
              qty: it.qty,
              refDoc: foRef,
              operator,
              remark: `手工改仓至 ${newPw.name} 重新预占`,
            });
          }
          activeFo.physicalWarehouseId = newPw.id;
          activeFo.logicalWarehouseId = newGoodLw.id;
          activeFo.fulfillmentNodeType =
            newPw.type === 'STORE_WAREHOUSE' ? 'STORE_O2O' : 'WAREHOUSE';
        }
      }

      return {
        state: draft,
        result: okResult('WAREHOUSE_CARRIER_UPDATED', `已更新订单 ${order.orderNo} 履约仓/物流承运商`),
      };
    }

    case 'ORDER_ADD_TAG': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      if (!order.tags.includes(action.tagCode)) {
        order.tags.push(action.tagCode);
      }
      return { state: draft, result: okResult('TAG_ADDED', `已为订单 ${order.orderNo} 添加标签 ${action.tagCode}`) };
    }

    case 'ORDER_REMOVE_TAG': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      order.tags = order.tags.filter((t) => t !== action.tagCode);
      return { state: draft, result: okResult('TAG_REMOVED', `已移除订单 ${order.orderNo} 标签 ${action.tagCode}`) };
    }

    case 'ORDER_CANCEL': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      if (order.status === 'CANCELLED') {
        return { state: draft, result: failResult('ALREADY_CANCELLED', '订单已取消') };
      }
      const shippedFo = draft.orders.fulfillments.find(
        (f) => f.orderId === order.id && f.status === 'SHIPPED',
      );
      if (shippedFo) {
        return {
          state: draft,
          result: failResult(
            'CANNOT_CANCEL_SHIPPED_ORDER',
            `订单存在已出库发货单 ${shippedFo.fulfillmentNo}，请走逆向售后退货或包裹追回流程`,
          ),
        };
      }

      const operator = action.operator ?? '客服专员';
      releaseOrderReservations(draft, order, operator, action.reason ?? '订单取消释放预占');
      order.status = 'CANCELLED';

      // 若已存在应收单则生成应退单冲销并检查红冲
      const hasAr = draft.finance.receivableBills.some(
        (b) => b.orderId === order.id && b.direction === 'AR',
      );
      if (hasAr) {
        createReceivableBillForOrder(draft, order, 'AP_REFUND', { operator, timestamp: ts });
      }
      autoTriggerRedInvoiceIfNeeded(draft, order.id, action.reason ?? '订单取消自动红冲', operator);

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: '订单已取消并全额释放预占库存',
        detail: action.reason ?? '审前取消或拦截撤单关闭',
        status: 'WARNING',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator,
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult('ORDER_CANCELLED', `订单 ${order.orderNo} 已取消并释放全部预占库存`),
      };
    }

    case 'ORDER_CONFIRM_RECEIPT': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };
      if (order.status !== 'SHIPPED') {
        return { state: draft, result: failResult('NOT_SHIPPED', `订单 ${order.orderNo} 尚未全部发货，无法确认收货`) };
      }

      order.status = 'COMPLETED';
      order.completedAt = ts;
      for (const pkg of draft.orders.packages) {
        if (pkg.orderId === order.id && pkg.status !== 'SIGNED') {
          pkg.status = 'SIGNED';
          pkg.lastUpdateAt = ts;
          pkg.traces.push({
            time: ts,
            location: `${order.receiverProvince}${order.receiverCity}`,
            description: '买家已确认收货签收',
          });
        }
      }

      // 确保存在应收单
      createReceivableBillForOrder(draft, order, 'AR', {
        operator: action.operator ?? 'SYSTEM_ENGINE',
        timestamp: ts,
      });

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FINANCE_RECONCILE',
        title: '买家确认收货完成，进入自动核销与开票窗口',
        detail: '订单流转至 COMPLETED 终态，应收单已就绪待平台实收流水核销',
        status: 'SUCCESS',
        linkedDocs: [{ docType: 'SALES_ORDER', docId: order.id, docNo: order.orderNo, label: '销售订单' }],
        operator: action.operator ?? '系统签收同步',
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult('ORDER_COMPLETED', `订单 ${order.orderNo} 已确认收货完成`),
      };
    }

    case 'ORDER_CONVERT_SHORTAGE_TO_PO': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到销售订单') };

      // 防止同一缺货订单重复生成多张有效转采 PO
      const existingPo = draft.supplyPromo.purchaseOrders.find(
        (p) => p.status !== 'CANCELLED' && p.sourceShortageOrderIds.includes(order.id),
      );
      if (existingPo) {
        return {
          state: draft,
          result: failResult(
            'DUPLICATE_SHORTAGE_PO',
            `缺货单 ${order.orderNo} 已关联有效补货采购单 ${existingPo.poNo}，禁止重复转采`,
          ),
        };
      }

      const shop = findShop(draft, order.shopId);
      const targetWhId = shop?.defaultPhysicalWarehouseId ?? 'WH-EC-SH';
      const targetLw = findGoodLogicalWarehouse(draft, targetWhId);
      if (!targetLw) {
        return { state: draft, result: failResult('GOOD_LW_NOT_FOUND', '未找到目标补货中心仓') };
      }

      // 按物料聚合未发净需求并仅对净缺口 > 0 的物料按净缺口下单
      const requiredByMat = new Map<string, { qty: number; fallbackName: string; fallbackPrice: number }>();
      for (const item of order.items) {
        if (item.materialType === 'VIRTUAL_CARD') continue;
        const remainNeed = Math.max(0, item.qty - item.shippedQty);
        if (remainNeed <= 0) continue;
        const prev = requiredByMat.get(item.baseMaterialCode);
        if (prev) {
          prev.qty += remainNeed;
        } else {
          requiredByMat.set(item.baseMaterialCode, {
            qty: remainNeed,
            fallbackName: item.materialName,
            fallbackPrice: item.unitStandardPriceCents,
          });
        }
      }

      const poLines: PurchaseOrder['lines'] = [];
      for (const [code, req] of requiredByMat.entries()) {
        const inv = draft.inventory.logicalInventories.find(
          (li) => li.logicalWarehouseId === targetLw.id && li.baseMaterialCode === code,
        );
        const shortage = Math.max(0, req.qty - (inv?.availableQty ?? 0));
        if (shortage > 0) {
          const mat = findMaterial(draft, code);
          poLines.push({
            baseMaterialCode: code,
            materialName: mat?.name ?? req.fallbackName,
            orderQty: shortage,
            receivedQty: 0,
            unitCostCents: mat?.costPriceCents ?? Math.round(req.fallbackPrice * 0.6),
          });
        }
      }

      if (poLines.length === 0) {
        return { state: draft, result: failResult('NO_SHORTAGE_TO_PO', '当前目标仓已满足该订单库存，无需缺货转采') };
      }

      const supplier = draft.master.partners.find((p) => p.partnerType === 'SUPPLIER');
      const poId = nextEntityId(draft, 'PO');
      const poNo = nextSequenceNo(draft, 'PO', ts);
      const totalAmountCents = poLines.reduce((s, l) => s + l.orderQty * l.unitCostCents, 0);

      const po: PurchaseOrder = {
        id: poId,
        poNo,
        source: 'SHORTAGE_CONVERT',
        supplierId: supplier?.id ?? 'SUP-01',
        supplierName: supplier?.name ?? '深圳芯能精密电子有限公司',
        targetWarehouseId: targetWhId,
        targetLogicalWarehouseId: targetLw.id,
        sourceShortageOrderIds: [order.id],
        lines: poLines,
        totalAmountCents,
        status: 'DRAFT',
        operator: action.operator ?? '供应链采购员',
        createdAt: ts,
      };
      draft.supplyPromo.purchaseOrders.unshift(po);

      const poRef: DocumentRef = {
        docType: 'PURCHASE_ORDER',
        docId: poId,
        docNo: poNo,
        label: '缺货转采PO',
        statusText: 'DRAFT',
      };
      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'INVENTORY_RESERVE',
        title: `一键缺货转采购单 ${poNo}`,
        detail: `已按缺口向 ${po.supplierName} 下达采购草稿，入库后将自动重算解锁本单`,
        status: 'INFO',
        linkedDocs: [poRef],
        operator: action.operator ?? '供应链采购员',
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult('SHORTAGE_CONVERTED_TO_PO', `已由缺货单 ${order.orderNo} 一键生成采购单 ${poNo}`, {
          data: po,
          primaryDoc: poRef,
        }),
      };
    }
  }
}

// ==================== 逆向售后三轨、拦截追回与 SN 质检防调包 ====================

type AfterSalesAction = Extract<
  OmsAction,
  | { type: 'AFTERSALES_CREATE' }
  | { type: 'AFTERSALES_APPROVE' }
  | { type: 'AFTERSALES_REJECT' }
  | { type: 'AFTERSALES_SUBMIT_RETURN_WAYBILL' }
  | { type: 'AFTERSALES_EXECUTE_QC' }
  | { type: 'AFTERSALES_RETURN_TO_SENDER' }
  | { type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK' }
>;

function completeRefundSettlementFlow(
  draft: OmsStoreState,
  asOrder: AfterSalesOrder,
  order: SalesOrder,
  operator: string,
  ts: string,
): string[] {
  const effects: string[] = [];
  const apBill = createReceivableBillForOrder(draft, order, 'AP_REFUND', {
    amountOverrideCents: asOrder.refundAmountCents,
    afterSalesId: asOrder.id,
    operator,
    timestamp: ts,
  });
  const settle = createRefundSettlement(draft, {
    afterSalesId: asOrder.id,
    afterSalesNo: asOrder.afterSalesNo,
    orderId: order.id,
    orderNo: order.orderNo,
    shopId: order.shopId,
    amountCents: asOrder.refundAmountCents,
    autoConfirm: true,
    operator,
    timestamp: ts,
  });
  effects.push(`生成应退单 ${apBill.billNo} 与退款结算单 ${settle.settlementNo}`);

  const redInv = autoTriggerRedInvoiceIfNeeded(
    draft,
    order.id,
    `售后单 ${asOrder.afterSalesNo} 退款完成自动数电红冲`,
    operator,
    {
      refundAmountCents: asOrder.refundAmountCents,
      isFullRefund:
        asOrder.refundAmountCents >= order.paidAmountCents &&
        asOrder.type !== 'COMPENSATE',
      isCompensation: asOrder.type === 'COMPENSATE',
    },
  );
  if (redInv) {
    effects.push(`原单已开蓝票，自动触发数电红冲 ${redInv.docNo}`);
  }
  asOrder.status = 'COMPLETED';
  asOrder.updatedAt = ts;
  return effects;
}

function advanceApprovedAfterSales(
  draft: OmsStoreState,
  asOrder: AfterSalesOrder,
  order: SalesOrder,
  options: {
    returnWarehouseId?: string;
    operator: string;
    forceInterceptMode?: 'WMS_INTERCEPT_SUCCESS' | 'SHIPPED_RECALL';
  },
): { message: string; sideEffects: string[]; primaryDoc: DocumentRef } {
  const ts = nowIso();
  const { operator } = options;
  const sideEffects: string[] = [];
  const asRef: DocumentRef = {
    docType: 'AFTER_SALES',
    docId: asOrder.id,
    docNo: asOrder.afterSalesNo,
    label: '售后申请单',
  };

  const allActiveFos = draft.orders.fulfillments.filter(
    (f) => f.orderId === order.id && f.status !== 'CANCELLED' && f.status !== 'REROUTED_CLOSED',
  );
  const targetFo =
    (asOrder.targetFulfillmentId
      ? draft.orders.fulfillments.find((f) => f.id === asOrder.targetFulfillmentId)
      : undefined) ?? allActiveFos[0];

  const shopChannelCfg = draft.ops.channelConfigs.find(
    (c) => c.targetType === 'SHOP' && c.targetId === order.shopId,
  );
  const allowWmsIntercept = shopChannelCfg?.allowWmsIntercept ?? true;

  // 分支 A：仅退款与已推仓拦截追回（遍历全部活跃履约单，分别处理未发撤单与已发追回）
  if (asOrder.type === 'REFUND_ONLY') {
    const fosToProcess = allActiveFos.length > 0 ? allActiveFos : targetFo ? [targetFo] : [];
    const shippedFos = fosToProcess.filter(
      (f) =>
        f.status === 'SHIPPED' ||
        f.status === 'INTERCEPT_FAILED_SHIPPED' ||
        options.forceInterceptMode === 'SHIPPED_RECALL',
    );
    const pushedUnshippedFos = fosToProcess.filter(
      (f) =>
        !shippedFos.includes(f) &&
        ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED', 'STORE_PENDING_ACCEPT', 'STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(f.status),
    );
    const createdOnlyFos = fosToProcess.filter(
      (f) => !shippedFos.includes(f) && !pushedUnshippedFos.includes(f),
    );

    // 情况 A1：全部未推仓（无已推仓、无已出库）→ 直接秒撤并全额退款
    if (shippedFos.length === 0 && pushedUnshippedFos.length === 0) {
      releaseOrderReservations(draft, order, operator, `售后单 ${asOrder.afterSalesNo} 未推仓秒撤`);
      order.status = 'CANCELLED';
      const finEffects = completeRefundSettlementFlow(draft, asOrder, order, operator, ts);
      sideEffects.push('未推仓秒撤原单并全额释放预占库存', ...finEffects);

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `未推仓仅退款秒撤完成（${asOrder.afterSalesNo}）`,
        detail: '已撤销未下发发货单、释放逻辑仓预占并下发原路退款',
        status: 'WARNING',
        linkedDocs: [asRef],
        operator,
        timestamp: ts,
      });
      asRef.statusText = asOrder.status;
      return { message: `售后单 ${asOrder.afterSalesNo} 已未推仓秒撤并完成退款`, sideEffects, primaryDoc: asRef };
    }

    // 检查店铺「允许发起WMS出库拦截」开关：若关闭且存在已推仓未出库单且非强制模拟，阻断自动拦截转人工处理
    if (
      !allowWmsIntercept &&
      pushedUnshippedFos.length > 0 &&
      shippedFos.length === 0 &&
      !options.forceInterceptMode
    ) {
      asOrder.status = 'PENDING_MANUAL_AUDIT';
      asOrder.updatedAt = ts;
      sideEffects.push(`店铺 ${order.shopId} 已关闭「允许WMS出库拦截（allowWmsIntercept=false）」，已阻断自动撤单并转人工处理`);
      asRef.statusText = asOrder.status;
      return {
        message: `店铺渠道策略已关闭 WMS 拦截开关，售后单 ${asOrder.afterSalesNo} 已转人工审单处理`,
        sideEffects,
        primaryDoc: asRef,
      };
    }

    // 先撤销所有尚未出库的未推仓/已推仓子履约单（仅在允许 WMS 拦截或未推仓时）
    const cancellableFos = allowWmsIntercept
      ? [...createdOnlyFos, ...pushedUnshippedFos]
      : [...createdOnlyFos];
    for (const cFo of cancellableFos) {
      if (cFo.fulfillmentNodeType !== 'VIRTUAL') {
        for (const it of cFo.items) {
          applyInventoryEvent(draft, {
            eventType: 'RESERVE_RELEASE',
            logicalWarehouseId: cFo.logicalWarehouseId,
            baseMaterialCode: it.baseMaterialCode,
            qty: it.qty,
            refDoc: {
              docType: 'FULFILLMENT',
              docId: cFo.id,
              docNo: cFo.fulfillmentNo,
              label: '履约单撤单释库',
            },
            operator,
            remark: `售后单 ${asOrder.afterSalesNo} 拦截撤单释放预占`,
          });
          const oLine = order.items.find((l) => l.lineId === it.lineId);
          if (oLine && oLine.assignedLogicalWarehouseId === cFo.logicalWarehouseId) {
            oLine.assignedLogicalWarehouseId = undefined;
          }
        }
      }
      const wasPushed = pushedUnshippedFos.includes(cFo);
      cFo.status = 'CANCELLED';
      cFo.wmsSyncStatus = wasPushed ? 'CANCEL_SENT' : cFo.wmsSyncStatus;
      cFo.wmsInterceptReason = `售后单 ${asOrder.afterSalesNo} 拦截撤销成功`;
      if (wasPushed) {
        appendApiLog(draft, {
          channelGroup: 'WMS',
          direction: 'OUTBOUND',
          interfaceName: 'WMS_CANCEL_REQUEST',
          refDocNo: cFo.fulfillmentNo,
          status: 'SUCCESS',
          payloadSummary: `售后单 ${asOrder.afterSalesNo} 发起WMS拦截撤单成功`,
          createdAt: ts,
        });
      }
    }

    // 情况 A2：存在已出库履约单 → 按 fulfillmentId 防重创建包裹追回单并阻断自动退款
    if (shippedFos.length > 0) {
      let primaryRecallRef: DocumentRef = asRef;
      const recallNos: string[] = [];

      for (const sFo of shippedFos) {
        const existingRecall = draft.orders.recallOrders.find(
          (r) => r.fulfillmentId === sFo.id && r.status !== 'FAILED_SIGNED',
        );
        if (existingRecall) {
          asOrder.recallOrderId = asOrder.recallOrderId ?? existingRecall.id;
          asOrder.status = 'RECALL_IN_TRANSIT';
          asOrder.updatedAt = ts;
          recallNos.push(existingRecall.recallNo);
          primaryRecallRef = {
            docType: 'RECALL',
            docId: existingRecall.id,
            docNo: existingRecall.recallNo,
            label: '已有包裹追回单',
            statusText: existingRecall.status,
          };
          sideEffects.push(`发货单 ${sFo.fulfillmentNo} 已存在活跃追回单 ${existingRecall.recallNo}，跳过重复建单防双倍回库`);
          continue;
        }

        sFo.status = 'INTERCEPT_FAILED_SHIPPED';
        sFo.wmsInterceptReason = `售后 ${asOrder.afterSalesNo} 拦截失败，包裹已交快递转追回`;
        const pkg = draft.orders.packages.find((p) => p.fulfillmentId === sFo.id);
        if (pkg) {
          pkg.status = 'RECALL_RETURNING';
          pkg.lastUpdateAt = ts;
          pkg.traces.push({
            time: ts,
            location: '快递干线分拨',
            description: `收到OMS紧急拦截追回指令（${asOrder.afterSalesNo}），快件拦截退回发货仓`,
          });
        }

        const recallId = nextEntityId(draft, 'RC');
        const recallNo = nextSequenceNo(draft, 'RC', ts);
        const recall: RecallOrder = {
          id: recallId,
          recallNo,
          afterSalesId: asOrder.id,
          afterSalesNo: asOrder.afterSalesNo,
          orderId: order.id,
          orderNo: order.orderNo,
          fulfillmentId: sFo.id,
          fulfillmentNo: sFo.fulfillmentNo,
          waybillNo: sFo.waybillNo ?? pkg?.waybillNo ?? 'SF-PENDING-WAYBILL',
          carrierCode: sFo.carrierCode,
          initiator: 'BUYER_REFUND',
          status: 'RECALL_IN_TRANSIT',
          timeline: [
            {
              time: ts,
              action: 'WMS拦截失败转快递追回',
              detail: `发货单 ${sFo.fulfillmentNo} 已称重交承运商 ${sFo.carrierCode}，自动阻断直接退款并建追回单 ${recallNo}`,
            },
          ],
          requestedAt: ts,
        };
        draft.orders.recallOrders.unshift(recall);
        if (!asOrder.recallOrderId) asOrder.recallOrderId = recallId;
        asOrder.status = 'RECALL_IN_TRANSIT';
        asOrder.updatedAt = ts;
        recallNos.push(recallNo);

        const recallRef: DocumentRef = {
          docType: 'RECALL',
          docId: recallId,
          docNo: recallNo,
          label: '包裹追回单',
          statusText: 'RECALL_IN_TRANSIT',
        };
        primaryRecallRef = recallRef;

        appendAlert(draft, {
          alertType: 'ALERT_REFUND_AFTER_SHIP',
          severity: 'HIGH',
          title: `已出库仅退款拦截追回：${order.orderNo}`,
          detail: `发货单 ${sFo.fulfillmentNo} 已交快递，已阻断自动退款并创建追回单 ${recallNo}`,
          refDoc: recallRef,
          createdAt: ts,
        });

        appendJourneyEvent(draft, {
          orderId: order.id,
          stage: 'FULFILLMENT_AND_AFTERSALES',
          title: `WMS拦截失败（已出库），自动建包裹追回单 ${recallNo}`,
          detail: `阻断自动退款防资损，等待快递截回中心仓拆包核验回库后放行退款`,
          status: 'ERROR',
          branchNote: `已出库仅退款拦截失败 → 自动建追回单 ${recallNo}（运单 ${recall.waybillNo}）`,
          linkedDocs: [asRef, recallRef],
          operator,
          timestamp: ts,
        });

        sideEffects.push(
          `WMS回调已出库（INTERCEPT_FAILED_SHIPPED），自动阻断直接退款防资损`,
          `自动生成包裹追回单 ${recallNo} 并推送高优告警`,
        );
      }

      if (cancellableFos.length > 0) {
        sideEffects.push(`同时已秒撤同订单未出库子履约单 ${cancellableFos.map((f) => f.fulfillmentNo).join('、')}`);
      }
      return {
        message: `发货单 ${shippedFos.map((f) => f.fulfillmentNo).join('、')} 已出库拦截失败，已阻断退款并关联包裹追回单 ${recallNos.join('、')}`,
        sideEffects,
        primaryDoc: primaryRecallRef,
      };
    }

    // 情况 A3：全部已推仓未出库单均已拦截撤销成功
    order.status = 'CANCELLED';
    const finEffects = completeRefundSettlementFlow(draft, asOrder, order, operator, ts);
    const cancelledNos = cancellableFos.map((f) => f.fulfillmentNo).join('、');
    sideEffects.push(
      `下发WMS拦截撤单指令并回调成功，发货单 ${cancelledNos} 与主单置 CANCELLED`,
      `全额释放逻辑仓预占库存并刷新店铺镜像`,
      ...finEffects,
    );

    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'FULFILLMENT_AND_AFTERSALES',
      title: `已推仓仅退款WMS拦截成功（${asOrder.afterSalesNo}）`,
      detail: `已拦截撤销发货单 ${cancelledNos}、释放预占库存并完成退款闭环`,
      status: 'WARNING',
      branchNote: `已推仓仅退款 → WMS拦截成功撤销 ${cancelledNos} → 自动退款与红冲检查`,
      linkedDocs: [
        asRef,
        ...cancellableFos.map((f) => ({
          docType: 'FULFILLMENT' as const,
          docId: f.id,
          docNo: f.fulfillmentNo,
          label: '已拦截发货单',
          statusText: 'CANCELLED',
        })),
      ],
      operator,
      timestamp: ts,
    });

    asRef.statusText = asOrder.status;
    return {
      message: `已推仓仅退款拦截成功！原发货单 ${cancelledNos} 已撤销，预占库存已释放并下发退款`,
      sideEffects,
      primaryDoc: asRef,
    };
  }

  // 分支 B：退货退款 / 换货 → 分配退货仓待买家寄回
  if (asOrder.type === 'RETURN_REFUND' || asOrder.type === 'EXCHANGE') {
    const returnWhId =
      options.returnWarehouseId ??
      targetFo?.physicalWarehouseId ??
      findShop(draft, order.shopId)?.defaultPhysicalWarehouseId ??
      'WH-EC-SH';
    asOrder.returnWarehouseId = returnWhId;
    asOrder.rmaNo = asOrder.rmaNo ?? nextSequenceNo(draft, 'RMA', ts);
    asOrder.status = 'WAITING_BUYER_RETURN';
    asOrder.updatedAt = ts;
    sideEffects.push(`已分配退货收货仓 ${returnWhId}（RMA单号 ${asOrder.rmaNo}），等待买家寄回`);
    asRef.statusText = asOrder.status;
    return {
      message: `售后单 ${asOrder.afterSalesNo} 已审核通过并分配退货仓 ${returnWhId}`,
      sideEffects,
      primaryDoc: asRef,
    };
  }

  // 分支 C：补寄单 → 生成补寄履约子单
  if (asOrder.type === 'RESHIP') {
    const reshipRes = ingestAndRunOrder(draft, {
      shopId: order.shopId,
      orderType: 'RESHIP',
      buyerId: order.buyerId,
      buyerName: order.buyerName,
      buyerPhone: order.buyerPhonePlain ?? order.buyerPhoneMasked,
      receiverName: order.receiverName,
      receiverProvince: order.receiverProvince,
      receiverCity: order.receiverCity,
      receiverDistrict: order.receiverDistrict,
      receiverAddress: order.receiverAddress,
      sellerRemark: `售后补寄单 ${asOrder.afterSalesNo} 生成（原单 ${order.orderNo}）`,
      items: asOrder.items.map((it) => ({
        salesProductSkuCode: it.baseMaterialCode,
        qty: it.qty,
        overrideDealTotalCents: 0,
      })),
      operator,
    });
    if (reshipRes.result.ok && reshipRes.result.data?.order) {
      asOrder.reshipOrderId = reshipRes.result.data.order.id;
      asOrder.status = 'RESHIP_FULFILLING';
      asOrder.updatedAt = ts;
      sideEffects.push(`已自动创建补寄子单 ${reshipRes.result.data.order.orderNo}`);
    }
    asRef.statusText = asOrder.status;
    return {
      message: `补寄售后单 ${asOrder.afterSalesNo} 已通过并生成补寄订单`,
      sideEffects,
      primaryDoc: asRef,
    };
  }

  // 分支 D：直赔单
  const finEffects = completeRefundSettlementFlow(draft, asOrder, order, operator, ts);
  asRef.statusText = asOrder.status;
  return {
    message: `直赔单 ${asOrder.afterSalesNo} 已审核生效并下发财务应退`,
    sideEffects: finEffects,
    primaryDoc: asRef,
  };
}

export function handleAfterSalesAction(
  draft: OmsStoreState,
  action: AfterSalesAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'AFTERSALES_CREATE': {
      const { payload } = action;
      const order = draft.orders.salesOrders.find(
        (o) => o.id === payload.orderId || o.orderNo === payload.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到关联原销售订单') };
      }

      if (payload.refundAmountCents < 0 || !Number.isFinite(payload.refundAmountCents)) {
        return { state: draft, result: failResult('INVALID_REFUND_AMOUNT', '售后退款金额必须为非负合法数值') };
      }

      const INVALID_AS_STATUSES = new Set([
        'AUDIT_REJECTED',
        'CLOSED',
        'QC_SN_MISMATCH',
        'RETURN_TO_SENDER',
      ]);
      const effectiveExistingAs = draft.orders.afterSales.filter(
        (a) => a.orderId === order.id && !INVALID_AS_STATUSES.has(a.status),
      );

      // 1. 补寄金额硬守卫：以明细标准价兜底落库，严禁填 0 或 1 分绕过累计补寄额 <= 原实付额
      let effectiveAppliedCents = Math.round(payload.refundAmountCents);
      if (payload.afterSalesType === 'RESHIP') {
        const cumulativeReship = effectiveExistingAs
          .filter((a) => a.type === 'RESHIP')
          .reduce((s, a) => s + a.appliedRefundCents, 0);

        const stdReshipVal = payload.items.reduce((s, it) => {
          const mat = findMaterial(draft, it.baseMaterialCode);
          return s + (mat?.standardPriceCents ?? 0) * it.qty;
        }, 0);
        const currentReshipVal = Math.max(effectiveAppliedCents, stdReshipVal);

        if (cumulativeReship + currentReshipVal > order.paidAmountCents) {
          return {
            state: draft,
            result: failResult(
              'RESHIP_AMOUNT_EXCEEDED',
              `补寄金额守卫拦截：累计补寄额(¥${((cumulativeReship + currentReshipVal) / 100).toFixed(2)})超过原订单实付额(¥${(order.paidAmountCents / 100).toFixed(2)})`,
            ),
          };
        }
        effectiveAppliedCents = currentReshipVal;
      }

      // 2. 退款/退货/直赔累计退款上限守卫：累计有效退款额 <= 原订单实付金额
      if (['REFUND_ONLY', 'RETURN_REFUND', 'COMPENSATE'].includes(payload.afterSalesType)) {
        const cumulativeRefund = effectiveExistingAs
          .filter((a) => ['REFUND_ONLY', 'RETURN_REFUND', 'COMPENSATE'].includes(a.type))
          .reduce((s, a) => s + a.refundAmountCents, 0);
        if (cumulativeRefund + effectiveAppliedCents > order.paidAmountCents) {
          return {
            state: draft,
            result: failResult(
              'REFUND_AMOUNT_EXCEEDED',
              `累计退款上限拦截：已申请/已退(¥${(cumulativeRefund / 100).toFixed(2)}) + 本次(¥${(effectiveAppliedCents / 100).toFixed(2)}) 超过原单实付额(¥${(order.paidAmountCents / 100).toFixed(2)})`,
            ),
          };
        }
      }

      // 3. 按明细行累计退货数量守卫：累计退货件数 <= 原订单行数量
      if (['REFUND_ONLY', 'RETURN_REFUND', 'EXCHANGE'].includes(payload.afterSalesType)) {
        for (const reqItem of payload.items) {
          if (!Number.isInteger(reqItem.qty) || reqItem.qty <= 0) {
            return { state: draft, result: failResult('INVALID_RETURN_QTY', '售后商品件数必须为正整数') };
          }
          const origLine = order.items.find(
            (l) => l.lineId === reqItem.lineId || l.baseMaterialCode === reqItem.baseMaterialCode,
          );
          if (origLine) {
            const cumReturnedQty = effectiveExistingAs
              .filter((a) => ['REFUND_ONLY', 'RETURN_REFUND', 'EXCHANGE'].includes(a.type))
              .reduce(
                (s, a) =>
                  s +
                  a.items
                    .filter(
                      (i) => i.lineId === origLine.lineId || (!i.lineId && i.baseMaterialCode === origLine.baseMaterialCode),
                    )
                    .reduce((ls, i) => ls + i.qty, 0),
                0,
              );
            if (cumReturnedQty + reqItem.qty > origLine.qty) {
              return {
                state: draft,
                result: failResult(
                  'RETURN_QTY_EXCEEDED',
                  `商品 ${origLine.baseMaterialCode} 累计售后件数(${cumReturnedQty + reqItem.qty})超过原单购买数量(${origLine.qty})`,
                ),
              };
            }
          }
        }
      }

      const activeOrderFos = draft.orders.fulfillments.filter(
        (f) => f.orderId === order.id && f.status !== 'CANCELLED' && f.status !== 'REROUTED_CLOSED',
      );
      const targetFo =
        activeOrderFos.find((f) => f.status === 'SHIPPED' || f.status === 'INTERCEPT_FAILED_SHIPPED') ??
        activeOrderFos[0];
      const isAfterShip =
        order.status === 'SHIPPED' ||
        order.status === 'COMPLETED' ||
        activeOrderFos.some((f) => f.status === 'SHIPPED' || f.status === 'INTERCEPT_FAILED_SHIPPED');

      const asId = nextEntityId(draft, 'AS');
      const asNo = nextSequenceNo(draft, 'AS', ts);
      const asOrder: AfterSalesOrder = {
        id: asId,
        afterSalesNo: asNo,
        orderId: order.id,
        orderNo: order.orderNo,
        shopId: order.shopId,
        targetFulfillmentId: targetFo?.id,
        type: payload.afterSalesType,
        phase: isAfterShip ? 'AFTER_SHIP' : 'BEFORE_SHIP',
        status: 'SUBMITTED',
        reasonCode: payload.reasonCode,
        reasonText: payload.reasonText,
        appliedRefundCents: effectiveAppliedCents,
        refundAmountCents: payload.afterSalesType === 'RESHIP' ? 0 : effectiveAppliedCents,
        items: payload.items.map((it) => {
          const line = order.items.find((l) => l.lineId === it.lineId);
          return {
            lineId: it.lineId,
            baseMaterialCode: it.baseMaterialCode,
            materialName: line?.materialName ?? findMaterial(draft, it.baseMaterialCode)?.name,
            qty: it.qty,
            expectedSn: it.expectedSn ?? line?.assignedSns[0],
          };
        }),
        createdAt: ts,
        updatedAt: ts,
      };

      draft.orders.afterSales.unshift(asOrder);
      if (!order.afterSalesIds.includes(asId)) {
        order.afterSalesIds.push(asId);
      }

      // 评估售后自动审核策略
      const autoEval = evaluateAfterSalesAutoAudit(asOrder, order, draft);
      const operator = action.operator ?? '客服系统';

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `发起售后申请 ${asNo}（${asOrder.type}）`,
        detail: `原因：${asOrder.reasonText}，申请金额 ¥${(asOrder.appliedRefundCents / 100).toFixed(2)}`,
        status: 'WARNING',
        linkedDocs: [{ docType: 'AFTER_SALES', docId: asId, docNo: asNo, label: '售后申请单' }],
        operator,
        timestamp: ts,
      });

      if (autoEval.matched && autoEval.rule && autoEval.action) {
        const shouldAuto =
          (asOrder.type === 'REFUND_ONLY' &&
            (autoEval.action.autoApproveUnshippedRefund || autoEval.action.autoTriggerWmsIntercept)) ||
          asOrder.type === 'RETURN_REFUND';

        if (shouldAuto) {
          autoEval.rule.hitCount += 1;
          asOrder.status = 'AUTO_APPROVED';
          const adv = advanceApprovedAfterSales(draft, asOrder, order, {
            returnWarehouseId:
              autoEval.action.defaultReturnWarehouseStrategy === 'FIXED_WAREHOUSE'
                ? autoEval.action.fixedReturnWarehouseId
                : undefined,
            operator: `AUTO_AUDIT(${autoEval.rule.code})`,
          });
          return {
            state: draft,
            result: okResult('AFTERSALES_AUTO_PROCESSED', adv.message, {
              data: asOrder,
              primaryDoc: adv.primaryDoc,
              sideEffects: [`命中售后自审策略 ${autoEval.rule.code}`, ...adv.sideEffects],
            }),
          };
        }
      }

      asOrder.status = 'PENDING_MANUAL_AUDIT';
      return {
        state: draft,
        result: okResult('AFTERSALES_CREATED', `售后单 ${asNo} 已创建，进入人工审核队列`, {
          data: asOrder,
          primaryDoc: { docType: 'AFTER_SALES', docId: asId, docNo: asNo, label: '售后申请单' },
        }),
      };
    }

    case 'AFTERSALES_APPROVE': {
      const asOrder = draft.orders.afterSales.find(
        (a) => a.id === action.afterSalesId || a.afterSalesNo === action.afterSalesId,
      );
      if (!asOrder) {
        return { state: draft, result: failResult('AFTERSALES_NOT_FOUND', '未找到售后申请单') };
      }
      const order = draft.orders.salesOrders.find((o) => o.id === asOrder.orderId);
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到关联原销售订单') };
      }

      const operator = action.operator ?? '售后客服主管';
      asOrder.auditComment = action.comment;

      // 若为质检通过（残次品折损 或 关闭自动退款后的良品待确认）人工确认退款
      if (asOrder.status === 'QC_PASSED_DEFECTIVE' || asOrder.status === 'QC_PASSED_GOOD') {
        const isGood = asOrder.status === 'QC_PASSED_GOOD';
        const finEffects = completeRefundSettlementFlow(draft, asOrder, order, operator, ts);
        return {
          state: draft,
          result: okResult(
            isGood ? 'GOOD_QC_REFUND_APPROVED' : 'DEFECTIVE_REFUND_APPROVED',
            `${isGood ? '良品' : '残次品'}退货售后单 ${asOrder.afterSalesNo} 已人工确认退款闭环`,
            { sideEffects: finEffects },
          ),
        };
      }

      if (asOrder.status !== 'SUBMITTED' && asOrder.status !== 'PENDING_MANUAL_AUDIT') {
        return {
          state: draft,
          result: failResult('INVALID_AFTERSALES_STATUS', `售后单 ${asOrder.afterSalesNo} 当前状态(${asOrder.status})不可审核同意`),
        };
      }

      asOrder.status = 'MANUAL_APPROVED';
      const adv = advanceApprovedAfterSales(draft, asOrder, order, {
        returnWarehouseId: action.returnWarehouseId,
        operator,
      });

      return {
        state: draft,
        result: okResult('AFTERSALES_APPROVED', adv.message, {
          data: asOrder,
          primaryDoc: adv.primaryDoc,
          sideEffects: adv.sideEffects,
        }),
      };
    }

    case 'AFTERSALES_REJECT': {
      const asOrder = draft.orders.afterSales.find(
        (a) => a.id === action.afterSalesId || a.afterSalesNo === action.afterSalesId,
      );
      if (!asOrder) {
        return { state: draft, result: failResult('AFTERSALES_NOT_FOUND', '未找到售后申请单') };
      }
      asOrder.status = 'AUDIT_REJECTED';
      asOrder.auditComment = action.comment;
      asOrder.updatedAt = ts;
      return {
        state: draft,
        result: okResult('AFTERSALES_REJECTED', `售后单 ${asOrder.afterSalesNo} 已驳回关闭`),
      };
    }

    case 'AFTERSALES_SUBMIT_RETURN_WAYBILL': {
      const asOrder = draft.orders.afterSales.find(
        (a) => a.id === action.afterSalesId || a.afterSalesNo === action.afterSalesId,
      );
      if (!asOrder) {
        return { state: draft, result: failResult('AFTERSALES_NOT_FOUND', '未找到售后申请单') };
      }
      asOrder.returnWaybillNo = action.returnWaybillNo;
      asOrder.status = 'PENDING_QC';
      asOrder.updatedAt = ts;
      return {
        state: draft,
        result: okResult(
          'RETURN_WAYBILL_RECEIVED',
          `已登记退货运单 ${action.returnWaybillNo}，退货仓已扫码收货进入待质检（PENDING_QC）`,
        ),
      };
    }

    case 'AFTERSALES_EXECUTE_QC': {
      const asOrder = draft.orders.afterSales.find(
        (a) => a.id === action.afterSalesId || a.afterSalesNo === action.afterSalesId,
      );
      if (!asOrder) {
        return { state: draft, result: failResult('AFTERSALES_NOT_FOUND', '未找到售后申请单') };
      }
      if (!['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(asOrder.status)) {
        return {
          state: draft,
          result: failResult('INVALID_STATUS_FOR_QC', `售后单 ${asOrder.afterSalesNo} 当前状态(${asOrder.status})不可执行退货质检`),
        };
      }

      const order = draft.orders.salesOrders.find((o) => o.id === asOrder.orderId);
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', '未找到关联原销售订单') };
      }

      const inspector = action.inspector ?? '退货质检员';
      const returnWhId =
        asOrder.returnWarehouseId ??
        findShop(draft, order.shopId)?.defaultPhysicalWarehouseId ??
        'WH-EC-SH';
      const goodLw = findGoodLogicalWarehouse(draft, returnWhId);
      const defectLw = findDefectiveLogicalWarehouse(draft, returnWhId);
      if (!goodLw || !defectLw) {
        return { state: draft, result: failResult('RETURN_WAREHOUSE_INVALID', '退货仓缺少正品/残次逻辑仓配置') };
      }

      // 0. 强校验质检数量：必须为非负整数且至少实收 1 件且不超应收
      for (const inputItem of action.items) {
        const asLine = asOrder.items.find((i) => i.baseMaterialCode === inputItem.baseMaterialCode);
        const expectedQty = asLine?.qty ?? inputItem.goodQty + inputItem.defectiveQty;
        if (
          !Number.isInteger(inputItem.goodQty) ||
          !Number.isInteger(inputItem.defectiveQty) ||
          inputItem.goodQty < 0 ||
          inputItem.defectiveQty < 0
        ) {
          return {
            state: draft,
            result: failResult(
              'INVALID_QC_QTY',
              `物料 ${inputItem.baseMaterialCode} 的质检良品/次品数必须为非负整数`,
            ),
          };
        }
        const totalRecv = inputItem.goodQty + inputItem.defectiveQty;
        if (totalRecv <= 0 || totalRecv > expectedQty) {
          return {
            state: draft,
            result: failResult(
              'INVALID_QC_QTY',
              `物料 ${inputItem.baseMaterialCode} 实收总数(${totalRecv})必须大于 0 且不超过退货应收数(${expectedQty})`,
            ),
          };
        }
      }

      // 1. 按订单行 / 物料维度构建合法原出库 SN 集合（禁止同单跨 SKU 互换 SN 蒙混过关）
      const originalSnsByLineId = new Map<string, Set<string>>();
      const originalSnsByMat = new Map<string, Set<string>>();
      const allOrderOwnSns = new Set<string>();
      const addOriginalSn = (lineId: string | undefined, code: string, sn: string) => {
        allOrderOwnSns.add(sn);
        if (!originalSnsByMat.has(code)) originalSnsByMat.set(code, new Set());
        originalSnsByMat.get(code)!.add(sn);
        if (lineId) {
          if (!originalSnsByLineId.has(lineId)) originalSnsByLineId.set(lineId, new Set());
          originalSnsByLineId.get(lineId)!.add(sn);
        }
      };
      for (const line of order.items) {
        for (const sn of line.assignedSns) addOriginalSn(line.lineId, line.baseMaterialCode, sn);
      }
      for (const fo of draft.orders.fulfillments) {
        if (fo.orderId === order.id) {
          for (const fi of fo.items) {
            for (const sn of fi.assignedSns) addOriginalSn(fi.lineId, fi.baseMaterialCode, sn);
          }
        }
      }

      const qcId = nextEntityId(draft, 'RMA');
      const qcNo = nextSequenceNo(draft, 'RMA', ts);
      const qcRef: DocumentRef = {
        docType: 'RETURN_QC',
        docId: qcId,
        docNo: qcNo,
        label: '退货质检单',
      };

      const qcItems: ReturnQcRecord['items'] = [];
      const parsedSnsPerItem: string[][] = [];
      const usedScannedSns = new Set<string>();
      let anySnMismatch = false;
      let anyDefective = false;

      for (const inputItem of action.items) {
        const mat = findMaterial(draft, inputItem.baseMaterialCode);
        const asLine = asOrder.items.find((i) => i.baseMaterialCode === inputItem.baseMaterialCode);
        const expectedSn = asLine?.expectedSn;
        const expectedQty = asLine?.qty ?? inputItem.goodQty + inputItem.defectiveQty;
        const receivedQty = inputItem.goodQty + inputItem.defectiveQty;
        const scannedList = (inputItem.scannedSn ?? '')
          .split(/[,，;\n\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        parsedSnsPerItem.push(scannedList);

        // 按物料/行维度进行 SN 数量与归属一一对应强校验
        let isSnValid = true;
        if (mat?.snManaged) {
          const lineSns = asLine?.lineId ? originalSnsByLineId.get(asLine.lineId) : undefined;
          const matSns = originalSnsByMat.get(inputItem.baseMaterialCode);
          const allowedSns = new Set<string>([
            ...(lineSns ?? []),
            ...(matSns ?? []),
            ...(expectedSn ? [expectedSn] : []),
          ]);
          const uniqueScanned = new Set(scannedList);
          if (scannedList.length !== receivedQty || uniqueScanned.size !== receivedQty) {
            // 多件商品仅扫 1 个 SN 或重复扫码均拦截
            isSnValid = false;
          } else {
            for (const sn of scannedList) {
              if (usedScannedSns.has(sn)) {
                isSnValid = false;
                break;
              }
              if (allowedSns.size > 0 && !allowedSns.has(sn)) {
                isSnValid = false;
                break;
              }
              usedScannedSns.add(sn);
            }
          }
        }

        let grade: 'GOOD' | 'DEFECTIVE' | 'SN_MISMATCH' = 'GOOD';
        if (!isSnValid) {
          grade = 'SN_MISMATCH';
          anySnMismatch = true;
        } else if (inputItem.defectiveQty > 0) {
          grade = 'DEFECTIVE';
          anyDefective = true;
        }

        if (asLine) {
          asLine.returnedSn = inputItem.scannedSn;
          asLine.qcGrade = grade;
        }

        qcItems.push({
          baseMaterialCode: inputItem.baseMaterialCode,
          expectedQty,
          receivedQty,
          goodQty: inputItem.goodQty,
          defectiveQty: inputItem.defectiveQty,
          expectedSn,
          scannedSn: inputItem.scannedSn,
          grade,
        });
      }

      const overallResult: ReturnQcRecord['result'] = anySnMismatch
        ? 'SN_MISMATCH'
        : anyDefective
          ? 'DEFECTIVE'
          : 'GOOD';

      const qcRecord: ReturnQcRecord = {
        id: qcId,
        qcNo,
        afterSalesId: asOrder.id,
        afterSalesNo: asOrder.afterSalesNo,
        orderId: order.id,
        orderNo: order.orderNo,
        warehouseId: returnWhId,
        inspector,
        result: overallResult,
        items: qcItems,
        remark: action.remark,
        inspectedAt: ts,
      };
      draft.orders.returnQcRecords.unshift(qcRecord);
      asOrder.qcRecordId = qcId;
      qcRef.statusText = overallResult;

      // 情况 1：SN 不匹配（疑似调包）→ 阻断退款、仅允许对本单关联 SN 写异动，绝不误伤他单或在库正品 SN
      if (overallResult === 'SN_MISMATCH') {
        qcItems.forEach((qItem, idx) => {
          if (qItem.grade === 'SN_MISMATCH') {
            for (const snCode of parsedSnsPerItem[idx] ?? []) {
              const snObj = draft.inventory.snItems.find((s) => s.snCode === snCode);
              if (snObj && (snObj.boundOrderId === order.id || allOrderOwnSns.has(snCode))) {
                const prev = snObj.status;
                snObj.status = 'VOID';
                snObj.boundAfterSalesId = asOrder.id;
                draft.inventory.snLedgers.unshift({
                  id: nextEntityId(draft, 'SNL'),
                  snCode: snObj.snCode,
                  baseMaterialCode: snObj.baseMaterialCode,
                  fromStatus: prev,
                  toStatus: 'VOID',
                  warehouseId: returnWhId,
                  refDoc: qcRef,
                  operator: inspector,
                  note: '退货质检SN与对应SKU原出库SN不匹配，疑似调包标异锁死',
                  createdAt: ts,
                });
              }
            }
          }
        });
        asOrder.status = 'QC_SN_MISMATCH';
        asOrder.updatedAt = ts;

        appendAlert(draft, {
          alertType: 'ALERT_SN_MISMATCH',
          severity: 'HIGH',
          title: `退货质检SN防调包拦截：${asOrder.afterSalesNo}`,
          detail: `质检单 ${qcNo} 检出退回SN与原出库唯一码不符，已自动阻断退款，可发起原样寄回单`,
          refDoc: qcRef,
          createdAt: ts,
        });

        appendJourneyEvent(draft, {
          orderId: order.id,
          stage: 'FULFILLMENT_AND_AFTERSALES',
          title: `退货质检拦截：SN不匹配疑似调包（${qcNo}）`,
          detail: '系统已强阻断自动退款并锁定异常SN，支持一键生成原样寄回单',
          status: 'ERROR',
          branchNote: `SN防调包强校验拦截 → 阻断退款`,
          linkedDocs: [qcRef],
          operator: inspector,
          timestamp: ts,
        });

        return {
          state: draft,
          result: okResult(
            'QC_SN_MISMATCH_BLOCKED',
            `质检单 ${qcNo} 检出 SN 唯一码不匹配（疑似调包），已自动阻断退款并置为 QC_SN_MISMATCH`,
            {
              data: qcRecord,
              primaryDoc: qcRef,
              warnings: ['SN核验不符，已阻断自动退款'],
            },
          ),
        };
      }

      // 情况 2 & 3：SN 核验通过（良品入正品仓 / 外损入残次仓），严格校验每次库存入账返回值并按件分配 SN
      let totalGood = 0;
      let totalDefective = 0;

      for (let idx = 0; idx < qcItems.length; idx += 1) {
        const qItem = qcItems[idx];
        const scannedSns = parsedSnsPerItem[idx] ?? [];
        const goodSns = scannedSns.slice(0, qItem.goodQty);
        const defectSns = scannedSns.slice(qItem.goodQty, qItem.goodQty + qItem.defectiveQty);

        if (qItem.goodQty > 0) {
          totalGood += qItem.goodQty;
          const goodInvRes = applyInventoryEvent(draft, {
            eventType: 'RETURN_GOOD_INBOUND',
            logicalWarehouseId: goodLw.id,
            baseMaterialCode: qItem.baseMaterialCode,
            qty: qItem.goodQty,
            refDoc: qcRef,
            operator: inspector,
            remark: `退货质检良品回正品仓（${qcNo}）`,
          });
          if (!goodInvRes.ok) {
            return { state: draft, result: failResult(goodInvRes.code, goodInvRes.message) };
          }
          for (const snCode of goodSns) {
            const snObj = draft.inventory.snItems.find((s) => s.snCode === snCode);
            if (snObj) {
              const prev = snObj.status;
              snObj.status = 'IN_STOCK';
              snObj.physicalWarehouseId = returnWhId;
              snObj.logicalWarehouseId = goodLw.id;
              snObj.boundOrderId = undefined;
              snObj.boundFulfillmentId = undefined;
              snObj.boundAfterSalesId = asOrder.id;
              draft.inventory.snLedgers.unshift({
                id: nextEntityId(draft, 'SNL'),
                snCode: snObj.snCode,
                baseMaterialCode: snObj.baseMaterialCode,
                fromStatus: prev,
                toStatus: 'IN_STOCK',
                warehouseId: returnWhId,
                refDoc: qcRef,
                operator: inspector,
                note: '退货质检SN一致良品回正品仓恢复可售',
                createdAt: ts,
              });
            }
          }
        }

        if (qItem.defectiveQty > 0) {
          totalDefective += qItem.defectiveQty;
          const defInvRes = applyInventoryEvent(draft, {
            eventType: 'RETURN_DEFECT_INBOUND',
            logicalWarehouseId: defectLw.id,
            baseMaterialCode: qItem.baseMaterialCode,
            qty: qItem.defectiveQty,
            refDoc: qcRef,
            operator: inspector,
            remark: `退货质检残次品入残次仓（${qcNo}，不增线上可售）`,
          });
          if (!defInvRes.ok) {
            return { state: draft, result: failResult(defInvRes.code, defInvRes.message) };
          }
          for (const snCode of defectSns) {
            const snObj = draft.inventory.snItems.find((s) => s.snCode === snCode);
            if (snObj) {
              const prev = snObj.status;
              snObj.status = 'DEFECTIVE';
              snObj.physicalWarehouseId = returnWhId;
              snObj.logicalWarehouseId = defectLw.id;
              snObj.boundAfterSalesId = asOrder.id;
              draft.inventory.snLedgers.unshift({
                id: nextEntityId(draft, 'SNL'),
                snCode: snObj.snCode,
                baseMaterialCode: snObj.baseMaterialCode,
                fromStatus: prev,
                toStatus: 'DEFECTIVE',
                warehouseId: returnWhId,
                refDoc: qcRef,
                operator: inspector,
                note: '退货质检外损/拆封转残次仓',
                createdAt: ts,
              });
            }
          }
        }
      }

      // 生成销退凭证
      const returnVoucher: SalesVoucher = {
        id: nextEntityId(draft, 'SV'),
        voucherNo: nextSequenceNo(draft, 'SV', ts),
        voucherType: 'SALES_RETURN',
        orderId: order.id,
        orderNo: order.orderNo,
        shopId: order.shopId,
        warehouseId: returnWhId,
        goodsAmountCents: -asOrder.refundAmountCents,
        freightCents: 0,
        discountCents: 0,
        netAmountCents: -asOrder.refundAmountCents,
        goodQty: totalGood,
        defectiveQty: totalDefective,
        occurredAt: ts,
      };
      draft.orders.salesVouchers.unshift(returnVoucher);

      const sideEffects: string[] = [];

      if (overallResult === 'DEFECTIVE') {
        asOrder.status = 'QC_PASSED_DEFECTIVE';
        asOrder.updatedAt = ts;
        sideEffects.push(
          `残次品 ${totalDefective} 件入残次仓（不增线上可售），已转待人工核定折损退款额`,
        );
      } else if (asOrder.type === 'EXCHANGE') {
        // 换货良品入库自动生成换出销售单
        const exRes = ingestAndRunOrder(draft, {
          shopId: order.shopId,
          orderType: 'EXCHANGE',
          buyerId: order.buyerId,
          buyerName: order.buyerName,
          buyerPhone: order.buyerPhonePlain ?? order.buyerPhoneMasked,
          receiverName: order.receiverName,
          receiverProvince: order.receiverProvince,
          receiverCity: order.receiverCity,
          receiverDistrict: order.receiverDistrict,
          receiverAddress: order.receiverAddress,
          sellerRemark: `换货质检通过自动换出（原单 ${order.orderNo} / 质检 ${qcNo}）`,
          items: asOrder.items.map((it) => ({
            salesProductSkuCode: it.baseMaterialCode,
            qty: it.qty,
            overrideDealTotalCents: 0,
          })),
          operator: inspector,
        });
        if (exRes.result.ok && exRes.result.data?.order) {
          asOrder.exchangeOrderId = exRes.result.data.order.id;
          sideEffects.push(`良品回正品仓，自动创建换出销售单 ${exRes.result.data.order.orderNo}`);
        }
        asOrder.status = 'EXCHANGE_ORDER_CREATED';
        asOrder.updatedAt = ts;
      } else {
        // 退货退款良品 + SN 匹配 → 检查 AG 自动退款策略
        const autoEval = evaluateAfterSalesAutoAudit(asOrder, order, draft);
        if (!autoEval.matched || autoEval.action?.autoRefundOnGoodQcAndSnMatch !== false) {
          const finEffects = completeRefundSettlementFlow(draft, asOrder, order, inspector, ts);
          sideEffects.push(`SN核验匹配且良品 ${totalGood} 件回正品仓，触发AG自动退款`, ...finEffects);
        } else {
          asOrder.status = 'QC_PASSED_GOOD';
          asOrder.updatedAt = ts;
          sideEffects.push(`良品 ${totalGood} 件回正品仓，等待财务人工确认退款`);
        }
      }

      appendJourneyEvent(draft, {
        orderId: order.id,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `退货质检完成：${overallResult}（${qcNo}）`,
        detail: sideEffects.join('；'),
        status: overallResult === 'DEFECTIVE' ? 'WARNING' : 'SUCCESS',
        linkedDocs: [qcRef],
        operator: inspector,
        timestamp: ts,
      });

      return {
        state: draft,
        result: okResult(
          'QC_COMPLETED',
          `退货质检单 ${qcNo} 已完成（结论：${overallResult}）`,
          { data: qcRecord, primaryDoc: qcRef, sideEffects },
        ),
      };
    }

    case 'AFTERSALES_RETURN_TO_SENDER': {
      const asOrder = draft.orders.afterSales.find(
        (a) => a.id === action.afterSalesId || a.afterSalesNo === action.afterSalesId,
      );
      if (!asOrder) {
        return { state: draft, result: failResult('AFTERSALES_NOT_FOUND', '未找到售后单') };
      }
      if (asOrder.status !== 'QC_SN_MISMATCH') {
        return { state: draft, result: failResult('NOT_SN_MISMATCH', '仅SN不匹配质检拦截单支持原样寄回') };
      }
      asOrder.status = 'RETURN_TO_SENDER';
      asOrder.updatedAt = ts;
      appendJourneyEvent(draft, {
        orderId: asOrder.orderId,
        stage: 'FULFILLMENT_AND_AFTERSALES',
        title: `已生成异常件原样寄回单并驳回退款（${asOrder.afterSalesNo}）`,
        detail: '退回商品SN与原发货不一致，仓库已安排原样退寄买家并关闭退款申请',
        status: 'WARNING',
        linkedDocs: [
          { docType: 'AFTER_SALES', docId: asOrder.id, docNo: asOrder.afterSalesNo, label: '售后单' },
        ],
        operator: action.operator ?? '退货仓主管',
        timestamp: ts,
      });
      return {
        state: draft,
        result: okResult('RETURN_TO_SENDER_CREATED', `已为 ${asOrder.afterSalesNo} 创建原样寄回单并驳回退款`),
      };
    }

    case 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK': {
      const recall = draft.orders.recallOrders.find(
        (r) => r.id === action.recallId || r.recallNo === action.recallId,
      );
      if (!recall) {
        return { state: draft, result: failResult('RECALL_NOT_FOUND', '未找到包裹追回单') };
      }
      if (recall.status === 'QC_RESTOCKED') {
        return { state: draft, result: failResult('ALREADY_RESTOCKED', '该追回单已完成截回质检入库') };
      }

      const operator = action.operator ?? '中心仓退货组';
      const fo = draft.orders.fulfillments.find((f) => f.id === recall.fulfillmentId);
      const order = draft.orders.salesOrders.find((o) => o.id === recall.orderId);
      const asOrder = draft.orders.afterSales.find((a) => a.id === recall.afterSalesId);

      const recallRef: DocumentRef = {
        docType: 'RECALL',
        docId: recall.id,
        docNo: recall.recallNo,
        label: '包裹追回单',
        statusText: 'QC_RESTOCKED',
      };

      // 回补正品逻辑仓库存并恢复 SN 为 IN_STOCK
      if (fo) {
        const goodLw =
          findLogicalWarehouse(draft, fo.logicalWarehouseId) ??
          findGoodLogicalWarehouse(draft, fo.physicalWarehouseId);
        if (goodLw) {
          for (const item of fo.items) {
            applyInventoryEvent(draft, {
              eventType: 'RETURN_GOOD_INBOUND',
              logicalWarehouseId: goodLw.id,
              baseMaterialCode: item.baseMaterialCode,
              qty: item.qty,
              refDoc: recallRef,
              operator,
              remark: `快递追回截停回库无损入正品仓（${recall.recallNo}）`,
            });
            for (const snCode of item.assignedSns) {
              const sn = draft.inventory.snItems.find((s) => s.snCode === snCode);
              if (sn) {
                const prev = sn.status;
                sn.status = 'IN_STOCK';
                sn.boundOrderId = undefined;
                sn.boundFulfillmentId = undefined;
                draft.inventory.snLedgers.unshift({
                  id: nextEntityId(draft, 'SNL'),
                  snCode: sn.snCode,
                  baseMaterialCode: sn.baseMaterialCode,
                  fromStatus: prev,
                  toStatus: 'IN_STOCK',
                  warehouseId: fo.physicalWarehouseId,
                  refDoc: recallRef,
                  operator,
                  note: `包裹追回无损回库，SN恢复可售`,
                  createdAt: ts,
                });
              }
            }
          }
        }
      }

      const pkg = draft.orders.packages.find((p) => p.fulfillmentId === recall.fulfillmentId);
      if (pkg) {
        pkg.status = 'RECALLED';
        pkg.lastUpdateAt = ts;
        pkg.traces.push({
          time: ts,
          location: '原发货中心仓',
          description: `追回快件已退回原仓，拆包核验无拆封并回补正品库存`,
        });
      }

      recall.status = 'QC_RESTOCKED';
      recall.completedAt = ts;
      recall.timeline.push(
        { time: ts, action: '快递截回中心仓', detail: '快件原包未拆封退回中心仓退货区' },
        { time: ts, action: '核验无损回正品仓并放行退款', detail: '实物与SN已回正品可用池，放行原路退款' },
      );

      const sideEffects: string[] = [
        `追回单 ${recall.recallNo} 截回入库核验无损，回补正品仓并恢复SN可售`,
      ];

      if (order) {
        order.status = 'CANCELLED';
        if (asOrder) {
          const finEffects = completeRefundSettlementFlow(draft, asOrder, order, operator, ts);
          sideEffects.push(...finEffects);
        }
        appendJourneyEvent(draft, {
          orderId: order.id,
          stage: 'FULFILLMENT_AND_AFTERSALES',
          title: `包裹追回无损回库，放行退款闭环（${recall.recallNo}）`,
          detail: sideEffects.join('；'),
          status: 'SUCCESS',
          linkedDocs: [recallRef],
          operator,
          timestamp: ts,
        });
      }

      return {
        state: draft,
        result: okResult(
          'RECALL_RESTOCKED_AND_REFUNDED',
          `追回单 ${recall.recallNo} 已模拟截回无损入库，正品库存与SN已恢复并放行退款`,
          { data: recall, primaryDoc: recallRef, sideEffects },
        ),
      };
    }
  }
}

export { advanceApprovedAfterSales, matchLogisticsCarrier };
