/**
 * 库存中心领域契约（对应 /inventory/* #18~#26）
 * 严格遵循权威裁定6：六口径字段名全仓统一
 * onHandQty / availableQty / reservedQty / frozenQty / inTransitQty / safetyStockQty
 */

import type { DocumentRef } from './common';
import type { LogicalWarehouseType } from './master';

/** 六口径标准指标对象（守恒公式：availableQty = max(0, onHandQty - reservedQty - frozenQty)） */
export interface InventorySixMetrics {
  onHandQty: number;
  availableQty: number;
  reservedQty: number;
  frozenQty: number;
  inTransitQty: number;
  safetyStockQty: number;
}

/** L2 逻辑仓库存账本 */
export interface LogicalInventory extends InventorySixMetrics {
  id: string;
  logicalWarehouseId: string;
  physicalWarehouseId: string;
  logicalType: LogicalWarehouseType;
  baseMaterialCode: string;
  updatedAt: string;
}

/** L1 实体仓库存聚合视图（由下属逻辑仓实时聚合派生） */
export interface PhysicalInventorySummary extends InventorySixMetrics {
  physicalWarehouseId: string;
  baseMaterialCode: string;
  goodOnHandQty: number;
  promoOnHandQty: number;
  defectiveOnHandQty: number;
}

/** L4 店铺同步库存镜像 */
export interface ShopInventoryMirror {
  id: string;
  shopId: string;
  salesProductSkuCode: string;
  basePoolAvailableQty: number;
  ladderFactor: number; // 1.0 / 0.5 / 0
  channelRatio: number; // 0~1
  activityLockedQty: number;
  shopSafetyStockQty: number;
  publishedQty: number;
  autoSyncEnabled: boolean;
  lastSyncedAt: string;
  syncStatus: 'SYNCED' | 'PENDING' | 'FAILED';
  failReason?: string;
}

/** 13类不可变库存异动事件枚举 */
export type InventoryEventType =
  | 'ORDER_RESERVE'
  | 'RESERVE_RELEASE'
  | 'SALE_OUTBOUND'
  | 'PURCHASE_IN_TRANSIT'
  | 'PURCHASE_INBOUND'
  | 'RETURN_GOOD_INBOUND'
  | 'RETURN_DEFECT_INBOUND'
  | 'GOOD_TO_DEFECTIVE'
  | 'MANUAL_FREEZE'
  | 'FREEZE_RELEASE'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'STOCKTAKE_ADJUST';

/** 不可变库存异动流水 */
export interface InventoryLedger {
  id: string;
  ledgerNo: string;
  eventType: InventoryEventType;
  physicalWarehouseId: string;
  logicalWarehouseId: string;
  baseMaterialCode: string;
  deltaOnHand: number;
  deltaReserved: number;
  deltaFrozen: number;
  deltaInTransit: number;
  afterOnHand: number;
  afterAvailable: number;
  afterReserved: number;
  afterFrozen: number;
  refDoc: DocumentRef;
  remark?: string;
  operator: string;
  createdAt: string;
}

/** SN 唯一码生命周期状态 */
export type SnStatus =
  | 'IN_STOCK'
  | 'ALLOCATED'
  | 'SHIPPED'
  | 'RETURNED_QC'
  | 'DEFECTIVE'
  | 'VOID';

export interface SnInventoryItem {
  snCode: string; // 例 'SN-QSGAN140-2612-00001'
  baseMaterialCode: string;
  physicalWarehouseId: string;
  logicalWarehouseId: string;
  binLocation?: string; // L0 货位，例 'A01-02-03'
  batchNo?: string;
  status: SnStatus;
  boundOrderId?: string;
  boundFulfillmentId?: string;
  boundAfterSalesId?: string;
  circulateCount: number;
  inboundAt: string;
  outboundAt?: string;
}

export interface SnLedgerEvent {
  id: string;
  snCode: string;
  baseMaterialCode: string;
  fromStatus: SnStatus | 'NEW';
  toStatus: SnStatus;
  warehouseId: string;
  refDoc: DocumentRef;
  operator: string;
  note: string;
  createdAt: string;
}

/** FEFO 效期批次台账 */
export interface BatchInventoryItem {
  id: string;
  batchNo: string; // 例 'LOT-20260901-A'
  baseMaterialCode: string;
  physicalWarehouseId: string;
  logicalWarehouseId: string;
  binLocation?: string;
  manufacturedAt: string;
  expiryDate: string; // FEFO 升序排序键
  qty: number;
  allocatedQty: number;
  detainedQty: number; // 批次质量扣留数量
  nearExpiryAlert: boolean;
}

export interface BatchLedgerEvent {
  id: string;
  batchNo: string;
  baseMaterialCode: string;
  warehouseId: string;
  eventType: InventoryEventType;
  deltaQty: number;
  afterQty: number;
  refDoc: DocumentRef;
  operator: string;
  createdAt: string;
}

/** 大促/直播活动锁库池 */
export interface ActivityStockPool {
  id: string;
  campaignId?: string;
  campaignName: string;
  shopId: string;
  logicalWarehouseId: string;
  baseMaterialCode: string;
  lockedQty: number;
  consumedQty: number;
  startAt: string;
  endAt: string;
  status: 'ACTIVE' | 'ENDED' | 'RELEASED';
}

export type StockDocumentType =
  | 'PURCHASE_IN'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'GOOD_TO_DEFECTIVE'
  | 'STOCKTAKE'
  | 'MANUAL_RESERVE'
  | 'BATCH_DETAIN'
  | 'OTHER_IN'
  | 'OTHER_OUT';

export interface StockDocument {
  id: string;
  docNo: string;
  docType: StockDocumentType;
  fromLogicalWarehouseId?: string;
  toLogicalWarehouseId?: string;
  physicalWarehouseId: string;
  reasonCode?: string;
  reasonText?: string;
  expireAt?: string;
  lines: Array<{
    baseMaterialCode: string;
    qty: number;
    systemQty?: number;
    countedQty?: number;
    batchNo?: string;
    snCodes?: string[];
  }>;
  status: 'DRAFT' | 'APPROVED' | 'COMPLETED' | 'CANCELLED';
  refDoc?: DocumentRef;
  operator: string;
  createdAt: string;
  completedAt?: string;
}

/** WMS 日终库存对账记录 */
export interface WmsStockReconcileRecord {
  id: string;
  reconcileNo: string;
  reconcileDate: string;
  physicalWarehouseId: string;
  baseMaterialCode: string;
  omsOnHandQty: number;
  wmsOnHandQty: number;
  diffQty: number;
  status: 'MATCHED' | 'DIFF_PENDING' | 'ADJUSTED';
  adjustDocId?: string;
  createdAt: string;
}

/** 逻辑仓实物报缺记录 */
export interface PhysicalStockoutAlert {
  id: string;
  logicalWarehouseId: string;
  physicalWarehouseId: string;
  baseMaterialCode: string;
  shortageQty: number;
  sourceDoc: DocumentRef;
  expireAt: string;
  status: 'ACTIVE' | 'RELEASED' | 'RESOLVED';
  createdAt: string;
}

/** 调度库存池条目 */
export interface DispatchStockPool {
  id: string;
  poolCode: string;
  poolName: string;
  sourceLogicalWarehouseIds: string[];
  baseMaterialCode: string;
  dispatchableQty: number;
  allocatedQty: number;
  strategyCode: string;
  updatedAt: string;
}
