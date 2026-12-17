/**
 * 配置与权限中心 & 渠道履约配置 & AI助手领域契约（对应 #32 & #76~#79）
 */

import type { CenterKey, DocumentRef } from './common';

/** #32 渠道履约策略与价格质检表单配置 */
export interface ChannelFulfillmentConfig {
  id: string;
  targetType: 'SHOP' | 'STORE';
  targetId: string; // shopId 或 storeOutletId
  targetName: string;
  forwardAutoAuditEnabled: boolean;
  reverseAutoRefundEnabled: boolean;
  allowWmsIntercept: boolean;
  // 门店O2O核心配置（权威裁定8：默认15分钟）
  storeAcceptSlaMinutes?: number;
  storeMaxConcurrentOrders?: number;
  storeTimeoutAutoReroute?: boolean;
  storeAllowSelfPickup?: boolean;
  // 价格质检红线
  enforceMinPriceGuard: boolean;
  maxPriceDeviationPercent: number;
  blockBelowCostPrice: boolean;
  updatedAt: string;
}

/** #76 全局业务参数与安全脱敏策略 */
export interface SystemSettings {
  // 订单与O2O
  storeReverseAuditCutoffNode: 'BEFORE_ACCEPT' | 'BEFORE_SHIP';
  autoReportShortageOnStoreReject: boolean;
  defaultStoreAcceptSlaMinutes: number;
  // 库存与效期
  nearExpiryAutoDefectiveDays: number;
  enforceStrictSnUniqueness: boolean;
  allowNegativeStockAudit: boolean;
  // 发票与财务
  invoiceAutoIssueDelayDays: number;
  reconcileToleranceCents: number;
  // 安全与脱敏
  maskCustomerPhone: boolean;
  maskCustomerName: boolean;
  decryptValidMinutes: number;
  // AI助手与演示
  enableAiAssistantMock: boolean;
  aiWriteTokenTtlSeconds: number; // 默认 300 秒
}

/** #78 角色权限矩阵 */
export interface RbacRole {
  id: string;
  code: string;
  name: string;
  description: string;
  dataScope: 'ALL_CHANNELS' | 'ASSIGNED_SHOPS' | 'ASSIGNED_WAREHOUSES' | 'STORE_ONLY';
  allowedCenters: CenterKey[];
  canDecryptSensitive: boolean;
  canEditStrategy: boolean;
  canExecuteFinanceClose: boolean;
  canApproveAiWrite: boolean;
  memberCount: number;
  builtIn: boolean;
  status: 'ACTIVE' | 'DISABLED';
}

/** #78 Tab4 异步导入导出任务中心 */
export interface AsyncExportTask {
  id: string;
  taskNo: string;
  taskType: 'EXPORT_CSV' | 'IMPORT_DATA' | 'BATCH_RECALC';
  moduleName: string;
  fileName: string;
  rowCount: number;
  progressPercent: number;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  operator: string;
  createdAt: string;
  completedAt?: string;
}

/** #79 & 顶栏 AiCopilotDrawer 共用智能运营助手模型 */
export interface AiAssistantMessage {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM';
  content: string;
  intent?: string;
  cards?: Array<{
    title: string;
    subtitle?: string;
    metrics?: Array<{ label: string; value: string }>;
    refDoc?: DocumentRef;
  }>;
  pendingActionId?: string;
  createdAt: string;
}

export interface AiPendingWriteAction {
  id: string;
  token: string; // 一次性300秒确认令牌
  actionType:
    | 'RELEASE_OVERDUE_HOLDS'
    | 'TOGGLE_STRATEGY_RULE'
    | 'TRIGGER_RECONCILE_ALL'
    | 'CONVERT_SHORTAGE_TO_PO'
    | 'REROUTE_TIMEOUT_STORE_ORDERS';
  title: string;
  summary: string;
  impactedDocs: DocumentRef[];
  payload: Record<string, unknown>;
  status: 'PENDING_CONFIRM' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  preparedAt: string;
  expiresAt: string;
  confirmedAt?: string;
  operator: string;
}

export interface AiToolAuditLog {
  id: string;
  callNo: string;
  toolName: string;
  mode: 'READ' | 'PREPARE_WRITE' | 'CONFIRM_WRITE';
  operator: string;
  authorized: boolean;
  redactedFields: string[]; // 14类敏感字段自动脱敏列表
  requestSummaryMasked: string;
  resultSummary: string;
  tokenUsed?: string;
  status: 'SUCCESS' | 'DENIED' | 'EXPIRED' | 'FAILED';
  createdAt: string;
}
