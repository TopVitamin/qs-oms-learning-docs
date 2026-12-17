/**
 * 接口与监控中心领域契约（对应 /integration/* #67~#70）
 */

import type { DocumentRef } from './common';

export type WmsResultCategory =
  | 'SHIPMENT_OUTBOUND'
  | 'RETURN_INBOUND'
  | 'PURCHASE_OR_TRANSFER'
  | 'STOCKTAKE_RESULT';

export interface WmsResultRecord {
  id: string;
  resultNo: string;
  category: WmsResultCategory;
  warehouseId: string;
  sourceDocNo: string;
  sourceDocType: DocumentRef['docType'];
  waybillNo?: string;
  carrierCode?: string;
  expectedQty: number;
  actualQty: number;
  snCodes?: string[];
  batchNo?: string;
  convertStatus: 'PENDING' | 'CONVERTED' | 'FAILED' | 'CANCELLED';
  errorMessage?: string;
  rawJson: string;
  receivedAt: string;
}

export interface ExternalSystemBinding {
  id: string;
  code: string;
  name: string;
  systemType: 'ECOMMERCE_PLATFORM' | 'WMS' | 'EINVOICE_PROVIDER' | 'ERP' | 'POS';
  endpointUrl: string;
  authStatus: 'CONNECTED' | 'EXPIRING' | 'DISCONNECTED';
  codeMappingsCount: number;
  lastHeartbeatAt: string;
  enabled: boolean;
}

export type ApiInterfaceName =
  | 'PLATFORM_ORDER_PULL'
  | 'PLATFORM_SHIP_SYNC'
  | 'WMS_DISPATCH'
  | 'WMS_SHIPMENT_CALLBACK'
  | 'WMS_CANCEL_REQUEST'
  | 'WMS_INBOUND_CALLBACK'
  | 'INVENTORY_SYNC'
  | 'EINVOICE_ISSUE'
  | 'EINVOICE_RED_REVERSE';

export interface ApiMessageLog {
  id: string;
  logNo: string;
  channelGroup: 'PLATFORM' | 'WMS' | 'EINVOICE';
  direction: 'INBOUND' | 'OUTBOUND';
  interfaceName: ApiInterfaceName;
  refDocNo: string;
  refDoc?: DocumentRef;
  status: 'SUCCESS' | 'FAILED' | 'RETRYING';
  retryCount: number;
  durationMs: number;
  payloadSummary: string;
  requestJson?: string;
  responseJson?: string;
  errorMessage?: string;
  createdAt: string;
}

/** 22类业务异常预警类型 */
export type AlertType =
  | 'ALERT_SCALPER_DETECTED'
  | 'ALERT_STOCK_SHORTAGE'
  | 'ALERT_STORE_REROUTE'
  | 'ALERT_REFUND_AFTER_SHIP'
  | 'ALERT_NEAR_EXPIRY'
  | 'ALERT_RECONCILE_DIFF'
  | 'ALERT_CAPACITY_EXCEEDED'
  | 'ALERT_SN_MISMATCH'
  | 'ALERT_API_FAILURE'
  | 'ALERT_LOW_SAFETY_STOCK'
  | 'ALERT_GIFT_QUOTA_LOW'
  | 'ALERT_INVENTORY_SYNC_FAIL'
  | 'ALERT_ROUTING_TIMEOUT'
  | 'ALERT_WMS_INTERCEPT_FAIL'
  | 'ALERT_INVOICE_ISSUE_FAIL'
  | 'ALERT_HOLD_OVERDUE'
  | 'ALERT_SKU_UNMAPPED'
  | 'ALERT_PRICE_BELOW_FLOOR'
  | 'ALERT_LOGISTICS_STALLED'
  | 'ALERT_BATCH_INVERSION'
  | 'ALERT_STORE_ACCEPT_SLA'
  | 'ALERT_WMS_RECONCILE_DIFF';

export interface AlertRule {
  id: string;
  code: string;
  alertType: AlertType;
  name: string;
  domain: 'ORDER' | 'INVENTORY' | 'FULFILLMENT' | 'ALLOCATION' | 'FINANCE' | 'INTEGRATION';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  thresholdValue: number;
  thresholdUnit: string;
  notifyChannels: Array<'IN_APP' | 'DINGTALK' | 'EMAIL' | 'SMS'>;
  messageTemplate: string;
  enabled: boolean;
  triggeredCount: number;
  updatedAt: string;
}

export interface AlertNotification {
  id: string;
  alertType: AlertType;
  ruleCode?: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  detail: string;
  refDoc?: DocumentRef;
  read: boolean;
  handled: boolean;
  handledBy?: string;
  createdAt: string;
}
