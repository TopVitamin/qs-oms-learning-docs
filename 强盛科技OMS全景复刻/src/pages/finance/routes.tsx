import { lazy } from 'react';
import type { RouteObject } from 'react-router';
import { FileMinus2 } from 'lucide-react';
import {
  registerDrawerPanel,
  type DrawerPanelComponentProps,
} from '@/components/oms/DocumentDrawerHost';
import { Button, DocLink, EmptyState } from '@/components/ui';
import { EInvoicePreviewCard } from './EInvoicePreviewCard';

const ReceivablesPage = lazy(() => import('./ReceivablesPage'));
const PlatformBillsPage = lazy(() => import('./PlatformBillsPage'));
const ReconciliationPage = lazy(() => import('./ReconciliationPage'));
const FeeRulesPage = lazy(() => import('./FeeRulesPage'));
const RefundSettlementPage = lazy(() => import('./RefundSettlementPage'));
const LogisticsBillingPage = lazy(() => import('./LogisticsBillingPage'));
const EInvoicesPage = lazy(() => import('./EInvoicesPage'));

/** 全局联查 INV-* 数电发票抽屉增强面板（直接呈现仿真实数电发票票面预览组件） */
function FinanceEInvoiceDrawerPanel({
  entry,
  state,
  dispatchAndNotify,
  onOpenLinkedDoc,
}: DrawerPanelComponentProps) {
  const inv = state.finance.invoices.find(
    (i) => i.id === entry.docId || i.docNo === entry.docNo || i.invoiceNo === entry.docNo,
  );
  if (!inv) {
    return <EmptyState compact title="未找到数电发票" description={entry.docNo} />;
  }
  const relatedBlue = inv.relatedBlueInvoiceId
    ? state.finance.invoices.find((b) => b.id === inv.relatedBlueInvoiceId)
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-slate-500">关联销售订单：</span>
          <DocLink
            docNo={inv.orderNo}
            docType="SALES_ORDER"
            docId={inv.orderId}
            onOpen={onOpenLinkedDoc}
          />
        </div>
        {inv.invoiceType === 'BLUE' && inv.status === 'ISSUED_BLUE' && (
          <Button
            size="xs"
            variant="danger"
            onClick={() =>
              dispatchAndNotify(
                {
                  type: 'FINANCE_ISSUE_RED_INVOICE',
                  blueInvoiceId: inv.id,
                  reason: '抽屉人工发起数电全额红冲',
                },
                '数电红字发票已开具',
              )
            }
          >
            <FileMinus2 className="size-3" />
            发起全额数电红冲
          </Button>
        )}
      </div>

      <EInvoicePreviewCard invoice={inv} relatedBlueInvoice={relatedBlue} />
    </div>
  );
}

registerDrawerPanel('EINVOICE', FinanceEInvoiceDrawerPanel);

/** 8. 财务中心 (#56~#62, 7页) */
export const financeRoutes: RouteObject[] = [
  { path: '/finance/receivables', element: <ReceivablesPage /> },
  { path: '/finance/platform-bills', element: <PlatformBillsPage /> },
  { path: '/finance/reconciliation', element: <ReconciliationPage /> },
  { path: '/finance/fee-rules', element: <FeeRulesPage /> },
  { path: '/finance/refund-settlement', element: <RefundSettlementPage /> },
  { path: '/finance/logistics-billing', element: <LogisticsBillingPage /> },
  { path: '/finance/e-invoices', element: <EInvoicesPage /> },
];
