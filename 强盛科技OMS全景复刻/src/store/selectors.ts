/**
 * 强盛科技全渠道OMS中台 - 实时派生聚合 Selectors
 * 所有驾驶舱 KPI、菜单动态角标、五层库存穿透、模拟器候选池、全局检索与 5 张报表中心统计
 * 100% 由 Store 实时计算，严禁写死任何静态假数字！
 */

import {
  computeBundleAvailableQty,
  computePhysicalInventorySummaries,
  getActiveInventorySyncAction,
  verifyInventoryConservation,
  type InventoryConservationReport,
} from '@/engine/inventoryEngine';
import { buildOrderJourneySteps, selectOrderLinkGraph } from '@/lib/docTrace';
import type {
  ActivityStockPool,
  BatchInventoryItem,
  CenterKey,
  DispatchStockPool,
  DocumentRef,
  FulfillmentStatus,
  InventoryLedger,
  InventorySixMetrics,
  LogicalInventory,
  OmsStoreState,
  PhysicalInventorySummary,
  SalesOrderStatus,
  ShopInventoryMirror,
  SnInventoryItem,
} from '@/types';

export { buildOrderJourneySteps, selectOrderLinkGraph };

// ==================== 1. 经营工作台 6 大 KPI 与图表实时聚合 ====================

export interface DashboardKpiSummary {
  totalOrderCount: number;
  todayOrderCount: number;
  totalGmvCents: number;
  todayGmvCents: number;
  autoAuditRatePercent: number;
  fulfillmentRatePercent: number;
  pendingExceptionCount: number;
  inventoryAlertCount: number;
  channelGmvSeries: Array<{
    shopId: string;
    shopName: string;
    platform: string;
    orderCount: number;
    gmvCents: number;
    sharePercent: number;
  }>;
  statusDistribution: Array<{
    status: SalesOrderStatus;
    count: number;
  }>;
  warehouseStockSeries: Array<{
    warehouseId: string;
    warehouseName: string;
    onHandQty: number;
    availableQty: number;
    reservedQty: number;
    frozenQty: number;
    safetyStockQty: number;
  }>;
  urgentTodos: Array<{
    id: string;
    category: 'ORDER_EXCEPTION' | 'STORE_O2O' | 'AFTERSALES_QC' | 'FINANCE_DIFF' | 'INVENTORY_ALERT';
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    title: string;
    subtitle: string;
    refDoc?: DocumentRef;
    routePath: string;
  }>;
}

export function selectDashboardKpis(state: OmsStoreState): DashboardKpiSummary {
  const allOrders = state.orders.salesOrders;
  const validOrders = allOrders.filter((o) => o.status !== 'CANCELLED');
  const todayPrefix = (state.meta.seedInitializedAt || new Date().toISOString()).slice(0, 10);
  const realTodayPrefix = new Date().toISOString().slice(0, 10);

  const todayOrders = validOrders.filter(
    (o) => o.createdAt.startsWith(todayPrefix) || o.createdAt.startsWith(realTodayPrefix),
  );

  const totalGmvCents = validOrders.reduce((s, o) => s + o.paidAmountCents, 0);
  const todayGmvCents =
    todayOrders.length > 0
      ? todayOrders.reduce((s, o) => s + o.paidAmountCents, 0)
      : totalGmvCents;

  const auditedOrders = validOrders.filter((o) => Boolean(o.auditedAt));
  const autoAuditedOrders = auditedOrders.filter(
    (o) =>
      !o.auditorName ||
      o.auditorName === 'SYSTEM_ENGINE' ||
      o.auditorName.includes('AUTO') ||
      o.auditorName.includes('自动'),
  );
  const autoAuditRatePercent =
    auditedOrders.length > 0
      ? Math.round((autoAuditedOrders.length / auditedOrders.length) * 1000) / 10
      : 0;

  const fulfilledOrders = validOrders.filter((o) =>
    ['SHIPPED', 'COMPLETED', 'PARTIALLY_SHIPPED'].includes(o.status),
  );
  const fulfillmentRatePercent =
    validOrders.length > 0
      ? Math.round((fulfilledOrders.length / validOrders.length) * 1000) / 10
      : 0;

  const pendingOrderExceptions = allOrders.filter((o) =>
    ['EXCEPTION', 'REAUDIT', 'OUT_OF_STOCK', 'HOLD'].includes(o.status),
  );
  const pendingAfterSales = state.orders.afterSales.filter((a) =>
    ['SUBMITTED', 'PENDING_MANUAL_AUDIT', 'PENDING_QC', 'QC_SN_MISMATCH', 'RECALL_IN_TRANSIT'].includes(
      a.status,
    ),
  );
  const pendingStoreO2o = state.orders.fulfillments.filter(
    (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
  );
  const pendingFinanceDiffs = state.finance.reconciliations.filter(
    (r) => r.status === 'DIFF_PENDING',
  );

  const pendingExceptionCount =
    pendingOrderExceptions.length + pendingAfterSales.length + pendingStoreO2o.length;

  const lowSafetyCount = state.inventory.logicalInventories.filter(
    (li) => li.logicalType === 'GOOD_SUPPLY' && li.availableQty < li.safetyStockQty,
  ).length;
  const nearExpiryCount = state.inventory.batches.filter(
    (b) => b.nearExpiryAlert && b.qty > 0,
  ).length;
  const activeStockoutCount = state.inventory.stockoutAlerts.filter(
    (a) => a.status === 'ACTIVE',
  ).length;
  const inventoryAlertCount = lowSafetyCount + nearExpiryCount + activeStockoutCount;

  // 渠道 GMV 实时分布
  const gmvByShop = new Map<string, { orderCount: number; gmvCents: number }>();
  for (const o of validOrders) {
    const cur = gmvByShop.get(o.shopId) ?? { orderCount: 0, gmvCents: 0 };
    cur.orderCount += 1;
    cur.gmvCents += o.paidAmountCents;
    gmvByShop.set(o.shopId, cur);
  }
  const channelGmvSeries = state.master.shops
    .map((shop) => {
      const stat = gmvByShop.get(shop.id) ?? { orderCount: 0, gmvCents: 0 };
      return {
        shopId: shop.id,
        shopName: shop.name,
        platform: shop.platform,
        orderCount: stat.orderCount,
        gmvCents: stat.gmvCents,
        sharePercent:
          totalGmvCents > 0
            ? Math.round((stat.gmvCents / totalGmvCents) * 1000) / 10
            : 0,
      };
    })
    .sort((a, b) => b.gmvCents - a.gmvCents);

  // 订单 13 态实时分布
  const statusMap = new Map<SalesOrderStatus, number>();
  for (const o of allOrders) {
    statusMap.set(o.status, (statusMap.get(o.status) ?? 0) + 1);
  }
  const statusDistribution = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  // 实体仓库存水位分布
  const physicalSummaries = computePhysicalInventorySummaries(state);
  const warehouseStockSeries = state.master.physicalWarehouses.map((wh) => {
    const rows = physicalSummaries.filter((s) => s.physicalWarehouseId === wh.id);
    return {
      warehouseId: wh.id,
      warehouseName: wh.name,
      onHandQty: rows.reduce((s, r) => s + r.onHandQty, 0),
      availableQty: rows.reduce((s, r) => s + r.availableQty, 0),
      reservedQty: rows.reduce((s, r) => s + r.reservedQty, 0),
      frozenQty: rows.reduce((s, r) => s + r.frozenQty, 0),
      safetyStockQty: rows.reduce((s, r) => s + r.safetyStockQty, 0),
    };
  });

  // 实时待办清单
  const urgentTodos: DashboardKpiSummary['urgentTodos'] = [];
  for (const o of pendingOrderExceptions.slice(0, 6)) {
    urgentTodos.push({
      id: `todo-order-${o.id}`,
      category: 'ORDER_EXCEPTION',
      severity: o.status === 'REAUDIT' || o.status === 'OUT_OF_STOCK' ? 'HIGH' : 'MEDIUM',
      title: `${o.orderNo} · ${o.status}`,
      subtitle:
        o.reauditReason ??
        o.exceptionReason ??
        o.holdReasonLabel ??
        '缺货/异常待运营处理',
      refDoc: {
        docType: 'SALES_ORDER',
        docId: o.id,
        docNo: o.orderNo,
        label: '销售订单',
        statusText: o.status,
      },
      routePath:
        o.status === 'REAUDIT'
          ? '/orders/reaudit-pool'
          : o.status === 'OUT_OF_STOCK'
            ? '/orders/shortage-pool'
            : o.status === 'HOLD'
              ? '/orders/hold-pool'
              : '/orders/exceptions',
    });
  }
  for (const fo of pendingStoreO2o.slice(0, 3)) {
    urgentTodos.push({
      id: `todo-o2o-${fo.id}`,
      category: 'STORE_O2O',
      severity: 'HIGH',
      title: `门店O2O待接单：${fo.fulfillmentNo}`,
      subtitle: `归属订单 ${fo.orderNo} · 15分钟SLA倒计时中`,
      refDoc: {
        docType: 'FULFILLMENT',
        docId: fo.id,
        docNo: fo.fulfillmentNo,
        label: '门店履约单',
        statusText: fo.status,
      },
      routePath: '/fulfillment/store-o2o',
    });
  }
  for (const aso of pendingAfterSales.slice(0, 3)) {
    urgentTodos.push({
      id: `todo-as-${aso.id}`,
      category: 'AFTERSALES_QC',
      severity: aso.status === 'QC_SN_MISMATCH' || aso.status === 'RECALL_IN_TRANSIT' ? 'HIGH' : 'MEDIUM',
      title: `逆向售后待处理：${aso.afterSalesNo}（${aso.status}）`,
      subtitle: `${aso.reasonText} · 订单 ${aso.orderNo}`,
      refDoc: {
        docType: 'AFTER_SALES',
        docId: aso.id,
        docNo: aso.afterSalesNo,
        label: '售后申请单',
        statusText: aso.status,
      },
      routePath: aso.status === 'PENDING_QC' || aso.status === 'QC_SN_MISMATCH'
        ? '/orders/return-qc'
        : '/orders/after-sales',
    });
  }
  for (const rec of pendingFinanceDiffs.slice(0, 3)) {
    urgentTodos.push({
      id: `todo-fin-${rec.id}`,
      category: 'FINANCE_DIFF',
      severity: 'MEDIUM',
      title: `核销差异待排查：${rec.reconcileNo}（${rec.diffCategory ?? 'DIFF'}）`,
      subtitle: `订单 ${rec.orderNo} · 差额 ¥${(rec.diffCents / 100).toFixed(2)}`,
      refDoc: {
        docType: 'RECONCILIATION',
        docId: rec.id,
        docNo: rec.reconcileNo,
        label: '核销差异单',
        statusText: rec.status,
      },
      routePath: '/finance/reconciliation',
    });
  }

  return {
    totalOrderCount: validOrders.length,
    todayOrderCount: todayOrders.length > 0 ? todayOrders.length : validOrders.length,
    totalGmvCents,
    todayGmvCents,
    autoAuditRatePercent,
    fulfillmentRatePercent,
    pendingExceptionCount,
    inventoryAlertCount,
    channelGmvSeries,
    statusDistribution,
    warehouseStockSeries,
    urgentTodos,
  };
}

// ==================== 2. 侧栏与顶栏动态异常角标统计 ====================

export interface NavBadgeCounts {
  byCenter: Record<CenterKey, number>;
  byPath: Record<string, number>;
  unreadAlertCount: number;
  pendingExceptionTotal: number;
}

export function selectNavBadgeCounts(state: OmsStoreState): NavBadgeCounts {
  const orders = state.orders.salesOrders;
  const exceptionOrders = orders.filter((o) => o.status === 'EXCEPTION').length;
  const holdOrders = orders.filter((o) => o.status === 'HOLD').length;
  const reauditOrders = orders.filter((o) => o.status === 'REAUDIT').length;
  const shortageOrders = orders.filter((o) => o.status === 'OUT_OF_STOCK').length;
  const pendingAuditOrders = orders.filter((o) => o.status === 'PENDING_AUDIT').length;

  const pendingAfterSales = state.orders.afterSales.filter((a) =>
    ['SUBMITTED', 'PENDING_MANUAL_AUDIT', 'QC_PASSED_DEFECTIVE'].includes(a.status),
  ).length;
  const pendingQc = state.orders.afterSales.filter((a) =>
    ['PENDING_QC', 'QC_SN_MISMATCH', 'RECALLED_PENDING_QC'].includes(a.status),
  ).length;
  const activeRecalls = state.orders.recallOrders.filter((r) =>
    ['INTERCEPTING', 'RECALL_IN_TRANSIT', 'RECALLED_AT_WAREHOUSE'].includes(r.status),
  ).length;

  const pendingWmsFo = state.orders.fulfillments.filter(
    (f) =>
      f.fulfillmentNodeType === 'WAREHOUSE' &&
      ['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING', 'CANCEL_REQUESTED'].includes(f.status),
  ).length;
  const pendingStoreO2o = state.orders.fulfillments.filter(
    (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
  ).length;

  const lowSafetyCount = state.inventory.logicalInventories.filter(
    (li) => li.logicalType === 'GOOD_SUPPLY' && li.availableQty < li.safetyStockQty,
  ).length;
  const nearExpiryCount = state.inventory.batches.filter(
    (b) => b.nearExpiryAlert && b.qty > 0,
  ).length;
  const activeStockouts = state.inventory.stockoutAlerts.filter((a) => a.status === 'ACTIVE').length;
  const wmsDiffCount = state.inventory.wmsReconcileRecords.filter(
    (r) => r.status === 'DIFF_PENDING',
  ).length;

  const failedVehiclePlans = state.allocation.vehiclePlans.filter(
    (v) => v.status === 'DRAFT' && !v.validationResult.passed,
  ).length;
  const batchImbalanceCount = state.allocation.batchPlans.reduce(
    (s, bp) => s + bp.storeAllocations.filter((sa) => sa.imbalanceAlerts.length > 0).length,
    0,
  );

  const financeDiffCount = state.finance.reconciliations.filter(
    (r) => r.status === 'DIFF_PENDING',
  ).length;
  const pendingInvoiceCount = state.finance.invoices.filter((i) =>
    ['PENDING_ISSUE', 'RED_PENDING', 'ISSUE_FAILED'].includes(i.status),
  ).length;
  const pendingRefundSettle = state.finance.refundSettlements.filter(
    (r) => r.status === 'PENDING_CONFIRM',
  ).length;

  const unmappedSkuCount = state.product.platformSkuMappings.filter(
    (m) => m.matchStatus !== 'MATCHED',
  ).length;
  const failedApiCount = state.ops.apiLogs.filter((l) => l.status === 'FAILED').length;
  const failedRawCount = state.orders.rawOrders.filter((r) => r.convertStatus === 'FAILED').length;
  const pendingWmsResults = state.ops.wmsResultQueue.filter(
    (w) => w.convertStatus === 'PENDING' || w.convertStatus === 'FAILED',
  ).length;
  const unreadAlertCount = state.ops.alerts.filter((a) => !a.read).length;
  const unhandledAlertCount = state.ops.alerts.filter((a) => !a.handled).length;

  const byPath: Record<string, number> = {
    '/product/platform-mapping': unmappedSkuCount,
    '/inventory/overview': lowSafetyCount + nearExpiryCount,
    '/inventory/entity-stock': wmsDiffCount,
    '/inventory/logic-stock': activeStockouts,
    '/inventory/batch-sn': nearExpiryCount,
    '/orders/retail': pendingAuditOrders,
    '/orders/exceptions': exceptionOrders,
    '/orders/hold-pool': holdOrders,
    '/orders/reaudit-pool': reauditOrders,
    '/orders/shortage-pool': shortageOrders,
    '/orders/after-sales': pendingAfterSales,
    '/orders/return-qc': pendingQc,
    '/orders/recall-intercept': activeRecalls,
    '/fulfillment/shipments': pendingWmsFo,
    '/fulfillment/store-o2o': pendingStoreO2o,
    '/allocation/batch-plans': batchImbalanceCount,
    '/allocation/vehicle-dispatch': failedVehiclePlans,
    '/finance/reconciliation': financeDiffCount,
    '/finance/refund-settlement': pendingRefundSettle,
    '/finance/einvoice': pendingInvoiceCount,
    '/integration/raw-orders': failedRawCount,
    '/integration/wms-results': pendingWmsResults,
    '/integration/api-logs': failedApiCount,
    '/integration/alerts': unhandledAlertCount,
  };

  const ordersBadge =
    exceptionOrders + holdOrders + reauditOrders + shortageOrders + pendingAfterSales + pendingQc + activeRecalls;
  const inventoryBadge = lowSafetyCount + nearExpiryCount + activeStockouts + wmsDiffCount;
  const fulfillmentBadge = pendingStoreO2o + pendingWmsFo;
  const allocationBadge = failedVehiclePlans + batchImbalanceCount;
  const financeBadge = financeDiffCount + pendingInvoiceCount + pendingRefundSettle;
  const integrationBadge = unhandledAlertCount + failedApiCount + failedRawCount + pendingWmsResults;

  const byCenter: Record<CenterKey, number> = {
    dashboard: 0,
    foundation: 0,
    product: unmappedSkuCount,
    inventory: inventoryBadge,
    strategy: 0,
    orders: ordersBadge,
    fulfillment: fulfillmentBadge,
    allocation: allocationBadge,
    finance: financeBadge,
    'supply-promo': state.supplyPromo.purchaseOrders.filter((p) => p.status === 'DRAFT').length,
    integration: integrationBadge,
    reports: 0,
    settings: state.ops.aiPendingActions.filter((a) => a.status === 'PENDING_CONFIRM').length,
  };

  return {
    byCenter,
    byPath,
    unreadAlertCount,
    pendingExceptionTotal: ordersBadge + pendingStoreO2o + financeDiffCount,
  };
}

// ==================== 3. 顶栏业务演练模拟器实时候选池 ====================

export function selectPendingSimulatorTargets(state: OmsStoreState): {
  pendingWmsFulfillments: Array<{ fulfillmentNo: string; orderNo: string; warehouseName: string }>;
  pendingStoreO2oOrders: Array<{ fulfillmentNo: string; orderNo: string; storeName: string }>;
  interceptableOrders: Array<{ orderNo: string; fulfillmentNo: string; status: FulfillmentStatus }>;
} {
  const whName = (pwId: string) =>
    state.master.physicalWarehouses.find((w) => w.id === pwId)?.name ?? pwId;

  const pendingWmsFulfillments = state.orders.fulfillments
    .filter(
      (f) =>
        f.fulfillmentNodeType === 'WAREHOUSE' &&
        ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED', 'CREATED'].includes(f.status),
    )
    .map((f) => ({
      fulfillmentNo: f.fulfillmentNo,
      orderNo: f.orderNo,
      warehouseName: whName(f.physicalWarehouseId),
    }));

  const pendingStoreO2oOrders = state.orders.fulfillments
    .filter((f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT')
    .map((f) => {
      const outlet = state.master.storeOutlets.find(
        (s) => s.physicalWarehouseId === f.physicalWarehouseId,
      );
      return {
        fulfillmentNo: f.fulfillmentNo,
        orderNo: f.orderNo,
        storeName: outlet?.name ?? whName(f.physicalWarehouseId),
      };
    });

  const interceptableOrders = state.orders.fulfillments
    .filter(
      (f) =>
        f.fulfillmentNodeType === 'WAREHOUSE' &&
        ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED', 'SHIPPED'].includes(f.status),
    )
    .map((f) => ({
      orderNo: f.orderNo,
      fulfillmentNo: f.fulfillmentNo,
      status: f.status,
    }));

  return {
    pendingWmsFulfillments,
    pendingStoreO2oOrders,
    interceptableOrders,
  };
}

// ==================== 4. 五层库存穿透视图选择器（L0~L4） ====================

export interface FiveLayerInventoryView {
  baseMaterialCode: string;
  materialName: string;
  totals: InventorySixMetrics;
  conservation: InventoryConservationReport;
  l0Batches: BatchInventoryItem[];
  l0SnItems: SnInventoryItem[];
  l1PhysicalSummaries: PhysicalInventorySummary[];
  l2LogicalInventories: LogicalInventory[];
  l3ChannelRatios: Array<{ shopId: string; shopName: string; ratioBP: number; ratio: number }>;
  l3ActivityPools: ActivityStockPool[];
  l3DispatchPools: DispatchStockPool[];
  l4ShopMirrors: ShopInventoryMirror[];
  relatedBundles: Array<{ salesProductSkuCode: string; name: string; availableSets: number }>;
  recentLedgers: InventoryLedger[];
}

export function selectFiveLayerInventoryView(
  state: OmsStoreState,
  baseMaterialCode: string,
): FiveLayerInventoryView {
  const mat = state.product.baseMaterials.find((m) => m.code === baseMaterialCode);
  const l2LogicalInventories = state.inventory.logicalInventories.filter(
    (li) => li.baseMaterialCode === baseMaterialCode,
  );
  const l1PhysicalSummaries = computePhysicalInventorySummaries(state).filter(
    (ps) => ps.baseMaterialCode === baseMaterialCode,
  );

  const totals: InventorySixMetrics = l1PhysicalSummaries.reduce(
    (acc, row) => ({
      onHandQty: acc.onHandQty + row.onHandQty,
      availableQty: acc.availableQty + row.availableQty,
      reservedQty: acc.reservedQty + row.reservedQty,
      frozenQty: acc.frozenQty + row.frozenQty,
      inTransitQty: acc.inTransitQty + row.inTransitQty,
      safetyStockQty: acc.safetyStockQty + row.safetyStockQty,
    }),
    { onHandQty: 0, availableQty: 0, reservedQty: 0, frozenQty: 0, inTransitQty: 0, safetyStockQty: 0 },
  );

  const relatedSalesProducts = state.product.salesProducts.filter((sp) =>
    sp.components.some((c) => c.baseMaterialCode === baseMaterialCode),
  );
  const relatedSkuSet = new Set(relatedSalesProducts.map((sp) => sp.skuCode));

  const syncAction = getActiveInventorySyncAction(state);
  const l3ChannelRatios = state.master.shops.map((shop) => {
    const ratio = syncAction.channelRatios[shop.id] ?? shop.channelRatio;
    return {
      shopId: shop.id,
      shopName: shop.name,
      ratio,
      ratioBP: Math.round(ratio * 10000),
    };
  });

  const relatedBundles = relatedSalesProducts
    .filter((sp) => sp.salesType === 'BUNDLE')
    .map((sp) => ({
      salesProductSkuCode: sp.skuCode,
      name: sp.name,
      availableSets: computeBundleAvailableQty(state, sp),
    }));

  return {
    baseMaterialCode,
    materialName: mat?.name ?? baseMaterialCode,
    totals,
    conservation: verifyInventoryConservation(state),
    l0Batches: state.inventory.batches.filter((b) => b.baseMaterialCode === baseMaterialCode),
    l0SnItems: state.inventory.snItems.filter((s) => s.baseMaterialCode === baseMaterialCode),
    l1PhysicalSummaries,
    l2LogicalInventories,
    l3ChannelRatios,
    l3ActivityPools: state.inventory.activityPools.filter(
      (p) => p.baseMaterialCode === baseMaterialCode,
    ),
    l3DispatchPools: state.inventory.dispatchPools.filter(
      (p) => p.baseMaterialCode === baseMaterialCode,
    ),
    l4ShopMirrors: state.inventory.shopMirrors.filter((m) =>
      relatedSkuSet.has(m.salesProductSkuCode),
    ),
    relatedBundles,
    recentLedgers: state.inventory.ledgers
      .filter((l) => l.baseMaterialCode === baseMaterialCode)
      .slice(0, 20),
  };
}

// ==================== 5. 报表中心 5 张动态统计报表（#71~#75，零写死假数字） ====================

/** #71 销售与渠道经营分析 */
export function selectSalesChannelReport(state: OmsStoreState) {
  const validOrders = state.orders.salesOrders.filter((o) => o.status !== 'CANCELLED');
  const validOrderIdSet = new Set(validOrders.map((o) => o.id));
  const cancelledOrders = state.orders.salesOrders.filter((o) => o.status === 'CANCELLED');
  const totalGmvCents = validOrders.reduce((s, o) => s + o.paidAmountCents, 0);
  // 仅扣减有效（非取消）订单的实退/应退额，避免取消单已被排除出 GMV 后又被 AP_REFUND 双重扣减
  const validOrderRefundBills = state.finance.receivableBills.filter(
    (b) => b.direction === 'AP_REFUND' && validOrderIdSet.has(b.orderId),
  );
  const totalRefundCents = validOrderRefundBills.reduce((s, b) => s + b.totalAmountCents, 0);
  const totalCommissionCents = state.finance.statementBills
    .filter((s) => s.billCategory === 'PLATFORM_COMMISSION' || s.billCategory === 'INFLUENCER_COMMISSION')
    .reduce((s, st) => s + Math.abs(st.amountCents), 0);

  const byShop = state.master.shops.map((shop) => {
    const shopOrders = validOrders.filter((o) => o.shopId === shop.id);
    const gmvCents = shopOrders.reduce((s, o) => s + o.paidAmountCents, 0);
    const refundCents = validOrderRefundBills
      .filter((b) => b.shopId === shop.id)
      .reduce((s, b) => s + b.totalAmountCents, 0);
    const orderCount = shopOrders.length;
    const avgOrderValueCents = orderCount > 0 ? Math.round(gmvCents / orderCount) : 0;
    return {
      shopId: shop.id,
      shopName: shop.name,
      platform: shop.platform,
      channelType: shop.channelType,
      orderCount,
      gmvCents,
      refundCents,
      netSalesCents: Math.max(0, gmvCents - refundCents),
      avgOrderValueCents,
      gmvSharePercent: totalGmvCents > 0 ? Math.round((gmvCents / totalGmvCents) * 1000) / 10 : 0,
    };
  });

  return {
    totalOrderCount: validOrders.length,
    cancelledOrderCount: cancelledOrders.length,
    totalGmvCents,
    totalRefundCents,
    netSalesCents: Math.max(0, totalGmvCents - totalRefundCents),
    totalCommissionCents,
    avgOrderValueCents: validOrders.length > 0 ? Math.round(totalGmvCents / validOrders.length) : 0,
    byShop,
  };
}

/** #72 商品动销与 SKU 毛利分析 */
export function selectProductProfitReport(state: OmsStoreState) {
  const validOrders = state.orders.salesOrders.filter((o) => o.status !== 'CANCELLED');
  const map = new Map<
    string,
    {
      baseMaterialCode: string;
      materialName: string;
      soldQty: number;
      giftQty: number;
      revenueCents: number;
      costCents: number;
      feeCents: number;
      orderIds: Set<string>;
    }
  >();

  for (const mat of state.product.baseMaterials) {
    map.set(mat.code, {
      baseMaterialCode: mat.code,
      materialName: mat.name,
      soldQty: 0,
      giftQty: 0,
      revenueCents: 0,
      costCents: 0,
      feeCents: 0,
      orderIds: new Set(),
    });
  }

  for (const order of validOrders) {
    for (const line of order.items) {
      const mat = state.product.baseMaterials.find((m) => m.code === line.baseMaterialCode);
      let entry = map.get(line.baseMaterialCode);
      if (!entry) {
        entry = {
          baseMaterialCode: line.baseMaterialCode,
          materialName: line.materialName,
          soldQty: 0,
          giftQty: 0,
          revenueCents: 0,
          costCents: 0,
          feeCents: 0,
          orderIds: new Set(),
        };
        map.set(line.baseMaterialCode, entry);
      }
      if (line.isGift) {
        entry.giftQty += line.qty;
      } else {
        entry.soldQty += line.qty;
        entry.revenueCents += line.apportionedAmountCents;
      }
      entry.costCents += (mat?.costPriceCents ?? 0) * line.qty;
      entry.orderIds.add(order.id);
    }
  }

  for (const bill of state.finance.receivableBills) {
    if (bill.direction !== 'AR') continue;
    for (const d of bill.skuDetails) {
      const entry = map.get(d.baseMaterialCode);
      if (entry) entry.feeCents += d.apportionedFeeCents;
    }
  }

  const rows = Array.from(map.values())
    .map((e) => {
      const grossProfitCents = e.revenueCents - e.costCents - e.feeCents;
      const grossMarginPercent =
        e.revenueCents > 0 ? Math.round((grossProfitCents / e.revenueCents) * 1000) / 10 : 0;
      return {
        baseMaterialCode: e.baseMaterialCode,
        materialName: e.materialName,
        orderCount: e.orderIds.size,
        soldQty: e.soldQty,
        giftQty: e.giftQty,
        revenueCents: e.revenueCents,
        costCents: e.costCents,
        feeCents: e.feeCents,
        grossProfitCents,
        grossMarginPercent,
      };
    })
    .sort((a, b) => b.revenueCents - a.revenueCents);

  const totalRevenueCents = rows.reduce((s, r) => s + r.revenueCents, 0);
  const totalGrossProfitCents = rows.reduce((s, r) => s + r.grossProfitCents, 0);

  return {
    totalRevenueCents,
    totalGrossProfitCents,
    overallMarginPercent:
      totalRevenueCents > 0
        ? Math.round((totalGrossProfitCents / totalRevenueCents) * 1000) / 10
        : 0,
    rows,
  };
}

/** #73 履约时效与仓店 O2O 表现分析 */
export function selectFulfillmentSlaReport(state: OmsStoreState) {
  const fulfillments = state.orders.fulfillments;
  const totalCount = fulfillments.length;
  const shippedCount = fulfillments.filter((f) => f.status === 'SHIPPED').length;
  const storeFulfillments = fulfillments.filter((f) => f.fulfillmentNodeType === 'STORE_O2O');
  const reroutedCount = state.orders.storeRejectRecords.length;
  const timeoutCount = state.orders.storeRejectRecords.filter(
    (r) => r.reasonCode === 'ACCEPT_TIMEOUT',
  ).length;

  const byWarehouse = state.master.physicalWarehouses.map((wh) => {
    const whFos = fulfillments.filter((f) => f.physicalWarehouseId === wh.id);
    const shipped = whFos.filter((f) => f.status === 'SHIPPED').length;
    const cancelled = whFos.filter(
      (f) => f.status === 'CANCELLED' || f.status === 'REROUTED_CLOSED',
    ).length;
    const rejects = state.orders.storeRejectRecords.filter(
      (r) => r.storeWarehouseId === wh.id,
    ).length;
    return {
      warehouseId: wh.id,
      warehouseName: wh.name,
      warehouseType: wh.type,
      totalFulfillments: whFos.length,
      shippedCount: shipped,
      cancelledOrReroutedCount: cancelled,
      storeRejectCount: rejects,
      shipRatePercent:
        whFos.length > 0 ? Math.round((shipped / whFos.length) * 1000) / 10 : 0,
    };
  });

  const byCarrier = state.master.carriers.map((c) => {
    const pkgs = state.orders.packages.filter((p) => p.carrierCode === c.code);
    const signed = pkgs.filter((p) => p.status === 'SIGNED').length;
    const exceptionOrRecall = pkgs.filter((p) =>
      ['EXCEPTION', 'RECALL_RETURNING', 'RECALLED'].includes(p.status),
    ).length;
    const totalEstFreightCents = pkgs.reduce((s, p) => s + p.estimatedFreightCents, 0);
    return {
      carrierCode: c.code,
      carrierName: c.name,
      packageCount: pkgs.length,
      signedCount: signed,
      exceptionOrRecallCount: exceptionOrRecall,
      totalEstFreightCents,
    };
  });

  return {
    totalFulfillments: totalCount,
    shippedCount,
    overallShipRatePercent:
      totalCount > 0 ? Math.round((shippedCount / totalCount) * 1000) / 10 : 0,
    storeO2oCount: storeFulfillments.length,
    storeRejectRerouteCount: reroutedCount,
    storeTimeoutFuseCount: timeoutCount,
    byWarehouse,
    byCarrier,
  };
}

/** #74 售后退换与质检品质分析 */
export function selectAfterSalesQualityReport(state: OmsStoreState) {
  const list = state.orders.afterSales;
  const totalOrders = Math.max(1, state.orders.salesOrders.length);
  const totalRefundCents = list.reduce((s, a) => s + a.refundAmountCents, 0);
  const qcRecords = state.orders.returnQcRecords;
  const snMismatchCount = qcRecords.filter((q) => q.result === 'SN_MISMATCH').length;
  const defectiveCount = qcRecords.filter((q) => q.result === 'DEFECTIVE').length;
  const goodCount = qcRecords.filter((q) => q.result === 'GOOD').length;

  const byTypeMap = new Map<string, { type: string; count: number; refundCents: number }>();
  for (const a of list) {
    const cur = byTypeMap.get(a.type) ?? { type: a.type, count: 0, refundCents: 0 };
    cur.count += 1;
    cur.refundCents += a.refundAmountCents;
    byTypeMap.set(a.type, cur);
  }

  const byReasonMap = new Map<string, { reasonCode: string; reasonText: string; count: number }>();
  for (const a of list) {
    const cur = byReasonMap.get(a.reasonCode) ?? {
      reasonCode: a.reasonCode,
      reasonText: a.reasonText,
      count: 0,
    };
    cur.count += 1;
    byReasonMap.set(a.reasonCode, cur);
  }

  return {
    totalAfterSalesCount: list.length,
    afterSalesRatePercent: Math.round((list.length / totalOrders) * 1000) / 10,
    totalRefundCents,
    recallCount: state.orders.recallOrders.length,
    qcTotalCount: qcRecords.length,
    qcGoodCount: goodCount,
    qcDefectiveCount: defectiveCount,
    qcSnMismatchCount: snMismatchCount,
    byType: Array.from(byTypeMap.values()),
    byReason: Array.from(byReasonMap.values()).sort((a, b) => b.count - a.count),
  };
}

/** #75 库存健康度、周转与采购补货分析 */
export function selectInventoryTurnoverReport(state: OmsStoreState) {
  const summaries = computePhysicalInventorySummaries(state);
  const totalOnHandQty = summaries.reduce((s, r) => s + r.onHandQty, 0);
  const totalAvailableQty = summaries.reduce((s, r) => s + r.availableQty, 0);
  const totalReservedQty = summaries.reduce((s, r) => s + r.reservedQty, 0);
  const totalFrozenQty = summaries.reduce((s, r) => s + r.frozenQty, 0);
  const totalInTransitQty = summaries.reduce((s, r) => s + r.inTransitQty, 0);
  const totalDefectiveQty = summaries.reduce((s, r) => s + r.defectiveOnHandQty, 0);

  let totalInventoryValueCents = 0;
  const byMaterial = state.product.baseMaterials.map((mat) => {
    const rows = summaries.filter((s) => s.baseMaterialCode === mat.code);
    const onHandQty = rows.reduce((s, r) => s + r.onHandQty, 0);
    const availableQty = rows.reduce((s, r) => s + r.availableQty, 0);
    const reservedQty = rows.reduce((s, r) => s + r.reservedQty, 0);
    const inTransitQty = rows.reduce((s, r) => s + r.inTransitQty, 0);
    const defectiveQty = rows.reduce((s, r) => s + r.defectiveOnHandQty, 0);
    const safetyStockQty = rows.reduce((s, r) => s + r.safetyStockQty, 0);
    const valueCents = onHandQty * mat.costPriceCents;
    totalInventoryValueCents += valueCents;

    const nearExpiryBatches = state.inventory.batches.filter(
      (b) => b.baseMaterialCode === mat.code && b.nearExpiryAlert && b.qty > 0,
    );
    const nearExpiryQty = nearExpiryBatches.reduce((s, b) => s + b.qty, 0);

    const demandTotal = state.allocation.demandPlans
      .filter((d) => d.baseMaterialCode === mat.code)
      .reduce((s, d) => s + d.monthlyDemandQty, 0);
    const estDailySales = Math.max(1, Math.round(demandTotal / 30));
    const estimatedDioDays = Math.min(180, Math.round(availableQty / estDailySales));

    return {
      baseMaterialCode: mat.code,
      materialName: mat.name,
      onHandQty,
      availableQty,
      reservedQty,
      inTransitQty,
      defectiveQty,
      safetyStockQty,
      nearExpiryQty,
      valueCents,
      estimatedDioDays,
      belowSafety: availableQty < safetyStockQty,
    };
  });

  const activePoCount = state.supplyPromo.purchaseOrders.filter((p) =>
    ['DRAFT', 'APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(p.status),
  ).length;
  const activeTransferCount = state.allocation.transferOrders.filter((t) =>
    ['CREATED', 'APPROVED', 'OUTBOUND_IN_TRANSIT'].includes(t.status),
  ).length;

  return {
    totalOnHandQty,
    totalAvailableQty,
    totalReservedQty,
    totalFrozenQty,
    totalInTransitQty,
    totalDefectiveQty,
    totalInventoryValueCents,
    nearExpiryBatchCount: state.inventory.batches.filter((b) => b.nearExpiryAlert && b.qty > 0)
      .length,
    activePoCount,
    activeTransferCount,
    conservationOk: verifyInventoryConservation(state).ok,
    byMaterial,
  };
}

// ==================== 6. 全局 Cmd+K 单据与主数据实时检索索引 ====================

export interface GlobalSearchDocItem {
  id: string;
  keyword: string;
  title: string;
  subtitle: string;
  docRef?: DocumentRef;
  routePath?: string;
}

const SEARCH_STATUS_LABELS: Record<string, string> = {
  PENDING_AUDIT: '待审核',
  PENDING_ROUTING: '待寻仓',
  HOLD: 'Hold暂存',
  REAUDIT: '风控复审',
  EXCEPTION: '异常拦截',
  OUT_OF_STOCK: '缺货挂起',
  AUDITED: '已审核',
  ROUTED: '已寻仓',
  PENDING_SHIPMENT: '待发货',
  SHIPPED: '已发货',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  CREATED: '待推仓',
  DISPATCHED_WMS: '已推WMS',
  STORE_PENDING_ACCEPT: '待门店接单',
  STORE_ACCEPTED: '门店已接单',
  STORE_REJECTED: '门店已拒单',
  REROUTED_CLOSED: '改派关闭',
  INTERCEPTING: '拦截中',
  INTERCEPTED: '拦截成功',
  INTERCEPT_FAILED_SHIPPED: '拦截失败已出库',
  WAITING_BUYER_RETURN: '待买家寄回',
  PENDING_QC: '待质检',
  REFUND_PENDING: '待退款',
  REFUNDED: '已退款',
  CLOSED: '已关闭',
  IN_STOCK: '在库',
  LOCKED: '已锁定',
  RETURNED: '退回待检',
  ISSUED_BLUE: '已开蓝票',
  RED_ISSUED: '已红冲',
  PENDING_ISSUE: '待开票',
};

function labelSearchStatus(raw: string): string {
  return SEARCH_STATUS_LABELS[raw] ?? raw;
}

export function selectGlobalSearchIndex(state: OmsStoreState): GlobalSearchDocItem[] {
  const items: GlobalSearchDocItem[] = [];
  const shopNameMap = new Map(state.master.shops.map((s) => [s.id, s.name]));

  for (const o of state.orders.salesOrders) {
    const statusLabel = labelSearchStatus(o.status);
    const shopName = shopNameMap.get(o.shopId) ?? o.shopId;
    items.push({
      id: `idx-so-${o.id}`,
      keyword: `${o.orderNo} ${o.platformOrderNo} ${o.buyerName} ${o.buyerPhoneMasked} ${shopName} ${statusLabel}`.toLowerCase(),
      title: `${shopName} · ¥${(o.paidAmountCents / 100).toFixed(2)}`,
      subtitle: `平台单号 ${o.platformOrderNo} · ${o.receiverProvince}${o.receiverCity}`,
      docRef: {
        docType: 'SALES_ORDER',
        docId: o.id,
        docNo: o.orderNo,
        label: '销售订单',
        statusText: statusLabel,
      },
    });
  }
  for (const f of state.orders.fulfillments) {
    const statusLabel = labelSearchStatus(f.status);
    items.push({
      id: `idx-fo-${f.id}`,
      keyword: `${f.fulfillmentNo} ${f.orderNo} ${f.waybillNo ?? ''} ${statusLabel}`.toLowerCase(),
      title: `关联订单 ${f.orderNo}`,
      subtitle: `履约发货单 · ${f.physicalWarehouseId} · ${f.waybillNo ?? '未打单'}`,
      docRef: {
        docType: 'FULFILLMENT',
        docId: f.id,
        docNo: f.fulfillmentNo,
        label: '履约发货单',
        statusText: statusLabel,
      },
    });
  }
  for (const a of state.orders.afterSales) {
    const statusLabel = labelSearchStatus(a.status);
    items.push({
      id: `idx-as-${a.id}`,
      keyword: `${a.afterSalesNo} ${a.orderNo} ${a.rmaNo ?? ''} ${statusLabel}`.toLowerCase(),
      title: `售后关联 ${a.orderNo}`,
      subtitle: `售后单 · ${a.type} · 退款 ¥${(a.refundAmountCents / 100).toFixed(2)}`,
      docRef: {
        docType: 'AFTER_SALES',
        docId: a.id,
        docNo: a.afterSalesNo,
        label: '售后申请单',
        statusText: statusLabel,
      },
    });
  }
  for (const sn of state.inventory.snItems) {
    const statusLabel = labelSearchStatus(sn.status);
    items.push({
      id: `idx-sn-${sn.snCode}`,
      keyword: `${sn.snCode} ${sn.baseMaterialCode} ${statusLabel}`.toLowerCase(),
      title: `${sn.baseMaterialCode} · ${sn.physicalWarehouseId}`,
      subtitle: `SN唯一码台账`,
      docRef: {
        docType: 'SN_ITEM',
        docId: sn.snCode,
        docNo: sn.snCode,
        label: 'SN唯一码',
        statusText: statusLabel,
      },
    });
  }
  for (const tr of state.allocation.transferOrders) {
    const statusLabel = labelSearchStatus(tr.status);
    items.push({
      id: `idx-tr-${tr.id}`,
      keyword: `${tr.transferNo} ${tr.dispatchNo ?? ''} ${statusLabel}`.toLowerCase(),
      title: `${tr.fromWarehouseId} → ${tr.toWarehouseId}`,
      subtitle: `仓间调拨单`,
      docRef: {
        docType: 'TRANSFER_ORDER',
        docId: tr.id,
        docNo: tr.transferNo,
        label: '仓间调拨单',
        statusText: statusLabel,
      },
    });
  }
  for (const inv of state.finance.invoices) {
    const statusLabel = labelSearchStatus(inv.status);
    items.push({
      id: `idx-inv-${inv.id}`,
      keyword: `${inv.docNo} ${inv.invoiceNo} ${inv.orderNo} ${statusLabel}`.toLowerCase(),
      title: `${inv.invoiceType === 'BLUE' ? '数电蓝票' : '数电红票'} · ${inv.orderNo}`,
      subtitle: `发票号 ${inv.invoiceNo}`,
      docRef: {
        docType: 'EINVOICE',
        docId: inv.id,
        docNo: inv.docNo,
        label: '数电发票',
        statusText: statusLabel,
      },
    });
  }
  for (const rule of state.strategies) {
    items.push({
      id: `idx-rule-${rule.id}`,
      keyword: `${rule.code} ${rule.name} ${rule.category}`.toLowerCase(),
      title: rule.name,
      subtitle: `策略规则 · ${rule.category} · ${rule.enabled ? '启用' : '停用'}`,
      docRef: {
        docType: 'STRATEGY_RULE',
        docId: rule.id,
        docNo: rule.code,
        label: '策略规则',
        statusText: rule.enabled ? '已启用' : '已停用',
      },
    });
  }

  return items;
}
