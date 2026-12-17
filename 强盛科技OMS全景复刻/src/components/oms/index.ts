// 1. ProTable + FilterBar + StatusTabs + ColumnSettingsPopover + BulkActionBar
export {
  ProTable,
  StatusTabs,
  FilterBar,
  ColumnSettingsPopover,
  BulkActionBar,
  TableTextCell,
  TableMoneyCell,
  TableActions,
  type StatusTabsProps,
  type FilterBarProps,
  type ColumnSettingsPopoverProps,
  type ColumnVisibilityOption,
  type BulkActionBarProps,
  type TableTextCellProps,
  type TableTextTone,
  type TableSubTone,
  type TableMoneyCellProps,
  type TableMoneyTone,
  type TableMoneySubTone,
  type TableActionsProps,
  type TableActionItem,
  type TableActionTone,
  type TableDensity,
  type StatusTabItem,
  type FilterOption,
  type FilterFieldConfig,
  type DateRangeValue,
  type NumberRangeValue,
  type BulkActionItem,
  type ProColumnMeta,
  type ProTableProps,
} from './ProTable';

// 2. RuleBuilder + RuleCard + ConditionGroupEditor + ActionPillGroup + RuleTestSandbox
export {
  RuleBuilder,
  RuleCard,
  ConditionGroupEditor,
  ActionPillGroup,
  RuleTestSandbox,
  STRATEGY_CATEGORY_LABELS,
  STRATEGY_CATEGORY_CODE_PREFIX,
  CONDITION_OPERATOR_LABELS,
  DEFAULT_SHOP_OPTIONS,
  type RuleCardProps,
  type ConditionGroupEditorProps,
  type ActionPillGroupProps,
  type RuleTestSandboxProps,
  type StrategyCategory,
  type ConditionOperator,
  type RuleCondition,
  type ConditionGroup,
  type StrategyRule,
  type AnyStrategyAction,
  type FieldSchema,
  type ActionSchema,
  type ActionSchemaField,
  type RuleDryRunTrace,
  type RuleDryRunResult,
  type RuleSamplePreset,
  type NewStrategyRuleDraft,
  type RuleBuilderProps,
} from './RuleBuilder';

// 3. OrderJourney + JourneyNode
export {
  OrderJourney,
  JourneyNode,
  STANDARD_JOURNEY_STAGES,
  JOURNEY_NODE_STATE_LABELS,
  type JourneyNodeProps,
  type StandardJourneyStageMeta,
  type JourneyNodeState,
  type JourneyRuleBadge,
  type JourneyStage,
  type JourneyStepNode,
  type OrderJourneyProps,
} from './OrderJourney';

// 4. FiveLayerInventory + SixMetricsHeader + LayerFlowCanvas
export {
  FiveLayerInventory,
  SixMetricsHeader,
  LayerFlowCanvas,
  LOGICAL_WAREHOUSE_TYPE_META,
  type SixMetricsHeaderProps,
  type LayerFlowCanvasProps,
  type InventorySixMetrics,
  type LogicalWarehouseType,
  type SkuOptionItem,
  type PhysicalWarehouseNode,
  type LogicalWarehouseNode,
  type ChannelRatioNode,
  type ShopMirrorSyncStatus,
  type ShopMirrorNode,
  type L0DrilldownTarget,
  type SelectedTopologyNode,
  type FiveLayerInventoryProps,
} from './FiveLayerInventory';

// 5. BusinessSimulator + ScenarioButtonCard + SimulatorReceiptCard
export {
  BusinessSimulator,
  BusinessSimulatorPopover,
  ScenarioButtonCard,
  SimulatorReceiptCard,
  ORDER_PRESET_META,
  FULFILLMENT_STATUS_SHORT_LABEL,
  type ScenarioButtonCardProps,
  type SimulatorReceiptCardProps,
  type SimulatorOrderPreset,
  type SimulatorRunReceipt,
  type SimulatorScenarioType,
  type StoreRejectSimulationReason,
  type RefundInterceptMode,
  type PendingWmsFulfillmentOption,
  type PendingStoreO2oOption,
  type InterceptableOrderOption,
  type BusinessSimulatorProps,
} from './BusinessSimulator';

// 6. 全局单据详情分发宿主、企业级全宽折叠表单容器与未搭建模块提示视图
export {
  DocumentDrawerHost,
  registerDrawerPanel,
  unregisterDrawerPanel,
  type DrawerPanelComponentProps,
} from './DocumentDrawerHost';

export {
  EnterpriseFormHeader,
  EnterpriseFormSection,
  EnterpriseField,
  EnterpriseFormFooter,
  type EnterpriseFormHeaderProps,
  type EnterpriseFormSectionProps,
  type EnterpriseFieldProps,
  type EnterpriseFormFooterProps,
} from './EnterpriseFormSection';

export {
  UnbuiltModuleView,
  type UnbuiltModuleViewProps,
} from './UnbuiltModuleView';
