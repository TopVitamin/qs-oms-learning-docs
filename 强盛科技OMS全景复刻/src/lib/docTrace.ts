/**
 * 全链路单据关联图谱构建器（支撑 OrderJourney 7节点溯源与跨单据零跳转联查）
 * 纯函数实现，零 React/Zustand 依赖
 */

import type {
  AfterSalesOrder,
  DocumentRef,
  EInvoiceRecord,
  FulfillmentOrder,
  InventoryLedger,
  JourneyRuleBadge,
  JourneyStage,
  JourneyStepNode,
  LogisticsPackage,
  OmsStoreState,
  OrderJourneyEvent,
  RawPlatformOrder,
  RecallOrder,
  ReceivableBill,
  ReconciliationRecord,
  ReturnQcRecord,
  SalesOrder,
  SnInventoryItem,
  StoreRejectRecord,
} from '@/types';

export interface OrderLinkGraph {
  order: SalesOrder;
  rawOrder?: RawPlatformOrder;
  journeyEvents: OrderJourneyEvent[];
  fulfillments: FulfillmentOrder[];
  storeRejectRecords: StoreRejectRecord[];
  packages: LogisticsPackage[];
  afterSales: AfterSalesOrder[];
  returnQcRecords: ReturnQcRecord[];
  recallOrders: RecallOrder[];
  inventoryLedgers: InventoryLedger[];
  snItems: SnInventoryItem[];
  receivableBills: ReceivableBill[];
  reconciliations: ReconciliationRecord[];
  invoices: EInvoiceRecord[];
  allRefs: DocumentRef[];
}

const SEVEN_STAGES: Array<{ stage: JourneyStage; title: string }> = [
  { stage: 'ORDER_INGEST', title: '平台拉单' },
  { stage: 'BUNDLE_SPLIT', title: '商品拆解' },
  { stage: 'INVENTORY_RESERVE', title: '库存预占' },
  { stage: 'STRATEGY_HIT', title: '策略命中' },
  { stage: 'WAREHOUSE_ROUTE', title: '寻仓结果' },
  { stage: 'FULFILLMENT_AND_AFTERSALES', title: '履约发货与售后' },
  { stage: 'FINANCE_RECONCILE', title: '财务核销' },
];

/**
 * 按 orderId 或 orderNo 聚合订单上下游全链路关联单据拓扑
 */
export function selectOrderLinkGraph(
  state: OmsStoreState,
  orderIdOrNo: string,
): OrderLinkGraph | null {
  const order = state.orders.salesOrders.find(
    (o) => o.id === orderIdOrNo || o.orderNo === orderIdOrNo || o.platformOrderNo === orderIdOrNo,
  );
  if (!order) return null;

  const rawOrder = state.orders.rawOrders.find(
    (r) => r.convertedOrderId === order.id || r.platformOrderNo === order.platformOrderNo,
  );
  const journeyEvents = state.orders.journeyEvents
    .filter((e) => e.orderId === order.id)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  const fulfillments = state.orders.fulfillments.filter((f) => f.orderId === order.id);
  const fulfillmentIdSet = new Set(fulfillments.map((f) => f.id));

  const storeRejectRecords = state.orders.storeRejectRecords.filter((r) => r.orderId === order.id);
  const packages = state.orders.packages.filter(
    (p) => p.orderId === order.id || fulfillmentIdSet.has(p.fulfillmentId),
  );
  const afterSales = state.orders.afterSales.filter((a) => a.orderId === order.id);
  const returnQcRecords = state.orders.returnQcRecords.filter((q) => q.orderId === order.id);
  const recallOrders = state.orders.recallOrders.filter((r) => r.orderId === order.id);

  const relatedDocIds = new Set<string>([
    order.id,
    ...fulfillments.map((f) => f.id),
    ...afterSales.map((a) => a.id),
    ...returnQcRecords.map((q) => q.id),
    ...recallOrders.map((r) => r.id),
  ]);

  const inventoryLedgers = state.inventory.ledgers.filter(
    (l) => relatedDocIds.has(l.refDoc.docId) || l.refDoc.docNo === order.orderNo,
  );

  const snSet = new Set<string>();
  order.items.forEach((item) => item.assignedSns.forEach((sn) => snSet.add(sn)));
  fulfillments.forEach((f) => f.items.forEach((it) => it.assignedSns.forEach((sn) => snSet.add(sn))));

  const snItems = state.inventory.snItems.filter(
    (sn) => sn.boundOrderId === order.id || snSet.has(sn.snCode),
  );

  const receivableBills = state.finance.receivableBills.filter((b) => b.orderId === order.id);
  const reconciliations = state.finance.reconciliations.filter((r) => r.orderId === order.id);
  const invoices = state.finance.invoices.filter((inv) => inv.orderId === order.id);

  const allRefs: DocumentRef[] = [];
  if (rawOrder) {
    allRefs.push({
      docType: 'RAW_ORDER',
      docId: rawOrder.id,
      docNo: rawOrder.rawNo,
      label: '原始订单',
    });
  }
  fulfillments.forEach((f) =>
    allRefs.push({
      docType: 'FULFILLMENT',
      docId: f.id,
      docNo: f.fulfillmentNo,
      label: f.fulfillmentNodeType === 'STORE_O2O' ? '门店履约单' : '履约发货单',
      statusText: f.status,
    }),
  );
  packages.forEach((p) =>
    allRefs.push({
      docType: 'PACKAGE',
      docId: p.id,
      docNo: p.waybillNo,
      label: '物流包裹',
      statusText: p.status,
    }),
  );
  afterSales.forEach((a) =>
    allRefs.push({
      docType: 'AFTER_SALES',
      docId: a.id,
      docNo: a.afterSalesNo,
      label: '售后单',
      statusText: a.status,
    }),
  );
  returnQcRecords.forEach((q) =>
    allRefs.push({
      docType: 'RETURN_QC',
      docId: q.id,
      docNo: q.qcNo,
      label: '退货质检单',
      statusText: q.result,
    }),
  );
  recallOrders.forEach((r) =>
    allRefs.push({
      docType: 'RECALL',
      docId: r.id,
      docNo: r.recallNo,
      label: '包裹追回单',
      statusText: r.status,
    }),
  );
  receivableBills.forEach((b) =>
    allRefs.push({
      docType: 'RECEIVABLE_BILL',
      docId: b.id,
      docNo: b.billNo,
      label: b.direction === 'AR' ? '应收单' : '应退单',
      statusText: b.reconciliationStatus,
    }),
  );
  reconciliations.forEach((r) =>
    allRefs.push({
      docType: 'RECONCILIATION',
      docId: r.id,
      docNo: r.reconcileNo,
      label: '核销单',
      statusText: r.status,
    }),
  );
  invoices.forEach((inv) =>
    allRefs.push({
      docType: 'EINVOICE',
      docId: inv.id,
      docNo: inv.docNo,
      label: inv.invoiceType === 'BLUE' ? '数电蓝票' : '数电红票',
      statusText: inv.status,
    }),
  );

  return {
    order,
    rawOrder,
    journeyEvents,
    fulfillments,
    storeRejectRecords,
    packages,
    afterSales,
    returnQcRecords,
    recallOrders,
    inventoryLedgers,
    snItems,
    receivableBills,
    reconciliations,
    invoices,
    allRefs,
  };
}

/**
 * 将 OrderLinkGraph 与 OrderJourneyEvent 归一化映射为 OrderJourney 组件所需的 7 大标准节点
 */
export function buildOrderJourneySteps(
  state: OmsStoreState,
  orderIdOrNo: string,
): JourneyStepNode[] {
  const graph = selectOrderLinkGraph(state, orderIdOrNo);
  if (!graph) return [];

  const eventsByStage = new Map<JourneyStage, OrderJourneyEvent[]>();
  for (const ev of graph.journeyEvents) {
    const list = eventsByStage.get(ev.stage) ?? [];
    list.push(ev);
    eventsByStage.set(ev.stage, list);
  }

  return SEVEN_STAGES.map(({ stage, title }) => {
    const stageEvents = eventsByStage.get(stage) ?? [];
    if (stageEvents.length === 0) {
      return {
        stage,
        title,
        state: 'pending',
        summary: '待流转到此节点',
      };
    }

    const latest = stageEvents[stageEvents.length - 1];
    const hasError = stageEvents.some((e) => e.status === 'ERROR');
    const hasWarning = stageEvents.some((e) => e.status === 'WARNING');

    const nodeState: JourneyStepNode['state'] = hasError
      ? 'error'
      : hasWarning
        ? 'warning'
        : 'completed';

    const ruleBadges: JourneyRuleBadge[] = stageEvents
      .filter((e) => e.hitRuleId && e.hitRuleName && e.hitRuleCategory)
      .map((e) => ({
        ruleId: e.hitRuleId!,
        ruleCode: e.hitRuleCode ?? e.hitRuleId!,
        category: e.hitRuleCategory!,
        ruleName: e.hitRuleName!,
        version: e.hitRuleVersion ?? 1,
        outcome: e.hitRuleOutcome ?? 'pass',
      }));

    const dedupDocMap = new Map<string, DocumentRef>();
    for (const ev of stageEvents) {
      for (const doc of ev.linkedDocs) {
        dedupDocMap.set(`${doc.docType}:${doc.docId}`, doc);
      }
    }

    const branchNotes = stageEvents
      .map((e) => e.branchNote)
      .filter((n): n is string => Boolean(n));

    return {
      stage,
      title,
      state: nodeState,
      timestamp: latest.timestamp,
      summary: latest.title,
      detailLines: stageEvents.map((e) => e.detail),
      ruleBadges: ruleBadges.length > 0 ? ruleBadges : undefined,
      linkedDocs: dedupDocMap.size > 0 ? Array.from(dedupDocMap.values()) : undefined,
      branchNote: branchNotes.length > 0 ? branchNotes.join('；') : undefined,
    };
  });
}
