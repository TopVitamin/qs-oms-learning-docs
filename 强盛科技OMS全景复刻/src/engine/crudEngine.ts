/**
 * 强盛科技全渠道OMS中台 - 主数据、商品、采购营销、接口监控与配置权限 CRUD 引擎
 * 零 React / Zustand 依赖，内含同实体仓单次品仓强校验、组合分摊100%校验与异常映射级联修复
 */

import type {
  DocumentRef,
  LogicalWarehouse,
  OmsAction,
  OmsStoreState,
  PurchaseOrder,
  PurchaseReceiptOrder,
  PurchaseSettlementBill,
} from '@/types';
import {
  appendApiLog,
  appendAuditLog,
  EngineOutcome,
  failResult,
  findGoodLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  findSalesProduct,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
  toBizDateStamp,
} from './helpers';
import {
  applyInventoryEvent,
  deductFefoBatches,
  generateSnsForInbound,
  handleInventoryAction,
  recalcShopInventoryMirrors,
  refreshNearExpiryAlerts,
} from './inventoryEngine';
import { executeWmsOutboundInternal } from './fulfillmentEngine';
import { commitPipelineOnOrder, ingestAndRunOrder } from './orderEngine';

type CrudAction = Extract<
  OmsAction,
  | { type: 'PURCHASE_CREATE_ORDER' }
  | { type: 'PURCHASE_APPROVE_ORDER' }
  | { type: 'PURCHASE_RECEIVE_INBOUND' }
  | { type: 'PURCHASE_RETURN_COMPLETE' }
  | { type: 'CAMPAIGN_PAUSE_AND_RELEASE' }
  | { type: 'MASTER_UPSERT_ENTITY' }
  | { type: 'MASTER_DELETE_ENTITY' }
  | { type: 'PRODUCT_UPSERT_MATERIAL' }
  | { type: 'PRODUCT_UPSERT_SALES_SKU' }
  | { type: 'PRODUCT_BIND_PLATFORM_MAPPING' }
  | { type: 'PRODUCT_SYNC_MATERIAL_TO_WMS' }
  | { type: 'PRODUCT_SAVE_PRICE_POLICY' }
  | { type: 'INTEGRATION_RETRY_API_LOG' }
  | { type: 'INTEGRATION_RETRY_RAW_ORDER' }
  | { type: 'INTEGRATION_CONVERT_WMS_RESULT' }
  | { type: 'INTEGRATION_TOGGLE_ALERT_RULE' }
  | { type: 'INTEGRATION_MARK_ALERT_READ' }
  | { type: 'INTEGRATION_HANDLE_ALERT' }
  | { type: 'SETTINGS_UPDATE' }
  | { type: 'RBAC_SAVE_ROLE' }
>;

function upsertById<T extends { id: string }>(list: T[], record: T): 'UPDATED' | 'CREATED' {
  const idx = list.findIndex((item) => item.id === record.id);
  if (idx >= 0) {
    list[idx] = record;
    return 'UPDATED';
  }
  list.unshift(record);
  return 'CREATED';
}

export function handleCrudAction(
  draft: OmsStoreState,
  action: CrudAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    // ==================== 主数据中心 ====================
    case 'MASTER_UPSERT_ENTITY': {
      const rec = { ...action.record };
      const id =
        typeof rec.id === 'string' && rec.id.trim().length > 0
          ? rec.id
          : nextEntityId(draft, action.entity.toUpperCase().slice(0, 4));
      rec.id = id;

      // 逻辑仓同实体仓仅允许 1 个残次品仓（DEFECTIVE）强校验
      if (action.entity === 'logicalWarehouse') {
        const lw = rec as unknown as LogicalWarehouse;
        if (lw.logicalType === 'DEFECTIVE') {
          const conflict = draft.master.logicalWarehouses.find(
            (existing) =>
              existing.physicalWarehouseId === lw.physicalWarehouseId &&
              existing.logicalType === 'DEFECTIVE' &&
              existing.id !== lw.id,
          );
          if (conflict) {
            return {
              state: draft,
              result: failResult(
                'SINGLE_DEFECTIVE_WAREHOUSE_VIOLATION',
                `实体仓 ${lw.physicalWarehouseId} 已存在唯一残次品逻辑仓 ${conflict.name}（${conflict.code}），同实体仓严禁配置多个残次仓`,
              ),
            };
          }
        }
        const mode = upsertById(draft.master.logicalWarehouses, lw);
        appendAuditLog(draft, {
          module: 'foundation',
          action: 'MASTER_UPSERT_LOGICAL_WAREHOUSE',
          operator: action.operator ?? '主数据管理员',
          summary: `${mode === 'CREATED' ? '新增' : '更新'}逻辑仓 ${lw.name}（${lw.logicalType}）`,
          createdAt: ts,
        });
        return { state: draft, result: okResult('MASTER_SAVED', `逻辑仓「${lw.name}」已保存`, { data: lw }) };
      }

      const entityMap = {
        company: draft.master.companies,
        orgNode: draft.master.orgNodes,
        employee: draft.master.employees,
        partner: draft.master.partners,
        shop: draft.master.shops,
        storeOutlet: draft.master.storeOutlets,
        physicalWarehouse: draft.master.physicalWarehouses,
        carrier: draft.master.carriers,
        tag: draft.master.tags,
        reasonDict: draft.master.reasonDicts,
      } as const;

      const targetArray = entityMap[action.entity] as Array<{ id: string }>;
      const mode = upsertById(targetArray, rec as { id: string });

      if (action.entity === 'shop') {
        recalcShopInventoryMirrors(draft, id, ts);
      }

      appendAuditLog(draft, {
        module: 'foundation',
        action: `MASTER_UPSERT_${action.entity.toUpperCase()}`,
        operator: action.operator ?? '主数据管理员',
        summary: `${mode === 'CREATED' ? '新增' : '更新'}基础档案 ${action.entity}（ID: ${id}）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('MASTER_SAVED', `${mode === 'CREATED' ? '已新增' : '已更新'}基础档案记录`, {
          data: rec,
        }),
      };
    }

    case 'MASTER_DELETE_ENTITY': {
      if (action.entity === 'tag') {
        const target = draft.master.tags.find((t) => t.id === action.id);
        if (!target) return { state: draft, result: failResult('NOT_FOUND', '未找到标签定义') };
        if (target.builtIn) {
          return { state: draft, result: failResult('BUILTIN_PROTECTED', `内置系统标签「${target.name}」不可删除`) };
        }
        draft.master.tags = draft.master.tags.filter((t) => t.id !== action.id);
        return { state: draft, result: okResult('ENTITY_DELETED', `已删除自定义标签「${target.name}」`) };
      }
      if (action.entity === 'reasonDict') {
        const target = draft.master.reasonDicts.find((r) => r.id === action.id);
        if (!target) return { state: draft, result: failResult('NOT_FOUND', '未找到原因字典') };
        if (target.builtIn) {
          return { state: draft, result: failResult('BUILTIN_PROTECTED', `内置原因字典「${target.label}」不可删除`) };
        }
        draft.master.reasonDicts = draft.master.reasonDicts.filter((r) => r.id !== action.id);
        return { state: draft, result: okResult('ENTITY_DELETED', `已删除原因字典「${target.label}」`) };
      }
      const target = draft.master.orgNodes.find((o) => o.id === action.id);
      if (!target) return { state: draft, result: failResult('NOT_FOUND', '未找到组织节点') };
      const hasChildren = draft.master.orgNodes.some((o) => o.parentId === action.id);
      if (hasChildren) {
        return { state: draft, result: failResult('HAS_CHILDREN', '该组织下存在子组织，请先移除或迁移子组织') };
      }
      draft.master.orgNodes = draft.master.orgNodes.filter((o) => o.id !== action.id);
      return { state: draft, result: okResult('ENTITY_DELETED', `已删除组织「${target.name}」`) };
    }

    // ==================== 商品中心 ====================
    case 'PRODUCT_UPSERT_MATERIAL': {
      const mat = { ...action.material, updatedAt: ts };
      if (!mat.id) mat.id = nextEntityId(draft, 'MAT');
      const mode = upsertById(draft.product.baseMaterials, mat);
      recalcShopInventoryMirrors(draft, undefined, ts);
      refreshNearExpiryAlerts(draft, ts);
      appendAuditLog(draft, {
        module: 'product',
        action: 'PRODUCT_UPSERT_MATERIAL',
        operator: action.operator ?? '商品运营',
        summary: `${mode === 'CREATED' ? '新增' : '更新'}基础物料 ${mat.code}（${mat.name}）`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('MATERIAL_SAVED', `基础物料 ${mat.code}（${mat.name}）已保存`, { data: mat }),
      };
    }

    case 'PRODUCT_UPSERT_SALES_SKU': {
      const sp = { ...action.product, updatedAt: ts };
      if (!sp.id) sp.id = nextEntityId(draft, 'SP');

      // 组合套装分摊比例 100%（10000bp）强校验
      if (sp.salesType === 'BUNDLE') {
        if (!sp.components || sp.components.length === 0) {
          return {
            state: draft,
            result: failResult('EMPTY_BUNDLE_COMPONENTS', '组合套装至少需配置 1 个基础物料子件'),
          };
        }
        if (sp.components.some((c) => !Number.isInteger(c.qty) || c.qty <= 0)) {
          return {
            state: draft,
            result: failResult('INVALID_BUNDLE_QTY', '组合子件数量必须为正整数'),
          };
        }
        const hasExplicitBP = sp.components.some((c) => typeof c.shareRatioBP === 'number');
        if (hasExplicitBP) {
          const sumBP = sp.components.reduce((s, c) => s + (c.shareRatioBP ?? 0), 0);
          if (sumBP !== 10000) {
            return {
              state: draft,
              result: failResult(
                'BUNDLE_SHARE_RATIO_NOT_10000_BP',
                `组合套装分摊比例合计必须严格等于 100.00%（10000bp），当前合计 ${(sumBP / 100).toFixed(2)}%`,
              ),
            };
          }
        }
      }

      const mode = upsertById(draft.product.salesProducts, sp);
      recalcShopInventoryMirrors(draft, undefined, ts);
      appendAuditLog(draft, {
        module: 'product',
        action: 'PRODUCT_UPSERT_SALES_SKU',
        operator: action.operator ?? '商品运营',
        summary: `${mode === 'CREATED' ? '新增' : '更新'}销售商品 ${sp.skuCode}（${sp.name}）`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('SALES_SKU_SAVED', `销售商品 ${sp.skuCode}（${sp.name}）已保存`, { data: sp }),
      };
    }

    case 'PRODUCT_BIND_PLATFORM_MAPPING': {
      const mapping = draft.product.platformSkuMappings.find((m) => m.id === action.mappingId);
      if (!mapping) {
        return { state: draft, result: failResult('MAPPING_NOT_FOUND', '未找到平台商品映射记录') };
      }
      const sp = findSalesProduct(draft, action.salesProductSkuCode);
      if (!sp) {
        return { state: draft, result: failResult('SALES_SKU_NOT_FOUND', `本地销售商品 ${action.salesProductSkuCode} 不存在`) };
      }

      mapping.salesProductSkuCode = sp.skuCode;
      mapping.matchStatus = 'MATCHED';
      mapping.updatedAt = ts;

      // 级联修复该店铺因 SKU 未映射滞留在异常池的订单
      let fixedOrders = 0;
      for (const order of draft.orders.salesOrders) {
        if (
          order.status === 'EXCEPTION' &&
          order.shopId === mapping.shopId &&
          (order.exceptionReason?.includes('映射') ||
            order.exceptionReason?.includes(mapping.platformOuterSkuId))
        ) {
          order.exceptionReason = undefined;
          order.status = 'PENDING_AUDIT';
          commitPipelineOnOrder(draft, order, action.operator ?? '映射修复联动');
          fixedOrders += 1;
        }
      }

      recalcShopInventoryMirrors(draft, mapping.shopId, ts);
      appendAuditLog(draft, {
        module: 'product',
        action: 'PRODUCT_BIND_PLATFORM_MAPPING',
        operator: action.operator ?? '商品运营',
        summary: `绑定平台SKU ${mapping.platformOuterSkuId} → ${sp.skuCode}，自动联动重试 ${fixedOrders} 笔异常订单`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'PLATFORM_MAPPING_BOUND',
          `平台商品 ${mapping.platformOuterSkuId} 已绑定 ${sp.skuCode}${
            fixedOrders > 0 ? `，并自动联动修复 ${fixedOrders} 笔异常订单` : ''
          }`,
          { data: { mapping, fixedOrders } },
        ),
      };
    }

    case 'PRODUCT_SYNC_MATERIAL_TO_WMS': {
      const rec = draft.product.materialSyncLogs.find((m) => m.id === action.syncRecordId);
      if (!rec) return { state: draft, result: failResult('SYNC_RECORD_NOT_FOUND', '未找到同步记录') };
      rec.syncStatus = 'SYNCED';
      rec.failReason = undefined;
      rec.lastSyncedAt = ts;
      appendApiLog(draft, {
        channelGroup: 'WMS',
        direction: 'OUTBOUND',
        interfaceName: 'WMS_DISPATCH',
        refDocNo: rec.baseMaterialCode,
        status: 'SUCCESS',
        payloadSummary: `物料 ${rec.baseMaterialCode} 档案同步至仓库 ${rec.physicalWarehouseId} 成功`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('MATERIAL_SYNCED_TO_WMS', `物料 ${rec.baseMaterialCode} 已成功同步至 ${rec.physicalWarehouseId}`),
      };
    }

    case 'PRODUCT_SAVE_PRICE_POLICY': {
      const policy = { ...action.policy, updatedAt: ts };
      if (!policy.id) policy.id = nextEntityId(draft, 'PRC');
      upsertById(draft.product.pricePolicies, policy);
      return {
        state: draft,
        result: okResult('PRICE_POLICY_SAVED', `价目策略「${policy.name}」已保存`, { data: policy }),
      };
    }

    // ==================== 采购与营销中心 ====================
    case 'PURCHASE_CREATE_ORDER': {
      const { payload } = action;
      const wh = findPhysicalWarehouse(draft, payload.targetWarehouseId);
      const goodLw = wh ? findGoodLogicalWarehouse(draft, wh.id) : undefined;
      if (!wh || !goodLw) {
        return { state: draft, result: failResult('WAREHOUSE_NOT_FOUND', '目标入库仓不存在或无正品逻辑仓') };
      }
      if (!payload.lines || payload.lines.length === 0) {
        return { state: draft, result: failResult('EMPTY_PO_LINES', '采购明细不能为空') };
      }

      const poId = nextEntityId(draft, 'PO');
      const poNo = nextSequenceNo(draft, 'PO', ts);
      const totalAmountCents = payload.lines.reduce(
        (s, l) => s + l.orderQty * l.unitCostCents,
        0,
      );
      const po: PurchaseOrder = {
        id: poId,
        poNo,
        source: payload.sourceShortageOrderIds?.length ? 'SHORTAGE_CONVERT' : 'MANUAL',
        supplierId: payload.supplierId,
        supplierName: payload.supplierName,
        targetWarehouseId: wh.id,
        targetLogicalWarehouseId: goodLw.id,
        sourceShortageOrderIds: payload.sourceShortageOrderIds ?? [],
        lines: payload.lines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          materialName: findMaterial(draft, l.baseMaterialCode)?.name ?? l.baseMaterialCode,
          orderQty: l.orderQty,
          receivedQty: 0,
          unitCostCents: l.unitCostCents,
        })),
        totalAmountCents,
        status: 'DRAFT',
        operator: action.operator ?? '采购专员',
        createdAt: ts,
      };
      draft.supplyPromo.purchaseOrders.unshift(po);

      const poRef: DocumentRef = {
        docType: 'PURCHASE_ORDER',
        docId: poId,
        docNo: poNo,
        label: '采购订单',
        statusText: 'DRAFT',
      };
      return {
        state: draft,
        result: okResult('PO_CREATED', `采购订单 ${poNo} 已创建（待审核下单）`, {
          data: po,
          primaryDoc: poRef,
        }),
      };
    }

    case 'PURCHASE_APPROVE_ORDER': {
      const po = draft.supplyPromo.purchaseOrders.find(
        (p) => p.id === action.poId || p.poNo === action.poId,
      );
      if (!po) return { state: draft, result: failResult('PO_NOT_FOUND', '未找到采购订单') };
      if (po.status !== 'DRAFT' && po.status !== 'APPROVED') {
        return { state: draft, result: failResult('INVALID_PO_STATUS', `采购单 ${po.poNo} 当前状态(${po.status})不可审核下单`) };
      }

      const poRef: DocumentRef = {
        docType: 'PURCHASE_ORDER',
        docId: po.id,
        docNo: po.poNo,
        label: '采购订单',
        statusText: 'IN_TRANSIT',
      };

      for (const line of po.lines) {
        applyInventoryEvent(draft, {
          eventType: 'PURCHASE_IN_TRANSIT',
          logicalWarehouseId: po.targetLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.orderQty,
          refDoc: poRef,
          operator: action.operator ?? '采购主管',
          remark: `采购单 ${po.poNo} 审核下单记入在途库存`,
        });
      }

      po.status = 'IN_TRANSIT';

      // 生成采购待收货单与采购应付结算单
      const receipt: PurchaseReceiptOrder = {
        id: nextEntityId(draft, 'PR'),
        receiptNo: nextSequenceNo(draft, 'PR', ts),
        poId: po.id,
        poNo: po.poNo,
        supplierName: po.supplierName,
        targetWarehouseId: po.targetWarehouseId,
        lines: po.lines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          expectedQty: l.orderQty,
          receivedQty: 0,
          batchNo: l.expectedBatchNo,
        })),
        wmsStatus: 'PENDING_WMS',
        createdAt: ts,
      };
      draft.supplyPromo.purchaseReceipts.unshift(receipt);

      const settlement: PurchaseSettlementBill = {
        id: nextEntityId(draft, 'PSB'),
        settlementNo: nextSequenceNo(draft, 'PSB', ts),
        billType: 'PURCHASE_PAYABLE',
        supplierName: po.supplierName,
        relatedPoNo: po.poNo,
        paymentType: 'CREDIT',
        totalAmountCents: po.totalAmountCents,
        settledAmountCents: 0,
        unsettledAmountCents: po.totalAmountCents,
        status: 'UNSETTLED',
        createdAt: ts,
      };
      draft.finance.purchaseSettlements.unshift(settlement);

      return {
        state: draft,
        result: okResult(
          'PO_APPROVED',
          `采购单 ${po.poNo} 已审核下单，目标仓在途库存（inTransitQty）已同步增加`,
          { primaryDoc: poRef },
        ),
      };
    }

    case 'PURCHASE_RECEIVE_INBOUND': {
      const po = draft.supplyPromo.purchaseOrders.find(
        (p) => p.id === action.poId || p.poNo === action.poId,
      );
      if (!po) return { state: draft, result: failResult('PO_NOT_FOUND', '未找到采购订单') };
      if (!['DRAFT', 'APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(po.status)) {
        return { state: draft, result: failResult('INVALID_PO_STATUS', `采购单 ${po.poNo} 已完成或已取消`) };
      }

      const operator = action.operator ?? 'WMS收货回传';
      const poRef: DocumentRef = {
        docType: 'PURCHASE_ORDER',
        docId: po.id,
        docNo: po.poNo,
        label: '采购订单',
        statusText: 'COMPLETED',
      };

      const receipt = draft.supplyPromo.purchaseReceipts.find((r) => r.poId === po.id);
      const batchStamp = toBizDateStamp(ts);

      for (const line of po.lines) {
        const remain = Math.max(0, line.orderQty - line.receivedQty);
        if (remain <= 0) continue;

        const mat = findMaterial(draft, line.baseMaterialCode);
        const batchNo = line.expectedBatchNo || `LOT-${batchStamp}-P${po.poNo.slice(-2)}`;

        applyInventoryEvent(draft, {
          eventType: 'PURCHASE_INBOUND',
          logicalWarehouseId: po.targetLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: remain,
          refDoc: poRef,
          operator,
          remark: `采购单 ${po.poNo} 收货入库`,
        });

        // SN 唯一码物料入库生成新 SN
        const genSns = generateSnsForInbound(draft, {
          physicalWarehouseId: po.targetWarehouseId,
          logicalWarehouseId: po.targetLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: Math.min(remain, 20), // 单次前端沙箱上限展示20条真实SN避免大批量卡顿
          batchNo,
          refDoc: poRef,
          operator,
        });

        // 效期批次物料新建批次台账
        if (mat?.batchManaged) {
          const shelfDays = mat.shelfLifeDays ?? 365;
          const expIso =
            line.expiryDate ??
            new Date(Date.now() + shelfDays * 86400_000).toISOString().slice(0, 10);
          draft.inventory.batches.unshift({
            id: nextEntityId(draft, 'BAT'),
            batchNo,
            baseMaterialCode: line.baseMaterialCode,
            physicalWarehouseId: po.targetWarehouseId,
            logicalWarehouseId: po.targetLogicalWarehouseId,
            binLocation: 'B01-01-01',
            manufacturedAt: ts.slice(0, 10),
            expiryDate: expIso,
            qty: remain,
            allocatedQty: 0,
            detainedQty: 0,
            nearExpiryAlert: false,
          });
        }

        line.receivedQty = line.orderQty;
        const rLine = receipt?.lines.find((rl) => rl.baseMaterialCode === line.baseMaterialCode);
        if (rLine) {
          rLine.receivedQty = remain;
          rLine.batchNo = batchNo;
          rLine.generatedSns = genSns;
        }
      }

      po.status = 'COMPLETED';
      po.completedAt = ts;
      if (receipt) {
        receipt.wmsStatus = 'RECEIVED_WMS';
        receipt.receivedAt = ts;
      }

      // 级联触发关联缺货单（sourceShortageOrderIds）及匹配缺货订单自动重算解锁！
      const restockedCodes = new Set(po.lines.map((l) => l.baseMaterialCode));
      let unlockedCount = 0;
      for (const order of draft.orders.salesOrders) {
        if (order.status !== 'OUT_OF_STOCK') continue;
        const isLinked =
          po.sourceShortageOrderIds.includes(order.id) ||
          order.items.some((it) => restockedCodes.has(it.baseMaterialCode));
        if (!isLinked) continue;
        order.status = 'PENDING_AUDIT';
        const outcome = commitPipelineOnOrder(draft, order, `采购入库重算(${po.poNo})`);
        if (outcome.finalStatus !== 'OUT_OF_STOCK') {
          unlockedCount += 1;
        }
      }

      refreshNearExpiryAlerts(draft, ts);
      appendAuditLog(draft, {
        module: 'supply-promo',
        action: 'PURCHASE_RECEIVE_INBOUND',
        operator,
        refDoc: poRef,
        summary: `采购单 ${po.poNo} 收货入库完成，实物/可用增加并解锁 ${unlockedCount} 笔缺货订单`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'PO_RECEIVED_INBOUND',
          `采购单 ${po.poNo} 收货入库完成${
            unlockedCount > 0 ? `，已自动触发重算解锁 ${unlockedCount} 笔缺货订单` : ''
          }`,
          {
            primaryDoc: poRef,
            sideEffects: [
              `目标仓 ${po.targetWarehouseId} 实物/可用增加、在途扣减`,
              `已刷新店铺同步镜像并解锁 ${unlockedCount} 笔缺货订单`,
            ],
          },
        ),
      };
    }

    case 'PURCHASE_RETURN_COMPLETE': {
      const pr = draft.supplyPromo.purchaseReturns.find(
        (r) => r.id === action.returnId || r.returnNo === action.returnId,
      );
      if (!pr) return { state: draft, result: failResult('PURCHASE_RETURN_NOT_FOUND', '未找到采购退货单') };
      if (pr.status === 'COMPLETED') {
        return { state: draft, result: failResult('ALREADY_COMPLETED', '该采退单已完成') };
      }

      const origPo = draft.supplyPromo.purchaseOrders.find(
        (p) => p.id === pr.poId || p.poNo === pr.poNo,
      );
      for (const line of pr.lines) {
        if (!Number.isInteger(line.returnQty) || line.returnQty <= 0) {
          return { state: draft, result: failResult('INVALID_RETURN_QTY', `物料 ${line.baseMaterialCode} 采退数量必须为正整数`) };
        }
        if (!Number.isFinite(line.unitCostCents) || line.unitCostCents < 0) {
          return { state: draft, result: failResult('INVALID_UNIT_COST', `物料 ${line.baseMaterialCode} 采退单价不可为负`) };
        }
        if (origPo) {
          const poLine = origPo.lines.find((pl) => pl.baseMaterialCode === line.baseMaterialCode);
          if (!poLine) {
            return {
              state: draft,
              result: failResult(
                'MATERIAL_NOT_IN_PO',
                `物料 ${line.baseMaterialCode} 不属于原采购单 ${origPo.poNo}，禁止跨单退货`,
              ),
            };
          }
          const alreadyCompletedReturnQty = draft.supplyPromo.purchaseReturns
            .filter((r) => r.id !== pr.id && r.poId === origPo.id && r.status === 'COMPLETED')
            .reduce(
              (sum, r) =>
                sum +
                r.lines
                  .filter((rl) => rl.baseMaterialCode === line.baseMaterialCode)
                  .reduce((ls, rl) => ls + rl.returnQty, 0),
              0,
            );
          const maxReturnable = Math.max(0, poLine.receivedQty - alreadyCompletedReturnQty);
          const fromLwObj = draft.master.logicalWarehouses.find(
            (lw) => lw.id === pr.fromLogicalWarehouseId,
          );
          const isPreExistingDefectReturn =
            fromLwObj?.logicalType === 'DEFECTIVE' && poLine.receivedQty === 0;
          if (!isPreExistingDefectReturn && line.returnQty > maxReturnable) {
            return {
              state: draft,
              result: failResult(
                'RETURN_EXCEEDS_PO_RECEIVED',
                `物料 ${line.baseMaterialCode} 在原采购单 ${origPo.poNo} 实收可退余量仅 ${maxReturnable} 件（已收 ${poLine.receivedQty}、已退 ${alreadyCompletedReturnQty}），禁止超额或未收货退货`,
              ),
            };
          }
        }
      }

      const refDoc: DocumentRef = {
        docType: 'STOCK_DOC',
        docId: pr.id,
        docNo: pr.returnNo,
        label: '采购退货单',
        statusText: 'COMPLETED',
      };
      for (const line of pr.lines) {
        const res = applyInventoryEvent(draft, {
          eventType: 'SALE_OUTBOUND',
          logicalWarehouseId: pr.fromLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.returnQty,
          skipReserved: true,
          refDoc,
          operator: action.operator ?? '采退仓库员',
          remark: `采购退货出库（${pr.returnNo}）`,
        });
        if (!res.ok) return { state: draft, result: failResult(res.code, res.message) };

        // 扣减对应效期批次（若物料启用批次管理）
        deductFefoBatches(draft, {
          physicalWarehouseId: pr.fromWarehouseId,
          logicalWarehouseId: pr.fromLogicalWarehouseId,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.returnQty,
          refDoc,
          operator: action.operator ?? '采退仓库员',
          preferredBatchNo: line.batchNo,
        });

        // 扣减对应 SN 唯一码（若物料启用 SN 管控）
        const mat = findMaterial(draft, line.baseMaterialCode);
        if (mat?.snManaged) {
          const returnSns = draft.inventory.snItems
            .filter(
              (s) =>
                s.baseMaterialCode === line.baseMaterialCode &&
                s.physicalWarehouseId === pr.fromWarehouseId &&
                (!s.logicalWarehouseId || s.logicalWarehouseId === pr.fromLogicalWarehouseId) &&
                (s.status === 'IN_STOCK' || s.status === 'DEFECTIVE'),
            )
            .slice(0, line.returnQty);
          for (const sn of returnSns) {
            const prev = sn.status;
            sn.status = 'VOID';
            draft.inventory.snLedgers.unshift({
              id: nextEntityId(draft, 'SNL'),
              snCode: sn.snCode,
              baseMaterialCode: sn.baseMaterialCode,
              fromStatus: prev,
              toStatus: 'VOID',
              warehouseId: pr.fromWarehouseId,
              refDoc,
              operator: action.operator ?? '采退仓库员',
              note: `随采购退货单 ${pr.returnNo} 退厂核销出库`,
              createdAt: ts,
            });
          }
        }

        line.shippedQty = line.returnQty;
      }

      // 同步写入仓内作业单记录，保证流水 refDoc 点击联查不报错
      if (!draft.inventory.stockDocuments.some((d) => d.id === pr.id || d.docNo === pr.returnNo)) {
        draft.inventory.stockDocuments.unshift({
          id: pr.id,
          docNo: pr.returnNo,
          docType: 'OTHER_OUT',
          physicalWarehouseId: pr.fromWarehouseId,
          fromLogicalWarehouseId: pr.fromLogicalWarehouseId,
          lines: pr.lines.map((l) => ({ baseMaterialCode: l.baseMaterialCode, qty: l.returnQty })),
          reasonCode: 'PURCHASE_RETURN',
          reasonText: `采购退厂出库（原PO ${pr.poNo} / ${pr.supplierName}）：${pr.reason}`,
          status: 'COMPLETED',
          operator: action.operator ?? '采退仓库员',
          createdAt: ts,
        });
      }

      pr.status = 'COMPLETED';
      return {
        state: draft,
        result: okResult('PURCHASE_RETURN_COMPLETED', `采购退货单 ${pr.returnNo} 已完成退厂出库并扣减库存与批次/SN`, {
          primaryDoc: refDoc,
        }),
      };
    }

    case 'CAMPAIGN_PAUSE_AND_RELEASE': {
      const camp = draft.supplyPromo.campaigns.find((c) => c.id === action.campaignId);
      if (!camp) return { state: draft, result: failResult('CAMPAIGN_NOT_FOUND', '未找到大促活动') };
      camp.status = 'PAUSED';
      let releasedTotal = 0;

      for (const poolId of camp.relatedPoolIds) {
        const pool = draft.inventory.activityPools.find((p) => p.id === poolId);
        if (pool && pool.status === 'ACTIVE') {
          const rem = Math.max(0, pool.lockedQty - pool.consumedQty);
          releasedTotal += rem;
          handleInventoryAction(draft, {
            type: 'INVENTORY_RELEASE_FREEZE',
            poolId: pool.id,
            operator: action.operator ?? '大促运营',
          });
        }
      }
      return {
        state: draft,
        result: okResult(
          'CAMPAIGN_PAUSED_AND_RELEASED',
          `大促活动「${camp.name}」已暂停并释放剩余活动锁库 ${releasedTotal} 件`,
        ),
      };
    }

    // ==================== 接口与监控中心 ====================
    case 'INTEGRATION_RETRY_API_LOG': {
      const log = draft.ops.apiLogs.find((l) => l.id === action.logId);
      if (!log) return { state: draft, result: failResult('API_LOG_NOT_FOUND', '未找到接口日志') };
      log.retryCount += 1;
      log.status = 'SUCCESS';
      log.errorMessage = undefined;
      log.responseJson = JSON.stringify({ code: 0, msg: 'RETRY_OK', retriedAt: ts });
      return {
        state: draft,
        result: okResult('API_LOG_RETRIED', `接口报文 ${log.logNo} 重试成功（累计重试 ${log.retryCount} 次）`),
      };
    }

    case 'INTEGRATION_RETRY_RAW_ORDER': {
      const raw = draft.orders.rawOrders.find((r) => r.id === action.rawOrderId);
      if (!raw) return { state: draft, result: failResult('RAW_ORDER_NOT_FOUND', '未找到原始平台订单') };
      if (raw.convertStatus === 'CONVERTED') {
        return { state: draft, result: failResult('ALREADY_CONVERTED', `原始单 ${raw.rawNo} 已成功转单`) };
      }

      // 解析原始平台报文 JSON
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(raw.rawPayloadJson || '{}') as Record<string, unknown>;
      } catch {
        payload = {};
      }

      // 场景 A：买家自助改址等变更待同步单（MODIFIED_PENDING）→ 同步回写已关联订单地址
      if (raw.convertStatus === 'MODIFIED_PENDING' && raw.convertedOrderId) {
        const existingOrd = draft.orders.salesOrders.find((o) => o.id === raw.convertedOrderId);
        if (existingOrd) {
          const nextAddr =
            typeof payload.newAddress === 'string' && payload.newAddress.trim()
              ? payload.newAddress.trim()
              : raw.receiverAddress;
          existingOrd.receiverAddress = nextAddr;
          raw.convertStatus = 'CONVERTED';
          raw.failReason = undefined;
          return {
            state: draft,
            result: okResult(
              'RAW_ORDER_MODIFICATION_SYNCED',
              `已将上游变更单 ${raw.rawNo} 的最新地址同步至订单 ${existingOrd.orderNo}`,
              {
                primaryDoc: {
                  docType: 'SALES_ORDER',
                  docId: existingOrd.id,
                  docNo: existingOrd.orderNo,
                  label: '销售订单',
                },
              },
            ),
          };
        }
      }

      // 场景 B：按真实报文 outerSkuId + platformSkuMappings 解析目标本地 SKU 与真实数量
      const outerSkuId =
        typeof payload.outerSkuId === 'string' && payload.outerSkuId.trim()
          ? payload.outerSkuId.trim()
          : undefined;
      const parsedQty =
        typeof payload.qty === 'number' && Number.isInteger(payload.qty) && payload.qty > 0
          ? payload.qty
          : 1;
      const parsedPaidCents =
        typeof payload.paymentFen === 'number' && Number.isFinite(payload.paymentFen) && payload.paymentFen > 0
          ? Math.round(payload.paymentFen)
          : raw.paidAmountCents;

      let resolvedLocalSku: string;
      if (outerSkuId) {
        const mapping = draft.product.platformSkuMappings.find(
          (m) =>
            m.shopId === raw.shopId &&
            m.platformOuterSkuId === outerSkuId &&
            m.matchStatus === 'MATCHED' &&
            Boolean(m.salesProductSkuCode),
        );
        if (!mapping?.salesProductSkuCode) {
          raw.convertStatus = 'FAILED';
          raw.failReason = `外部货号 ${outerSkuId} 仍未在平台映射表绑定本地销售SKU，请先完成映射后再重试`;
          return {
            state: draft,
            persistOnFailure: true,
            result: failResult('UNMAPPED_PLATFORM_SKU', raw.failReason),
          };
        }
        resolvedLocalSku = mapping.salesProductSkuCode;
      } else {
        resolvedLocalSku = draft.product.salesProducts[0]?.skuCode ?? 'SP-GAN-140W';
      }

      const duplicatePlatformNo = draft.orders.salesOrders.some(
        (o) => o.platformOrderNo === raw.platformOrderNo,
      );
      const targetPlatformNo = duplicatePlatformNo
        ? `${raw.platformOrderNo}-R`
        : raw.platformOrderNo;

      const ingest = ingestAndRunOrder(draft, {
        shopId: raw.shopId,
        platformOrderNo: targetPlatformNo,
        buyerName: raw.buyerName,
        buyerPhone: raw.buyerPhoneMasked,
        receiverName: raw.buyerName,
        receiverProvince: raw.receiverProvince,
        receiverCity: raw.receiverCity,
        receiverDistrict: '核心区',
        receiverAddress: raw.receiverAddress,
        items: [{ salesProductSkuCode: resolvedLocalSku, qty: parsedQty, overrideDealTotalCents: parsedPaidCents }],
        operator: action.operator ?? '接口重试',
      });
      if (!ingest.result.ok || !ingest.result.data?.order) {
        raw.convertStatus = 'FAILED';
        raw.failReason = ingest.result.message;
        return { state: draft, result: ingest.result, persistOnFailure: true };
      }

      raw.convertStatus = 'CONVERTED';
      raw.failReason = undefined;
      raw.convertedOrderId = ingest.result.data.order.id;

      return {
        state: draft,
        result: okResult(
          'RAW_ORDER_CONVERTED',
          `原始单 ${raw.rawNo} 按真实映射(${outerSkuId ?? resolvedLocalSku} → ${resolvedLocalSku} × ${parsedQty})转单成功，生成销售单 ${ingest.result.data.order.orderNo}`,
          { primaryDoc: ingest.result.primaryDoc },
        ),
      };
    }

    case 'INTEGRATION_CONVERT_WMS_RESULT': {
      const rec = draft.ops.wmsResultQueue.find((w) => w.id === action.resultId);
      if (!rec) return { state: draft, result: failResult('WMS_RESULT_NOT_FOUND', '未找到WMS结果记录') };
      if (rec.convertStatus === 'CONVERTED') {
        return { state: draft, result: failResult('ALREADY_CONVERTED', '该WMS结果单已转换处理') };
      }

      if (rec.category === 'SHIPMENT_OUTBOUND') {
        const fo = draft.orders.fulfillments.find(
          (f) => f.fulfillmentNo === rec.sourceDocNo || f.id === rec.sourceDocNo,
        );
        if (!fo) {
          rec.convertStatus = 'FAILED';
          rec.errorMessage = `未找到对应履约发货单 ${rec.sourceDocNo}`;
          return {
            state: draft,
            persistOnFailure: true,
            result: failResult('FULFILLMENT_NOT_FOUND', rec.errorMessage),
          };
        }
        if (fo.status !== 'SHIPPED') {
          if (!Number.isInteger(rec.actualQty) || rec.actualQty <= 0) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = `WMS回传实发数量(${rec.actualQty})无效`;
            return {
              state: draft,
              persistOnFailure: true,
              result: failResult('INVALID_WMS_ACTUAL_QTY', rec.errorMessage),
            };
          }
          if (rec.warehouseId && rec.warehouseId !== fo.physicalWarehouseId) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = `回传实体仓(${rec.warehouseId})与履约单原发货仓(${fo.physicalWarehouseId})不一致，已拦截防错仓扣库`;
            return {
              state: draft,
              persistOnFailure: true,
              result: failResult('WMS_WAREHOUSE_MISMATCH', rec.errorMessage),
            };
          }
          const foTotalQty = fo.items.reduce((s, it) => s + it.qty, 0);
          if (rec.actualQty !== foTotalQty) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = `WMS回传实发(${rec.actualQty})与履约单应发(${foTotalQty})存在差异，当前仅支持整单一致过账，请先核对差异后再处理`;
            return {
              state: draft,
              persistOnFailure: true,
              result: failResult('WMS_OUTBOUND_QTY_MISMATCH', rec.errorMessage),
            };
          }
          // 若履约单包含 SN 管控物料，严禁空 snCodes 走自动配码洗白
          const requiredSnCount = fo.items.reduce((sum, it) => {
            const mat = findMaterial(draft, it.baseMaterialCode);
            return sum + (mat?.snManaged ? it.qty : 0);
          }, 0);
          const providedSns = (rec.snCodes ?? []).map((s) => s.trim()).filter(Boolean);
          if (requiredSnCount > 0 && providedSns.length < requiredSnCount) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = `履约单 ${fo.fulfillmentNo} 需回传 ${requiredSnCount} 个 SN 唯一码，当前回传报文仅包含 ${providedSns.length} 个，禁止自动补码洗白`;
            return {
              state: draft,
              persistOnFailure: true,
              result: failResult('MISSING_WMS_SN_CODES', rec.errorMessage),
            };
          }

          // 隔离出库业务事务：在独立副本上执行多行出库，若任意晚阶段校验失败则彻底丢弃部分扣库/SN变更，仅在原 draft 上记录失败原因
          const txDraft = structuredClone(draft);
          const txFo = txDraft.orders.fulfillments.find((f) => f.id === fo.id)!;
          const out = executeWmsOutboundInternal(txDraft, txFo, {
            waybillNo: rec.waybillNo,
            snCodes: providedSns.length > 0 ? providedSns : undefined,
            operator: action.operator ?? 'WMS结果单转换',
          });
          if (!out.result.ok) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = out.result.message;
            return { state: draft, result: out.result, persistOnFailure: true };
          }
          Object.assign(draft, txDraft);
          const syncedRec = draft.ops.wmsResultQueue?.find((r) => r.id === rec.id);
          if (syncedRec) {
            syncedRec.convertStatus = 'CONVERTED';
            syncedRec.errorMessage = undefined;
          }
          return {
            state: draft,
            result: okResult(
              'WMS_RESULT_CONVERTED',
              `WMS 结果单 ${rec.resultNo} 已转换入账`,
              {
                primaryDoc: out.result.primaryDoc,
                sideEffects: out.result.sideEffects,
              },
            ),
          };
        }
      } else if (rec.category === 'RETURN_INBOUND') {
        const asOrder = draft.orders.afterSales.find(
          (a) => a.afterSalesNo === rec.sourceDocNo || a.rmaNo === rec.sourceDocNo,
        );
        if (!asOrder) {
          rec.convertStatus = 'FAILED';
          rec.errorMessage = `未找到对应售后单 ${rec.sourceDocNo}`;
          return {
            state: draft,
            persistOnFailure: true,
            result: failResult('AFTERSALES_NOT_FOUND', rec.errorMessage),
          };
        }
        if (!Number.isInteger(rec.actualQty) || rec.actualQty <= 0) {
          rec.convertStatus = 'FAILED';
          rec.errorMessage = `售后退货入库实收数量(${rec.actualQty})必须为正整数，禁止 0 件推进待质检`;
          return {
            state: draft,
            persistOnFailure: true,
            result: failResult('INVALID_RETURN_INBOUND_QTY', rec.errorMessage),
          };
        }
        if (asOrder.status === 'WAITING_BUYER_RETURN') {
          asOrder.status = 'PENDING_QC';
          asOrder.updatedAt = ts;
        }
      } else if (rec.category === 'PURCHASE_OR_TRANSFER') {
        const po = draft.supplyPromo.purchaseOrders.find((p) => p.poNo === rec.sourceDocNo);
        if (po) {
          if (po.status !== 'COMPLETED') {
            if (rec.warehouseId && rec.warehouseId !== po.targetWarehouseId) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = `回传实体仓(${rec.warehouseId})与采购单目标仓(${po.targetWarehouseId})不一致，已拦截`;
              return {
                state: draft,
                persistOnFailure: true,
                result: failResult('WMS_WAREHOUSE_MISMATCH', rec.errorMessage),
              };
            }
            const remainPoQty = po.lines.reduce(
              (s, l) => s + Math.max(0, l.orderQty - l.receivedQty),
              0,
            );
            if (!Number.isInteger(rec.actualQty) || rec.actualQty !== remainPoQty) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = `WMS回传实收(${rec.actualQty})与采购单待收剩余(${remainPoQty})不一致，禁止按全量盲目入库`;
              return {
                state: draft,
                persistOnFailure: true,
                result: failResult('WMS_PO_QTY_MISMATCH', rec.errorMessage),
              };
            }
            const poOut = handleCrudAction(draft, {
              type: 'PURCHASE_RECEIVE_INBOUND',
              poId: po.id,
              operator: action.operator ?? 'WMS结果单转换',
            });
            if (!poOut.result.ok) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = poOut.result.message;
              return { state: draft, result: poOut.result, persistOnFailure: true };
            }
          }
        } else {
          const tr = draft.allocation.transferOrders.find((t) => t.transferNo === rec.sourceDocNo);
          if (!tr) {
            rec.convertStatus = 'FAILED';
            rec.errorMessage = `未找到对应采购单或调拨单 ${rec.sourceDocNo}`;
            return {
              state: draft,
              persistOnFailure: true,
              result: failResult('SOURCE_DOC_NOT_FOUND', rec.errorMessage),
            };
          }
          if (tr.status === 'OUTBOUND_IN_TRANSIT') {
            if (rec.warehouseId && rec.warehouseId !== tr.toWarehouseId) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = `回传实体仓(${rec.warehouseId})与调拨单收货仓(${tr.toWarehouseId})不一致，已拦截`;
              return {
                state: draft,
                persistOnFailure: true,
                result: failResult('WMS_WAREHOUSE_MISMATCH', rec.errorMessage),
              };
            }
            const expectedTrQty = tr.lines.reduce(
              (s, l) => s + (l.shippedQty > 0 ? l.shippedQty : l.plannedQty),
              0,
            );
            if (!Number.isInteger(rec.actualQty) || rec.actualQty !== expectedTrQty) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = `WMS回传实收(${rec.actualQty})与调拨单在途应到(${expectedTrQty})不一致，禁止按全量入库`;
              return {
                state: draft,
                persistOnFailure: true,
                result: failResult('WMS_TRANSFER_QTY_MISMATCH', rec.errorMessage),
              };
            }
            const trOut = handleInventoryAction(draft, {
              type: 'TRANSFER_RECEIVE_IN',
              transferId: tr.id,
              operator: action.operator ?? 'WMS结果单转换',
            });
            if (!trOut.result.ok) {
              rec.convertStatus = 'FAILED';
              rec.errorMessage = trOut.result.message;
              return { state: draft, result: trOut.result, persistOnFailure: true };
            }
          }
        }
      } else if (rec.category === 'STOCKTAKE_RESULT') {
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(rec.rawJson || '{}') as Record<string, unknown>;
        } catch {
          parsed = {};
        }
        const sku = typeof parsed.sku === 'string' ? parsed.sku.trim() : '';
        const goodLw = findGoodLogicalWarehouse(draft, rec.warehouseId);
        if (!sku || !goodLw) {
          rec.convertStatus = 'FAILED';
          rec.errorMessage = `盘点结果单 ${rec.resultNo} 缺少有效物料编码或目标逻辑仓`;
          return {
            state: draft,
            persistOnFailure: true,
            result: failResult('INVALID_STOCKTAKE_PAYLOAD', rec.errorMessage),
          };
        }
        const inv = draft.inventory.logicalInventories.find(
          (li) => li.logicalWarehouseId === goodLw.id && li.baseMaterialCode === sku,
        );
        const diff = typeof parsed.diff === 'number' && Number.isFinite(parsed.diff) ? parsed.diff : rec.actualQty - rec.expectedQty;
        const countedQty = inv
          ? Math.max(0, inv.onHandQty + diff)
          : Math.max(0, typeof parsed.wmsQty === 'number' ? parsed.wmsQty : rec.actualQty);
        const adjOut = handleInventoryAction(draft, {
          type: 'INVENTORY_STOCKTAKE_ADJUST',
          logicalWarehouseId: goodLw.id,
          baseMaterialCode: sku,
          countedQty,
          reason: `WMS盘点结果单 ${rec.resultNo}（差异 ${diff >= 0 ? `+${diff}` : diff}）自动转换调账`,
          operator: action.operator ?? 'WMS结果单转换',
        });
        if (!adjOut.result.ok) {
          rec.convertStatus = 'FAILED';
          rec.errorMessage = adjOut.result.message;
          return { state: draft, result: adjOut.result, persistOnFailure: true };
        }
      }

      rec.convertStatus = 'CONVERTED';
      rec.errorMessage = undefined;
      return {
        state: draft,
        result: okResult('WMS_RESULT_CONVERTED', `WMS结果单 ${rec.resultNo}（${rec.sourceDocNo}）已成功转换入账`),
      };
    }

    case 'INTEGRATION_TOGGLE_ALERT_RULE': {
      const rule = draft.ops.alertRules.find((r) => r.id === action.alertRuleId);
      if (!rule) return { state: draft, result: failResult('ALERT_RULE_NOT_FOUND', '未找到预警规则') };
      rule.enabled = action.enabled;
      if (typeof action.thresholdValue === 'number') {
        rule.thresholdValue = action.thresholdValue;
      }
      rule.updatedAt = ts;
      return {
        state: draft,
        result: okResult('ALERT_RULE_UPDATED', `预警规则「${rule.name}」配置已更新`),
      };
    }

    case 'INTEGRATION_MARK_ALERT_READ': {
      if (action.markAll) {
        for (const a of draft.ops.alerts) a.read = true;
        return { state: draft, result: okResult('ALL_ALERTS_READ', '已将全部异常告警标为已读') };
      }
      const alert = draft.ops.alerts.find((a) => a.id === action.alertId);
      if (alert) alert.read = true;
      return { state: draft, result: okResult('ALERT_READ', '告警已标为已读') };
    }

    case 'INTEGRATION_HANDLE_ALERT': {
      const alert = draft.ops.alerts.find((a) => a.id === action.alertId);
      if (!alert) return { state: draft, result: failResult('ALERT_NOT_FOUND', '未找到告警条目') };
      alert.read = true;
      alert.handled = true;
      alert.handledBy = action.operator ?? '值班运维';
      return { state: draft, result: okResult('ALERT_HANDLED', `告警「${alert.title}」已标记为已处理`) };
    }

    // ==================== 配置与权限中心 ====================
    case 'SETTINGS_UPDATE': {
      draft.ops.settings = {
        ...draft.ops.settings,
        ...action.patch,
      };
      appendAuditLog(draft, {
        module: 'settings',
        action: 'SETTINGS_UPDATE',
        operator: action.operator ?? '系统管理员',
        summary: `更新全局业务参数：${Object.keys(action.patch).join('、')}`,
        afterSnapshot: action.patch as Record<string, unknown>,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('SETTINGS_UPDATED', '全局业务参数与脱敏配置已保存并热生效'),
      };
    }

    case 'RBAC_SAVE_ROLE': {
      const role = { ...action.role };
      if (!role.id) role.id = nextEntityId(draft, 'ROLE');
      upsertById(draft.ops.roles, role);
      appendAuditLog(draft, {
        module: 'settings',
        action: 'RBAC_SAVE_ROLE',
        operator: action.operator ?? '安全管理员',
        summary: `保存角色权限矩阵：${role.name}（${role.code}）`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('ROLE_SAVED', `角色「${role.name}」权限配置已保存`, { data: role }),
      };
    }
  }
}
