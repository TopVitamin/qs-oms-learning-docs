import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Scale,
  Unlock,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type BulkActionItem,
  type FilterFieldConfig,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { exportToCsv } from '@/lib/csvExport';
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { ChannelPlatform, ReceivableBill } from '@/types';
import {
  AmountText,
  BILL_AUDIT_META,
  BILL_DIRECTION_META,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  getSignedBillAmountCents,
  getUnreconciledGapCents,
  isPeriodLocked,
  PERIOD_MONTH_OPTIONS,
  PLATFORM_FINANCE_META,
  pushFinanceToast,
  RECEIVABLE_RECONCILE_META,
  STATEMENT_CATEGORY_META,
  updateFinanceSlice,
} from './financeUtils';

type ReceivableStatusTab = 'ALL' | 'UNRECONCILED' | 'DIFF_PENDING' | 'MATCHED' | 'CLOSED';

export default function ReceivablesPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [activeTab, setActiveTab] = useState<ReceivableStatusTab>('ALL');
  const [searchText, setSearchText] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('overview');

  // 调整账期弹窗
  const [periodDialogBills, setPeriodDialogBills] = useState<ReceivableBill[]>([]);
  const [targetPeriod, setTargetPeriod] = useState('2026-12');
  const [periodReason, setPeriodReason] = useState('按平台实际结算账期重分类归属');

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  const bills = omsState.finance.receivableBills;

  // 动态账期选项（整合已有账期与预置可选账期）
  const periodOptions = useMemo(() => {
    const known = new Set<string>(PERIOD_MONTH_OPTIONS.map((p) => p.value));
    for (const b of bills) known.add(b.periodMonth);
    for (const pc of omsState.finance.periodClosings) known.add(pc.periodMonth);
    return Array.from(known)
      .sort()
      .reverse()
      .map((pm) => {
        const locked = isPeriodLocked(omsState, pm);
        return {
          value: pm,
          label: locked ? `${pm}（已关账锁定）` : `${pm}（开放账期）`,
          locked,
        };
      });
  }, [bills, omsState]);

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部单据', count: bills.length },
      {
        key: 'UNRECONCILED',
        label: '待核销',
        count: bills.filter((b) => b.reconciliationStatus === 'UNRECONCILED').length,
        tone: 'info',
      },
      {
        key: 'DIFF_PENDING',
        label: '核销差异',
        count: bills.filter((b) => b.reconciliationStatus === 'DIFF_PENDING').length,
        tone: 'warning',
      },
      {
        key: 'MATCHED',
        label: '已核销平账',
        count: bills.filter((b) => b.reconciliationStatus === 'MATCHED').length,
        tone: 'success',
      },
      {
        key: 'CLOSED',
        label: '已关账锁定',
        count: bills.filter((b) => b.closed).length,
        tone: 'neutral',
      },
    ],
    [bills],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'direction',
        label: '单据类型',
        type: 'select',
        options: [
          { value: 'AR', label: '应收单 (AR)' },
          { value: 'AP_REFUND', label: '应退单 (AP)' },
        ],
      },
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: omsState.master.shops.map((s) => ({ value: s.id, label: s.name })),
      },
      {
        key: 'periodMonth',
        label: '会计账期',
        type: 'select',
        options: periodOptions.map((p) => ({ value: p.value, label: p.label })),
      },
      {
        key: 'platform',
        label: '渠道平台',
        type: 'select',
        advanced: true,
        options: (Object.keys(PLATFORM_FINANCE_META) as ChannelPlatform[]).map((p) => ({
          value: p,
          label: PLATFORM_FINANCE_META[p].label,
        })),
      },
      {
        key: 'auditStatus',
        label: '审核状态',
        type: 'select',
        advanced: true,
        options: [
          { value: 'AUDITED', label: '已审核' },
          { value: 'DRAFT', label: '草稿待审' },
        ],
      },
      {
        key: 'closedState',
        label: '关账状态',
        type: 'select',
        advanced: true,
        options: [
          { value: 'OPEN', label: '开放账期' },
          { value: 'CLOSED', label: '已关账锁定' },
        ],
      },
    ],
    [omsState.master.shops, periodOptions],
  );

  const filteredData = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return bills.filter((b) => {
      if (activeTab === 'CLOSED' && !b.closed) return false;
      if (
        activeTab !== 'ALL' &&
        activeTab !== 'CLOSED' &&
        b.reconciliationStatus !== activeTab
      ) {
        return false;
      }
      if (filters.direction && b.direction !== filters.direction) return false;
      if (filters.shopId && b.shopId !== filters.shopId) return false;
      if (filters.periodMonth && b.periodMonth !== filters.periodMonth) return false;
      if (filters.platform && b.platform !== filters.platform) return false;
      if (filters.auditStatus && b.auditStatus !== filters.auditStatus) return false;
      if (filters.closedState === 'CLOSED' && !b.closed) return false;
      if (filters.closedState === 'OPEN' && b.closed) return false;

      if (q) {
        const shopName = shopMap.get(b.shopId)?.name ?? '';
        const haystack = [
          b.billNo,
          b.orderNo,
          b.platformOrderNo,
          b.shopId,
          shopName,
          b.periodMonth,
          ...b.skuDetails.map((s) => `${s.baseMaterialCode} ${s.materialName ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, bills, filters, searchText, shopMap]);

  // 单/批量审核或反审核（已关账强拦截）
  const handleAuditBills = (rows: ReceivableBill[], targetStatus: 'AUDITED' | 'DRAFT') => {
    const lockedRows = rows.filter((r) => r.closed || isPeriodLocked(omsState, r.periodMonth, r.shopId));
    if (lockedRows.length > 0) {
      pushFinanceToast(
        'error',
        '已关账单据禁止变更审核态',
        `单据 ${lockedRows.map((r) => r.billNo).slice(0, 3).join('、')} 所属账期已执行月度关账锁定，严禁篡改。`,
      );
      return;
    }

    const ids = new Set(rows.map((r) => r.id));
    const actionLabel = targetStatus === 'AUDITED' ? '审核通过' : '反审核回草稿';
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        receivableBills: prev.receivableBills.map((b) =>
          ids.has(b.id) ? { ...b, auditStatus: targetStatus } : b,
        ),
      }),
      {
        audit: {
          action: targetStatus === 'AUDITED' ? 'FINANCE_AUDIT_RECEIVABLE' : 'FINANCE_UNAUDIT_RECEIVABLE',
          summary: `${actionLabel} ${rows.length} 张应收/应退单（${rows.map((r) => r.billNo).slice(0, 3).join('、')}）`,
          refDoc:
            rows.length === 1
              ? {
                  docType: 'RECEIVABLE_BILL',
                  docId: rows[0].id,
                  docNo: rows[0].billNo,
                  label: rows[0].direction === 'AR' ? '应收单' : '应退单',
                }
              : undefined,
        },
      },
    );

    pushFinanceToast(
      'success',
      `已${actionLabel} ${rows.length} 张单据`,
      `涉及单号：${rows.map((r) => r.billNo).slice(0, 4).join('、')}`,
    );
  };

  // 打开调整账期弹窗（先做单据关账拦截提示）
  const handleOpenPeriodDialog = (rows: ReceivableBill[]) => {
    const lockedRows = rows.filter((r) => r.closed || isPeriodLocked(omsState, r.periodMonth, r.shopId));
    if (lockedRows.length > 0) {
      pushFinanceToast(
        'error',
        '已关账单据强拦截：禁止调整账期',
        `单据 ${lockedRows.map((r) => r.billNo).slice(0, 3).join('、')} 已月度关账锁定（不可变更历史账期归属）。`,
      );
      return;
    }
    setPeriodDialogBills(rows);
    setTargetPeriod(rows[0]?.periodMonth === '2026-12' ? '2027-01' : '2026-12');
    setPeriodReason('按平台实际资金结算日调整会计账期归属');
  };

  const targetPeriodLocked = isPeriodLocked(omsState, targetPeriod);

  const handleConfirmPeriodChange = () => {
    if (periodDialogBills.length === 0) return;
    if (targetPeriodLocked) {
      pushFinanceToast(
        'error',
        `目标账期 ${targetPeriod} 已关账锁定`,
        '禁止将应收/应退单据调入已执行月度关账的历史账期，请选择开放账期。',
      );
      return;
    }
    const lockedSource = periodDialogBills.find((b) => b.closed);
    if (lockedSource) {
      pushFinanceToast(
        'error',
        '原单据已关账锁定',
        `单据 ${lockedSource.billNo} 已锁账，不可修改账期。`,
      );
      return;
    }

    const ids = new Set(periodDialogBills.map((b) => b.id));
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        receivableBills: prev.receivableBills.map((b) =>
          ids.has(b.id) ? { ...b, periodMonth: targetPeriod } : b,
        ),
        reconciliations: prev.reconciliations.map((rec) =>
          rec.receivableBillIds.some((id) => ids.has(id)) && !rec.closed
            ? { ...rec, periodMonth: targetPeriod }
            : rec,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_ADJUST_BILL_PERIOD',
          summary: `调整 ${periodDialogBills.length} 张应收/应退单账期至 ${targetPeriod}（原因：${periodReason.trim() || '财务账期归属调整'}）`,
        },
      },
    );

    pushFinanceToast(
      'success',
      '会计账期调整成功',
      `已将 ${periodDialogBills.length} 张单据调整至 ${targetPeriod} 账期并联动更新未锁核销单。`,
    );
    setPeriodDialogBills([]);
  };

  const handleExportSelectedCsv = (rows: ReceivableBill[]) => {
    exportToCsv(`强盛OMS_应收应退单_${new Date().toISOString().slice(0, 10)}.csv`, rows, [
      { header: '单据号', accessor: (r) => r.billNo },
      { header: '类型', accessor: (r) => BILL_DIRECTION_META[r.direction].label },
      { header: '销售订单号', accessor: (r) => r.orderNo },
      { header: '平台订单号', accessor: (r) => r.platformOrderNo },
      { header: '销售店铺', accessor: (r) => shopMap.get(r.shopId)?.name ?? r.shopId },
      { header: '会计账期', accessor: (r) => r.periodMonth },
      { header: '应收/应退金额(元)', accessor: (r) => (getSignedBillAmountCents(r) / 100).toFixed(2) },
      { header: '已核销金额(元)', accessor: (r) => (r.reconciledAmountCents / 100).toFixed(2) },
      { header: '未核销差额(元)', accessor: (r) => (getUnreconciledGapCents(r) / 100).toFixed(2) },
      { header: '审核状态', accessor: (r) => BILL_AUDIT_META[r.auditStatus].label },
      { header: '核销状态', accessor: (r) => RECEIVABLE_RECONCILE_META[r.reconciliationStatus].label },
      { header: '关账锁定', accessor: (r) => (r.closed ? '已关账锁定' : '开放账期') },
      { header: '生成时间', accessor: (r) => formatDateTime(r.createdAt) },
    ]);
    pushFinanceToast('success', 'CSV 导出成功', `已导出 ${rows.length} 条应收/应退单台账（UTF-8 BOM）`);
  };

  const columns = useMemo<ColumnDef<ReceivableBill>[]>(
    () => [
      {
        id: 'billNo',
        accessorKey: 'billNo',
        header: '单据号',
        size: 165,
        meta: {
          mono: true,
          headerLabel: '单据号',
          csvFormatter: (r) => r.billNo,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => {
              setSelectedBillId(row.original.id);
              setDrawerTab('overview');
            }}
            className="font-mono text-xs font-semibold tabular-nums text-[#1664FF] hover:text-[#0E52DB] hover:underline"
          >
            {row.original.billNo}
          </button>
        ),
      },
      {
        id: 'direction',
        accessorKey: 'direction',
        header: '类型',
        size: 102,
        meta: {
          headerLabel: '类型',
          csvFormatter: (r) => BILL_DIRECTION_META[r.direction].label,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const meta = BILL_DIRECTION_META[row.original.direction];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.shortLabel}
            </StatusPill>
          );
        },
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '销售订单号',
        size: 162,
        meta: {
          mono: true,
          headerLabel: '销售订单号',
          csvFormatter: (r) => r.orderNo,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
            label="销售订单"
          />
        ),
      },
      {
        id: 'platformOrderNo',
        accessorKey: 'platformOrderNo',
        header: '平台单号',
        size: 168,
        meta: {
          mono: true,
          headerLabel: '平台单号',
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-600">
            {row.original.platformOrderNo}
          </span>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '店铺 / 渠道',
        size: 175,
        meta: {
          headerLabel: '店铺',
          csvFormatter: (r) => shopMap.get(r.shopId)?.name ?? r.shopId,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const shop = shopMap.get(row.original.shopId);
          const pMeta = PLATFORM_FINANCE_META[row.original.platform];
          return (
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-slate-800">
                {shop?.name ?? row.original.shopId}
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <StatusPill tone={pMeta.tone} size="sm">
                  {pMeta.shortLabel}
                </StatusPill>
                <span className="text-[11px] text-slate-400">
                  {row.original.skuDetails.length} 行SKU
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'periodMonth',
        accessorKey: 'periodMonth',
        header: '会计账期',
        size: 96,
        meta: {
          mono: true,
          align: 'center',
          headerLabel: '会计账期',
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs tabular-nums text-slate-700">
            {row.original.periodMonth}
          </span>
        ),
      },
      {
        id: 'totalAmountCents',
        accessorFn: (r) => getSignedBillAmountCents(r),
        header: '应收/应退额',
        size: 124,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '应收/应退额',
          csvFormatter: (r) => (getSignedBillAmountCents(r) / 100).toFixed(2),
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => (
          <AmountText cents={getSignedBillAmountCents(row.original)} className="font-semibold" />
        ),
      },
      {
        id: 'reconciledAmountCents',
        accessorKey: 'reconciledAmountCents',
        header: '已核销额',
        size: 118,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '已核销额',
          csvFormatter: (r) => (r.reconciledAmountCents / 100).toFixed(2),
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const val =
            row.original.direction === 'AP_REFUND'
              ? -Math.abs(row.original.reconciledAmountCents)
              : row.original.reconciledAmountCents;
          return <AmountText cents={val} highlightZero />;
        },
      },
      {
        id: 'unreconciledGap',
        accessorFn: (r) => getUnreconciledGapCents(r),
        header: '未核销差额',
        size: 122,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '未核销差额',
          csvFormatter: (r) => (getUnreconciledGapCents(r) / 100).toFixed(2),
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const gap = getUnreconciledGapCents(row.original);
          if (gap === 0) {
            return <span className="tabular-nums text-xs text-[#4E5969]">¥0.00</span>;
          }
          return (
            <AmountText
              cents={gap}
              showPlus
              className={gap !== 0 ? 'font-semibold text-rose-600' : undefined}
            />
          );
        },
      },
      {
        id: 'auditStatus',
        accessorKey: 'auditStatus',
        header: '审核态',
        size: 92,
        meta: {
          headerLabel: '审核态',
          csvFormatter: (r) => BILL_AUDIT_META[r.auditStatus].label,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const meta = BILL_AUDIT_META[row.original.auditStatus];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'reconciliationStatus',
        accessorKey: 'reconciliationStatus',
        header: '核销态',
        size: 112,
        meta: {
          headerLabel: '核销态',
          csvFormatter: (r) => RECEIVABLE_RECONCILE_META[r.reconciliationStatus].label,
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const meta = RECEIVABLE_RECONCILE_META[row.original.reconciliationStatus];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'closed',
        accessorKey: 'closed',
        header: '关账锁',
        size: 102,
        meta: {
          headerLabel: '关账锁',
          csvFormatter: (r) => (r.closed ? '已关账锁定' : '开放账期'),
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) =>
          row.original.closed ? (
            <StatusPill tone="neutral" size="sm" icon={<Lock className="size-3" />}>
              已关账锁
            </StatusPill>
          ) : (
            <StatusPill tone="success" size="sm" icon={<Unlock className="size-3" />}>
              开放账期
            </StatusPill>
          ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 176,
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: 'left',
          csvExport: false,
          headerLabel: '操作',
        } satisfies ProColumnMeta<ReceivableBill>,
        cell: ({ row }) => {
          const b = row.original;
          return (
            <TableActions
              maxVisible={3}
              items={[
                {
                  key: 'audit',
                  label: b.auditStatus === 'DRAFT' ? '审核' : '反审',
                  tone: b.auditStatus === 'DRAFT' ? 'primary' : 'secondary',
                  disabled: b.closed,
                  onClick: () => handleAuditBills([b], b.auditStatus === 'DRAFT' ? 'AUDITED' : 'DRAFT'),
                },
                {
                  key: 'period',
                  label: '改账期',
                  onClick: () => handleOpenPeriodDialog([b]),
                },
                {
                  key: 'detail',
                  label: '详情',
                  onClick: () => {
                    setSelectedBillId(b.id);
                    setDrawerTab('overview');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap],
  );

  const bulkActions = useMemo<BulkActionItem<ReceivableBill>[]>(
    () => [
      {
        key: 'batch-audit',
        label: '批量审核通过',
        variant: 'primary',
        icon: <CheckCircle2 className="size-3.5" />,
        disabled: (rows) => rows.some((r) => r.closed),
        disabledReason: '所选单据中包含已关账锁定单据，禁止修改审核态',
        onClick: (rows, clear) => {
          handleAuditBills(rows, 'AUDITED');
          clear();
        },
      },
      {
        key: 'batch-period',
        label: '批量调整账期',
        icon: <CalendarClock className="size-3.5" />,
        onClick: (rows, clear) => {
          handleOpenPeriodDialog(rows);
          clear();
        },
      },
      {
        key: 'batch-export',
        label: '导出选中CSV',
        icon: <Download className="size-3.5" />,
        onClick: (rows) => handleExportSelectedCsv(rows),
      },
    ],
    [omsState],
  );

  // 当前抽屉选中单据及关联数据
  const inspectedBill = useMemo(
    () => bills.find((b) => b.id === selectedBillId) ?? null,
    [bills, selectedBillId],
  );

  const inspectedRelated = useMemo(() => {
    if (!inspectedBill) return null;
    const reconciliations = omsState.finance.reconciliations.filter(
      (r) =>
        r.receivableBillIds.includes(inspectedBill.id) ||
        (r.shopId === inspectedBill.shopId &&
          r.platformOrderNo === inspectedBill.platformOrderNo),
    );
    const statements = omsState.finance.statementBills.filter(
      (s) =>
        s.shopId === inspectedBill.shopId &&
        s.platformOrderNo === inspectedBill.platformOrderNo,
    );
    const auditLogs = omsState.ops.auditLogs.filter(
      (l) =>
        l.refDoc?.docId === inspectedBill.id ||
        l.refDoc?.docNo === inspectedBill.billNo ||
        l.summary.includes(inspectedBill.billNo) ||
        l.summary.includes(inspectedBill.orderNo),
    );
    return { reconciliations, statements, auditLogs };
  }, [inspectedBill, omsState.finance.reconciliations, omsState.finance.statementBills, omsState.ops.auditLogs]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="应收应退单管理"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleExportSelectedCsv(filteredData)}
            >
              <FileSpreadsheet className="size-3.5" />
              导出当前台账CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/finance/reconciliation')}
            >
              <Scale className="size-3.5" />
              进入自动核销工作台
            </Button>
          </>
        }
      />

      {/* 主数据表 */}
      <ProTable
        tableId="finance-receivables"
        data={filteredData}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={activeTab}
        onStatusTabChange={(k) => setActiveTab(k as ReceivableStatusTab)}
        searchPlaceholder="搜索单据号(AR-/AP-)、销售单号(SO-)、平台单号或SKU编码..."
        searchValue={searchText}
        onSearchChange={setSearchText}
        filterFields={filterFields}
        filterValues={filters}
        onFilterChange={setFilters}
        onResetFilters={() => {
          setSearchText('');
          setFilters({});
        }}
        pinnedLeft={['billNo']}
        pinnedRight={['actions']}
        enableRowSelection
        bulkActions={bulkActions}
        csvFileName="强盛OMS_应收应退单台账"
        onRowClick={(row) => {
          setSelectedBillId(row.id);
          setDrawerTab('overview');
        }}
      />

      {/* 调整会计账期弹窗（含已关账强拦截提示） */}
      <Dialog
        open={periodDialogBills.length > 0}
        onOpenChange={(open) => {
          if (!open) setPeriodDialogBills([]);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>调整应收/应退单会计账期</DialogTitle>
            <DialogDescription>
              已选中 {periodDialogBills.length} 张开放账期单据，将同步更新未锁账核销单归属月份。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-xs">
              <div className="text-[11px] font-medium text-slate-400">涉及单号</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {periodDialogBills.slice(0, 6).map((b) => (
                  <span
                    key={b.id}
                    className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200/90"
                  >
                    {b.billNo} ({b.periodMonth})
                  </span>
                ))}
                {periodDialogBills.length > 6 && (
                  <span className="text-[11px] text-slate-500">
                    等共 {periodDialogBills.length} 张
                  </span>
                )}
              </div>
            </div>

            <FinanceFormField
              label="目标会计账期"
              required
              hint="若目标月份已执行月度关账（如 2026-11），系统将强制拦截防止篡改历史财报。"
            >
              <Select value={targetPeriod} onValueChange={setTargetPeriod}>
                <SelectTrigger size="sm">
                  <SelectValue placeholder="选择目标账期" />
                </SelectTrigger>
                <SelectContent>
                  {periodOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FinanceFormField>

            {targetPeriodLocked && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">已关账强拦截</div>
                  <div className="mt-0.5">
                    账期 <span className="font-mono font-semibold">{targetPeriod}</span> 已完成月度关账锁定，严禁向历史锁账期调入或修改单据！
                  </div>
                </div>
              </div>
            )}

            <FinanceFormField label="账期调整说明">
              <Input
                inputSize="sm"
                value={periodReason}
                onChange={(e) => setPeriodReason(e.target.value)}
                placeholder="请输入财务调期依据..."
              />
            </FinanceFormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPeriodDialogBills([])}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={targetPeriodLocked}
              onClick={handleConfirmPeriodChange}
            >
              确认调整账期
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 右侧 820px 应收应退单详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedBill)}
        onOpenChange={(open) => {
          if (!open) setSelectedBillId(null);
        }}
        size="lg"
        title={inspectedBill?.direction === 'AP_REFUND' ? '应退单详情 (AP_REFUND)' : '应收单详情 (AR)'}
        docNo={inspectedBill?.billNo}
        status={
          inspectedBill && (
            <StatusPill
              tone={RECEIVABLE_RECONCILE_META[inspectedBill.reconciliationStatus].tone}
              dot
              size="sm"
            >
              {RECEIVABLE_RECONCILE_META[inspectedBill.reconciliationStatus].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedBill && !inspectedBill.closed && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => handleOpenPeriodDialog([inspectedBill])}
            >
              <CalendarClock className="size-3.5" />
              调整账期
            </Button>
          )
        }
      >
        {inspectedBill && inspectedRelated && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="overview">账期与概况</TabsTrigger>
              <TabsTrigger value="skus" badge={inspectedBill.skuDetails.length}>
                SKU净价与费用分摊
              </TabsTrigger>
              <TabsTrigger
                value="reconcile"
                badge={inspectedRelated.statements.length + inspectedRelated.reconciliations.length}
              >
                勾稽流水与核销
              </TabsTrigger>
              <TabsTrigger value="logs" badge={inspectedRelated.auditLogs.length}>
                审计日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-4">
              {inspectedBill.closed && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <Lock className="size-3.5 text-slate-500" />
                  该单据所属账期 {inspectedBill.periodMonth} 已完成月度关账锁定，金额与账期均处于只读防篡改态。
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className="text-[11px] text-slate-400">单据总额</div>
                  <div className="mt-1 text-base font-semibold">
                    <AmountText cents={getSignedBillAmountCents(inspectedBill)} />
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className="text-[11px] text-slate-400">商品净价 / 运费</div>
                  <div className="mt-1 text-xs font-medium tabular-nums text-slate-800">
                    {formatCents(inspectedBill.goodsAmountCents)} /{' '}
                    {formatCents(inspectedBill.freightAmountCents)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className="text-[11px] text-slate-400">已核销金额</div>
                  <div className="mt-1 text-base font-semibold">
                    <AmountText cents={inspectedBill.reconciledAmountCents} />
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className="text-[11px] text-slate-400">未核销差额</div>
                  <div className="mt-1 text-base font-semibold">
                    <AmountText cents={getUnreconciledGapCents(inspectedBill)} showPlus />
                  </div>
                </div>
              </div>

              <FinanceSection title="单据元数据与关联链路">
                <FinanceKvGrid
                  cols={3}
                  items={[
                    { label: '单据编号', value: inspectedBill.billNo, mono: true },
                    {
                      label: '关联销售订单',
                      value: (
                        <DocLink
                          docNo={inspectedBill.orderNo}
                          docType="SALES_ORDER"
                          docId={inspectedBill.orderId}
                        />
                      ),
                    },
                    { label: '平台原始单号', value: inspectedBill.platformOrderNo, mono: true },
                    {
                      label: '销售店铺',
                      value: shopMap.get(inspectedBill.shopId)?.name ?? inspectedBill.shopId,
                    },
                    { label: '会计账期', value: inspectedBill.periodMonth, mono: true },
                    {
                      label: '优惠立减额',
                      value: <AmountText cents={-inspectedBill.discountAmountCents} highlightZero />,
                    },
                    {
                      label: '审核状态',
                      value: (
                        <StatusPill tone={BILL_AUDIT_META[inspectedBill.auditStatus].tone} size="sm">
                          {BILL_AUDIT_META[inspectedBill.auditStatus].label}
                        </StatusPill>
                      ),
                    },
                    {
                      label: '关联售后单',
                      value: inspectedBill.afterSalesId ? (
                        <DocLink
                          docNo={inspectedBill.afterSalesId}
                          docType="AFTER_SALES"
                          docId={inspectedBill.afterSalesId}
                        />
                      ) : (
                        '-'
                      ),
                    },
                    { label: '生成时间', value: formatDateTime(inspectedBill.createdAt), mono: true },
                  ]}
                />
              </FinanceSection>
            </TabsContent>

            <TabsContent value="skus" className="space-y-3">
              <FinanceSection
                title="子SKU 应收净价与渠道费用分摊明细"
                extra={
                  <span className="font-mono text-[11px] tabular-nums text-emerald-700">
                    SKU应收求和 ={' '}
                    {formatCents(
                      inspectedBill.skuDetails.reduce((s, d) => s + d.receivableCents, 0),
                    )}{' '}
                    （零尾差校验）
                  </span>
                }
              >
                <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                        <th className="px-3 py-2 text-left">基础物料编码 / 名称</th>
                        <th className="px-3 py-2 text-right">件数</th>
                        <th className="px-3 py-2 text-right">SKU应收净价</th>
                        <th className="px-3 py-2 text-right">应收占比</th>
                        <th className="px-3 py-2 text-right">已分摊渠道费用</th>
                        <th className="px-3 py-2 text-right">扣除费用后净值</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectedBill.skuDetails.map((d, idx) => {
                        const totalRec = Math.max(
                          1,
                          inspectedBill.skuDetails.reduce((s, x) => s + x.receivableCents, 0),
                        );
                        const ratio = ((d.receivableCents / totalRec) * 100).toFixed(2);
                        return (
                          <tr key={`${d.baseMaterialCode}-${idx}`}>
                            <td className="px-3 py-2.5">
                              <div className="font-mono font-medium text-slate-900">
                                {d.baseMaterialCode}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {d.materialName ?? '-'}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                              {formatNumber(d.qty)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountText cents={d.receivableCents} />
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                              {ratio}%
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountText cents={-Math.abs(d.apportionedFeeCents)} highlightZero />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountText
                                cents={d.receivableCents - Math.abs(d.apportionedFeeCents)}
                                className="font-semibold"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </FinanceSection>
            </TabsContent>

            <TabsContent value="reconcile" className="space-y-4">
              <FinanceSection title={`关联自动核销记录 (${inspectedRelated.reconciliations.length})`}>
                {inspectedRelated.reconciliations.length === 0 ? (
                  <p className="text-xs text-slate-400">暂未执行核销，请前往「自动核销工作台」运行引擎。</p>
                ) : (
                  <div className="space-y-2">
                    {inspectedRelated.reconciliations.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <DocLink
                            docNo={rec.reconcileNo}
                            docType="RECONCILIATION"
                            docId={rec.id}
                            label="核销记录"
                          />
                          <StatusPill
                            tone={rec.status === 'DIFF_PENDING' ? 'danger' : 'success'}
                            size="sm"
                            dot
                          >
                            {rec.status === 'MATCHED'
                              ? '自动平账'
                              : rec.status === 'MANUALLY_CLOSED'
                                ? '人工调账闭环'
                                : '待排查差异'}
                          </StatusPill>
                        </div>
                        <div className="flex items-center gap-4 tabular-nums">
                          <span className="text-slate-500">
                            实收 {formatCents(rec.actualGoodsNetCents)}
                          </span>
                          <AmountText cents={rec.diffCents} showPlus />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </FinanceSection>

              <FinanceSection title={`关联平台实收/扣费流水 (${inspectedRelated.statements.length})`}>
                {inspectedRelated.statements.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    尚未导入该订单的平台资金流水，可前往「平台账单与实收实退单」模拟导入。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {inspectedRelated.statements.map((st) => {
                      const catMeta = STATEMENT_CATEGORY_META[st.billCategory];
                      return (
                        <div
                          key={st.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-medium text-slate-800">
                              {st.statementNo}
                            </span>
                            <StatusPill tone={catMeta.tone} size="sm">
                              {catMeta.shortLabel}
                            </StatusPill>
                            <span className="text-slate-400">{st.channelAccountName}</span>
                          </div>
                          <AmountText cents={st.amountCents} showPlus />
                        </div>
                      );
                    })}
                  </div>
                )}
              </FinanceSection>
            </TabsContent>

            <TabsContent value="logs" className="space-y-3">
              <FinanceSection title={`财务操作留痕 (${inspectedRelated.auditLogs.length})`}>
                {inspectedRelated.auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无额外操作日志。</p>
                ) : (
                  <div className="space-y-2.5">
                    {inspectedRelated.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 text-xs last:border-0 last:pb-0"
                      >
                        <div>
                          <div className="font-medium text-slate-800">{log.summary}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            操作人：{log.operator} · 动作：{log.action}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </FinanceSection>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
