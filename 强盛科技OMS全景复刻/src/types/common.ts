/**
 * 强盛科技全渠道OMS中台 - 通用领域基础契约（零运行时代码）
 * 严格遵循 implementation_plan.md 第零节权威裁定
 */

/** 全站17类单据联查类型枚举（UPPER_SNAKE_CASE） */
export type DocType =
  | 'RAW_ORDER'
  | 'SALES_ORDER'
  | 'FULFILLMENT'
  | 'PACKAGE'
  | 'AFTER_SALES'
  | 'RETURN_QC'
  | 'RECALL'
  | 'STOCK_DOC'
  | 'TRANSFER_ORDER'
  | 'PURCHASE_ORDER'
  | 'RECEIVABLE_BILL'
  | 'STATEMENT_BILL'
  | 'RECONCILIATION'
  | 'EINVOICE'
  | 'SN_ITEM'
  | 'ALLOCATION_PLAN'
  | 'STRATEGY_RULE';

/** 跨单据零跳转联查引用 */
export interface DocumentRef {
  docType: DocType;
  docId: string;
  docNo: string;
  label: string;
  statusText?: string;
}

/** DetailDrawer 压栈条目 */
export interface DrawerStackEntry {
  docType: DocType;
  docId: string;
  docNo: string;
  label?: string;
  activeTab?: string;
}

/** 六大语义化状态胶囊通道 */
export type StatusTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | 'special';

/** 13个一级业务中心路由前缀（与 src/pages/<center>/ 1:1一致） */
export type CenterKey =
  | 'dashboard'
  | 'foundation'
  | 'product'
  | 'inventory'
  | 'strategy'
  | 'orders'
  | 'fulfillment'
  | 'allocation'
  | 'finance'
  | 'supply-promo'
  | 'integration'
  | 'reports'
  | 'settings';

export type LinkageLevel = 'P0' | 'P1' | 'P2';

export type PagePattern =
  | '看板'
  | '工作台'
  | 'ProTable台账'
  | '策略编排器'
  | '配置表单';

export type DeliveryPhase = 1 | 2 | 3 | 4;

/** 表格行高密度 */
export type TableDensity = 'compact' | 'default' | 'relaxed';

/** 分页状态 */
export interface PaginationState {
  pageIndex: number;
  pageSize: number;
  total?: number;
}

/** 全站操作审计日志 */
export interface AuditLog {
  id: string;
  module: CenterKey | 'simulator' | 'engine';
  action: string;
  operator: string;
  operatorRole?: string;
  refDoc?: DocumentRef;
  summary: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  createdAt: string;
}

/** 无头引擎同步执行回执 */
export interface ActionResult<T = unknown> {
  ok: boolean;
  code: string;
  message: string;
  data?: T;
  primaryDoc?: DocumentRef;
  sideEffects?: string[];
  warnings?: string[];
}

/** Toast 通知条目 */
export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
  actionLabel?: string;
  actionDoc?: DocumentRef;
  durationMs?: number;
  createdAt: number;
}
