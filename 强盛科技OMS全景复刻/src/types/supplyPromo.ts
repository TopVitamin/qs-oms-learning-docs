/**
 * 采购与营销中心领域契约（对应 /supply-promo/* #63~#66）
 */

export interface PurchaseOrderLine {
  baseMaterialCode: string;
  materialName?: string;
  orderQty: number;
  receivedQty: number;
  unitCostCents: number;
  expectedBatchNo?: string;
  expiryDate?: string;
}

export interface PurchaseOrder {
  id: string;
  poNo: string; // 'PO-YYYYMMDD-NNNN'
  source: 'MANUAL' | 'SHORTAGE_CONVERT' | 'REPLENISH_SUGGEST';
  supplierId: string;
  supplierName: string;
  targetWarehouseId: string;
  targetLogicalWarehouseId: string;
  sourceShortageOrderIds: string[];
  lines: PurchaseOrderLine[];
  totalAmountCents: number;
  status: 'DRAFT' | 'APPROVED' | 'IN_TRANSIT' | 'PARTIAL_RECEIVED' | 'COMPLETED' | 'CANCELLED';
  operator: string;
  createdAt: string;
  completedAt?: string;
}

export interface PurchaseReceiptOrder {
  id: string;
  receiptNo: string;
  poId: string;
  poNo: string;
  supplierName: string;
  targetWarehouseId: string;
  lines: Array<{
    baseMaterialCode: string;
    expectedQty: number;
    receivedQty: number;
    batchNo?: string;
    generatedSns?: string[];
  }>;
  wmsStatus: 'PENDING_WMS' | 'RECEIVED_WMS';
  createdAt: string;
  receivedAt?: string;
}

export interface PurchaseReturnOrder {
  id: string;
  returnNo: string;
  poId: string;
  poNo: string;
  supplierName: string;
  fromWarehouseId: string;
  fromLogicalWarehouseId: string;
  reason: string;
  lines: Array<{
    baseMaterialCode: string;
    returnQty: number;
    shippedQty: number;
    unitCostCents: number;
    batchNo?: string;
  }>;
  totalAmountCents: number;
  status: 'DRAFT' | 'APPROVED' | 'DISPATCHED_WMS' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export interface PromotionCampaign {
  id: string;
  code: string;
  name: string;
  shopIds: string[];
  startAt: string;
  endAt: string;
  totalLockedQty: number;
  consumedQty: number;
  relatedPoolIds: string[];
  status: 'SCHEDULED' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  consumptionRecords: Array<{
    orderId: string;
    orderNo: string;
    baseMaterialCode: string;
    qty: number;
    consumedAt: string;
  }>;
}

export interface GiftGrantLedger {
  id: string;
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  orderId: string;
  orderNo: string;
  shopId: string;
  giftMaterialCode: string;
  giftMaterialName: string;
  qty: number;
  rankIndex: number; // 前M名序号
  usedFallbackGift?: boolean;
  grantedAt: string;
}
