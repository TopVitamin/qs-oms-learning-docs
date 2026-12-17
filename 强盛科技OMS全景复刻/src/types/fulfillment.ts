/**
 * 履约中心领域契约（对应 /fulfillment/* #47~#50）
 */

export type FulfillmentNodeType = 'WAREHOUSE' | 'STORE_O2O' | 'VIRTUAL';

export type FulfillmentStatus =
  | 'CREATED'
  | 'DISPATCHED_WMS'
  | 'PICKING_PACKING'
  | 'LABEL_PRINTED'
  | 'STORE_PENDING_ACCEPT'
  | 'STORE_ACCEPTED'
  | 'STORE_READY_PICKUP'
  | 'STORE_REJECTED'
  | 'STORE_TIMEOUT'
  | 'REROUTED_CLOSED'
  | 'VIRTUAL_ISSUED'
  | 'SHIPPED'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'INTERCEPT_FAILED_SHIPPED';

export interface FulfillmentLineItem {
  lineId: string;
  baseMaterialCode: string;
  materialName?: string;
  qty: number;
  shippedQty?: number;
  assignedSns: string[];
  assignedBatchNo?: string;
}

export interface FulfillmentOrder {
  id: string;
  fulfillmentNo: string; // 'FO-YYYYMMDD-NNNN'
  orderId: string;
  orderNo: string;
  shopId: string;
  fulfillmentNodeType: FulfillmentNodeType;
  deliveryMode?: 'EXPRESS' | 'INTRA_CITY' | 'STORE_PICKUP' | 'VIRTUAL_CODE';
  physicalWarehouseId: string;
  logicalWarehouseId: string;
  carrierCode: string;
  waybillNo?: string;
  status: FulfillmentStatus;
  wmsSyncStatus?: 'NOT_SENT' | 'SENT' | 'CANCEL_SENT' | 'CALLBACK_OK' | 'FAILED';
  vasCode?: string;
  packagingMaterialCode?: string;
  measuredWeightGrams?: number;
  estimatedWeightGrams?: number;
  pickupVerifyCode?: string;
  items: FulfillmentLineItem[];
  storeAcceptDeadlineAt?: string;
  reroutedFromFulfillmentId?: string;
  reroutedToFulfillmentId?: string;
  wmsInterceptReason?: string;
  virtualVoucherCode?: string;
  dispatchedAt?: string;
  labelPrintedAt?: string;
  shippedAt?: string;
  createdAt: string;
}

export type StoreRejectReasonCode =
  | 'OUT_OF_STOCK'
  | 'CAPACITY_FULL'
  | 'DAMAGED_DISPLAY'
  | 'ACCEPT_TIMEOUT';

export interface StoreRejectRecord {
  id: string;
  fulfillmentId: string;
  fulfillmentNo: string;
  orderId: string;
  orderNo: string;
  storeWarehouseId: string;
  storeName: string;
  reasonCode: StoreRejectReasonCode;
  reasonLabel: string;
  reroutedToWarehouseId: string;
  reroutedToWarehouseName: string;
  newFulfillmentId: string;
  newFulfillmentNo: string;
  rejectedAt: string;
}

export interface LogisticsPackage {
  id: string;
  waybillNo: string;
  fulfillmentId: string;
  fulfillmentNo: string;
  orderId: string;
  orderNo: string;
  carrierCode: string;
  status:
    | 'PICKED_UP'
    | 'IN_TRANSIT'
    | 'OUT_FOR_DELIVERY'
    | 'SIGNED'
    | 'EXCEPTION'
    | 'RECALL_RETURNING'
    | 'RECALLED';
  estimatedFreightCents: number;
  actualWeightGrams?: number;
  hasTimeoutAlert?: boolean;
  lastUpdateAt: string;
  traces: Array<{
    time: string;
    location: string;
    description: string;
  }>;
}

export interface WaybillTemplate {
  id: string;
  code: string;
  name: string;
  carrierCode: string;
  sourceChannel: 'CAINIAO' | 'JD_ALPHA' | 'SF_DIRECT' | 'DOUYIN_WAYBILL';
  paperSize: '76x130mm' | '100x180mm';
  isDefault: boolean;
  status: 'ACTIVE' | 'DISABLED';
}

/** 门店退货与店仓逆向单（#50 /fulfillment/store-returns） */
export interface StoreReturnOrder {
  id: string;
  docNo: string;
  docType: 'STORE_CUSTOMER_RETURN' | 'STORE_STOCKTAKE' | 'STORE_RETURN_TO_CENTRAL';
  storeWarehouseId: string;
  targetCentralWarehouseId?: string;
  relatedOrderNo?: string;
  lines: Array<{
    baseMaterialCode: string;
    qty: number;
    goodQty?: number;
    defectiveQty?: number;
  }>;
  status: 'PENDING' | 'CONFIRMED' | 'COMPLETED';
  operator: string;
  createdAt: string;
}
