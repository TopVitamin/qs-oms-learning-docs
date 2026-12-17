/**
 * 财务中心领域契约（对应 /finance/* #56~#62）
 * 严格遵循整数分（cents）与万分比基点（basisPoints）精度规范
 */

import type { ChannelPlatform } from './master';

export type ReconciliationDiffCategory =
  | 'MISSING_STATEMENT'
  | 'COMMISSION_MISMATCH'
  | 'PROMO_SUBSIDY_GAP'
  | 'REFUND_TIMING_LAG'
  | 'FREIGHT_DIFF';

export interface ReceivableBill {
  id: string;
  billNo: string; // 'AR-YYYYMMDD-NNNN' 或 'AP-YYYYMMDD-NNNN'
  direction: 'AR' | 'AP_REFUND';
  orderId: string;
  orderNo: string;
  platformOrderNo: string;
  shopId: string;
  platform: ChannelPlatform;
  periodMonth: string; // 如 '2026-12'
  afterSalesId?: string;
  goodsAmountCents: number;
  freightAmountCents: number;
  discountAmountCents: number;
  totalAmountCents: number;
  reconciledAmountCents: number;
  skuDetails: Array<{
    baseMaterialCode: string;
    materialName?: string;
    qty: number;
    receivableCents: number;
    apportionedFeeCents: number;
  }>;
  auditStatus: 'DRAFT' | 'AUDITED';
  reconciliationStatus: 'UNRECONCILED' | 'MATCHED' | 'DIFF_PENDING';
  closed: boolean;
  createdAt: string;
}

export type StatementBillCategory =
  | 'GOODS_RECEIPT'
  | 'GOODS_REFUND'
  | 'PLATFORM_COMMISSION'
  | 'PROMO_FEE'
  | 'FREIGHT_INSURANCE'
  | 'INFLUENCER_COMMISSION';

export interface PlatformStatementBill {
  id: string;
  statementNo: string;
  batchNo?: string;
  shopId: string;
  platform: ChannelPlatform;
  channelAccountName: string; // 如 '支付宝企业户' / '京东钱包' / '抖音聚合账户'
  platformOrderNo: string;
  billCategory: StatementBillCategory;
  amountCents: number; // 正为实收，负为扣费/实退
  periodMonth: string;
  auditStatus: 'PENDING' | 'AUDITED';
  settledAt: string;
  matchedReconciliationId?: string;
  remark?: string;
}

export interface FeeCategoryItem {
  id: string;
  code: string;
  name: string;
  direction: 'INCOME' | 'EXPENSE';
  billCategory: StatementBillCategory;
  accountingSubjectCode: string;
  enabled: boolean;
}

export interface FeeSplitRule {
  id: string;
  code: string;
  name: string;
  shopId: string;
  feeType: 'PLATFORM_COMMISSION' | 'PROMO_SUBSIDY' | 'EXPRESS_DEDUCTION' | 'INFLUENCER_COMMISSION';
  matchKeywords: string[];
  apportionMethod: 'BY_SKU_RECEIVABLE_RATIO' | 'BY_QTY_RATIO';
  expectedRateBP?: number; // 如 250 = 2.50%
  auditStatus: 'DRAFT' | 'AUDITED';
  enabled: boolean;
  updatedAt: string;
}

export interface ReconciliationRecord {
  id: string;
  reconcileNo: string;
  periodMonth: string;
  platformOrderNo: string;
  orderId: string;
  orderNo: string;
  shopId: string;
  receivableBillIds: string[];
  statementBillIds: string[];
  expectedNetCents: number;
  actualGoodsNetCents: number;
  totalFeeCents: number;
  diffCents: number;
  status: 'MATCHED' | 'DIFF_PENDING' | 'MANUALLY_CLOSED';
  diffCategory?: ReconciliationDiffCategory;
  resolveNote?: string;
  closed: boolean;
  reconciledAt: string;
}

export interface PeriodClosingRecord {
  id: string;
  periodMonth: string;
  shopId: string; // 'ALL' 或指定店铺
  totalOrders: number;
  matchedCount: number;
  diffCount: number;
  totalReceivableCents: number;
  totalActualCents: number;
  status: 'OPEN' | 'CLOSED';
  closedBy?: string;
  closedAt?: string;
}

export interface RefundSettlementRecord {
  id: string;
  settlementNo: string;
  afterSalesId: string;
  afterSalesNo: string;
  orderId: string;
  orderNo: string;
  shopId: string;
  refundChannel: 'ORIGINAL_ROUTE' | 'OFFLINE_BANK';
  appliedAmountCents: number;
  actualRefundCents: number;
  status: 'PENDING_CONFIRM' | 'CONFIRMED' | 'REJECTED';
  confirmedAt?: string;
  operator?: string;
}

export interface PurchaseSettlementBill {
  id: string;
  settlementNo: string;
  billType: 'PURCHASE_PAYABLE' | 'PURCHASE_RETURN_RECEIVABLE';
  supplierName: string;
  relatedPoNo: string;
  paymentType: 'CASH' | 'CREDIT';
  totalAmountCents: number;
  settledAmountCents: number;
  unsettledAmountCents: number;
  invoiceNo?: string;
  status: 'UNSETTLED' | 'PARTIAL_SETTLED' | 'SETTLED';
  createdAt: string;
}

export interface LogisticsReconciliationBill {
  id: string;
  billNo: string;
  periodMonth: string;
  carrierCode: string;
  carrierName: string;
  warehouseId: string;
  packageCount: number;
  buyerPaidFreightCents: number;
  estimatedFreightCents: number;
  actualBilledFreightCents: number;
  diffCents: number;
  status: 'PENDING' | 'MATCHED' | 'DISPUTED' | 'SETTLED';
  waybillDetails: Array<{
    waybillNo: string;
    orderNo: string;
    systemWeightGrams: number;
    billedWeightGrams: number;
    estimatedCents: number;
    billedCents: number;
    diffCents: number;
    overweightFlag: boolean;
  }>;
  createdAt: string;
}

export type EInvoiceStatus =
  | 'PENDING_ISSUE'
  | 'ISSUING'
  | 'ISSUED_BLUE'
  | 'ISSUE_FAILED'
  | 'RED_PENDING'
  | 'RED_ISSUED'
  | 'REVERSED_BY_RED';

export interface EInvoiceRecord {
  id: string;
  docNo: string; // 'INV-YYYYMMDD-NNNN'
  invoiceNo: string; // 20位模拟数电发票号
  orderId: string;
  orderNo: string;
  shopId: string;
  invoiceCategory: 'ORDINARY_E' | 'SPECIAL_E';
  invoiceType: 'BLUE' | 'RED';
  relatedBlueInvoiceId?: string;
  buyerTitle: string;
  buyerTaxNo?: string;
  sellerName: string;
  sellerTaxNo: string;
  taxRateBP: number; // 1300(13%) / 600(6%)
  amountExclTaxCents: number;
  taxAmountCents: number;
  totalAmountCents: number;
  items: Array<{
    baseMaterialCode: string;
    itemName: string;
    taxCategoryCode: string;
    qty: number;
    taxRateBP: number;
    amountExclTaxCents: number;
    taxAmountCents: number;
  }>;
  status: EInvoiceStatus;
  platformPushStatus: 'NOT_PUSHED' | 'PUSHED' | 'FAILED';
  failReason?: string;
  issuedAt?: string;
  createdAt: string;
}
