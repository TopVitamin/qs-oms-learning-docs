import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Container,
  Download,
  Edit3,
  ExternalLink,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Split,
  Trash2,
  Truck,
  Warehouse,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { TableActions } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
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
import { applyOmsAction } from '@/engine';
import {
  computeVehicleLinesMetrics,
  validateVehicleSchedule,
  VEHICLE_SPECS,
  type VehicleSchedulePayload,
} from '@/engine';
import { cn } from '@/lib/cn';
import { exportToCsv } from '@/lib/csvExport';
import { formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { VehicleDispatchPlan, VehicleType } from '@/types';
import {
  CENTRAL_WAREHOUSE_IDS,
  DISPATCH_7_DAY_WINDOW,
  formatPallets,
  formatWeightKg,
  getMaterialMeta,
  getWarehouseFullName,
  getWarehouseShortName,
  VEHICLE_PLAN_STATUS_META,
  useAllocationDispatch,
} from './allocationUtils';

type VehicleFilterTab = 'ALL' | 'BLOCKED' | 'VALIDATED' | 'DISPATCHED' | 'COMPLETED';

interface EditableLine {
  id: string;
  baseMaterialCode: string;
  qty: string;
  batchNo?: string;
}

const VEHICLE_TYPE_LIST: VehicleType[] = ['VAN_4M2', 'TRUCK_7M6', 'TRUCK_9M6'];

function nextDateString(dateStr: string, offsetDays = 1): string {
  const ts = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(ts)) return '2026-12-20';
  return new Date(ts + offsetDays * 86400_000).toISOString().slice(0, 10);
}

export function AllocationVehicleDispatchPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const dispatchWithToast = useAllocationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const vehiclePlans = store.allocation.vehiclePlans;
  const batchPlans = store.allocation.batchPlans;
  const transferOrders = store.allocation.transferOrders;
  const physicalWarehouses = store.master.physicalWarehouses;
  const baseMaterials = store.product.baseMaterials;
  const logicalInventories = store.inventory.logicalInventories;
  const auditLogs = store.ops.auditLogs;

  const physicalMaterials = useMemo(
    () => baseMaterials.filter((m) => m.materialType !== 'VIRTUAL_CARD'),
    [baseMaterials],
  );

  // 上区产能观察日期（默认聚焦含 44/40 托超产能样例的 2026-12-19）
  const [focusDate, setFocusDate] = useState<string>('2026-12-19');
  const [statusTab, setStatusTab] = useState<VehicleFilterTab>('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('ALL');

  // 详情抽屉
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<string>('lines');

  // 新建/编辑排车与三方校验弹窗
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editingSourceNo, setEditingSourceNo] = useState<string | null>(null);
  const [formBatchPlanId, setFormBatchPlanId] = useState<string>('NONE');
  const [formFromWhId, setFormFromWhId] = useState<string>('WH-EC-SH');
  const [formToWhId, setFormToWhId] = useState<string>('WH-ST-SH');
  const [formShipDate, setFormShipDate] = useState<string>('2026-12-20');
  const [formVehicleType, setFormVehicleType] = useState<VehicleType>('VAN_4M2');
  const [formLines, setFormLines] = useState<EditableLine[]>([
    { id: 'ln-1', baseMaterialCode: 'QS-GAN-140W', qty: '20' },
  ]);

  // 一键拆分为多车次弹窗
  const [splitTargetPlan, setSplitTargetPlan] = useState<VehicleDispatchPlan | null>(null);
  const [splitVehicleType, setSplitVehicleType] = useState<VehicleType>('TRUCK_7M6');
  const [splitCarCount, setSplitCarCount] = useState<number>(2);
  const [splitSpreadDates, setSplitSpreadDates] = useState<boolean>(true);
  const [splitClampToStock, setSplitClampToStock] = useState<boolean>(true);

  const selectedPlan = useMemo(
    () => vehiclePlans.find((v) => v.id === selectedPlanId) ?? null,
    [vehiclePlans, selectedPlanId],
  );

  // 支持从 #53 智能调拨执行工作台「锁定流转排车」带参进入预填
  useEffect(() => {
    const planId = searchParams.get('planId');
    if (!planId) return;
    const bp = batchPlans.find((b) => b.id === planId);
    if (bp) {
      const topStore = bp.storeAllocations[0];
      setEditingSourceNo(`来源批次计划 ${bp.planNo}`);
      setFormBatchPlanId(bp.id);
      setFormFromWhId(bp.fromWarehouseId);
      setFormToWhId(topStore?.storeWarehouseId ?? 'WH-ST-SH');
      setFormShipDate('2026-12-20');
      setFormVehicleType('VAN_4M2');
      setFormLines([
        {
          id: `ln-${Date.now()}`,
          baseMaterialCode: bp.baseMaterialCode,
          qty: String(Math.max(1, topStore?.allocatedQty ?? 10)),
          batchNo: topStore?.endingBatchNo,
        },
      ]);
      setEditorOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, batchPlans, setSearchParams]);

  // 上区：计算 3 大主仓 × 7日出库托数产能矩阵（区分已确认占容 vs 含草稿总占用）
  const warehouseCapacityMatrix = useMemo(() => {
    return CENTRAL_WAREHOUSE_IDS.map((whId) => {
      const wh = physicalWarehouses.find((w) => w.id === whId);
      const cap = wh?.dailyOutboundPalletCapacity ?? 40;

      const byDate = DISPATCH_7_DAY_WINDOW.map((dateStr) => {
        const dayPlans = vehiclePlans.filter(
          (vp) => vp.fromWarehouseId === whId && vp.shipDate === dateStr,
        );
        const committedPallets =
          Math.round(
            dayPlans
              .filter((vp) => vp.status !== 'DRAFT')
              .reduce((s, vp) => s + vp.totalPallets, 0) * 10,
          ) / 10;
        const draftPallets =
          Math.round(
            dayPlans
              .filter((vp) => vp.status === 'DRAFT')
              .reduce((s, vp) => s + vp.totalPallets, 0) * 10,
          ) / 10;
        const totalProjected = Math.round((committedPallets + draftPallets) * 10) / 10;
        const exceeded = totalProjected > cap;
        const loadPct = Math.round((totalProjected / Math.max(1, cap)) * 100);
        const blockedPlans = dayPlans.filter((vp) => !vp.validationResult.passed);

        return {
          dateStr,
          committedPallets,
          draftPallets,
          totalProjected,
          cap,
          exceeded,
          exceededBy: exceeded ? Math.round((totalProjected - cap) * 10) / 10 : 0,
          loadPct,
          planCount: dayPlans.length,
          blockedPlans,
        };
      });

      return {
        whId,
        shortName: getWarehouseShortName(physicalWarehouses, whId),
        fullName: wh?.name ?? whId,
        cap,
        byDate,
      };
    });
  }, [physicalWarehouses, vehiclePlans]);

  // 全部超产能日预警列表（开箱即命中 2026-12-19 华东中心仓 VD-20261216-0005 44托>40托）
  const overCapacityAlerts = useMemo(() => {
    const list: Array<{
      whId: string;
      whName: string;
      dateStr: string;
      committedPallets: number;
      draftPallets: number;
      totalProjected: number;
      cap: number;
      exceededBy: number;
      samplePlan?: VehicleDispatchPlan;
    }> = [];
    for (const whRow of warehouseCapacityMatrix) {
      for (const day of whRow.byDate) {
        if (day.exceeded) {
          list.push({
            whId: whRow.whId,
            whName: whRow.fullName,
            dateStr: day.dateStr,
            committedPallets: day.committedPallets,
            draftPallets: day.draftPallets,
            totalProjected: day.totalProjected,
            cap: day.cap,
            exceededBy: day.exceededBy,
            samplePlan: day.blockedPlans[0],
          });
        }
      }
    }
    return list;
  }, [warehouseCapacityMatrix]);

  // 3款车型统计
  const vehicleStats = useMemo(() => {
    return VEHICLE_TYPE_LIST.map((vType) => {
      const spec = VEHICLE_SPECS[vType];
      const plans = vehiclePlans.filter((vp) => vp.vehicleType === vType);
      const avgLoad =
        plans.length > 0
          ? Math.round(
              (plans.reduce((s, p) => s + p.palletLoadRatePercent, 0) / plans.length) * 10,
            ) / 10
          : 0;
      return { spec, count: plans.length, avgLoad };
    });
  }, [vehiclePlans]);

  // 排车表筛选与计数
  const tabCounts = useMemo(() => {
    return {
      ALL: vehiclePlans.length,
      BLOCKED: vehiclePlans.filter((v) => !v.validationResult.passed).length,
      VALIDATED: vehiclePlans.filter((v) => v.status === 'VALIDATED' && v.validationResult.passed)
        .length,
      DISPATCHED: vehiclePlans.filter((v) => v.status === 'DISPATCHED').length,
      COMPLETED: vehiclePlans.filter((v) => v.status === 'COMPLETED').length,
    };
  }, [vehiclePlans]);

  const filteredVehiclePlans = useMemo(() => {
    return vehiclePlans.filter((vp) => {
      if (warehouseFilter !== 'ALL' && vp.fromWarehouseId !== warehouseFilter) return false;
      if (statusTab === 'BLOCKED') return !vp.validationResult.passed;
      if (statusTab === 'VALIDATED') return vp.status === 'VALIDATED' && vp.validationResult.passed;
      if (statusTab === 'DISPATCHED') return vp.status === 'DISPATCHED';
      if (statusTab === 'COMPLETED') return vp.status === 'COMPLETED';
      return true;
    });
  }, [vehiclePlans, statusTab, warehouseFilter]);

  // 获取发货仓某物料实时可用库存
  const getWarehouseAvailableQty = (whId: string, materialCode: string): number => {
    const inv = logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === whId &&
        li.logicalType === 'GOOD_SUPPLY' &&
        li.baseMaterialCode === materialCode,
    );
    return inv?.availableQty ?? 0;
  };

  // 弹窗表单实时三方校验（直接复用引擎纯函数 validateVehicleSchedule）
  const liveFormPayload: VehicleSchedulePayload = useMemo(() => {
    return {
      batchPlanId: formBatchPlanId !== 'NONE' ? formBatchPlanId : undefined,
      fromWarehouseId: formFromWhId,
      toWarehouseId: formToWhId,
      shipDate: formShipDate,
      vehicleType: formVehicleType,
      lines: formLines.map((l) => ({
        baseMaterialCode: l.baseMaterialCode,
        qty: Math.max(0, Math.round(Number(l.qty) || 0)),
        batchNo: l.batchNo,
      })),
    };
  }, [formBatchPlanId, formFromWhId, formToWhId, formShipDate, formVehicleType, formLines]);

  const liveFormCheck = useMemo(
    () => validateVehicleSchedule(omsState, liveFormPayload),
    [omsState, liveFormPayload],
  );

  // 打开新建排车弹窗
  const openNewVehicleEditor = (presetVehicle?: VehicleType) => {
    setEditingSourceNo(null);
    setFormBatchPlanId('NONE');
    setFormFromWhId('WH-EC-SH');
    setFormToWhId('WH-ST-SH');
    setFormShipDate('2026-12-20');
    setFormVehicleType(presetVehicle ?? 'VAN_4M2');
    setFormLines([{ id: `ln-${Date.now()}`, baseMaterialCode: 'QS-GAN-140W', qty: '20' }]);
    setEditorOpen(true);
  };

  // 打开编辑已有排车弹窗（修改日期/车型/拟排量并重新走三方校验）
  const openEditVehicleEditor = (vp: VehicleDispatchPlan) => {
    setEditingSourceNo(`基于 ${vp.dispatchNo} 调整排车参数`);
    setFormBatchPlanId(vp.batchPlanId ?? 'NONE');
    setFormFromWhId(vp.fromWarehouseId);
    setFormToWhId(vp.toWarehouseId);
    setFormShipDate(vp.shipDate);
    setFormVehicleType(vp.vehicleType);
    setFormLines(
      vp.allocatedLines.map((l, idx) => ({
        id: `ln-${vp.id}-${idx}`,
        baseMaterialCode: l.baseMaterialCode,
        qty: String(l.qty),
        batchNo: l.batchNo,
      })),
    );
    setEditorOpen(true);
  };

  // 按发货仓真实可用库存一键对齐当前弹窗拟排量（方便从演示大托数一键修成可落单量）
  const handleClampEditorToAvailable = () => {
    const bp = formBatchPlanId !== 'NONE' ? batchPlans.find((b) => b.id === formBatchPlanId) : undefined;
    const storeRow = bp?.storeAllocations.find((s) => s.storeWarehouseId === formToWhId);
    const maxByBp = storeRow ? storeRow.allocatedQty : bp?.allocatableStockQty;

    setFormLines((prev) =>
      prev.map((l) => {
        const avail = getWarehouseAvailableQty(formFromWhId, l.baseMaterialCode);
        const cap = maxByBp !== undefined ? Math.min(avail, maxByBp) : avail;
        const cur = Math.round(Number(l.qty) || 0);
        const safe = Math.max(1, Math.min(cur, cap));
        return { ...l, qty: String(safe) };
      }),
    );
  };

  // 提交新建/编辑排车（含真实调用引擎三方强校验；可选立即落单生成调拨单）
  const handleSubmitVehicleForm = (andDispatchTransfer = false) => {
    const res = dispatchWithToast<VehicleDispatchPlan>(
      {
        type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
        payload: liveFormPayload,
        operator: '赵海峰',
      },
      {
        successTitle: '排车三方强校验全部通过',
        errorTitle: '排车三方容量强校验拦截',
      },
    );

    if (res.ok && res.data) {
      if (andDispatchTransfer) {
        dispatchWithToast(
          {
            type: 'ALLOCATION_DISPATCH_TO_TRANSFER',
            vehiclePlanId: res.data.id,
            operator: '赵海峰',
          },
          { successTitle: '已一键落单生成真实调拨单' },
        );
      }
      setEditorOpen(false);
    }
  };

  // 一键落单生成调拨单（对已通过行成功，对超限行验证引擎二次实时阻断！）
  const handleDispatchToTransfer = (vp: VehicleDispatchPlan) => {
    dispatchWithToast(
      {
        type: 'ALLOCATION_DISPATCH_TO_TRANSFER',
        vehiclePlanId: vp.id,
        operator: '赵海峰',
      },
      {
        successTitle: `排车 ${vp.dispatchNo} 已落单生成调拨单`,
        errorTitle: `排车 ${vp.dispatchNo} 三方校验未通过·严禁落单`,
      },
    );
  };

  // 一键拆分为多车次预览计划计算（累积模拟全部车次产能与核准余量，确保整组预览与实际提交严格一致）
  const splitPreviewCars = useMemo(() => {
    if (!splitTargetPlan) return [];
    const n = Math.max(2, Math.min(4, splitCarCount));
    const baseDate = splitTargetPlan.shipDate;
    const fromWhId = splitTargetPlan.fromWarehouseId;

    // 若关联批次计划，计算各物料在批次核准额度内的剩余可排上限
    const linkedBatch = splitTargetPlan.batchPlanId
      ? omsState.allocation.batchPlans.find((b) => b.id === splitTargetPlan.batchPlanId)
      : undefined;
    const usedBatchQtyMap = new Map<string, number>();
    if (linkedBatch) {
      for (const vp of omsState.allocation.vehiclePlans) {
        if (
          vp.batchPlanId === linkedBatch.id &&
          vp.toWarehouseId === splitTargetPlan.toWarehouseId &&
          vp.id !== splitTargetPlan.id &&
          vp.validationResult.passed
        ) {
          for (const al of vp.allocatedLines) {
            usedBatchQtyMap.set(
              al.baseMaterialCode,
              (usedBatchQtyMap.get(al.baseMaterialCode) ?? 0) + al.qty,
            );
          }
        }
      }
    }

    // 计算每物料拟拆总件数（可选对齐发货仓真实可用库存与批次核准余量）
    const normalizedLines = splitTargetPlan.allocatedLines.map((l) => {
      const avail = getWarehouseAvailableQty(fromWhId, l.baseMaterialCode);
      let cap = l.qty;
      if (splitClampToStock) {
        cap = Math.min(cap, Math.max(1, avail));
        if (linkedBatch && linkedBatch.baseMaterialCode === l.baseMaterialCode) {
          const storeAlloc = linkedBatch.storeAllocations.find(
            (sa) => sa.storeWarehouseId === splitTargetPlan.toWarehouseId,
          );
          if (storeAlloc && storeAlloc.allocatedQty > 0) {
            const remainQuota = Math.max(
              1,
              storeAlloc.allocatedQty - (usedBatchQtyMap.get(l.baseMaterialCode) ?? 0),
            );
            cap = Math.min(cap, remainQuota);
          }
        }
      }
      return { baseMaterialCode: l.baseMaterialCode, batchNo: l.batchNo, totalQty: cap };
    });

    // 在独立副本上逐车累积预检，确保同日多车次累计产能与库存冲突在预览阶段即精准暴露
    let simState = structuredClone(omsState);
    const cars: Array<{
      index: number;
      shipDate: string;
      vehicleType: VehicleType;
      payload: VehicleSchedulePayload;
      metrics: ReturnType<typeof computeVehicleLinesMetrics>;
      validation: ReturnType<typeof validateVehicleSchedule>['validation'];
    }> = [];

    for (let i = 0; i < n; i += 1) {
      const shipDate = splitSpreadDates ? nextDateString(baseDate, i + 1) : baseDate;
      const lines = normalizedLines
        .map((nl) => {
          const base = Math.floor(nl.totalQty / n);
          const rem = nl.totalQty % n;
          const qty = base + (i < rem ? 1 : 0);
          return { baseMaterialCode: nl.baseMaterialCode, batchNo: nl.batchNo, qty };
        })
        .filter((l) => l.qty > 0);

      const payload: VehicleSchedulePayload = {
        batchPlanId: splitTargetPlan.batchPlanId,
        fromWarehouseId: splitTargetPlan.fromWarehouseId,
        toWarehouseId: splitTargetPlan.toWarehouseId,
        shipDate,
        vehicleType: splitVehicleType,
        lines,
      };
      const check = validateVehicleSchedule(simState, payload);
      if (check.validation.passed) {
        const simRes = applyOmsAction(simState, {
          type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
          payload,
          operator: '排车拆单预演',
        });
        if (simRes.result.ok) {
          simState = simRes.state;
        }
      }
      cars.push({
        index: i + 1,
        shipDate,
        vehicleType: splitVehicleType,
        payload,
        metrics: check.metrics,
        validation: check.validation,
      });
    }
    return cars;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitTargetPlan, splitCarCount, splitVehicleType, splitSpreadDates, splitClampToStock, omsState]);

  // 确认执行一键拆车（先整组沙箱原子预检，任一车次不通过则整组拒绝，杜绝前车已存后车失败的半截脏态）
  const handleConfirmSplitCars = () => {
    if (!splitTargetPlan || splitPreviewCars.length === 0) return;

    let preflightState = structuredClone(omsState);
    for (const car of splitPreviewCars) {
      const preRes = applyOmsAction(preflightState, {
        type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
        payload: car.payload,
        operator: '排车拆单整组预检',
      });
      if (!preRes.result.ok) {
        pushToast({
          tone: 'error',
          title: `整组拆车拦截（第 ${car.index} 车次未通过三方校验）`,
          description: `${preRes.result.message}；本次未提交任何子车次，请调整车数或发运日期后重试。`,
        });
        return;
      }
      preflightState = preRes.state;
    }

    let createdCount = 0;
    const createdNos: string[] = [];

    for (const car of splitPreviewCars) {
      const res = dispatchWithToast<VehicleDispatchPlan>(
        {
          type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
          payload: car.payload,
          operator: '排车拆单助手',
        },
        { silentSuccess: true, errorTitle: `第 ${car.index} 车次三方校验拦截` },
      );
      if (res.ok && res.data) {
        createdCount += 1;
        createdNos.push(res.data.dispatchNo);
      } else {
        return;
      }
    }

    if (createdCount > 0) {
      pushToast({
        tone: 'success',
        title: `已成功拆分为 ${createdCount} 个合规车次`,
        description: `原排车 ${splitTargetPlan.dispatchNo} 已拆出 ${createdNos.join('、')}，全部通过三方容量校验，可直接落单生成调拨单`,
      });
      setSplitTargetPlan(null);
    }
  };

  // 导出 CSV
  const handleExportCsv = () => {
    exportToCsv('强盛OMS_排车发运与三方校验清单', filteredVehiclePlans, [
      { header: '排车单号', accessor: (r) => r.dispatchNo },
      { header: '发运日期', accessor: (r) => r.shipDate },
      { header: '发货仓', accessor: (r) => getWarehouseFullName(physicalWarehouses, r.fromWarehouseId) },
      { header: '目的仓', accessor: (r) => getWarehouseFullName(physicalWarehouses, r.toWarehouseId) },
      { header: '车型', accessor: (r) => VEHICLE_SPECS[r.vehicleType].label },
      { header: '总件数', accessor: (r) => r.totalQty },
      { header: '总箱数', accessor: (r) => r.totalCartons },
      { header: '总托数(0.5向上取整)', accessor: (r) => r.totalPallets.toFixed(1) },
      { header: '总重量(kg)', accessor: (r) => r.totalWeightKg.toFixed(1) },
      { header: '托数装载率(%)', accessor: (r) => r.palletLoadRatePercent.toFixed(1) },
      { header: '三方校验', accessor: (r) => (r.validationResult.passed ? '通过' : '拦截阻断') },
      { header: '状态', accessor: (r) => VEHICLE_PLAN_STATUS_META[r.status].label },
    ]);
    pushToast({ tone: 'success', title: 'CSV导出完成', description: `已导出 ${filteredVehiclePlans.length} 条排车计划` });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="排车发运与三方容量校验"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download />
              导出CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/inventory/transfers')}>
              <span>前往库存调拨台</span>
              <ExternalLink className="size-3.5" />
            </Button>
            <Button variant="primary" size="sm" onClick={() => openNewVehicleEditor()}>
              <Plus />
              新建排车与三方试算
            </Button>
          </>
        }
      />

      {/* 超产能红色脉冲顶部预警横幅（直观呈现种子超产能样例 VD-20261216-0005：44托 > 40托） */}
      {overCapacityAlerts.length > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50/90 p-3.5 shadow-xs">
          {overCapacityAlerts.map((al) => (
            <div
              key={`${al.whId}-${al.dateStr}`}
              className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white animate-pulse">
                  <ShieldAlert className="size-3.5" />
                </span>
                <div className="text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-rose-900">
                    <span>主仓日出库产能超限脉冲预警</span>
                    <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[11px] text-white tabular-nums">
                      {al.totalProjected.toFixed(1)} 托 / {al.cap} 托（超限 +{al.exceededBy.toFixed(1)} 托）
                    </span>
                    {al.samplePlan && (
                      <DocLink
                        docNo={al.samplePlan.dispatchNo}
                        docType="ALLOCATION_PLAN"
                        docId={al.samplePlan.id}
                        size="xs"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-rose-800">
                    {al.whName} 在 <span className="font-mono font-semibold">{al.dateStr}</span>{' '}
                    已确认排车 {al.committedPallets.toFixed(1)} 托 + 拟排草稿{' '}
                    {al.draftPallets.toFixed(1)} 托 = 累计 {al.totalProjected.toFixed(1)} 托，超出日产能上限{' '}
                    {al.cap} 托，系统已红字强阻断落单！
                  </p>
                </div>
              </div>
              {al.samplePlan && (
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => openEditVehicleEditor(al.samplePlan!)}
                  >
                    <Edit3 className="size-3" />
                    编辑改期/缩量
                  </Button>
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={() => {
                      setSplitTargetPlan(al.samplePlan!);
                      setSplitVehicleType('TRUCK_7M6');
                      setSplitCarCount(2);
                      setSplitSpreadDates(true);
                      setSplitClampToStock(true);
                    }}
                  >
                    <Split className="size-3" />
                    一键拆分为多车次
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 上区：左侧主仓7日出库托数产能进度条 + 右侧3款标准车型规格卡 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* 左侧 8 列：主仓 7 日出库产能监控 */}
        <Card className="xl:col-span-8">
          <CardHeader
            title="三大主仓 7 日出库托数产能监控（华东40托 / 华南35托 / 华北25托）"
            description="点击日期切换查看各主仓当日实时占用进度条，超限自动变红脉冲预警"
            bordered
            extra={
              <StatusPill tone="info" size="sm">
                <Calendar className="size-3" />
                聚焦日期：{focusDate}
              </StatusPill>
            }
          />
          <CardContent className="pt-4 space-y-4">
            {/* 7日快捷切换胶囊条 */}
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {DISPATCH_7_DAY_WINDOW.map((dateStr) => {
                const dayTotal =
                  Math.round(
                    warehouseCapacityMatrix.reduce((s, row) => {
                      const d = row.byDate.find((x) => x.dateStr === dateStr);
                      return s + (d?.totalProjected ?? 0);
                    }, 0) * 10,
                  ) / 10;
                const anyOver = warehouseCapacityMatrix.some(
                  (row) => row.byDate.find((x) => x.dateStr === dateStr)?.exceeded,
                );
                const isSelected = focusDate === dateStr;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setFocusDate(dateStr)}
                    className={cn(
                      'relative flex flex-col items-center rounded-lg border px-2 py-2 text-center transition-all tabular-nums',
                      isSelected
                        ? anyOver
                          ? 'border-rose-500 bg-rose-50 text-rose-800 ring-2 ring-rose-500/20'
                          : 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF] ring-2 ring-[#1664FF]/25'
                        : anyOver
                          ? 'border-rose-300 bg-rose-50/50 text-rose-700 hover:bg-rose-50'
                          : 'border-slate-200/80 bg-white text-slate-600 hover:border-slate-300',
                    )}
                  >
                    {anyOver && (
                      <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-rose-500 animate-pulse" />
                    )}
                    <span className="font-mono text-[11px] font-medium">{dateStr.slice(5)}</span>
                    <span className="mt-0.5 text-xs font-semibold">
                      {dayTotal > 0 ? `${dayTotal.toFixed(1)}托` : '0托'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 3 大主仓进度条详情 */}
            <div className="space-y-3">
              {warehouseCapacityMatrix.map((whRow) => {
                const day = whRow.byDate.find((d) => d.dateStr === focusDate) ?? whRow.byDate[0];
                const committedPct = Math.min(100, (day.committedPallets / whRow.cap) * 100);
                const draftPct = Math.min(
                  100 - committedPct,
                  (day.draftPallets / whRow.cap) * 100,
                );

                return (
                  <div
                    key={whRow.whId}
                    className={cn(
                      'rounded-xl border p-3.5 transition-all',
                      day.exceeded
                        ? 'border-rose-300 bg-rose-50/55 ring-1 ring-rose-300/60'
                        : 'border-slate-200/80 bg-slate-50/40',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Warehouse
                          className={cn(
                            'size-4',
                            day.exceeded ? 'text-rose-600 animate-pulse' : 'text-[#1664FF]',
                          )}
                        />
                        <span className="font-semibold text-slate-900">{whRow.fullName}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          日上限 {whRow.cap} 托
                        </span>
                        {day.exceeded && (
                          <StatusPill tone="danger" dot size="sm" className="animate-pulse">
                            超限 +{day.exceededBy.toFixed(1)} 托 · 阻断落单
                          </StatusPill>
                        )}
                      </div>
                      <div className="font-mono tabular-nums text-right">
                        <span
                          className={cn(
                            'font-bold',
                            day.exceeded
                              ? 'text-rose-600'
                              : day.loadPct >= 80
                                ? 'text-amber-600'
                                : 'text-slate-900',
                          )}
                        >
                          {day.totalProjected.toFixed(1)} / {whRow.cap.toFixed(1)} 托
                        </span>
                        <span className="ml-2 text-slate-500">({day.loadPct}%)</span>
                      </div>
                    </div>

                    {/* 双段进度条：已确认 + 草稿 */}
                    <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-slate-200/80 flex">
                      <div
                        className={cn(
                          'h-full transition-all',
                          day.exceeded ? 'bg-rose-500' : 'bg-[#1664FF]',
                        )}
                        style={{ width: `${committedPct}%` }}
                        title={`已确认占容：${day.committedPallets.toFixed(1)} 托`}
                      />
                      {day.draftPallets > 0 && (
                        <div
                          className={cn(
                            'h-full transition-all',
                            day.exceeded ? 'bg-rose-400 animate-pulse' : 'bg-amber-400',
                          )}
                          style={{ width: `${Math.max(draftPct, day.exceeded ? 12 : 0)}%` }}
                          title={`草稿拟排占容：${day.draftPallets.toFixed(1)} 托`}
                        />
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span>
                        已确认占容 {day.committedPallets.toFixed(1)} 托 · 草稿拟排{' '}
                        {day.draftPallets.toFixed(1)} 托 · 车次 {day.planCount} 趟
                      </span>
                      <span
                        className={cn(
                          'font-medium',
                          day.exceeded ? 'text-rose-600' : 'text-emerald-700',
                        )}
                      >
                        {day.exceeded
                          ? `超出日产能 ${day.exceededBy.toFixed(1)} 托`
                          : `剩余可用产能 ${(whRow.cap - day.totalProjected).toFixed(1)} 托`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* 右侧 4 列：3款标准车型规格卡 */}
        <Card className="xl:col-span-4">
          <CardHeader
            title="标准排车车型规格字典"
            description="强盛科技统一标准车型 · 点击按该车型试算排车"
            bordered
          />
          <CardContent className="pt-4 space-y-3">
            {vehicleStats.map(({ spec, count, avgLoad }) => (
              <div
                key={spec.type}
                onClick={() => openNewVehicleEditor(spec.type)}
                className="cursor-pointer rounded-xl border border-slate-200/80 bg-white p-3.5 transition-all hover:border-[#93B8FF] hover:bg-[#EEF4FF] hover:shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#1664FF]">
                      <Truck className="size-4" />
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{spec.label}</div>
                      <div className="font-mono text-[11px] text-slate-400">{spec.type}</div>
                    </div>
                  </div>
                  <StatusPill tone="neutral" size="sm">
                    已排 {count} 车
                  </StatusPill>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-[11.5px] text-slate-400">托盘上限</div>
                    <div className="font-semibold text-slate-900">{spec.maxPallets} 托</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11.5px] text-slate-400">核载重量</div>
                    <div className="font-semibold text-slate-900">
                      {formatNumber(spec.maxWeightKg)} kg
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{spec.typicalRoute}</span>
                  <span className="font-mono tabular-nums text-[#1664FF] font-medium">
                    均满载 {avgLoad.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* 下区：排车明细表与三方校验状态胶囊 */}
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-200/80 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <Tabs value={statusTab} onValueChange={(v) => setStatusTab(v as VehicleFilterTab)}>
            <TabsList variant="pills">
              <TabsTrigger value="ALL" badge={tabCounts.ALL}>
                全部排车
              </TabsTrigger>
              <TabsTrigger
                value="BLOCKED"
                badge={tabCounts.BLOCKED}
                badgeTone={tabCounts.BLOCKED > 0 ? 'danger' : 'neutral'}
              >
                三方拦截阻断
              </TabsTrigger>
              <TabsTrigger value="VALIDATED" badge={tabCounts.VALIDATED} badgeTone="info">
                待落单调拨
              </TabsTrigger>
              <TabsTrigger value="DISPATCHED" badge={tabCounts.DISPATCHED} badgeTone="special">
                已落单调拨
              </TabsTrigger>
              <TabsTrigger value="COMPLETED" badge={tabCounts.COMPLETED} badgeTone="success">
                已完成
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2">
            <Select value={warehouseFilter} onValueChange={setWarehouseFilter}>
              <SelectTrigger size="sm" className="w-[180px]">
                <SelectValue placeholder="发货主仓筛选" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">不限发货主仓</SelectItem>
                {CENTRAL_WAREHOUSE_IDS.map((whId) => (
                  <SelectItem key={whId} value={whId}>
                    {getWarehouseShortName(physicalWarehouses, whId)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredVehiclePlans.length === 0 ? (
            <EmptyState
              compact
              icon={<Container />}
              title="暂无匹配的排车计划"
              description="可切换状态筛选或点击右上角「新建排车与三方试算」创建排车单"
            />
          ) : (
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-xs font-medium text-slate-500">
                  <th className="px-4 py-2.5 whitespace-nowrap">排车单号 / 发运日</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">主仓 → 目的仓</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">标准车型</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">箱数 / 0.5向上取整托数</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">总重 / 装载率</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">三方校验（①总量 ②车容 ③日产能）</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">状态 / 关联调拨单</th>
                  <th className="px-4 py-2.5 text-left whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVehiclePlans.map((vp) => {
                  const vSpec = VEHICLE_SPECS[vp.vehicleType];
                  const val = vp.validationResult;
                  const statusMeta = VEHICLE_PLAN_STATUS_META[vp.status];
                  const weightRate = Math.round((vp.totalWeightKg / vSpec.maxWeightKg) * 1000) / 10;
                  const linkedTr = vp.transferOrderId
                    ? transferOrders.find((t) => t.id === vp.transferOrderId)
                    : undefined;
                  const isBlocked = !val.passed;

                  return (
                    <tr
                      key={vp.id}
                      className={cn(
                        'transition-colors',
                        isBlocked ? 'bg-rose-50/45 hover:bg-rose-50/70' : 'hover:bg-slate-50/80',
                      )}
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <DocLink
                            docNo={vp.dispatchNo}
                            docType="ALLOCATION_PLAN"
                            docId={vp.id}
                            label="智能排车单"
                          />
                        </div>
                        <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                          发运日：{vp.shipDate}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          含 {vp.allocatedLines.length} 行SKU · 共 {formatNumber(vp.totalQty)} 件
                        </div>
                        {/* 违规行红字逐项列出具体超限原因 */}
                        {isBlocked && val.alerts.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {val.alerts.map((al, i) => (
                              <div
                                key={i}
                                className="flex items-start gap-1.5 rounded-md border border-rose-300 bg-rose-100/90 px-2 py-1 text-[11px] font-medium text-rose-800 max-w-[300px]"
                              >
                                <AlertTriangle className="mt-0.5 size-3 shrink-0 text-rose-600" />
                                <span>{al.message}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top text-xs">
                        <div className="font-semibold text-slate-900">
                          {getWarehouseShortName(physicalWarehouses, vp.fromWarehouseId)}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          → {getWarehouseShortName(physicalWarehouses, vp.toWarehouseId)}
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top text-xs">
                        <div className="font-medium text-slate-800">{vSpec.label}</div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                          限 {vSpec.maxPallets}托 / {formatNumber(vSpec.maxWeightKg)}kg
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right align-top tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatPallets(vp.totalPallets)}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {formatNumber(vp.totalCartons)} 箱 · 上限 {vp.vehicleMaxPallets} 托
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right align-top tabular-nums">
                        <div className="font-medium text-slate-800">
                          {formatWeightKg(vp.totalWeightKg)}
                        </div>
                        <div className="mt-1 flex items-center justify-start gap-1.5 text-[11px]">
                          <span className="text-slate-400">托载</span>
                          <span
                            className={cn(
                              'font-semibold',
                              vp.palletLoadRatePercent > 100
                                ? 'text-[#CB2634]'
                                : vp.palletLoadRatePercent >= 80
                                  ? 'text-[#1664FF]'
                                  : 'text-[#4E5969]',
                            )}
                          >
                            {vp.palletLoadRatePercent.toFixed(1)}%
                          </span>
                          <span className="text-slate-300">|</span>
                          <span className="text-slate-400">重载 {weightRate}%</span>
                        </div>
                      </td>

                      {/* 三方校验状态胶囊组 */}
                      <td className="px-3 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusPill tone={val.totalQtyOk ? 'success' : 'danger'} size="sm">
                            {val.totalQtyOk ? (
                              <CheckCircle2 className="size-3" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            ①总量
                          </StatusPill>
                          <StatusPill tone={val.vehicleCapacityOk ? 'success' : 'danger'} size="sm">
                            {val.vehicleCapacityOk ? (
                              <CheckCircle2 className="size-3" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            ②车容
                          </StatusPill>
                          <StatusPill
                            tone={val.warehouseDailyCapacityOk ? 'success' : 'danger'}
                            size="sm"
                          >
                            {val.warehouseDailyCapacityOk ? (
                              <CheckCircle2 className="size-3" />
                            ) : (
                              <XCircle className="size-3" />
                            )}
                            ③日产能({val.warehouseDailyUsedPallets.toFixed(1)}/
                            {val.warehouseDailyCapPallets}托)
                          </StatusPill>
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <StatusPill
                          tone={isBlocked ? 'danger' : statusMeta.tone}
                          dot
                          size="sm"
                        >
                          {isBlocked ? '超限已阻断' : statusMeta.label}
                        </StatusPill>
                        {linkedTr && (
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <DocLink
                              docNo={linkedTr.transferNo}
                              docType="TRANSFER_ORDER"
                              docId={linkedTr.id}
                              size="xs"
                            />
                            <button
                              type="button"
                              onClick={() => navigate('/inventory/transfers')}
                              className="text-[11px] font-medium text-[#1664FF] hover:underline"
                            >
                              去调拨台
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-left align-top">
                        <TableActions
                          maxVisible={2}
                          items={[
                            {
                              key: 'dispatch',
                              label: '一键落单调拨',
                              tone: 'primary',
                              hidden: !(vp.status === 'VALIDATED' && val.passed),
                              onClick: () => handleDispatchToTransfer(vp),
                            },
                            {
                              key: 'block',
                              label: '阻断落单',
                              tone: 'danger',
                              hidden: !isBlocked,
                              onClick: () => handleDispatchToTransfer(vp),
                            },
                            {
                              key: 'split',
                              label: '拆多车次',
                              hidden: !isBlocked,
                              onClick: () => {
                                setSplitTargetPlan(vp);
                                setSplitVehicleType('TRUCK_7M6');
                                setSplitCarCount(2);
                                setSplitSpreadDates(true);
                                setSplitClampToStock(true);
                              },
                            },
                            {
                              key: 'edit',
                              label: '编辑',
                              hidden: vp.status === 'DISPATCHED' || vp.status === 'COMPLETED',
                              onClick: () => openEditVehicleEditor(vp),
                            },
                            {
                              key: 'detail',
                              label: '明细',
                              onClick: () => {
                                setSelectedPlanId(vp.id);
                                setDrawerTab('lines');
                              },
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* 新建 / 编辑排车与实时三方强校验弹窗 Dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              {editingSourceNo ? `排车参数调整与三方实时校验（${editingSourceNo}）` : '新建排车发运计划与三方实时校验'}
            </DialogTitle>
            <DialogDescription>
              修改发运日期、标准车型或拟排数量后，系统实时执行箱托向上0.5取整与三方容量硬校验；任一超限将红字阻断落单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {/* 基本路由与车型参数 */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  发货主仓
                </label>
                <Select value={formFromWhId} onValueChange={setFormFromWhId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CENTRAL_WAREHOUSE_IDS.map((whId) => (
                      <SelectItem key={whId} value={whId}>
                        {getWarehouseShortName(physicalWarehouses, whId)} (
                        {physicalWarehouses.find((w) => w.id === whId)?.dailyOutboundPalletCapacity ?? 40}托)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  收货目的仓 / 门店
                </label>
                <Select value={formToWhId} onValueChange={setFormToWhId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {physicalWarehouses
                      .filter((w) => w.id !== formFromWhId)
                      .map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  计划发运日期
                </label>
                <Input
                  inputSize="sm"
                  type="date"
                  mono
                  value={formShipDate}
                  onChange={(e) => setFormShipDate(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  标准车型
                </label>
                <Select
                  value={formVehicleType}
                  onValueChange={(v) => setFormVehicleType(v as VehicleType)}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VEHICLE_TYPE_LIST.map((vt) => (
                      <SelectItem key={vt} value={vt}>
                        {VEHICLE_SPECS[vt].label} ({VEHICLE_SPECS[vt].maxPallets}托/
                        {VEHICLE_SPECS[vt].maxWeightKg / 1000}t)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* 拟排 SKU 明细编辑区 */}
            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-3.5 py-2">
                <span className="text-xs font-semibold text-slate-700">
                  拟排物料明细（自动按箱规换算箱数、0.5托向上取整与重量）
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="xs" variant="secondary" onClick={handleClampEditorToAvailable}>
                    按可用库存一键对齐
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() =>
                      setFormLines((prev) => [
                        ...prev,
                        { id: `ln-${Date.now()}`, baseMaterialCode: 'QS-CBL-240W', qty: '50' },
                      ])
                    }
                  >
                    <Plus className="size-3" />
                    添加物料行
                  </Button>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {formLines.map((line, idx) => {
                  const computed = liveFormCheck.metrics.allocatedLines[idx];
                  const avail = getWarehouseAvailableQty(formFromWhId, line.baseMaterialCode);
                  const mat = getMaterialMeta(baseMaterials, line.baseMaterialCode);
                  const overAvail = (Number(line.qty) || 0) > avail;

                  return (
                    <div
                      key={line.id}
                      className="grid grid-cols-1 gap-2 px-3.5 py-2.5 sm:grid-cols-12 sm:items-center text-xs"
                    >
                      <div className="sm:col-span-5">
                        <Select
                          value={line.baseMaterialCode}
                          onValueChange={(val) =>
                            setFormLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, baseMaterialCode: val } : item,
                              ),
                            )
                          }
                        >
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
                        <div className="mt-0.5 text-[11.5px] text-slate-400 tabular-nums">
                          箱规：{mat?.unitsPerCarton ?? 20}件/箱 · {mat?.cartonsPerPallet ?? 24}箱/托 ·
                          仓可用 <strong className={overAvail ? 'text-rose-600' : 'text-emerald-700'}>{avail}</strong> 件
                        </div>
                      </div>

                      <div className="sm:col-span-3">
                        <Input
                          inputSize="sm"
                          mono
                          type="number"
                          min={1}
                          error={overAvail}
                          className="text-right font-semibold"
                          value={line.qty}
                          onChange={(e) =>
                            setFormLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, qty: e.target.value } : item,
                              ),
                            )
                          }
                        />
                      </div>

                      <div className="sm:col-span-3 text-right tabular-nums text-slate-600">
                        <div>
                          {computed?.cartons ?? 0} 箱 ·{' '}
                          <strong className="text-slate-900">
                            {(computed?.pallets ?? 0).toFixed(1)} 托
                          </strong>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatWeightKg(computed?.weightKg ?? 0)}
                        </div>
                      </div>

                      <div className="sm:col-span-1 text-right">
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={formLines.length <= 1}
                          onClick={() =>
                            setFormLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                        >
                          <Trash2 className="size-3.5 text-slate-400" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 实时三方校验结果卡片组 */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs tabular-nums">
              <div
                className={cn(
                  'rounded-lg border p-3',
                  liveFormCheck.validation.totalQtyOk
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                    : 'border-rose-300 bg-rose-50/80 text-rose-900',
                )}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>① 总量与仓可用库</span>
                  {liveFormCheck.validation.totalQtyOk ? (
                    <ShieldCheck className="size-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="size-4 text-rose-600" />
                  )}
                </div>
                <div className="mt-1">
                  拟排总件数：{formatNumber(liveFormCheck.metrics.totalQty)} 件
                </div>
              </div>

              <div
                className={cn(
                  'rounded-lg border p-3',
                  liveFormCheck.validation.vehicleCapacityOk
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                    : 'border-rose-300 bg-rose-50/80 text-rose-900',
                )}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>② 单车托数与载重</span>
                  {liveFormCheck.validation.vehicleCapacityOk ? (
                    <ShieldCheck className="size-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="size-4 text-rose-600" />
                  )}
                </div>
                <div className="mt-1">
                  {liveFormCheck.metrics.totalPallets.toFixed(1)} /{' '}
                  {VEHICLE_SPECS[formVehicleType].maxPallets} 托 ·{' '}
                  {liveFormCheck.metrics.totalWeightKg.toFixed(1)} /{' '}
                  {VEHICLE_SPECS[formVehicleType].maxWeightKg} kg
                </div>
              </div>

              <div
                className={cn(
                  'rounded-lg border p-3',
                  liveFormCheck.validation.warehouseDailyCapacityOk
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                    : 'border-rose-300 bg-rose-50/80 text-rose-900',
                )}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>③ 主仓当日托数产能</span>
                  {liveFormCheck.validation.warehouseDailyCapacityOk ? (
                    <ShieldCheck className="size-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="size-4 text-rose-600" />
                  )}
                </div>
                <div className="mt-1">
                  预计占容 {liveFormCheck.validation.warehouseDailyUsedPallets.toFixed(1)} /{' '}
                  {liveFormCheck.validation.warehouseDailyCapPallets} 托
                </div>
              </div>
            </div>

            {/* 违规红字明细阻断区 */}
            {!liveFormCheck.validation.passed && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                  <ShieldAlert className="size-4 text-rose-600" />
                  <span>三方容量强校验未通过（已阻断落单，请修正以下违规项）：</span>
                </div>
                {liveFormCheck.validation.alerts.map((al, i) => (
                  <div key={i} className="text-xs text-rose-700 pl-5">
                    • [{al.type}] {al.message}
                  </div>
                ))}
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setEditorOpen(false)}>
              取消
            </Button>
            {!liveFormCheck.validation.passed ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() => handleSubmitVehicleForm(false)}
              >
                验证引擎硬拦截（禁止落单）
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleSubmitVehicleForm(false)}
                >
                  保存校验通过排车
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleSubmitVehicleForm(true)}
                >
                  <Send />
                  通过并一键落单生成调拨单
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 一键拆分为多车次弹窗 Dialog */}
      <Dialog
        open={Boolean(splitTargetPlan)}
        onOpenChange={(open) => {
          if (!open) setSplitTargetPlan(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              一键拆分为多车次 · {splitTargetPlan?.dispatchNo}
            </DialogTitle>
            <DialogDescription>
              将超单车容量或超主仓日产能的排车计划自动拆分为多个合规车次，并顺延发运日期规避单日产能瓶颈。
            </DialogDescription>
          </DialogHeader>
          {splitTargetPlan && (
            <DialogBody className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    拆分车次数
                  </label>
                  <Select
                    value={String(splitCarCount)}
                    onValueChange={(v) => setSplitCarCount(Number(v))}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="2">拆为 2 个车次</SelectItem>
                      <SelectItem value="3">拆为 3 个车次</SelectItem>
                      <SelectItem value="4">拆为 4 个车次</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    拆后承运车型
                  </label>
                  <Select
                    value={splitVehicleType}
                    onValueChange={(v) => setSplitVehicleType(v as VehicleType)}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VEHICLE_TYPE_LIST.map((vt) => (
                        <SelectItem key={vt} value={vt}>
                          {VEHICLE_SPECS[vt].label} ({VEHICLE_SPECS[vt].maxPallets}托)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col justify-end gap-1.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={splitSpreadDates}
                      onCheckedChange={(v) => setSplitSpreadDates(v === true)}
                    />
                    <span>顺延至后续可用日期发运</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={splitClampToStock}
                      onCheckedChange={(v) => setSplitClampToStock(v === true)}
                    />
                    <span>自动对齐发货仓实时可用库存</span>
                  </label>
                </div>
              </div>

              <div className="space-y-2.5">
                {splitPreviewCars.map((car) => (
                  <div
                    key={car.index}
                    className={cn(
                      'rounded-xl border p-3 text-xs tabular-nums',
                      car.validation.passed
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-rose-300 bg-rose-50/70',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          拆分车次 #{car.index}
                        </span>
                        <span className="font-mono text-slate-600">{car.shipDate}</span>
                        <span>{VEHICLE_SPECS[car.vehicleType].label}</span>
                      </div>
                      <StatusPill tone={car.validation.passed ? 'success' : 'danger'} dot size="sm">
                        {car.validation.passed ? '三方校验通过 ✓' : '仍存在超限'}
                      </StatusPill>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-slate-600">
                      <span>
                        共 {formatNumber(car.metrics.totalQty)} 件 · {car.metrics.totalCartons} 箱 ·{' '}
                        <strong>{car.metrics.totalPallets.toFixed(1)} 托</strong> ·{' '}
                        {formatWeightKg(car.metrics.totalWeightKg)}
                      </span>
                      <span>
                        当日预计占容 {car.validation.warehouseDailyUsedPallets.toFixed(1)} /{' '}
                        {car.validation.warehouseDailyCapPallets} 托
                      </span>
                    </div>
                    {!car.validation.passed && (
                      <div className="mt-1 text-rose-700">
                        {car.validation.alerts.map((a) => a.message).join('；')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setSplitTargetPlan(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={splitPreviewCars.some((c) => !c.validation.passed)}
              onClick={handleConfirmSplitCars}
            >
              <Split />
              确认拆分并生成 {splitPreviewCars.length} 个合规车次
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 右侧详情抽屉：车次SKU箱托清单 + 三方校验逐项明细 + 调拨单与日志 */}
      <DetailDrawer
        open={Boolean(selectedPlan)}
        onOpenChange={(open) => {
          if (!open) setSelectedPlanId(null);
        }}
        size="lg"
        title={selectedPlan ? `排车发运详情 · ${selectedPlan.dispatchNo}` : '排车详情'}
        docNo={selectedPlan?.dispatchNo}
        status={
          selectedPlan ? (
            <StatusPill
              tone={
                selectedPlan.validationResult.passed
                  ? VEHICLE_PLAN_STATUS_META[selectedPlan.status].tone
                  : 'danger'
              }
              dot
              size="sm"
            >
              {selectedPlan.validationResult.passed
                ? VEHICLE_PLAN_STATUS_META[selectedPlan.status].label
                : '三方校验阻断'}
            </StatusPill>
          ) : undefined
        }
        footer={
          selectedPlan && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setSelectedPlanId(null)}>
                关闭
              </Button>
              {selectedPlan.status === 'VALIDATED' && selectedPlan.validationResult.passed && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleDispatchToTransfer(selectedPlan)}
                >
                  <Send />
                  一键落单生成调拨单
                </Button>
              )}
            </>
          )
        }
      >
        {selectedPlan && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="lines" badge={selectedPlan.allocatedLines.length}>
                车次SKU与箱托清单
              </TabsTrigger>
              <TabsTrigger value="validation">三方校验逐项明细</TabsTrigger>
              <TabsTrigger value="transfer">关联调拨单与日志</TabsTrigger>
            </TabsList>

            <TabsContent value="lines" className="space-y-3">
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left font-medium text-slate-500">
                      <th className="px-3 py-2">基础物料 / 批次</th>
                      <th className="px-3 py-2 text-right">件数</th>
                      <th className="px-3 py-2 text-right">箱数</th>
                      <th className="px-3 py-2 text-right">托数(0.5取整)</th>
                      <th className="px-3 py-2 text-right">重量(kg)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {selectedPlan.allocatedLines.map((l, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold text-slate-900">
                            {l.baseMaterialCode}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {getMaterialMeta(baseMaterials, l.baseMaterialCode)?.name ?? ''}
                            {l.batchNo ? ` · 批次 ${l.batchNo}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right">{formatNumber(l.qty)}</td>
                        <td className="px-3 py-2.5 text-right">{formatNumber(l.cartons)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#1664FF]">
                          {l.pallets.toFixed(1)} 托
                        </td>
                        <td className="px-3 py-2.5 text-right">{formatWeightKg(l.weightKg)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold tabular-nums">
                      <td className="px-3 py-2 text-slate-700">合计</td>
                      <td className="px-3 py-2 text-right">{formatNumber(selectedPlan.totalQty)}</td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(selectedPlan.totalCartons)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#1664FF]">
                        {selectedPlan.totalPallets.toFixed(1)} 托 ({selectedPlan.palletLoadRatePercent}%)
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatWeightKg(selectedPlan.totalWeightKg)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="validation" className="space-y-3 text-xs tabular-nums">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200/80 p-3">
                  <div className="text-slate-400">① 总量与仓可用</div>
                  <div className="mt-1">
                    <StatusPill
                      tone={selectedPlan.validationResult.totalQtyOk ? 'success' : 'danger'}
                      dot
                    >
                      {selectedPlan.validationResult.totalQtyOk ? '通过' : '超限阻断'}
                    </StatusPill>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 p-3">
                  <div className="text-slate-400">② 车型托数与载重</div>
                  <div className="mt-1">
                    <StatusPill
                      tone={selectedPlan.validationResult.vehicleCapacityOk ? 'success' : 'danger'}
                      dot
                    >
                      {selectedPlan.validationResult.vehicleCapacityOk ? '通过' : '超载阻断'}
                    </StatusPill>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200/80 p-3">
                  <div className="text-slate-400">③ 主仓当日托数产能</div>
                  <div className="mt-1">
                    <StatusPill
                      tone={
                        selectedPlan.validationResult.warehouseDailyCapacityOk
                          ? 'success'
                          : 'danger'
                      }
                      dot
                    >
                      {selectedPlan.validationResult.warehouseDailyUsedPallets.toFixed(1)} /{' '}
                      {selectedPlan.validationResult.warehouseDailyCapPallets} 托
                    </StatusPill>
                  </div>
                </div>
              </div>

              {selectedPlan.validationResult.alerts.length > 0 ? (
                <div className="space-y-2">
                  {selectedPlan.validationResult.alerts.map((al, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800"
                    >
                      <span className="font-mono font-semibold">[{al.type}]</span> {al.message}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-emerald-800">
                  全部三方硬校验项均已通过，满足安全发运与库存锁库条件。
                </div>
              )}
            </TabsContent>

            <TabsContent value="transfer" className="space-y-3 text-xs">
              {selectedPlan.transferOrderId ? (
                (() => {
                  const tr = transferOrders.find((t) => t.id === selectedPlan.transferOrderId);
                  return (
                    <div className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-slate-500">已生成正式仓间调拨单</div>
                        <div className="mt-1">
                          <DocLink
                            docNo={tr?.transferNo ?? selectedPlan.transferOrderId}
                            docType="TRANSFER_ORDER"
                            docId={selectedPlan.transferOrderId}
                          />
                        </div>
                      </div>
                      <Button
                        size="xs"
                        variant="primary"
                        onClick={() => {
                          setSelectedPlanId(null);
                          navigate('/inventory/transfers');
                        }}
                      >
                        前往库存调拨台
                        <ExternalLink className="size-3" />
                      </Button>
                    </div>
                  );
                })()
              ) : (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-slate-500">
                  尚未落单生成调拨单（需三方校验全绿通过后点击「一键落单生成调拨单」）。
                </div>
              )}

              <div className="space-y-1.5">
                {auditLogs
                  .filter(
                    (l) =>
                      l.module === 'allocation' &&
                      (l.summary.includes(selectedPlan.dispatchNo) ||
                        l.action.includes('VEHICLE') ||
                        l.action.includes('DISPATCH')),
                  )
                  .slice(0, 6)
                  .map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-2 rounded bg-slate-50 px-2.5 py-2"
                    >
                      <span>{log.summary}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
              </div>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
