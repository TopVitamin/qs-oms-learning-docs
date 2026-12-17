/**
 * 强盛科技全渠道OMS中台 - 智能调拨五环节四生成器核心算法引擎
 * 零 React / Zustand 依赖，严格遵循权威裁定 8：
 * - 分货比例 10000bp 最大余数法自动归一 + 人工修改非 10000bp 红字硬拦截
 * - Demand W1~W5 周节奏拆分 + 过去周 PGI 回填 + 超额自 W5 向前倒扣至 0
 * - 总量四场景 + 门店周 DIO 阶梯覆盖天数 + FEFO 批次三类异常诊断（倒置>=15天/连续跨月/断供）
 * - 排车三方强校验（总量 <= 核准量 & 仓可用 / 单车 <= VAN_4M2|TRUCK_7M6|TRUCK_9M6 / 仓日托数产能上限）+ 落单生成真实 TransferOrder
 */

import type {
  AllocationBatchPlan,
  AllocationScenario,
  AllocationWeekCode,
  BatchImbalanceAlertType,
  DocumentRef,
  OmsAction,
  OmsStoreState,
  StoreDemandWeekItem,
  TransferOrder,
  VehicleDispatchPlan,
  VehicleDispatchValidationResult,
  VehicleSpec,
  VehicleType,
} from '@/types';
import {
  allocateBasisPointsLargestRemainder,
  appendAlert,
  appendAuditLog,
  ceilHalf,
  EngineOutcome,
  failResult,
  findGoodLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
} from './helpers';
import { applyInventoryEvent, remainingDaysUntil } from './inventoryEngine';

/** 权威裁定 8：强盛科技标准化车型字典 */
export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  VAN_4M2: {
    type: 'VAN_4M2',
    label: '4.2米厢式货车',
    maxPallets: 6,
    maxWeightKg: 4000,
    typicalRoute: '同城门店补货',
  },
  TRUCK_7M6: {
    type: 'TRUCK_7M6',
    label: '7.6米恒温干线车',
    maxPallets: 12,
    maxWeightKg: 10000,
    typicalRoute: '跨市区域补货',
  },
  TRUCK_9M6: {
    type: 'TRUCK_9M6',
    label: '9.6米大型干线车',
    maxPallets: 18,
    maxWeightKg: 18000,
    typicalRoute: '大促中心仓间调拨',
  },
};

const WEEK_CODES: AllocationWeekCode[] = ['W1', 'W2', 'W3', 'W4', 'W5'];

// ==================== 算法 2：Demand 周节奏展开与 PGI 超额末周倒扣 ====================

export function recalculateDemandWeeks(
  monthlyDemandQty: number,
  weekWeightsBP: [number, number, number, number, number],
  existingWeeks?: StoreDemandWeekItem[],
): StoreDemandWeekItem[] {
  const safeMonthly = Math.max(0, Math.round(monthlyDemandQty));
  // 使用最大余数法严格保证 sum(rawPlanned) === safeMonthly，杜绝小月需求四舍五入超额
  const rawPlanned = allocateBasisPointsLargestRemainder(weekWeightsBP, safeMonthly);

  const weeks: StoreDemandWeekItem[] = WEEK_CODES.map((code, idx) => {
    const prev = existingWeeks?.find((w) => w.weekCode === code);
    const isPastWeek = prev?.isPastWeek ?? false;
    const plannedQty = rawPlanned[idx];
    const actualPgiQty = isPastWeek ? (prev?.actualPgiQty ?? plannedQty) : undefined;
    return {
      weekCode: code,
      plannedQty,
      actualPgiQty,
      deductedOverflowQty: 0,
      effectiveQty: isPastWeek ? (actualPgiQty ?? plannedQty) : plannedQty,
      isPastWeek,
    };
  });

  // 过去周累计 PGI 超额 Δ = sum(actualPgi - planned) > 0，自 W5 向前逐周倒扣至 0
  let overflowDelta = 0;
  for (const w of weeks) {
    if (w.isPastWeek && typeof w.actualPgiQty === 'number') {
      overflowDelta += w.actualPgiQty - w.plannedQty;
    }
  }

  if (overflowDelta > 0) {
    let rem = overflowDelta;
    for (let i = weeks.length - 1; i >= 0 && rem > 0; i -= 1) {
      if (weeks[i].isPastWeek) continue;
      const canDeduct = Math.min(weeks[i].effectiveQty, rem);
      weeks[i].deductedOverflowQty = canDeduct;
      weeks[i].effectiveQty -= canDeduct;
      rem -= canDeduct;
    }
  }

  return weeks;
}

// ==================== 算法 3B：门店周 DIO 阶梯覆盖天数算法 ====================

export function computeWeeklyDioDays(
  currentStockQty: number,
  weeklyDemands: number[],
): number {
  let rem = Math.max(0, currentStockQty);
  if (rem === 0) return 0;

  let days = 0;
  let lastPositiveDemand = 0;

  for (const demand of weeklyDemands) {
    if (demand <= 0) continue;
    lastPositiveDemand = demand;
    if (rem >= demand) {
      rem -= demand;
      days += 7;
    } else {
      days += Math.floor(rem / (demand / 7));
      rem = 0;
      break;
    }
  }

  if (rem > 0) {
    if (lastPositiveDemand > 0) {
      days += Math.floor(rem / (lastPositiveDemand / 7));
    } else {
      return 99;
    }
  }

  return Math.min(180, Math.max(0, days));
}

// ==================== 算法 4：箱托换算与排车三方强校验 ====================

export interface VehicleSchedulePayload {
  batchPlanId?: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  shipDate: string;
  vehicleType: VehicleType;
  lines: Array<{ baseMaterialCode: string; qty: number; batchNo?: string }>;
}

export interface ComputedVehicleLine {
  baseMaterialCode: string;
  batchNo?: string;
  qty: number;
  cartons: number;
  pallets: number;
  weightKg: number;
}

export function computeVehicleLinesMetrics(
  state: OmsStoreState,
  lines: VehicleSchedulePayload['lines'],
): {
  allocatedLines: ComputedVehicleLine[];
  totalQty: number;
  totalCartons: number;
  totalPallets: number;
  totalWeightKg: number;
} {
  const allocatedLines: ComputedVehicleLine[] = lines.map((line) => {
    const mat = findMaterial(state, line.baseMaterialCode);
    const unitsPerCarton = Math.max(1, mat?.unitsPerCarton ?? 20);
    const cartonsPerPallet = Math.max(1, mat?.cartonsPerPallet ?? 24);
    const weightGrams = mat?.weightGrams ?? 350;

    const cartons = Math.ceil(line.qty / unitsPerCarton);
    const pallets = ceilHalf(cartons / cartonsPerPallet);
    const weightKg = Math.round(((line.qty * weightGrams) / 1000) * 100) / 100;

    return {
      baseMaterialCode: line.baseMaterialCode,
      batchNo: line.batchNo,
      qty: line.qty,
      cartons,
      pallets,
      weightKg,
    };
  });

  const totalQty = allocatedLines.reduce((s, l) => s + l.qty, 0);
  const totalCartons = allocatedLines.reduce((s, l) => s + l.cartons, 0);
  const totalPallets =
    Math.round(allocatedLines.reduce((s, l) => s + l.pallets, 0) * 100) / 100;
  const totalWeightKg =
    Math.round(allocatedLines.reduce((s, l) => s + l.weightKg, 0) * 100) / 100;

  return { allocatedLines, totalQty, totalCartons, totalPallets, totalWeightKg };
}

/**
 * 排车落单三方强校验（总量与库存 × 单车托数/载重 × 发货仓日出库托数产能）
 */
export function validateVehicleSchedule(
  state: OmsStoreState,
  payload: VehicleSchedulePayload,
  excludePlanId?: string,
): {
  metrics: ReturnType<typeof computeVehicleLinesMetrics>;
  validation: VehicleDispatchValidationResult;
} {
  const metrics = computeVehicleLinesMetrics(state, payload.lines);
  const spec = VEHICLE_SPECS[payload.vehicleType];
  const fromWh = findPhysicalWarehouse(state, payload.fromWarehouseId);
  const alerts: VehicleDispatchValidationResult['alerts'] = [];

  let totalQtyOk = true;
  let vehicleCapacityOk = true;
  let warehouseDailyCapacityOk = true;

  // 1. 总量与仓库可用校验（累加同批次计划下该门店已有车次，防止拆多车绕过核准上限）
  if (payload.batchPlanId) {
    const bp = state.allocation.batchPlans.find((b) => b.id === payload.batchPlanId);
    if (bp) {
      const storeRow = bp.storeAllocations.find(
        (s) => s.storeWarehouseId === payload.toWarehouseId,
      );
      const approvedQty = storeRow ? storeRow.allocatedQty : bp.allocatableStockQty;
      const alreadyScheduledQty = state.allocation.vehiclePlans
        .filter(
          (vp) =>
            vp.id !== excludePlanId &&
            vp.batchPlanId === payload.batchPlanId &&
            vp.toWarehouseId === payload.toWarehouseId &&
            vp.status !== 'DRAFT',
        )
        .reduce((sum, vp) => sum + vp.totalQty, 0);
      const cumulativeQty = alreadyScheduledQty + metrics.totalQty;
      if (cumulativeQty > approvedQty) {
        totalQtyOk = false;
        alerts.push({
          type: 'TOTAL_QTY_EXCEEDED',
          message:
            alreadyScheduledQty > 0
              ? `同门店累计排车量(已排 ${alreadyScheduledQty} + 本车 ${metrics.totalQty} = ${cumulativeQty}件)超出核准调拨量(${approvedQty}件)`
              : `排车总量(${metrics.totalQty}件)超出核准调拨量(${approvedQty}件)`,
          exceededQty: cumulativeQty - approvedQty,
        });
      }
    }
  }

  const fromGoodLw = fromWh ? findGoodLogicalWarehouse(state, fromWh.id) : undefined;
  const qtyByMaterial = new Map<string, number>();
  for (const line of payload.lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      totalQtyOk = false;
      alerts.push({
        type: 'TOTAL_QTY_EXCEEDED',
        message: `物料 ${line.baseMaterialCode} 排车数量必须为正整数`,
      });
      continue;
    }
    qtyByMaterial.set(
      line.baseMaterialCode,
      (qtyByMaterial.get(line.baseMaterialCode) ?? 0) + line.qty,
    );
  }
  if (fromGoodLw) {
    for (const [matCode, sumQty] of qtyByMaterial.entries()) {
      const inv = state.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === fromGoodLw.id &&
          li.baseMaterialCode === matCode,
      );
      const avail = inv?.availableQty ?? 0;
      if (sumQty > avail) {
        totalQtyOk = false;
        alerts.push({
          type: 'TOTAL_QTY_EXCEEDED',
          message: `发货仓 ${fromWh?.name ?? payload.fromWarehouseId} 物料 ${matCode} 合计排车量(${sumQty})超出可用库存(${avail})`,
          exceededQty: sumQty - avail,
        });
      }
    }
  }

  // 2. 单车托数与载重上限校验
  if (metrics.totalPallets > spec.maxPallets) {
    vehicleCapacityOk = false;
    const exceededPallets = Math.round((metrics.totalPallets - spec.maxPallets) * 100) / 100;
    alerts.push({
      type: 'VEHICLE_PALLET_EXCEEDED',
      message: `${spec.label}单车上限 ${spec.maxPallets} 托，当前排车 ${metrics.totalPallets} 托（超出 ${exceededPallets} 托，请拆分车次或升级车型）`,
      exceededPallets,
    });
  }
  if (metrics.totalWeightKg > spec.maxWeightKg) {
    vehicleCapacityOk = false;
    const exceededWeightKg = Math.round((metrics.totalWeightKg - spec.maxWeightKg) * 100) / 100;
    alerts.push({
      type: 'VEHICLE_WEIGHT_EXCEEDED',
      message: `${spec.label}单车限重 ${spec.maxWeightKg}kg，当前总重 ${metrics.totalWeightKg}kg（超重 ${exceededWeightKg}kg）`,
      exceededWeightKg,
    });
  }

  // 3. 发货仓同日累计出库托数产能校验（华东40 / 华南35 / 华北25）
  const warehouseDailyCapPallets = fromWh?.dailyOutboundPalletCapacity ?? 40;
  const existingDayPallets = state.allocation.vehiclePlans
    .filter(
      (vp) =>
        vp.id !== excludePlanId &&
        vp.fromWarehouseId === (fromWh?.id ?? payload.fromWarehouseId) &&
        vp.shipDate === payload.shipDate &&
        vp.status !== 'DRAFT',
    )
    .reduce((sum, vp) => sum + vp.totalPallets, 0);

  const projectedDayPallets =
    Math.round((existingDayPallets + metrics.totalPallets) * 100) / 100;
  if (projectedDayPallets > warehouseDailyCapPallets) {
    warehouseDailyCapacityOk = false;
    const exceededPallets =
      Math.round((projectedDayPallets - warehouseDailyCapPallets) * 100) / 100;
    alerts.push({
      type: 'WAREHOUSE_DAILY_CAPACITY_EXCEEDED',
      message: `${fromWh?.name ?? payload.fromWarehouseId} ${payload.shipDate} 日出库产能上限 ${warehouseDailyCapPallets} 托，已排 ${existingDayPallets} 托 + 本车 ${metrics.totalPallets} 托 = ${projectedDayPallets} 托（超限 ${exceededPallets} 托）`,
      exceededPallets,
    });
  }

  return {
    metrics,
    validation: {
      passed: totalQtyOk && vehicleCapacityOk && warehouseDailyCapacityOk,
      totalQtyOk,
      vehicleCapacityOk,
      warehouseDailyCapacityOk,
      warehouseDailyUsedPallets: projectedDayPallets,
      warehouseDailyCapPallets,
      alerts,
    },
  };
}

/** 将最新分货比例级联同步到下游门店 Demand 计划 */
function cascadeRatioToDemandPlans(
  draft: OmsStoreState,
  month: string,
  baseMaterialCode: string,
  storeGroup: 'FLAGSHIP_O2O' | 'DEALER_NETWORK',
  storeRatios: Array<{ storeWarehouseId: string; manualRatioBP: number }>,
  ts: string,
): number {
  const matchedDemands = draft.allocation.demandPlans.filter(
    (d) =>
      d.month === month &&
      d.baseMaterialCode === baseMaterialCode &&
      d.storeGroup === storeGroup &&
      !d.locked,
  );
  if (matchedDemands.length === 0) return 0;

  const groupTotalMonthly = matchedDemands.reduce((s, d) => s + d.monthlyDemandQty, 0);
  if (groupTotalMonthly <= 0) return 0;

  const bps = matchedDemands.map(
    (plan) => storeRatios.find((r) => r.storeWarehouseId === plan.storeWarehouseId)?.manualRatioBP ?? 0,
  );
  const nextMonthlies = allocateBasisPointsLargestRemainder(bps, groupTotalMonthly);
  matchedDemands.forEach((plan, idx) => {
    const nextMonthly = nextMonthlies[idx] ?? 0;
    plan.monthlyDemandQty = nextMonthly;
    plan.weeks = recalculateDemandWeeks(nextMonthly, plan.weekWeightsBP, plan.weeks);
    plan.updatedAt = ts;
  });

  return matchedDemands.length;
}

// ==================== 智能调拨中心 Action 处理器 ====================

type AllocationAction = Extract<
  OmsAction,
  | { type: 'ALLOCATION_RECALC_RATIO' }
  | { type: 'ALLOCATION_SAVE_MANUAL_RATIO' }
  | { type: 'ALLOCATION_UPDATE_DEMAND_WEEK' }
  | { type: 'ALLOCATION_RUN_BATCH_ENGINE' }
  | { type: 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY' }
  | { type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE' }
  | { type: 'ALLOCATION_DISPATCH_TO_TRANSFER' }
>;

export function handleAllocationAction(
  draft: OmsStoreState,
  action: AllocationAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'ALLOCATION_RECALC_RATIO': {
      const ratio = draft.allocation.distributionRatios.find((r) => r.id === action.ratioId);
      if (!ratio) {
        return { state: draft, result: failResult('RATIO_NOT_FOUND', `未找到分货比例记录 ${action.ratioId}`) };
      }
      if (!action.selectedHistMonths || action.selectedHistMonths.length === 0) {
        return { state: draft, result: failResult('EMPTY_HIST_MONTHS', '请至少选择 1 个历史参考月份') };
      }

      const oldMaterialRatio = action.replacedFromMaterialCode
        ? draft.allocation.distributionRatios.find(
            (r) =>
              r.baseMaterialCode === action.replacedFromMaterialCode &&
              r.storeGroup === ratio.storeGroup,
          )
        : undefined;

      const avgList = ratio.storeRatios.map((sr) => {
        const histMap = sr.hist7MonthQtyByMonth ?? {};
        const oldSr = oldMaterialRatio?.storeRatios.find(
          (o) => o.storeWarehouseId === sr.storeWarehouseId,
        );
        const oldHistMap = oldSr?.hist7MonthQtyByMonth ?? {};

        let sumQty = 0;
        let counted = 0;
        for (const m of action.selectedHistMonths) {
          const val = (histMap[m] ?? 0) + (oldHistMap[m] ?? 0);
          if (m in histMap || m in oldHistMap) {
            sumQty += val;
            counted += 1;
          }
        }
        const avg =
          counted > 0
            ? Math.round((sumQty / counted) * 10) / 10
            : sr.hist7MonthAvgQty + (oldSr?.hist7MonthAvgQty ?? 0);
        return avg;
      });

      const normalizedBP = allocateBasisPointsLargestRemainder(avgList, 10000);
      ratio.selectedHistMonths = [...action.selectedHistMonths];
      ratio.replacedFromMaterialCode = action.replacedFromMaterialCode;
      ratio.storeRatios.forEach((sr, idx) => {
        sr.hist7MonthAvgQty = avgList[idx];
        sr.systemRatioBP = normalizedBP[idx];
        sr.manualRatioBP = normalizedBP[idx];
      });
      ratio.isManualOverride = false;
      ratio.totalBP = normalizedBP.reduce((s, bp) => s + bp, 0);

      const cascaded = cascadeRatioToDemandPlans(
        draft,
        ratio.month,
        ratio.baseMaterialCode,
        ratio.storeGroup,
        ratio.storeRatios,
        ts,
      );

      appendAuditLog(draft, {
        module: 'allocation',
        action: 'ALLOCATION_RECALC_RATIO',
        operator: action.operator ?? '商品计划员',
        summary: `按近 ${action.selectedHistMonths.length} 月出库重算 ${ratio.baseMaterialCode} 分货比例（最大余数法恒等于100.00%），联动更新 ${cascaded} 条Demand`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'RATIO_RECALCULATED',
          `已按选定 ${action.selectedHistMonths.length} 个月历史出库完成加权归一（合计 100.00%），并重算 ${cascaded} 条门店周需求`,
          { data: ratio },
        ),
      };
    }

    case 'ALLOCATION_SAVE_MANUAL_RATIO': {
      const ratio = draft.allocation.distributionRatios.find((r) => r.id === action.ratioId);
      if (!ratio) {
        return { state: draft, result: failResult('RATIO_NOT_FOUND', `未找到分货比例记录 ${action.ratioId}`) };
      }

      let sumBP = 0;
      for (const sr of ratio.storeRatios) {
        const bp = action.storeRatioMap[sr.storeWarehouseId];
        if (typeof bp !== 'number' || !Number.isInteger(bp) || bp < 0 || bp > 10000) {
          return {
            state: draft,
            result: failResult(
              'INVALID_STORE_RATIO_BP',
              `门店 ${sr.storeName} 的比例必须为 0~10000 的整数基点`,
            ),
          };
        }
        sumBP += bp;
      }

      // 10000bp（100.00%）强拦截
      if (sumBP !== 10000) {
        const diffPct = (Math.abs(sumBP - 10000) / 100).toFixed(2);
        const hint = sumBP > 10000 ? `超出 ${diffPct}%，请调减后保存` : `缺少 ${diffPct}%，请调增后保存`;
        return {
          state: draft,
          result: failResult(
            'RATIO_SUM_NOT_10000_BP',
            `同组门店分货比例合计必须严格等于 100.00%（10000bp），当前合计 ${(sumBP / 100).toFixed(2)}%（${hint}）`,
            { data: { sumBP, diffBP: sumBP - 10000 } },
          ),
        };
      }

      for (const sr of ratio.storeRatios) {
        sr.manualRatioBP = action.storeRatioMap[sr.storeWarehouseId];
      }
      ratio.totalBP = 10000;
      ratio.isManualOverride = true;
      ratio.status = 'LOCKED';
      ratio.lockedAt = ts;

      const cascaded = cascadeRatioToDemandPlans(
        draft,
        ratio.month,
        ratio.baseMaterialCode,
        ratio.storeGroup,
        ratio.storeRatios,
        ts,
      );

      appendAuditLog(draft, {
        module: 'allocation',
        action: 'ALLOCATION_SAVE_MANUAL_RATIO',
        operator: action.operator ?? '商品计划员',
        summary: `人工锁定 ${ratio.baseMaterialCode} 分货比例（100.00%校验通过），联动重算 ${cascaded} 条Demand`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'MANUAL_RATIO_SAVED',
          `分货比例已校验通过（100.00%）并锁定，已联动重算 ${cascaded} 条下游门店周需求`,
          { data: ratio },
        ),
      };
    }

    case 'ALLOCATION_UPDATE_DEMAND_WEEK': {
      const plan = draft.allocation.demandPlans.find((d) => d.id === action.demandPlanId);
      if (!plan) {
        return { state: draft, result: failResult('DEMAND_PLAN_NOT_FOUND', '未找到门店Demand计划') };
      }
      if (!Number.isInteger(action.plannedQty) || action.plannedQty < 0) {
        return { state: draft, result: failResult('INVALID_DEMAND_QTY', '周需求数量必须为非负整数') };
      }

      const week = plan.weeks.find((w) => w.weekCode === action.weekCode);
      if (!week) {
        return { state: draft, result: failResult('WEEK_NOT_FOUND', `未找到周次 ${action.weekCode}`) };
      }

      if (week.isPastWeek) {
        week.actualPgiQty = action.plannedQty;
        week.effectiveQty = action.plannedQty;
      } else {
        week.plannedQty = action.plannedQty;
        week.effectiveQty = action.plannedQty;
      }

      // 重算过去周超额自 W5 向前倒扣
      let overflow = 0;
      for (const w of plan.weeks) {
        if (w.isPastWeek && typeof w.actualPgiQty === 'number') {
          overflow += w.actualPgiQty - w.plannedQty;
        } else {
          w.deductedOverflowQty = 0;
          w.effectiveQty = w.plannedQty;
        }
      }
      if (overflow > 0) {
        let rem = overflow;
        for (let i = plan.weeks.length - 1; i >= 0 && rem > 0; i -= 1) {
          if (plan.weeks[i].isPastWeek) continue;
          const deduct = Math.min(plan.weeks[i].effectiveQty, rem);
          plan.weeks[i].deductedOverflowQty = deduct;
          plan.weeks[i].effectiveQty -= deduct;
          rem -= deduct;
        }
      }

      plan.monthlyDemandQty = plan.weeks.reduce((s, w) => s + w.effectiveQty, 0);
      plan.updatedAt = ts;

      return {
        state: draft,
        result: okResult(
          'DEMAND_WEEK_UPDATED',
          `已更新 ${plan.storeName} ${action.weekCode} 需求并重算末周倒扣（月生效合计 ${plan.monthlyDemandQty} 件）`,
          { data: plan },
        ),
      };
    }

    case 'ALLOCATION_RUN_BATCH_ENGINE': {
      const fromWh = findPhysicalWarehouse(draft, action.fromWarehouseId);
      const fromGoodLw = fromWh ? findGoodLogicalWarehouse(draft, fromWh.id) : undefined;
      if (!fromWh || !fromGoodLw) {
        return { state: draft, result: failResult('WAREHOUSE_NOT_FOUND', `发货大仓 ${action.fromWarehouseId} 不存在`) };
      }

      const whInv = draft.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === fromGoodLw.id &&
          li.baseMaterialCode === action.baseMaterialCode,
      );
      const onHandQty = whInv?.onHandQty ?? 0;
      const totalReservedQty = whInv?.reservedQty ?? 0;
      const frozenQty = whInv?.frozenQty ?? 0;
      const openDoQty = draft.allocation.transferOrders
        .filter(
          (t) =>
            t.fromWarehouseId === fromWh.id &&
            (t.status === 'CREATED' || t.status === 'APPROVED'),
        )
        .reduce(
          (s, t) =>
            s +
            t.lines
              .filter((l) => l.baseMaterialCode === action.baseMaterialCode)
              .reduce((ls, l) => ls + l.plannedQty, 0),
          0,
        );
      // reservedQty 已包含待发调拨单预占，拆分出纯销售订单预占 openSoQty 且严格扣除 frozenQty，杜绝双扣
      const openSoQty = Math.max(0, totalReservedQty - openDoQty);
      const inTransitQty = whInv?.inTransitQty ?? 0;
      const deployedQty = 0;
      const allocatableStockQty = Math.max(
        0,
        (whInv?.availableQty ?? Math.max(0, onHandQty - totalReservedQty - frozenQty)) +
          inTransitQty +
          deployedQty,
      );

      const demands = draft.allocation.demandPlans.filter(
        (d) => d.month === action.month && d.baseMaterialCode === action.baseMaterialCode,
      );
      const ratioRec = draft.allocation.distributionRatios.find(
        (r) => r.month === action.month && r.baseMaterialCode === action.baseMaterialCode,
      );

      const storeIds =
        demands.length > 0
          ? demands.map((d) => d.storeWarehouseId)
          : draft.master.physicalWarehouses
              .filter((w) => w.type === 'STORE_WAREHOUSE')
              .map((w) => w.id);

      const rawStoreNeeds = storeIds.map((storeWhId) => {
        const dPlan = demands.find((d) => d.storeWarehouseId === storeWhId);
        const pw = findPhysicalWarehouse(draft, storeWhId);
        const goodLw = findGoodLogicalWarehouse(draft, storeWhId);
        const sInv = goodLw
          ? draft.inventory.logicalInventories.find(
              (li) =>
                li.logicalWarehouseId === goodLw.id &&
                li.baseMaterialCode === action.baseMaterialCode,
            )
          : undefined;
        const storeAvail = sInv?.availableQty ?? 0;
        const futureWeeks = dPlan ? dPlan.weeks.filter((w) => !w.isPastWeek) : [];
        const futureDemand =
          futureWeeks.length > 0
            ? futureWeeks.reduce((s, w) => s + w.effectiveQty, 0)
            : dPlan?.monthlyDemandQty ?? 30;
        const netDemandQty = Math.max(0, futureDemand - Math.max(0, storeAvail - (sInv?.safetyStockQty ?? 5)));
        const bp =
          ratioRec?.storeRatios.find((r) => r.storeWarehouseId === storeWhId)?.manualRatioBP ??
          Math.floor(10000 / Math.max(1, storeIds.length));

        return {
          storeWarehouseId: storeWhId,
          storeName: dPlan?.storeName ?? pw?.name ?? storeWhId,
          currentStoreAvailableQty: storeAvail,
          netDemandQty,
          ratioBP: bp,
          weeks: dPlan?.weeks ?? [],
        };
      });

      const totalDemandQty = rawStoreNeeds.reduce((s, item) => s + item.netDemandQty, 0);
      const supplyDemandRatio =
        totalDemandQty > 0
          ? Math.round((allocatableStockQty / totalDemandQty) * 100) / 100
          : 1.5;

      let scenario: AllocationScenario = 'BALANCED';
      if (supplyDemandRatio < 0.5) scenario = 'SEVERE_SHORTAGE';
      else if (supplyDemandRatio < 0.95) scenario = 'SHORTAGE';
      else if (supplyDemandRatio >= 1.2) scenario = 'SURPLUS';

      // 获取发货大仓有效 FEFO 批次（按效期升序）；门店调拨优先使用未临期批次（remainingDays > warningDays）
      const mat = findMaterial(draft, action.baseMaterialCode);
      const warningDays = mat?.warningThresholdDays ?? 90;
      const centerBatches = draft.inventory.batches
        .filter(
          (b) =>
            b.physicalWarehouseId === fromWh.id &&
            b.logicalWarehouseId === fromGoodLw.id &&
            b.baseMaterialCode === action.baseMaterialCode &&
            b.qty - b.allocatedQty - b.detainedQty > 0 &&
            remainingDaysUntil(b.expiryDate, ts) > 0,
        )
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

      const nonNearExpiryBatches = centerBatches.filter(
        (b) => remainingDaysUntil(b.expiryDate, ts) > warningDays,
      );
      const allocatableStoreBatches =
        nonNearExpiryBatches.length > 0 ? nonNearExpiryBatches : centerBatches;

      const nonNearExpiryPoolQty = nonNearExpiryBatches.reduce(
        (s, b) => s + Math.max(0, b.qty - b.allocatedQty - b.detainedQty),
        0,
      );

      // 跨门店共享同一 FEFO 批次剩余游标，杜绝多门店重复消费同一批号库存
      const sharedBatchPool = allocatableStoreBatches.map((b) => ({
        batch: b,
        avail: Math.max(0, b.qty - b.allocatedQty - b.detainedQty),
      }));

      let remainingAlloc = allocatableStockQty;
      const storeAllocations: AllocationBatchPlan['storeAllocations'] = rawStoreNeeds.map(
        (item, idx) => {
          let suggestedQty = item.netDemandQty;
          if (scenario === 'SEVERE_SHORTAGE') {
            const minDisplay = Math.min(item.netDemandQty, 5);
            const poolAfterMin = Math.max(0, allocatableStockQty - rawStoreNeeds.length * 5);
            suggestedQty = Math.min(
              item.netDemandQty,
              minDisplay + Math.floor((poolAfterMin * item.ratioBP) / 10000),
            );
          } else if (scenario === 'SHORTAGE') {
            suggestedQty = Math.min(
              item.netDemandQty,
              Math.floor((allocatableStockQty * item.ratioBP) / 10000),
            );
          } else if (scenario === 'SURPLUS') {
            const oneWeekBuffer = item.weeks.find((w) => !w.isPastWeek)?.effectiveQty ?? 5;
            suggestedQty = Math.min(remainingAlloc, item.netDemandQty + Math.ceil(oneWeekBuffer * 0.5));
          }

          if (idx === rawStoreNeeds.length - 1 && scenario === 'SHORTAGE') {
            suggestedQty = Math.min(item.netDemandQty, remainingAlloc);
          }
          suggestedQty = Math.max(0, Math.min(suggestedQty, remainingAlloc));
          remainingAlloc = Math.max(0, remainingAlloc - suggestedQty);

          const weeklyDemands =
            item.weeks.length > 0
              ? item.weeks.filter((w) => !w.isPastWeek).map((w) => w.effectiveQty)
              : [Math.max(1, Math.ceil(item.netDemandQty / 4))];
          const dioDays = computeWeeklyDioDays(
            item.currentStoreAvailableQty + suggestedQty,
            weeklyDemands,
          );

          // FEFO 批次分配与 3 类异常诊断（按核准上限封顶，并共享跨店游标扣减）
          const imbalanceAlerts: BatchImbalanceAlertType[] = [];
          const weekBatchPlan: NonNullable<
            AllocationBatchPlan['storeAllocations'][number]['weekBatchPlan']
          > = [];

          let endingBatchNo: string | undefined;
          let endingBatchExpiry: string | undefined;

          if (mat?.batchManaged) {
            const assignedBatchesForStore: typeof centerBatches = [];
            let prevMonthTag: string | null = null;
            let crossMonthDetected = false;
            let storeQuotaRem = suggestedQty;

            const targetWeeks =
              item.weeks.length > 0
                ? item.weeks
                : WEEK_CODES.map((wc) => ({
                    weekCode: wc,
                    effectiveQty: Math.ceil(suggestedQty / 5),
                    isPastWeek: false,
                  }));

            for (const w of targetWeeks) {
              const rawNeed = w.isPastWeek ? 0 : w.effectiveQty;
              let need = Math.min(rawNeed, storeQuotaRem);
              const cappedShortage = Math.max(0, rawNeed - need);
              let assignedBatch: (typeof centerBatches)[number] | undefined;

              for (const slot of sharedBatchPool) {
                if (need <= 0) break;
                if (slot.avail <= 0) continue;
                const take = Math.min(slot.avail, need);
                slot.avail -= take;
                storeQuotaRem = Math.max(0, storeQuotaRem - take);
                need -= take;
                assignedBatch = slot.batch;
                if (!assignedBatchesForStore.some((ab) => ab.id === slot.batch.id)) {
                  assignedBatchesForStore.push(slot.batch);
                }
              }

              if (assignedBatch) {
                endingBatchNo = assignedBatch.batchNo;
                endingBatchExpiry = assignedBatch.expiryDate;
                const mTag = assignedBatch.manufacturedAt.slice(0, 7);
                if (prevMonthTag && prevMonthTag !== mTag) {
                  crossMonthDetected = true;
                }
                prevMonthTag = mTag;
              }

              weekBatchPlan.push({
                weekCode: w.weekCode,
                demandQty: w.effectiveQty,
                batchNo: assignedBatch?.batchNo,
                shortageQty: need + cappedShortage,
              });
            }

            if (crossMonthDetected) {
              imbalanceAlerts.push('CONTINUOUS_CROSS_MONTH');
            }
            if (nonNearExpiryPoolQty < totalDemandQty) {
              imbalanceAlerts.push('BATCH_SHORTAGE');
            }

            // 批次倒置检测：中心仓拟发给该门店的任意有效批次生产日期晚于门店现存批次 >= 15 天
            const storeExistingBatch = draft.inventory.batches
              .filter(
                (b) =>
                  b.physicalWarehouseId === item.storeWarehouseId &&
                  b.baseMaterialCode === action.baseMaterialCode &&
                  b.qty > 0,
              )
              .sort((a, b) => a.manufacturedAt.localeCompare(b.manufacturedAt))[0];

            const batchesToCheck =
              assignedBatchesForStore.length > 0
                ? assignedBatchesForStore
                : allocatableStoreBatches.slice(0, 1);

            if (storeExistingBatch && batchesToCheck.length > 0) {
              const hasInversion = batchesToCheck.some((plannedBatch) => {
                const diffDays = Math.floor(
                  (Date.parse(plannedBatch.manufacturedAt) -
                    Date.parse(storeExistingBatch.manufacturedAt)) /
                    86400_000,
                );
                return diffDays >= 15;
              });
              if (hasInversion) {
                imbalanceAlerts.push('BATCH_INVERSION');
              }
            }
          }

          return {
            storeWarehouseId: item.storeWarehouseId,
            storeName: item.storeName,
            currentStoreAvailableQty: item.currentStoreAvailableQty,
            netDemandQty: item.netDemandQty,
            suggestedQty,
            allocatedQty: suggestedQty,
            dioDays,
            endingBatchNo,
            endingBatchExpiry,
            weekBatchPlan: weekBatchPlan.length > 0 ? weekBatchPlan : undefined,
            imbalanceAlerts,
          };
        },
      );

      const planId = nextEntityId(draft, 'AL');
      const planNo = nextSequenceNo(draft, 'AL', ts);
      const batchPlan: AllocationBatchPlan = {
        id: planId,
        planNo,
        month: action.month,
        fromWarehouseId: fromWh.id,
        baseMaterialCode: action.baseMaterialCode,
        onHandQty,
        openSoQty,
        openDoQty,
        inTransitQty,
        deployedQty,
        allocatableStockQty,
        totalDemandQty,
        supplyDemandRatio,
        scenario,
        storeAllocations,
        status: 'GENERATED',
        createdAt: ts,
      };
      draft.allocation.batchPlans.unshift(batchPlan);

      const inversionStores = storeAllocations.filter((s) =>
        s.imbalanceAlerts.includes('BATCH_INVERSION'),
      );
      if (inversionStores.length > 0) {
        appendAlert(draft, {
          alertType: 'ALERT_BATCH_INVERSION',
          severity: 'MEDIUM',
          title: `智能调拨批次倒置预警：${action.baseMaterialCode}`,
          detail: `计划 ${planNo} 检出 ${inversionStores.map((s) => s.storeName).join('、')} 存在新货压旧货（生产日期晚于门店现存批次>=15天）`,
          refDoc: {
            docType: 'ALLOCATION_PLAN',
            docId: planId,
            docNo: planNo,
            label: '智能调拨批次计划',
          },
          createdAt: ts,
        });
      }

      appendAuditLog(draft, {
        module: 'allocation',
        action: 'ALLOCATION_RUN_BATCH_ENGINE',
        operator: action.operator ?? '智能调拨引擎',
        refDoc: {
          docType: 'ALLOCATION_PLAN',
          docId: planId,
          docNo: planNo,
          label: '智能调拨批次计划',
        },
        summary: `生成调拨批次计划 ${planNo}（场景 ${scenario}，供需比 ${supplyDemandRatio}，可调拨 ${allocatableStockQty} 件）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'ALLOCATION_BATCH_GENERATED',
          `已生成调拨总量与FEFO批次计划 ${planNo}（场景：${scenario}，供需比 ${supplyDemandRatio}）`,
          {
            data: batchPlan,
            primaryDoc: {
              docType: 'ALLOCATION_PLAN',
              docId: planId,
              docNo: planNo,
              label: '智能调拨批次计划',
            },
          },
        ),
      };
    }

    case 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY': {
      const bp = draft.allocation.batchPlans.find((b) => b.id === action.batchPlanId);
      if (!bp) {
        return { state: draft, result: failResult('BATCH_PLAN_NOT_FOUND', '未找到调拨批次计划') };
      }
      const row = bp.storeAllocations.find(
        (s) => s.storeWarehouseId === action.storeWarehouseId,
      );
      if (!row) {
        return { state: draft, result: failResult('STORE_ROW_NOT_FOUND', '未找到对应门店分配行') };
      }
      if (!Number.isInteger(action.allocatedQty) || action.allocatedQty < 0) {
        return { state: draft, result: failResult('INVALID_ALLOCATED_QTY', '核准调拨量必须为非负整数') };
      }

      const othersSum = bp.storeAllocations
        .filter((s) => s.storeWarehouseId !== action.storeWarehouseId)
        .reduce((s, r) => s + r.allocatedQty, 0);
      if (othersSum + action.allocatedQty > bp.allocatableStockQty) {
        return {
          state: draft,
          result: failResult(
            'ALLOCATED_EXCEEDS_SUPPLY',
            `调整后门店合计分配量(${othersSum + action.allocatedQty})超过发货仓可调拨总量(${bp.allocatableStockQty})`,
          ),
        };
      }

      row.allocatedQty = action.allocatedQty;
      const dPlan = draft.allocation.demandPlans.find(
        (d) =>
          d.month === bp.month &&
          d.baseMaterialCode === bp.baseMaterialCode &&
          d.storeWarehouseId === row.storeWarehouseId,
      );
      const weeklyDemands = dPlan
        ? dPlan.weeks.filter((w) => !w.isPastWeek).map((w) => w.effectiveQty)
        : [Math.max(1, Math.ceil(row.netDemandQty / 4))];
      row.dioDays = computeWeeklyDioDays(
        row.currentStoreAvailableQty + row.allocatedQty,
        weeklyDemands,
      );

      // 核准量变更后同步按共享 FEFO 批次游标重算全门店甘特批次分配与末尾批号
      const mat = findMaterial(draft, bp.baseMaterialCode);
      const fromGoodLw = findGoodLogicalWarehouse(draft, bp.fromWarehouseId);
      if (mat?.batchManaged && fromGoodLw) {
        const warningDays = mat.warningThresholdDays ?? 90;
        const centerBatches = draft.inventory.batches
          .filter(
            (b) =>
              b.physicalWarehouseId === bp.fromWarehouseId &&
              b.logicalWarehouseId === fromGoodLw.id &&
              b.baseMaterialCode === bp.baseMaterialCode &&
              b.qty - b.allocatedQty - b.detainedQty > 0 &&
              remainingDaysUntil(b.expiryDate, ts) > 0,
          )
          .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
        const nonNear = centerBatches.filter((b) => remainingDaysUntil(b.expiryDate, ts) > warningDays);
        const pool = (nonNear.length > 0 ? nonNear : centerBatches).map((b) => ({
          batch: b,
          avail: Math.max(0, b.qty - b.allocatedQty - b.detainedQty),
        }));
        for (const sRow of bp.storeAllocations) {
          const sDemand = draft.allocation.demandPlans.find(
            (d) =>
              d.month === bp.month &&
              d.baseMaterialCode === bp.baseMaterialCode &&
              d.storeWarehouseId === sRow.storeWarehouseId,
          );
          const targetWeeks =
            sDemand && sDemand.weeks.length > 0
              ? sDemand.weeks
              : WEEK_CODES.map((wc) => ({
                  weekCode: wc,
                  effectiveQty: Math.ceil(sRow.allocatedQty / 5),
                  isPastWeek: false,
                }));
          let quotaRem = sRow.allocatedQty;
          let endNo: string | undefined;
          let endExp: string | undefined;
          const nextWbp: NonNullable<typeof sRow.weekBatchPlan> = [];
          for (const w of targetWeeks) {
            const rawNeed = w.isPastWeek ? 0 : w.effectiveQty;
            let need = Math.min(rawNeed, quotaRem);
            const capShort = Math.max(0, rawNeed - need);
            let picked: (typeof centerBatches)[number] | undefined;
            for (const slot of pool) {
              if (need <= 0) break;
              if (slot.avail <= 0) continue;
              const take = Math.min(slot.avail, need);
              slot.avail -= take;
              quotaRem = Math.max(0, quotaRem - take);
              need -= take;
              picked = slot.batch;
            }
            if (picked) {
              endNo = picked.batchNo;
              endExp = picked.expiryDate;
            }
            nextWbp.push({
              weekCode: w.weekCode,
              demandQty: w.effectiveQty,
              batchNo: picked?.batchNo,
              shortageQty: need + capShort,
            });
          }
          sRow.endingBatchNo = endNo;
          sRow.endingBatchExpiry = endExp;
          sRow.weekBatchPlan = nextWbp;
        }
      }

      bp.status = 'CONFIRMED';

      return {
        state: draft,
        result: okResult(
          'STORE_ALLOCATED_UPDATED',
          `已调整 ${row.storeName} 核准调拨量为 ${row.allocatedQty} 件（最新DIO ${row.dioDays} 天）`,
          { data: bp },
        ),
      };
    }

    case 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE': {
      const { payload } = action;
      const spec = VEHICLE_SPECS[payload.vehicleType];
      if (!spec) {
        return { state: draft, result: failResult('INVALID_VEHICLE_TYPE', '无效的排车车型') };
      }

      const { metrics, validation } = validateVehicleSchedule(draft, payload);
      if (!validation.passed) {
        if (!validation.warehouseDailyCapacityOk) {
          appendAlert(draft, {
            alertType: 'ALERT_CAPACITY_EXCEEDED',
            severity: 'HIGH',
            title: `发货仓日出库产能超限拦截：${payload.fromWarehouseId}`,
            detail: validation.alerts.map((a) => a.message).join('；'),
            createdAt: ts,
          });
        }
        return {
          state: draft,
          result: failResult(
            'VEHICLE_VALIDATION_FAILED',
            `排车三方强校验未通过：${validation.alerts.map((a) => a.message).join('；')}`,
            { data: validation },
          ),
        };
      }

      const planId = nextEntityId(draft, 'VD');
      const dispatchNo = nextSequenceNo(draft, 'VD', ts);
      const loadRate =
        Math.round((metrics.totalPallets / Math.max(1, spec.maxPallets)) * 1000) / 10;

      const vehiclePlan: VehicleDispatchPlan = {
        id: planId,
        dispatchNo,
        batchPlanId: payload.batchPlanId,
        fromWarehouseId: payload.fromWarehouseId,
        toWarehouseId: payload.toWarehouseId,
        shipDate: payload.shipDate,
        vehicleType: payload.vehicleType,
        vehicleMaxPallets: spec.maxPallets,
        vehicleMaxWeightKg: spec.maxWeightKg,
        allocatedLines: metrics.allocatedLines,
        totalQty: metrics.totalQty,
        totalCartons: metrics.totalCartons,
        totalPallets: metrics.totalPallets,
        totalWeightKg: metrics.totalWeightKg,
        palletLoadRatePercent: loadRate,
        validationResult: validation,
        status: 'VALIDATED',
        createdAt: ts,
      };
      draft.allocation.vehiclePlans.unshift(vehiclePlan);

      if (payload.batchPlanId) {
        const bp = draft.allocation.batchPlans.find((b) => b.id === payload.batchPlanId);
        if (bp) bp.status = 'SCHEDULED';
      }

      appendAuditLog(draft, {
        module: 'allocation',
        action: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
        operator: action.operator ?? '排车调度员',
        refDoc: {
          docType: 'ALLOCATION_PLAN',
          docId: planId,
          docNo: dispatchNo,
          label: '智能排车计划',
        },
        summary: `排车计划 ${dispatchNo}（${spec.label}，${metrics.totalPallets}托/${metrics.totalWeightKg}kg）三方强校验全部通过`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'VEHICLE_PLAN_VALIDATED',
          `排车计划 ${dispatchNo} 三方校验通过（${metrics.totalPallets}/${spec.maxPallets}托，满载率 ${loadRate}%），可直接落单生成调拨单`,
          { data: vehiclePlan },
        ),
      };
    }

    case 'ALLOCATION_DISPATCH_TO_TRANSFER': {
      const vPlan = draft.allocation.vehiclePlans.find(
        (v) => v.id === action.vehiclePlanId || v.dispatchNo === action.vehiclePlanId,
      );
      if (!vPlan) {
        return { state: draft, result: failResult('VEHICLE_PLAN_NOT_FOUND', '未找到排车计划') };
      }
      if (vPlan.status === 'DISPATCHED' || vPlan.status === 'COMPLETED' || vPlan.transferOrderId) {
        return { state: draft, result: failResult('ALREADY_DISPATCHED', `排车计划 ${vPlan.dispatchNo} 已生成调拨单`) };
      }

      // 落单前二次实时三方强校验（杜绝脏草稿绕过校验落单）
      const liveCheck = validateVehicleSchedule(
        draft,
        {
          batchPlanId: vPlan.batchPlanId,
          fromWarehouseId: vPlan.fromWarehouseId,
          toWarehouseId: vPlan.toWarehouseId,
          shipDate: vPlan.shipDate,
          vehicleType: vPlan.vehicleType,
          lines: vPlan.allocatedLines.map((l) => ({
            baseMaterialCode: l.baseMaterialCode,
            qty: l.qty,
            batchNo: l.batchNo,
          })),
        },
        vPlan.id,
      );
      vPlan.validationResult = liveCheck.validation;
      if (!liveCheck.validation.passed) {
        return {
          state: draft,
          result: failResult(
            'VEHICLE_VALIDATION_FAILED',
            `排车计划 ${vPlan.dispatchNo} 未通过三方强校验，严禁落单：${liveCheck.validation.alerts
              .map((a) => a.message)
              .join('；')}`,
            { data: liveCheck.validation },
          ),
        };
      }

      const fromGoodLw = findGoodLogicalWarehouse(draft, vPlan.fromWarehouseId);
      if (!fromGoodLw) {
        return { state: draft, result: failResult('GOOD_LW_NOT_FOUND', '发货仓缺少正品逻辑仓') };
      }

      const transferId = nextEntityId(draft, 'TR');
      const transferNo = nextSequenceNo(draft, 'TR', ts);
      const refDoc: DocumentRef = {
        docType: 'TRANSFER_ORDER',
        docId: transferId,
        docNo: transferNo,
        label: '智能调拨单',
        statusText: 'APPROVED',
      };

      // 锁定发货仓预占库存，联动库存中心
      for (const line of vPlan.allocatedLines) {
        const invRes = applyInventoryEvent(draft, {
          eventType: 'ORDER_RESERVE',
          logicalWarehouseId: fromGoodLw.id,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.qty,
          refDoc,
          operator: action.operator ?? '排车调度员',
          remark: `智能排车 ${vPlan.dispatchNo} 落单锁定调出库存`,
        });
        if (!invRes.ok) {
          return { state: draft, result: failResult(invRes.code, invRes.message) };
        }
      }

      const transferOrder: TransferOrder = {
        id: transferId,
        transferNo,
        source: 'INTELLIGENT_DISPATCH',
        vehiclePlanId: vPlan.id,
        dispatchNo: vPlan.dispatchNo,
        fromWarehouseId: vPlan.fromWarehouseId,
        toWarehouseId: vPlan.toWarehouseId,
        lines: vPlan.allocatedLines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          plannedQty: l.qty,
          shippedQty: 0,
          receivedQty: 0,
          batchNo: l.batchNo,
        })),
        status: 'APPROVED',
        operator: action.operator ?? '排车调度员',
        createdAt: ts,
      };
      draft.allocation.transferOrders.unshift(transferOrder);

      vPlan.transferOrderId = transferId;
      vPlan.status = 'DISPATCHED';

      appendAuditLog(draft, {
        module: 'allocation',
        action: 'ALLOCATION_DISPATCH_TO_TRANSFER',
        operator: action.operator ?? '排车调度员',
        refDoc,
        summary: `排车计划 ${vPlan.dispatchNo} 成功落单生成调拨单 ${transferNo} 并锁定发货仓预占库存`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'TRANSFER_DISPATCHED_FROM_VEHICLE',
          `排车计划 ${vPlan.dispatchNo} 已生成真实调拨单 ${transferNo}，可在库存中心调拨管理中执行出入库`,
          {
            data: transferOrder,
            primaryDoc: refDoc,
            sideEffects: [
              `生成仓间调拨单 ${transferNo}（来源：INTELLIGENT_DISPATCH）`,
              `发货仓 ${vPlan.fromWarehouseId} 预占库存已同步增加`,
            ],
          },
        ),
      };
    }
  }
}
