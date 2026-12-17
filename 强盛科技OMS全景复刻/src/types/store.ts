/**
 * 强盛科技全渠道OMS中台 - 根Store状态契约、模拟器回执与全量OmsAction联合类型
 * 严格遵循 implementation_plan.md 第零节10项裁定与第四节4.8/4.9规范
 */

import type {
  AllocationBatchPlan,
  AllocationWeekCode,
  StoreDemandPlan,
  StoreDistributionRatio,
  TransferOrder,
  VehicleDispatchPlan,
  VehicleType,
} from './allocation';
import type { AuditLog, DocumentRef } from './common';
import type {
  EInvoiceRecord,
  FeeCategoryItem,
  FeeSplitRule,
  LogisticsReconciliationBill,
  PeriodClosingRecord,
  PlatformStatementBill,
  PurchaseSettlementBill,
  ReceivableBill,
  ReconciliationRecord,
  RefundSettlementRecord,
} from './finance';
import type {
  FulfillmentOrder,
  LogisticsPackage,
  StoreRejectReasonCode,
  StoreRejectRecord,
  StoreReturnOrder,
  WaybillTemplate,
} from './fulfillment';
import type {
  AlertNotification,
  AlertRule,
  ApiMessageLog,
  ExternalSystemBinding,
  WmsResultRecord,
} from './integration';
import type {
  ActivityStockPool,
  BatchInventoryItem,
  BatchLedgerEvent,
  DispatchStockPool,
  InventoryLedger,
  LogicalInventory,
  PhysicalStockoutAlert,
  ShopInventoryMirror,
  SnInventoryItem,
  SnLedgerEvent,
  StockDocument,
  WmsStockReconcileRecord,
} from './inventory';
import type {
  AdminRegionNode,
  BusinessPartner,
  Company,
  CompanyOrgNode,
  CustomerProfile,
  Employee,
  LogicalWarehouse,
  LogisticsCarrier,
  PhysicalWarehouse,
  ReasonDictionary,
  RegionalWarehouse,
  RegionWarehouseRule,
  Shop,
  StoreOutlet,
  TagDefinition,
  TagGroup,
} from './master';
import type {
  AfterSalesOrder,
  AfterSalesType,
  OrderInvoiceRequest,
  OrderJourneyEvent,
  OrderObjectLine,
  OrderPaymentRecord,
  RawPlatformOrder,
  RecallOrder,
  ReturnQcRecord,
  SalesOrder,
  SalesOrderType,
  SalesVoucher,
  SellerFlagColor,
} from './order';
import type {
  BarcodeChangeOrder,
  BaseMaterial,
  Brand,
  Category,
  MaterialWarehouseSyncRecord,
  PackagingUnit,
  PlatformSkuMapping,
  PricePolicy,
  ProductAttribute,
  SalesProduct,
  StoreProductListing,
} from './product';
import type {
  AiAssistantMessage,
  AiPendingWriteAction,
  AiToolAuditLog,
  AsyncExportTask,
  ChannelFulfillmentConfig,
  RbacRole,
  SystemSettings,
} from './settings';
import type { AnyStrategyAction, StrategyRule } from './strategy';
import type {
  GiftGrantLedger,
  PromotionCampaign,
  PurchaseOrder,
  PurchaseReceiptOrder,
  PurchaseReturnOrder,
} from './supplyPromo';

/** 顶栏「业务演练模拟器」下单子剧本枚举（大写） */
export type SimulatorOrderPreset =
  | 'NORMAL'
  | 'BUNDLE_SPLIT'
  | 'PROMO_TOP_M_GIFT'
  | 'SCALPER_SUSPECT'
  | 'OUT_OF_STOCK_HOLD';

/** 顶栏「业务演练模拟器」五大剧本枚举 */
export type SimulatorScenarioType =
  | 'SIMULATE_PLATFORM_ORDER'
  | 'SIMULATE_WMS_OUTBOUND'
  | 'SIMULATE_STORE_REJECT_REROUTE'
  | 'SIMULATE_REFUND_INTERCEPT'
  | 'RESET_ALL_DEMO_DATA';

/** 模拟器结构化执行回执 */
export interface SimulatorRunReceipt {
  id: string;
  scenario: SimulatorScenarioType;
  title: string;
  executedAt: string;
  status: 'success' | 'warning' | 'blocked';
  summary: string;
  primaryDoc?: DocumentRef;
  hitRules?: string[];
  sideEffects: string[];
}

/** 全域根状态 OmsStoreState（十大业务切片） */
export interface OmsStoreState {
  meta: {
    schemaVersion: string; // '1.0.0'
    seedInitializedAt: string;
    sequenceCounters: Record<string, number>;
    simulatorLastRunAt?: string;
    simulatorRunCount: number;
  };
  master: {
    companies: Company[];
    orgNodes: CompanyOrgNode[];
    employees: Employee[];
    partners: BusinessPartner[];
    customers: CustomerProfile[];
    shops: Shop[];
    storeOutlets: StoreOutlet[];
    physicalWarehouses: PhysicalWarehouse[];
    logicalWarehouses: LogicalWarehouse[];
    regionalWarehouses: RegionalWarehouse[];
    regionWarehouseRules: RegionWarehouseRule[];
    carriers: LogisticsCarrier[];
    regions: AdminRegionNode[];
    tagGroups: TagGroup[];
    tags: TagDefinition[];
    reasonDicts: ReasonDictionary[];
  };
  product: {
    brands: Brand[];
    categories: Category[];
    attributes: ProductAttribute[];
    packagingUnits: PackagingUnit[];
    baseMaterials: BaseMaterial[];
    materialSyncLogs: MaterialWarehouseSyncRecord[];
    barcodeChangeOrders: BarcodeChangeOrder[];
    salesProducts: SalesProduct[];
    platformSkuMappings: PlatformSkuMapping[];
    storeProducts: StoreProductListing[];
    pricePolicies: PricePolicy[];
  };
  inventory: {
    logicalInventories: LogicalInventory[];
    shopMirrors: ShopInventoryMirror[];
    activityPools: ActivityStockPool[];
    ledgers: InventoryLedger[];
    snItems: SnInventoryItem[];
    snLedgers: SnLedgerEvent[];
    batches: BatchInventoryItem[];
    batchLedgers: BatchLedgerEvent[];
    stockDocuments: StockDocument[];
    wmsReconcileRecords: WmsStockReconcileRecord[];
    stockoutAlerts: PhysicalStockoutAlert[];
    dispatchPools: DispatchStockPool[];
  };
  strategies: StrategyRule<AnyStrategyAction>[];
  orders: {
    rawOrders: RawPlatformOrder[];
    salesOrders: SalesOrder[];
    journeyEvents: OrderJourneyEvent[];
    fulfillments: FulfillmentOrder[];
    storeRejectRecords: StoreRejectRecord[];
    packages: LogisticsPackage[];
    waybillTemplates: WaybillTemplate[];
    storeReturnOrders: StoreReturnOrder[];
    afterSales: AfterSalesOrder[];
    returnQcRecords: ReturnQcRecord[];
    recallOrders: RecallOrder[];
    salesVouchers: SalesVoucher[];
  };
  allocation: {
    distributionRatios: StoreDistributionRatio[];
    demandPlans: StoreDemandPlan[];
    batchPlans: AllocationBatchPlan[];
    vehiclePlans: VehicleDispatchPlan[];
    transferOrders: TransferOrder[];
  };
  finance: {
    receivableBills: ReceivableBill[];
    statementBills: PlatformStatementBill[];
    feeCategories: FeeCategoryItem[];
    feeSplitRules: FeeSplitRule[];
    reconciliations: ReconciliationRecord[];
    periodClosings: PeriodClosingRecord[];
    refundSettlements: RefundSettlementRecord[];
    purchaseSettlements: PurchaseSettlementBill[];
    logisticsBills: LogisticsReconciliationBill[];
    invoices: EInvoiceRecord[];
  };
  supplyPromo: {
    purchaseOrders: PurchaseOrder[];
    purchaseReceipts: PurchaseReceiptOrder[];
    purchaseReturns: PurchaseReturnOrder[];
    campaigns: PromotionCampaign[];
    giftGrantLedgers: GiftGrantLedger[];
  };
  ops: {
    wmsResultQueue: WmsResultRecord[];
    externalSystems: ExternalSystemBinding[];
    apiLogs: ApiMessageLog[];
    alertRules: AlertRule[];
    alerts: AlertNotification[];
    auditLogs: AuditLog[];
    asyncTasks: AsyncExportTask[];
    roles: RbacRole[];
    channelConfigs: ChannelFulfillmentConfig[];
    aiMessages: AiAssistantMessage[];
    aiPendingActions: AiPendingWriteAction[];
    aiAuditLogs: AiToolAuditLog[];
    settings: SystemSettings;
  };
}

/** 业务演练与全中心统一 Action 判别联合 */
export type OmsAction =
  // ============== 1. 业务演练模拟器 5 大剧本 ==============
  | {
      type: 'SIMULATE_PLATFORM_ORDER';
      preset: SimulatorOrderPreset;
      operator?: string;
    }
  | {
      type: 'SIMULATE_WMS_OUTBOUND';
      fulfillmentNo?: string;
      operator?: string;
    }
  | {
      type: 'SIMULATE_STORE_REJECT_REROUTE';
      fulfillmentNo?: string;
      reason?: StoreRejectReasonCode;
      operator?: string;
    }
  | {
      type: 'SIMULATE_REFUND_INTERCEPT';
      orderNo?: string;
      mode?: 'WMS_INTERCEPT_SUCCESS' | 'SHIPPED_RECALL';
      operator?: string;
    }
  | {
      type: 'RESET_ALL_DEMO_DATA';
    }
  // ============== 2. 销售订单主状态机与人工操作 ==============
  | {
      type: 'CREATE_MANUAL_ORDER';
      payload: {
        shopId: string;
        orderType?: SalesOrderType;
        platformOrderNo?: string;
        createSource?: SalesOrder['createSource'];
        sourceCloneOrderNo?: string;
        reshipReasonTag?: string;
        isCod?: boolean;
        specifiedWarehouseId?: string;
        specifiedCarrierCode?: string;
        salespersonName?: string;
        memberAccount?: string;
        buyerName: string;
        buyerPhone: string;
        receiverName: string;
        receiverProvince: string;
        receiverCity: string;
        receiverDistrict: string;
        receiverStreet?: string;
        receiverAddress: string;
        receiverTel?: string;
        receiverZip?: string;
        receiverEmail?: string;
        expectedDeliveryTime?: string;
        buyerRemark?: string;
        sellerFlagColor?: SellerFlagColor;
        sellerRemark?: string;
        vasGiftCardNote?: string;
        invoiceRequest?: OrderInvoiceRequest;
        freightCents?: number;
        insuredFeeCents?: number;
        platformSubsidyCents?: number;
        orderManualAdjustCents?: number;
        orderObjects?: OrderObjectLine[];
        paymentRecords?: OrderPaymentRecord[];
        items: Array<{
          salesProductSkuCode: string;
          qty: number;
          overrideDealTotalCents?: number;
          isGift?: boolean;
          latestShipAt?: string;
        }>;
      };
      operator?: string;
    }
  | {
      type: 'ORDER_REPLACE_ITEM';
      orderId: string;
      lineId: string;
      newBaseMaterialCode: string;
      reason?: string;
      operator?: string;
    }
  | { type: 'ORDER_AUDIT_APPROVE'; orderId: string; operator?: string }
  | { type: 'ORDER_REVERSE_AUDIT'; orderId: string; reason?: string; operator?: string }
  | { type: 'ORDER_HOLD'; orderId: string; holdReasonCode: string; holdReasonLabel?: string; durationMinutes?: number; operator?: string }
  | { type: 'ORDER_RELEASE_HOLD'; orderId: string; operator?: string; bypassPresaleGuard?: boolean }
  | { type: 'ORDER_REAUDIT_APPROVE'; orderId: string; operator?: string }
  | { type: 'ORDER_REAUDIT_CANCEL_SCALPER'; orderId: string; operator?: string }
  | {
      type: 'ORDER_FIX_EXCEPTION_AND_RERUN';
      orderId: string;
      receiverName?: string;
      receiverProvince?: string;
      receiverCity?: string;
      receiverDistrict?: string;
      receiverAddress?: string;
      sellerRemark?: string;
      specifiedCarrierCode?: string;
      operator?: string;
    }
  | { type: 'ORDER_RERUN_PIPELINE'; orderId: string; operator?: string }
  | { type: 'ORDER_SPLIT_BY_STOCK'; orderId: string; operator?: string }
  | { type: 'ORDER_MANUAL_SPLIT'; orderId: string; splitLineIds: string[]; operator?: string }
  | { type: 'ORDER_MERGE'; orderIds: string[]; operator?: string }
  | { type: 'ORDER_CHANGE_WAREHOUSE_CARRIER'; orderId: string; physicalWarehouseId?: string; carrierCode?: string; operator?: string }
  | { type: 'ORDER_ADD_TAG'; orderId: string; tagCode: string; operator?: string }
  | { type: 'ORDER_REMOVE_TAG'; orderId: string; tagCode: string; operator?: string }
  | { type: 'ORDER_CANCEL'; orderId: string; reason?: string; operator?: string }
  | { type: 'ORDER_CONFIRM_RECEIPT'; orderId: string; operator?: string }
  | { type: 'ORDER_CONVERT_SHORTAGE_TO_PO'; orderId: string; operator?: string }
  // ============== 3. 履约中心与门店O2O ==============
  | { type: 'FULFILLMENT_DISPATCH_WMS'; fulfillmentId: string; operator?: string }
  | { type: 'FULFILLMENT_PRINT_WAYBILL'; fulfillmentId: string; carrierCode?: string; operator?: string }
  | { type: 'FULFILLMENT_WMS_OUTBOUND'; fulfillmentId: string; waybillNo?: string; snCodes?: string[]; operator?: string }
  | { type: 'FULFILLMENT_REQUEST_CANCEL'; fulfillmentId: string; reason?: string; operator?: string }
  | { type: 'FULFILLMENT_STORE_ACCEPT'; fulfillmentId: string; operator?: string }
  | { type: 'FULFILLMENT_STORE_READY_PICKUP'; fulfillmentId: string; operator?: string }
  | { type: 'FULFILLMENT_STORE_SHIP'; fulfillmentId: string; pickupVerifyCode?: string; operator?: string }
  | { type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT'; fulfillmentId: string; reason: StoreRejectReasonCode; operator?: string }
  | { type: 'STORE_RETURN_CONFIRM'; storeReturnId: string; operator?: string }
  // ============== 4. 售后申请、退换质检与包裹追回 ==============
  | {
      type: 'AFTERSALES_CREATE';
      payload: {
        orderId: string;
        afterSalesType: AfterSalesType;
        reasonCode: string;
        reasonText: string;
        refundAmountCents: number;
        items: Array<{ lineId: string; baseMaterialCode: string; qty: number; expectedSn?: string }>;
      };
      operator?: string;
    }
  | { type: 'AFTERSALES_APPROVE'; afterSalesId: string; returnWarehouseId?: string; comment?: string; operator?: string }
  | { type: 'AFTERSALES_REJECT'; afterSalesId: string; comment: string; operator?: string }
  | { type: 'AFTERSALES_SUBMIT_RETURN_WAYBILL'; afterSalesId: string; returnWaybillNo: string; operator?: string }
  | {
      type: 'AFTERSALES_EXECUTE_QC';
      afterSalesId: string;
      inspector?: string;
      items: Array<{
        baseMaterialCode: string;
        goodQty: number;
        defectiveQty: number;
        scannedSn?: string;
      }>;
      remark?: string;
    }
  | { type: 'AFTERSALES_RETURN_TO_SENDER'; afterSalesId: string; operator?: string }
  | { type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK'; recallId: string; operator?: string }
  // ============== 5. 五层库存与仓内作业 ==============
  | { type: 'INVENTORY_UPDATE_CHANNEL_RATIOS'; ratios: Record<string, number>; operator?: string }
  | { type: 'INVENTORY_RECALC_SHOP_MIRRORS'; shopId?: string; operator?: string }
  | { type: 'INVENTORY_TOGGLE_SHOP_SYNC'; mirrorId: string; enabled: boolean; operator?: string }
  | { type: 'INVENTORY_UPDATE_SAFETY_STOCK'; logicalInventoryId: string; safetyStockQty: number; operator?: string }
  | {
      type: 'INVENTORY_GOOD_TO_DEFECTIVE';
      physicalWarehouseId: string;
      baseMaterialCode: string;
      qty: number;
      batchNo?: string;
      snCodes?: string[];
      reason?: string;
      operator?: string;
    }
  | {
      type: 'INVENTORY_MANUAL_FREEZE';
      logicalWarehouseId: string;
      baseMaterialCode: string;
      qty: number;
      batchId?: string;
      batchNo?: string;
      campaignName?: string;
      shopId?: string;
      expireAt?: string;
      operator?: string;
    }
  | { type: 'INVENTORY_RELEASE_FREEZE'; poolId?: string; stockDocId?: string; operator?: string }
  | {
      type: 'INVENTORY_STOCKTAKE_ADJUST';
      logicalWarehouseId: string;
      baseMaterialCode: string;
      countedQty: number;
      draftStockDocId?: string;
      reconcileRecordId?: string;
      reason?: string;
      operator?: string;
    }
  | { type: 'INVENTORY_WMS_RECONCILE'; physicalWarehouseId: string; operator?: string }
  | { type: 'INVENTORY_RELEASE_STOCKOUT_ALERT'; alertId: string; operator?: string }
  | { type: 'TRANSFER_CREATE'; fromWarehouseId: string; toWarehouseId: string; lines: Array<{ baseMaterialCode: string; qty: number; batchNo?: string }>; operator?: string }
  | { type: 'TRANSFER_SHIP_OUT'; transferId: string; operator?: string }
  | { type: 'TRANSFER_RECEIVE_IN'; transferId: string; operator?: string }
  // ============== 6. 11类可视化策略引擎 ==============
  | { type: 'STRATEGY_TOGGLE'; ruleId: string; enabled: boolean; operator?: string }
  | { type: 'STRATEGY_MOVE_PRIORITY'; ruleId: string; direction: 'up' | 'down'; operator?: string }
  | { type: 'STRATEGY_SAVE_RULE'; rule: StrategyRule<AnyStrategyAction>; operator?: string }
  | { type: 'STRATEGY_CREATE_RULE'; draft: Omit<StrategyRule<AnyStrategyAction>, 'id' | 'priority' | 'version' | 'hitCount' | 'updatedAt'>; operator?: string }
  | { type: 'STRATEGY_DELETE_RULE'; ruleId: string; operator?: string }
  | { type: 'CHANNEL_CONFIG_SAVE'; config: ChannelFulfillmentConfig; operator?: string }
  // ============== 7. 智能调拨引擎 ==============
  | { type: 'ALLOCATION_RECALC_RATIO'; ratioId: string; selectedHistMonths: string[]; replacedFromMaterialCode?: string; operator?: string }
  | { type: 'ALLOCATION_SAVE_MANUAL_RATIO'; ratioId: string; storeRatioMap: Record<string, number>; operator?: string }
  | { type: 'ALLOCATION_UPDATE_DEMAND_WEEK'; demandPlanId: string; weekCode: AllocationWeekCode; plannedQty: number; operator?: string }
  | { type: 'ALLOCATION_RUN_BATCH_ENGINE'; month: string; fromWarehouseId: string; baseMaterialCode: string; operator?: string }
  | { type: 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY'; batchPlanId: string; storeWarehouseId: string; allocatedQty: number; operator?: string }
  | {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE';
      payload: {
        batchPlanId?: string;
        fromWarehouseId: string;
        toWarehouseId: string;
        shipDate: string;
        vehicleType: VehicleType;
        lines: Array<{ baseMaterialCode: string; qty: number; batchNo?: string }>;
      };
      operator?: string;
    }
  | { type: 'ALLOCATION_DISPATCH_TO_TRANSFER'; vehiclePlanId: string; operator?: string }
  // ============== 8. 财务结算与数电发票 ==============
  | { type: 'FINANCE_IMPORT_MOCK_STATEMENTS'; shopId?: string; operator?: string }
  | { type: 'FINANCE_RUN_AUTO_RECONCILE'; periodMonth?: string; operator?: string }
  | { type: 'FINANCE_RESOLVE_DIFF'; reconciliationId: string; resolveNote: string; operator?: string }
  | { type: 'FINANCE_CLOSE_PERIOD'; periodMonth: string; shopId?: string; operator?: string }
  | { type: 'FINANCE_ISSUE_BLUE_INVOICE'; orderId: string; buyerTitle?: string; buyerTaxNo?: string; invoiceCategory?: 'ORDINARY_E' | 'SPECIAL_E'; operator?: string }
  | { type: 'FINANCE_ISSUE_RED_INVOICE'; blueInvoiceId: string; reason?: string; operator?: string }
  | { type: 'FINANCE_CONFIRM_REFUND_SETTLEMENT'; settlementId: string; operator?: string }
  | { type: 'FINANCE_SETTLE_LOGISTICS_BILL'; billId: string; operator?: string }
  | { type: 'FINANCE_SAVE_FEE_RULE'; rule: FeeSplitRule; operator?: string }
  // ============== 9. 采购与营销 ==============
  | {
      type: 'PURCHASE_CREATE_ORDER';
      payload: {
        supplierId: string;
        supplierName: string;
        targetWarehouseId: string;
        lines: Array<{ baseMaterialCode: string; orderQty: number; unitCostCents: number }>;
        sourceShortageOrderIds?: string[];
      };
      operator?: string;
    }
  | { type: 'PURCHASE_APPROVE_ORDER'; poId: string; operator?: string }
  | { type: 'PURCHASE_RECEIVE_INBOUND'; poId: string; operator?: string }
  | { type: 'PURCHASE_RETURN_COMPLETE'; returnId: string; operator?: string }
  | { type: 'CAMPAIGN_PAUSE_AND_RELEASE'; campaignId: string; operator?: string }
  // ============== 10. 主数据、商品、接口监控与配置CRUD ==============
  | { type: 'MASTER_UPSERT_ENTITY'; entity: 'company' | 'orgNode' | 'employee' | 'partner' | 'shop' | 'storeOutlet' | 'physicalWarehouse' | 'logicalWarehouse' | 'carrier' | 'tag' | 'reasonDict'; record: Record<string, unknown>; operator?: string }
  | { type: 'MASTER_DELETE_ENTITY'; entity: 'tag' | 'reasonDict' | 'orgNode'; id: string; operator?: string }
  | { type: 'PRODUCT_UPSERT_MATERIAL'; material: BaseMaterial; operator?: string }
  | { type: 'PRODUCT_UPSERT_SALES_SKU'; product: SalesProduct; operator?: string }
  | { type: 'PRODUCT_BIND_PLATFORM_MAPPING'; mappingId: string; salesProductSkuCode: string; operator?: string }
  | { type: 'PRODUCT_SYNC_MATERIAL_TO_WMS'; syncRecordId: string; operator?: string }
  | { type: 'PRODUCT_SAVE_PRICE_POLICY'; policy: PricePolicy; operator?: string }
  | { type: 'INTEGRATION_RETRY_API_LOG'; logId: string; operator?: string }
  | { type: 'INTEGRATION_RETRY_RAW_ORDER'; rawOrderId: string; operator?: string }
  | { type: 'INTEGRATION_CONVERT_WMS_RESULT'; resultId: string; operator?: string }
  | { type: 'INTEGRATION_TOGGLE_ALERT_RULE'; alertRuleId: string; enabled: boolean; thresholdValue?: number; operator?: string }
  | { type: 'INTEGRATION_MARK_ALERT_READ'; alertId?: string; markAll?: boolean }
  | { type: 'INTEGRATION_HANDLE_ALERT'; alertId: string; operator?: string }
  | { type: 'SETTINGS_UPDATE'; patch: Partial<SystemSettings>; operator?: string }
  | { type: 'RBAC_SAVE_ROLE'; role: RbacRole; operator?: string }
  // ============== 11. AI 运营助手读查与双重确认写入 ==============
  | { type: 'AI_SEND_PROMPT'; prompt: string; operator?: string; roleId?: string }
  | { type: 'AI_CONFIRM_WRITE_ACTION'; pendingActionId: string; token: string; operator?: string; roleId?: string }
  | { type: 'AI_CANCEL_WRITE_ACTION'; pendingActionId: string; operator?: string; roleId?: string };
