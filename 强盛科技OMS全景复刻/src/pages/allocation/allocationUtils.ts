import { useCallback } from 'react';
import type {
  AllocationScenario,
  BatchImbalanceAlertType,
  BaseMaterial,
  Category,
  OmsAction,
  PhysicalWarehouse,
  StatusTone,
  TransferOrder,
  VehicleDispatchPlan,
} from '@/types';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';

/** 近7个月历史参考出库月份列表（2026-05 ~ 2026-11） */
export const HIST_7_MONTHS: readonly string[] = [
  '2026-05',
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
];

/** 强盛科技3大体验店门店仓标准排序 */
export const STORE_WAREHOUSE_COLUMNS = [
  { id: 'WH-ST-SH', shortName: '上海静安店', fullName: '上海静安体验店门店仓', fallbackCenterId: 'WH-EC-SH' },
  { id: 'WH-ST-BJ', shortName: '北京三里屯店', fullName: '北京三里屯体验店门店仓', fallbackCenterId: 'WH-NC-BJ' },
  { id: 'WH-ST-SZ', shortName: '深圳万象城店', fullName: '深圳万象城体验店门店仓', fallbackCenterId: 'WH-SC-SZ' },
] as const;

/** 3大主仓标准字典（华东40托 / 华南35托 / 华北25托） */
export const CENTRAL_WAREHOUSE_IDS = ['WH-EC-SH', 'WH-SC-SZ', 'WH-NC-BJ'] as const;

/** 排车产能监控7日窗口 */
export const DISPATCH_7_DAY_WINDOW: readonly string[] = [
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
  '2026-12-21',
  '2026-12-22',
];

/** 调拨供需四场景元数据 */
export const SCENARIO_META: Record<
  AllocationScenario,
  {
    label: string;
    shortLabel: string;
    tone: StatusTone;
    ratioRange: string;
    strategyDesc: string;
    barColor: string;
    badgeBg: string;
  }
> = {
  SEVERE_SHORTAGE: {
    label: '极度缺货',
    shortLabel: '极度缺货',
    tone: 'danger',
    ratioRange: 'R < 0.50',
    strategyDesc: '优先保底陈列（单店保底5件），余量按门店分货比例严格配额切分',
    barColor: 'bg-rose-500',
    badgeBg: 'bg-rose-50 border-rose-200 text-rose-800',
  },
  SHORTAGE: {
    label: '缺货',
    shortLabel: '缺货',
    tone: 'warning',
    ratioRange: '0.50 ≤ R < 0.95',
    strategyDesc: '按各店核准分货比例等比缩放分配，末店承接余量并提示周度缺口',
    barColor: 'bg-amber-500',
    badgeBg: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  BALANCED: {
    label: '平衡',
    shortLabel: '平衡',
    tone: 'success',
    ratioRange: '0.95 ≤ R < 1.20',
    strategyDesc: '全额满足各门店净需求，保持门店库存健康周转与FEFO顺畅消耗',
    barColor: 'bg-emerald-500',
    badgeBg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  },
  SURPLUS: {
    label: '充足',
    shortLabel: '充足',
    tone: 'info',
    ratioRange: 'R ≥ 1.20',
    strategyDesc: '满足全量净需求并叠加0.5周安全缓冲备货，提升旺季门店现货率',
    barColor: 'bg-sky-500',
    badgeBg: 'bg-sky-50 border-sky-200 text-sky-800',
  },
};

/** FEFO 批次三类异常诊断元数据 */
export const BATCH_ALERT_META: Record<
  BatchImbalanceAlertType,
  {
    label: string;
    tone: StatusTone;
    ruleDesc: string;
    suggestion: string;
    borderClass: string;
    bgClass: string;
  }
> = {
  BATCH_INVERSION: {
    label: '批次倒置 (>=15天)',
    tone: 'danger',
    ruleDesc: '中心仓拟发批次生产日期晚于门店现存批次 ≥ 15天，存在“新货压旧货”效期倒置风险',
    suggestion: '建议优先消化门店现存旧批次，或将门店临期旧批反向退回中心仓统筹调剂',
    borderClass: 'border-rose-200/90',
    bgClass: 'bg-rose-50/60',
  },
  CONTINUOUS_CROSS_MONTH: {
    label: '连续跨月混批',
    tone: 'warning',
    ruleDesc: '门店在连续周次消耗中将跨越两个不同生产月份批次，易引发终端效期陈列混杂',
    suggestion: '建议在WMS出库单明确标注批次切分点，提醒门店按FEFO分区陈列核销',
    borderClass: 'border-amber-200/90',
    bgClass: 'bg-amber-50/60',
  },
  BATCH_SHORTAGE: {
    label: '未临期批次断供',
    tone: 'danger',
    ruleDesc: '中心仓满足门店效期红线（剩余 > 90天）的可用批次总量低于门店净需求，存在断供缺口',
    suggestion: '建议及时触发缺货采购补单，或对临期批次执行专项促销/正转次隔离',
    borderClass: 'border-rose-200/90',
    bgClass: 'bg-rose-50/60',
  },
};

/** 批次计划状态映射 */
export const BATCH_PLAN_STATUS_META: Record<
  'GENERATED' | 'CONFIRMED' | 'SCHEDULED',
  { label: string; tone: StatusTone }
> = {
  GENERATED: { label: '算法已生成', tone: 'info' },
  CONFIRMED: { label: '人工已复核', tone: 'warning' },
  SCHEDULED: { label: '已锁定排车', tone: 'success' },
};

/** 排车单状态映射 */
export const VEHICLE_PLAN_STATUS_META: Record<
  VehicleDispatchPlan['status'],
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '草稿(待校验)', tone: 'danger' },
  VALIDATED: { label: '校验通过·待落单', tone: 'info' },
  DISPATCHED: { label: '已落单调拨', tone: 'special' },
  COMPLETED: { label: '调拨已完成', tone: 'success' },
};

/** 调拨单状态映射 */
export const TRANSFER_STATUS_META: Record<
  TransferOrder['status'],
  { label: string; tone: StatusTone }
> = {
  CREATED: { label: '已创建', tone: 'neutral' },
  APPROVED: { label: '已锁库待出', tone: 'info' },
  OUTBOUND_IN_TRANSIT: { label: '出库在途', tone: 'warning' },
  INBOUND_COMPLETED: { label: '入库完成', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

/** 调拨单来源映射 */
export const TRANSFER_SOURCE_META: Record<
  TransferOrder['source'],
  { label: string; tone: StatusTone; direction: 'FORWARD' | 'REVERSE' }
> = {
  INTELLIGENT_DISPATCH: { label: '智能排车落单', tone: 'special', direction: 'FORWARD' },
  MANUAL: { label: '人工仓间调拨', tone: 'info', direction: 'FORWARD' },
  REVERSE_SLOW_MOVING: { label: '滞销反向调回', tone: 'warning', direction: 'REVERSE' },
};

/** 门店组中文映射 */
export const STORE_GROUP_LABELS: Record<'FLAGSHIP_O2O' | 'DEALER_NETWORK', string> = {
  FLAGSHIP_O2O: '直营旗舰体验店组',
  DEALER_NETWORK: '区域授权经销网络',
};

/** DIO周转天数红绿灯分级 */
export interface DioHealthMeta {
  level: 'SHORTAGE' | 'TIGHT' | 'HEALTHY' | 'SLOW_MOVING';
  label: string;
  tone: StatusTone;
  cellClass: string;
  dotClass: string;
  desc: string;
}

export function getDioHealthMeta(dioDays: number): DioHealthMeta {
  if (dioDays < 7) {
    return {
      level: 'SHORTAGE',
      label: '断货红灯',
      tone: 'danger',
      cellClass: 'border-rose-200 bg-rose-50/85 text-rose-800',
      dotClass: 'bg-rose-500',
      desc: 'DIO < 7天，随时断货，需加急补货',
    };
  }
  if (dioDays < 15) {
    return {
      level: 'TIGHT',
      label: '偏紧预警',
      tone: 'warning',
      cellClass: 'border-amber-200 bg-amber-50/85 text-amber-800',
      dotClass: 'bg-amber-500',
      desc: '7 ≤ DIO < 15天，库存偏紧，建议按周计划补货',
    };
  }
  if (dioDays <= 30) {
    return {
      level: 'HEALTHY',
      label: '健康周转',
      tone: 'success',
      cellClass: 'border-emerald-200 bg-emerald-50/80 text-emerald-800',
      dotClass: 'bg-emerald-500',
      desc: '15 ≤ DIO ≤ 30天，周转效率最佳区间',
    };
  }
  return {
    level: 'SLOW_MOVING',
    label: '滞销高DIO',
    tone: 'special',
    cellClass: 'border-[#BFD5FF] bg-[#EEF4FF] text-[#1664FF]',
    dotClass: 'bg-[#1664FF]',
    desc: 'DIO > 30天，资金占用偏高，建议发起滞销反向调拨',
  };
}

/** 常用名称与数值格式化辅助 */
export function getWarehouseShortName(
  warehouses: PhysicalWarehouse[],
  warehouseId: string,
): string {
  const storeCol = STORE_WAREHOUSE_COLUMNS.find((s) => s.id === warehouseId);
  if (storeCol) return storeCol.shortName;
  if (warehouseId === 'WH-EC-SH') return '华东中心仓';
  if (warehouseId === 'WH-SC-SZ') return '华南中心仓';
  if (warehouseId === 'WH-NC-BJ') return '华北区域仓';
  return warehouses.find((w) => w.id === warehouseId)?.name ?? warehouseId;
}

export function getWarehouseFullName(
  warehouses: PhysicalWarehouse[],
  warehouseId: string,
): string {
  return warehouses.find((w) => w.id === warehouseId)?.name ?? warehouseId;
}

export function getFallbackCenterWarehouseId(storeWarehouseId: string): string {
  return (
    STORE_WAREHOUSE_COLUMNS.find((s) => s.id === storeWarehouseId)?.fallbackCenterId ??
    'WH-EC-SH'
  );
}

export function getMaterialMeta(
  materials: BaseMaterial[],
  code: string,
): BaseMaterial | undefined {
  return materials.find((m) => m.code === code);
}

export function getCategoryName(
  categories: Category[],
  categoryId?: string,
): string {
  if (!categoryId) return '未分类';
  return categories.find((c) => c.id === categoryId)?.name ?? categoryId;
}

export function formatPallets(pallets: number): string {
  return `${pallets.toFixed(1)} 托`;
}

export function formatWeightKg(weightKg: number): string {
  return `${new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(weightKg)} kg`;
}

/** 根据批次号分配稳定可读的甘特条配色 */
const GANTT_BATCH_STYLES = [
  'bg-[#EEF4FF] text-[#1664FF] border-[#BFD5FF]',
  'bg-[#F7F9FC] text-[#1D2129] border-[#E5E8EF]',
  'bg-[#F2F4F8] text-[#4E5969] border-[#C9CDD4]',
  'bg-[#E8F3FF] text-[#0E4FD6] border-[#93B8FF]',
] as const;

export function getBatchGanttStyle(batchNo: string | undefined, paletteIndexMap: Map<string, number>): string {
  if (!batchNo) return 'bg-slate-100 text-slate-500 border-slate-200';
  let idx = paletteIndexMap.get(batchNo);
  if (idx === undefined) {
    idx = paletteIndexMap.size % GANTT_BATCH_STYLES.length;
    paletteIndexMap.set(batchNo, idx);
  }
  return GANTT_BATCH_STYLES[idx];
}

/** 统一分发动作并弹出 Toast 回执 */
export function useAllocationDispatch() {
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  return useCallback(
    <T = unknown>(
      action: OmsAction,
      options?: {
        successTitle?: string;
        errorTitle?: string;
        silentSuccess?: boolean;
      },
    ) => {
      const res = dispatch<T>(action);
      if (res.ok) {
        if (!options?.silentSuccess) {
          pushToast({
            tone: 'success',
            title: options?.successTitle ?? '操作执行成功',
            description: res.message,
            actionDoc: res.primaryDoc,
            actionLabel: res.primaryDoc ? '联查单据' : undefined,
          });
        }
      } else {
        pushToast({
          tone: 'error',
          title: options?.errorTitle ?? '算法规则强拦截',
          description: res.message,
        });
      }
      return res;
    },
    [dispatch, pushToast],
  );
}
