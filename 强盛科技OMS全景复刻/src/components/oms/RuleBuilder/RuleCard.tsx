import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Pencil,
  ShieldAlert,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import {
  Button,
  Input,
  SimpleTooltip,
  StatusPill,
  Switch,
} from '@/components/ui';
import { ActionPillGroup } from './ActionPillGroup';
import { ConditionGroupEditor } from './ConditionGroupEditor';
import {
  DEFAULT_SHOP_OPTIONS,
  type ActionSchema,
  type AnyStrategyAction,
  type FieldSchema,
  type RuleDryRunTrace,
  type StrategyRule,
} from './types';

export interface RuleCardProps<TAction = AnyStrategyAction> {
  rule: StrategyRule<TAction>;
  index: number;
  total: number;
  fieldSchemas: FieldSchema[];
  actionSchemas: ActionSchema[];
  shopOptions?: Array<{ label: string; value: string }>;
  dryRunTrace?: RuleDryRunTrace;
  highlighted?: boolean;
  onToggle: (enabled: boolean) => void;
  onMove: (direction: 'up' | 'down') => void;
  onSave: (updated: StrategyRule<TAction>) => void;
  onDuplicate: (rule: StrategyRule<TAction>) => void;
  onDelete: (rule: StrategyRule<TAction>) => void;
}

export function RuleCard<TAction = AnyStrategyAction>({
  rule,
  index,
  total,
  fieldSchemas,
  actionSchemas,
  shopOptions = DEFAULT_SHOP_OPTIONS,
  dryRunTrace,
  highlighted = false,
  onToggle,
  onMove,
  onSave,
  onDuplicate,
  onDelete,
}: RuleCardProps<TAction>) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<StrategyRule<TAction>>(rule);

  useEffect(() => {
    if (!editing) {
      setDraft(rule);
    }
  }, [rule, editing]);

  const isDryRunMatched = dryRunTrace?.matched === true;
  const isDryRunSkipped = dryRunTrace !== undefined && !dryRunTrace.matched;

  const shopLabelMap = new Map(shopOptions.map((s) => [s.value, s.label]));

  const handleStartEdit = () => {
    setDraft(
      typeof structuredClone === 'function'
        ? structuredClone(rule)
        : (JSON.parse(JSON.stringify(rule)) as StrategyRule<TAction>),
    );
    setEditing(true);
  };

  const handleCancelEdit = () => {
    setDraft(rule);
    setEditing(false);
  };

  const handleCommitEdit = () => {
    const mergedAction =
      draft.action &&
      typeof draft.action === 'object' &&
      rule.action &&
      typeof rule.action === 'object' &&
      'grantedCount' in (rule.action as Record<string, unknown>)
        ? ({
            ...(draft.action as Record<string, unknown>),
            grantedCount: (rule.action as Record<string, unknown>).grantedCount,
          } as TAction)
        : draft.action;

    onSave({
      ...draft,
      enabled: rule.enabled,
      priority: rule.priority,
      hitCount: rule.hitCount,
      version: rule.version,
      action: mergedAction,
    });
    setEditing(false);
  };

  const toggleDraftShop = (shopId: string) => {
    setDraft((prev) => {
      const exists = prev.shopScope.includes(shopId);
      return {
        ...prev,
        shopScope: exists
          ? prev.shopScope.filter((id) => id !== shopId)
          : [...prev.shopScope, shopId],
      };
    });
  };

  return (
    <div
      id={`oms-rule-card-${rule.id}`}
      className={cn(
        'rounded-xl border bg-white transition-all duration-200',
        isDryRunMatched
          ? 'oms-rule-hit-pulse border-emerald-400 ring-2 ring-emerald-500/20 shadow-[0_6px_18px_-4px_rgb(16_185_129/0.16)]'
          : highlighted
            ? 'border-[#1664FF] ring-2 ring-[#1664FF]/20 shadow-[0_6px_18px_-4px_rgb(22_100_255/0.16)]'
            : rule.enabled
              ? 'border-slate-200/80 shadow-[var(--shadow-card)] hover:border-slate-300/90'
              : 'border-slate-200/65 bg-slate-50/50 opacity-80',
      )}
    >
      {/* 试跑命中 / 跳过顶条 */}
      {dryRunTrace && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-t-[11px] border-b px-4 py-1.5 text-xs',
            isDryRunMatched
              ? 'border-emerald-200/80 bg-emerald-50/85 text-emerald-800'
              : 'border-slate-200/70 bg-slate-100/75 text-slate-600',
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {isDryRunMatched ? (
              <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
            ) : (
              <SkipForward className="size-3.5 shrink-0 text-slate-400" />
            )}
            <span className="font-semibold shrink-0">
              {isDryRunMatched ? '试跑命中' : '试跑跳过'}
            </span>
            <span className="truncate opacity-90">{dryRunTrace.reason}</span>
          </div>
          {isDryRunMatched && dryRunTrace.appliedActionSummary && (
            <span className="shrink-0 rounded-full bg-emerald-600/10 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
              执行：{dryRunTrace.appliedActionSummary}
            </span>
          )}
        </div>
      )}

      {/* 卡片顶栏：优先级 + 规则名 + 版本/命中数 + 开关与操作 */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {/* 优先级序号与上下移 */}
          <div className="flex shrink-0 items-center gap-1 pt-0.5">
            <span
              className={cn(
                'inline-flex h-6 min-w-[30px] items-center justify-center rounded-md px-1.5 font-mono text-xs font-semibold tabular-nums',
                rule.enabled
                  ? 'bg-[#EEF4FF] text-[#1664FF] ring-1 ring-inset ring-[#BFD5FF]'
                  : 'bg-slate-100 text-slate-500',
              )}
            >
              #{index + 1}
            </span>
            <div className="flex flex-col">
              <SimpleTooltip content="上移优先级">
                <button
                  type="button"
                  disabled={index === 0}
                  aria-label="上移优先级"
                  onClick={() => onMove('up')}
                  className="inline-flex size-3.5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-30"
                >
                  <ArrowUp className="size-3" />
                </button>
              </SimpleTooltip>
              <SimpleTooltip content="下移优先级">
                <button
                  type="button"
                  disabled={index === total - 1}
                  aria-label="下移优先级"
                  onClick={() => onMove('down')}
                  className="inline-flex size-3.5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-30"
                >
                  <ArrowDown className="size-3" />
                </button>
              </SimpleTooltip>
            </div>
          </div>

          {/* 标题与元信息 */}
          <div className="min-w-0 flex-1">
            {editing ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  inputSize="sm"
                  value={draft.name}
                  placeholder="规则名称"
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
                <Input
                  inputSize="sm"
                  value={draft.description}
                  placeholder="规则说明（展示于卡片与审计轨迹）"
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-[14px] font-semibold text-slate-900">
                    {rule.name}
                  </h4>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-600">
                    {rule.code}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    v{rule.version}
                  </span>
                  {rule.stopOnMatch && (
                    <StatusPill tone="special" size="sm">
                      命中即停
                    </StatusPill>
                  )}
                  <StatusPill tone={rule.hitCount > 0 ? 'info' : 'neutral'} size="sm">
                    <span className="tabular-nums">
                      命中 {formatNumber(rule.hitCount)} 次
                    </span>
                  </StatusPill>
                  {isDryRunSkipped && (
                    <StatusPill tone="neutral" size="sm">
                      未命中
                    </StatusPill>
                  )}
                </div>
                {rule.description && (
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {rule.description}
                  </p>
                )}
              </>
            )}

            {/* 生效店铺范围 */}
            {editing ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">
                  生效渠道：
                </span>
                <button
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, shopScope: [] }))}
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors',
                    draft.shopScope.length === 0
                      ? 'bg-[#1664FF] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80',
                  )}
                >
                  全渠道通用
                </button>
                {shopOptions.map((shop) => {
                  const active = draft.shopScope.includes(shop.value);
                  return (
                    <button
                      key={shop.value}
                      type="button"
                      onClick={() => toggleDraftShop(shop.value)}
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors',
                        active
                          ? 'bg-[#EEF4FF] text-[#1664FF] ring-1 ring-inset ring-[#BFD5FF]'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80',
                      )}
                    >
                      {shop.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                <span>生效范围：</span>
                {rule.shopScope.length === 0 ? (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                    全渠道店铺
                  </span>
                ) : (
                  rule.shopScope.map((sid) => (
                    <span
                      key={sid}
                      className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600"
                    >
                      {shopLabelMap.get(sid) ?? sid}
                    </span>
                  ))
                )}
                <span className="text-slate-300">·</span>
                <span className="tabular-nums">
                  更新于 {formatDateTime(rule.updatedAt)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 右侧控制组：启停 Switch + 编辑/复制/删除 */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex items-center gap-1.5 pr-1">
            <span
              className={cn(
                'text-[11px] font-medium',
                rule.enabled ? 'text-emerald-600' : 'text-slate-400',
              )}
            >
              {rule.enabled ? '启用中' : '已停用'}
            </span>
            <Switch
              size="sm"
              checked={rule.enabled}
              aria-label={`切换规则 ${rule.name} 启停状态`}
              onCheckedChange={onToggle}
            />
          </div>

          {!editing && (
            <>
              <SimpleTooltip content="编辑条件与动作">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`编辑规则 ${rule.name}`}
                  onClick={handleStartEdit}
                >
                  <Pencil className="size-3.5" />
                </Button>
              </SimpleTooltip>
              <SimpleTooltip content="复制规则">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`复制规则 ${rule.name}`}
                  onClick={() => onDuplicate(rule)}
                >
                  <Copy className="size-3.5" />
                </Button>
              </SimpleTooltip>
              <SimpleTooltip content="删除规则">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`删除规则 ${rule.name}`}
                  onClick={() => onDelete(rule)}
                  className="text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </SimpleTooltip>
            </>
          )}
        </div>
      </div>

      {/* 主体区：IF 条件组 + THEN 执行动作胶囊组 */}
      <div className="space-y-2.5 px-4 pb-3.5">
        <ConditionGroupEditor
          conditionGroup={editing ? draft.conditionGroup : rule.conditionGroup}
          fieldSchemas={fieldSchemas}
          editable={editing}
          onChange={(nextGroup) =>
            setDraft((prev) => ({ ...prev, conditionGroup: nextGroup }))
          }
        />

        <ActionPillGroup
          action={(editing ? draft.action : rule.action) as Record<string, unknown>}
          actionSchemas={actionSchemas}
          editable={editing}
          onChange={(nextAction) =>
            setDraft((prev) => ({ ...prev, action: nextAction as TAction }))
          }
          onQuickSave={
            editing
              ? undefined
              : (nextAction) =>
                  onSave({
                    ...rule,
                    action: nextAction as TAction,
                  })
          }
        />
      </div>

      {/* 编辑态底栏 */}
      {editing && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-slate-200/70 bg-slate-50/75 px-4 py-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
            <Switch
              size="sm"
              checked={draft.stopOnMatch}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, stopOnMatch: checked }))
              }
            />
            <span className="inline-flex items-center gap-1">
              <ShieldAlert className="size-3.5 text-[#1664FF]" />
              命中后终止后续同类别规则 (stopOnMatch)
            </span>
          </label>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleCancelEdit}>
              <X className="size-3.5" />
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!draft.name.trim()}
              onClick={handleCommitEdit}
            >
              <Check className="size-3.5" />
              保存并热生效
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
