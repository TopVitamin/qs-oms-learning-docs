import type { DocumentRef } from '@/types/common';
import type {
  JourneyNodeState,
  JourneyRuleBadge,
  JourneyStage,
  JourneyStepNode,
} from '@/types/order';
import type { StrategyCategory } from '@/types/strategy';

export type {
  DocumentRef,
  JourneyNodeState,
  JourneyRuleBadge,
  JourneyStage,
  JourneyStepNode,
  StrategyCategory,
};

export interface StandardJourneyStageMeta {
  stage: JourneyStage;
  defaultTitle: string;
  shortTitle: string;
  stepNumber: number;
}

export const STANDARD_JOURNEY_STAGES: readonly StandardJourneyStageMeta[] = [
  { stage: 'ORDER_INGEST', defaultTitle: '平台拉单', shortTitle: '拉单', stepNumber: 1 },
  { stage: 'BUNDLE_SPLIT', defaultTitle: '商品拆解', shortTitle: '拆解', stepNumber: 2 },
  { stage: 'INVENTORY_RESERVE', defaultTitle: '库存预占', shortTitle: '预占', stepNumber: 3 },
  { stage: 'STRATEGY_HIT', defaultTitle: '策略命中', shortTitle: '策略', stepNumber: 4 },
  { stage: 'WAREHOUSE_ROUTE', defaultTitle: '寻仓结果', shortTitle: '寻仓', stepNumber: 5 },
  {
    stage: 'FULFILLMENT_AND_AFTERSALES',
    defaultTitle: '履约发货/售后',
    shortTitle: '履约',
    stepNumber: 6,
  },
  { stage: 'FINANCE_RECONCILE', defaultTitle: '财务核销', shortTitle: '财务', stepNumber: 7 },
] as const;

export const JOURNEY_NODE_STATE_LABELS: Record<JourneyNodeState, string> = {
  completed: '已完成',
  active: '进行中',
  warning: '预警/分支',
  error: '异常/拦截',
  skipped: '已跳过',
  pending: '待推进',
};

export interface OrderJourneyProps {
  orderNo: string;
  steps: JourneyStepNode[];
  activeStage?: JourneyStage;
  compact?: boolean;
  defaultExpandedStage?: JourneyStage;
  onOpenLinkedDoc: (doc: DocumentRef) => void;
  onInspectRule?: (ruleId: string, category: StrategyCategory) => void;
  className?: string;
}
