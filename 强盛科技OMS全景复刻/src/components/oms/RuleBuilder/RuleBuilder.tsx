import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  FlaskConical,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  StatusPill,
  Switch,
} from '@/components/ui';
import {
  EnterpriseField,
  EnterpriseFormFooter,
  EnterpriseFormHeader,
  EnterpriseFormSection,
} from '../EnterpriseFormSection';
import { ActionPillGroup } from './ActionPillGroup';
import { ConditionGroupEditor } from './ConditionGroupEditor';
import { RuleTestSandbox } from './RuleTestSandbox';
import {
  CONDITION_OPERATOR_LABELS,
  DEFAULT_SHOP_OPTIONS,
  STRATEGY_CATEGORY_CODE_PREFIX,
  STRATEGY_CATEGORY_LABELS,
  type AnyStrategyAction,
  type FieldSchema,
  type NewStrategyRuleDraft,
  type RuleBuilderProps,
  type RuleCondition,
  type RuleDryRunResult,
  type StrategyRule,
} from './types';

function buildDefaultActionFromSchemas(
  actionSchemas: RuleBuilderProps['actionSchemas'],
  fallback?: Record<string, unknown>,
): Record<string, unknown> {
  if (fallback && Object.keys(fallback).length > 0) {
    return typeof structuredClone === 'function'
      ? structuredClone(fallback)
      : (JSON.parse(JSON.stringify(fallback)) as Record<string, unknown>);
  }
  const result: Record<string, unknown> = {};
  for (const schema of actionSchemas) {
    for (const pf of schema.paramFields) {
      if (pf.key.includes('.')) continue;
      if (pf.type === 'boolean') result[pf.key] = true;
      else if (pf.type === 'number') result[pf.key] = 0;
      else if (pf.type === 'multi-select') result[pf.key] = [];
      else if (pf.type === 'select') result[pf.key] = pf.options?.[0]?.value ?? '';
      else result[pf.key] = '';
    }
  }
  return result;
}

function makeDefaultConditionForField(schema: FieldSchema): RuleCondition {
  const op = schema.operators[0] ?? 'EQ';
  let val: RuleCondition['value'] = '';
  if (schema.valueType === 'boolean') val = true;
  else if (schema.valueType === 'number') val = 0;
  else if (schema.valueType === 'string-array' || op === 'IN' || op === 'NOT_IN') {
    val = schema.options?.[0] ? [schema.options[0].value] : [];
  } else if (schema.valueType === 'enum') {
    val = schema.options?.[0]?.value ?? '';
  }
  return {
    id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    field: schema.key,
    operator: op,
    value: val,
  };
}

function summarizeConditions(
  rule: StrategyRule<unknown>,
  schemaMap: Map<string, FieldSchema>,
): string {
  const conds = rule.conditionGroup.conditions;
  if (conds.length === 0) return '无限制（适用全部订单）';
  const joiner = rule.conditionGroup.logic === 'AND' ? ' 且 ' : ' 或 ';
  return conds
    .map((c) => {
      const schema = schemaMap.get(c.field);
      const label = schema?.label ?? c.field;
      const opLabel = CONDITION_OPERATOR_LABELS[c.operator] ?? c.operator;
      let valStr = '';
      if (typeof c.value === 'boolean') valStr = c.value ? '是' : '否';
      else if (Array.isArray(c.value)) {
        valStr = c.value
          .map((item) => schema?.options?.find((o) => o.value === String(item))?.label ?? item)
          .join('/');
      } else {
        valStr =
          schema?.options?.find((o) => o.value === String(c.value))?.label ??
          `${c.value}${schema?.unit ?? ''}`;
      }
      return `${label}${opLabel}[${valStr}]`;
    })
    .join(joiner);
}

export function RuleBuilder<TAction = AnyStrategyAction>({
  category,
  title,
  subtitle,
  rules,
  fieldSchemas,
  actionSchemas,
  onToggleRule,
  onMovePriority,
  onSaveRule,
  onCreateRule,
  onDeleteRule,
  onDryRun,
  samplePresets,
  shopOptions = DEFAULT_SHOP_OPTIONS,
  defaultAction,
  highlightRuleId,
  className,
}: RuleBuilderProps<TAction>) {
  const [viewMode, setViewMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<RuleDryRunResult | null>(null);
  const [focusedRuleId, setFocusedRuleId] = useState<string | undefined>(highlightRuleId);
  const [deleteTarget, setDeleteTarget] = useState<StrategyRule<TAction> | null>(null);

  const schemaMap = useMemo(
    () => new Map(fieldSchemas.map((s) => [s.key, s])),
    [fieldSchemas],
  );

  const sortedRules = useMemo(
    () => [...rules].sort((a, b) => a.priority - b.priority),
    [rules],
  );

  // 规则启停、增删改或优先级变化时自动清除过期的试跑命中标记，避免展示陈旧结果
  const rulesSignature = useMemo(
    () =>
      sortedRules
        .map((r) => `${r.id}:${r.enabled}:${r.priority}:${r.version}:${r.stopOnMatch}`)
        .join('|'),
    [sortedRules],
  );
  useEffect(() => {
    setDryRunResult(null);
  }, [rulesSignature]);

  const enabledCount = useMemo(
    () => sortedRules.filter((r) => r.enabled).length,
    [sortedRules],
  );

  const traceByRuleId = useMemo(() => {
    const map = new Map<string, RuleDryRunResult['traces'][number]>();
    if (dryRunResult) {
      for (const t of dryRunResult.traces) {
        map.set(t.ruleId, t);
      }
    }
    return map;
  }, [dryRunResult]);

  // 切换分类时回到列表视图并清空试跑状态
  useEffect(() => {
    setViewMode('list');
    setEditingRuleId(null);
    setDryRunResult(null);
  }, [category]);

  // 支持从 OrderJourney 深链跳转时自动定位高亮目标规则行
  useEffect(() => {
    if (!highlightRuleId) return;
    setFocusedRuleId(highlightRuleId);
    const el = document.getElementById(`oms-rule-card-${highlightRuleId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightRuleId]);

  const makeInitialDraft = (): NewStrategyRuleDraft<TAction> => {
    const prefix = STRATEGY_CATEGORY_CODE_PREFIX[category] ?? 'STR-USR';
    const nextSeq = String(rules.length + 1).padStart(3, '0');
    const firstRuleAction = rules[0]?.action as Record<string, unknown> | undefined;
    const baseAction = buildDefaultActionFromSchemas(
      actionSchemas,
      (defaultAction as Record<string, unknown> | undefined) ?? firstRuleAction,
    );
    const firstField = fieldSchemas[0];

    return {
      code: `${prefix}-${nextSeq}`,
      name: '',
      category,
      description: '',
      enabled: true,
      stopOnMatch: true,
      shopScope: [],
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      effectiveTo: '2027-12-31T23:59:59.000Z',
      conditionGroup: {
        logic: 'AND',
        conditions: firstField ? [makeDefaultConditionForField(firstField)] : [],
      },
      action: baseAction as TAction,
    };
  };

  const [formDraft, setFormDraft] = useState<NewStrategyRuleDraft<TAction>>(makeInitialDraft);

  const openCreateForm = () => {
    setEditingRuleId(null);
    setFormDraft(makeInitialDraft());
    setViewMode('create');
  };

  const openEditForm = (rule: StrategyRule<TAction>) => {
    const cloned =
      typeof structuredClone === 'function'
        ? structuredClone(rule)
        : (JSON.parse(JSON.stringify(rule)) as StrategyRule<TAction>);
    setEditingRuleId(rule.id);
    setFormDraft({
      code: cloned.code,
      name: cloned.name,
      category: cloned.category,
      description: cloned.description,
      enabled: cloned.enabled,
      stopOnMatch: cloned.stopOnMatch,
      shopScope: cloned.shopScope,
      effectiveFrom: cloned.effectiveFrom,
      effectiveTo: cloned.effectiveTo,
      conditionGroup: cloned.conditionGroup,
      action: cloned.action,
    });
    setViewMode('edit');
  };

  const handleSaveForm = () => {
    if (!formDraft.name.trim()) return;
    if (viewMode === 'edit' && editingRuleId) {
      const origin = rules.find((r) => r.id === editingRuleId);
      if (origin) {
        onSaveRule({
          ...origin,
          ...formDraft,
          code: formDraft.code.trim() || origin.code,
          name: formDraft.name.trim(),
          description: formDraft.description.trim(),
        });
      }
    } else {
      onCreateRule({
        ...formDraft,
        code:
          formDraft.code.trim() ||
          `${STRATEGY_CATEGORY_CODE_PREFIX[category]}-${Date.now().toString().slice(-3)}`,
        name: formDraft.name.trim(),
        description: formDraft.description.trim(),
      });
    }
    setViewMode('list');
    setEditingRuleId(null);
  };

  const handleDuplicateRule = (rule: StrategyRule<TAction>) => {
    const cloned =
      typeof structuredClone === 'function'
        ? structuredClone(rule)
        : (JSON.parse(JSON.stringify(rule)) as StrategyRule<TAction>);
    onCreateRule({
      code: `${cloned.code}-COPY`,
      name: `${cloned.name}（副本）`,
      category: cloned.category,
      description: cloned.description,
      enabled: false,
      stopOnMatch: cloned.stopOnMatch,
      shopScope: cloned.shopScope,
      effectiveFrom: cloned.effectiveFrom,
      effectiveTo: cloned.effectiveTo,
      conditionGroup: cloned.conditionGroup,
      action: cloned.action,
    });
  };

  const handleToggleDimensionCheck = (schema: FieldSchema, checked: boolean) => {
    setFormDraft((prev) => {
      const exists = prev.conditionGroup.conditions.some((c) => c.field === schema.key);
      if (checked && !exists) {
        return {
          ...prev,
          conditionGroup: {
            ...prev.conditionGroup,
            conditions: [
              ...prev.conditionGroup.conditions,
              makeDefaultConditionForField(schema),
            ],
          },
        };
      }
      if (!checked && exists) {
        return {
          ...prev,
          conditionGroup: {
            ...prev.conditionGroup,
            conditions: prev.conditionGroup.conditions.filter((c) => c.field !== schema.key),
          },
        };
      }
      return prev;
    });
  };

  const handleRunDryRun = (sampleInput: Record<string, unknown>) => {
    const res = onDryRun(sampleInput, sortedRules);
    setDryRunResult(res);
    if (res.matchedRuleIds[0]) {
      setFocusedRuleId(res.matchedRuleIds[0]);
    }
  };

  const handleFocusRule = (ruleId: string) => {
    setFocusedRuleId(ruleId);
    const el = document.getElementById(`oms-rule-card-${ruleId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // ==================== 全宽折叠策略新建/编辑表单视图（左勾选条件维度 + 右设置参数） ====================
  if (viewMode === 'create' || viewMode === 'edit') {
    const checkedFieldKeys = new Set(
      formDraft.conditionGroup.conditions.map((c) => c.field),
    );

    return (
      <div className={cn('space-y-3', className)}>
        <EnterpriseFormHeader
          title={
            viewMode === 'edit'
              ? `编辑策略规则 · ${formDraft.code}`
              : `新建「${STRATEGY_CATEGORY_LABELS[category] ?? title}」策略规则`
          }
          badge={
            <StatusPill tone="info" size="sm">
              {STRATEGY_CATEGORY_LABELS[category] ?? category}
            </StatusPill>
          }
          subtitle="左侧勾选需要参与判断的订单/库存维度，右侧设置比较运算符、阈值及命中后的执行动作，保存后即刻热生效。"
          onBack={() => {
            setViewMode('list');
            setEditingRuleId(null);
          }}
          backLabel="返回策略列表"
          anchors={[
            { id: 'str-sec-basic', label: '1. 基础信息与生效范围' },
            { id: 'str-sec-cond', label: '2. 策略条件勾选与配置' },
            { id: 'str-sec-action', label: '3. 策略执行动作' },
          ]}
        />

        {/* 分区1：基础信息与生效渠道 */}
        <EnterpriseFormSection
          id="str-sec-basic"
          title="基础信息与生效范围"
          description="配置策略编码、名称、命中即停机制与生效店铺范围"
        >
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="策略编码" required>
              <Input
                inputSize="sm"
                mono
                value={formDraft.code}
                onChange={(e) =>
                  setFormDraft((prev) => ({ ...prev, code: e.target.value }))
                }
              />
            </EnterpriseField>

            <EnterpriseField label="策略名称" required span={2}>
              <Input
                inputSize="sm"
                placeholder="例如：华东高客单订单优先顺丰直发"
                value={formDraft.name}
                onChange={(e) =>
                  setFormDraft((prev) => ({ ...prev, name: e.target.value }))
                }
              />
            </EnterpriseField>

            <EnterpriseField label="启用与短路控制">
              <div className="flex h-[30px] items-center gap-4 rounded-md bg-[#F7F9FC] px-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#1D2129]">
                  <Checkbox
                    checked={formDraft.enabled}
                    onCheckedChange={(v) =>
                      setFormDraft((prev) => ({ ...prev, enabled: Boolean(v) }))
                    }
                  />
                  <span>立即启用</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#1D2129]">
                  <Checkbox
                    checked={formDraft.stopOnMatch}
                    onCheckedChange={(v) =>
                      setFormDraft((prev) => ({ ...prev, stopOnMatch: Boolean(v) }))
                    }
                  />
                  <span>命中即停</span>
                </label>
              </div>
            </EnterpriseField>

            <EnterpriseField label="生效起始日期">
              <Input
                type="date"
                inputSize="sm"
                value={(formDraft.effectiveFrom ?? '2026-01-01').slice(0, 10)}
                onChange={(e) =>
                  setFormDraft((prev) => ({
                    ...prev,
                    effectiveFrom: `${e.target.value || '2026-01-01'}T00:00:00.000Z`,
                  }))
                }
              />
            </EnterpriseField>

            <EnterpriseField label="生效截止日期">
              <Input
                type="date"
                inputSize="sm"
                value={(formDraft.effectiveTo ?? '2027-12-31').slice(0, 10)}
                onChange={(e) =>
                  setFormDraft((prev) => ({
                    ...prev,
                    effectiveTo: `${e.target.value || '2027-12-31'}T23:59:59.000Z`,
                  }))
                }
              />
            </EnterpriseField>

            <EnterpriseField label="业务说明备注" span={2}>
              <Input
                inputSize="sm"
                placeholder="填写该策略适用的促销期、仓库或风控背景说明"
                value={formDraft.description}
                onChange={(e) =>
                  setFormDraft((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </EnterpriseField>

            <EnterpriseField
              label="生效销售店铺范围"
              span={4}
              hint="不勾选任何店铺代表对全渠道所有店铺默认生效"
            >
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F7F9FC] p-3">
                <button
                  type="button"
                  onClick={() => setFormDraft((prev) => ({ ...prev, shopScope: [] }))}
                  className={cn(
                    'rounded-md border px-3 py-1 text-xs font-medium transition-colors',
                    formDraft.shopScope.length === 0
                      ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF]'
                      : 'border-[#E5E8EF] bg-white text-[#4E5969] hover:border-[#BFD5FF]',
                  )}
                >
                  全渠道店铺通用
                </button>
                {shopOptions.map((shop) => {
                  const active = formDraft.shopScope.includes(shop.value);
                  return (
                    <label
                      key={shop.value}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1 text-xs transition-colors',
                        active
                          ? 'border-[#1664FF] bg-[#EEF4FF] font-medium text-[#1664FF]'
                          : 'border-[#E5E8EF] bg-white text-[#1D2129] hover:bg-[#FAFBFD]',
                      )}
                    >
                      <Checkbox
                        checked={active}
                        onCheckedChange={(checked) =>
                          setFormDraft((prev) => ({
                            ...prev,
                            shopScope: checked
                              ? [...prev.shopScope, shop.value]
                              : prev.shopScope.filter((id) => id !== shop.value),
                          }))
                        }
                      />
                      <span>{shop.label}</span>
                    </label>
                  );
                })}
              </div>
            </EnterpriseField>
          </div>
        </EnterpriseFormSection>

        {/* 分区2：策略条件（左侧条件维度勾选树 + 右侧已选条件阈值配置） */}
        <EnterpriseFormSection
          id="str-sec-cond"
          title="策略条件配置"
          description={`已启用 ${formDraft.conditionGroup.conditions.length} 项判断条件（从左侧勾选业务维度，在右侧配置运算符与匹配值）`}
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[256px_1fr]">
            {/* 左侧可选业务维度勾选栏 */}
            <div className="overflow-hidden rounded-lg border border-[#E8ECF2] bg-white">
              <div className="border-b border-[#F0F2F6] bg-[#F7F9FC] px-3.5 py-2.5 text-xs font-semibold text-[#1D2129]">
                可选判断条件维度 ({fieldSchemas.length})
              </div>
              <div className="max-h-[340px] divide-y divide-[#F0F2F6] overflow-y-auto bg-white">
                {fieldSchemas.map((schema) => {
                  const checked = checkedFieldKeys.has(schema.key);
                  return (
                    <label
                      key={schema.key}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-xs transition-colors',
                        checked
                          ? 'bg-[#EEF4FF]/70 font-medium text-[#1664FF]'
                          : 'text-[#1D2129] hover:bg-[#F7F9FC]',
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(val) =>
                            handleToggleDimensionCheck(schema, Boolean(val))
                          }
                        />
                        <span>{schema.label}</span>
                      </span>
                      {schema.unit && (
                        <span className="text-[11px] text-[#86909C]">{schema.unit}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            {/* 右侧已选条件表达式编辑区 */}
            <div>
              <ConditionGroupEditor
                conditionGroup={formDraft.conditionGroup}
                fieldSchemas={fieldSchemas}
                editable
                onChange={(nextGroup) =>
                  setFormDraft((prev) => ({ ...prev, conditionGroup: nextGroup }))
                }
                className="h-full"
              />
            </div>
          </div>
        </EnterpriseFormSection>

        {/* 分区3：策略执行动作 */}
        <EnterpriseFormSection
          id="str-sec-action"
          title="策略执行动作 (THEN)"
          description="当订单满足上方条件时，自动执行以下业务动作或路由分配"
        >
          <ActionPillGroup
            action={formDraft.action as Record<string, unknown>}
            actionSchemas={actionSchemas}
            editable
            onChange={(nextAction) =>
              setFormDraft((prev) => ({ ...prev, action: nextAction as TAction }))
            }
          />
        </EnterpriseFormSection>

        <EnterpriseFormFooter
          summary={
            <span>
              当前配置：{formDraft.conditionGroup.conditions.length} 项触发条件 ·{' '}
              {formDraft.shopScope.length === 0
                ? '全渠道店铺通用'
                : `指定 ${formDraft.shopScope.length} 家店铺`}
            </span>
          }
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setViewMode('list');
              setEditingRuleId(null);
            }}
          >
            返回列表
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!formDraft.name.trim()}
            onClick={handleSaveForm}
          >
            <CheckCircle2 className="size-3.5" />
            保存策略并热生效
          </Button>
        </EnterpriseFormFooter>
      </div>
    );
  }

  // ==================== 现代企业级策略规则台账视图 ====================
  return (
    <div className={cn('space-y-3.5', className)}>
      {/* 顶部无框通透操作与统计栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8ECF2] bg-white px-5 py-3.5 shadow-[var(--shadow-card)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="h-4 w-[3px] rounded-full bg-[#1664FF]" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D2129]">
              {title}
            </h2>
            <StatusPill tone="special" size="sm">
              {STRATEGY_CATEGORY_LABELS[category] ?? category}
            </StatusPill>
            <span className="text-xs tabular-nums text-[#86909C]">
              已启用 <strong className="font-semibold text-[#00B42A]">{formatNumber(enabledCount)}</strong> / 共{' '}
              <strong className="font-semibold text-[#1D2129]">{formatNumber(sortedRules.length)}</strong> 条 · 按优先级自上而下依次求值
            </span>
          </div>
          {subtitle && <p className="mt-1 text-xs text-[#86909C]">{subtitle}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="primary" size="sm" onClick={openCreateForm}>
            <Plus className="size-3.5" />
            <span>新建策略规则</span>
          </Button>
          <Button
            variant={sandboxOpen ? 'outline' : 'secondary'}
            size="sm"
            onClick={() => setSandboxOpen((v) => !v)}
          >
            <FlaskConical className="size-3.5" />
            <span>{sandboxOpen ? '收起试跑沙箱' : '策略试跑验证'}</span>
          </Button>
          {dryRunResult && (
            <Button
              variant="ghost"
              size="sm"
              className="text-[#1664FF]"
              onClick={() => setDryRunResult(null)}
            >
              清除试跑结果
            </Button>
          )}
        </div>
      </div>

      {/* 可按需展开的内联策略试跑验证台 */}
      {sandboxOpen && (
        <RuleTestSandbox
          samplePresets={samplePresets}
          fieldSchemas={fieldSchemas}
          result={dryRunResult}
          onRunDryRun={handleRunDryRun}
          onClearResult={() => setDryRunResult(null)}
          onCollapse={() => {
            setSandboxOpen(false);
            setDryRunResult(null);
          }}
          onFocusRule={handleFocusRule}
          className="w-full lg:w-full rounded-lg border-[#E8ECF2]"
        />
      )}

      {/* 策略优先级台账主表 */}
      {sortedRules.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="h-[40px] border-b border-[#EBEEF5] bg-[#F7F9FC] text-left text-xs font-medium text-[#4E5969]">
                <th scope="col" className="w-12 whitespace-nowrap px-2.5 text-center">优先级</th>
                <th scope="col" className="w-24 whitespace-nowrap px-2.5">策略编码</th>
                <th scope="col" className="min-w-[155px] whitespace-nowrap px-2.5">策略名称 / 说明</th>
                <th scope="col" className="w-28 whitespace-nowrap px-2.5">生效范围</th>
                <th scope="col" className="min-w-[175px] whitespace-nowrap px-2.5">触发条件 (IF)</th>
                <th scope="col" className="min-w-[215px] whitespace-nowrap px-2.5">执行动作 (THEN · 点击调参)</th>
                <th scope="col" className="w-20 whitespace-nowrap px-2.5 text-center">命中即停</th>
                <th scope="col" className="w-16 whitespace-nowrap px-2.5 text-right">累计命中</th>
                <th scope="col" className="w-16 whitespace-nowrap px-2.5 text-center">启用状态</th>
                <th scope="col" className="w-28 whitespace-nowrap px-2.5 text-left">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F6]">
              {sortedRules.map((rule, idx) => {
                const trace = traceByRuleId.get(rule.id);
                const isHighlighted = focusedRuleId === rule.id;
                const shopScopeText =
                  rule.shopScope.length === 0
                    ? '全渠道通用'
                    : rule.shopScope
                        .map(
                          (sid) =>
                            shopOptions.find((o) => o.value === sid)?.label ?? sid,
                        )
                        .join('、');

                return (
                  <tr
                    key={rule.id}
                    id={`oms-rule-card-${rule.id}`}
                    className={cn(
                      'transition-colors hover:bg-[#F7FAFF]',
                      !rule.enabled && 'bg-[#FAFBFD]/80 text-[#86909C]',
                      trace?.matched && 'bg-[#F2FFF5]',
                      isHighlighted && !trace && 'bg-[#EEF4FF]/65',
                    )}
                  >
                    <td className="px-3.5 py-3 text-center whitespace-nowrap">
                      <span className="inline-flex h-6 min-w-[30px] items-center justify-center rounded-md bg-[#F2F4F8] px-2 font-semibold tabular-nums text-[#1D2129]">
                        P{idx + 1}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap font-medium tabular-nums text-[#1D2129]">
                      <div>{rule.code}</div>
                      <div className="mt-0.5 text-[11.5px] text-[#86909C]">v{rule.version}</div>
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#1D2129]">
                        <span>{rule.name}</span>
                        {trace && (
                          <StatusPill
                            tone={trace.matched ? 'success' : 'neutral'}
                            size="sm"
                          >
                            {trace.matched ? '试跑命中' : '未命中'}
                          </StatusPill>
                        )}
                      </div>
                      {rule.description && (
                        <div className="mt-0.5 line-clamp-1 text-[11.5px] text-[#86909C]">
                          {rule.description}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <span
                        className="block max-w-[136px] truncate text-[#4E5969]"
                        title={shopScopeText}
                      >
                        {shopScopeText}
                      </span>
                    </td>
                    <td className="px-3.5 py-3">
                      <div
                        className="max-w-[280px] line-clamp-2 text-xs leading-5 text-[#4E5969]"
                        title={summarizeConditions(rule, schemaMap)}
                      >
                        {summarizeConditions(rule, schemaMap)}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <ActionPillGroup
                        action={rule.action as Record<string, unknown>}
                        actionSchemas={actionSchemas}
                        editable={false}
                        hideHeader
                        onQuickSave={(nextAction) =>
                          onSaveRule({
                            ...rule,
                            action: nextAction as TAction,
                          })
                        }
                        className="border-0 bg-transparent p-0"
                      />
                    </td>
                    <td className="px-3.5 py-3 text-center whitespace-nowrap">
                      {rule.stopOnMatch ? (
                        <StatusPill tone="info" size="sm">
                          命中即停
                        </StatusPill>
                      ) : (
                        <span className="text-[11.5px] text-[#86909C]">继续穿透</span>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums font-medium text-[#4E5969]">
                      {formatNumber(rule.hitCount)}
                    </td>
                    <td className="px-3.5 py-3 text-center">
                      <Switch
                        size="sm"
                        checked={rule.enabled}
                        onCheckedChange={(checked) => onToggleRule(rule.id, checked)}
                      />
                    </td>
                    <td className="px-3.5 py-3 text-left whitespace-nowrap">
                      <div className="inline-flex items-center justify-start gap-0.5">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={idx === 0}
                          onClick={() => onMovePriority(rule.id, 'up')}
                          title="上移优先级"
                          aria-label="上移优先级"
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={idx === sortedRules.length - 1}
                          onClick={() => onMovePriority(rule.id, 'down')}
                          title="下移优先级"
                          aria-label="下移优先级"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => openEditForm(rule)}
                          title="全宽编辑策略"
                          aria-label="编辑策略"
                        >
                          <Edit3 className="size-3.5 text-[#1664FF]" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => handleDuplicateRule(rule)}
                          title="复制策略副本"
                          aria-label="复制策略"
                        >
                          <Copy className="size-3.5 text-[#4E5969]" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(rule)}
                          title="删除策略"
                          aria-label="删除策略"
                        >
                          <Trash2 className="size-3.5 text-[#F53F3F]" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]">
          <EmptyState
            icon={<Sparkles />}
            title="当前策略分类暂无规则"
            description="点击「新建策略规则」配置触发条件维度与执行动作。"
            actionLabel="新建第一条策略规则"
            onAction={openCreateForm}
          />
        </div>
      )}

      {/* 删除规则确认 Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>确认删除策略规则？</DialogTitle>
            <DialogDescription>
              删除后规则将从当前策略列表中移除，后续新订单将不再执行此规则判断。
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && (
            <DialogBody>
              <div className="rounded-lg bg-[#FFECE8] p-3.5 text-xs">
                <div className="font-semibold text-[#CB2634]">{deleteTarget.name}</div>
                <div className="mt-1 tabular-nums text-[11px] text-[#4E5969]">
                  {deleteTarget.code} · v{deleteTarget.version} · 累计命中{' '}
                  {formatNumber(deleteTarget.hitCount)} 次
                </div>
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
              取消
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (deleteTarget) {
                  onDeleteRule(deleteTarget.id);
                }
                setDeleteTarget(null);
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
