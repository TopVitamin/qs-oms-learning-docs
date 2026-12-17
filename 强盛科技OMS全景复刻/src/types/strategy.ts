/**
 * 策略中心领域契约（对应 /strategy/* #27~#36）
 * 严格遵循权威裁定2与裁定3：
 * - 11类 UPPER_SNAKE_CASE StrategyCategory
 * - UPPER_SNAKE_CASE ConditionOperator
 * - 统一 StrategyRule<TAction> 以强类型 action: TAction 为唯一执行载荷
 */

import type { StatusTone } from './common';
import type { SalesOrderStatus } from './order';

/** 11类可执行策略枚举 */
export type StrategyCategory =
  | 'SCALPER_GUARD'
  | 'ORDER_TAGGING'
  | 'GWP_PROMOTION'
  | 'HOLD_RULE'
  | 'AUTO_AUDIT'
  | 'MERGE_SPLIT'
  | 'WAREHOUSE_ROUTING'
  | 'LOGISTICS_MATCH'
  | 'AFTERSALES_AUTO_AUDIT'
  | 'INVENTORY_SYNC'
  | 'INVOICE_DELAY';

/** 条件表达式运算符（UPPER_SNAKE_CASE） */
export type ConditionOperator =
  | 'EQ'
  | 'NEQ'
  | 'GT'
  | 'GTE'
  | 'LT'
  | 'LTE'
  | 'IN'
  | 'NOT_IN'
  | 'CONTAINS'
  | 'NOT_CONTAINS';

export interface RuleCondition {
  id: string;
  field: string;
  operator: ConditionOperator;
  value: string | number | boolean | string[];
}

export interface ConditionGroup {
  logic: 'AND' | 'OR';
  conditions: RuleCondition[];
}

/** 11类策略强类型动作定义 */
export interface ScalperGuardAction {
  targetStatus: 'REAUDIT' | 'HOLD';
  addTags: string[];
  riskLevel: 'HIGH' | 'MEDIUM';
  blockAutoAudit: boolean;
  createAlertType: 'ALERT_SCALPER_DETECTED';
  whitelistBuyerIds?: string[];
  whitelistPhones?: string[];
  whitelistAddresses?: string[];
}

export interface OrderTaggingAction {
  addTags: string[];
  applyTarget?: 'SALES_ORDER' | 'FULFILLMENT' | 'AFTER_SALES';
  highlightColor?: StatusTone;
}

export interface GwpGiftItem {
  baseMaterialCode: string;
  qty: number;
  fallbackMaterialCode?: string;
}

export interface GwpPromotionAction {
  grantMode: 'TOP_M_LIMITED' | 'AMOUNT_THRESHOLD' | 'QTY_THRESHOLD' | 'MEMBER_GIFT';
  quotaLimit: number;
  grantedCount: number;
  stackable: boolean;
  multiBuyMultiGrant: boolean;
  gifts: GwpGiftItem[];
  checkGiftStockBeforeGrant: boolean;
}

export interface HoldRuleAction {
  holdType: 'DURATION_MINUTES' | 'MANUAL_RELEASE' | 'PRESALE_WAIT_BALANCE';
  durationMinutes?: number;
  holdReasonCode: string;
  holdReasonLabel: string;
}

export interface AutoAuditAction {
  autoApprove: boolean;
  enforcePriceCheck: boolean;
  priceToleranceCents: number;
  allowNegativeStock: boolean;
  ignoreRemarkKeywords: string[];
}

export interface MergeSplitAction {
  mode: 'SPLIT' | 'MERGE';
  splitDimension?: 'BY_MATERIAL_CATEGORY' | 'BY_STOCK_AVAILABILITY' | 'BY_WEIGHT_LIMIT' | 'BY_WAREHOUSE';
  maxMergeWeightGrams?: number;
  mergeWindowHours?: number;
  allowCrossOrderMergeAfterSplit?: boolean;
  vasCode?: string;
}

export interface WarehouseRoutingAction {
  nodePreference: 'STORE_THEN_WAREHOUSE' | 'WAREHOUSE_ONLY' | 'WAREHOUSE_THEN_STORE';
  scoringOrder: Array<'FULL_ORDER_MATCH' | 'NEAREST_REGION' | 'PRIORITY_WEIGHT'>;
  allowMultiWarehouseSplit: boolean;
  storeMaxConcurrentOrders: number;
  storeAcceptSlaMinutes: number;
  warehousePriorityWeights: Array<{
    warehouseId: string;
    weight: number;
  }>;
}

export interface LogisticsMatchAction {
  carrierCode: string;
  serviceType: string;
  blacklistProvinces: string[];
  fallbackCarrierCode: string;
  insuredRequired?: boolean;
}

export interface AfterSalesAutoAuditAction {
  autoApproveUnshippedRefund: boolean;
  autoTriggerWmsIntercept: boolean;
  defaultReturnWarehouseStrategy: 'ORIGINAL_SHIP_WAREHOUSE' | 'NEAREST_CENTRAL_WAREHOUSE' | 'FIXED_WAREHOUSE';
  fixedReturnWarehouseId?: string;
  autoRefundOnGoodQcAndSnMatch: boolean;
  requireManualAuditOnDefective: boolean;
}

export interface InventorySyncAction {
  highWatermarkQty: number; // 默认 200
  highLadderFactor: number; // 默认 1.0
  midWatermarkQty: number; // 默认 50
  midLadderFactor: number; // 默认 0.5
  lowMode: 'PRIMARY_SHOP_ONLY' | 'FIXED_QUOTA';
  primaryShopId?: string;
  fixedQuotaQty?: number;
  channelRatios: Record<string, number>; // shopId -> 0~1
  shopSafetyStockQty: number;
}

export interface InvoiceDelayAction {
  triggerNode: 'ON_SHIPPED' | 'ON_SIGNED' | 'ON_COMPLETED';
  delayDays: number;
  autoRedReverseOnFullRefund: boolean;
  hardwareTaxRateBP: number; // 1300 (13%)
  virtualServiceTaxRateBP: number; // 600 (6%)
  defaultTitleType: 'PERSONAL' | 'ENTERPRISE';
}

export type AnyStrategyAction =
  | ScalperGuardAction
  | OrderTaggingAction
  | GwpPromotionAction
  | HoldRuleAction
  | AutoAuditAction
  | MergeSplitAction
  | WarehouseRoutingAction
  | LogisticsMatchAction
  | AfterSalesAutoAuditAction
  | InventorySyncAction
  | InvoiceDelayAction
  | Record<string, unknown>;

/** 权威统一策略规则模型（裁定3） */
export interface StrategyRule<TAction = AnyStrategyAction> {
  id: string;
  code: string; // 如 'STR-GWP-001'
  name: string;
  category: StrategyCategory;
  description: string;
  enabled: boolean;
  priority: number; // 越小优先级越高
  stopOnMatch: boolean;
  shopScope: string[]; // 空数组表示全渠道生效
  effectiveFrom: string;
  effectiveTo: string;
  conditionGroup: ConditionGroup;
  action: TAction;
  version: number;
  hitCount: number;
  updatedAt: string;
}

/** 兼容别名 */
export type BaseStrategyRule<TAction = AnyStrategyAction> = StrategyRule<TAction>;

/** 规则编辑器声明式字段与动作 Schema（供 RuleBuilder 双向渲染） */
export interface FieldSchema {
  key: string;
  label: string;
  valueType: 'string' | 'number' | 'enum' | 'boolean' | 'string-array';
  operators: ConditionOperator[];
  options?: Array<{ label: string; value: string }>;
  unit?: string;
}

export interface ActionSchemaField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'multi-select';
  options?: Array<{ label: string; value: string }>;
  unit?: string;
}

export interface ActionSchema {
  key: string;
  label: string;
  tone?: StatusTone;
  paramFields: ActionSchemaField[];
}

/** 策略命中与试跑轨迹 */
export interface RuleHitTrace {
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  category: StrategyCategory;
  version: number;
  matched: boolean;
  reasonDetail: string;
  actionSummary: string;
}

export interface RuleDryRunTrace {
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  matched: boolean;
  reason: string;
  appliedActionSummary: string;
}

export interface RuleDryRunResult {
  matchedRuleIds: string[];
  traces: RuleDryRunTrace[];
  finalOutcomeSummary: string;
  resultingStatus?: SalesOrderStatus;
  assignedWarehouseId?: string;
  matchedCarrierCode?: string;
  addedGifts?: Array<{ baseMaterialCode: string; name: string; qty: number }>;
  tags?: string[];
}
