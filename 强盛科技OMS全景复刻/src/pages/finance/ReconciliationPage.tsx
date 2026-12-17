import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Lock,
  Play,
  Save,
  SlidersHorizontal,
  Unlock,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type FilterFieldConfig,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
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
  SegmentedControl,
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
  Textarea,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatBasisPoints, formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type {
  PeriodClosingRecord,
  ReconciliationDiffCategory,
  ReconciliationRecord,
} from '@/types';
import {
  AmountText,
  DIFF_CATEGORY_META,
  FinanceFormField,
  FinanceSection,
  notifyFinanceResult,
  PLATFORM_FINANCE_META,
  RECONCILIATION_STATUS_META,
  STATEMENT_CATEGORY_META,
  yuanTextToCents,
  centsToYuanText,
} from './financeUtils';

type WorkbenchTab = 'closing' | 'diffs' | 'rules';
type DiffStatusTab = 'ALL' | 'DIFF_PENDING' | 'MATCHED' | 'MANUALLY_CLOSED';
type ChartMetricMode = 'amount' | 'count';

const ALL_DIFF_CATEGORIES: ReconciliationDiffCategory[] = [
  'MISSING_STATEMENT',
  'COMMISSION_MISMATCH',
  'PROMO_SUBSIDY_GAP',
  'REFUND_TIMING_LAG',
  'FREIGHT_DIFF',
];

const RESOLVE_PRESET_TEMPLATES: Record<
  ReconciliationDiffCategory,
  Array<{ label: string; note: string }>
> = {
  MISSING_STATEMENT: [
    {
      label: '暂挂在途应收待次期打款',
      note: '经核实订单已发货在途，待买家确认收货后平台结算打款，财务暂挂「在途应收款」调账闭环',
    },
    {
      label: '手工确认线下回款平账',
      note: '已核对企业网银回单确认到账，手工调账完成核销平账',
    },
  ],
  COMMISSION_MISMATCH: [
    {
      label: '申诉平台退差并挂应收',
      note: '已核实平台类目扣点高于协议标准，已发起商家后台申诉退差，差额挂「其他应收款-佣金退差」调账闭环',
    },
    {
      label: '确认新费率计入销售费用',
      note: '经与运营核对确认按最新活动扣点执行，差额计入当期平台服务费完成核销',
    },
  ],
  PROMO_SUBSIDY_GAP: [
    {
      label: '挂账应收平台官方补贴',
      note: '平台官方百亿补贴/满减次周统一打款，已归集凭证暂挂「其他应收款-平台补贴」平账',
    },
    {
      label: '计入营销费用核销',
      note: '确认属商家承担的活动立减分摊，计入当期营销推广费完成调账',
    },
  ],
  REFUND_TIMING_LAG: [
    {
      label: '确认跨期退款挂账冲销',
      note: 'OMS售后退款已完成，平台退款资金扣回次日出账，暂挂「跨期退款待冲销」科目完成当期核销',
    },
  ],
  FREIGHT_DIFF: [
    {
      label: '确认超重运费计入物流成本',
      note: '已联查物流月结运单称重明细确认续重差额，调账计入当期履约运费成本平账',
    },
    {
      label: '标记承运商复议并挂账',
      note: '已向物流商发起超重费用复议，差额暂挂「待复议运费差额」',
    },
  ],
};

interface DiffChartTooltipPayload {
  payload?: {
    category: ReconciliationDiffCategory;
    label: string;
    count: number;
    absDiffYuan: number;
    absDiffCents: number;
    pendingCount: number;
  };
}

function DiffCategoryChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: DiffChartTooltipPayload[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-lg border border-slate-200/90 bg-white/95 px-3 py-2 text-xs shadow-lg">
      <div className="font-semibold text-slate-900">{item.label}</div>
      <div className="mt-1 space-y-0.5 tabular-nums text-slate-600">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">待排查笔数</span>
          <span className="font-semibold text-rose-600">{item.pendingCount} 笔</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">归因总笔数</span>
          <span>{item.count} 笔</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">待排查差异额</span>
          <span className="font-semibold text-rose-600">{formatCents(item.absDiffCents)}</span>
        </div>
      </div>
    </div>
  );
}

export default function ReconciliationPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [activePeriod, setActivePeriod] = useState<string>('2026-12');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('diffs');
  const [chartMetric, setChartMetric] = useState<ChartMetricMode>('amount');

  // Tab2 差异队列筛选
  const [diffStatusTab, setDiffStatusTab] = useState<DiffStatusTab>('ALL');
  const [searchText, setSearchText] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});

  // 820px 左右对照排查与调账抽屉
  const [inspectedRecId, setInspectedRecId] = useState<string | null>(null);
  const [resolveMode, setResolveMode] = useState<'ADJUST_CLOSE' | 'SUSPEND_ACCRUAL'>('ADJUST_CLOSE');
  const [resolveNote, setResolveNote] = useState('');

  // 月度关账弹窗
  const [closingTarget, setClosingTarget] = useState<PeriodClosingRecord | null>(null);

  // Tab3 容差规则配置表单
  const [toleranceYuanInput, setToleranceYuanInput] = useState<string>(() =>
    centsToYuanText(omsState.ops.settings.reconcileToleranceCents),
  );

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  const allRecs = omsState.finance.reconciliations;

  // 当前选定账期下的核销数据与应收汇总
  const periodRecs = useMemo(
    () =>
      activePeriod === 'ALL'
        ? allRecs
        : allRecs.filter((r) => r.periodMonth === activePeriod),
    [activePeriod, allRecs],
  );

  const periodBills = useMemo(
    () =>
      activePeriod === 'ALL'
        ? omsState.finance.receivableBills
        : omsState.finance.receivableBills.filter((b) => b.periodMonth === activePeriod),
    [activePeriod, omsState.finance.receivableBills],
  );

  // 顶部 4 大业财核销 KPI
  const kpis = useMemo(() => {
    const arSum = periodBills
      .filter((b) => b.direction === 'AR')
      .reduce((s, b) => s + b.totalAmountCents, 0);
    const apSum = periodBills
      .filter((b) => b.direction === 'AP_REFUND')
      .reduce((s, b) => s + b.totalAmountCents, 0);
    const expectedNetCents = arSum - apSum;

    const actualGoodsNetCents = periodRecs.reduce((s, r) => s + r.actualGoodsNetCents, 0);
    const totalFeeCents = periodRecs.reduce((s, r) => s + r.totalFeeCents, 0);

    const matchedOrClosed = periodRecs.filter(
      (r) => r.status === 'MATCHED' || r.status === 'MANUALLY_CLOSED',
    ).length;
    const matchRatePercent =
      periodRecs.length > 0 ? (matchedOrClosed / periodRecs.length) * 100 : 100;

    const pendingDiffs = periodRecs.filter((r) => r.status === 'DIFF_PENDING');
    const pendingDiffAbsCents = pendingDiffs.reduce((s, r) => s + Math.abs(r.diffCents), 0);
    const pendingDiffNetCents = pendingDiffs.reduce((s, r) => s + r.diffCents, 0);

    return {
      expectedNetCents,
      actualGoodsNetCents,
      totalFeeCents,
      matchedOrClosed,
      totalRecCount: periodRecs.length,
      matchRatePercent,
      pendingDiffCount: pendingDiffs.length,
      pendingDiffAbsCents,
      pendingDiffNetCents,
    };
  }, [periodBills, periodRecs]);

  // 5 类差异归因分布图表数据
  const diffChartData = useMemo(() => {
    return ALL_DIFF_CATEGORIES.map((cat) => {
      const meta = DIFF_CATEGORY_META[cat];
      const allOfCat = periodRecs.filter((r) => r.diffCategory === cat);
      const pendingOfCat = allOfCat.filter((r) => r.status === 'DIFF_PENDING');
      const absDiffCents = pendingOfCat.reduce((s, r) => s + Math.abs(r.diffCents), 0);
      return {
        category: cat,
        label: meta.shortLabel,
        fullLabel: meta.label,
        color: meta.color,
        count: allOfCat.length,
        pendingCount: pendingOfCat.length,
        absDiffCents,
        absDiffYuan: Math.round((absDiffCents / 100) * 100) / 100,
      };
    });
  }, [periodRecs]);

  // Tab1 账期汇总与月度关账动态行（将 OPEN 账期与真实 Store 核销数据实时同步）
  const periodClosingRows = useMemo<PeriodClosingRecord[]>(() => {
    const byKey = new Map<string, PeriodClosingRecord>();

    // 先装入已关账历史记录（CLOSED 记录优先保留）
    for (const pc of omsState.finance.periodClosings) {
      const key = `${pc.periodMonth}::${pc.shopId}`;
      const existing = byKey.get(key);
      if (!existing || pc.status === 'CLOSED') {
        byKey.set(key, pc);
      }
    }

    // 对 OPEN 账期实时重算汇总口径
    return Array.from(byKey.values())
      .map((pc) => {
        if (pc.status === 'CLOSED') return pc;
        const recs = allRecs.filter(
          (r) =>
            r.periodMonth === pc.periodMonth &&
            (pc.shopId === 'ALL' || r.shopId === pc.shopId),
        );
        const bills = omsState.finance.receivableBills.filter(
          (b) =>
            b.periodMonth === pc.periodMonth &&
            (pc.shopId === 'ALL' || b.shopId === pc.shopId),
        );
        const arSum = bills
          .filter((b) => b.direction === 'AR')
          .reduce((s, b) => s + b.totalAmountCents, 0);
        const apSum = bills
          .filter((b) => b.direction === 'AP_REFUND')
          .reduce((s, b) => s + b.totalAmountCents, 0);

        return {
          ...pc,
          totalOrders: recs.length,
          matchedCount: recs.filter(
            (r) => r.status === 'MATCHED' || r.status === 'MANUALLY_CLOSED',
          ).length,
          diffCount: recs.filter((r) => r.status === 'DIFF_PENDING').length,
          totalReceivableCents: arSum - apSum,
          totalActualCents: recs.reduce((s, r) => s + r.actualGoodsNetCents, 0),
        };
      })
      .sort((a, b) => b.periodMonth.localeCompare(a.periodMonth));
  }, [allRecs, omsState.finance.periodClosings, omsState.finance.receivableBills]);

  // Tab2 状态 Tab 计数
  const diffStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部核销单', count: periodRecs.length },
      {
        key: 'DIFF_PENDING',
        label: '待排查差异',
        count: periodRecs.filter((r) => r.status === 'DIFF_PENDING').length,
        tone: 'danger',
      },
      {
        key: 'MATCHED',
        label: '自动平账',
        count: periodRecs.filter((r) => r.status === 'MATCHED').length,
        tone: 'success',
      },
      {
        key: 'MANUALLY_CLOSED',
        label: '人工调账闭环',
        count: periodRecs.filter((r) => r.status === 'MANUALLY_CLOSED').length,
        tone: 'special',
      },
    ],
    [periodRecs],
  );

  const diffFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'diffCategory',
        label: '5类差异归因',
        type: 'select',
        options: ALL_DIFF_CATEGORIES.map((c) => ({
          value: c,
          label: `${DIFF_CATEGORY_META[c].label} (${c})`,
        })),
      },
      {
        key: 'shopId',
        label: '所属店铺',
        type: 'select',
        options: omsState.master.shops.map((s) => ({ value: s.id, label: s.name })),
      },
      {
        key: 'closedState',
        label: '关账锁',
        type: 'select',
        options: [
          { value: 'OPEN', label: '开放可调账' },
          { value: 'CLOSED', label: '已关账锁定' },
        ],
      },
    ],
    [omsState.master.shops],
  );

  const filteredDiffRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return periodRecs.filter((r) => {
      if (diffStatusTab !== 'ALL' && r.status !== diffStatusTab) return false;
      if (filters.diffCategory && r.diffCategory !== filters.diffCategory) return false;
      if (filters.shopId && r.shopId !== filters.shopId) return false;
      if (filters.closedState === 'CLOSED' && !r.closed) return false;
      if (filters.closedState === 'OPEN' && r.closed) return false;

      if (q) {
        const shopName = shopMap.get(r.shopId)?.name ?? '';
        const text = [
          r.reconcileNo,
          r.orderNo,
          r.platformOrderNo,
          shopName,
          r.diffCategory ?? '',
          r.resolveNote ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [diffStatusTab, filters, periodRecs, searchText, shopMap]);

  // 动作1：一键运行自动核销引擎
  const handleRunAutoReconcile = () => {
    const res = store.dispatch<{ matchedCount: number; diffCount: number }>({
      type: 'FINANCE_RUN_AUTO_RECONCILE',
      periodMonth: activePeriod === 'ALL' ? undefined : activePeriod,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, '业财自动核销引擎运行完成');
  };

  // 动作2：快捷模拟导入缺失平台流水并自动核销
  const handleQuickImportMissing = () => {
    const res = store.dispatch({
      type: 'FINANCE_IMPORT_MOCK_STATEMENTS',
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, '缺失平台流水已导入');
  };

  // 动作3：打开 820px 左右对照排查抽屉
  const openCompareDrawer = (rec: ReconciliationRecord) => {
    setInspectedRecId(rec.id);
    setResolveMode('ADJUST_CLOSE');
    const defaultNote =
      rec.resolveNote ||
      (rec.diffCategory ? RESOLVE_PRESET_TEMPLATES[rec.diffCategory][0]?.note : '') ||
      '财务已核对原始凭证并确认差异调账闭环';
    setResolveNote(defaultNote);
  };

  // 动作4：提交财务调账核销 / 挂账（真实调用 FINANCE_RESOLVE_DIFF）
  const handleSubmitManualResolve = () => {
    if (!inspectedRec) return;
    const prefix = resolveMode === 'SUSPEND_ACCRUAL' ? '【挂账待冲抵】' : '【财务调账核销】';
    const note = `${prefix}${resolveNote.trim() || '财务已核对原始单据并人工调账平账'}`;

    const res = store.dispatch({
      type: 'FINANCE_RESOLVE_DIFF',
      reconciliationId: inspectedRec.id,
      resolveNote: note,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, '核销差异已完成财务调账闭环');
    if (res.ok) {
      setInspectedRecId(null);
    }
  };

  // 动作5：执行月度关账（真实调用 FINANCE_CLOSE_PERIOD）
  const handleExecuteClosePeriod = () => {
    if (!closingTarget) return;
    const res = store.dispatch({
      type: 'FINANCE_CLOSE_PERIOD',
      periodMonth: closingTarget.periodMonth,
      shopId: closingTarget.shopId,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, `账期 ${closingTarget.periodMonth} 月度关账锁定成功`);
    if (res.ok) {
      setClosingTarget(null);
    }
  };

  // 动作6：保存自动核销容差配置
  const handleSaveTolerance = () => {
    const cents = Math.max(0, yuanTextToCents(toleranceYuanInput));
    const res = store.dispatch({
      type: 'SETTINGS_UPDATE',
      patch: { reconcileToleranceCents: cents },
      operator: '沈佳宜',
    });
    notifyFinanceResult(
      res,
      `核销容差已更新为 ${formatCents(cents)}（即刻生效于下次自动核销）`,
    );
  };

  // 点击图表或归因卡片联动筛选差异队列
  const handleFilterByDiffCategory = (cat: ReconciliationDiffCategory) => {
    setWorkbenchTab('diffs');
    setDiffStatusTab('DIFF_PENDING');
    setFilters((prev) => ({
      ...prev,
      diffCategory: prev.diffCategory === cat ? undefined : cat,
    }));
  };

  // Tab2 列定义
  const diffColumns = useMemo<ColumnDef<ReconciliationRecord>[]>(
    () => [
      {
        id: 'reconcileNo',
        accessorKey: 'reconcileNo',
        header: '核销单号',
        size: 164,
        meta: { mono: true, headerLabel: '核销单号' } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => openCompareDrawer(row.original)}
            className="font-mono text-xs font-semibold tabular-nums text-[#1664FF] hover:text-[#0E52DB] hover:underline"
          >
            {row.original.reconcileNo}
          </button>
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '销售单号 / 平台单号',
        size: 180,
        meta: { mono: true, headerLabel: '销售单号' } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.orderNo}
              docType="SALES_ORDER"
              docId={row.original.orderId}
            />
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {row.original.platformOrderNo}
            </div>
          </div>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '店铺 / 账期',
        size: 162,
        meta: {
          headerLabel: '店铺',
          csvFormatter: (r) => shopMap.get(r.shopId)?.name ?? r.shopId,
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => {
          const shop = shopMap.get(row.original.shopId);
          return (
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-slate-800">
                {shop?.name ?? row.original.shopId}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                账期 {row.original.periodMonth}
              </div>
            </div>
          );
        },
      },
      {
        id: 'expectedNetCents',
        accessorKey: 'expectedNetCents',
        header: '应收净额',
        size: 112,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '应收净额',
          csvFormatter: (r) => (r.expectedNetCents / 100).toFixed(2),
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => <AmountText cents={row.original.expectedNetCents} />,
      },
      {
        id: 'actualGoodsNetCents',
        accessorKey: 'actualGoodsNetCents',
        header: '实收货款净额',
        size: 120,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '实收货款净额',
          csvFormatter: (r) => (r.actualGoodsNetCents / 100).toFixed(2),
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => <AmountText cents={row.original.actualGoodsNetCents} />,
      },
      {
        id: 'totalFeeCents',
        accessorKey: 'totalFeeCents',
        header: '平台费用分摊',
        size: 116,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '平台费用分摊',
          csvFormatter: (r) => (-Math.abs(r.totalFeeCents) / 100).toFixed(2),
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => (
          <AmountText cents={-Math.abs(row.original.totalFeeCents)} highlightZero />
        ),
      },
      {
        id: 'diffCents',
        accessorKey: 'diffCents',
        header: '核销差额',
        size: 116,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '核销差额',
          csvFormatter: (r) => (r.diffCents / 100).toFixed(2),
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => {
          const diff = row.original.diffCents;
          if (diff === 0) {
            return <span className="font-mono text-xs tabular-nums text-[#4E5969]">¥0.00</span>;
          }
          return (
            <AmountText
              cents={diff}
              showPlus
              className={cn(
                'font-semibold',
                diff < 0 ? 'text-[#CB2634]' : 'text-[#4E5969]',
              )}
            />
          );
        },
      },
      {
        id: 'diffCategory',
        accessorKey: 'diffCategory',
        header: '自动差异归因',
        size: 162,
        meta: {
          headerLabel: '自动差异归因',
          csvFormatter: (r) =>
            r.diffCategory ? `${DIFF_CATEGORY_META[r.diffCategory].label} (${r.diffCategory})` : '无差异',
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => {
          const cat = row.original.diffCategory;
          if (!cat) {
            return <span className="text-xs text-slate-400">精准平账无差异</span>;
          }
          const meta = DIFF_CATEGORY_META[cat];
          return (
            <div className="space-y-0.5">
              <StatusPill tone={meta.tone} size="sm" dot>
                {meta.label}
              </StatusPill>
              <div className="font-mono text-[11.5px] text-slate-400">{cat}</div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '核销态 / 锁账',
        size: 136,
        meta: {
          headerLabel: '核销态',
          csvFormatter: (r) => RECONCILIATION_STATUS_META[r.status].label,
        } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => {
          const meta = RECONCILIATION_STATUS_META[row.original.status];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusPill tone={meta.tone} size="sm" dot>
                {meta.label}
              </StatusPill>
              {row.original.closed && (
                <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-500">
                  <Lock className="size-2.5" />
                  已月度关账
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 134,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<ReconciliationRecord>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'compare',
                label:
                  row.original.status === 'DIFF_PENDING' && !row.original.closed
                    ? '对照排查'
                    : '查看对照',
                tone:
                  row.original.status === 'DIFF_PENDING' && !row.original.closed
                    ? 'primary'
                    : 'secondary',
                onClick: () => openCompareDrawer(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [shopMap],
  );

  // 当前抽屉选中核销单及其左右单据上下文
  const inspectedRec = useMemo(
    () => allRecs.find((r) => r.id === inspectedRecId) ?? null,
    [allRecs, inspectedRecId],
  );

  const inspectedCompare = useMemo(() => {
    if (!inspectedRec) return null;
    const bills = omsState.finance.receivableBills.filter(
      (b) =>
        inspectedRec.receivableBillIds.includes(b.id) ||
        (b.shopId === inspectedRec.shopId && b.platformOrderNo === inspectedRec.platformOrderNo),
    );
    const statements = omsState.finance.statementBills.filter(
      (s) =>
        inspectedRec.statementBillIds.includes(s.id) ||
        (s.shopId === inspectedRec.shopId && s.platformOrderNo === inspectedRec.platformOrderNo),
    );
    const shop = shopMap.get(inspectedRec.shopId);
    return { bills, statements, shop };
  }, [inspectedRec, omsState.finance.receivableBills, omsState.finance.statementBills, shopMap]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="自动核销与差异排查工作台"
        actions={
          <>
            <Select value={activePeriod} onValueChange={setActivePeriod}>
              <SelectTrigger size="sm" className="w-[146px]">
                <SelectValue placeholder="选择账期" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2026-12">账期 2026-12</SelectItem>
                <SelectItem value="2026-11">账期 2026-11 (已锁)</SelectItem>
                <SelectItem value="ALL">不限账期汇总</SelectItem>
              </SelectContent>
            </Select>

            <Button variant="secondary" size="sm" onClick={handleQuickImportMissing}>
              <CloudUpload className="size-3.5" />
              补导缺失平台流水
            </Button>

            <Button variant="primary" size="sm" onClick={handleRunAutoReconcile}>
              <Play className="size-3.5" />
              一键运行自动核销引擎
            </Button>
          </>
        }
      />

      {/* 中区：Recharts 5类差异归因分布条形图 + 归因诊断速览 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader
            bordered
            title="5类核销差异自动归因分布"
            description="点击任意归因柱条可直接筛选下方差异排查队列（基于当前账期未闭环差异实时计算）"
            extra={
              <SegmentedControl
                size="xs"
                ariaLabel="核销差异图表指标切换"
                value={chartMetric}
                onChange={setChartMetric}
                options={[
                  { value: 'amount', label: '差异金额 (元)' },
                  { value: 'count', label: '待排查笔数' },
                ]}
              />
            }
          />
          <CardContent className="pt-4">
            <div className="h-[228px] w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                <BarChart
                  data={diffChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                    tickFormatter={(v) => (chartMetric === 'amount' ? `¥${v}` : `${v}笔`)}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={86}
                    tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <RechartsTooltip
                    cursor={{ fill: 'rgba(99, 102, 241, 0.06)' }}
                    content={<DiffCategoryChartTooltip />}
                  />
                  <Bar
                    dataKey={chartMetric === 'amount' ? 'absDiffYuan' : 'pendingCount'}
                    radius={[0, 6, 6, 0]}
                    barSize={22}
                    onClick={(_entry, index) => {
                      const cat = diffChartData[index]?.category;
                      if (cat) handleFilterByDiffCategory(cat);
                    }}
                    className="cursor-pointer"
                  >
                    {diffChartData.map((row) => (
                      <Cell key={row.category} fill={row.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader
            bordered
            title="差异归因快筛矩阵"
            description="diffCents = 实收货款净额 - (应收AR - 应退AP)"
            extra={
              filters.diffCategory ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setFilters((prev) => {
                      const next = { ...prev };
                      delete next.diffCategory;
                      return next;
                    })
                  }
                >
                  清除归因筛选
                </Button>
              ) : null
            }
          />
          <CardContent className="pt-3 space-y-2">
            {diffChartData.map((row) => {
              const meta = DIFF_CATEGORY_META[row.category];
              const isSelected = filters.diffCategory === row.category;
              return (
                <button
                  key={row.category}
                  type="button"
                  onClick={() => handleFilterByDiffCategory(row.category)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-all',
                    isSelected
                      ? 'border-[#1664FF] bg-[#EEF4FF] ring-1 ring-[#1664FF]/25'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/70',
                  )}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <StatusPill tone={meta.tone} size="sm" dot>
                      {meta.label}
                    </StatusPill>
                    <span className="hidden sm:inline font-mono text-[11.5px] text-slate-400 truncate">
                      {row.category}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 tabular-nums">
                    <span className="text-[11px] text-slate-500">{row.pendingCount} 笔</span>
                    <span
                      className={cn(
                        'w-20 text-right font-semibold',
                        row.absDiffCents > 0 ? 'text-rose-600' : 'text-emerald-600',
                      )}
                    >
                      {formatCents(row.absDiffCents)}
                    </span>
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* 3-Tab 工作台 */}
      <Tabs value={workbenchTab} onValueChange={(v) => setWorkbenchTab(v as WorkbenchTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="closing" badge={periodClosingRows.length}>
            账期汇总与月度关账表
          </TabsTrigger>
          <TabsTrigger
            value="diffs"
            badge={kpis.pendingDiffCount}
            badgeTone={kpis.pendingDiffCount > 0 ? 'danger' : 'success'}
          >
            差异排查队列
          </TabsTrigger>
          <TabsTrigger value="rules" icon={<SlidersHorizontal />}>
            账期与容差规则配置
          </TabsTrigger>
        </TabsList>

        {/* Tab 1：账期汇总与月度关账表 */}
        <TabsContent value="closing">
          <Card>
            <CardHeader
              bordered
              title="月度会计账期汇总与关账锁控"
              description="执行月度关账前，引擎强制校验该账期全部 DIFF_PENDING 差异均已完成调账闭环；关账后将永久锁定往期应收单与核销记录防篡改。"
            />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                    <th className="px-4 py-2.5 text-left">会计账期</th>
                    <th className="px-4 py-2.5 text-left">核算范围</th>
                    <th className="px-4 py-2.5 text-right">核销总单数</th>
                    <th className="px-4 py-2.5 text-right">平账/闭环数</th>
                    <th className="px-4 py-2.5 text-right">待排查差异数</th>
                    <th className="px-4 py-2.5 text-right">应收净额</th>
                    <th className="px-4 py-2.5 text-right">实收货款净额</th>
                    <th className="px-4 py-2.5 text-left">关账状态</th>
                    <th className="px-4 py-2.5 text-left">关账人 / 时间</th>
                    <th className="px-4 py-2.5 text-left">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodClosingRows.map((pc) => {
                    const isClosed = pc.status === 'CLOSED';
                    return (
                      <tr key={pc.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                          {pc.periodMonth}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {pc.shopId === 'ALL'
                            ? '全渠道合并核算 (ALL)'
                            : shopMap.get(pc.shopId)?.name ?? pc.shopId}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-800">
                          {formatNumber(pc.totalOrders)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#1D2129] font-medium">
                          {formatNumber(pc.matchedCount)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span
                            className={
                              pc.diffCount > 0
                                ? 'font-semibold text-[#CB2634]'
                                : 'text-[#4E5969]'
                            }
                          >
                            {formatNumber(pc.diffCount)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <AmountText cents={pc.totalReceivableCents} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <AmountText cents={pc.totalActualCents} />
                        </td>
                        <td className="px-4 py-3">
                          {isClosed ? (
                            <StatusPill tone="neutral" size="sm" icon={<Lock className="size-3" />}>
                              已关账锁定
                            </StatusPill>
                          ) : (
                            <StatusPill tone="success" size="sm" icon={<Unlock className="size-3" />}>
                              开放核算中
                            </StatusPill>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {isClosed ? (
                            <div>
                              <span className="font-medium text-slate-700">{pc.closedBy}</span>
                              <div className="font-mono text-[11px] text-slate-400">
                                {formatDateTime(pc.closedAt)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-left">
                          {isClosed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                              <Lock className="size-3" />
                              历史不可篡改
                            </span>
                          ) : (
                            <TableActions
                              maxVisible={2}
                              items={[
                                {
                                  key: 'close',
                                  label: '执行月度关账',
                                  tone: 'primary',
                                  onClick: () => setClosingTarget(pc),
                                },
                                {
                                  key: 'inspect-diff',
                                  label: `排查 ${pc.diffCount} 笔差异`,
                                  hidden: pc.diffCount <= 0,
                                  onClick: () => {
                                    setActivePeriod(pc.periodMonth);
                                    setWorkbenchTab('diffs');
                                    setDiffStatusTab('DIFF_PENDING');
                                  },
                                },
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {/* Tab 2：差异排查队列 */}
        <TabsContent value="diffs">
          <ProTable
            tableId="finance-reconciliation-diffs"
            data={filteredDiffRows}
            columns={diffColumns}
            getRowId={(r) => r.id}
            statusTabs={diffStatusTabs}
            activeStatusTab={diffStatusTab}
            onStatusTabChange={(k) => setDiffStatusTab(k as DiffStatusTab)}
            searchPlaceholder="搜索核销单号、销售订单号、平台单号、差异原因或备注..."
            searchValue={searchText}
            onSearchChange={setSearchText}
            filterFields={diffFilterFields}
            filterValues={filters}
            onFilterChange={setFilters}
            onResetFilters={() => {
              setSearchText('');
              setFilters({});
            }}
            pinnedLeft={['reconcileNo']}
            pinnedRight={['actions']}
            csvFileName={`强盛OMS_业财核销与差异队列_${activePeriod}`}
            onRowClick={(row) => openCompareDrawer(row)}
          />
        </TabsContent>

        {/* Tab 3：账期与容差规则配置 */}
        <TabsContent value="rules" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader
                bordered
                title="自动核销容差与匹配口径"
                description="保存后即时写入全局 SystemSettings，立即作用于下一次「一键运行自动核销引擎」"
              />
              <CardContent className="pt-4 space-y-4">
                <FinanceFormField
                  label="自动核销平账容差阈值（元）"
                  required
                  hint={`当前生效阈值：${formatCents(
                    omsState.ops.settings.reconcileToleranceCents,
                  )}（即 ${omsState.ops.settings.reconcileToleranceCents} 分）。当 |实收货款净额 - 应收净额| ≤ 容差时自动置为 MATCHED。`}
                >
                  <div className="flex items-center gap-2">
                    <Input
                      inputSize="sm"
                      type="number"
                      step="0.01"
                      min="0"
                      value={toleranceYuanInput}
                      onChange={(e) => setToleranceYuanInput(e.target.value)}
                      className="max-w-[180px] text-right font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">元</span>
                    <Button size="sm" variant="primary" onClick={handleSaveTolerance}>
                      <Save className="size-3.5" />
                      保存容差配置
                    </Button>
                  </div>
                </FinanceFormField>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '严苛零容差 ¥0.00', value: '0.00' },
                    { label: '分级尾差 ¥0.10', value: '0.10' },
                    { label: '小额容差 ¥1.00', value: '1.00' },
                    { label: '运费差容忍 ¥10.00', value: '10.00' },
                  ].map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setToleranceYuanInput(preset.value)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-[#93B8FF] hover:bg-[#EEF4FF] hover:text-[#0E52DB]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs space-y-1.5 text-slate-600">
                  <div className="font-semibold text-slate-800">核心自动核销引擎口径</div>
                  <div>1. 勾稽主键：<span className="font-mono text-[#1664FF]">(shopId, platformOrderNo)</span></div>
                  <div>2. 净应收口径：<span className="font-mono">ΣAR.totalAmountCents - ΣAP_REFUND.totalAmountCents</span></div>
                  <div>3. 净实收口径：<span className="font-mono">ΣGOODS_RECEIPT + ΣGOODS_REFUND</span>（独立拆分佣金与费用）</div>
                  <div>4. 费用回写：平台佣金、达人分佣与营销费按子SKU应收额占比整数分摊（末行尾差兜底）</div>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader
                bordered
                title="各店铺协议佣金基准（佣金超扣归因基准）"
                description="自动核销引擎比对实扣佣金与协议扣点偏差，超过 max(¥0.50, 0.2%) 时自动归因为 COMMISSION_MISMATCH"
              />
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2 text-left">店铺编码 / 名称</th>
                      <th className="px-4 py-2 text-left">渠道平台</th>
                      <th className="px-4 py-2 text-right">协议扣点</th>
                      <th className="px-4 py-2 text-left">默认结算资金户</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {omsState.master.shops.map((shop) => {
                      const pMeta = PLATFORM_FINANCE_META[shop.platform];
                      return (
                        <tr key={shop.id}>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-800">{shop.name}</div>
                            <div className="font-mono text-[11px] text-slate-400">{shop.code}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusPill tone={pMeta.tone} size="sm">
                              {pMeta.label}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatBasisPoints(shop.commissionRateBP)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">{pMeta.defaultAccount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* 月度关账二次确认弹窗 */}
      <Dialog
        open={Boolean(closingTarget)}
        onOpenChange={(open) => {
          if (!open) setClosingTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>确认执行月度关账锁定</DialogTitle>
            <DialogDescription>
              账期 <span className="font-mono font-semibold">{closingTarget?.periodMonth}</span>{' '}
              关账后将永久锁定该期所有应收/应退单与核销记录，不可再修改账期或调账。
            </DialogDescription>
          </DialogHeader>
          {closingTarget && (
            <DialogBody className="space-y-3.5">
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-400">账期总核销单</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                    {formatNumber(closingTarget.totalOrders)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-400">已平账/闭环</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">
                    {formatNumber(closingTarget.matchedCount)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-400">未排查差异数</div>
                  <div
                    className={cn(
                      'mt-1 text-lg font-semibold tabular-nums',
                      closingTarget.diffCount > 0 ? 'text-rose-600' : 'text-emerald-700',
                    )}
                  >
                    {formatNumber(closingTarget.diffCount)}
                  </div>
                </div>
              </div>

              {closingTarget.diffCount > 0 ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-semibold">
                      关账前拦截预警：尚有 {closingTarget.diffCount} 笔未处理差异
                    </div>
                    <div className="mt-0.5 leading-5">
                      强盛财务引擎要求全部 <code className="font-mono">DIFF_PENDING</code>{' '}
                      核销差异完成调账后才允许月度关账。您也可以点击「确认执行」体验引擎防错拦截。
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <div>
                    <div className="font-semibold">账期平账校验 100% 通过</div>
                    <div className="mt-0.5">
                      该账期无待处理差异，点击确认后将把全部应收/应退单与核销记录置为{' '}
                      <code className="font-mono">closed: true</code>。
                    </div>
                  </div>
                </div>
              )}
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setClosingTarget(null)}>
              取消
            </Button>
            {closingTarget && closingTarget.diffCount > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setClosingTarget(null);
                  setWorkbenchTab('diffs');
                  setDiffStatusTab('DIFF_PENDING');
                }}
              >
                先去排查差异
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={handleExecuteClosePeriod}>
              <Lock className="size-3.5" />
              确认执行月度关账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 820px 左右对照排查与财务调账核销抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedRec)}
        onOpenChange={(open) => {
          if (!open) setInspectedRecId(null);
        }}
        size="lg"
        title="业财左右对照排查与财务调账"
        docNo={inspectedRec?.reconcileNo}
        status={
          inspectedRec && (
            <StatusPill
              tone={RECONCILIATION_STATUS_META[inspectedRec.status].tone}
              dot
              size="sm"
            >
              {RECONCILIATION_STATUS_META[inspectedRec.status].label}
            </StatusPill>
          )
        }
      >
        {inspectedRec && inspectedCompare && (
          <div className="space-y-4">
            {/* 顶部订单联查与差异归因诊断条 */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-slate-500">关联销售单：</span>
                <DocLink
                  docNo={inspectedRec.orderNo}
                  docType="SALES_ORDER"
                  docId={inspectedRec.orderId}
                />
                <span className="text-slate-300">|</span>
                <span className="font-mono text-slate-600">{inspectedRec.platformOrderNo}</span>
                <span className="text-slate-300">|</span>
                <span className="text-slate-700 font-medium">
                  {inspectedCompare.shop?.name ?? inspectedRec.shopId}
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                账期 {inspectedRec.periodMonth} · {formatDateTime(inspectedRec.reconciledAt)}
              </span>
            </div>

            {inspectedRec.diffCategory && (
              <div className="rounded-xl border border-amber-200/90 bg-amber-50/60 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusPill tone={DIFF_CATEGORY_META[inspectedRec.diffCategory].tone} dot>
                      {DIFF_CATEGORY_META[inspectedRec.diffCategory].label}
                    </StatusPill>
                    <span className="font-mono text-[11px] text-slate-500">
                      {inspectedRec.diffCategory}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-rose-600">
                    差额 {formatCents(inspectedRec.diffCents, { showPlus: true })}
                  </span>
                </div>
                <p className="mt-2 leading-5 text-slate-700">
                  {DIFF_CATEGORY_META[inspectedRec.diffCategory].description}
                </p>
                <p className="mt-1 text-[11px] text-amber-800">
                  建议动作：{DIFF_CATEGORY_META[inspectedRec.diffCategory].suggestedAction}
                </p>
              </div>
            )}

            {/* 核心左右对照双栏：OMS应收应退单 vs 平台实收/扣费流水 */}
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {/* 左栏：OMS 应收/应退单 */}
              <FinanceSection
                title={`左轨 · OMS 应收/应退单 (${inspectedCompare.bills.length})`}
                extra={
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                    净应收 {formatCents(inspectedRec.expectedNetCents)}
                  </span>
                }
              >
                {inspectedCompare.bills.length === 0 ? (
                  <p className="text-xs text-slate-400">无关联应收单</p>
                ) : (
                  <div className="space-y-2.5">
                    {inspectedCompare.bills.map((b) => {
                      const signed =
                        b.direction === 'AP_REFUND'
                          ? -Math.abs(b.totalAmountCents)
                          : b.totalAmountCents;
                      return (
                        <div
                          key={b.id}
                          className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <DocLink
                                docNo={b.billNo}
                                docType="RECEIVABLE_BILL"
                                docId={b.id}
                                size="xs"
                              />
                              <StatusPill
                                tone={b.direction === 'AR' ? 'info' : 'danger'}
                                size="sm"
                              >
                                {b.direction === 'AR' ? '应收 AR' : '应退 AP'}
                              </StatusPill>
                            </div>
                            <AmountText cents={signed} showPlus className="font-semibold" />
                          </div>
                          <div className="space-y-1 border-t border-slate-200/60 pt-1.5">
                            {b.skuDetails.map((d, idx) => (
                              <div
                                key={`${d.baseMaterialCode}-${idx}`}
                                className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums"
                              >
                                <span className="font-mono truncate max-w-[160px]">
                                  {d.baseMaterialCode} ×{d.qty}
                                </span>
                                <span>
                                  {formatCents(d.receivableCents)}
                                  {d.apportionedFeeCents > 0 && (
                                    <span className="ml-1.5 text-rose-500">
                                      (费-{formatCents(d.apportionedFeeCents, { withSymbol: false })})
                                    </span>
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </FinanceSection>

              {/* 右栏：平台实收/扣费流水 */}
              <FinanceSection
                title={`右轨 · 平台实收与扣费流水 (${inspectedCompare.statements.length})`}
                extra={
                  <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
                    货款实收 {formatCents(inspectedRec.actualGoodsNetCents)}
                  </span>
                }
              >
                {inspectedCompare.statements.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50/50 p-3 text-center text-xs text-amber-800 space-y-2">
                    <div>暂未匹配到任何平台货款实收流水（MISSING_STATEMENT）</div>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        setInspectedRecId(null);
                        navigate('/finance/platform-bills');
                      }}
                    >
                      前往平台账单页补导流水
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {inspectedCompare.statements.map((st) => {
                      const cMeta = STATEMENT_CATEGORY_META[st.billCategory];
                      return (
                        <div
                          key={st.id}
                          className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-medium text-slate-700">
                                {st.statementNo}
                              </span>
                              <StatusPill tone={cMeta.tone} size="sm">
                                {cMeta.shortLabel}
                              </StatusPill>
                            </div>
                            <AmountText
                              cents={st.amountCents}
                              showPlus
                              positiveEmerald
                              className="font-semibold"
                            />
                          </div>
                          {st.remark && (
                            <div className="mt-1 text-[11px] text-slate-500">{st.remark}</div>
                          )}
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between rounded-lg bg-slate-100/80 px-2.5 py-1.5 text-[11px] tabular-nums text-slate-600">
                      <span>同期平台费用/佣金扣费合计</span>
                      <span className="font-semibold text-rose-600">
                        -{formatCents(inspectedRec.totalFeeCents)}
                      </span>
                    </div>
                  </div>
                )}
              </FinanceSection>
            </div>

            {/* 核销等式汇总条 */}
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200/90 bg-slate-900 px-4 py-3 text-xs text-slate-100 sm:grid-cols-3">
              <div>
                <div className="text-[11px] text-slate-400">实收货款净额</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                  {formatCents(inspectedRec.actualGoodsNetCents)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">减去：OMS应收净额</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                  {formatCents(inspectedRec.expectedNetCents)}
                </div>
              </div>
              <div className="sm:text-right">
                <div className="text-[11px] text-slate-400">核销差额 (实收 - 应收)</div>
                <div
                  className={cn(
                    'mt-0.5 font-mono text-base font-bold tabular-nums',
                    inspectedRec.diffCents === 0
                      ? 'text-emerald-400'
                      : inspectedRec.diffCents < 0
                        ? 'text-rose-400'
                        : 'text-amber-300',
                  )}
                >
                  {formatCents(inspectedRec.diffCents, { showPlus: true })}
                </div>
              </div>
            </div>

            {/* 财务调账核销 / 挂账操作面板 */}
            {inspectedRec.closed ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                <Lock className="size-4 text-slate-500" />
                <span>
                  该核销单所属账期 <strong>{inspectedRec.periodMonth}</strong> 已月度关账锁定，禁止再行调账修改。
                </span>
              </div>
            ) : inspectedRec.status === 'DIFF_PENDING' ? (
              <FinanceSection title="执行财务调账核销 / 挂账闭环">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setResolveMode('ADJUST_CLOSE')}
                      className={cn(
                        'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                        resolveMode === 'ADJUST_CLOSE'
                          ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      财务调账核销（直接平账闭环）
                    </button>
                    <button
                      type="button"
                      onClick={() => setResolveMode('SUSPEND_ACCRUAL')}
                      className={cn(
                        'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                        resolveMode === 'SUSPEND_ACCRUAL'
                          ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      财务挂账（转其他应收/待冲抵闭环）
                    </button>
                  </div>

                  {inspectedRec.diffCategory && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">快捷调账说明：</span>
                      {RESOLVE_PRESET_TEMPLATES[inspectedRec.diffCategory].map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => setResolveNote(tpl.note)}
                          className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-600 hover:border-[#93B8FF] hover:bg-[#EEF4FF] hover:text-[#0E52DB]"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <FinanceFormField label="财务调账/挂账凭证说明" required>
                    <Textarea
                      rows={3}
                      value={resolveNote}
                      onChange={(e) => setResolveNote(e.target.value)}
                      placeholder="请填写财务调账科目、申诉单号或挂账冲抵依据..."
                    />
                  </FinanceFormField>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setInspectedRecId(null)}
                    >
                      暂不处理
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handleSubmitManualResolve}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {resolveMode === 'SUSPEND_ACCRUAL'
                        ? '确认财务挂账并核销'
                        : '确认调账核销闭环'}
                    </Button>
                  </div>
                </div>
              </FinanceSection>
            ) : (
              <FinanceSection title="核销闭环说明">
                <div className="text-xs leading-5 text-slate-600">
                  {inspectedRec.resolveNote ?? '自动核销引擎已精准匹配平账（diffCents = 0）。'}
                </div>
              </FinanceSection>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
