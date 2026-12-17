/**
 * 强盛科技全渠道OMS中台 - 全量种子数据聚合入口
 * 导出 createInitialSeedState(): OmsStoreState，使用 structuredClone 返回全新干净副本，
 * 确保一键重置与单元测试间 100% 引用隔离、零污染。
 */

import type { OmsStoreState } from '@/types';
import {
  SEED_ALLOCATION_BATCH_PLANS,
  SEED_DEMAND_PLANS,
  SEED_DISTRIBUTION_RATIOS,
  SEED_TRANSFER_ORDERS,
  SEED_VEHICLE_PLANS,
} from './seedAllocation';
import {
  SEED_EINVOICES,
  SEED_FEE_CATEGORIES,
  SEED_FEE_SPLIT_RULES,
  SEED_LOGISTICS_BILLS,
  SEED_PERIOD_CLOSINGS,
  SEED_PURCHASE_SETTLEMENTS,
  SEED_RECEIVABLE_BILLS,
  SEED_RECONCILIATIONS,
  SEED_REFUND_SETTLEMENTS,
  SEED_STATEMENT_BILLS,
} from './seedFinance';
import {
  SEED_FULFILLMENTS,
  SEED_LOGISTICS_PACKAGES,
  SEED_STORE_REJECT_RECORDS,
  SEED_STORE_RETURN_ORDERS,
  SEED_WAYBILL_TEMPLATES,
} from './seedFulfillment';
import {
  SEED_ALERT_RULES,
  SEED_ALERTS,
  SEED_API_LOGS,
  SEED_EXTERNAL_SYSTEMS,
  SEED_RAW_ORDERS,
  SEED_WMS_RESULT_QUEUE,
} from './seedIntegration';
import {
  SEED_ACTIVITY_STOCK_POOLS,
  SEED_BATCH_INVENTORY_ITEMS,
  SEED_BATCH_LEDGERS,
  SEED_DISPATCH_POOLS,
  SEED_INVENTORY_LEDGERS,
  SEED_LOGICAL_INVENTORIES,
  SEED_SHOP_INVENTORY_MIRRORS,
  SEED_SN_ITEMS,
  SEED_SN_LEDGERS,
  SEED_STOCK_DOCUMENTS,
  SEED_STOCKOUT_ALERTS,
  SEED_WMS_RECONCILE_RECORDS,
} from './seedInventory';
import {
  SEED_CARRIERS,
  SEED_COMPANIES,
  SEED_CUSTOMERS,
  SEED_EMPLOYEES,
  SEED_LOGICAL_WAREHOUSES,
  SEED_ORG_NODES,
  SEED_PARTNERS,
  SEED_PHYSICAL_WAREHOUSES,
  SEED_REGIONAL_WAREHOUSES,
  SEED_REGION_WAREHOUSE_RULES,
  SEED_REGIONS,
  SEED_SHOPS,
  SEED_STORE_OUTLETS,
  SEED_TAG_GROUPS,
  SEED_TAGS,
} from './seedMaster';
import {
  SEED_AFTER_SALES,
  SEED_JOURNEY_EVENTS,
  SEED_RECALL_ORDERS,
  SEED_RETURN_QC_RECORDS,
  SEED_SALES_ORDERS,
  SEED_SALES_VOUCHERS,
} from './seedOrders';
import {
  SEED_ATTRIBUTES,
  SEED_BARCODE_CHANGE_ORDERS,
  SEED_BASE_MATERIALS,
  SEED_BRANDS,
  SEED_CATEGORIES,
  SEED_MATERIAL_SYNC_LOGS,
  SEED_PACKAGING_UNITS,
  SEED_PLATFORM_SKU_MAPPINGS,
  SEED_PRICE_POLICIES,
  SEED_SALES_PRODUCTS,
  SEED_STORE_PRODUCTS,
} from './seedProducts';
import {
  SEED_AI_AUDIT_LOGS,
  SEED_AI_MESSAGES,
  SEED_AI_PENDING_ACTIONS,
  SEED_ASYNC_TASKS,
  SEED_AUDIT_LOGS,
  SEED_CHANNEL_CONFIGS,
  SEED_RBAC_ROLES,
  SEED_REASON_DICTS,
  SEED_SYSTEM_SETTINGS,
} from './seedSettings';
import { SEED_STRATEGIES } from './seedStrategies';
import {
  SEED_GIFT_GRANT_LEDGERS,
  SEED_PROMOTION_CAMPAIGNS,
  SEED_PURCHASE_ORDERS,
  SEED_PURCHASE_RECEIPTS,
  SEED_PURCHASE_RETURNS,
} from './seedSupplyPromo';

export const SEED_SCHEMA_VERSION = '1.0.0';
export const SEED_INITIALIZED_AT = '2026-12-16T10:30:00+08:00';

const BASE_SEED_STATE: OmsStoreState = {
  meta: {
    schemaVersion: SEED_SCHEMA_VERSION,
    seedInitializedAt: SEED_INITIALIZED_AT,
    sequenceCounters: {
      SO: 25,
      FO: 19,
      AS: 5,
      RMA: 3,
      RC: 1,
      TR: 3,
      VD: 5,
      AL: 3,
      PO: 4,
      GRN: 2,
      PR: 2,
      AR: 9,
      AP: 1,
      INV: 8,
      REC: 8,
      ST: 16,
      RF: 3,
      RAW: 9,
      WRES: 5,
      API: 8,
      IL: 12,
      STK: 6,
      WR: 5,
      SV: 6,
      SR: 3,
      AUD: 6,
      ALT: 10,
      AIC: 4,
      EXP: 3,
      SIM: 0,
    },
    simulatorRunCount: 0,
  },
  master: {
    companies: SEED_COMPANIES,
    orgNodes: SEED_ORG_NODES,
    employees: SEED_EMPLOYEES,
    partners: SEED_PARTNERS,
    customers: SEED_CUSTOMERS,
    shops: SEED_SHOPS,
    storeOutlets: SEED_STORE_OUTLETS,
    physicalWarehouses: SEED_PHYSICAL_WAREHOUSES,
    logicalWarehouses: SEED_LOGICAL_WAREHOUSES,
    regionalWarehouses: SEED_REGIONAL_WAREHOUSES,
    regionWarehouseRules: SEED_REGION_WAREHOUSE_RULES,
    carriers: SEED_CARRIERS,
    regions: SEED_REGIONS,
    tagGroups: SEED_TAG_GROUPS,
    tags: SEED_TAGS,
    reasonDicts: SEED_REASON_DICTS,
  },
  product: {
    brands: SEED_BRANDS,
    categories: SEED_CATEGORIES,
    attributes: SEED_ATTRIBUTES,
    packagingUnits: SEED_PACKAGING_UNITS,
    baseMaterials: SEED_BASE_MATERIALS,
    materialSyncLogs: SEED_MATERIAL_SYNC_LOGS,
    barcodeChangeOrders: SEED_BARCODE_CHANGE_ORDERS,
    salesProducts: SEED_SALES_PRODUCTS,
    platformSkuMappings: SEED_PLATFORM_SKU_MAPPINGS,
    storeProducts: SEED_STORE_PRODUCTS,
    pricePolicies: SEED_PRICE_POLICIES,
  },
  inventory: {
    logicalInventories: SEED_LOGICAL_INVENTORIES,
    shopMirrors: SEED_SHOP_INVENTORY_MIRRORS,
    activityPools: SEED_ACTIVITY_STOCK_POOLS,
    ledgers: SEED_INVENTORY_LEDGERS,
    snItems: SEED_SN_ITEMS,
    snLedgers: SEED_SN_LEDGERS,
    batches: SEED_BATCH_INVENTORY_ITEMS,
    batchLedgers: SEED_BATCH_LEDGERS,
    stockDocuments: SEED_STOCK_DOCUMENTS,
    wmsReconcileRecords: SEED_WMS_RECONCILE_RECORDS,
    stockoutAlerts: SEED_STOCKOUT_ALERTS,
    dispatchPools: SEED_DISPATCH_POOLS,
  },
  strategies: SEED_STRATEGIES,
  orders: {
    rawOrders: SEED_RAW_ORDERS,
    salesOrders: SEED_SALES_ORDERS,
    journeyEvents: SEED_JOURNEY_EVENTS,
    fulfillments: SEED_FULFILLMENTS,
    storeRejectRecords: SEED_STORE_REJECT_RECORDS,
    packages: SEED_LOGISTICS_PACKAGES,
    waybillTemplates: SEED_WAYBILL_TEMPLATES,
    storeReturnOrders: SEED_STORE_RETURN_ORDERS,
    afterSales: SEED_AFTER_SALES,
    returnQcRecords: SEED_RETURN_QC_RECORDS,
    recallOrders: SEED_RECALL_ORDERS,
    salesVouchers: SEED_SALES_VOUCHERS,
  },
  allocation: {
    distributionRatios: SEED_DISTRIBUTION_RATIOS,
    demandPlans: SEED_DEMAND_PLANS,
    batchPlans: SEED_ALLOCATION_BATCH_PLANS,
    vehiclePlans: SEED_VEHICLE_PLANS,
    transferOrders: SEED_TRANSFER_ORDERS,
  },
  finance: {
    receivableBills: SEED_RECEIVABLE_BILLS,
    statementBills: SEED_STATEMENT_BILLS,
    feeCategories: SEED_FEE_CATEGORIES,
    feeSplitRules: SEED_FEE_SPLIT_RULES,
    reconciliations: SEED_RECONCILIATIONS,
    periodClosings: SEED_PERIOD_CLOSINGS,
    refundSettlements: SEED_REFUND_SETTLEMENTS,
    purchaseSettlements: SEED_PURCHASE_SETTLEMENTS,
    logisticsBills: SEED_LOGISTICS_BILLS,
    invoices: SEED_EINVOICES,
  },
  supplyPromo: {
    purchaseOrders: SEED_PURCHASE_ORDERS,
    purchaseReceipts: SEED_PURCHASE_RECEIPTS,
    purchaseReturns: SEED_PURCHASE_RETURNS,
    campaigns: SEED_PROMOTION_CAMPAIGNS,
    giftGrantLedgers: SEED_GIFT_GRANT_LEDGERS,
  },
  ops: {
    wmsResultQueue: SEED_WMS_RESULT_QUEUE,
    externalSystems: SEED_EXTERNAL_SYSTEMS,
    apiLogs: SEED_API_LOGS,
    alertRules: SEED_ALERT_RULES,
    alerts: SEED_ALERTS,
    auditLogs: SEED_AUDIT_LOGS,
    asyncTasks: SEED_ASYNC_TASKS,
    roles: SEED_RBAC_ROLES,
    channelConfigs: SEED_CHANNEL_CONFIGS,
    aiMessages: SEED_AI_MESSAGES,
    aiPendingActions: SEED_AI_PENDING_ACTIONS,
    aiAuditLogs: SEED_AI_AUDIT_LOGS,
    settings: SEED_SYSTEM_SETTINGS,
  },
};

/**
 * 创建全新的强盛科技全渠道 OMS 初始业务状态副本（深拷贝隔离，零共享引用污染）
 */
export function createInitialSeedState(): OmsStoreState {
  return structuredClone(BASE_SEED_STATE);
}

export * from './navigation';
export * from './seedAllocation';
export * from './seedFinance';
export * from './seedFulfillment';
export * from './seedIntegration';
export * from './seedInventory';
export * from './seedMaster';
export * from './seedOrders';
export * from './seedProducts';
export * from './seedSettings';
export * from './seedStrategies';
export * from './seedSupplyPromo';
