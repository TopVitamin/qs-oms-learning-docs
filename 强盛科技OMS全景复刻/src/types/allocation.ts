/**
 * 智能调拨中心领域契约（对应 /allocation/* #51~#55）
 * 严格遵循权威裁定8：
 * - 车型字典：VAN_4M2(6托/4000kg) / TRUCK_7M6(12托/10000kg) / TRUCK_9M6(18托/18000kg)
 * - 周次：W1~W5（过去周PGI回填、超额自W5倒扣）
 * - 分货比例万分比基点合计严格 === 10000
 */

export type AllocationWeekCode = 'W1' | 'W2' | 'W3' | 'W4' | 'W5';

export type VehicleType = 'VAN_4M2' | 'TRUCK_7M6' | 'TRUCK_9M6';

export type AllocationScenario =
  | 'SEVERE_SHORTAGE'
  | 'SHORTAGE'
  | 'BALANCED'
  | 'SURPLUS';

export type BatchImbalanceAlertType =
  | 'BATCH_INVERSION'
  | 'CONTINUOUS_CROSS_MONTH'
  | 'BATCH_SHORTAGE';

export interface VehicleSpec {
  type: VehicleType;
  label: string;
  maxPallets: number;
  maxWeightKg: number;
  typicalRoute: string;
}

export interface StoreDistributionRatio {
  id: string;
  month: string; // 如 '2026-12'
  storeGroup: 'FLAGSHIP_O2O' | 'DEALER_NETWORK';
  baseMaterialCode: string;
  selectedHistMonths: string[]; // 参与近7月加权的月份集合
  replacedFromMaterialCode?: string; // 新品替换旧品映射
  storeRatios: Array<{
    storeWarehouseId: string;
    storeName: string;
    hist7MonthQtyByMonth?: Record<string, number>;
    hist7MonthAvgQty: number;
    systemRatioBP: number;
    manualRatioBP: number; // 同组之和必须严格 === 10000
  }>;
  isManualOverride: boolean;
  totalBP: number;
  status: 'DRAFT' | 'LOCKED';
  lockedAt?: string;
}

export interface StoreDemandWeekItem {
  weekCode: AllocationWeekCode;
  plannedQty: number;
  actualPgiQty?: number; // 过去周实际调拨出库回填
  deductedOverflowQty?: number; // 超额自W5倒扣量
  effectiveQty: number;
  isPastWeek: boolean;
}

export interface StoreDemandPlan {
  id: string;
  month: string;
  baseMaterialCode: string;
  storeWarehouseId: string;
  storeName: string;
  storeGroup: 'FLAGSHIP_O2O' | 'DEALER_NETWORK';
  monthlyDemandQty: number;
  weekWeightsBP: [number, number, number, number, number]; // 和=10000
  weeks: StoreDemandWeekItem[];
  locked: boolean;
  updatedAt: string;
}

export interface AllocationBatchPlan {
  id: string;
  planNo: string; // 'AP-202612-001' 或 'AL-YYYYMMDD-NNNN'
  month: string;
  fromWarehouseId: string;
  baseMaterialCode: string;
  onHandQty: number;
  openSoQty: number;
  openDoQty: number;
  inTransitQty: number;
  deployedQty: number;
  allocatableStockQty: number;
  totalDemandQty: number;
  supplyDemandRatio: number;
  scenario: AllocationScenario;
  storeAllocations: Array<{
    storeWarehouseId: string;
    storeName: string;
    currentStoreAvailableQty: number;
    netDemandQty: number;
    suggestedQty: number;
    allocatedQty: number;
    dioDays: number;
    endingBatchNo?: string;
    endingBatchExpiry?: string;
    weekBatchPlan?: Array<{
      weekCode: AllocationWeekCode;
      demandQty: number;
      batchNo?: string;
      shortageQty: number;
    }>;
    imbalanceAlerts: BatchImbalanceAlertType[];
  }>;
  status: 'GENERATED' | 'CONFIRMED' | 'SCHEDULED';
  createdAt: string;
}

export interface VehicleDispatchValidationResult {
  passed: boolean;
  totalQtyOk: boolean;
  vehicleCapacityOk: boolean;
  warehouseDailyCapacityOk: boolean;
  warehouseDailyUsedPallets: number;
  warehouseDailyCapPallets: number;
  alerts: Array<{
    type: 'TOTAL_QTY_EXCEEDED' | 'VEHICLE_PALLET_EXCEEDED' | 'VEHICLE_WEIGHT_EXCEEDED' | 'WAREHOUSE_DAILY_CAPACITY_EXCEEDED';
    message: string;
    exceededPallets?: number;
    exceededWeightKg?: number;
    exceededQty?: number;
  }>;
}

export interface VehicleDispatchPlan {
  id: string;
  dispatchNo: string; // 'VD-YYYYMMDD-NNNN'
  batchPlanId?: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  shipDate: string; // '2026-12-18'
  vehicleType: VehicleType;
  vehicleMaxPallets: number;
  vehicleMaxWeightKg: number;
  allocatedLines: Array<{
    baseMaterialCode: string;
    batchNo?: string;
    qty: number;
    cartons: number;
    pallets: number;
    weightKg: number;
  }>;
  totalQty: number;
  totalCartons: number;
  totalPallets: number;
  totalWeightKg: number;
  palletLoadRatePercent: number;
  validationResult: VehicleDispatchValidationResult;
  transferOrderId?: string;
  status: 'DRAFT' | 'VALIDATED' | 'DISPATCHED' | 'COMPLETED';
  createdAt: string;
}

export interface TransferOrder {
  id: string;
  transferNo: string; // 'TR-YYYYMMDD-NNNN'
  source: 'MANUAL' | 'INTELLIGENT_DISPATCH' | 'REVERSE_SLOW_MOVING';
  vehiclePlanId?: string;
  dispatchNo?: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  lines: Array<{
    baseMaterialCode: string;
    plannedQty: number;
    shippedQty: number;
    receivedQty: number;
    batchNo?: string;
    deductedBatches?: Array<{ batchNo: string; qty: number }>;
    transferredSns?: string[];
  }>;
  status: 'CREATED' | 'APPROVED' | 'OUTBOUND_IN_TRANSIT' | 'INBOUND_COMPLETED' | 'CANCELLED';
  operator: string;
  createdAt: string;
  completedAt?: string;
}
