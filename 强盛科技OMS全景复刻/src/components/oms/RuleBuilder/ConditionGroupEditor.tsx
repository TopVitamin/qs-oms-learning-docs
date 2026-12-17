import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import {
  CONDITION_OPERATOR_LABELS,
  type ConditionGroup,
  type ConditionOperator,
  type FieldSchema,
  type RuleCondition,
} from './types';

export interface ConditionGroupEditorProps {
  conditionGroup: ConditionGroup;
  fieldSchemas: FieldSchema[];
  editable: boolean;
  onChange?: (next: ConditionGroup) => void;
  className?: string;
}

function createEmptyCondition(fieldSchemas: FieldSchema[]): RuleCondition {
  const first = fieldSchemas[0];
  const op: ConditionOperator = first?.operators[0] ?? 'EQ';
  let defaultVal: RuleCondition['value'] = '';
  if (first?.valueType === 'boolean') defaultVal = true;
  else if (first?.valueType === 'number') defaultVal = 0;
  else if (first?.valueType === 'string-array' || op === 'IN' || op === 'NOT_IN') {
    defaultVal = first?.options?.[0] ? [first.options[0].value] : [];
  } else if (first?.valueType === 'enum') {
    defaultVal = first.options?.[0]?.value ?? '';
  }

  return {
    id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    field: first?.key ?? 'shopId',
    operator: op,
    value: defaultVal,
  };
}

function formatConditionValue(
  cond: RuleCondition,
  schema?: FieldSchema,
): string {
  const val = cond.value;
  if (typeof val === 'boolean') return val ? '是 (true)' : '否 (false)';
  if (Array.isArray(val)) {
    if (val.length === 0) return '（空列表）';
    return val
      .map((item) => schema?.options?.find((o) => o.value === item)?.label ?? item)
      .join('、');
  }
  if (schema?.options?.length) {
    const matched = schema.options.find((o) => o.value === String(val));
    if (matched) return matched.label;
  }
  if (typeof val === 'number' && schema?.unit) {
    return `${val}${schema.unit}`;
  }
  return String(val ?? '');
}

interface ArrayChipsInputProps {
  values: string[];
  options?: Array<{ label: string; value: string }>;
  onChange: (next: string[]) => void;
}

function ArrayChipsInput({ values, options, onChange }: ArrayChipsInputProps) {
  const [draft, setDraft] = useState('');

  const addToken = (raw: string) => {
    const tokens = raw
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const merged = [...values];
    for (const t of tokens) {
      if (!merged.includes(t)) merged.push(t);
    }
    onChange(merged);
    setDraft('');
  };

  const toggleOption = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {options && options.length > 0 ? (
        <div className="flex flex-wrap gap-1 rounded-md border border-slate-200/90 bg-white p-1.5">
          {options.map((opt) => {
            const active = values.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleOption(opt.value)}
                className={cn(
                  'rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors',
                  active
                    ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF]'
                    : 'border-[#E5E8EF] bg-[#FAFBFD] text-[#4E5969] hover:border-[#BFD5FF]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#DCE1EA] bg-white px-2 py-1 focus-within:border-[#1664FF] focus-within:ring-2 focus-within:ring-[#1664FF]/15">
          {values.map((v) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 rounded-[4px] bg-[#EEF4FF] px-2 py-0.5 text-[11px] font-medium text-[#1664FF]"
            >
              <span>{v}</span>
              <button
                type="button"
                aria-label={`移除 ${v}`}
                onClick={() => onChange(values.filter((item) => item !== v))}
                className="text-[#1664FF]/70 hover:text-[#0E52DB]"
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
          <input
            type="text"
            value={draft}
            placeholder={values.length === 0 ? '输入值按回车添加...' : '继续添加...'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addToken(draft);
              }
            }}
            onBlur={() => addToken(draft)}
            className="min-w-[96px] flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}

export function ConditionGroupEditor({
  conditionGroup,
  fieldSchemas,
  editable,
  onChange,
  className,
}: ConditionGroupEditorProps) {
  const schemaByKey = new Map(fieldSchemas.map((s) => [s.key, s]));

  const handleLogicChange = (logic: 'AND' | 'OR') => {
    onChange?.({ ...conditionGroup, logic });
  };

  const handleAddCondition = () => {
    onChange?.({
      ...conditionGroup,
      conditions: [...conditionGroup.conditions, createEmptyCondition(fieldSchemas)],
    });
  };

  const handleUpdateCondition = (
    id: string,
    patch: Partial<RuleCondition>,
  ) => {
    onChange?.({
      ...conditionGroup,
      conditions: conditionGroup.conditions.map((c) =>
        c.id === id ? { ...c, ...patch } : c,
      ),
    });
  };

  const handleRemoveCondition = (id: string) => {
    onChange?.({
      ...conditionGroup,
      conditions: conditionGroup.conditions.filter((c) => c.id !== id),
    });
  };

  const handleFieldChange = (cond: RuleCondition, nextFieldKey: string) => {
    const schema = schemaByKey.get(nextFieldKey);
    const nextOp: ConditionOperator =
      schema && schema.operators.includes(cond.operator)
        ? cond.operator
        : schema?.operators[0] ?? 'EQ';

    let nextValue: RuleCondition['value'] = '';
    if (schema?.valueType === 'boolean') nextValue = true;
    else if (schema?.valueType === 'number') nextValue = 0;
    else if (
      schema?.valueType === 'string-array' ||
      nextOp === 'IN' ||
      nextOp === 'NOT_IN'
    ) {
      nextValue = schema?.options?.[0] ? [schema.options[0].value] : [];
    } else if (schema?.valueType === 'enum') {
      nextValue = schema.options?.[0]?.value ?? '';
    }

    handleUpdateCondition(cond.id, {
      field: nextFieldKey,
      operator: nextOp,
      value: nextValue,
    });
  };

  const handleOperatorChange = (cond: RuleCondition, nextOp: ConditionOperator) => {
    const schema = schemaByKey.get(cond.field);
    const wantsArray =
      nextOp === 'IN' ||
      nextOp === 'NOT_IN' ||
      schema?.valueType === 'string-array';
    let nextValue = cond.value;

    if (wantsArray && !Array.isArray(nextValue)) {
      nextValue =
        nextValue !== '' && nextValue !== undefined && nextValue !== null
          ? [String(nextValue)]
          : [];
    } else if (!wantsArray && Array.isArray(nextValue)) {
      nextValue =
        schema?.valueType === 'number'
          ? Number(nextValue[0] ?? 0)
          : (nextValue[0] ?? '');
    }

    handleUpdateCondition(cond.id, { operator: nextOp, value: nextValue });
  };

  return (
    <div
      className={cn(
        'rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-4',
        className,
      )}
    >
      {/* 头部：IF 标识 + AND/OR 逻辑切换 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 items-center rounded bg-[#1D2129] px-1.5 font-mono text-[11px] font-semibold tracking-wider text-white">
            IF
          </span>
          {editable ? (
            <div
              role="group"
              aria-label="条件组合逻辑"
              className="inline-flex rounded-md bg-[#EEF1F6] p-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => handleLogicChange('AND')}
                className={cn(
                  'rounded-[4px] px-2.5 py-0.5 font-medium transition-colors',
                  conditionGroup.logic === 'AND'
                    ? 'bg-[#1664FF] text-white'
                    : 'text-[#4E5969] hover:text-[#1D2129]',
                )}
              >
                满足全部 (AND)
              </button>
              <button
                type="button"
                onClick={() => handleLogicChange('OR')}
                className={cn(
                  'rounded-[4px] px-2.5 py-0.5 font-medium transition-colors',
                  conditionGroup.logic === 'OR'
                    ? 'bg-[#1664FF] text-white'
                    : 'text-[#4E5969] hover:text-[#1D2129]',
                )}
              >
                满足任一 (OR)
              </button>
            </div>
          ) : (
            <span className="text-xs font-medium text-slate-600">
              {conditionGroup.logic === 'AND'
                ? '满足以下全部条件 (AND)'
                : '满足以下任一条件 (OR)'}
            </span>
          )}
        </div>

        {editable && (
          <Button
            variant="secondary"
            size="xs"
            onClick={handleAddCondition}
            disabled={fieldSchemas.length === 0}
          >
            <Plus className="size-3" />
            <span>添加条件</span>
          </Button>
        )}
      </div>

      {/* 条件内容区 */}
      {conditionGroup.conditions.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-200 bg-white/70 px-3 py-2 text-xs text-slate-400">
          无前置限制条件（对生效范围内全部订单自动匹配）
        </div>
      ) : editable ? (
        <div className="space-y-2">
          {conditionGroup.conditions.map((cond, idx) => {
            const schema = schemaByKey.get(cond.field);
            const operators: ConditionOperator[] = schema?.operators?.length
              ? schema.operators
              : ['EQ', 'NEQ', 'CONTAINS'];
            const isArrayMode =
              cond.operator === 'IN' ||
              cond.operator === 'NOT_IN' ||
              schema?.valueType === 'string-array';

            return (
              <div
                key={cond.id}
                className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200/80 bg-white p-2 sm:grid-cols-[24px_150px_116px_1fr_28px] sm:items-center"
              >
                <span className="hidden sm:inline-flex h-5 w-6 items-center justify-center rounded bg-slate-100 font-mono text-[11px] font-semibold text-slate-500">
                  {idx === 0 ? '当' : conditionGroup.logic === 'AND' ? '且' : '或'}
                </span>

                {/* 业务字段 */}
                <Select
                  value={cond.field}
                  onValueChange={(val) => handleFieldChange(cond, val)}
                >
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="选择字段" />
                  </SelectTrigger>
                  <SelectContent>
                    {fieldSchemas.map((fs) => (
                      <SelectItem key={fs.key} value={fs.key}>
                        {fs.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* 运算符 */}
                <Select
                  value={cond.operator}
                  onValueChange={(val) =>
                    handleOperatorChange(cond, val as ConditionOperator)
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="运算符" />
                  </SelectTrigger>
                  <SelectContent>
                    {operators.map((op) => (
                      <SelectItem key={op} value={op}>
                        {CONDITION_OPERATOR_LABELS[op] ?? op}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* 语义值输入 */}
                <div>
                  {isArrayMode ? (
                    <ArrayChipsInput
                      values={
                        Array.isArray(cond.value)
                          ? cond.value.map(String)
                          : cond.value !== ''
                            ? [String(cond.value)]
                            : []
                      }
                      options={schema?.options}
                      onChange={(nextArr) =>
                        handleUpdateCondition(cond.id, { value: nextArr })
                      }
                    />
                  ) : schema?.valueType === 'boolean' ? (
                    <Select
                      value={String(Boolean(cond.value))}
                      onValueChange={(val) =>
                        handleUpdateCondition(cond.id, { value: val === 'true' })
                      }
                    >
                      <SelectTrigger size="sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">是 (true)</SelectItem>
                        <SelectItem value="false">否 (false)</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : schema?.valueType === 'enum' && schema.options?.length ? (
                    <Select
                      value={String(cond.value ?? '')}
                      onValueChange={(val) =>
                        handleUpdateCondition(cond.id, { value: val })
                      }
                    >
                      <SelectTrigger size="sm">
                        <SelectValue placeholder="选择值" />
                      </SelectTrigger>
                      <SelectContent>
                        {schema.options
                          .filter((opt) => opt.value !== '')
                          .map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : schema?.valueType === 'number' ? (
                    <Input
                      type="number"
                      inputSize="sm"
                      mono
                      value={
                        typeof cond.value === 'number' || typeof cond.value === 'string'
                          ? cond.value
                          : ''
                      }
                      onChange={(e) =>
                        handleUpdateCondition(cond.id, {
                          value: e.target.value === '' ? 0 : Number(e.target.value),
                        })
                      }
                      rightSlot={
                        schema.unit ? (
                          <span className="text-[11px] text-slate-400">
                            {schema.unit}
                          </span>
                        ) : undefined
                      }
                      className="text-right tabular-nums"
                    />
                  ) : (
                    <Input
                      inputSize="sm"
                      value={String(cond.value ?? '')}
                      placeholder="输入匹配值..."
                      onChange={(e) =>
                        handleUpdateCondition(cond.id, { value: e.target.value })
                      }
                    />
                  )}
                </div>

                {/* 删除条件行 */}
                <button
                  type="button"
                  aria-label="删除条件"
                  onClick={() => handleRemoveCondition(cond.id)}
                  className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {conditionGroup.conditions.map((cond, idx) => {
            const schema = schemaByKey.get(cond.field);
            return (
              <div key={cond.id} className="inline-flex items-center gap-1.5">
                {idx > 0 && (
                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                    {conditionGroup.logic}
                  </span>
                )}
                <span className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-200/90 bg-white px-2 py-1 text-xs shadow-[0_1px_1px_0_rgb(15_23_42/0.02)]">
                  <span className="font-medium text-slate-700">
                    {schema?.label ?? cond.field}
                  </span>
                  <span className="rounded bg-slate-100 px-1 py-0.5 text-[11px] text-slate-500">
                    {CONDITION_OPERATOR_LABELS[cond.operator] ?? cond.operator}
                  </span>
                  <span className="font-mono text-[11px] font-medium tabular-nums text-[#1664FF]">
                    {formatConditionValue(cond, schema)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
