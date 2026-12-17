import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowRight,
  CalendarRange,
  Check,
  Download,
  Edit3,
  History,
  Layers,
  Play,
  RefreshCw,
  Store,
  TrendingDown,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailDrawer,
  EmptyState,
  Input,
  KpiCard,
  SearchInput,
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
import { cn } from '@/lib/cn';
import { exportToCsv } from '@/lib/csvExport';
import { formatBasisPoints, formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AllocationWeekCode, StoreDemandPlan } from '@/types';
import {
  getCategoryName,
  getMaterialMeta,
  getWarehouseShortName,
  STORE_GROUP_LABELS,
  STORE_WAREHOUSE_COLUMNS,
  useAllocationDispatch,
} from './allocationUtils';

type DemandViewMode = 'monthly' | 'weekly' | 'store_group';

interface DemandEditTrace {
  id: string;
  demandPlanId: string;
  baseMaterialCode: string;
  storeName: string;
  weekCode: AllocationWeekCode;
  isPastWeek: boolean;
  oldQty: number;
  newQty: number;
  oldMonthly: number;
  newMonthly: number;
  oldW5Deducted: number;
  newW5Deducted: number;
  updatedAt: string;
}

const WEEK_CODES: AllocationWeekCode[] = ['W1', 'W2', 'W3', 'W4', 'W5'];

export function AllocationDemandPage() {
  const navigate = useNavigate();
  const dispatchWithToast = useAllocationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const demandPlans = useOmsStore((s) => s.allocation.demandPlans);
  const distributionRatios = useOmsStore((s) => s.allocation.distributionRatios);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const categories = useOmsStore((s) => s.product.categories);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);

  const [viewMode, setViewMode] = useState<DemandViewMode>('weekly');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [storeFilter, setStoreFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState<string>('');
  const [chartSkuFilter, setChartSkuFilter] = useState<string>('ALL');
  const [lastBatchRunAt, setLastBatchRunAt] = useState<string>('2026-12-16 08:00');
  const [editTraces, setEditTraces] = useState<DemandEditTrace[]>([]);

  // 单元格内联编辑状态
  const [editingCell, setEditingCell] = useState<{
    planId: string;
    weekCode: AllocationWeekCode;
    value: string;
  } | null>(null);

  // 详情抽屉
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<string>('formula');

  const selectedPlan = useMemo(
    () => demandPlans.find((d) => d.id === selectedPlanId) ?? null,
    [demandPlans, selectedPlanId],
  );

  // 涉及品类列表
  const availableCategories = useMemo(() => {
    const catIds = new Set<string>();
    demandPlans.forEach((p) => {
      const m = getMaterialMeta(baseMaterials, p.baseMaterialCode);
      if (m?.categoryId) catIds.add(m.categoryId);
    });
    return categories.filter((c) => catIds.has(c.id));
  }, [demandPlans, baseMaterials, categories]);

  // 涉及SKU列表
  const availableSkus = useMemo(() => {
    const codes = Array.from(new Set(demandPlans.map((d) => d.baseMaterialCode)));
    return codes.map((code) => ({
      code,
      name: getMaterialMeta(baseMaterials, code)?.name ?? code,
    }));
  }, [demandPlans, baseMaterials]);

  // 筛选后的计划列表
  const filteredPlans = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return demandPlans.filter((plan) => {
      const mat = getMaterialMeta(baseMaterials, plan.baseMaterialCode);
      if (categoryFilter !== 'ALL' && mat?.categoryId !== categoryFilter) return false;
      if (storeFilter !== 'ALL' && plan.storeWarehouseId !== storeFilter) return false;
      if (q) {
        const hay = `${plan.baseMaterialCode} ${mat?.name ?? ''} ${plan.storeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [demandPlans, baseMaterials, categoryFilter, storeFilter, keyword]);

  // 顶部KPI统计
  const kpis = useMemo(() => {
    let totalMonthlyEffective = 0;
    let totalPastPlanned = 0;
    let totalPastPgi = 0;
    let totalDeductedOverflow = 0;
    let totalFutureEffective = 0;
    const skuSet = new Set<string>();

    for (const p of filteredPlans) {
      skuSet.add(p.baseMaterialCode);
      totalMonthlyEffective += p.monthlyDemandQty;
      for (const w of p.weeks) {
        if (w.isPastWeek) {
          totalPastPlanned += w.plannedQty;
          totalPastPgi += w.actualPgiQty ?? w.plannedQty;
        } else {
          totalFutureEffective += w.effectiveQty;
          totalDeductedOverflow += w.deductedOverflowQty ?? 0;
        }
      }
    }

    return {
      skuCount: skuSet.size,
      planCount: filteredPlans.length,
      totalMonthlyEffective,
      totalPastPlanned,
      totalPastPgi,
      pastOverflowDelta: totalPastPgi - totalPastPlanned,
      totalDeductedOverflow,
      totalFutureEffective,
    };
  }, [filteredPlans]);

  // Recharts 周需求与PGI对比曲线数据
  const weeklyChartData = useMemo(() => {
    const targetPlans =
      chartSkuFilter === 'ALL'
        ? filteredPlans
        : filteredPlans.filter((p) => p.baseMaterialCode === chartSkuFilter);

    return WEEK_CODES.map((wc) => {
      let plannedQty = 0;
      let effectiveQty = 0;
      let deductedQty = 0;
      let pgiSum = 0;
      let hasPast = false;

      for (const plan of targetPlans) {
        const w = plan.weeks.find((item) => item.weekCode === wc);
        if (!w) continue;
        plannedQty += w.plannedQty;
        effectiveQty += w.effectiveQty;
        deductedQty += w.deductedOverflowQty ?? 0;
        if (w.isPastWeek && typeof w.actualPgiQty === 'number') {
          hasPast = true;
          pgiSum += w.actualPgiQty;
        }
      }

      return {
        weekCode: wc,
        weekLabel: hasPast ? `${wc} (过去周·PGI)` : `${wc} (预测周)`,
        plannedQty,
        effectiveQty,
        deductedQty,
        actualPgiQty: hasPast ? pgiSum : null,
      };
    });
  }, [filteredPlans, chartSkuFilter]);

  // 视图1：月度总览按 SKU 聚合
  const monthlySkuRows = useMemo(() => {
    const map = new Map<
      string,
      {
        baseMaterialCode: string;
        materialName: string;
        categoryName: string;
        month: string;
        plans: StoreDemandPlan[];
        monthlyEffectiveTotal: number;
        pastPlannedTotal: number;
        pastPgiTotal: number;
        deductedTotal: number;
        futureEffectiveTotal: number;
        byStore: Record<string, { monthly: number; future: number; ratioBP: number }>;
      }
    >();

    for (const plan of filteredPlans) {
      const mat = getMaterialMeta(baseMaterials, plan.baseMaterialCode);
      const ratioRec = distributionRatios.find(
        (r) => r.month === plan.month && r.baseMaterialCode === plan.baseMaterialCode,
      );
      let row = map.get(plan.baseMaterialCode);
      if (!row) {
        row = {
          baseMaterialCode: plan.baseMaterialCode,
          materialName: mat?.name ?? plan.baseMaterialCode,
          categoryName: getCategoryName(categories, mat?.categoryId),
          month: plan.month,
          plans: [],
          monthlyEffectiveTotal: 0,
          pastPlannedTotal: 0,
          pastPgiTotal: 0,
          deductedTotal: 0,
          futureEffectiveTotal: 0,
          byStore: {},
        };
        map.set(plan.baseMaterialCode, row);
      }

      row.plans.push(plan);
      row.monthlyEffectiveTotal += plan.monthlyDemandQty;
      let storeFuture = 0;
      for (const w of plan.weeks) {
        if (w.isPastWeek) {
          row.pastPlannedTotal += w.plannedQty;
          row.pastPgiTotal += w.actualPgiQty ?? w.plannedQty;
        } else {
          row.futureEffectiveTotal += w.effectiveQty;
          row.deductedTotal += w.deductedOverflowQty ?? 0;
          storeFuture += w.effectiveQty;
        }
      }

      const ratioBP =
        ratioRec?.storeRatios.find((s) => s.storeWarehouseId === plan.storeWarehouseId)
          ?.manualRatioBP ?? 0;
      row.byStore[plan.storeWarehouseId] = {
        monthly: plan.monthlyDemandQty,
        future: storeFuture,
        ratioBP,
      };
    }

    return Array.from(map.values());
  }, [filteredPlans, baseMaterials, categories, distributionRatios]);

  // 触发每周需求跑批
  const handleRunWeeklyBatch = () => {
    let processedCount = 0;
    let totalDeducted = 0;

    for (const plan of demandPlans) {
      if (plan.locked) continue;
      const w1 = plan.weeks.find((w) => w.weekCode === 'W1');
      if (!w1) continue;
      const res = dispatchWithToast<StoreDemandPlan>(
        {
          type: 'ALLOCATION_UPDATE_DEMAND_WEEK',
          demandPlanId: plan.id,
          weekCode: 'W1',
          plannedQty: w1.isPastWeek ? (w1.actualPgiQty ?? w1.plannedQty) : w1.plannedQty,
          operator: '需求计划跑批引擎',
        },
        { silentSuccess: true },
      );
      if (res.ok && res.data) {
        processedCount += 1;
        totalDeducted += res.data.weeks.reduce((s, w) => s + (w.deductedOverflowQty ?? 0), 0);
      }
    }

    const nowLabel = formatDateTime(new Date().toISOString());
    setLastBatchRunAt(nowLabel);
    pushToast({
      tone: 'success',
      title: '每周需求滚动跑批完成',
      description: `已重算 ${processedCount} 条门店 W1~W5 周节奏计划，累计执行过去周 PGI 超额自 W5 向前倒扣 ${totalDeducted} 件`,
    });
  };

  // 提交单元格内联修正
  const commitCellEdit = () => {
    if (!editingCell) return;
    const plan = demandPlans.find((d) => d.id === editingCell.planId);
    if (!plan) {
      setEditingCell(null);
      return;
    }

    const parsed = Number(editingCell.value);
    if (!Number.isInteger(parsed) || parsed < 0) {
      pushToast({
        tone: 'error',
        title: '周需求数量校验失败',
        description: '请输入非负整数（如 0、6、12）',
      });
      return;
    }

    const oldWeek = plan.weeks.find((w) => w.weekCode === editingCell.weekCode);
    const oldQty = oldWeek
      ? oldWeek.isPastWeek
        ? (oldWeek.actualPgiQty ?? oldWeek.plannedQty)
        : oldWeek.plannedQty
      : 0;
    const oldMonthly = plan.monthlyDemandQty;
    const oldW5Deducted = plan.weeks.reduce((s, w) => s + (w.deductedOverflowQty ?? 0), 0);

    const res = dispatchWithToast<StoreDemandPlan>(
      {
        type: 'ALLOCATION_UPDATE_DEMAND_WEEK',
        demandPlanId: plan.id,
        weekCode: editingCell.weekCode,
        plannedQty: parsed,
        operator: '赵海峰',
      },
      { successTitle: '周需求已人工修正并重算倒扣' },
    );

    if (res.ok && res.data) {
      const updated = res.data;
      const newW5Deducted = updated.weeks.reduce((s, w) => s + (w.deductedOverflowQty ?? 0), 0);
      setEditTraces((prev) => [
        {
          id: `trace-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          demandPlanId: plan.id,
          baseMaterialCode: plan.baseMaterialCode,
          storeName: getWarehouseShortName(physicalWarehouses, plan.storeWarehouseId),
          weekCode: editingCell.weekCode,
          isPastWeek: Boolean(oldWeek?.isPastWeek),
          oldQty,
          newQty: parsed,
          oldMonthly,
          newMonthly: updated.monthlyDemandQty,
          oldW5Deducted,
          newW5Deducted,
          updatedAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setEditingCell(null);
    }
  };

  // 导出CSV
  const handleExportCsv = () => {
    exportToCsv('强盛OMS_门店调补货Demand需求五周节奏表', filteredPlans, [
      { header: '月份', accessor: (r) => r.month },
      { header: '基础物料编码', accessor: (r) => r.baseMaterialCode },
      { header: '物料名称', accessor: (r) => getMaterialMeta(baseMaterials, r.baseMaterialCode)?.name ?? '' },
      { header: '门店组', accessor: (r) => STORE_GROUP_LABELS[r.storeGroup] },
      { header: '体验店名称', accessor: (r) => r.storeName },
      { header: '生效月需求', accessor: (r) => r.monthlyDemandQty },
      ...WEEK_CODES.map((wc) => ({
        header: `${wc}生效量(计划/PGI/倒扣)`,
        accessor: (r: StoreDemandPlan) => {
          const w = r.weeks.find((x) => x.weekCode === wc);
          if (!w) return '';
          if (w.isPastWeek) return `${w.effectiveQty}(计划${w.plannedQty}/PGI${w.actualPgiQty ?? 0})`;
          return w.deductedOverflowQty
            ? `${w.effectiveQty}(计划${w.plannedQty}/倒扣-${w.deductedOverflowQty})`
            : `${w.effectiveQty}`;
        },
      })),
    ]);
    pushToast({ tone: 'success', title: 'CSV导出完成', description: `已导出 ${filteredPlans.length} 条门店周需求计划` });
  };

  // 选中抽屉的二次拆分明细
  const selectedPlanRatio = useMemo(() => {
    if (!selectedPlan) return null;
    return (
      distributionRatios.find(
        (r) => r.month === selectedPlan.month && r.baseMaterialCode === selectedPlan.baseMaterialCode,
      ) ?? null
    );
  }, [selectedPlan, distributionRatios]);

  const selectedPlanGroupTotal = useMemo(() => {
    if (!selectedPlan) return 0;
    return demandPlans
      .filter(
        (d) =>
          d.month === selectedPlan.month &&
          d.baseMaterialCode === selectedPlan.baseMaterialCode &&
          d.storeGroup === selectedPlan.storeGroup,
      )
      .reduce((s, d) => s + d.monthlyDemandQty, 0);
  }, [selectedPlan, demandPlans]);

  const selectedPlanChartData = useMemo(() => {
    if (!selectedPlan) return [];
    return selectedPlan.weeks.map((w) => ({
      weekCode: w.weekCode,
      plannedQty: w.plannedQty,
      effectiveQty: w.effectiveQty,
      deductedQty: w.deductedOverflowQty ?? 0,
      actualPgiQty: w.isPastWeek ? (w.actualPgiQty ?? w.plannedQty) : null,
    }));
  }, [selectedPlan]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="门店调补货需求看板（Demand）"
        meta={
          <>
            <span>当前计划月份：2026-12</span>
            <span>·</span>
            <span className="font-mono tabular-nums">最近需求跑批：{lastBatchRunAt}</span>
            <span>·</span>
            <span>单元格支持点击内联修正并实时触发末周倒扣重算</span>
          </>
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download />
              导出CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleRunWeeklyBatch}>
              <Play />
              触发每周需求跑批
            </Button>
            <Button variant="primary" size="sm" onClick={() => navigate('/allocation/engine')}>
              <span>流转总量与FEFO引擎</span>
              <ArrowRight />
            </Button>
          </>
        }
      />

      {/* KPI汇总行 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="生效月度总需求"
          value={`${formatNumber(kpis.totalMonthlyEffective)} 件`}
          subtext={`覆盖 ${kpis.skuCount} 款3C物料 · ${kpis.planCount} 条门店计划`}
          icon={<CalendarRange />}
          tone="special"
        />
        <KpiCard
          label="过去周(W1~W2) PGI实绩"
          value={`${formatNumber(kpis.totalPastPgi)} 件`}
          subtext={`原计划 ${formatNumber(kpis.totalPastPlanned)} 件 · 净超额 ${
            kpis.pastOverflowDelta >= 0 ? `+${kpis.pastOverflowDelta}` : kpis.pastOverflowDelta
          } 件`}
          icon={<RefreshCw />}
          tone={kpis.pastOverflowDelta > 0 ? 'warning' : 'info'}
        />
        <KpiCard
          label="超额自W5向前累计倒扣"
          value={`${formatNumber(kpis.totalDeductedOverflow)} 件`}
          subtext="自动平抑超发透支，防止门店月底库存积压"
          icon={<TrendingDown />}
          tone={kpis.totalDeductedOverflow > 0 ? 'danger' : 'success'}
        />
        <KpiCard
          label="未来周(W3~W5)待调拨需求"
          value={`${formatNumber(kpis.totalFutureEffective)} 件`}
          subtext={`人工修正留痕 ${editTraces.length} 次 · 实时直驱总量算法`}
          icon={<Store />}
          tone="success"
        />
      </div>

      {/* Recharts SKU周需求与PGI对比曲线 */}
      <Card>
        <CardHeader
          title="SKU 五周需求节奏与 PGI 实绩回填对比曲线"
          description="直观对比 W1~W2 过去周实际出库(PGI)与原计划偏差，以及 W5→W4 末周倒扣后的真实生效需求"
          bordered
          extra={
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">曲线维度：</span>
              <Select value={chartSkuFilter} onValueChange={setChartSkuFilter}>
                <SelectTrigger size="sm" className="w-[210px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">全部筛选SKU汇总</SelectItem>
                  {availableSkus.map((s) => (
                    <SelectItem key={s.code} value={s.code}>
                      {s.code} · {s.name.slice(0, 12)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        />
        <CardContent className="pt-4">
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weeklyChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="weekLabel"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  unit="件"
                />
                <RechartsTooltip
                  contentStyle={{
                    borderRadius: 10,
                    borderColor: '#e2e8f0',
                    fontSize: 12,
                    boxShadow: '0 8px 20px -4px rgb(15 23 42 / 0.1)',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="plannedQty"
                  name="原周计划量"
                  fill="#cbd5e1"
                  radius={[4, 4, 0, 0]}
                  barSize={24}
                />
                <Bar
                  dataKey="effectiveQty"
                  name="生效周需求"
                  fill="#4f46e5"
                  radius={[4, 4, 0, 0]}
                  barSize={24}
                />
                <Bar
                  dataKey="deductedQty"
                  name="超额倒扣量(W5起)"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                  barSize={18}
                />
                <Line
                  type="monotone"
                  dataKey="actualPgiQty"
                  name="过去周PGI实绩"
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 5, fill: '#059669', strokeWidth: 2, stroke: '#ffffff' }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* 三层视图切换 + 筛选栏 + 主工作区 */}
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-200/80 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            value={viewMode}
            onValueChange={(v) => setViewMode(v as DemandViewMode)}
          >
            <TabsList variant="pills">
              <TabsTrigger value="monthly">月度总览</TabsTrigger>
              <TabsTrigger value="weekly" badge={filteredPlans.length}>
                W1~W5 五周滚动节奏表
              </TabsTrigger>
              <TabsTrigger value="store_group">门店组二次拆分视图</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              inputSize="sm"
              wrapperClassName="w-[220px]"
              placeholder="搜索物料编码/名称/门店"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger size="sm" className="w-[152px]">
                <SelectValue placeholder="品类筛选" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">全部3C品类</SelectItem>
                {availableCategories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={storeFilter} onValueChange={setStoreFilter}>
              <SelectTrigger size="sm" className="w-[152px]">
                <SelectValue placeholder="体验店筛选" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">不限体验店</SelectItem>
                {STORE_WAREHOUSE_COLUMNS.map((st) => (
                  <SelectItem key={st.id} value={st.id}>
                    {st.shortName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(categoryFilter !== 'ALL' || storeFilter !== 'ALL' || keyword) && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setCategoryFilter('ALL');
                  setStoreFilter('ALL');
                  setKeyword('');
                }}
              >
                重置
              </Button>
            )}
          </div>
        </div>

        {/* 视图 1：月度总览 */}
        {viewMode === 'monthly' && (
          <div className="overflow-x-auto">
            {monthlySkuRows.length === 0 ? (
              <EmptyState compact title="暂无匹配的需求计划" description="请调整品类或门店筛选条件" />
            ) : (
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-xs font-medium text-slate-500">
                    <th className="px-4 py-2.5">计划月 / 基础物料</th>
                    <th className="px-3 py-2.5">品类</th>
                    <th className="px-3 py-2.5 text-right">上海静安店</th>
                    <th className="px-3 py-2.5 text-right">北京三里屯店</th>
                    <th className="px-3 py-2.5 text-right">深圳万象城店</th>
                    <th className="px-3 py-2.5 text-right">过去周PGI</th>
                    <th className="px-3 py-2.5 text-right">末周倒扣</th>
                    <th className="px-3 py-2.5 text-right">月生效合计</th>
                    <th className="px-4 py-2.5 text-left">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlySkuRows.map((row) => (
                    <tr
                      key={row.baseMaterialCode}
                      className="cursor-pointer transition-colors hover:bg-slate-50/80"
                      onClick={() => {
                        if (row.plans[0]) {
                          setSelectedPlanId(row.plans[0].id);
                          setDrawerTab('formula');
                        }
                      }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                            {row.month}
                          </span>
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {row.baseMaterialCode}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{row.materialName}</div>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">{row.categoryName}</td>
                      {STORE_WAREHOUSE_COLUMNS.map((st) => {
                        const cell = row.byStore[st.id];
                        return (
                          <td key={st.id} className="px-3 py-3 text-right tabular-nums">
                            {cell ? (
                              <div>
                                <div className="font-medium text-slate-900">{formatNumber(cell.monthly)} 件</div>
                                <div className="text-[11px] text-slate-400">
                                  占比 {formatBasisPoints(cell.ratioBP)} · 未来 {cell.future}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-medium text-[#1D2129]">{formatNumber(row.pastPgiTotal)}</div>
                        <div className="text-[11px] text-[#86909C]">计划 {row.pastPlannedTotal}</div>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {row.deductedTotal > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-[#E5E8EF] bg-[#F7F9FC] px-2 py-0.5 text-xs font-medium text-[#4E5969]">
                            -{row.deductedTotal}
                          </span>
                        ) : (
                          <span className="text-[#86909C]">0</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-semibold text-[#1664FF]">
                        {formatNumber(row.monthlyEffectiveTotal)} 件
                      </td>
                      <td className="px-4 py-3 text-left">
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            setChartSkuFilter(row.baseMaterialCode);
                            setViewMode('weekly');
                          }}
                        >
                          看五周节奏
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* 视图 2：W1~W5 五周滚动节奏表（支持内联人工修正） */}
        {viewMode === 'weekly' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#EEF4FF] px-4 py-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-500" />
                  <span>W1/W2 为过去周（自动回填实际 PGI 出库）</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-amber-500" />
                  <span>过去周超额 Δ = PGI - 原计划，自动自 W5 向前倒扣至 0</span>
                </span>
              </div>
              <span className="text-[11px] text-[#1664FF] font-medium">
                提示：点击任意周次单元格即可内联修改数字，保存后实时触发倒扣重算
              </span>
            </div>

            <div className="overflow-x-auto">
              {filteredPlans.length === 0 ? (
                <EmptyState compact title="暂无匹配计划" description="请清除筛选条件后重试" />
              ) : (
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-xs font-medium text-slate-500">
                      <th className="px-4 py-2.5 min-w-[190px]">SKU / 体验店</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">W1 (过去周·PGI)</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">W2 (过去周·PGI)</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">W3 (本周预测)</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">W4 (预测周)</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">W5 (末周·倒扣锚)</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">月生效总计</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">未来待补</th>
                      <th className="px-4 py-2.5 text-right whitespace-nowrap">明细</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPlans.map((plan) => {
                      const mat = getMaterialMeta(baseMaterials, plan.baseMaterialCode);
                      const futureSum = plan.weeks
                        .filter((w) => !w.isPastWeek)
                        .reduce((s, w) => s + w.effectiveQty, 0);
                      const totalOverflow = plan.weeks.reduce(
                        (s, w) =>
                          s +
                          (w.isPastWeek && typeof w.actualPgiQty === 'number'
                            ? w.actualPgiQty - w.plannedQty
                            : 0),
                        0,
                      );
                      const hasTrace = editTraces.some((t) => t.demandPlanId === plan.id);

                      return (
                        <tr
                          key={plan.id}
                          className="group transition-colors hover:bg-slate-50/80"
                        >
                          <td
                            className="cursor-pointer px-4 py-3"
                            onClick={() => {
                              setSelectedPlanId(plan.id);
                              setDrawerTab('formula');
                            }}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-[#1664FF] group-hover:underline">
                                {plan.baseMaterialCode}
                              </span>
                              {hasTrace && (
                                <span className="rounded bg-[#EEF4FF] px-1 py-0.5 text-[11.5px] font-medium text-[#1664FF] ring-1 ring-inset ring-[#BFD5FF]">
                                  已人工修正
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-slate-700">
                              {getWarehouseShortName(physicalWarehouses, plan.storeWarehouseId)}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                              {mat?.name ?? plan.baseMaterialCode}
                              {totalOverflow > 0 && (
                                <span className="ml-1.5 font-medium text-[#CB2634]">
                                  · 超额+{totalOverflow}
                                </span>
                              )}
                            </div>
                          </td>

                          {WEEK_CODES.map((wc) => {
                            const week = plan.weeks.find((w) => w.weekCode === wc);
                            if (!week) {
                              return (
                                <td key={wc} className="px-2.5 py-3 text-right text-slate-300">
                                  -
                                </td>
                              );
                            }

                            const isEditing =
                              editingCell?.planId === plan.id && editingCell.weekCode === wc;
                            const delta =
                              week.isPastWeek && typeof week.actualPgiQty === 'number'
                                ? week.actualPgiQty - week.plannedQty
                                : 0;
                            const deducted = week.deductedOverflowQty ?? 0;

                            return (
                              <td
                                key={wc}
                                className={cn(
                                  'px-2.5 py-2.5 text-right align-top tabular-nums',
                                  week.isPastWeek && 'bg-emerald-50/25',
                                  deducted > 0 && 'bg-amber-50/45',
                                )}
                              >
                                {isEditing ? (
                                  <div
                                    className="flex items-center justify-end gap-1"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Input
                                      inputSize="sm"
                                      mono
                                      type="number"
                                      min={0}
                                      step={1}
                                      autoFocus
                                      className="w-[66px] px-1.5 text-right"
                                      value={editingCell.value}
                                      onChange={(e) =>
                                        setEditingCell({ ...editingCell, value: e.target.value })
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') commitCellEdit();
                                        if (e.key === 'Escape') setEditingCell(null);
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={commitCellEdit}
                                      aria-label="保存修改"
                                      className="inline-flex size-6 items-center justify-center rounded bg-[#1664FF] text-white hover:bg-[#0E4FD6]"
                                    >
                                      <Check className="size-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCell(null)}
                                      aria-label="取消修改"
                                      className="inline-flex size-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                                    >
                                      <X className="size-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingCell({
                                        planId: plan.id,
                                        weekCode: wc,
                                        value: String(
                                          week.isPastWeek
                                            ? (week.actualPgiQty ?? week.plannedQty)
                                            : week.plannedQty,
                                        ),
                                      })
                                    }
                                    title={
                                      week.isPastWeek
                                        ? '点击修正过去周 PGI 实绩值（自动联动 W5 向前倒扣）'
                                        : '点击修正预测周计划需求'
                                    }
                                    className="group/cell inline-flex w-full flex-col items-end rounded-md px-1.5 py-1 text-right transition-colors hover:bg-[#EEF4FF]"
                                  >
                                    <div className="flex items-center gap-1">
                                      <Edit3 className="size-3 text-[#1664FF] opacity-0 transition-opacity group-hover/cell:opacity-100" />
                                      <span
                                        className={cn(
                                          'font-semibold',
                                          week.isPastWeek
                                            ? 'text-[#1D2129]'
                                            : deducted > 0
                                              ? 'text-[#1664FF]'
                                              : 'text-[#1D2129]',
                                        )}
                                      >
                                        {formatNumber(week.effectiveQty)}
                                      </span>
                                    </div>
                                    {week.isPastWeek ? (
                                      <div className="mt-0.5 flex items-center gap-1 text-[11.5px]">
                                        <span className="rounded bg-[#F2F4F8] px-1 text-[#4E5969]">
                                          PGI
                                        </span>
                                        <span className="text-[#86909C]">
                                          原{week.plannedQty}
                                          {delta !== 0 && (
                                            <span
                                              className={cn(
                                                'ml-0.5 font-medium',
                                                delta > 0 ? 'text-[#CB2634]' : 'text-[#4E5969]',
                                              )}
                                            >
                                              ({delta > 0 ? `+${delta}` : delta})
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    ) : deducted > 0 ? (
                                      <div className="mt-0.5 flex items-center gap-1 text-[11.5px]">
                                        <span className="line-through text-[#86909C]">
                                          {week.plannedQty}
                                        </span>
                                        <span className="rounded bg-[#EEF4FF] px-1 font-medium text-[#1664FF]">
                                          倒扣-{deducted}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="mt-0.5 text-[11.5px] text-slate-400">
                                        权重 {formatBasisPoints(plan.weekWeightsBP[WEEK_CODES.indexOf(wc)], 0)}
                                      </div>
                                    )}
                                  </button>
                                )}
                              </td>
                            );
                          })}

                          <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900">
                            {formatNumber(plan.monthlyDemandQty)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums font-semibold text-[#1664FF]">
                            {formatNumber(futureSum)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => {
                                setSelectedPlanId(plan.id);
                                setDrawerTab('formula');
                              }}
                            >
                              拆分公式
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* 视图 3：门店组二次拆分视图 */}
        {viewMode === 'store_group' && (
          <div className="p-4 space-y-4">
            {monthlySkuRows.length === 0 ? (
              <EmptyState compact title="暂无匹配门店组拆分" description="请调整筛选条件" />
            ) : (
              monthlySkuRows.map((skuRow) => {
                const ratioRec = distributionRatios.find(
                  (r) =>
                    r.month === skuRow.month && r.baseMaterialCode === skuRow.baseMaterialCode,
                );
                return (
                  <div
                    key={skuRow.baseMaterialCode}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill tone="special" size="sm">
                          <Layers className="size-3" />
                          {STORE_GROUP_LABELS.FLAGSHIP_O2O}
                        </StatusPill>
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          {skuRow.baseMaterialCode}
                        </span>
                        <span className="text-xs text-slate-500">{skuRow.materialName}</span>
                      </div>
                      <div className="flex items-center gap-3 text-xs tabular-nums">
                        <span className="text-slate-500">
                          店群月需求合计：
                          <strong className="text-slate-900">
                            {formatNumber(skuRow.monthlyEffectiveTotal)} 件
                          </strong>
                        </span>
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => navigate('/allocation/ratio')}
                        >
                          调整分货比例 ({ratioRec ? formatBasisPoints(ratioRec.totalBP) : '100.00%'})
                        </Button>
                      </div>
                    </div>

                    {/* 一级到二级拆分可视链路 */}
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                      {skuRow.plans.map((plan) => {
                        const sr = ratioRec?.storeRatios.find(
                          (s) => s.storeWarehouseId === plan.storeWarehouseId,
                        );
                        const ratioBP = sr?.manualRatioBP ?? 0;
                        const deducted = plan.weeks.reduce(
                          (s, w) => s + (w.deductedOverflowQty ?? 0),
                          0,
                        );
                        const futureQty = plan.weeks
                          .filter((w) => !w.isPastWeek)
                          .reduce((s, w) => s + w.effectiveQty, 0);

                        return (
                          <div
                            key={plan.id}
                            onClick={() => {
                              setSelectedPlanId(plan.id);
                              setDrawerTab('formula');
                            }}
                            className="cursor-pointer rounded-lg border border-slate-200/80 bg-white p-3.5 transition-all hover:border-[#93B8FF] hover:shadow-sm"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900">
                                {getWarehouseShortName(physicalWarehouses, plan.storeWarehouseId)}
                              </span>
                              <StatusPill tone="info" size="sm">
                                分货权重 {formatBasisPoints(ratioBP)}
                              </StatusPill>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-[#1664FF]"
                                style={{ width: `${Math.min(100, ratioBP / 100)}%` }}
                              />
                            </div>
                            <div className="mt-2.5 flex items-baseline justify-between text-xs tabular-nums">
                              <span className="text-slate-500">
                                二次拆分月需：<strong className="text-slate-900">{plan.monthlyDemandQty}</strong> 件
                              </span>
                              <span className="text-[#1664FF] font-medium">
                                W3~W5待补 {futureQty} 件
                              </span>
                            </div>
                            <div className="mt-2 grid grid-cols-5 gap-1 pt-2 border-t border-slate-100 text-center text-[11px] tabular-nums">
                              {plan.weeks.map((w) => (
                                <div
                                  key={w.weekCode}
                                  className={cn(
                                    'rounded px-1 py-1',
                                    w.isPastWeek
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : (w.deductedOverflowQty ?? 0) > 0
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-slate-50 text-slate-700',
                                  )}
                                >
                                  <div className="text-[11.5px] text-slate-400">{w.weekCode}</div>
                                  <div className="font-semibold">{w.effectiveQty}</div>
                                </div>
                              ))}
                            </div>
                            {deducted > 0 && (
                              <div className="mt-2 text-[11px] text-amber-700">
                                过去周超额已自末周倒扣 -{deducted} 件
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </Card>

      {/* 人工修正留痕卡片（有记录时展示） */}
      {editTraces.length > 0 && (
        <Card>
          <CardHeader
            title={`本次会话人工需求修正留痕 (${editTraces.length})`}
            description="记录手工调整周需求后自动触发的末周倒扣变化，确保供应链计划可追溯"
            bordered
            extra={
              <StatusPill tone="special" size="sm">
                <History className="size-3" />
                实时联动引擎
              </StatusPill>
            }
          />
          <CardContent className="pt-3">
            <div className="space-y-2">
              {editTraces.slice(0, 6).map((tr) => (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-xs tabular-nums"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {tr.baseMaterialCode}
                    </span>
                    <span className="text-slate-600">{tr.storeName}</span>
                    <StatusPill tone={tr.isPastWeek ? 'success' : 'info'} size="sm">
                      {tr.weekCode} {tr.isPastWeek ? 'PGI实绩' : '周计划'}
                    </StatusPill>
                    <span className="text-slate-700">
                      {tr.oldQty} → <strong className="text-[#1664FF]">{tr.newQty}</strong> 件
                    </span>
                    <span className="text-slate-400">|</span>
                    <span className="text-amber-700">
                      末周倒扣：{tr.oldW5Deducted} → {tr.newW5Deducted} 件
                    </span>
                    <span className="text-slate-400">|</span>
                    <span className="text-slate-600">
                      月生效：{tr.oldMonthly} → {tr.newMonthly} 件
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {formatDateTime(tr.updatedAt, true)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 右侧详情抽屉：二次拆分公式明细 + 曲线 + 留痕 */}
      <DetailDrawer
        open={Boolean(selectedPlan)}
        onOpenChange={(open) => {
          if (!open) setSelectedPlanId(null);
        }}
        size="lg"
        title={
          selectedPlan
            ? `${selectedPlan.baseMaterialCode} · ${getWarehouseShortName(physicalWarehouses, selectedPlan.storeWarehouseId)}`
            : '需求二次拆分明细'
        }
        subtitle={
          selectedPlan
            ? `${getMaterialMeta(baseMaterials, selectedPlan.baseMaterialCode)?.name ?? ''} · ${selectedPlan.month} 门店需求节奏`
            : undefined
        }
        status={
          selectedPlan ? (
            <StatusPill tone={selectedPlan.locked ? 'neutral' : 'success'} dot size="sm">
              {selectedPlan.locked ? '已锁定' : '滚动生效中'}
            </StatusPill>
          ) : undefined
        }
        footer={
          selectedPlan && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSelectedPlanId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setSelectedPlanId(null);
                  navigate('/allocation/engine');
                }}
              >
                前往总量与FEFO调拨引擎
              </Button>
            </>
          )
        }
      >
        {selectedPlan && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="formula">二次拆分公式明细</TabsTrigger>
              <TabsTrigger value="chart">周需求与库存曲线</TabsTrigger>
              <TabsTrigger
                value="audit"
                badge={editTraces.filter((t) => t.demandPlanId === selectedPlan.id).length}
              >
                修正留痕与审计
              </TabsTrigger>
            </TabsList>

            <TabsContent value="formula" className="space-y-4">
              {/* 公式链卡片 */}
              <div className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] p-4 space-y-2.5 text-xs">
                <div className="font-semibold text-[#1D2129]">
                  强盛 Demand 二次拆分与 PGI 末周倒扣推导公式
                </div>
                {(() => {
                  const sr = selectedPlanRatio?.storeRatios.find(
                    (s) => s.storeWarehouseId === selectedPlan.storeWarehouseId,
                  );
                  const ratioBP = sr?.manualRatioBP ?? 0;
                  const overflowDelta = selectedPlan.weeks.reduce(
                    (s, w) =>
                      s +
                      (w.isPastWeek && typeof w.actualPgiQty === 'number'
                        ? w.actualPgiQty - w.plannedQty
                        : 0),
                    0,
                  );
                  const totalDeducted = selectedPlan.weeks.reduce(
                    (s, w) => s + (w.deductedOverflowQty ?? 0),
                    0,
                  );

                  return (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 tabular-nums">
                      <div className="rounded-lg border border-white bg-white/90 p-2.5">
                        <div className="text-[11px] text-slate-400">① 门店组比例拆分</div>
                        <div className="mt-1 font-mono text-slate-800">
                          {selectedPlanGroupTotal} × {formatBasisPoints(ratioBP)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#1664FF]">
                          单店生效月需 = {selectedPlan.monthlyDemandQty} 件
                        </div>
                      </div>
                      <div className="rounded-lg border border-white bg-white/90 p-2.5">
                        <div className="text-[11px] text-slate-400">② 过去周 PGI 累计偏差 Δ</div>
                        <div className="mt-1 font-mono text-slate-800">
                          Δ = Σ(PGI - 原计划) ={' '}
                          <strong className={overflowDelta > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                            {overflowDelta >= 0 ? `+${overflowDelta}` : overflowDelta} 件
                          </strong>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {overflowDelta > 0 ? '触发自 W5 向前逐周倒扣' : '无超额，无需倒扣'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white bg-white/90 p-2.5">
                        <div className="text-[11px] text-slate-400">③ 末周倒扣执行结果</div>
                        <div className="mt-1 font-mono text-amber-700 font-semibold">
                          累计倒扣 -{totalDeducted} 件
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          下限保护：单周生效量 ≥ 0
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* W1~W5 逐周明细表 */}
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left font-medium text-slate-500">
                      <th className="px-3 py-2">周次</th>
                      <th className="px-3 py-2">周属性</th>
                      <th className="px-3 py-2 text-right">周权重</th>
                      <th className="px-3 py-2 text-right">原计划量</th>
                      <th className="px-3 py-2 text-right">PGI实绩</th>
                      <th className="px-3 py-2 text-right">末周倒扣</th>
                      <th className="px-3 py-2 text-right">最终生效量</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {selectedPlan.weeks.map((w, idx) => (
                      <tr key={w.weekCode} className={w.isPastWeek ? 'bg-emerald-50/20' : ''}>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">
                          {w.weekCode}
                        </td>
                        <td className="px-3 py-2.5">
                          {w.isPastWeek ? (
                            <StatusPill tone="success" size="sm">
                              过去周·PGI回填
                            </StatusPill>
                          ) : (
                            <StatusPill tone="info" size="sm">
                              未来周·待调拨
                            </StatusPill>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-600">
                          {formatBasisPoints(selectedPlan.weekWeightsBP[idx] ?? 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-700">{w.plannedQty}</td>
                        <td className="px-3 py-2.5 text-right font-medium text-[#1D2129]">
                          {w.isPastWeek ? (w.actualPgiQty ?? w.plannedQty) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#4E5969]">
                          {w.deductedOverflowQty ? `-${w.deductedOverflowQty}` : '0'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#1664FF]">
                          {w.effectiveQty} 件
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="chart" className="space-y-4">
              {(() => {
                const storeInv = logicalInventories.find(
                  (li) =>
                    li.physicalWarehouseId === selectedPlan.storeWarehouseId &&
                    li.logicalType === 'GOOD_SUPPLY' &&
                    li.baseMaterialCode === selectedPlan.baseMaterialCode,
                );
                return (
                  <div className="grid grid-cols-3 gap-3 text-xs tabular-nums">
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                      <div className="text-slate-400">当前门店正品可用</div>
                      <div className="mt-1 text-lg font-semibold text-slate-900">
                        {formatNumber(storeInv?.availableQty ?? 0)} 件
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                      <div className="text-slate-400">门店安全库存水位</div>
                      <div className="mt-1 text-lg font-semibold text-slate-900">
                        {formatNumber(storeInv?.safetyStockQty ?? 0)} 件
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                      <div className="text-slate-400">当前调拨在途</div>
                      <div className="mt-1 text-lg font-semibold text-sky-700">
                        {formatNumber(storeInv?.inTransitQty ?? 0)} 件
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="h-[240px] w-full rounded-xl border border-slate-200/80 p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={selectedPlanChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="weekCode" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <RechartsTooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="plannedQty" name="原计划" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="effectiveQty" name="生效量" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="deductedQty" name="末周倒扣" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="actualPgiQty"
                      name="PGI实绩"
                      stroke="#059669"
                      strokeWidth={2}
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </TabsContent>

            <TabsContent value="audit" className="space-y-3">
              {editTraces.filter((t) => t.demandPlanId === selectedPlan.id).length === 0 ? (
                <EmptyState
                  compact
                  title="当前计划暂无本次人工修正记录"
                  description="在五周滚动节奏表中点击任意周次单元格修改后，修正前后对照与倒扣变化将实时归档于此"
                />
              ) : (
                <div className="space-y-2">
                  {editTraces
                    .filter((t) => t.demandPlanId === selectedPlan.id)
                    .map((tr) => (
                      <div
                        key={tr.id}
                        className="rounded-lg border border-slate-200/80 p-3 text-xs tabular-nums"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800">
                            {tr.weekCode}：{tr.oldQty} → {tr.newQty} 件
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatDateTime(tr.updatedAt, true)}
                          </span>
                        </div>
                        <div className="mt-1 text-slate-500">
                          月生效需求 {tr.oldMonthly} → {tr.newMonthly} 件；末周倒扣 {tr.oldW5Deducted}{' '}
                          → {tr.newW5Deducted} 件
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100">
                <div className="mb-2 text-xs font-semibold text-slate-700">
                  全局智能调拨模块审计流水
                </div>
                <div className="space-y-1.5">
                  {auditLogs
                    .filter((l) => l.module === 'allocation')
                    .slice(0, 5)
                    .map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-slate-700">{log.operator}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-600">{log.summary}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
