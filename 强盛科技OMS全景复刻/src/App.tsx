import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AppShell } from '@/components/layout';
import {
  BusinessSimulator,
  DocumentDrawerHost,
  type RefundInterceptMode,
  type StoreRejectSimulationReason,
} from '@/components/oms';
import {
  CommandPalette,
  Toaster,
  TooltipProvider,
  type CommandEntryCategory,
  type CommandPaletteEntry,
} from '@/components/ui';
import { getNavCenterByKey, NAV_ITEMS } from '@/data/navigation';
import { inferDocTypeFromNo, useDocDrawerSync } from '@/hooks/useDocDrawerSync';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import {
  selectGlobalSearchIndex,
  selectNavBadgeCounts,
  selectPendingSimulatorTargets,
} from '@/store/selectors';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  DocType,
  DocumentRef,
  OmsStoreState,
  SimulatorOrderPreset,
  SimulatorRunReceipt,
} from '@/types';
import { OmsRouterView } from '@/pages/router';

function mapDocTypeToCommandCategory(docType?: DocType): CommandEntryCategory {
  switch (docType) {
    case 'SALES_ORDER':
      return 'order';
    case 'FULFILLMENT':
      return 'fulfillment';
    case 'AFTER_SALES':
    case 'RETURN_QC':
    case 'RECALL':
      return 'aftersales';
    case 'SN_ITEM':
      return 'sn';
    case 'STRATEGY_RULE':
      return 'strategy';
    default:
      return 'doc';
  }
}

function resolveDocumentFromStore(
  state: OmsStoreState,
  docNo: string,
  explicitType?: DocType,
): { docType: DocType; docId: string; docNo: string; label?: string } | null {
  const targetType = explicitType ?? inferDocTypeFromNo(docNo);
  const key = docNo.trim();

  if (targetType === 'SALES_ORDER') {
    const found = state.orders.salesOrders.find(
      (o) => o.orderNo === key || o.id === key || o.platformOrderNo === key,
    );
    if (found) {
      return { docType: 'SALES_ORDER', docId: found.id, docNo: found.orderNo, label: '销售订单' };
    }
  }
  if (targetType === 'FULFILLMENT') {
    const found = state.orders.fulfillments.find(
      (f) => f.fulfillmentNo === key || f.id === key,
    );
    if (found) {
      return {
        docType: 'FULFILLMENT',
        docId: found.id,
        docNo: found.fulfillmentNo,
        label: found.fulfillmentNodeType === 'STORE_O2O' ? '门店履约单' : '履约发货单',
      };
    }
  }
  if (targetType === 'AFTER_SALES') {
    const found = state.orders.afterSales.find(
      (a) => a.afterSalesNo === key || a.id === key,
    );
    if (found) {
      return { docType: 'AFTER_SALES', docId: found.id, docNo: found.afterSalesNo, label: '售后申请单' };
    }
  }
  if (targetType === 'RETURN_QC') {
    const found = state.orders.returnQcRecords.find((q) => q.qcNo === key || q.id === key);
    if (found) {
      return { docType: 'RETURN_QC', docId: found.id, docNo: found.qcNo, label: '退货质检单' };
    }
  }
  if (targetType === 'RECALL') {
    const found = state.orders.recallOrders.find((r) => r.recallNo === key || r.id === key);
    if (found) {
      return { docType: 'RECALL', docId: found.id, docNo: found.recallNo, label: '包裹追回单' };
    }
  }
  if (targetType === 'SN_ITEM') {
    const found = state.inventory.snItems.find((s) => s.snCode === key);
    if (found) {
      return { docType: 'SN_ITEM', docId: found.snCode, docNo: found.snCode, label: 'SN唯一码' };
    }
  }
  if (targetType === 'TRANSFER_ORDER') {
    const found = state.allocation.transferOrders.find(
      (t) => t.transferNo === key || t.id === key,
    );
    if (found) {
      return { docType: 'TRANSFER_ORDER', docId: found.id, docNo: found.transferNo, label: '仓间调拨单' };
    }
  }
  if (targetType === 'EINVOICE') {
    const found = state.finance.invoices.find(
      (i) => i.docNo === key || i.invoiceNo === key || i.id === key,
    );
    if (found) {
      return { docType: 'EINVOICE', docId: found.id, docNo: found.docNo, label: '数电发票' };
    }
  }
  if (targetType === 'STRATEGY_RULE') {
    const found = state.strategies.find((r) => r.code === key || r.id === key);
    if (found) {
      return { docType: 'STRATEGY_RULE', docId: found.id, docNo: found.code, label: found.name };
    }
  }
  return null;
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);

  // 全局快捷键 (Cmd/Ctrl+K, Esc)
  useKeyboardShortcuts();

  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const recentReceipts = useUiStore((s) => s.recentReceipts);
  const commandPaletteOpen = useUiStore((s) => s.commandPaletteOpen);
  const simulatorOpen = useUiStore((s) => s.simulatorOpen);
  const setSimulatorOpen = useUiStore((s) => s.setSimulatorOpen);
  const pushSimulatorReceipt = useUiStore((s) => s.pushSimulatorReceipt);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const clearDrawerStack = useUiStore((s) => s.clearDrawerStack);
  const pushToast = useUiStore((s) => s.pushToast);

  // 路由切换（含浏览器前进/后退、命令面板跳转、告警跳转）时自动收起旧单据全宽详情层
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      const params = new URLSearchParams(location.search);
      if (!params.get('doc')) {
        clearDrawerStack();
      }
    }
  }, [location.pathname, location.search, clearDrawerStack]);

  // URL 查询参数 (?doc=&docType=&tab=) 与单据抽屉稳态同步
  const resolveDoc = useCallback(
    (docNo: string, explicitType?: DocType) =>
      resolveDocumentFromStore(useOmsStore.getState().getOmsSnapshot(), docNo, explicitType),
    [],
  );
  useDocDrawerSync({ resolveDoc });

  // 实时派生侧栏角标与顶栏预警数（精确对齐 navigation.ts 79 路由路径）
  const navBadges = useMemo(() => selectNavBadgeCounts(omsState), [omsState]);
  const sidebarBadgeCounts = useMemo<Record<string, number>>(() => {
    const bp = navBadges.byPath;
    return {
      ...navBadges.byCenter,
      ...bp,
      '/orders/hold-pool': (bp['/orders/hold-pool'] ?? 0) + (bp['/orders/reaudit-pool'] ?? 0),
      '/orders/exception-pool': bp['/orders/exceptions'] ?? 0,
      '/orders/out-of-stock': bp['/orders/shortage-pool'] ?? 0,
      '/orders/aftersales': bp['/orders/after-sales'] ?? 0,
      '/orders/returns-qc': bp['/orders/return-qc'] ?? 0,
      '/orders/intercept-tracking': bp['/orders/recall-intercept'] ?? 0,
      '/fulfillment/deliveries': bp['/fulfillment/shipments'] ?? 0,
      '/allocation/engine': bp['/allocation/batch-plans'] ?? 0,
      '/allocation/dispatch-vehicles': bp['/allocation/vehicle-dispatch'] ?? 0,
      '/finance/e-invoices': bp['/finance/einvoice'] ?? 0,
      '/integration/upstream-docs': bp['/integration/raw-orders'] ?? 0,
    };
  }, [navBadges]);

  // 顶栏「业务演练模拟器」实时候选单据池与 5 大剧本分发
  const simulatorTargets = useMemo(
    () => selectPendingSimulatorTargets(omsState),
    [omsState],
  );

  const handleSimulatorResult = useCallback(
    (
      scenario: SimulatorRunReceipt['scenario'],
      fallbackTitle: string,
      res: ReturnType<typeof store.dispatch<SimulatorRunReceipt>>,
    ): SimulatorRunReceipt => {
      const receipt: SimulatorRunReceipt = res.data ?? {
        id: `sim-fallback-${Date.now()}`,
        scenario,
        title: fallbackTitle,
        executedAt: new Date().toISOString(),
        status: res.ok ? 'success' : 'blocked',
        summary: res.message,
        primaryDoc: res.primaryDoc,
        sideEffects: res.sideEffects ?? [],
      };
      pushSimulatorReceipt(receipt);
      pushToast({
        tone:
          receipt.status === 'success'
            ? 'success'
            : receipt.status === 'warning'
              ? 'warning'
              : 'error',
        title: receipt.title,
        description: receipt.summary,
        actionDoc: receipt.primaryDoc,
        actionLabel: receipt.primaryDoc ? '查看单据' : undefined,
      });
      return receipt;
    },
    [pushSimulatorReceipt, pushToast, store],
  );

  const handleSimulateOrder = useCallback(
    (preset: SimulatorOrderPreset): SimulatorRunReceipt => {
      const res = store.dispatch<SimulatorRunReceipt>({
        type: 'SIMULATE_PLATFORM_ORDER',
        preset,
      });
      return handleSimulatorResult('SIMULATE_PLATFORM_ORDER', '模拟多平台下单', res);
    },
    [handleSimulatorResult, store],
  );

  const handleSimulateWmsOutbound = useCallback(
    (fulfillmentNo?: string): SimulatorRunReceipt => {
      const res = store.dispatch<SimulatorRunReceipt>({
        type: 'SIMULATE_WMS_OUTBOUND',
        fulfillmentNo,
      });
      return handleSimulatorResult('SIMULATE_WMS_OUTBOUND', '模拟WMS回传出库与SN', res);
    },
    [handleSimulatorResult, store],
  );

  const handleSimulateStoreReject = useCallback(
    (fulfillmentNo?: string, reason?: StoreRejectSimulationReason): SimulatorRunReceipt => {
      const res = store.dispatch<SimulatorRunReceipt>({
        type: 'SIMULATE_STORE_REJECT_REROUTE',
        fulfillmentNo,
        reason,
      });
      return handleSimulatorResult('SIMULATE_STORE_REJECT_REROUTE', '模拟门店拒单熔断重派', res);
    },
    [handleSimulatorResult, store],
  );

  const handleSimulateRefundIntercept = useCallback(
    (orderNo?: string, mode?: RefundInterceptMode): SimulatorRunReceipt => {
      const res = store.dispatch<SimulatorRunReceipt>({
        type: 'SIMULATE_REFUND_INTERCEPT',
        orderNo,
        mode,
      });
      return handleSimulatorResult('SIMULATE_REFUND_INTERCEPT', '模拟仅退款拦截与追回', res);
    },
    [handleSimulatorResult, store],
  );

  const handleResetAllData = useCallback(() => {
    store.resetAll();
  }, [store]);

  const handleOpenDocRef = useCallback(
    (doc: DocumentRef) => {
      pushDrawer({
        docType: doc.docType,
        docId: doc.docId,
        docNo: doc.docNo,
        label: doc.label,
      });
    },
    [pushDrawer],
  );

  // Cmd/Ctrl + K 全局实时检索索引（仅在面板打开时按需构建，避免后台任何状态变更空转重算 950+ 索引项）
  const commandEntries = useMemo<CommandPaletteEntry[]>(() => {
    if (!commandPaletteOpen) return [];
    const pageEntries: CommandPaletteEntry[] = NAV_ITEMS.map((item) => {
      const center = getNavCenterByKey(item.centerKey);
      return {
        id: `nav-${item.id}`,
        category: 'page',
        title: item.title,
        subtitle: `${center?.title ?? item.centerKey} › ${item.group}`,
        keywords: [item.shortTitle, item.group, center?.title ?? '', item.path, ...item.keywords],
        badge: item.unbuilt ? '尚未搭建' : center?.shortTitle,
        badgeTone: item.unbuilt ? 'warning' : 'neutral',
        path: item.path,
      };
    });

    const skuEntries: CommandPaletteEntry[] = [
      ...omsState.product.salesProducts.map((sp) => ({
        id: `sku-sales-${sp.id}`,
        category: 'sku' as const,
        code: sp.skuCode,
        title: sp.name,
        subtitle: `销售SKU · ¥${(sp.retailPriceCents / 100).toFixed(2)}`,
        keywords: [sp.skuCode, sp.name, sp.salesType],
        badge: sp.salesType === 'BUNDLE' ? '组合礼盒' : '销售商品',
        badgeTone: sp.salesType === 'BUNDLE' ? ('special' as const) : ('info' as const),
        path: sp.salesType === 'BUNDLE' ? '/product/bundles' : '/product/sales-skus',
      })),
      ...omsState.product.baseMaterials.map((mat) => ({
        id: `sku-mat-${mat.id}`,
        category: 'sku' as const,
        code: mat.code,
        title: mat.name,
        subtitle: `基础物料 · ${mat.snManaged ? 'SN管控' : ''}${mat.batchManaged ? ' FEFO效期' : ''} · 库存穿透`,
        keywords: [mat.code, mat.name, mat.barcode],
        badge: mat.snManaged ? 'SN唯一码' : '基础物料',
        badgeTone: mat.snManaged ? ('special' as const) : ('neutral' as const),
        path: '/inventory/overview',
      })),
    ];

    const docIndex = selectGlobalSearchIndex(omsState);
    const docEntries: CommandPaletteEntry[] = docIndex.map((d) => ({
      id: d.id,
      category: mapDocTypeToCommandCategory(d.docRef?.docType),
      code: d.docRef?.docNo,
      title: d.title,
      subtitle: d.subtitle,
      keywords: [d.keyword],
      badge: d.docRef?.statusText,
      badgeTone: 'info',
      docRef: d.docRef,
      path: d.routePath,
    }));

    return [...pageEntries, ...skuEntries, ...docEntries];
  }, [commandPaletteOpen, omsState]);

  const handleSelectCommandEntry = useCallback(
    (entry: CommandPaletteEntry) => {
      if (entry.docRef) {
        handleOpenDocRef(entry.docRef);
        return;
      }
      if (entry.path) {
        clearDrawerStack();
        navigate(entry.path);
      }
    },
    [clearDrawerStack, handleOpenDocRef, navigate],
  );

  const simulatorElement = (
    <BusinessSimulator
      open={simulatorOpen}
      onOpenChange={setSimulatorOpen}
      pendingWmsFulfillments={simulatorTargets.pendingWmsFulfillments}
      pendingStoreO2oOrders={simulatorTargets.pendingStoreO2oOrders}
      interceptableOrders={simulatorTargets.interceptableOrders}
      recentReceipts={recentReceipts}
      sessionRunCount={omsState.meta.simulatorRunCount}
      onSimulateOrder={handleSimulateOrder}
      onSimulateWmsOutbound={handleSimulateWmsOutbound}
      onSimulateStoreReject={handleSimulateStoreReject}
      onSimulateRefundIntercept={handleSimulateRefundIntercept}
      onResetAllData={handleResetAllData}
      onOpenReceiptDoc={handleOpenDocRef}
    />
  );

  return (
    <TooltipProvider delayDuration={250}>
      <AppShell
        simulatorSlot={simulatorElement}
        badgeCounts={sidebarBadgeCounts}
        alertCount={navBadges.unreadAlertCount}
        onAlertClick={() => navigate('/integration/alerts')}
        onResetDemoData={handleResetAllData}
        sandboxStatusText="强盛3C全渠道沙箱运行中"
        dataSummaryText={`订单 ${omsState.orders.salesOrders.length} · 策略 ${omsState.strategies.length} · SKU ${omsState.product.salesProducts.length}`}
        lastSyncedAt={omsState.meta.simulatorLastRunAt ?? omsState.meta.seedInitializedAt}
      >
        <OmsRouterView />
      </AppShell>

      <CommandPalette
        entries={commandEntries}
        onSelectEntry={handleSelectCommandEntry}
      />

      <DocumentDrawerHost />
      <Toaster onActionDoc={handleOpenDocRef} />
    </TooltipProvider>
  );
}
