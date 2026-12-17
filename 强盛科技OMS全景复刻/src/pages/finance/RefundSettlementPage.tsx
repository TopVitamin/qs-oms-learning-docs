import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2 } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type BulkActionItem,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  Input,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { formatCents, formatDateTime } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { PurchaseSettlementBill, RefundSettlementRecord } from '@/types';
import {
  AmountText,
  centsToYuanText,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  notifyFinanceResult,
  PURCHASE_SETTLEMENT_STATUS_META,
  pushFinanceToast,
  REFUND_SETTLEMENT_STATUS_META,
  updateFinanceSlice,
  yuanTextToCents,
} from './financeUtils';

type SettlementTab = 'refund' | 'payable' | 'return-receivable';

export default function RefundSettlementPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [activeTab, setActiveTab] = useState<SettlementTab>('refund');
  const [refundStatusTab, setRefundStatusTab] = useState<string>('ALL');

  // 拒绝退款弹窗
  const [rejectTarget, setRejectTarget] = useState<RefundSettlementRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('需待退货仓完成SN防调包复检后再执行退款打款');

  // 采购应付付款 / 采退收回退款核销弹窗
  const [settleTarget, setSettleTarget] = useState<PurchaseSettlementBill | null>(null);
  const [payAmountYuan, setPayAmountYuan] = useState('');
  const [invoiceNoInput, setInvoiceNoInput] = useState('');
  const [settleRemark, setSettleRemark] = useState('');

  // 抽屉详情
  const [inspectedRefundId, setInspectedRefundId] = useState<string | null>(null);
  const [inspectedPurchaseId, setInspectedPurchaseId] = useState<string | null>(null);

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  const refundRecords = omsState.finance.refundSettlements;
  const purchasePayables = useMemo(
    () =>
      omsState.finance.purchaseSettlements.filter(
        (b) => b.billType === 'PURCHASE_PAYABLE',
      ),
    [omsState.finance.purchaseSettlements],
  );
  const purchaseReturnReceivables = useMemo(
    () =>
      omsState.finance.purchaseSettlements.filter(
        (b) => b.billType === 'PURCHASE_RETURN_RECEIVABLE',
      ),
    [omsState.finance.purchaseSettlements],
  );

  // 顶部 4 项资金结算 KPI
  const kpis = useMemo(() => {
    const pendingRefundCents = refundRecords
      .filter((r) => r.status === 'PENDING_CONFIRM')
      .reduce((s, r) => s + r.appliedAmountCents, 0);
    const confirmedRefundCents = refundRecords
      .filter((r) => r.status === 'CONFIRMED')
      .reduce((s, r) => s + r.actualRefundCents, 0);
    const payableUnsettledCents = purchasePayables.reduce(
      (s, b) => s + b.unsettledAmountCents,
      0,
    );
    const returnReceivableUnsettledCents = purchaseReturnReceivables.reduce(
      (s, b) => s + b.unsettledAmountCents,
      0,
    );

    return {
      pendingRefundCount: refundRecords.filter((r) => r.status === 'PENDING_CONFIRM').length,
      pendingRefundCents,
      confirmedRefundCents,
      payableUnsettledCents,
      returnReceivableUnsettledCents,
    };
  }, [purchasePayables, purchaseReturnReceivables, refundRecords]);

  // ==================== 业务操作处理器 ====================

  const handleConfirmRefund = (record: RefundSettlementRecord) => {
    const res = store.dispatch({
      type: 'FINANCE_CONFIRM_REFUND_SETTLEMENT',
      settlementId: record.id,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, `退款结算单 ${record.settlementNo} 已确认原路执行退款`);
    // 同步补齐 actualRefundCents（种子中待确认行初始 actualRefundCents 为 0）
    if (res.ok) {
      updateFinanceSlice((prev) => ({
        ...prev,
        refundSettlements: prev.refundSettlements.map((item) =>
          item.id === record.id
            ? { ...item, actualRefundCents: item.appliedAmountCents }
            : item,
        ),
      }));
    }
  };

  const handleBatchConfirmRefunds = (rows: RefundSettlementRecord[]) => {
    let okCount = 0;
    const confirmedIds = new Set<string>();
    for (const r of rows) {
      if (r.status !== 'PENDING_CONFIRM') continue;
      const res = store.dispatch({
        type: 'FINANCE_CONFIRM_REFUND_SETTLEMENT',
        settlementId: r.id,
        operator: '沈佳宜',
      });
      if (res.ok) {
        okCount += 1;
        confirmedIds.add(r.id);
      }
    }
    if (confirmedIds.size > 0) {
      updateFinanceSlice((prev) => ({
        ...prev,
        refundSettlements: prev.refundSettlements.map((item) =>
          confirmedIds.has(item.id)
            ? { ...item, actualRefundCents: item.appliedAmountCents }
            : item,
        ),
      }));
      pushFinanceToast('success', `已批量确认执行 ${okCount} 笔订单退款`);
    } else {
      pushFinanceToast('warning', '所选记录中无「待财务确认」状态的退款单');
    }
  };

  const handleRejectRefundConfirm = () => {
    if (!rejectTarget) return;
    const ts = new Date().toISOString();
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        refundSettlements: prev.refundSettlements.map((item) =>
          item.id === rejectTarget.id
            ? {
                ...item,
                status: 'REJECTED',
                actualRefundCents: 0,
                confirmedAt: ts,
                operator: '沈佳宜',
              }
            : item,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_REJECT_REFUND_SETTLEMENT',
          summary: `驳回订单退款结算单 ${rejectTarget.settlementNo}（订单 ${rejectTarget.orderNo}）：${rejectReason.trim() || '财务复核驳回'}`,
        },
      },
    );
    pushFinanceToast(
      'warning',
      `已拒绝执行退款 ${rejectTarget.settlementNo}`,
      rejectReason.trim() || '已退回售后环节复核',
    );
    setRejectTarget(null);
  };

  const openPurchaseSettleDialog = (bill: PurchaseSettlementBill) => {
    setSettleTarget(bill);
    setPayAmountYuan(centsToYuanText(bill.unsettledAmountCents));
    setInvoiceNoInput(bill.invoiceNo ?? '');
    setSettleRemark('');
  };

  const handleConfirmPurchaseSettlement = () => {
    if (!settleTarget) return;
    const payCents = yuanTextToCents(payAmountYuan);
    if (payCents <= 0) {
      pushFinanceToast('error', '请输入大于 0 的本次结算金额');
      return;
    }
    if (payCents > settleTarget.unsettledAmountCents) {
      pushFinanceToast(
        'error',
        '本次结算金额超过未结余额',
        `当前未结余额为 ${formatCents(settleTarget.unsettledAmountCents)}，严禁超额核销。`,
      );
      return;
    }

    const nextSettled = settleTarget.settledAmountCents + payCents;
    const nextUnsettled = Math.max(0, settleTarget.totalAmountCents - nextSettled);
    const nextStatus: PurchaseSettlementBill['status'] =
      nextUnsettled === 0 ? 'SETTLED' : 'PARTIAL_SETTLED';
    const cleanInv = invoiceNoInput.trim() || settleTarget.invoiceNo;

    const isPayable = settleTarget.billType === 'PURCHASE_PAYABLE';

    updateFinanceSlice(
      (prev) => ({
        ...prev,
        purchaseSettlements: prev.purchaseSettlements.map((b) =>
          b.id === settleTarget.id
            ? {
                ...b,
                settledAmountCents: nextSettled,
                unsettledAmountCents: nextUnsettled,
                invoiceNo: cleanInv,
                status: nextStatus,
              }
            : b,
        ),
      }),
      {
        audit: {
          action: isPayable ? 'FINANCE_PURCHASE_PAYABLE_SETTLE' : 'FINANCE_PURCHASE_RETURN_RECEIVE',
          summary: `${isPayable ? '登记采购应付付款' : '登记采退供应商退款'} ${settleTarget.settlementNo}（${settleTarget.supplierName}）：本次核销 ${formatCents(payCents)}${cleanInv ? `，发票号 ${cleanInv}` : ''}${settleRemark.trim() ? `，备注：${settleRemark.trim()}` : ''}`,
        },
      },
    );

    pushFinanceToast(
      'success',
      isPayable ? '采购应付付款核销成功' : '采退应收退款入账成功',
      `单号 ${settleTarget.settlementNo} 本次核销 ${formatCents(payCents)}，剩余未结 ${formatCents(nextUnsettled)}。`,
    );
    setSettleTarget(null);
  };

  // ==================== Tab 1 退款确认单表格 ====================

  const refundStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部退款单', count: refundRecords.length },
      {
        key: 'PENDING_CONFIRM',
        label: '待财务确认',
        count: refundRecords.filter((r) => r.status === 'PENDING_CONFIRM').length,
        tone: 'warning',
      },
      {
        key: 'CONFIRMED',
        label: '已确认打款',
        count: refundRecords.filter((r) => r.status === 'CONFIRMED').length,
        tone: 'success',
      },
      {
        key: 'REJECTED',
        label: '已拒绝挂起',
        count: refundRecords.filter((r) => r.status === 'REJECTED').length,
        tone: 'danger',
      },
    ],
    [refundRecords],
  );

  const filteredRefunds = useMemo(
    () =>
      refundStatusTab === 'ALL'
        ? refundRecords
        : refundRecords.filter((r) => r.status === refundStatusTab),
    [refundRecords, refundStatusTab],
  );

  const refundColumns = useMemo<ColumnDef<RefundSettlementRecord>[]>(
    () => [
      {
        id: 'settlementNo',
        accessorKey: 'settlementNo',
        header: '退款结算单号',
        size: 162,
        meta: { mono: true, headerLabel: '退款结算单号' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setInspectedRefundId(row.original.id)}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.settlementNo}
          </button>
        ),
      },
      {
        id: 'afterSalesNo',
        accessorKey: 'afterSalesNo',
        header: '关联售后单',
        size: 158,
        meta: { mono: true, headerLabel: '关联售后单' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.afterSalesNo}
            docType="AFTER_SALES"
            docId={row.original.afterSalesId}
          />
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联销售订单',
        size: 162,
        meta: { mono: true, headerLabel: '关联销售订单' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
          />
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '所属店铺',
        size: 156,
        meta: {
          headerLabel: '所属店铺',
          csvFormatter: (r) => shopMap.get(r.shopId)?.name ?? r.shopId,
        } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">
            {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
          </span>
        ),
      },
      {
        id: 'refundChannel',
        accessorKey: 'refundChannel',
        header: '退款路径',
        size: 112,
        meta: { headerLabel: '退款路径' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <StatusPill tone={row.original.refundChannel === 'ORIGINAL_ROUTE' ? 'info' : 'special'} size="sm">
            {row.original.refundChannel === 'ORIGINAL_ROUTE' ? '原路退回' : '线下网银'}
          </StatusPill>
        ),
      },
      {
        id: 'appliedAmountCents',
        accessorKey: 'appliedAmountCents',
        header: '申请退款额',
        size: 116,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '申请退款额',
          csvFormatter: (r) => (-Math.abs(r.appliedAmountCents) / 100).toFixed(2),
        } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <AmountText cents={-Math.abs(row.original.appliedAmountCents)} className="font-semibold" />
        ),
      },
      {
        id: 'actualRefundCents',
        accessorKey: 'actualRefundCents',
        header: '实际已退额',
        size: 116,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '实际已退额',
          csvFormatter: (r) => (-Math.abs(r.actualRefundCents) / 100).toFixed(2),
        } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <AmountText cents={-Math.abs(row.original.actualRefundCents)} highlightZero />
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '确认状态',
        size: 112,
        meta: { headerLabel: '确认状态' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => {
          const meta = REFUND_SETTLEMENT_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'confirmedAt',
        accessorKey: 'confirmedAt',
        header: '处理人 / 时间',
        size: 152,
        meta: { headerLabel: '处理时间' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) =>
          row.original.confirmedAt ? (
            <div className="text-xs">
              <div className="text-slate-700">{row.original.operator ?? '财务出纳'}</div>
              <div className="font-mono text-[11px] text-slate-400">
                {formatDateTime(row.original.confirmedAt)}
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-400">待出纳复核</span>
          ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 162,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<RefundSettlementRecord>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={
              row.original.status === 'PENDING_CONFIRM'
                ? [
                    {
                      key: 'confirm',
                      label: '确认退款',
                      tone: 'primary',
                      onClick: () => handleConfirmRefund(row.original),
                    },
                    {
                      key: 'reject',
                      label: '拒绝',
                      tone: 'danger',
                      onClick: () => setRejectTarget(row.original),
                    },
                  ]
                : [
                    {
                      key: 'detail',
                      label: '凭证详情',
                      onClick: () => setInspectedRefundId(row.original.id),
                    },
                  ]
            }
          />
        ),
      },
    ],
    [shopMap],
  );

  const refundBulkActions = useMemo<BulkActionItem<RefundSettlementRecord>[]>(
    () => [
      {
        key: 'batch-confirm-refund',
        label: '批量确认执行退款',
        variant: 'primary',
        icon: <CheckCircle2 className="size-3.5" />,
        disabled: (rows) => !rows.some((r) => r.status === 'PENDING_CONFIRM'),
        disabledReason: '所选记录中没有待确认退款单',
        onClick: (rows, clear) => {
          handleBatchConfirmRefunds(rows);
          clear();
        },
      },
    ],
    [],
  );

  // ==================== Tab 2 & 3 采购应付/采退应收列定义 ====================

  const buildPurchaseColumns = (isPayable: boolean): ColumnDef<PurchaseSettlementBill>[] => [
    {
      id: 'settlementNo',
      accessorKey: 'settlementNo',
      header: isPayable ? '应付付款单号' : '采退应收单号',
      size: 160,
      meta: { mono: true, headerLabel: '结算单号' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => setInspectedPurchaseId(row.original.id)}
          className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
        >
          {row.original.settlementNo}
        </button>
      ),
    },
    {
      id: 'supplierName',
      accessorKey: 'supplierName',
      header: '合作供应商',
      size: 215,
      meta: { headerLabel: '供应商' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <span className="font-medium text-slate-800">{row.original.supplierName}</span>
      ),
    },
    {
      id: 'relatedPoNo',
      accessorKey: 'relatedPoNo',
      header: '关联采购单',
      size: 160,
      meta: { mono: true, headerLabel: '关联采购单' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <DocLink
          docNo={row.original.relatedPoNo}
          docType="PURCHASE_ORDER"
          docId={row.original.relatedPoNo}
        />
      ),
    },
    {
      id: 'paymentType',
      accessorKey: 'paymentType',
      header: '账期方式',
      size: 96,
      meta: { headerLabel: '账期方式' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <StatusPill tone={row.original.paymentType === 'CASH' ? 'info' : 'neutral'} size="sm">
          {row.original.paymentType === 'CASH' ? '现款现结' : '月结赊购'}
        </StatusPill>
      ),
    },
    {
      id: 'totalAmountCents',
      accessorKey: 'totalAmountCents',
      header: isPayable ? '应付总额' : '采退应收总额',
      size: 124,
      meta: {
        numeric: true,
        align: 'right',
        headerLabel: '结算总额',
        csvFormatter: (r) => (r.totalAmountCents / 100).toFixed(2),
      } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <AmountText
          cents={isPayable ? -Math.abs(row.original.totalAmountCents) : row.original.totalAmountCents}
          className="font-semibold"
        />
      ),
    },
    {
      id: 'settledAmountCents',
      accessorKey: 'settledAmountCents',
      header: isPayable ? '已付金额' : '已收退款额',
      size: 120,
      meta: {
        numeric: true,
        align: 'right',
        headerLabel: '已结金额',
        csvFormatter: (r) => (r.settledAmountCents / 100).toFixed(2),
      } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <AmountText cents={row.original.settledAmountCents} highlightZero positiveEmerald />
      ),
    },
    {
      id: 'unsettledAmountCents',
      accessorKey: 'unsettledAmountCents',
      header: isPayable ? '未付余额' : '待收余额',
      size: 120,
      meta: {
        numeric: true,
        align: 'right',
        headerLabel: '未结余额',
        csvFormatter: (r) => (r.unsettledAmountCents / 100).toFixed(2),
      } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <AmountText
          cents={
            isPayable
              ? -Math.abs(row.original.unsettledAmountCents)
              : row.original.unsettledAmountCents
          }
          highlightZero
          className={row.original.unsettledAmountCents > 0 ? 'font-semibold' : undefined}
        />
      ),
    },
    {
      id: 'invoiceNo',
      accessorKey: 'invoiceNo',
      header: isPayable ? '进项发票号' : '红字退票号',
      size: 176,
      meta: { mono: true, headerLabel: '发票号' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) =>
        row.original.invoiceNo ? (
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {row.original.invoiceNo}
          </span>
        ) : (
          <span className="text-xs text-slate-400">待录入发票号</span>
        ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: '结算态',
      size: 102,
      meta: { headerLabel: '结算态' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => {
        const meta = PURCHASE_SETTLEMENT_STATUS_META[row.original.status];
        return (
          <StatusPill tone={meta.tone} size="sm" dot>
            {meta.label}
          </StatusPill>
        );
      },
    },
    {
      id: 'actions',
      header: '操作',
      size: 136,
      enableSorting: false,
      enableHiding: false,
      meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PurchaseSettlementBill>,
      cell: ({ row }) => (
        <TableActions
          maxVisible={1}
          items={
            row.original.status !== 'SETTLED'
              ? [
                  {
                    key: 'settle',
                    label: isPayable ? '录入付款核销' : '登记退款入账',
                    tone: 'primary',
                    onClick: () => openPurchaseSettleDialog(row.original),
                  },
                ]
              : [
                  {
                    key: 'voucher',
                    label: '结算凭证',
                    onClick: () => setInspectedPurchaseId(row.original.id),
                  },
                ]
          }
        />
      ),
    },
  ];

  const payableColumns = useMemo(() => buildPurchaseColumns(true), []);
  const returnReceivableColumns = useMemo(() => buildPurchaseColumns(false), []);

  const inspectedRefund = useMemo(
    () => refundRecords.find((r) => r.id === inspectedRefundId) ?? null,
    [inspectedRefundId, refundRecords],
  );
  const inspectedPurchase = useMemo(
    () => omsState.finance.purchaseSettlements.find((p) => p.id === inspectedPurchaseId) ?? null,
    [inspectedPurchaseId, omsState.finance.purchaseSettlements],
  );

  return (
    <div className="space-y-4">
      <PageHeader title="订单退款确认与采购结算" />

      {/* 3-Tab 台账 */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as SettlementTab)}>
        <TabsList variant="underline">
          <TabsTrigger
            value="refund"
            badge={kpis.pendingRefundCount}
            badgeTone={kpis.pendingRefundCount > 0 ? 'warning' : 'neutral'}
          >
            订单退款确认单
          </TabsTrigger>
          <TabsTrigger value="payable" badge={purchasePayables.length}>
            采购应付付款单
          </TabsTrigger>
          <TabsTrigger value="return-receivable" badge={purchaseReturnReceivables.length}>
            采退应收退款单
          </TabsTrigger>
        </TabsList>

        <TabsContent value="refund">
          <ProTable
            tableId="finance-refund-settlements"
            data={filteredRefunds}
            columns={refundColumns}
            getRowId={(r) => r.id}
            statusTabs={refundStatusTabs}
            activeStatusTab={refundStatusTab}
            onStatusTabChange={setRefundStatusTab}
            searchPlaceholder="搜索退款单号、售后单号、销售订单号..."
            pinnedLeft={['settlementNo']}
            pinnedRight={['actions']}
            enableRowSelection
            bulkActions={refundBulkActions}
            csvFileName="强盛OMS_订单退款确认台账"
            onRowClick={(r) => setInspectedRefundId(r.id)}
          />
        </TabsContent>

        <TabsContent value="payable">
          <ProTable
            tableId="finance-purchase-payables"
            data={purchasePayables}
            columns={payableColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索应付单号、供应商名称、采购单号或发票号..."
            pinnedLeft={['settlementNo']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_采购应付付款台账"
            onRowClick={(r) => setInspectedPurchaseId(r.id)}
          />
        </TabsContent>

        <TabsContent value="return-receivable">
          <ProTable
            tableId="finance-purchase-return-receivables"
            data={purchaseReturnReceivables}
            columns={returnReceivableColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索采退应收单号、供应商名称或原采购单号..."
            pinnedLeft={['settlementNo']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_采退应收退款台账"
            onRowClick={(r) => setInspectedPurchaseId(r.id)}
          />
        </TabsContent>
      </Tabs>

      {/* 拒绝执行退款弹窗 */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>拒绝执行订单退款打款</DialogTitle>
            <DialogDescription>
              单号 {rejectTarget?.settlementNo}（订单 {rejectTarget?.orderNo}，申请退款{' '}
              {rejectTarget ? formatCents(rejectTarget.appliedAmountCents) : ''}）
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <FinanceFormField label="财务驳回原因" required>
              <Textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="如：退货仓SN核验未通过、存在赠品未退回等..."
              />
            </FinanceFormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleRejectRefundConfirm}>
              确认拒绝退款
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 采购应付付款 / 采退收回退款核销弹窗 */}
      <Dialog
        open={Boolean(settleTarget)}
        onOpenChange={(open) => {
          if (!open) setSettleTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {settleTarget?.billType === 'PURCHASE_PAYABLE'
                ? '录入采购应付付款与进项发票核销'
                : '登记采退供应商退款到账核销'}
            </DialogTitle>
            <DialogDescription>
              {settleTarget?.settlementNo} · {settleTarget?.supplierName}（关联采购单{' '}
              {settleTarget?.relatedPoNo}）
            </DialogDescription>
          </DialogHeader>
          {settleTarget && (
            <DialogBody className="space-y-3.5">
              <div className="grid grid-cols-3 gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/75 p-3 text-xs tabular-nums">
                <div>
                  <div className="text-[11px] text-slate-400">单据总额</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {formatCents(settleTarget.totalAmountCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">累计已结</div>
                  <div className="mt-0.5 font-semibold text-emerald-700">
                    {formatCents(settleTarget.settledAmountCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">本次可核销上限</div>
                  <div className="mt-0.5 font-semibold text-rose-600">
                    {formatCents(settleTarget.unsettledAmountCents)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FinanceFormField
                  label={
                    settleTarget.billType === 'PURCHASE_PAYABLE'
                      ? '本次付款金额（元）'
                      : '本次收回退款金额（元）'
                  }
                  required
                  hint={`最大不超过 ${centsToYuanText(settleTarget.unsettledAmountCents)} 元`}
                >
                  <Input
                    inputSize="sm"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={payAmountYuan}
                    onChange={(e) => setPayAmountYuan(e.target.value)}
                    className="text-right font-mono tabular-nums"
                  />
                </FinanceFormField>

                <FinanceFormField
                  label={
                    settleTarget.billType === 'PURCHASE_PAYABLE'
                      ? '供应商进项数电发票号'
                      : '采退红字发票号'
                  }
                  hint="20位全面数字化电子发票号码"
                >
                  <Input
                    inputSize="sm"
                    mono
                    value={invoiceNoInput}
                    onChange={(e) => setInvoiceNoInput(e.target.value)}
                    placeholder="如 26442000001216009988"
                  />
                </FinanceFormField>
              </div>

              <FinanceFormField label="收付款银行回单备注">
                <Input
                  inputSize="sm"
                  value={settleRemark}
                  onChange={(e) => setSettleRemark(e.target.value)}
                  placeholder="如 招行企银对公转账回单号..."
                />
              </FinanceFormField>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setSettleTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmPurchaseSettlement}>
              确认入账核销
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 退款结算详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedRefund)}
        onOpenChange={(open) => {
          if (!open) setInspectedRefundId(null);
        }}
        size="md"
        title="订单退款结算凭证"
        docNo={inspectedRefund?.settlementNo}
        status={
          inspectedRefund && (
            <StatusPill
              tone={REFUND_SETTLEMENT_STATUS_META[inspectedRefund.status].tone}
              dot
              size="sm"
            >
              {REFUND_SETTLEMENT_STATUS_META[inspectedRefund.status].label}
            </StatusPill>
          )
        }
      >
        {inspectedRefund && (
          <div className="space-y-4">
            <FinanceSection title="退款结算概况">
              <FinanceKvGrid
                cols={2}
                items={[
                  { label: '退款结算单号', value: inspectedRefund.settlementNo, mono: true },
                  {
                    label: '关联售后单',
                    value: (
                      <DocLink
                        docNo={inspectedRefund.afterSalesNo}
                        docType="AFTER_SALES"
                        docId={inspectedRefund.afterSalesId}
                      />
                    ),
                  },
                  {
                    label: '关联销售订单',
                    value: (
                      <DocLink
                        docNo={inspectedRefund.orderNo}
                        docType="SALES_ORDER"
                        docId={inspectedRefund.orderId}
                      />
                    ),
                  },
                  {
                    label: '销售店铺',
                    value: shopMap.get(inspectedRefund.shopId)?.name ?? inspectedRefund.shopId,
                  },
                  {
                    label: '申请退款额',
                    value: <AmountText cents={-Math.abs(inspectedRefund.appliedAmountCents)} />,
                  },
                  {
                    label: '实际打款额',
                    value: <AmountText cents={-Math.abs(inspectedRefund.actualRefundCents)} highlightZero />,
                  },
                  {
                    label: '退款通道',
                    value:
                      inspectedRefund.refundChannel === 'ORIGINAL_ROUTE'
                        ? '平台原路退回'
                        : '企业对公网银退款',
                  },
                  {
                    label: '处理人 / 时间',
                    value: inspectedRefund.confirmedAt
                      ? `${inspectedRefund.operator ?? '-'} · ${formatDateTime(inspectedRefund.confirmedAt)}`
                      : '待出纳确认',
                  },
                ]}
              />
            </FinanceSection>
          </div>
        )}
      </DetailDrawer>

      {/* 采购结算单详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedPurchase)}
        onOpenChange={(open) => {
          if (!open) setInspectedPurchaseId(null);
        }}
        size="md"
        title={
          inspectedPurchase?.billType === 'PURCHASE_PAYABLE'
            ? '采购应付付款凭证'
            : '采退应收退款凭证'
        }
        docNo={inspectedPurchase?.settlementNo}
        status={
          inspectedPurchase && (
            <StatusPill
              tone={PURCHASE_SETTLEMENT_STATUS_META[inspectedPurchase.status].tone}
              dot
              size="sm"
            >
              {PURCHASE_SETTLEMENT_STATUS_META[inspectedPurchase.status].label}
            </StatusPill>
          )
        }
      >
        {inspectedPurchase && (
          <div className="space-y-4">
            <FinanceSection title="供应商往来结算明细">
              <FinanceKvGrid
                cols={2}
                items={[
                  { label: '结算单号', value: inspectedPurchase.settlementNo, mono: true },
                  { label: '合作供应商', value: inspectedPurchase.supplierName },
                  {
                    label: '关联采购单',
                    value: (
                      <DocLink
                        docNo={inspectedPurchase.relatedPoNo}
                        docType="PURCHASE_ORDER"
                        docId={inspectedPurchase.relatedPoNo}
                      />
                    ),
                  },
                  {
                    label: '账期结算方式',
                    value: inspectedPurchase.paymentType === 'CASH' ? '现款现结' : '月结赊购',
                  },
                  { label: '单据总额', value: formatCents(inspectedPurchase.totalAmountCents), mono: true },
                  { label: '累计已结', value: formatCents(inspectedPurchase.settledAmountCents), mono: true },
                  { label: '剩余未结', value: formatCents(inspectedPurchase.unsettledAmountCents), mono: true },
                  { label: '关联发票号', value: inspectedPurchase.invoiceNo ?? '尚未录入', mono: true },
                  { label: '建单时间', value: formatDateTime(inspectedPurchase.createdAt), mono: true },
                ]}
              />
            </FinanceSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
