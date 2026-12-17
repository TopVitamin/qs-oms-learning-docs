import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Download,
  Lock,
  PieChart,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout';
import { TableActions } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
  DetailDrawer,
  Input,
  KpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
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
import type { StoreDistributionRatio } from '@/types';
import {
  getMaterialMeta,
  HIST_7_MONTHS,
  STORE_GROUP_LABELS,
  STORE_WAREHOUSE_COLUMNS,
  useAllocationDispatch,
} from './allocationUtils';

/** 百分比字符串转整数万分比基点（100.00% = 10000bp） */
function percentTextToBP(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

function bpToPercentInput(bp: number): string {
  return (bp / 100).toFixed(2);
}

export function AllocationRatioPage() {
  const navigate = useNavigate();
  const dispatchWithToast = useAllocationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const distributionRatios = useOmsStore((s) => s.allocation.distributionRatios);
  const demandPlans = useOmsStore((s) => s.allocation.demandPlans);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);

  // 顶部加权归一控制台状态
  const [selectedMonths, setSelectedMonths] = useState<string[]>([...HIST_7_MONTHS]);
  const [replacedFromCode, setReplacedFromCode] = useState<string>('NONE');
  const [targetRatioScope, setTargetRatioScope] = useState<string>('ALL');

  // 人工校准模式：按 ratioId -> { storeWarehouseId: percentString } 存储实时编辑值
  const [manualMode, setManualMode] = useState<boolean>(false);
  const [draftInputs, setDraftInputs] = useState<Record<string, Record<string, string>>>({});
  const [rowErrorMessages, setRowErrorMessages] = useState<Record<string, string>>({});

  // 详情抽屉
  const [selectedRatioId, setSelectedRatioId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<string>('hist7');

  const selectedRatio = useMemo(
    () => distributionRatios.find((r) => r.id === selectedRatioId) ?? null,
    [distributionRatios, selectedRatioId],
  );

  // 进入/退出人工校准模式时初始化草稿输入
  const handleToggleManualMode = (next: boolean) => {
    setManualMode(next);
    setRowErrorMessages({});
    if (next) {
      const init: Record<string, Record<string, string>> = {};
      distributionRatios.forEach((ratio) => {
        init[ratio.id] = {};
        ratio.storeRatios.forEach((sr) => {
          init[ratio.id][sr.storeWarehouseId] = bpToPercentInput(sr.manualRatioBP);
        });
      });
      setDraftInputs(init);
    } else {
      setDraftInputs({});
    }
  };

  // 获取某行当前编辑或落盘的 3 店基点映射
  const getEffectiveStoreBP = (ratio: StoreDistributionRatio): Record<string, number | null> => {
    const map: Record<string, number | null> = {};
    for (const sr of ratio.storeRatios) {
      if (manualMode && draftInputs[ratio.id] && sr.storeWarehouseId in draftInputs[ratio.id]) {
        map[sr.storeWarehouseId] = percentTextToBP(draftInputs[ratio.id][sr.storeWarehouseId]);
      } else {
        map[sr.storeWarehouseId] = sr.manualRatioBP;
      }
    }
    return map;
  };

  // 计算每行实时合计与校验态
  const rowValidationMap = useMemo(() => {
    const res: Record<
      string,
      {
        sumBP: number;
        diffBP: number;
        hasInvalidNumber: boolean;
        isExact10000: boolean;
        storeBP: Record<string, number | null>;
      }
    > = {};

    for (const ratio of distributionRatios) {
      const storeBP = getEffectiveStoreBP(ratio);
      let sumBP = 0;
      let hasInvalidNumber = false;
      for (const sr of ratio.storeRatios) {
        const bp = storeBP[sr.storeWarehouseId];
        if (bp === null || bp < 0 || bp > 10000) {
          hasInvalidNumber = true;
        } else {
          sumBP += bp;
        }
      }
      res[ratio.id] = {
        sumBP,
        diffBP: sumBP - 10000,
        hasInvalidNumber,
        isExact10000: !hasInvalidNumber && sumBP === 10000,
        storeBP,
      };
    }
    return res;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [distributionRatios, manualMode, draftInputs]);

  // 顶部 KPI
  const kpis = useMemo(() => {
    const total = distributionRatios.length;
    const locked = distributionRatios.filter((r) => r.status === 'LOCKED').length;
    const manualCount = distributionRatios.filter((r) => r.isManualOverride).length;
    const invalidDraftCount = Object.values(rowValidationMap).filter((v) => !v.isExact10000).length;
    return { total, locked, draft: total - locked, manualCount, invalidDraftCount };
  }, [distributionRatios, rowValidationMap]);

  // 勾选/取消月份
  const toggleMonth = (month: string) => {
    setSelectedMonths((prev) =>
      prev.includes(month) ? prev.filter((m) => m !== month) : [...prev, month].sort(),
    );
  };

  // 一键近7月加权归一（最大余数法10000bp）
  const handleRunWeightedNormalize = (singleRatioId?: string) => {
    const targets = singleRatioId
      ? distributionRatios.filter((r) => r.id === singleRatioId)
      : targetRatioScope === 'ALL'
        ? distributionRatios
        : distributionRatios.filter((r) => r.id === targetRatioScope);

    if (targets.length === 0) return;

    // 空月份直接走引擎校验以触发权威 EMPTY_HIST_MONTHS 拦截提示
    if (selectedMonths.length === 0) {
      dispatchWithToast({
        type: 'ALLOCATION_RECALC_RATIO',
        ratioId: targets[0].id,
        selectedHistMonths: [],
        operator: '赵海峰',
      });
      return;
    }

    let okCount = 0;
    const updatedDraft: Record<string, Record<string, string>> = { ...draftInputs };
    const nextErrors = { ...rowErrorMessages };

    for (const target of targets) {
      const replaced =
        replacedFromCode !== 'NONE' && replacedFromCode !== target.baseMaterialCode
          ? replacedFromCode
          : undefined;
      const res = dispatchWithToast<StoreDistributionRatio>(
        {
          type: 'ALLOCATION_RECALC_RATIO',
          ratioId: target.id,
          selectedHistMonths: selectedMonths,
          replacedFromMaterialCode: replaced,
          operator: '赵海峰',
        },
        { silentSuccess: targets.length > 1, successTitle: '近7月加权归一完成（100.00%）' },
      );
      if (res.ok && res.data) {
        okCount += 1;
        delete nextErrors[target.id];
        if (manualMode) {
          updatedDraft[target.id] = {};
          res.data.storeRatios.forEach((sr) => {
            updatedDraft[target.id][sr.storeWarehouseId] = bpToPercentInput(sr.manualRatioBP);
          });
        }
      }
    }

    if (manualMode) setDraftInputs(updatedDraft);
    setRowErrorMessages(nextErrors);

    if (targets.length > 1 && okCount > 0) {
      pushToast({
        tone: 'success',
        title: `批量近${selectedMonths.length}月加权归一完成`,
        description: `已用最大余数法完成 ${okCount} 款SKU分货比例归一（严格恒等于 100.00% / 10000bp）${
          replacedFromCode !== 'NONE' ? `，并合并旧品 ${replacedFromCode} 出库实绩` : ''
        }，下游门店周需求已同步重算`,
      });
    }
  };

  // 保存人工校准或发布生效快照（故意非10000bp时亦经由引擎强拦截并高亮红框）
  const handleSaveAndPublishRow = (ratio: StoreDistributionRatio) => {
    const val = rowValidationMap[ratio.id];
    const storeRatioMap: Record<string, number> = {};
    for (const sr of ratio.storeRatios) {
      const bp = val.storeBP[sr.storeWarehouseId];
      storeRatioMap[sr.storeWarehouseId] = bp === null ? -1 : bp;
    }

    const res = dispatchWithToast<StoreDistributionRatio>(
      {
        type: 'ALLOCATION_SAVE_MANUAL_RATIO',
        ratioId: ratio.id,
        storeRatioMap,
        operator: '赵海峰',
      },
      {
        successTitle: '100.00% 校验通过并发布生效快照',
        errorTitle: '分货比例 10000bp 强校验拦截',
      },
    );

    if (!res.ok) {
      setRowErrorMessages((prev) => ({ ...prev, [ratio.id]: res.message }));
    } else {
      setRowErrorMessages((prev) => {
        const next = { ...prev };
        delete next[ratio.id];
        return next;
      });
    }
  };

  // 一键末店自动补齐至 100.00%
  const handleAutoBalanceRow = (ratio: StoreDistributionRatio) => {
    const cur = draftInputs[ratio.id];
    if (!cur) return;
    const shBP = percentTextToBP(cur['WH-ST-SH'] ?? '0') ?? 0;
    const bjBP = percentTextToBP(cur['WH-ST-BJ'] ?? '0') ?? 0;
    const remSzBP = Math.max(0, 10000 - shBP - bjBP);
    setDraftInputs((prev) => ({
      ...prev,
      [ratio.id]: {
        ...prev[ratio.id],
        'WH-ST-SZ': bpToPercentInput(remSzBP),
      },
    }));
    setRowErrorMessages((prev) => {
      const next = { ...prev };
      delete next[ratio.id];
      return next;
    });
  };

  // 更新单格输入
  const handleInputChange = (ratioId: string, storeWhId: string, value: string) => {
    setDraftInputs((prev) => ({
      ...prev,
      [ratioId]: {
        ...(prev[ratioId] ?? {}),
        [storeWhId]: value,
      },
    }));
    setRowErrorMessages((prev) => {
      const next = { ...prev };
      delete next[ratioId];
      return next;
    });
  };

  // 导出 CSV
  const handleExportCsv = () => {
    exportToCsv('强盛OMS_门店分货比例加权归一表', distributionRatios, [
      { header: '月份', accessor: (r) => r.month },
      { header: '基础物料编码', accessor: (r) => r.baseMaterialCode },
      { header: '物料名称', accessor: (r) => getMaterialMeta(baseMaterials, r.baseMaterialCode)?.name ?? '' },
      { header: '门店组', accessor: (r) => STORE_GROUP_LABELS[r.storeGroup] },
      ...STORE_WAREHOUSE_COLUMNS.map((st) => ({
        header: `${st.shortName}比例(%)`,
        accessor: (r: StoreDistributionRatio) => {
          const sr = r.storeRatios.find((x) => x.storeWarehouseId === st.id);
          return sr ? (sr.manualRatioBP / 100).toFixed(2) : '0.00';
        },
      })),
      { header: '合计基点(bp)', accessor: (r) => r.totalBP },
      { header: '比例来源', accessor: (r) => (r.isManualOverride ? '人工校准' : '近7月加权归一') },
      { header: '快照状态', accessor: (r) => (r.status === 'LOCKED' ? '已发布生效' : '草稿') },
    ]);
    pushToast({ tone: 'success', title: 'CSV导出完成', description: `已导出 ${distributionRatios.length} 条分货比例快照` });
  };

  // 抽屉近7月出库柱状图数据
  const drawerChartData = useMemo(() => {
    if (!selectedRatio) return [];
    return HIST_7_MONTHS.map((m) => {
      const sh = selectedRatio.storeRatios.find((s) => s.storeWarehouseId === 'WH-ST-SH');
      const bj = selectedRatio.storeRatios.find((s) => s.storeWarehouseId === 'WH-ST-BJ');
      const sz = selectedRatio.storeRatios.find((s) => s.storeWarehouseId === 'WH-ST-SZ');
      const isSelected = selectedRatio.selectedHistMonths.includes(m);
      return {
        month: isSelected ? m : `${m}(未选)`,
        rawMonth: m,
        isSelected,
        shQty: sh?.hist7MonthQtyByMonth?.[m] ?? 0,
        bjQty: bj?.hist7MonthQtyByMonth?.[m] ?? 0,
        szQty: sz?.hist7MonthQtyByMonth?.[m] ?? 0,
      };
    });
  }, [selectedRatio]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="分货比例加权归一管理"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download />
              导出CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/allocation/demand')}>
              <span>查看Demand周节奏</span>
              <ArrowRight />
            </Button>
          </>
        }
      />

      {/* 顶部KPI行 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="分货比例管理SKU组"
          value={`${kpis.total} 组`}
          subtext="每组覆盖 3 家直营体验店（上海/北京/深圳）"
          icon={<PieChart />}
          tone="special"
        />
        <KpiCard
          label="10000bp 强校验状态"
          value={kpis.invalidDraftCount === 0 ? '100% 合规' : `${kpis.invalidDraftCount} 行偏差拦截`}
          subtext={
            kpis.invalidDraftCount === 0
              ? '全部SKU组同组之和严格 === 100.00%'
              : '存在未满/超出 100.00% 编辑行，禁止落盘保存'
          }
          icon={kpis.invalidDraftCount === 0 ? <CheckCircle2 /> : <ShieldAlert />}
          tone={kpis.invalidDraftCount === 0 ? 'success' : 'danger'}
        />
        <KpiCard
          label="已发布生效快照"
          value={`${kpis.locked} / ${kpis.total}`}
          subtext={`草稿待发布 ${kpis.draft} 组 · 发布后即刻联动 Demand`}
          icon={<Lock />}
          tone={kpis.draft > 0 ? 'warning' : 'success'}
        />
        <KpiCard
          label="人工校准覆盖组"
          value={`${kpis.manualCount} 组`}
          subtext="其余采用近7月出库最大余数法自动归一"
          icon={<SlidersHorizontal />}
          tone="info"
        />
      </div>

      {/* 顶部算法控制面板：近7月勾选器 + 旧品替换合并 + 一键归一 + 人工校准模式 */}
      <Card>
        <CardHeader
          title="近7月出库加权归一算法参数台"
          description="勾选参与加权的参考月份并可选旧品替换合并，一键执行最大余数法归一（严格无浮点漂移）"
          bordered
          extra={
            <div className="flex items-center gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-1.5">
              <Switch
                id="manual-calibration-switch"
                size="sm"
                checked={manualMode}
                onCheckedChange={handleToggleManualMode}
              />
              <label
                htmlFor="manual-calibration-switch"
                className="cursor-pointer select-none text-xs font-semibold text-slate-700"
              >
                开启人工校准模式
              </label>
            </div>
          }
        />
        <CardContent className="pt-4 space-y-4">
          {/* 近7月多选勾选器 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <span>近7月历史出库月份多选勾选器</span>
                <StatusPill tone={selectedMonths.length > 0 ? 'info' : 'danger'} size="sm">
                  已选 {selectedMonths.length} / {HIST_7_MONTHS.length} 月
                </StatusPill>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedMonths([...HIST_7_MONTHS])}
                >
                  全选近7月
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedMonths(HIST_7_MONTHS.slice(-5))}
                >
                  近5个月
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedMonths(HIST_7_MONTHS.slice(-3))}
                >
                  近3个月
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setSelectedMonths([])}>
                  清空
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {HIST_7_MONTHS.map((m) => {
                const checked = selectedMonths.includes(m);
                return (
                  <label
                    key={m}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-all select-none',
                      checked
                        ? 'border-[#BFD5FF] bg-[#EEF4FF] text-[#1664FF] font-medium shadow-2xs'
                        : 'border-slate-200/80 bg-white text-slate-500 hover:border-slate-300',
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleMonth(m)}
                    />
                    <span className="font-mono tabular-nums">{m}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 旧品替换合并 + 目标SKU + 一键归一按钮 */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  旧品替换合并（新品沿用旧品历史出库权重）
                </label>
                <Select value={replacedFromCode} onValueChange={setReplacedFromCode}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">不合并旧品（仅按本品历史出库）</SelectItem>
                    {distributionRatios.map((r) => (
                      <SelectItem key={r.baseMaterialCode} value={r.baseMaterialCode}>
                        合并旧品：{r.baseMaterialCode} ·{' '}
                        {(getMaterialMeta(baseMaterials, r.baseMaterialCode)?.name ?? '').slice(0, 12)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  归一作用范围
                </label>
                <Select value={targetRatioScope} onValueChange={setTargetRatioScope}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全部 {distributionRatios.length} 款核心SKU批量归一</SelectItem>
                    {distributionRatios.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        仅重算：{r.baseMaterialCode}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => handleRunWeightedNormalize()}>
                <Calculator />
                一键近7月加权归一（最大余数法10000bp）
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 人工校准模式激活提醒条 */}
      {manualMode && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs',
            kpis.invalidDraftCount > 0
              ? 'border-rose-300 bg-rose-50/90 text-rose-800'
              : 'border-[#BFD5FF] bg-[#EEF4FF] text-[#1D2129]',
          )}
        >
          <div className="flex items-center gap-2">
            {kpis.invalidDraftCount > 0 ? (
              <ShieldAlert className="size-4 shrink-0 text-rose-600" />
            ) : (
              <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
            )}
            <span>
              {kpis.invalidDraftCount > 0
                ? `人工校准强拦截生效中：当前有 ${kpis.invalidDraftCount} 行门店比例合计不等于 100.00%（10000bp），红框行已阻断保存，请调整至精确 100.00% 后保存发布！`
                : '人工校准模式已开启：可在线编辑 3 家体验店分货比例（单位 %，精确按整数基点 10000bp 校验）。合计划为 100.00% 时可保存并发布生效快照。'}
            </span>
          </div>
          <Button size="xs" variant="secondary" onClick={() => handleToggleManualMode(false)}>
            退出校准模式
          </Button>
        </div>
      )}

      {/* 主表 */}
      <Card>
        <CardHeader
          title="门店分货比例明细表（按 10000bp 整数基点校验）"
          description="点击任意 SKU 行可展开右侧抽屉查看近 7 月各门店出库柱状图与最大余数法反推明细"
          bordered
        />
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-xs font-medium text-slate-500">
                <th className="px-4 py-2.5 whitespace-nowrap">月份 / 基础物料</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">上海静安店 (%)</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">北京三里屯店 (%)</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap">深圳万象城店 (%)</th>
                <th className="px-3 py-2.5 text-right whitespace-nowrap min-w-[165px]">
                  合计校验列 (10000bp)
                </th>
                <th className="px-3 py-2.5 whitespace-nowrap">比例来源</th>
                <th className="px-3 py-2.5 whitespace-nowrap">快照状态</th>
                <th className="px-4 py-2.5 text-left whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {distributionRatios.map((ratio) => {
                const mat = getMaterialMeta(baseMaterials, ratio.baseMaterialCode);
                const val = rowValidationMap[ratio.id];
                const isRowInvalid = !val.isExact10000;
                const diffPctText = (Math.abs(val.diffBP) / 100).toFixed(2);
                const serverErr = rowErrorMessages[ratio.id];

                return (
                  <tr
                    key={ratio.id}
                    className={cn(
                      'transition-colors',
                      isRowInvalid
                        ? 'bg-rose-50/50 hover:bg-rose-50/75'
                        : 'hover:bg-slate-50/80',
                    )}
                  >
                    <td
                      className="cursor-pointer px-4 py-3 align-top"
                      onClick={() => {
                        setSelectedRatioId(ratio.id);
                        setDrawerTab('hist7');
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                          {ratio.month}
                        </span>
                        <span className="font-mono text-xs font-semibold text-[#1664FF] hover:underline">
                          {ratio.baseMaterialCode}
                        </span>
                        {ratio.replacedFromMaterialCode && (
                          <StatusPill tone="special" size="sm">
                            合并旧品 {ratio.replacedFromMaterialCode}
                          </StatusPill>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {mat?.name ?? ratio.baseMaterialCode}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        参考近 {ratio.selectedHistMonths.length} 月出库 · {STORE_GROUP_LABELS[ratio.storeGroup]}
                      </div>
                      {serverErr && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-md border border-rose-300 bg-rose-100/80 px-2.5 py-1.5 text-[11px] font-medium text-rose-800">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-rose-600" />
                          <span>{serverErr}</span>
                        </div>
                      )}
                    </td>

                    {STORE_WAREHOUSE_COLUMNS.map((st) => {
                      const sr = ratio.storeRatios.find((s) => s.storeWarehouseId === st.id);
                      const sysBP = sr?.systemRatioBP ?? 0;
                      const effBP = val.storeBP[st.id];
                      const inputVal =
                        draftInputs[ratio.id]?.[st.id] ?? bpToPercentInput(sr?.manualRatioBP ?? 0);

                      return (
                        <td
                          key={st.id}
                          className="px-3 py-3 text-right align-top tabular-nums"
                        >
                          {manualMode ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <Input
                                inputSize="sm"
                                mono
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                error={isRowInvalid}
                                aria-label={`${ratio.baseMaterialCode} ${st.shortName} 比例`}
                                className={cn(
                                  'h-8 w-[96px] text-right font-semibold',
                                  isRowInvalid &&
                                    'border-rose-500 bg-rose-50/70 text-rose-800 ring-2 ring-rose-500/20',
                                )}
                                value={inputVal}
                                onChange={(e) =>
                                  handleInputChange(ratio.id, st.id, e.target.value)
                                }
                              />
                              <span className="text-[11.5px] text-slate-400">
                                {effBP !== null ? `${effBP} bp` : '数值非法'} · 系统 {formatBasisPoints(sysBP)}
                              </span>
                            </div>
                          ) : (
                            <div
                              className="cursor-pointer"
                              onClick={() => {
                                setSelectedRatioId(ratio.id);
                                setDrawerTab('hist7');
                              }}
                            >
                              <div className="font-semibold text-slate-900">
                                {formatBasisPoints(sr?.manualRatioBP ?? 0)}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-400">
                                {sr?.manualRatioBP ?? 0}bp · 均量 {sr?.hist7MonthAvgQty ?? 0}
                              </div>
                            </div>
                          )}
                        </td>
                      );
                    })}

                    {/* 合计校验列 */}
                    <td className="px-3 py-3 text-right align-top tabular-nums">
                      {val.isExact10000 ? (
                        <div className="inline-flex flex-col items-end">
                          <StatusPill tone="success" dot size="sm">
                            100.00% (10000bp)
                          </StatusPill>
                          <span className="mt-1 text-[11px] text-[#4E5969]">
                            校验通过 · 零偏差
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-end">
                          <StatusPill tone="danger" dot size="sm">
                            {val.hasInvalidNumber
                              ? '含非法数值'
                              : `${(val.sumBP / 100).toFixed(2)}% (${val.sumBP}bp)`}
                          </StatusPill>
                          <span className="mt-1 text-[11px] font-semibold text-rose-600">
                            {val.hasInvalidNumber
                              ? '比例须为 0~100% 合法数'
                              : val.diffBP > 0
                                ? `超出 +${diffPctText}% (+${val.diffBP}bp)`
                                : `缺少 -${diffPctText}% (${val.diffBP}bp)`}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3 align-top">
                      <StatusPill
                        tone={ratio.isManualOverride ? 'special' : 'info'}
                        size="sm"
                      >
                        {ratio.isManualOverride ? '人工校准' : '近7月加权'}
                      </StatusPill>
                    </td>

                    <td className="px-3 py-3 align-top">
                      <StatusPill
                        tone={ratio.status === 'LOCKED' ? 'success' : 'warning'}
                        dot
                        size="sm"
                      >
                        {ratio.status === 'LOCKED' ? '已发布生效' : '草稿待发布'}
                      </StatusPill>
                      {ratio.lockedAt && (
                        <div className="mt-1 font-mono text-[11.5px] text-slate-400">
                          {formatDateTime(ratio.lockedAt)}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-left align-top">
                      <TableActions
                        maxVisible={3}
                        items={
                          manualMode
                            ? [
                                {
                                  key: 'balance',
                                  label: '末店补齐',
                                  hidden: !isRowInvalid,
                                  onClick: () => handleAutoBalanceRow(ratio),
                                },
                                {
                                  key: 'publish-manual',
                                  label: isRowInvalid ? '校验拦截试提交' : '保存并发布快照',
                                  tone: isRowInvalid ? 'danger' : 'primary',
                                  onClick: () => handleSaveAndPublishRow(ratio),
                                },
                              ]
                            : [
                                {
                                  key: 'publish',
                                  label: '发布生效快照',
                                  tone: 'primary',
                                  hidden: ratio.status !== 'DRAFT',
                                  onClick: () => handleSaveAndPublishRow(ratio),
                                },
                                {
                                  key: 'recalc',
                                  label: '重算',
                                  onClick: () => handleRunWeightedNormalize(ratio.id),
                                },
                                {
                                  key: 'chart',
                                  label: '近7月柱图',
                                  onClick: () => {
                                    setSelectedRatioId(ratio.id);
                                    setDrawerTab('hist7');
                                  },
                                },
                              ]
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 右侧 DetailDrawer：Recharts 近7月出库柱状图 + 最大余数法反推明细 + 下游联动 */}
      <DetailDrawer
        open={Boolean(selectedRatio)}
        onOpenChange={(open) => {
          if (!open) setSelectedRatioId(null);
        }}
        size="lg"
        title={
          selectedRatio
            ? `${selectedRatio.baseMaterialCode} · 近7月出库加权归一剖析`
            : '分货比例明细'
        }
        subtitle={
          selectedRatio
            ? `${getMaterialMeta(baseMaterials, selectedRatio.baseMaterialCode)?.name ?? ''} · ${
                selectedRatio.month
              } 快照`
            : undefined
        }
        status={
          selectedRatio ? (
            <StatusPill
              tone={selectedRatio.status === 'LOCKED' ? 'success' : 'warning'}
              dot
              size="sm"
            >
              {selectedRatio.status === 'LOCKED' ? '已发布生效' : '草稿'}
            </StatusPill>
          ) : undefined
        }
      >
        {selectedRatio && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="hist7">近7月出库柱状图与最大余数法</TabsTrigger>
              <TabsTrigger value="cascade">联动下游Demand计划</TabsTrigger>
              <TabsTrigger value="audit">修改审计记录</TabsTrigger>
            </TabsList>

            <TabsContent value="hist7" className="space-y-4">
              {selectedRatio.replacedFromMaterialCode && (
                <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2.5 text-xs text-[#1D2129]">
                  已启用新品旧品替换合并：叠加旧品{' '}
                  <span className="font-mono font-semibold">
                    {selectedRatio.replacedFromMaterialCode}
                  </span>{' '}
                  同口径历史出库量参与近 {selectedRatio.selectedHistMonths.length} 个月加权均量计算。
                </div>
              )}

              <div className="rounded-xl border border-slate-200/80 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    三店近7个月实际出库量对比（件）
                  </span>
                  <span className="text-[11px] text-slate-400">
                    参与加权月份：{selectedRatio.selectedHistMonths.join('、')}
                  </span>
                </div>
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={drawerChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} unit="件" />
                      <RechartsTooltip
                        contentStyle={{
                          borderRadius: 10,
                          borderColor: '#e2e8f0',
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="shQty" name="上海静安店" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="bjQty" name="北京三里屯店" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="szQty" name="深圳万象城店" fill="#059669" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 最大余数法反推明细表 */}
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left font-medium text-slate-500">
                      <th className="px-3 py-2">体验店门店仓</th>
                      <th className="px-3 py-2 text-right">选定月均出库</th>
                      <th className="px-3 py-2 text-right">原始浮点占比</th>
                      <th className="px-3 py-2 text-right">系统归一(bp)</th>
                      <th className="px-3 py-2 text-right">生效比例(bp)</th>
                      <th className="px-3 py-2 text-right">人工偏差</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {(() => {
                      const totalAvg = selectedRatio.storeRatios.reduce(
                        (s, x) => s + x.hist7MonthAvgQty,
                        0,
                      );
                      return STORE_WAREHOUSE_COLUMNS.map((st) => {
                        const sr = selectedRatio.storeRatios.find(
                          (x) => x.storeWarehouseId === st.id,
                        );
                        if (!sr) return null;
                        const rawPct = totalAvg > 0 ? (sr.hist7MonthAvgQty / totalAvg) * 100 : 0;
                        const deltaBP = sr.manualRatioBP - sr.systemRatioBP;
                        return (
                          <tr key={st.id}>
                            <td className="px-3 py-2.5 font-medium text-slate-800">{st.fullName}</td>
                            <td className="px-3 py-2.5 text-right text-slate-700">
                              {sr.hist7MonthAvgQty.toFixed(1)} 件
                            </td>
                            <td className="px-3 py-2.5 text-right text-slate-500">
                              {rawPct.toFixed(4)}%
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                              {formatBasisPoints(sr.systemRatioBP)} ({sr.systemRatioBP})
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#1664FF]">
                              {formatBasisPoints(sr.manualRatioBP)} ({sr.manualRatioBP})
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">
                              {deltaBP === 0 ? (
                                <span className="text-[#86909C]">0bp</span>
                              ) : (
                                <span className={deltaBP > 0 ? 'text-[#1664FF]' : 'text-[#CB2634]'}>
                                  {deltaBP > 0 ? `+${deltaBP}bp` : `${deltaBP}bp`}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold tabular-nums">
                      <td className="px-3 py-2 text-slate-700">同组强制守恒校验</td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {selectedRatio.storeRatios
                          .reduce((s, x) => s + x.hist7MonthAvgQty, 0)
                          .toFixed(1)}{' '}
                        件
                      </td>
                      <td className="px-3 py-2 text-right text-slate-500">100.0000%</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">100.00% (10000)</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">
                        {formatBasisPoints(selectedRatio.totalBP)} ({selectedRatio.totalBP})
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-700">恒等校验 ✓</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="cascade" className="space-y-3">
              {(() => {
                const related = demandPlans.filter(
                  (d) =>
                    d.month === selectedRatio.month &&
                    d.baseMaterialCode === selectedRatio.baseMaterialCode,
                );
                if (related.length === 0) {
                  return (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs text-slate-500">
                      当前月份暂无该物料的下游门店 Demand 计划（该比例将在下次需求跑批时自动生效）。
                    </div>
                  );
                }
                return (
                  <div className="space-y-2.5">
                    {related.map((dp) => (
                      <div
                        key={dp.id}
                        className="rounded-xl border border-slate-200/80 p-3.5 text-xs tabular-nums"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">{dp.storeName}</span>
                          <span className="font-semibold text-[#1664FF]">
                            月生效 {formatNumber(dp.monthlyDemandQty)} 件
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-5 gap-1.5 text-center">
                          {dp.weeks.map((w) => (
                            <div
                              key={w.weekCode}
                              className="rounded border border-slate-100 bg-slate-50 py-1"
                            >
                              <div className="text-[11.5px] text-slate-400">{w.weekCode}</div>
                              <div className="font-semibold text-slate-800">{w.effectiveQty}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </TabsContent>

            <TabsContent value="audit" className="space-y-2">
              {auditLogs
                .filter(
                  (l) =>
                    l.module === 'allocation' &&
                    (l.action === 'ALLOCATION_RECALC_RATIO' ||
                      l.action === 'ALLOCATION_SAVE_MANUAL_RATIO'),
                )
                .slice(0, 8)
                .map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-slate-800">{log.operator}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-600">{log.summary}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              {auditLogs.filter(
                (l) =>
                  l.module === 'allocation' &&
                  (l.action === 'ALLOCATION_RECALC_RATIO' ||
                    l.action === 'ALLOCATION_SAVE_MANUAL_RATIO'),
              ).length === 0 && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 text-xs text-slate-500">
                  暂无分货比例重算或人工锁定审计记录；执行一次加权归一或保存操作后将实时归档于此。
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
