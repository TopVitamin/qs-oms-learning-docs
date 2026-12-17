/**
 * 订单与售后逆向领域契约（对应 /orders/* #37~#46）
 * 严格遵循权威裁定4：7大标准 JourneyStage 节点
 */

import type { DocumentRef } from './common';
import type { ChannelPlatform } from './master';
import type { MaterialCategory } from './product';
import type { StrategyCategory } from './strategy';

/** 销售订单 13 态主状态机 */
export type SalesOrderStatus =
  | 'PENDING_AUDIT'
  | 'HOLD'
  | 'EXCEPTION'
  | 'REAUDIT'
  | 'OUT_OF_STOCK'
  | 'AUDITED'
  | 'PENDING_ROUTING'
  | 'ROUTED'
  | 'PENDING_SHIPMENT'
  | 'PARTIALLY_SHIPPED'
  | 'SHIPPED'
  | 'COMPLETED'
  | 'CANCELLED';

export type SalesOrderType =
  | 'NORMAL'
  | 'PRESALE_DEPOSIT'
  | 'PRESALE_FULL'
  | 'EXCHANGE'
  | 'RESHIP'
  | 'O2O_PICKUP'
  | 'DEALER_DROP';

/** 订单全链路 7 大标准溯源节点（权威裁定4） */
export type JourneyStage =
  | 'ORDER_INGEST'
  | 'BUNDLE_SPLIT'
  | 'INVENTORY_RESERVE'
  | 'STRATEGY_HIT'
  | 'WAREHOUSE_ROUTE'
  | 'FULFILLMENT_AND_AFTERSALES'
  | 'FINANCE_RECONCILE';

export type JourneyNodeState =
  | 'completed'
  | 'active'
  | 'warning'
  | 'error'
  | 'skipped'
  | 'pending';

export interface JourneyRuleBadge {
  ruleId: string;
  ruleCode: string;
  category: StrategyCategory;
  ruleName: string;
  version: number;
  outcome: 'pass' | 'hold' | 'gift' | 'block' | 'route';
}

export interface JourneyStepNode {
  stage: JourneyStage;
  title: string;
  state: JourneyNodeState;
  timestamp?: string;
  summary: string;
  detailLines?: string[];
  ruleBadges?: JourneyRuleBadge[];
  linkedDocs?: DocumentRef[];
  branchNote?: string;
}

export interface OrderJourneyEvent {
  id: string;
  orderId: string;
  stage: JourneyStage;
  title: string;
  detail: string;
  status: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO';
  hitRuleId?: string;
  hitRuleCode?: string;
  hitRuleCategory?: StrategyCategory;
  hitRuleName?: string;
  hitRuleVersion?: number;
  hitRuleOutcome?: JourneyRuleBadge['outcome'];
  branchNote?: string;
  linkedDocs: DocumentRef[];
  operator: string;
  timestamp: string;
}

export interface RawPlatformOrder {
  id: string;
  rawNo: string;
  platformOrderNo: string;
  shopId: string;
  platform: ChannelPlatform;
  buyerName: string;
  buyerPhoneMasked: string;
  receiverProvince: string;
  receiverCity: string;
  receiverAddress: string;
  rawSkuSummary: string;
  paidAmountCents: number;
  convertStatus: 'CONVERTED' | 'FAILED' | 'MODIFIED_PENDING';
  failReason?: string;
  convertedOrderId?: string;
  hasAddressModified?: boolean;
  hasSkuModified?: boolean;
  rawPayloadJson: string;
  receivedAt: string;
}

export interface OrderLineItem {
  lineId: string;
  salesProductSkuCode: string;
  salesProductName?: string;
  baseMaterialCode: string;
  materialName: string;
  materialType: MaterialCategory;
  qty: number;
  shippedQty: number;
  refundedQty: number;
  isGift: boolean;
  giftRuleId?: string;
  isFromBundle: boolean;
  bundleParentSkuCode?: string;
  unitStandardPriceCents: number;
  apportionedAmountCents: number;
  assignedLogicalWarehouseId?: string;
  assignedSns: string[];
  latestShipAt?: string;
}

export type SellerFlagColor = 'RED' | 'YELLOW' | 'GREEN' | 'BLUE' | 'PURPLE';

/** 上层销售商品子订单层（对应电商平台交易子单 order_objects） */
export interface OrderObjectLine {
  oid: string;
  salesProductSkuCode: string;
  salesProductName: string;
  qty: number;
  unitPriceCents: number;
  lineDiscountCents: number;
  platformSubsidyCents: number;
  manualAdjustCents: number;
  paidSubtotalCents: number;
  isGift: boolean;
  latestShipAt?: string;
}

/** 订单支付流水明细（支持组合支付：支付宝/微信/礼品卡/储值余额） */
export interface OrderPaymentRecord {
  id: string;
  paymentNo: string;
  method: 'ALIPAY' | 'WECHAT_PAY' | 'BANK_TRANSFER' | 'GIFT_CARD' | 'COD';
  amountCents: number;
  paidAt: string;
}

/** 审单阶段商品/物料替换记录 */
export interface OrderReplacementRecord {
  id: string;
  replacedAt: string;
  operator: string;
  lineId: string;
  oldMaterialCode: string;
  oldMaterialName: string;
  newMaterialCode: string;
  newMaterialName: string;
  qty: number;
  reason: string;
}

export interface OrderInvoiceRequest {
  needed: boolean;
  kind: 'ORDINARY_E' | 'SPECIAL_E';
  titleType: 'PERSONAL' | 'COMPANY';
  title: string;
  taxNo?: string;
  bankAccount?: string;
  receiverEmail?: string;
}

export interface SalesOrder {
  id: string;
  orderNo: string; // 'SO-YYYYMMDD-NNNN'
  platformOrderNo: string;
  shopId: string;
  platform: ChannelPlatform;
  orderType: SalesOrderType;
  createSource?: 'PLATFORM_SYNC' | 'MANUAL_CREATE' | 'CLONE_SIMILAR' | 'EXCHANGE_AUTO';
  sourceCloneOrderNo?: string;
  reshipReasonTag?: string;
  isCod?: boolean;
  salespersonName?: string;
  status: SalesOrderStatus;
  buyerId: string;
  memberAccount?: string; // 会员账号/昵称（与收货人分离）
  buyerName: string;
  buyerPhoneMasked: string;
  buyerPhonePlain?: string;
  receiverName: string;
  receiverProvince: string;
  receiverCity: string;
  receiverDistrict: string;
  receiverStreet?: string; // 四级街道/乡镇
  receiverAddress: string;
  receiverTel?: string; // 固定电话
  receiverZip?: string; // 邮政编码
  receiverEmail?: string; // 电子邮箱
  expectedDeliveryTime?: string; // 期望送达时段
  buyerRemark: string;
  sellerFlagColor?: SellerFlagColor; // 5色客服旗标（红/黄/绿/蓝/紫）
  sellerRemark: string;
  vasGiftCardNote?: string; // 定制刻字/礼品贺卡寄语
  invoiceRequest?: OrderInvoiceRequest;
  tags: string[];
  holdReasonCode?: string;
  holdReasonLabel?: string;
  holdReleaseAt?: string;
  exceptionReason?: string;
  reauditReason?: string;
  excludedWarehouseIds: string[];
  specifiedWarehouseId?: string;
  specifiedCarrierCode?: string;
  dealerContractNo?: string;
  presaleBalancePaid?: boolean;
  orderObjects?: OrderObjectLine[];
  items: OrderLineItem[];
  paymentRecords?: OrderPaymentRecord[];
  replacementHistory?: OrderReplacementRecord[];
  goodsTotalCents: number;
  discountTotalCents: number;
  platformSubsidyCents?: number;
  orderManualAdjustCents?: number;
  insuredFeeCents?: number;
  freightCents: number;
  paidAmountCents: number;
  fulfillmentIds: string[];
  afterSalesIds: string[];
  receivableBillIds: string[];
  invoiceIds: string[];
  reconciliationStatus: 'UNRECONCILED' | 'RECONCILED' | 'DIFF';
  paidAt: string;
  latestShipAt?: string;
  auditedAt?: string;
  auditorName?: string;
  shippedAt?: string;
  completedAt?: string;
  createdAt: string;
}

/** 逆向售后状态枚举 */
export type AfterSalesType =
  | 'REFUND_ONLY'
  | 'RETURN_REFUND'
  | 'EXCHANGE'
  | 'RESHIP'
  | 'COMPENSATE';

export type AfterSalesStatus =
  | 'SUBMITTED'
  | 'AUTO_APPROVED'
  | 'PENDING_MANUAL_AUDIT'
  | 'MANUAL_APPROVED'
  | 'AUDIT_REJECTED'
  | 'INTERCEPTING'
  | 'RECALL_IN_TRANSIT'
  | 'RECALLED_PENDING_QC'
  | 'WAITING_BUYER_RETURN'
  | 'RETURN_IN_TRANSIT'
  | 'PENDING_QC'
  | 'QC_PASSED_GOOD'
  | 'QC_PASSED_DEFECTIVE'
  | 'QC_SN_MISMATCH'
  | 'RETURN_TO_SENDER'
  | 'RESHIP_FULFILLING'
  | 'EXCHANGE_ORDER_CREATED'
  | 'REFUND_PROCESSING'
  | 'COMPLETED'
  | 'CLOSED';

export interface AfterSalesOrder {
  id: string;
  afterSalesNo: string; // 'AS-YYYYMMDD-NNNN'
  rmaNo?: string; // 'RMA-YYYYMMDD-NNNN'
  orderId: string;
  orderNo: string;
  shopId: string;
  targetFulfillmentId?: string;
  type: AfterSalesType;
  phase?: 'BEFORE_SHIP' | 'AFTER_SHIP';
  status: AfterSalesStatus;
  reasonCode: string;
  reasonText: string;
  appliedRefundCents: number;
  refundAmountCents: number;
  returnWarehouseId?: string;
  returnWaybillNo?: string;
  recallOrderId?: string;
  qcRecordId?: string;
  exchangeOrderId?: string;
  reshipOrderId?: string;
  items: Array<{
    lineId: string;
    baseMaterialCode: string;
    materialName?: string;
    qty: number;
    expectedSn?: string;
    returnedSn?: string;
    qcGrade?: 'GOOD' | 'DEFECTIVE' | 'SN_MISMATCH';
  }>;
  auditComment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnQcRecord {
  id: string;
  qcNo: string; // 'RMA-YYYYMMDD-NNNN'
  afterSalesId: string;
  afterSalesNo: string;
  orderId: string;
  orderNo: string;
  warehouseId: string;
  inspector: string;
  result: 'GOOD' | 'DEFECTIVE' | 'SN_MISMATCH';
  items: Array<{
    baseMaterialCode: string;
    expectedQty: number;
    receivedQty: number;
    goodQty: number;
    defectiveQty: number;
    expectedSn?: string;
    scannedSn?: string;
    grade: 'GOOD' | 'DEFECTIVE' | 'SN_MISMATCH';
  }>;
  remark?: string;
  inspectedAt: string;
}

export interface RecallOrder {
  id: string;
  recallNo: string; // 'RC-YYYYMMDD-NNNN'
  afterSalesId: string;
  afterSalesNo: string;
  orderId: string;
  orderNo: string;
  fulfillmentId: string;
  fulfillmentNo: string;
  waybillNo: string;
  carrierCode: string;
  initiator: 'BUYER_REFUND' | 'OMS_OPERATOR' | 'SYSTEM_AUTO';
  status:
    | 'INTERCEPTING'
    | 'INTERCEPT_SUCCESS'
    | 'RECALL_IN_TRANSIT'
    | 'RECALLED_AT_WAREHOUSE'
    | 'QC_RESTOCKED'
    | 'FAILED_SIGNED';
  timeline: Array<{
    time: string;
    action: string;
    detail: string;
  }>;
  requestedAt: string;
  completedAt?: string;
}

/** 销售出库与销退凭证（#46 /orders/sales-vouchers） */
export interface SalesVoucher {
  id: string;
  voucherNo: string;
  voucherType: 'SALES_OUTBOUND' | 'SALES_RETURN';
  orderId: string;
  orderNo: string;
  shopId: string;
  warehouseId: string;
  goodsAmountCents: number;
  freightCents: number;
  discountCents: number;
  netAmountCents: number;
  goodQty: number;
  defectiveQty: number;
  relatedReceivableId?: string;
  occurredAt: string;
}
