import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  Layers,
  Scale,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type BulkActionItem,
  type FilterFieldConfig,
  type ProColumnMeta,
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
  KpiCard,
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
import { apportionCentsByWeights } from '@/engine/helpers';
import { formatBasisPoints, formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { ChannelPlatform, PlatformStatementBill } from '@/types';
import {
  AmountText,
  APPORTION_METHOD_META,
  BILL_AUDIT_META,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  groupStatementsByPlatformOrder,
  isPeriodLocked,
  notifyFinanceResult,
  PERIOD_MONTH_OPTIONS,
  PLATFORM_FINANCE_META,
  pushFinanceToast,
  RECONCILIATION_STATUS_META,
  STATEMENT_CATEGORY_META,
  updateFinanceSlice,
} from './financeUtils';

type OrderSettlementSummaryRow = ReturnType<typeof groupStatementsByPlatformOrder>[number] & {
  orderId?: string;
  orderNo?: string;
  reconcileNo?: string;
  reconcileStatus?: 'MATCHED' | 'DIFF_PENDING' | 'MANUALLY_CLOSED' | 'UNRECONCILED';
};

export default function PlatformBillsPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [mainTab, setMainTab] = useState<'raw' | 'settlement'>('raw');
  const [rawSearch, setRawSearch] = useState('');
  const [rawFilters, setRawFilters] = useState<Record<string, unknown>>({});
  const [settleSearch, setSettleSearch] = useState('');
  const [settleFilters, setSettleFilters] = useState<Record<string, unknown>>({});

  // 模拟导入多平台账单弹窗
  const [importOpen, setImportOpen] = useState(false);
  const [importShopId, setImportShopId] = useState('ALL');
  const [importPeriod, setImportPeriod] = useState('2026-12');
  const [lastImportReceipt, setLastImportReceipt] = useState<{
    batchNo: string;
    importedCount: number;
    shopLabel: string;
  } | null>(null);

  // 批量改账期弹窗
  const [periodTargets, setPeriodTargets] = useState<PlatformStatementBill[]>([]);
  const [targetPeriod, setTargetPeriod] = useState('2026-12');

  // 详情抽屉
  const [inspectedStatementId, setInspectedStatementId] = useState<string | null>(null);

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  const orderByPlatformNo = useMemo(() => {
    const map = new Map<string, { orderId: string; orderNo: string }>();
    for (const o of omsState.orders.salesOrders) {
      map.set(`${o.shopId}::${o.platformOrderNo}`, { orderId: o.id, orderNo: o.orderNo });
    }
    for (const ar of omsState.finance.receivableBills) {
      if (!map.has(`${ar.shopId}::${ar.platformOrderNo}`)) {
        map.set(`${ar.shopId}::${ar.platformOrderNo}`, { orderId: ar.orderId, orderNo: ar.orderNo });
      }
    }
    return map;
  }, [omsState.finance.receivableBills, omsState.orders.salesOrders]);

  const recByOrderKey = useMemo(() => {
    const map = new Map<string, (typeof omsState.finance.reconciliations)[number]>();
    for (const r of omsState.finance.reconciliations) {
      map.set(`${r.shopId}::${r.platformOrderNo}`, r);
    }
    return map;
  }, [omsState.finance.reconciliations]);

  const statements = omsState.finance.statementBills;

  // 顶部 KPI 汇总
  const kpis = useMemo(() => {
    let goodsNetCents = 0;
    let commissionTotalCents = 0;
    let otherFeeTotalCents = 0;
    let pendingAuditCount = 0;

    for (const st of statements) {
      if (st.billCategory === 'GOODS_RECEIPT' || st.billCategory === 'GOODS_REFUND') {
        goodsNetCents += st.amountCents;
      } else if (
        st.billCategory === 'PLATFORM_COMMISSION' ||
        st.billCategory === 'INFLUENCER_COMMISSION'
      ) {
        commissionTotalCents += st.amountCents;
      } else {
        otherFeeTotalCents += st.amountCents;
      }
      if (st.auditStatus === 'PENDING') pendingAuditCount += 1;
    }

    return {
      goodsNetCents,
      commissionTotalCents,
      otherFeeTotalCents,
      pendingAuditCount,
      totalStatements: statements.length,
    };
  }, [statements]);

  // 预览当前弹窗条件下的待导入单据与费用拆分试算
  const importPreview = useMemo(() => {
    const pendingBills = omsState.finance.receivableBills.filter((b) => {
      if (b.closed || b.reconciliationStatus === 'MATCHED') return false;
      if (importShopId !== 'ALL' && b.shopId !== importShopId) return false;
      const expectedCat = b.direction === 'AR' ? 'GOODS_RECEIPT' : 'GOODS_REFUND';
      const exists = omsState.finance.statementBills.some(
        (s) =>
          s.shopId === b.shopId &&
          s.platformOrderNo === b.platformOrderNo &&
          s.billCategory === expectedCat,
      );
      return !exists;
    });

    const previewItems = pendingBills.map((b) => {
      const shop = shopMap.get(b.shopId);
      const feeRule = omsState.finance.feeSplitRules.find(
        (r) => r.enabled && (r.shopId === b.shopId || r.shopId === 'ALL'),
      );
      const rateBP = feeRule?.expectedRateBP ?? shop?.commissionRateBP ?? 250;
      const commCents =
        b.direction === 'AR' ? Math.round((b.totalAmountCents * rateBP) / 10000) : 0;
      const weights = b.skuDetails.map((d) =>
        feeRule?.apportionMethod === 'BY_QTY_RATIO'
          ? Math.max(1, d.qty)
          : Math.max(1, d.receivableCents),
      );
      const skuFeeShares = commCents > 0 ? apportionCentsByWeights(commCents, weights) : [];
      return { bill: b, rateBP, commCents, feeRule, skuFeeShares };
    });

    return {
      count: pendingBills.length,
      previewItems,
      estimatedStatements: previewItems.reduce(
        (sum, item) => sum + 1 + (item.commCents > 0 ? 1 : 0),
        0,
      ),
    };
  }, [
    importShopId,
    omsState.finance.feeSplitRules,
    omsState.finance.receivableBills,
    omsState.finance.statementBills,
    shopMap,
  ]);

  // Tab1 筛选
  const rawFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'platform',
        label: '平台渠道',
        type: 'select',
        options: (['TMALL', 'JD', 'DOUYIN', 'WECHAT_MINI'] as ChannelPlatform[]).map((p) => ({
          value: p,
          label: PLATFORM_FINANCE_META[p].label,
        })),
      },
      {
        key: 'billCategory',
        label: '资金费项',
        type: 'select',
        options: (
          Object.keys(STATEMENT_CATEGORY_META) as PlatformStatementBill['billCategory'][]
        ).map((c) => ({
          value: c,
          label: STATEMENT_CATEGORY_META[c].label,
        })),
      },
      {
        key: 'auditStatus',
        label: '审核状态',
        type: 'select',
        options: [
          { value: 'PENDING', label: '待审核' },
          { value: 'AUDITED', label: '已审核' },
        ],
      },
      {
        key: 'shopId',
        label: '所属店铺',
        type: 'select',
        advanced: true,
        options: omsState.master.shops.map((s) => ({ value: s.id, label: s.name })),
      },
      {
        key: 'periodMonth',
        label: '会计账期',
        type: 'select',
        advanced: true,
        options: PERIOD_MONTH_OPTIONS.map((p) => ({ value: p.value, label: p.label })),
      },
    ],
    [omsState.master.shops],
  );

  const filteredRawStatements = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    return statements.filter((s) => {
      if (rawFilters.platform && s.platform !== rawFilters.platform) return false;
      if (rawFilters.billCategory && s.billCategory !== rawFilters.billCategory) return false;
      if (rawFilters.auditStatus && s.auditStatus !== rawFilters.auditStatus) return false;
      if (rawFilters.shopId && s.shopId !== rawFilters.shopId) return false;
      if (rawFilters.periodMonth && s.periodMonth !== rawFilters.periodMonth) return false;

      if (q) {
        const ord = orderByPlatformNo.get(`${s.shopId}::${s.platformOrderNo}`);
        const text = [
          s.statementNo,
          s.batchNo ?? '',
          s.platformOrderNo,
          s.channelAccountName,
          ord?.orderNo ?? '',
          s.remark ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [orderByPlatformNo, rawFilters, rawSearch, statements]);

  // Tab2：按订单归集的实收实退单明细
  const settlementRows = useMemo<OrderSettlementSummaryRow[]>(() => {
    const grouped = groupStatementsByPlatformOrder(statements);
    return grouped.map((g) => {
      const ord = orderByPlatformNo.get(g.key);
      const rec = recByOrderKey.get(g.key);
      return {
        ...g,
        orderId: ord?.orderId,
        orderNo: ord?.orderNo,
        reconcileNo: rec?.reconcileNo,
        reconcileStatus: rec?.status ?? 'UNRECONCILED',
      };
    });
  }, [orderByPlatformNo, recByOrderKey, statements]);

  const filteredSettlementRows = useMemo(() => {
    const q = settleSearch.trim().toLowerCase();
    return settlementRows.filter((r) => {
      if (settleFilters.platform && r.platform !== settleFilters.platform) return false;
      if (settleFilters.reconcileStatus && r.reconcileStatus !== settleFilters.reconcileStatus) {
        return false;
      }
      if (settleFilters.periodMonth && r.periodMonth !== settleFilters.periodMonth) return false;
      if (q) {
        const text = [
          r.platformOrderNo,
          r.orderNo ?? '',
          r.reconcileNo ?? '',
          r.channelAccountName,
          shopMap.get(r.shopId)?.name ?? r.shopId,
        ]
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [settleFilters, settleSearch, settlementRows, shopMap]);

  // 动作：真实调用 FINANCE_IMPORT_MOCK_STATEMENTS
  const handleRunImportStatements = () => {
    if (isPeriodLocked(omsState, importPeriod)) {
      pushFinanceToast(
        'error',
        `目标账期 ${importPeriod} 已关账锁定`,
        '禁止向已关账期导入新平台流水，请切换开放账期。',
      );
      return;
    }

    const res = store.dispatch<{ importedCount: number; batchNo: string }>({
      type: 'FINANCE_IMPORT_MOCK_STATEMENTS',
      shopId: importShopId === 'ALL' ? undefined : importShopId,
      operator: '沈佳宜',
    });

    notifyFinanceResult(res, '平台账单导入与SKU费用拆分完成');
    if (res.ok && res.data) {
      // 若用户选择了自定义账期（如 2027-01），同步归属该导入批次流水账期
      if (importPeriod !== '2026-12' && res.data.importedCount > 0) {
        const bNo = res.data.batchNo;
        updateFinanceSlice((prev) => ({
          ...prev,
          statementBills: prev.statementBills.map((s) =>
            s.batchNo === bNo ? { ...s, periodMonth: importPeriod } : s,
          ),
        }));
      }
      setLastImportReceipt({
        batchNo: res.data.batchNo,
        importedCount: res.data.importedCount,
        shopLabel:
          importShopId === 'ALL'
            ? '全渠道未结算店铺'
            : shopMap.get(importShopId)?.name ?? importShopId,
      });
      setImportOpen(false);
    }
  };

  // 批量审核流水（拦截已关账账期流水）
  const handleBatchAuditStatements = (rows: PlatformStatementBill[]) => {
    const lockedRows = rows.filter((r) => isPeriodLocked(omsState, r.periodMonth));
    if (lockedRows.length > 0) {
      pushFinanceToast(
        'error',
        '包含已关账账期流水，禁止审核修改',
        `流水 ${lockedRows.map((r) => r.statementNo).slice(0, 3).join('、')} 所属账期已关账锁定。`,
      );
      return;
    }
    const ids = new Set(rows.map((r) => r.id));
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        statementBills: prev.statementBills.map((s) =>
          ids.has(s.id) ? { ...s, auditStatus: 'AUDITED' } : s,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_AUDIT_STATEMENTS',
          summary: `批量审核通过 ${rows.length} 条平台资金流水（${rows.map((r) => r.statementNo).slice(0, 3).join('、')}）`,
        },
      },
    );
    pushFinanceToast('success', `已审核通过 ${rows.length} 条平台流水`);
  };

  // 批量改账期（来源账期与目标账期双向校验关账锁定）
  const handleConfirmStatementPeriod = () => {
    if (periodTargets.length === 0) return;
    const lockedSources = periodTargets.filter((s) => isPeriodLocked(omsState, s.periodMonth));
    if (lockedSources.length > 0) {
      pushFinanceToast(
        'error',
        '来源流水所属账期已关账锁定',
        `流水 ${lockedSources.map((s) => s.statementNo).slice(0, 3).join('、')} 已归属关账月，严禁跨期挪动。`,
      );
      return;
    }
    if (isPeriodLocked(omsState, targetPeriod)) {
      pushFinanceToast('error', `账期 ${targetPeriod} 已关账锁定`, '请选择开放账期。');
      return;
    }
    const ids = new Set(periodTargets.map((s) => s.id));
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        statementBills: prev.statementBills.map((s) =>
          ids.has(s.id) ? { ...s, periodMonth: targetPeriod } : s,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_ADJUST_STATEMENT_PERIOD',
          summary: `将 ${periodTargets.length} 条平台资金流水会计账期调整为 ${targetPeriod}`,
        },
      },
    );
    pushFinanceToast('success', '平台流水账期已更新', `已更新 ${periodTargets.length} 条流水至 ${targetPeriod}`);
    setPeriodTargets([]);
  };

  // Tab1 原始流水列定义
  const rawColumns = useMemo<ColumnDef<PlatformStatementBill>[]>(
    () => [
      {
        id: 'statementNo',
        accessorKey: 'statementNo',
        header: '平台流水号',
        size: 168,
        meta: { mono: true, headerLabel: '平台流水号' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setInspectedStatementId(row.original.id)}
            className="font-mono text-xs font-semibold tabular-nums text-[#1664FF] hover:text-[#0E52DB] hover:underline"
          >
            {row.original.statementNo}
          </button>
        ),
      },
      {
        id: 'channelAccountName',
        accessorKey: 'channelAccountName',
        header: '平台资金账户',
        size: 185,
        meta: { headerLabel: '平台资金账户' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => {
          const pMeta = PLATFORM_FINANCE_META[row.original.platform];
          return (
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-slate-800">
                {row.original.channelAccountName}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <StatusPill tone={pMeta.tone} size="sm">
                  {pMeta.shortLabel}
                </StatusPill>
                {row.original.batchNo && (
                  <span className="font-mono text-[11.5px] text-slate-400">
                    {row.original.batchNo}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'platformOrderNo',
        accessorKey: 'platformOrderNo',
        header: '平台单号 / OMS单号',
        size: 184,
        meta: { mono: true, headerLabel: '平台单号' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => {
          const ord = orderByPlatformNo.get(
            `${row.original.shopId}::${row.original.platformOrderNo}`,
          );
          return (
            <div className="space-y-0.5">
              <div className="font-mono text-xs tabular-nums text-slate-700">
                {row.original.platformOrderNo}
              </div>
              {ord && (
                <DocLink
                  docNo={ord.orderNo}
                  docType="SALES_ORDER"
                  docId={ord.orderId}
                  size="xs"
                />
              )}
            </div>
          );
        },
      },
      {
        id: 'billCategory',
        accessorKey: 'billCategory',
        header: '收支费项',
        size: 132,
        meta: {
          headerLabel: '收支费项',
          csvFormatter: (r) => STATEMENT_CATEGORY_META[r.billCategory].label,
        } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => {
          const meta = STATEMENT_CATEGORY_META[row.original.billCategory];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.shortLabel}
            </StatusPill>
          );
        },
      },
      {
        id: 'amountCents',
        accessorKey: 'amountCents',
        header: '结算金额',
        size: 122,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '结算金额',
          csvFormatter: (r) => (r.amountCents / 100).toFixed(2),
        } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <AmountText
            cents={row.original.amountCents}
            showPlus
            positiveEmerald
            className="font-semibold"
          />
        ),
      },
      {
        id: 'periodMonth',
        accessorKey: 'periodMonth',
        header: '账期',
        size: 86,
        meta: { mono: true, align: 'center', headerLabel: '账期' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
            {row.original.periodMonth}
          </span>
        ),
      },
      {
        id: 'auditStatus',
        accessorKey: 'auditStatus',
        header: '审核态',
        size: 92,
        meta: {
          headerLabel: '审核态',
          csvFormatter: (r) => BILL_AUDIT_META[r.auditStatus].label,
        } satisfies ProColumnMeta<PlatformStatementBill>,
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
        id: 'settledAt',
        accessorKey: 'settledAt',
        header: '资金结算时间',
        size: 142,
        meta: { mono: true, headerLabel: '资金结算时间' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.settledAt)}
          </span>
        ),
      },
      {
        id: 'remark',
        accessorKey: 'remark',
        header: '流水摘要',
        size: 200,
        meta: { headerLabel: '流水摘要' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <span className="block max-w-[200px] truncate text-xs text-slate-500" title={row.original.remark}>
            {row.original.remark ?? '-'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 142,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PlatformStatementBill>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'audit',
                label: '审核',
                tone: 'primary',
                hidden: row.original.auditStatus !== 'PENDING',
                onClick: () => handleBatchAuditStatements([row.original]),
              },
              {
                key: 'period',
                label: '改账期',
                onClick: () => {
                  setPeriodTargets([row.original]);
                  setTargetPeriod(row.original.periodMonth);
                },
              },
            ]}
          />
        ),
      },
    ],
    [orderByPlatformNo],
  );

  // Tab2 按单归集实收实退单列定义
  const settlementColumns = useMemo<ColumnDef<OrderSettlementSummaryRow>[]>(
    () => [
      {
        id: 'platformOrderNo',
        accessorKey: 'platformOrderNo',
        header: '平台单号 / OMS订单',
        size: 185,
        meta: { mono: true, headerLabel: '平台单号' } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-mono text-xs font-medium tabular-nums text-slate-800">
              {row.original.platformOrderNo}
            </div>
            {row.original.orderNo && row.original.orderId && (
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
                size="xs"
              />
            )}
          </div>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '店铺 / 资金户',
        size: 170,
        meta: { headerLabel: '店铺' } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-800">
              {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
            </div>
            <div className="truncate text-[11px] text-slate-400">
              {row.original.channelAccountName}
            </div>
          </div>
        ),
      },
      {
        id: 'periodMonth',
        accessorKey: 'periodMonth',
        header: '账期',
        size: 84,
        meta: { mono: true, align: 'center', headerLabel: '账期' } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
      },
      {
        id: 'goodsReceiptCents',
        accessorKey: 'goodsReceiptCents',
        header: '货款实收',
        size: 112,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '货款实收',
          csvFormatter: (r) => (r.goodsReceiptCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => <AmountText cents={row.original.goodsReceiptCents} highlightZero />,
      },
      {
        id: 'goodsRefundCents',
        accessorKey: 'goodsRefundCents',
        header: '货款实退',
        size: 108,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '货款实退',
          csvFormatter: (r) => (r.goodsRefundCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => <AmountText cents={row.original.goodsRefundCents} highlightZero />,
      },
      {
        id: 'commissionCents',
        accessorKey: 'commissionCents',
        header: '平台/达人佣金',
        size: 120,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '佣金扣费',
          csvFormatter: (r) => (r.commissionCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => <AmountText cents={row.original.commissionCents} highlightZero />,
      },
      {
        id: 'promoFeeCents',
        accessorKey: 'promoFeeCents',
        header: '满减/补贴费',
        size: 112,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '满减/补贴费',
          csvFormatter: (r) => (r.promoFeeCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => <AmountText cents={row.original.promoFeeCents} highlightZero />,
      },
      {
        id: 'freightInsCents',
        accessorKey: 'freightInsCents',
        header: '运费险',
        size: 92,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '运费险',
          csvFormatter: (r) => (r.freightInsCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => <AmountText cents={row.original.freightInsCents} highlightZero />,
      },
      {
        id: 'netReceivedCents',
        accessorKey: 'netReceivedCents',
        header: '净入账额',
        size: 118,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '净入账额',
          csvFormatter: (r) => (r.netReceivedCents / 100).toFixed(2),
        } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => (
          <AmountText cents={row.original.netReceivedCents} className="font-semibold" />
        ),
      },
      {
        id: 'reconcileStatus',
        accessorKey: 'reconcileStatus',
        header: '核销态',
        size: 145,
        meta: { headerLabel: '核销态' } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => {
          const st = row.original.reconcileStatus;
          if (!st || st === 'UNRECONCILED') {
            return (
              <StatusPill tone="info" size="sm" dot>
                待运行核销
              </StatusPill>
            );
          }
          const meta = RECONCILIATION_STATUS_META[st];
          return (
            <div className="space-y-0.5">
              <StatusPill tone={meta.tone} size="sm" dot>
                {meta.label}
              </StatusPill>
              {row.original.reconcileNo && row.original.matchedReconciliationId && (
                <div>
                  <DocLink
                    docNo={row.original.reconcileNo}
                    docType="RECONCILIATION"
                    docId={row.original.matchedReconciliationId}
                    size="xs"
                  />
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 120,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<OrderSettlementSummaryRow>,
        cell: ({ row }) => (
          <div className="flex items-center justify-start gap-1" data-stop-row-click="true">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setInspectedStatementId(row.original.statements[0]?.id ?? null)}
            >
              拆解明细
            </Button>
          </div>
        ),
      },
    ],
    [shopMap],
  );

  const rawBulkActions = useMemo<BulkActionItem<PlatformStatementBill>[]>(
    () => [
      {
        key: 'audit-raw',
        label: '批量审核流水',
        variant: 'primary',
        icon: <CheckCircle2 className="size-3.5" />,
        onClick: (rows, clear) => {
          handleBatchAuditStatements(rows);
          clear();
        },
      },
      {
        key: 'period-raw',
        label: '批量改账期',
        icon: <CalendarClock className="size-3.5" />,
        onClick: (rows, clear) => {
          setPeriodTargets(rows);
          setTargetPeriod(rows[0]?.periodMonth ?? '2026-12');
          clear();
        },
      },
    ],
    [],
  );

  const inspectedStatement = useMemo(
    () => statements.find((s) => s.id === inspectedStatementId) ?? null,
    [inspectedStatementId, statements],
  );

  const inspectedContext = useMemo(() => {
    if (!inspectedStatement) return null;
    const siblingStmts = statements.filter(
      (s) =>
        s.shopId === inspectedStatement.shopId &&
        s.platformOrderNo === inspectedStatement.platformOrderNo,
    );
    const relatedAr = omsState.finance.receivableBills.find(
      (b) =>
        b.shopId === inspectedStatement.shopId &&
        b.platformOrderNo === inspectedStatement.platformOrderNo &&
        b.direction === 'AR',
    );
    const matchedRec = omsState.finance.reconciliations.find(
      (r) =>
        r.id === inspectedStatement.matchedReconciliationId ||
        (r.shopId === inspectedStatement.shopId &&
          r.platformOrderNo === inspectedStatement.platformOrderNo),
    );
    const feeRule = omsState.finance.feeSplitRules.find(
      (r) => r.enabled && (r.shopId === inspectedStatement.shopId || r.shopId === 'ALL'),
    );
    return { siblingStmts, relatedAr, matchedRec, feeRule };
  }, [
    inspectedStatement,
    omsState.finance.feeSplitRules,
    omsState.finance.receivableBills,
    omsState.finance.reconciliations,
    statements,
  ]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="平台账单与实收实退单"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const res = store.dispatch({
                  type: 'FINANCE_RUN_AUTO_RECONCILE',
                  periodMonth: '2026-12',
                  operator: '沈佳宜',
                });
                notifyFinanceResult(res, '自动核销引擎运行完成');
              }}
            >
              <Scale className="size-3.5" />
              运行自动核销
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <CloudUpload className="size-3.5" />
              模拟导入多平台账单
            </Button>
          </>
        }
      />

      {/* 最近一次模拟导入成功即时回执条 */}
      {lastImportReceipt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/70 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-emerald-900">
            <Sparkles className="size-4 text-emerald-600" />
            <span>
              批次 <strong className="font-mono">{lastImportReceipt.batchNo}</strong>（
              {lastImportReceipt.shopLabel}）已导入{' '}
              <strong className="tabular-nums">{lastImportReceipt.importedCount}</strong>{' '}
              条货款与佣金流水，并完成子SKU应收占比整数分摊（零尾差）。
            </span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => navigate('/finance/reconciliation')}
          >
            前往自动核销工作台平账
            <ArrowRight className="size-3" />
          </Button>
        </div>
      )}

      {/* 4 项平台资金流水 KPI */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="平台货款实收净额"
          value={formatCents(kpis.goodsNetCents)}
          subtext={`覆盖 ${settlementRows.length} 笔订单的实收实退资金归集`}
          icon={<Wallet />}
          tone="success"
        />
        <KpiCard
          label="平台技术服务/达人佣金"
          value={<span className="text-rose-600">{formatCents(kpis.commissionTotalCents)}</span>}
          subtext="已按收支规则自动拆解并分摊至对应订单子SKU"
          tone="warning"
        />
        <KpiCard
          label="满减分摊与运费险代扣"
          value={<span className="text-rose-600">{formatCents(kpis.otherFeeTotalCents)}</span>}
          subtext="包含营销满减券分摊与退货运费险扣费"
          tone="special"
        />
        <KpiCard
          label="待财务审核流水"
          value={formatNumber(kpis.pendingAuditCount)}
          subtext={`全部资金流水 ${formatNumber(kpis.totalStatements)} 条`}
          tone={kpis.pendingAuditCount > 0 ? 'warning' : 'success'}
        />
      </div>

      {/* 2-Tab 主体：Tab1 平台原始对账单 / Tab2 实收实退单 */}
      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as 'raw' | 'settlement')}>
        <TabsList variant="underline">
          <TabsTrigger value="raw" badge={statements.length}>
            平台原始对账单（支付宝/京东/抖音/微信）
          </TabsTrigger>
          <TabsTrigger value="settlement" badge={settlementRows.length}>
            实收实退单（按订单归集明细与核销态）
          </TabsTrigger>
        </TabsList>

        <TabsContent value="raw">
          <ProTable
            tableId="finance-platform-statements-raw"
            data={filteredRawStatements}
            columns={rawColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索流水号、导入批次、平台单号、OMS订单号或资金账户..."
            searchValue={rawSearch}
            onSearchChange={setRawSearch}
            filterFields={rawFilterFields}
            filterValues={rawFilters}
            onFilterChange={setRawFilters}
            onResetFilters={() => {
              setRawSearch('');
              setRawFilters({});
            }}
            pinnedLeft={['statementNo']}
            pinnedRight={['actions']}
            enableRowSelection
            bulkActions={rawBulkActions}
            csvFileName="强盛OMS_平台原始资金对账单"
            onRowClick={(r) => setInspectedStatementId(r.id)}
          />
        </TabsContent>

        <TabsContent value="settlement">
          <ProTable
            tableId="finance-platform-settlement-grouped"
            data={filteredSettlementRows}
            columns={settlementColumns}
            getRowId={(r) => r.key}
            searchPlaceholder="搜索平台单号、OMS单号、核销单号或店铺名称..."
            searchValue={settleSearch}
            onSearchChange={setSettleSearch}
            filterFields={[
              {
                key: 'platform',
                label: '渠道平台',
                type: 'select',
                options: (['TMALL', 'JD', 'DOUYIN', 'WECHAT_MINI'] as ChannelPlatform[]).map(
                  (p) => ({ value: p, label: PLATFORM_FINANCE_META[p].label }),
                ),
              },
              {
                key: 'reconcileStatus',
                label: '核销态',
                type: 'select',
                options: [
                  { value: 'MATCHED', label: '自动平账' },
                  { value: 'DIFF_PENDING', label: '待排查差异' },
                  { value: 'MANUALLY_CLOSED', label: '人工调账闭环' },
                  { value: 'UNRECONCILED', label: '待运行核销' },
                ],
              },
              {
                key: 'periodMonth',
                label: '会计账期',
                type: 'select',
                options: PERIOD_MONTH_OPTIONS.map((p) => ({ value: p.value, label: p.label })),
              },
            ]}
            filterValues={settleFilters}
            onFilterChange={setSettleFilters}
            onResetFilters={() => {
              setSettleSearch('');
              setSettleFilters({});
            }}
            pinnedLeft={['platformOrderNo']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_实收实退单汇总"
            onRowClick={(row) => setInspectedStatementId(row.statements[0]?.id ?? null)}
          />
        </TabsContent>
      </Tabs>

      {/* 模拟导入多平台账单弹窗 */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>模拟导入多平台资金对账单</DialogTitle>
            <DialogDescription>
              自动拉取缺失的支付宝/京东钱包/抖音聚合户/微信商户号货款流水，按费用拆分规则拆解平台佣金并按子SKU应收占比整数分摊（末行吸收尾差）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FinanceFormField label="选择导入店铺/渠道资金户" required>
                <Select value={importShopId} onValueChange={setImportShopId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全渠道未导入店铺（一键全量拉取）</SelectItem>
                    {omsState.master.shops
                      .filter((s) => ['TMALL', 'JD', 'DOUYIN', 'WECHAT_MINI'].includes(s.platform))
                      .map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}（扣点 {formatBasisPoints(s.commissionRateBP)}）
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FinanceFormField>

              <FinanceFormField label="归属会计账期" required>
                <Select value={importPeriod} onValueChange={setImportPeriod}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PERIOD_MONTH_OPTIONS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FinanceFormField>
            </div>

            {isPeriodLocked(omsState, importPeriod) && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <AlertTriangle className="size-4 shrink-0" />
                账期 {importPeriod} 已执行月度关账锁定，禁止向该账期导入资金流水。
              </div>
            )}

            {/* 导入前实时预览拆解与 SKU 分摊结果 */}
            <FinanceSection
              title={`待导入订单流水与佣金SKU整数分摊预览 (${importPreview.count} 笔订单 / 预计新增 ${importPreview.estimatedStatements} 条流水)`}
            >
              {importPreview.previewItems.length === 0 ? (
                <div className="py-3 text-center text-xs text-slate-500">
                  所选渠道下全部未关账应收单均已存在对应平台货款流水。可先通过顶栏「业务演练模拟器」执行剧本②出库生成新应收单后再体验导入！
                </div>
              ) : (
                <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
                  {importPreview.previewItems.map(({ bill, rateBP, commCents, feeRule, skuFeeShares }) => (
                    <div
                      key={bill.id}
                      className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#1664FF]">
                            {bill.billNo}
                          </span>
                          <span className="font-mono text-slate-500">{bill.platformOrderNo}</span>
                          <StatusPill tone={PLATFORM_FINANCE_META[bill.platform].tone} size="sm">
                            {PLATFORM_FINANCE_META[bill.platform].shortLabel}
                          </StatusPill>
                        </div>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span>
                            货款实收：
                            <strong className="text-emerald-700">
                              {formatCents(
                                bill.direction === 'AR'
                                  ? bill.totalAmountCents
                                  : -Math.abs(bill.totalAmountCents),
                                { showPlus: true },
                              )}
                            </strong>
                          </span>
                          {commCents > 0 && (
                            <span>
                              拆解佣金({formatBasisPoints(rateBP)})：
                              <strong className="text-rose-600">
                                -{formatCents(commCents)}
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {commCents > 0 && bill.skuDetails.length > 0 && (
                        <div className="rounded-md border border-slate-200/70 bg-white px-2.5 py-2">
                          <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Layers className="size-3" />
                              规则：{feeRule?.name ?? '店铺默认协议扣点'}（
                              {APPORTION_METHOD_META[
                                feeRule?.apportionMethod ?? 'BY_SKU_RECEIVABLE_RATIO'
                              ].label}
                              ）
                            </span>
                            <span className="font-mono text-emerald-600">
                              ΣSKU分摊 = {formatCents(skuFeeShares.reduce((s, v) => s + v, 0))}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                            {bill.skuDetails.map((d, idx) => (
                              <div
                                key={`${d.baseMaterialCode}-${idx}`}
                                className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 text-[11px] tabular-nums"
                              >
                                <span className="font-mono text-slate-700">
                                  {d.baseMaterialCode} ×{d.qty}
                                </span>
                                <span className="text-rose-600 font-medium">
                                  分摊 -{formatCents(skuFeeShares[idx] ?? 0)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </FinanceSection>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isPeriodLocked(omsState, importPeriod)}
              onClick={handleRunImportStatements}
            >
              <CloudUpload className="size-3.5" />
              一键导入并自动拆解分摊
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 批量修改流水账期弹窗 */}
      <Dialog
        open={periodTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) setPeriodTargets([]);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>修改平台流水会计账期</DialogTitle>
            <DialogDescription>
              已选 {periodTargets.length} 条平台资金流水，目标账期不可为已关账月份。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <FinanceFormField label="目标会计账期" required>
              <Select value={targetPeriod} onValueChange={setTargetPeriod}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_MONTH_OPTIONS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FinanceFormField>
            {isPeriodLocked(omsState, targetPeriod) && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                账期 {targetPeriod} 已关账锁定，禁止变更。
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPeriodTargets([])}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isPeriodLocked(omsState, targetPeriod)}
              onClick={handleConfirmStatementPeriod}
            >
              保存新账期
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 右侧流水与拆解明细抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedStatement)}
        onOpenChange={(open) => {
          if (!open) setInspectedStatementId(null);
        }}
        size="lg"
        title="平台资金流水与费用拆解明细"
        docNo={inspectedStatement?.statementNo}
        status={
          inspectedStatement && (
            <StatusPill
              tone={STATEMENT_CATEGORY_META[inspectedStatement.billCategory].tone}
              dot
              size="sm"
            >
              {STATEMENT_CATEGORY_META[inspectedStatement.billCategory].label}
            </StatusPill>
          )
        }
      >
        {inspectedStatement && inspectedContext && (
          <div className="space-y-4">
            <FinanceSection title="原始平台账单快照">
              <FinanceKvGrid
                cols={3}
                items={[
                  { label: '资金渠道账户', value: inspectedStatement.channelAccountName },
                  { label: '导入批次号', value: inspectedStatement.batchNo ?? '-', mono: true },
                  { label: '平台单号', value: inspectedStatement.platformOrderNo, mono: true },
                  {
                    label: '所属店铺',
                    value: shopMap.get(inspectedStatement.shopId)?.name ?? inspectedStatement.shopId,
                  },
                  {
                    label: '结算金额',
                    value: (
                      <AmountText
                        cents={inspectedStatement.amountCents}
                        showPlus
                        positiveEmerald
                        className="font-semibold"
                      />
                    ),
                  },
                  { label: '会计账期', value: inspectedStatement.periodMonth, mono: true },
                  {
                    label: '结算时间',
                    value: formatDateTime(inspectedStatement.settledAt),
                    mono: true,
                  },
                  {
                    label: '关联核销单',
                    value: inspectedContext.matchedRec ? (
                      <DocLink
                        docNo={inspectedContext.matchedRec.reconcileNo}
                        docType="RECONCILIATION"
                        docId={inspectedContext.matchedRec.id}
                      />
                    ) : (
                      '暂未生成核销单'
                    ),
                  },
                  { label: '流水备注', value: inspectedStatement.remark ?? '-' },
                ]}
              />
            </FinanceSection>

            <FinanceSection title={`同订单全部资金拆解流水 (${inspectedContext.siblingStmts.length})`}>
              <div className="space-y-1.5">
                {inspectedContext.siblingStmts.map((st) => {
                  const meta = STATEMENT_CATEGORY_META[st.billCategory];
                  return (
                    <div
                      key={st.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-slate-800">
                          {st.statementNo}
                        </span>
                        <StatusPill tone={meta.tone} size="sm">
                          {meta.label}
                        </StatusPill>
                      </div>
                      <AmountText cents={st.amountCents} showPlus positiveEmerald />
                    </div>
                  );
                })}
              </div>
            </FinanceSection>

            {inspectedContext.relatedAr && (
              <FinanceSection
                title="对应应收单及子SKU分摊费用"
                extra={
                  <DocLink
                    docNo={inspectedContext.relatedAr.billNo}
                    docType="RECEIVABLE_BILL"
                    docId={inspectedContext.relatedAr.id}
                    size="xs"
                  />
                }
              >
                <div className="space-y-1.5">
                  {inspectedContext.relatedAr.skuDetails.map((d, idx) => (
                    <div
                      key={`${d.baseMaterialCode}-${idx}`}
                      className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50/50 px-3 py-2 text-xs tabular-nums"
                    >
                      <div>
                        <span className="font-mono font-medium text-slate-800">
                          {d.baseMaterialCode}
                        </span>
                        <span className="ml-2 text-slate-500">×{d.qty}</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <span>应收 {formatCents(d.receivableCents)}</span>
                        <span className="text-rose-600">
                          分摊费 {formatCents(-Math.abs(d.apportionedFeeCents))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </FinanceSection>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
