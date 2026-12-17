import type {
  ActionSchema,
  ActionSchemaField,
  AnyStrategyAction,
  ConditionGroup,
  ConditionOperator,
  FieldSchema,
  RuleCondition,
  RuleDryRunResult,
  RuleDryRunTrace,
  StrategyCategory,
  StrategyRule,
} from '@/types/strategy';

export type {
  ActionSchema,
  ActionSchemaField,
  AnyStrategyAction,
  ConditionGroup,
  ConditionOperator,
  FieldSchema,
  RuleCondition,
  RuleDryRunResult,
  RuleDryRunTrace,
  StrategyCategory,
  StrategyRule,
};

export interface RuleSamplePreset {
  id: string;
  name: string;
  description?: string;
  payload: Record<string, unknown>;
}

export type NewStrategyRuleDraft<TAction = AnyStrategyAction> = Omit<
  StrategyRule<TAction>,
  'id' | 'priority' | 'version' | 'hitCount' | 'updatedAt'
>;

export interface RuleBuilderProps<TAction = AnyStrategyAction> {
  category: StrategyCategory;
  title: string;
  subtitle?: string;
  rules: StrategyRule<TAction>[];
  fieldSchemas: FieldSchema[];
  actionSchemas: ActionSchema[];
  onToggleRule: (ruleId: string, enabled: boolean) => void;
  onMovePriority: (ruleId: string, direction: 'up' | 'down') => void;
  onSaveRule: (rule: StrategyRule<TAction>) => void;
  onCreateRule: (draft: NewStrategyRuleDraft<TAction>) => void;
  onDeleteRule: (ruleId: string) => void;
  onDryRun: (
    sampleInput: Record<string, unknown>,
    snapshot: StrategyRule<TAction>[],
  ) => RuleDryRunResult;
  samplePresets: RuleSamplePreset[];
  /** 可选店铺范围选项，未传时使用强盛科技默认8渠道字典 */
  shopOptions?: Array<{ label: string; value: string }>;
  /** 可选新建规则默认动作对象 */
  defaultAction?: TAction;
  /** 从 OrderJourney 等处深链定位时高亮的规则 ID */
  highlightRuleId?: string;
  className?: string;
}

export const STRATEGY_CATEGORY_LABELS: Record<StrategyCategory, string> = {
  SCALPER_GUARD: '黄牛防刷拦截',
  ORDER_TAGGING: '订单自动打标',
  GWP_PROMOTION: '满赠 / 前M赠品',
  HOLD_RULE: 'Hold 暂存规则',
  AUTO_AUDIT: '自动审单放行',
  MERGE_SPLIT: '自动拆合单策略',
  WAREHOUSE_ROUTING: '仓库寻源路由',
  LOGISTICS_MATCH: '物流承运商匹配',
  AFTERSALES_AUTO_AUDIT: '售后自动审核',
  INVENTORY_SYNC: '库存同步与分配',
  INVOICE_DELAY: '数电延迟开票',
};

export const STRATEGY_CATEGORY_CODE_PREFIX: Record<StrategyCategory, string> = {
  SCALPER_GUARD: 'STR-SCL',
  ORDER_TAGGING: 'STR-TAG',
  GWP_PROMOTION: 'STR-GWP',
  HOLD_RULE: 'STR-HLD',
  AUTO_AUDIT: 'STR-AUD',
  MERGE_SPLIT: 'STR-SPL',
  WAREHOUSE_ROUTING: 'STR-WHR',
  LOGISTICS_MATCH: 'STR-LGS',
  AFTERSALES_AUTO_AUDIT: 'STR-AFS',
  INVENTORY_SYNC: 'STR-INV',
  INVOICE_DELAY: 'STR-EIV',
};

export const CONDITION_OPERATOR_LABELS: Record<ConditionOperator, string> = {
  EQ: '等于',
  NEQ: '不等于',
  GT: '大于',
  GTE: '大于等于',
  LT: '小于',
  LTE: '小于等于',
  IN: '属于列表',
  NOT_IN: '不属于列表',
  CONTAINS: '包含',
  NOT_CONTAINS: '不包含',
};

export const DEFAULT_SHOP_OPTIONS: Array<{ label: string; value: string }> = [
  { value: 'SHOP-TM-01', label: '天猫强盛官方旗舰店' },
  { value: 'SHOP-JD-01', label: '京东强盛自营旗舰店' },
  { value: 'SHOP-DY-01', label: '抖音强盛数码直播间' },
  { value: 'SHOP-WX-01', label: '强盛官网小程序' },
  { value: 'SHOP-O2O-SH', label: '强盛智联·上海静安店' },
  { value: 'SHOP-O2O-BJ', label: '强盛智联·北京三里屯店' },
  { value: 'SHOP-O2O-SZ', label: '强盛智联·深圳万象城店' },
  { value: 'SHOP-B2B-01', label: '经销商代发渠道' },
];
