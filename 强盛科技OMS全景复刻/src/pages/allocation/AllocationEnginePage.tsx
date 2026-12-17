import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Boxes,
  Cpu,
  ExternalLink,
  Info,
  Layers,
  Play,
  RotateCcw,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { TableActions } from '@/components/oms';
import {
  Button,
  Card,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  EmptyState,
  Input,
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
import { remainingDaysUntil } from '@/engine';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AllocationBatchPlan, AllocationScenario, AllocationWeekCode } from '@/types';
import {
  BATCH_ALERT_META,
  BATCH_PLAN_STATUS_META,
  CENTRAL_WAREHOUSE_IDS,
  getBatchGanttStyle,
  getDioHealthMeta,
  getFallbackCenterWarehouseId,
  getMaterialMeta,
  getWarehouseFullName,
  getWarehouseShortName,
  SCENARIO_META,
  STORE_WAREHOUSE_COLUMNS,
  useAllocationDispatch,
} from './allocationUtils';

const SCENARIO_ORDER: AllocationScenario[] = [
  'SEVERE_SHORTAGE',
  'SHORTAGE',
  'BALANCED',
  'SURPLUS',
];

const WEEK_CODES: AllocationWeekCode[] = ['W1', 'W2', 'W3', 'W4', 'W5'];

export function AllocationEnginePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const dispatchWithToast = useAllocationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const batchPlans = useOmsStore((s) => s.allocation.batchPlans);
  const demandPlans = useOmsStore((s) => s.allocation.demandPlans);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const batches = useOmsStore((s) => s.inventory.batches);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const alerts = useOmsStore((s) => s.ops.alerts);

  // 算法运行参数
  const [runMonth] = useState<string>('2026-12');
  const [runFromWhId, setRunFromWhId] = useState<string>('WH-EC-SH');
  const [runMaterialCode, setRunMaterialCode] = useState<string>('QS-PB-20K');

  // 当前聚焦计划与3步Tab
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => batchPlans[0]?.id ?? '');
  const [activeStep, setActiveStep] = useState<string>('step1');
  const [diagScope, setDiagScope] = useState<'ACTIVE' | 'ALL'>('ALL');
  const [detailOpen, setDetailOpen] = useState<boolean>(false);

  // Step1 人工复核量草稿（key = `${planId}:${storeWhId}`）
  const [allocDrafts, setAllocDrafts] = useState<Record<string, string>>({});

  // 滞销品反向调拨弹窗
  const [reverseDialogOpen, setReverseDialogOpen] = useState<boolean>(false);
  const [reverseFromStoreId, setReverseFromStoreId] = useState<string>('WH-ST-BJ');
  const [reverseToCenterId, setReverseToCenterId] = useState<string>('WH-NC-BJ');
  const [reverseMaterialCode, setReverseMaterialCode] = useState<string>('QS-HUB-MINI');
  const [reverseQty, setReverseQty] = useState<string>('6');

  // 支持从 #55 DIO 报表一键跳转带参打开滞销反向调拨弹窗
  useEffect(() => {
    const revStore = searchParams.get('reverseStore');
    const revSku = searchParams.get('reverseSku');
    if (revStore && revSku) {
      setReverseFromStoreId(revStore);
      setReverseToCenterId(getFallbackCenterWarehouseId(revStore));
      setReverseMaterialCode(revSku);
      const revQtyParam = searchParams.get('reverseQty');
      if (revQtyParam) setReverseQty(revQtyParam);
      setReverseDialogOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const activePlan = useMemo(
    () => batchPlans.find((b) => b.id === selectedPlanId) ?? batchPlans[0] ?? null,
    [batchPlans, selectedPlanId],
  );

  // 实物物料列表（排除虚拟卡券）
  const physicalMaterials = useMemo(
    () => baseMaterials.filter((m) => m.materialType !== 'VIRTUAL_CARD'),
    [baseMaterials],
  );

  // 一键跑总量→批次算法
  const handleRunEngine = () => {
    const res = dispatchWithToast<AllocationBatchPlan>(
      {
        type: 'ALLOCATION_RUN_BATCH_ENGINE',
        month: runMonth,
        fromWarehouseId: runFromWhId,
        baseMaterialCode: runMaterialCode,
        operator: '赵海峰',
      },
      { successTitle: '总量→FEFO批次算法执行完成' },
    );
    if (res.ok && res.data) {
      setSelectedPlanId(res.data.id);
    }
  };

  // 获取门店草稿编辑值
  const getStoreAllocInput = (plan: AllocationBatchPlan, storeWhId: string, fallback: number) => {
    const key = `${plan.id}:${storeWhId}`;
    return key in allocDrafts ? allocDrafts[key] : String(fallback);
  };

  // 计算当前计划门店分配合计与是否超可调拨库存
  const activePlanAllocSummary = useMemo(() => {
    if (!activePlan) return { totalAllocated: 0, exceeded: false, diff: 0 };
    const totalAllocated = activePlan.storeAllocations.reduce((sum, sa) => {
      const raw = getStoreAllocInput(activePlan, sa.storeWarehouseId, sa.allocatedQty);
      const num = Number(raw);
      return sum + (Number.isFinite(num) && num >= 0 ? num : sa.allocatedQty);
    }, 0);
    return {
      totalAllocated,
      exceeded: totalAllocated > activePlan.allocatableStockQty,
      diff: totalAllocated - activePlan.allocatableStockQty,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlan, allocDrafts]);

  // 提交单店核准复核量微调
  const handleCommitStoreAlloc = (plan: AllocationBatchPlan, storeWhId: string, fallback: number) => {
    const key = `${plan.id}:${storeWhId}`;
    const raw = key in allocDrafts ? allocDrafts[key] : String(fallback);
    const num = Number(raw);
    if (!Number.isInteger(num) || num < 0) {
      pushToast({
        tone: 'error',
        title: '数量格式错误',
        description: '人工复核调拨量必须为非负整数',
      });
      return;
    }

    const res = dispatchWithToast<AllocationBatchPlan>(
      {
        type: 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY',
        batchPlanId: plan.id,
        storeWarehouseId: storeWhId,
        allocatedQty: num,
        operator: '赵海峰',
      },
      {
        successTitle: '门店核准调拨量已更新并重算DIO',
        errorTitle: '超中心仓可调拨总量拦截',
      },
    );

    if (res.ok) {
      setAllocDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  // 反向调拨门店实时可用库存
  const reverseStoreAvailQty = useMemo(() => {
    const inv = logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === reverseFromStoreId &&
        li.logicalType === 'GOOD_SUPPLY' &&
        li.baseMaterialCode === reverseMaterialCode,
    );
    return inv?.availableQty ?? 0;
  }, [logicalInventories, reverseFromStoreId, reverseMaterialCode]);

  // 提交滞销品反向调拨
  const handleSubmitReverseTransfer = () => {
    const qty = Number(reverseQty);
    if (!Number.isInteger(qty) || qty <= 0) {
      pushToast({ tone: 'error', title: '数量校验失败', description: '反向调拨数量须为正整数' });
      return;
    }
    const res = dispatchWithToast(
      {
        type: 'TRANSFER_CREATE',
        fromWarehouseId: reverseFromStoreId,
        toWarehouseId: reverseToCenterId,
        lines: [{ baseMaterialCode: reverseMaterialCode, qty }],
        operator: '滞销品反向调拨台',
      },
      { successTitle: '滞销品反向调拨单已创建并锁库' },
    );
    if (res.ok) {
      setReverseDialogOpen(false);
    }
  };

  // 当前计划中心仓可用批次列表（供 Step2 展示）
  const activeCenterBatches = useMemo(() => {
    if (!activePlan) return [];
    return batches
      .filter(
        (b) =>
          b.physicalWarehouseId === activePlan.fromWarehouseId &&
          b.baseMaterialCode === activePlan.baseMaterialCode &&
          b.qty > 0,
      )
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  }, [batches, activePlan]);

  // Step2 甘特图：缺货行置顶排序 + 批次色板
  const ganttRows = useMemo(() => {
    if (!activePlan) return { rows: [], batchColors: new Map<string, number>() };
    const paletteMap = new Map<string, number>();

    const enriched = activePlan.storeAllocations.map((sa) => {
      const dPlan = demandPlans.find(
        (d) =>
          d.month === activePlan.month &&
          d.baseMaterialCode === activePlan.baseMaterialCode &&
          d.storeWarehouseId === sa.storeWarehouseId,
      );
      const totalShortage = (sa.weekBatchPlan ?? []).reduce((s, w) => s + w.shortageQty, 0);
      const hasAlert = sa.imbalanceAlerts.length > 0;
      const isUrgent = totalShortage > 0 || sa.imbalanceAlerts.includes('BATCH_SHORTAGE');

      // 预注册色板保证一致
      (sa.weekBatchPlan ?? []).forEach((w) => {
        if (w.batchNo) getBatchGanttStyle(w.batchNo, paletteMap);
      });

      return { sa, dPlan, totalShortage, hasAlert, isUrgent };
    });

    // 缺货行强制置顶，其次有异常告警行，最后按净需求降序
    enriched.sort((a, b) => {
      if (a.totalShortage !== b.totalShortage) return b.totalShortage - a.totalShortage;
      if (Number(a.hasAlert) !== Number(b.hasAlert)) return Number(b.hasAlert) - Number(a.hasAlert);
      return b.sa.netDemandQty - a.sa.netDemandQty;
    });

    return { rows: enriched, batchColors: paletteMap };
  }, [activePlan, demandPlans]);

  // Step3 批次异常诊断汇总条目
  const diagnosticItems = useMemo(() => {
    const targetPlans = diagScope === 'ACTIVE' && activePlan ? [activePlan] : batchPlans;
    const list: Array<{
      key: string;
      plan: AllocationBatchPlan;
      storeWarehouseId: string;
      storeName: string;
      alertType: 'BATCH_INVERSION' | 'CONTINUOUS_CROSS_MONTH' | 'BATCH_SHORTAGE';
      evidence: string;
      inversionDays?: number;
      storeExistingBatchNo?: string;
      plannedBatchNo?: string;
    }> = [];

    for (const plan of targetPlans) {
      for (const sa of plan.storeAllocations) {
        for (const alertType of sa.imbalanceAlerts) {
          let evidence = BATCH_ALERT_META[alertType].ruleDesc;
          let inversionDays: number | undefined;
          let storeExistingBatchNo: string | undefined;
          let plannedBatchNo = sa.endingBatchNo;

          if (alertType === 'BATCH_INVERSION') {
            const storeBatch = batches
              .filter(
                (b) =>
                  b.physicalWarehouseId === sa.storeWarehouseId &&
                  b.baseMaterialCode === plan.baseMaterialCode &&
                  b.qty > 0,
              )
              .sort((a, b) => a.manufacturedAt.localeCompare(b.manufacturedAt))[0];
            const centerBatch = batches.find(
              (b) =>
                b.physicalWarehouseId === plan.fromWarehouseId &&
                b.baseMaterialCode === plan.baseMaterialCode &&
                (plannedBatchNo ? b.batchNo === plannedBatchNo : !b.nearExpiryAlert),
            );
            if (storeBatch && centerBatch) {
              inversionDays = Math.floor(
                (Date.parse(centerBatch.manufacturedAt) - Date.parse(storeBatch.manufacturedAt)) /
                  86400_000,
              );
              storeExistingBatchNo = storeBatch.batchNo;
              plannedBatchNo = centerBatch.batchNo;
              evidence = `${getWarehouseShortName(physicalWarehouses, plan.fromWarehouseId)}拟发批次 ${centerBatch.batchNo}（生产日 ${centerBatch.manufacturedAt}）晚于${getWarehouseShortName(physicalWarehouses, sa.storeWarehouseId)}现存批次 ${storeBatch.batchNo}（生产日 ${storeBatch.manufacturedAt}）共 ${inversionDays} 天（≥ 15天倒置红线）`;
            }
          } else if (alertType === 'CONTINUOUS_CROSS_MONTH') {
            const weekBatches = (sa.weekBatchPlan ?? [])
              .filter((w) => w.batchNo)
              .map((w) => `${w.weekCode}:${w.batchNo}`);
            evidence = `未来周消耗轨迹 [${weekBatches.join(' → ')}] 跨越不同生产月份批次，需在门店执行 FEFO 分区上货`;
          } else if (alertType === 'BATCH_SHORTAGE') {
            const totalShort = (sa.weekBatchPlan ?? []).reduce((s, w) => s + w.shortageQty, 0);
            evidence = `中心仓未临期有效批次库存不足，门店 W3~W5 累计断供缺口 ${totalShort} 件（净需求 ${sa.netDemandQty} 件 / 已分配 ${sa.allocatedQty} 件）`;
          }

          list.push({
            key: `${plan.id}-${sa.storeWarehouseId}-${alertType}`,
            plan,
            storeWarehouseId: sa.storeWarehouseId,
            storeName: sa.storeName,
            alertType,
            evidence,
            inversionDays,
            storeExistingBatchNo,
            plannedBatchNo,
          });
        }
      }
    }
    return list;
  }, [diagScope, activePlan, batchPlans, batches, physicalWarehouses]);

  const diagCounts = useMemo(() => {
    return {
      total: diagnosticItems.length,
      inversion: diagnosticItems.filter((d) => d.alertType === 'BATCH_INVERSION').length,
      crossMonth: diagnosticItems.filter((d) => d.alertType === 'CONTINUOUS_CROSS_MONTH').length,
      shortage: diagnosticItems.filter((d) => d.alertType === 'BATCH_SHORTAGE').length,
    };
  }, [diagnosticItems]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="智能调拨执行工作台（总量→FEFO批次）"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setReverseDialogOpen(true)}
            >
              <RotateCcw />
              滞销品反向调拨
            </Button>
            {activePlan && (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  navigate(`/allocation/dispatch-vehicles?planId=${encodeURIComponent(activePlan.id)}`)
                }
              >
                <Truck />
                <span>锁定流转排车</span>
                <ArrowRight />
              </Button>
            )}
          </>
        }
      />

      {/* 顶部算法执行触发台 */}
      <Card>
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                调出中心/区域主仓
              </label>
              <Select value={runFromWhId} onValueChange={setRunFromWhId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CENTRAL_WAREHOUSE_IDS.map((whId) => (
                    <SelectItem key={whId} value={whId}>
                      {getWarehouseFullName(physicalWarehouses, whId)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                目标基础物料（支持 FEFO 效期 / SN 唯一码）
              </label>
              <Select value={runMaterialCode} onValueChange={setRunMaterialCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {physicalMaterials.map((m) => (
                    <SelectItem key={m.code} value={m.code}>
                      {m.code} · {m.name.slice(0, 14)} {m.batchManaged ? '[FEFO]' : m.snManaged ? '[SN]' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                调拨计划账期
              </label>
              <Input inputSize="sm" mono value={runMonth} disabled />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="primary" size="sm" onClick={handleRunEngine}>
              <Play />
              一键跑总量→批次算法
            </Button>
            {activePlan && (
              <Button variant="secondary" size="sm" onClick={() => setDetailOpen(true)}>
                <Info />
                推导与审计抽屉
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* 已生成调拨批次计划切换卡片带 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {batchPlans.slice(0, 6).map((bp) => {
          const isSelected = bp.id === activePlan?.id;
          const sc = SCENARIO_META[bp.scenario];
          const stMeta = BATCH_PLAN_STATUS_META[bp.status];
          const alertCount = bp.storeAllocations.reduce(
            (s, sa) => s + sa.imbalanceAlerts.length,
            0,
          );
          const mat = getMaterialMeta(baseMaterials, bp.baseMaterialCode);

          return (
            <div
              key={bp.id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedPlanId(bp.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedPlanId(bp.id);
                }
              }}
              className={cn(
                'cursor-pointer rounded-xl border bg-white p-3.5 transition-all',
                isSelected
                  ? 'border-[#1664FF] ring-2 ring-[#1664FF]/25 shadow-sm'
                  : 'border-slate-200/80 hover:border-slate-300',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <DocLink
                  docNo={bp.planNo}
                  docType="ALLOCATION_PLAN"
                  docId={bp.id}
                  label="总量与FEFO批次计划"
                  size="xs"
                />
                <StatusPill tone={stMeta.tone} dot size="sm">
                  {stMeta.label}
                </StatusPill>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                    {bp.baseMaterialCode}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {mat?.name ?? bp.baseMaterialCode}
                  </div>
                </div>
                <StatusPill tone={sc.tone} size="sm">
                  {sc.label} · R={bp.supplyDemandRatio.toFixed(2)}
                </StatusPill>
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] tabular-nums">
                <span className="text-slate-500">
                  {getWarehouseShortName(physicalWarehouses, bp.fromWarehouseId)} · 可调{' '}
                  <strong className="text-slate-800">{bp.allocatableStockQty}</strong> / 需{' '}
                  <strong className="text-slate-800">{bp.totalDemandQty}</strong>
                </span>
                {alertCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                    <AlertTriangle className="size-3" />
                    {alertCount} 项异常
                  </span>
                ) : (
                  <span className="text-emerald-600 font-medium">批次健康 ✓</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 主 3-Step / 3-Tab 深度工作台 */}
      {!activePlan ? (
        <Card padding="lg">
          <EmptyState
            icon={<Cpu />}
            title="暂无调拨批次计划"
            description="请选择发货主仓与物料，点击「一键跑总量→批次算法」生成调拨方案"
          />
        </Card>
      ) : (
        <Card>
          <div className="border-b border-slate-200/80 px-4 pt-3">
            <Tabs value={activeStep} onValueChange={setActiveStep}>
              <TabsList variant="underline">
                <TabsTrigger value="step1">
                  Step 1 · 调拨总量决策与四场景
                </TabsTrigger>
                <TabsTrigger value="step2">
                  Step 2 · FEFO批次 W1~W5 消耗甘特图
                </TabsTrigger>
                <TabsTrigger
                  value="step3"
                  badge={diagCounts.total}
                  badgeTone={diagCounts.total > 0 ? 'danger' : 'success'}
                >
                  Step 3 · 批次异常诊断看板
                </TabsTrigger>
              </TabsList>

              {/* ==================== STEP 1：总量决策与四场景 ==================== */}
              <TabsContent value="step1" className="pb-4 space-y-4">
                {/* 中心仓可调拨量推导公式卡 */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        中心仓可调拨总量数学推导公式
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        ({getWarehouseFullName(physicalWarehouses, activePlan.fromWarehouseId)} ·{' '}
                        {activePlan.baseMaterialCode})
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#1664FF]">
                      可调拨量 = 实物 − 在途SO − 在途DO + 在途PO + 已部署
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-6 tabular-nums">
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-right">
                      <div className="text-[11px] text-slate-400 text-left">实物库存 (H)</div>
                      <div className="mt-1 text-base font-semibold text-slate-900">
                        {formatNumber(activePlan.onHandQty)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-right">
                      <div className="text-[11px] text-slate-400 text-left">− 在途SO预占</div>
                      <div className="mt-1 text-base font-semibold text-rose-600">
                        -{formatNumber(activePlan.openSoQty)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-right">
                      <div className="text-[11px] text-slate-400 text-left">− 在途DO调拨</div>
                      <div className="mt-1 text-base font-semibold text-amber-600">
                        -{formatNumber(activePlan.openDoQty)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-right">
                      <div className="text-[11px] text-slate-400 text-left">+ 在途PO/调入</div>
                      <div className="mt-1 text-base font-semibold text-emerald-600">
                        +{formatNumber(activePlan.inTransitQty)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-right">
                      <div className="text-[11px] text-slate-400 text-left">+ 已部署量</div>
                      <div className="mt-1 text-base font-semibold text-sky-600">
                        +{formatNumber(activePlan.deployedQty)}
                      </div>
                    </div>
                    <div className="rounded-lg border-2 border-[#BFD5FF] bg-[#EEF4FF] p-2.5 text-right">
                      <div className="text-[11px] font-semibold text-[#1664FF] text-left">
                        = 可调拨总量
                      </div>
                      <div className="mt-1 text-lg font-bold text-[#1664FF]">
                        {formatNumber(activePlan.allocatableStockQty)} 件
                      </div>
                    </div>
                  </div>
                </div>

                {/* 四场景彩色标尺 */}
                <div className="rounded-xl border border-slate-200/80 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        供需四场景判定标尺
                      </span>
                      <StatusPill tone={SCENARIO_META[activePlan.scenario].tone} dot>
                        当前命中：{SCENARIO_META[activePlan.scenario].label}
                      </StatusPill>
                    </div>
                    <div className="font-mono text-xs tabular-nums text-slate-600">
                      供需比 R = {activePlan.allocatableStockQty} / {activePlan.totalDemandQty} ={' '}
                      <strong className="text-slate-900">
                        {activePlan.supplyDemandRatio.toFixed(2)}
                      </strong>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {SCENARIO_ORDER.map((scKey) => {
                      const meta = SCENARIO_META[scKey];
                      const active = activePlan.scenario === scKey;
                      return (
                        <div
                          key={scKey}
                          className={cn(
                            'rounded-lg border p-2.5 transition-all',
                            active
                              ? cn(meta.badgeBg, 'ring-2 ring-offset-1 ring-[#1664FF]/25')
                              : 'border-slate-200/70 bg-slate-50/50 opacity-65',
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">{meta.label}</span>
                            <span className="font-mono text-[11px]">{meta.ratioRange}</span>
                          </div>
                          <p className="mt-1 text-[11px] leading-4 opacity-90">{meta.strategyDesc}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 门店分配明细与人工复核量微调 */}
                <div className="rounded-xl border border-slate-200/80 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-800">
                      门店建议调拨量与人工复核微调（实时校验不超过中心仓可调拨总量）
                    </span>
                    <div className="flex items-center gap-2 text-xs tabular-nums">
                      <span
                        className={cn(
                          'font-semibold',
                          activePlanAllocSummary.exceeded ? 'text-rose-600' : 'text-emerald-700',
                        )}
                      >
                        合计核准：{formatNumber(activePlanAllocSummary.totalAllocated)} /{' '}
                        {formatNumber(activePlan.allocatableStockQty)} 件
                      </span>
                      {activePlanAllocSummary.exceeded && (
                        <StatusPill tone="danger" size="sm">
                          超可调拨上限 +{activePlanAllocSummary.diff} 件
                        </StatusPill>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-white text-left text-xs font-medium text-slate-500">
                          <th className="px-4 py-2.5">体验店门店仓</th>
                          <th className="px-3 py-2.5 text-right">门店当前可用</th>
                          <th className="px-3 py-2.5 text-right">未来周净需求</th>
                          <th className="px-3 py-2.5 text-right">算法建议量</th>
                          <th className="px-3 py-2.5 text-right min-w-[175px]">人工复核核准量</th>
                          <th className="px-3 py-2.5 text-right">调拨后DIO</th>
                          <th className="px-3 py-2.5">期末效期批次</th>
                          <th className="px-4 py-2.5">FEFO异常标记</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {activePlan.storeAllocations.map((sa) => {
                          const inputVal = getStoreAllocInput(
                            activePlan,
                            sa.storeWarehouseId,
                            sa.allocatedQty,
                          );
                          const isDirty = `${activePlan.id}:${sa.storeWarehouseId}` in allocDrafts;
                          const dioMeta = getDioHealthMeta(sa.dioDays);
                          return (
                            <tr key={sa.storeWarehouseId} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 font-medium text-slate-900">
                                {sa.storeName}
                              </td>
                              <td className="px-3 py-3 text-right text-slate-600">
                                {formatNumber(sa.currentStoreAvailableQty)}
                              </td>
                              <td className="px-3 py-3 text-right text-slate-700">
                                {formatNumber(sa.netDemandQty)}
                              </td>
                              <td className="px-3 py-3 text-right font-medium text-[#1664FF]">
                                {formatNumber(sa.suggestedQty)}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <Input
                                    inputSize="sm"
                                    mono
                                    type="number"
                                    min={0}
                                    step={1}
                                    error={activePlanAllocSummary.exceeded}
                                    className="h-8 w-[76px] text-right font-semibold"
                                    value={inputVal}
                                    onChange={(e) =>
                                      setAllocDrafts((prev) => ({
                                        ...prev,
                                        [`${activePlan.id}:${sa.storeWarehouseId}`]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        handleCommitStoreAlloc(
                                          activePlan,
                                          sa.storeWarehouseId,
                                          sa.allocatedQty,
                                        );
                                      }
                                    }}
                                  />
                                  <TableActions
                                    maxVisible={1}
                                    items={[
                                      {
                                        key: 'commit',
                                        label: '复核',
                                        tone: isDirty ? 'primary' : 'secondary',
                                        onClick: () =>
                                          handleCommitStoreAlloc(
                                            activePlan,
                                            sa.storeWarehouseId,
                                            sa.allocatedQty,
                                          ),
                                      },
                                    ]}
                                  />
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right">
                                <StatusPill tone={dioMeta.tone} dot size="sm">
                                  {sa.dioDays} 天
                                </StatusPill>
                              </td>
                              <td className="px-3 py-3 font-mono text-xs text-slate-600">
                                {sa.endingBatchNo ? (
                                  <div>
                                    <div className="font-medium text-slate-800">
                                      {sa.endingBatchNo}
                                    </div>
                                    <div className="text-[11.5px] text-slate-400">
                                      至 {sa.endingBatchExpiry}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">非效期管控</span>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                {sa.imbalanceAlerts.length === 0 ? (
                                  <StatusPill tone="success" size="sm">
                                    正常
                                  </StatusPill>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {sa.imbalanceAlerts.map((al) => (
                                      <StatusPill
                                        key={al}
                                        tone={BATCH_ALERT_META[al].tone}
                                        size="sm"
                                      >
                                        {BATCH_ALERT_META[al].label}
                                      </StatusPill>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </TabsContent>

              {/* ==================== STEP 2：FEFO批次 W1~W5 消耗甘特图 ==================== */}
              <TabsContent value="step2" className="pb-4 space-y-4">
                {/* 主仓 FEFO 批次可用池概览 */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <Boxes className="size-4 text-[#1664FF]" />
                      <span>
                        主仓可用 FEFO 效期批次池（
                        {getWarehouseShortName(physicalWarehouses, activePlan.fromWarehouseId)} ·{' '}
                        {activePlan.baseMaterialCode}）
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      按效期升序优先分配，门店调拨自动屏蔽剩余 ≤ 90 天临期预警批次
                    </span>
                  </div>
                  {activeCenterBatches.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      当前物料 {activePlan.baseMaterialCode} 为非效期批次管控物料（按 SN 唯一码或件数管理），下方按周需求展示消耗进度条。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {activeCenterBatches.map((b) => {
                        const remDays = remainingDaysUntil(b.expiryDate, '2026-12-16T10:00:00+08:00');
                        const avail = Math.max(0, b.qty - b.allocatedQty - b.detainedQty);
                        return (
                          <div
                            key={b.id}
                            className={cn(
                              'rounded-lg border p-2.5 text-xs tabular-nums',
                              b.nearExpiryAlert
                                ? 'border-rose-200 bg-rose-50/70'
                                : b.detainedQty > 0
                                  ? 'border-amber-200 bg-amber-50/60'
                                  : 'border-slate-200/80 bg-white',
                            )}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-semibold text-slate-900">
                                {b.batchNo}
                              </span>
                              {b.nearExpiryAlert ? (
                                <StatusPill tone="danger" size="sm">
                                  临期余 {remDays} 天·隔离
                                </StatusPill>
                              ) : b.detainedQty > 0 ? (
                                <StatusPill tone="warning" size="sm">
                                  扣留 {b.detainedQty} 件
                                </StatusPill>
                              ) : (
                                <StatusPill tone="success" size="sm">
                                  可用余 {remDays} 天
                                </StatusPill>
                              )}
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                              <span>生产 {b.manufacturedAt}</span>
                              <span>
                                可配 <strong className="text-slate-900">{avail}</strong> / 在库 {b.qty}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* FEFO W1~W5 消耗甘特条（缺货行置顶） */}
                <div className="rounded-xl border border-slate-200/80 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                      <ArrowUpDown className="size-3.5 text-rose-600" />
                      <span>门店 W1~W5 FEFO 批次跨周消耗甘特矩阵（缺货及异常门店自动置顶）</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <span className="size-2.5 rounded-xs bg-emerald-200 border border-emerald-400" />
                        W1~W2 过去周PGI已耗
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#1664FF]">
                        <span className="size-2.5 rounded-xs bg-[#EEF4FF] border border-[#1664FF]" />
                        W3~W5 FEFO批次分配
                      </span>
                      <span className="inline-flex items-center gap-1 text-rose-700">
                        <span className="size-2.5 rounded-xs bg-rose-200 border border-rose-400" />
                        红色断供缺口
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-white text-left font-medium text-slate-500">
                          <th className="px-4 py-2.5 min-w-[185px]">门店仓（缺货置顶）</th>
                          {WEEK_CODES.map((wc) => (
                            <th key={wc} className="px-2.5 py-2.5 min-w-[140px]">
                              {wc} {wc === 'W1' || wc === 'W2' ? '· 过去周' : '· FEFO模拟'}
                            </th>
                          ))}
                          <th className="px-3 py-2.5 text-right whitespace-nowrap">累计缺口</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ganttRows.rows.map(({ sa, dPlan, totalShortage, isUrgent }) => (
                          <tr
                            key={sa.storeWarehouseId}
                            className={cn(
                              isUrgent && 'bg-rose-50/35',
                              'hover:bg-slate-50/70 transition-colors',
                            )}
                          >
                            <td
                              className={cn(
                                'px-4 py-3 align-top',
                                isUrgent && 'border-l-[3px] border-l-rose-500',
                              )}
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900">
                                  {getWarehouseShortName(physicalWarehouses, sa.storeWarehouseId)}
                                </span>
                                {totalShortage > 0 && (
                                  <StatusPill tone="danger" size="sm">
                                    缺货置顶
                                  </StatusPill>
                                )}
                              </div>
                              <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                                核准 {sa.allocatedQty} 件 · DIO {sa.dioDays}天
                              </div>
                              {sa.imbalanceAlerts.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {sa.imbalanceAlerts.map((al) => (
                                    <StatusPill
                                      key={al}
                                      tone={BATCH_ALERT_META[al].tone}
                                      size="sm"
                                    >
                                      {BATCH_ALERT_META[al].label}
                                    </StatusPill>
                                  ))}
                                </div>
                              )}
                            </td>

                            {WEEK_CODES.map((wc) => {
                              const demandWeek = dPlan?.weeks.find((w) => w.weekCode === wc);
                              const batchWeek = sa.weekBatchPlan?.find((w) => w.weekCode === wc);

                              // W1 / W2 过去周
                              if (demandWeek?.isPastWeek || wc === 'W1' || wc === 'W2') {
                                const qty = demandWeek?.effectiveQty ?? 0;
                                return (
                                  <td key={wc} className="px-2.5 py-2.5 align-top">
                                    <div className="rounded-md border border-[#E5E8EF] bg-[#F7F9FC] px-2 py-1.5 tabular-nums">
                                      <div className="flex items-center justify-between text-[11px] text-[#4E5969] font-medium">
                                        <span>PGI 已消耗</span>
                                        <span>{qty} 件</span>
                                      </div>
                                      <div className="mt-1 h-1.5 w-full rounded-full bg-[#E5E8EF] overflow-hidden">
                                        <div className="h-full w-full bg-[#1664FF]" />
                                      </div>
                                    </div>
                                  </td>
                                );
                              }

                              // W3 ~ W5 FEFO 批次消耗条
                              const demandQty = batchWeek?.demandQty ?? demandWeek?.effectiveQty ?? 0;
                              const shortageQty = batchWeek?.shortageQty ?? 0;
                              const coveredQty = Math.max(0, demandQty - shortageQty);
                              const coverPct =
                                demandQty > 0 ? Math.round((coveredQty / demandQty) * 100) : 100;
                              const batchStyle = getBatchGanttStyle(
                                batchWeek?.batchNo,
                                ganttRows.batchColors,
                              );

                              return (
                                <td key={wc} className="px-2.5 py-2.5 align-top tabular-nums">
                                  <div className="space-y-1.5">
                                    {coveredQty > 0 && (
                                      <div
                                        className={cn(
                                          'rounded-md border px-2 py-1.5',
                                          batchWeek?.batchNo
                                            ? batchStyle
                                            : 'border-[#BFD5FF] bg-[#EEF4FF] text-[#1664FF]',
                                        )}
                                      >
                                        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                                          <span className="font-mono truncate">
                                            {batchWeek?.batchNo ?? '常规库存'}
                                          </span>
                                          <span>{coveredQty}件</span>
                                        </div>
                                        <div className="mt-1 h-1.5 w-full rounded-full bg-white/70 overflow-hidden">
                                          <div
                                            className="h-full rounded-full bg-current opacity-70"
                                            style={{ width: `${coverPct}%` }}
                                          />
                                        </div>
                                      </div>
                                    )}
                                    {shortageQty > 0 && (
                                      <div className="rounded-md border border-rose-300 bg-rose-100/80 px-2 py-1 text-[11px] font-semibold text-rose-800 flex items-center justify-between">
                                        <span>断供缺口</span>
                                        <span>-{shortageQty} 件</span>
                                      </div>
                                    )}
                                    {demandQty === 0 && shortageQty === 0 && (
                                      <div className="rounded-md border border-dashed border-slate-200 px-2 py-2 text-center text-[11px] text-slate-400">
                                        无需求
                                      </div>
                                    )}
                                  </div>
                                </td>
                              );
                            })}

                            <td className="px-3 py-3 text-right align-top tabular-nums">
                              {totalShortage > 0 ? (
                                <span className="font-bold text-[#CB2634]">
                                  -{totalShortage} 件
                                </span>
                              ) : (
                                <span className="font-medium text-[#4E5969]">0 件 ✓</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </TabsContent>

              {/* ==================== STEP 3：批次异常诊断看板 ==================== */}
              <TabsContent value="step3" className="pb-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <KpiCard
                    label="BATCH_INVERSION · 批次倒置(≥15天)"
                    value={`${diagCounts.inversion} 处`}
                    subtext="拟发新批次晚于门店现存旧批次 ≥ 15天"
                    icon={<AlertOctagon />}
                    tone={diagCounts.inversion > 0 ? 'danger' : 'success'}
                  />
                  <KpiCard
                    label="CONTINUOUS_CROSS_MONTH · 连续跨月"
                    value={`${diagCounts.crossMonth} 处`}
                    subtext="相邻周次消耗跨越不同生产月份批次"
                    icon={<Layers />}
                    tone={diagCounts.crossMonth > 0 ? 'warning' : 'success'}
                  />
                  <KpiCard
                    label="BATCH_SHORTAGE · 断供告警"
                    value={`${diagCounts.shortage} 处`}
                    subtext="中心仓未临期有效批次库存不足以覆盖周需"
                    icon={<ShieldAlert />}
                    tone={diagCounts.shortage > 0 ? 'danger' : 'success'}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Button
                      size="xs"
                      variant={diagScope === 'ALL' ? 'primary' : 'secondary'}
                      onClick={() => setDiagScope('ALL')}
                    >
                      查看全部调拨计划异常
                    </Button>
                    <Button
                      size="xs"
                      variant={diagScope === 'ACTIVE' ? 'primary' : 'secondary'}
                      onClick={() => setDiagScope('ACTIVE')}
                    >
                      仅看当前计划 ({activePlan.planNo})
                    </Button>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => navigate('/inventory/batch-sn')}
                  >
                    <span>前往效期批次台账</span>
                    <ExternalLink className="size-3" />
                  </Button>
                </div>

                {diagnosticItems.length === 0 ? (
                  <EmptyState
                    compact
                    title="未检出 FEFO 批次异常"
                    description="当前所选调拨计划全部效期批次流转健康，无倒置、跨月或断供风险"
                  />
                ) : (
                  <div className="space-y-3">
                    {diagnosticItems.map((item) => {
                      const meta = BATCH_ALERT_META[item.alertType];
                      return (
                        <div
                          key={item.key}
                          className={cn(
                            'rounded-xl border p-4 space-y-2',
                            meta.borderClass,
                            meta.bgClass,
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusPill tone={meta.tone} dot>
                                {item.alertType} · {meta.label}
                              </StatusPill>
                              <DocLink
                                docNo={item.plan.planNo}
                                docType="ALLOCATION_PLAN"
                                docId={item.plan.id}
                                size="xs"
                              />
                              <span className="font-mono text-xs font-semibold text-slate-900">
                                {item.plan.baseMaterialCode}
                              </span>
                              <span className="text-xs text-slate-600">→ {item.storeName}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {item.alertType === 'BATCH_INVERSION' && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => {
                                    setReverseFromStoreId(item.storeWarehouseId);
                                    setReverseToCenterId(
                                      getFallbackCenterWarehouseId(item.storeWarehouseId),
                                    );
                                    setReverseMaterialCode(item.plan.baseMaterialCode);
                                    setReverseQty('4');
                                    setReverseDialogOpen(true);
                                  }}
                                >
                                  <RotateCcw className="size-3" />
                                  旧批反向退仓
                                </Button>
                              )}
                              {item.alertType === 'BATCH_SHORTAGE' && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => navigate('/supply-promo/purchase-orders')}
                                >
                                  去采购补货
                                </Button>
                              )}
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => {
                                  setSelectedPlanId(item.plan.id);
                                  setActiveStep('step2');
                                }}
                              >
                                定位甘特图
                              </Button>
                            </div>
                          </div>
                          <div className="text-xs font-medium text-slate-800">{item.evidence}</div>
                          <div className="text-[11px] text-slate-600">
                            处置建议：{meta.suggestion}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </Card>
      )}

      {/* 滞销品反向调拨弹窗 Dialog */}
      <Dialog open={reverseDialogOpen} onOpenChange={setReverseDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>滞销品 / 旧批次反向调拨至中心仓</DialogTitle>
            <DialogDescription>
              将线下体验店滞销高 DIO 库存或临期旧批次反向调回区域中心仓统筹消化，提交后真实创建调拨单并锁定门店可用库存。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  调出门店仓（滞销方）
                </label>
                <Select
                  value={reverseFromStoreId}
                  onValueChange={(val) => {
                    setReverseFromStoreId(val);
                    setReverseToCenterId(getFallbackCenterWarehouseId(val));
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STORE_WAREHOUSE_COLUMNS.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        {st.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  退回目标中心/区域仓
                </label>
                <Select value={reverseToCenterId} onValueChange={setReverseToCenterId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CENTRAL_WAREHOUSE_IDS.map((whId) => (
                      <SelectItem key={whId} value={whId}>
                        {getWarehouseFullName(physicalWarehouses, whId)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  滞销基础物料 SKU
                </label>
                <Select value={reverseMaterialCode} onValueChange={setReverseMaterialCode}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {physicalMaterials.map((m) => (
                      <SelectItem key={m.code} value={m.code}>
                        {m.code} · {m.name.slice(0, 12)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  反向调拨件数（门店当前可用：{formatNumber(reverseStoreAvailQty)} 件）
                </label>
                <Input
                  inputSize="sm"
                  mono
                  type="number"
                  min={1}
                  max={Math.max(1, reverseStoreAvailQty)}
                  value={reverseQty}
                  onChange={(e) => setReverseQty(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs text-[#1664FF]">
              创建后将在 <span className="font-mono font-semibold">/inventory/transfers</span> 生成正式{' '}
              <span className="font-mono font-semibold">TR-*</span> 调拨单并实时预占门店正品仓可用库存，确保六口径数学守恒。
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setReverseDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSubmitReverseTransfer}>
              确认发起反向调拨
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 右侧 DetailDrawer：推导明细与偏离日志 */}
      <DetailDrawer
        open={detailOpen && Boolean(activePlan)}
        onOpenChange={setDetailOpen}
        size="lg"
        title={activePlan ? `算法推导与诊断日志 · ${activePlan.planNo}` : '算法详情'}
        docNo={activePlan?.planNo}
        status={
          activePlan ? (
            <StatusPill tone={SCENARIO_META[activePlan.scenario].tone} dot size="sm">
              {SCENARIO_META[activePlan.scenario].label}
            </StatusPill>
          ) : undefined
        }
      >
        {activePlan && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2 tabular-nums">
              <div className="font-semibold text-slate-800">中心仓可调拨量六项明细快照</div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-400">实物库存 (onHand)</div>
                  <div className="font-semibold text-slate-900">{activePlan.onHandQty} 件</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-400">在途SO预占</div>
                  <div className="font-semibold text-rose-600">-{activePlan.openSoQty} 件</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-400">在途DO调拨</div>
                  <div className="font-semibold text-amber-600">-{activePlan.openDoQty} 件</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-400">在途PO/调入</div>
                  <div className="font-semibold text-emerald-600">+{activePlan.inTransitQty} 件</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-400">已部署量</div>
                  <div className="font-semibold text-sky-600">+{activePlan.deployedQty} 件</div>
                </div>
                <div className="rounded bg-[#EEF4FF] p-2">
                  <div className="text-[#1664FF]">净可调拨总量</div>
                  <div className="font-bold text-[#1664FF]">{activePlan.allocatableStockQty} 件</div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2">
              <div className="font-semibold text-slate-800">相关异常告警记录</div>
              {alerts
                .filter((a) => a.alertType === 'ALERT_BATCH_INVERSION')
                .slice(0, 5)
                .map((al) => (
                  <div
                    key={al.id}
                    className="rounded-lg border border-rose-200 bg-rose-50/50 px-3 py-2"
                  >
                    <div className="font-semibold text-rose-800">{al.title}</div>
                    <div className="mt-0.5 text-slate-600">{al.detail}</div>
                  </div>
                ))}
              {alerts.filter((a) => a.alertType === 'ALERT_BATCH_INVERSION').length === 0 && (
                <p className="text-slate-400">暂无批次倒置告警事件</p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2">
              <div className="font-semibold text-slate-800">调拨引擎执行审计日志</div>
              {auditLogs
                .filter((l) => l.module === 'allocation')
                .slice(0, 8)
                .map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-2 rounded bg-slate-50 px-2.5 py-2"
                  >
                    <div>
                      <span className="font-medium text-slate-700">{log.operator}</span>
                      <span className="mx-1 text-slate-300">·</span>
                      <span className="text-slate-600">{log.summary}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
