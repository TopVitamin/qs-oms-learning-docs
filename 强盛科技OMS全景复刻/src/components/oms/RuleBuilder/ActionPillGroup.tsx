import { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { StatusTone } from '@/types';
import {
  Button,
  Input,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@/components/ui';
import type { ActionSchema, ActionSchemaField } from './types';

export interface ActionPillGroupProps {
  action: Record<string, unknown>;
  actionSchemas: ActionSchema[];
  editable: boolean;
  onChange?: (nextAction: Record<string, unknown>) => void;
  /** 查看态点击胶囊内联微调并立即保存 */
  onQuickSave?: (nextAction: Record<string, unknown>) => void;
  /** 在表格单元格内嵌展示时隐藏重复的 THEN 头部 */
  hideHeader?: boolean;
  className?: string;
}

const PILL_TONE_BORDER: Record<StatusTone, string> = {
  neutral: 'border-[#E5E8EF] hover:border-[#CFD8E6]',
  info: 'border-[#DCE8FF] hover:border-[#93B8FF]',
  success: 'border-[#C6F0CE] hover:border-[#7BE188]',
  warning: 'border-[#FFE1B8] hover:border-[#FFBA66]',
  danger: 'border-[#FFD1C9] hover:border-[#FF968A]',
  special: 'border-[#DCE8FF] hover:border-[#93B8FF]',
};

const PILL_TONE_DOT: Record<StatusTone, string> = {
  neutral: 'bg-[#A9AEB8]',
  info: 'bg-[#1664FF]',
  success: 'bg-[#00B42A]',
  warning: 'bg-[#FF7D00]',
  danger: 'bg-[#F53F3F]',
  special: 'bg-[#1664FF]',
};

/** 支持顶层字段与点路径（如 gifts.0.qty）读写 */
function readActionPath(obj: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return obj[path];
  const parts = path.split('.');
  let curr: unknown = obj;
  for (const part of parts) {
    if (curr === null || curr === undefined) return undefined;
    if (Array.isArray(curr)) {
      const idx = Number(part);
      curr = Number.isInteger(idx) ? curr[idx] : undefined;
    } else if (typeof curr === 'object') {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return curr;
}

function writeActionPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> {
  if (!path.includes('.')) {
    return { ...obj, [path]: value };
  }
  const cloned =
    typeof structuredClone === 'function'
      ? structuredClone(obj)
      : (JSON.parse(JSON.stringify(obj)) as Record<string, unknown>);
  const parts = path.split('.');
  let curr: Record<string, unknown> | unknown[] = cloned;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    const nextIsIdx = /^\d+$/.test(parts[i + 1]);
    if (Array.isArray(curr)) {
      const idx = Number(key);
      if (curr[idx] === undefined || curr[idx] === null || typeof curr[idx] !== 'object') {
        curr[idx] = nextIsIdx ? [] : {};
      }
      curr = curr[idx] as Record<string, unknown> | unknown[];
    } else {
      if (curr[key] === undefined || curr[key] === null || typeof curr[key] !== 'object') {
        curr[key] = nextIsIdx ? [] : {};
      }
      curr = curr[key] as Record<string, unknown> | unknown[];
    }
  }
  const lastKey = parts[parts.length - 1];
  if (Array.isArray(curr)) {
    curr[Number(lastKey)] = value;
  } else {
    curr[lastKey] = value;
  }
  return cloned;
}

function formatParamDisplay(field: ActionSchemaField, raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '未配置';
  if (field.type === 'boolean') return raw ? '已开启' : '关闭';
  if (field.type === 'select') {
    return field.options?.find((o) => o.value === String(raw))?.label ?? String(raw);
  }
  if (field.type === 'multi-select') {
    const arr = Array.isArray(raw) ? raw.map(String) : [String(raw)];
    if (arr.length === 0) return '无';
    return arr
      .map((v) => field.options?.find((o) => o.value === v)?.label ?? v)
      .join(' / ');
  }
  if (field.type === 'number') {
    return field.unit ? `${raw}${field.unit}` : String(raw);
  }
  if (Array.isArray(raw)) return raw.join(', ');
  return String(raw);
}

function CommaKeywordsInput({
  values,
  onChange,
}: {
  values: string[];
  onChange: (nextVal: string[]) => void;
}) {
  const joined = values.join(', ');
  const [rawText, setRawText] = useState(joined);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setRawText(joined);
    }
  }, [joined, isEditing]);

  const parseKeywords = (text: string) =>
    text
      .split(/[,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  return (
    <Input
      inputSize="sm"
      value={rawText}
      placeholder="逗号分隔多项..."
      onFocus={() => setIsEditing(true)}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setRawText(nextRaw);
        onChange(parseKeywords(nextRaw));
      }}
      onBlur={() => {
        setIsEditing(false);
        const parsed = parseKeywords(rawText);
        onChange(parsed);
        setRawText(parsed.join(', '));
      }}
    />
  );
}

interface ParamFieldControlProps {
  field: ActionSchemaField;
  value: unknown;
  onChange: (nextVal: unknown) => void;
}

function ParamFieldControl({ field, value, onChange }: ParamFieldControlProps) {
  if (field.type === 'boolean') {
    return (
      <div className="flex h-8 items-center justify-between rounded-md border border-slate-200/90 bg-white px-2.5">
        <span className="text-xs text-slate-600">{value ? '已开启' : '已关闭'}</span>
        <Switch
          size="sm"
          checked={Boolean(value)}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    );
  }

  if (field.type === 'select') {
    return (
      <Select
        value={String(value ?? '')}
        onValueChange={(val) => onChange(val)}
      >
        <SelectTrigger size="sm">
          <SelectValue placeholder={`选择${field.label}`} />
        </SelectTrigger>
        <SelectContent>
          {(field.options ?? [])
            .filter((opt) => opt.value !== '')
            .map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  if (field.type === 'multi-select') {
    const selected = Array.isArray(value) ? value.map(String) : [];
    const options = field.options ?? [];

    if (options.length > 0) {
      return (
        <div className="flex flex-wrap gap-1 rounded-md border border-slate-200/90 bg-white p-1.5">
          {options.map((opt) => {
            const active = selected.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  const next = active
                    ? selected.filter((v) => v !== opt.value)
                    : [...selected, opt.value];
                  onChange(next);
                }}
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
      );
    }

    return (
      <CommaKeywordsInput
        values={selected}
        onChange={(next) => onChange(next)}
      />
    );
  }

  if (field.type === 'number') {
    return (
      <Input
        type="number"
        inputSize="sm"
        mono
        value={typeof value === 'number' || typeof value === 'string' ? value : ''}
        onChange={(e) =>
          onChange(e.target.value === '' ? 0 : Number(e.target.value))
        }
        rightSlot={
          field.unit ? (
            <span className="text-[11px] text-slate-400">{field.unit}</span>
          ) : undefined
        }
        className="text-right tabular-nums"
      />
    );
  }

  return (
    <Input
      inputSize="sm"
      value={String(value ?? '')}
      placeholder={`输入${field.label}`}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

interface QuickEditPillProps {
  schema: ActionSchema;
  action: Record<string, unknown>;
  onQuickSave?: (nextAction: Record<string, unknown>) => void;
}

function QuickEditPill({ schema, action, onQuickSave }: QuickEditPillProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>(action);
  const tone = schema.tone ?? 'info';

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraft(action);
    }
    setOpen(nextOpen);
  };

  const summaryParts = schema.paramFields.map((pf) => {
    const val = readActionPath(action, pf.key);
    return `${pf.label}: ${formatParamDisplay(pf, val)}`;
  });

  const summaryText = summaryParts.join(' · ');

  const pillButton = (
    <button
      type="button"
      disabled={!onQuickSave}
      title={summaryText ? `${schema.label} → ${summaryText}` : schema.label}
      className={cn(
        'group/pill inline-flex max-w-full items-center gap-1.5 rounded-md border bg-white px-2.5 py-1 text-left text-xs transition-all',
        PILL_TONE_BORDER[tone],
        onQuickSave && 'cursor-pointer hover:bg-[#FAFBFD]',
      )}
    >
      <span
        className={cn('size-1.5 shrink-0 rounded-full', PILL_TONE_DOT[tone])}
        aria-hidden="true"
      />
      <span className="shrink-0 font-medium text-[#1D2129]">{schema.label}</span>
      {summaryText && (
        <>
          <span className="shrink-0 text-[#C9D2DF]">→</span>
          <span className="max-w-[200px] truncate tabular-nums text-[#4E5969]">
            {summaryText}
          </span>
        </>
      )}
      {onQuickSave && (
        <SlidersHorizontal className="ml-auto size-3 shrink-0 text-[#86909C] transition-colors group-hover/pill:text-[#1664FF]" />
      )}
    </button>
  );

  if (!onQuickSave) return pillButton;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{pillButton}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3.5">
        <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-1.5">
            <span className={cn('size-2 rounded-full', PILL_TONE_DOT[tone])} />
            <span className="text-xs font-semibold text-slate-900">
              调整「{schema.label}」参数
            </span>
          </div>
          <span className="text-[11px] text-slate-400">即时热生效</span>
        </div>

        <div className="space-y-2.5">
          {schema.paramFields.map((pf) => (
            <div key={pf.key} className="space-y-1">
              <label className="text-[11px] font-medium text-slate-500">
                {pf.label}
              </label>
              <ParamFieldControl
                field={pf}
                value={readActionPath(draft, pf.key)}
                onChange={(val) => setDraft((prev) => writeActionPath(prev, pf.key, val))}
              />
            </div>
          ))}
        </div>

        <div className="mt-3.5 flex items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5">
          <PopoverClose asChild>
            <Button variant="ghost" size="xs">
              取消
            </Button>
          </PopoverClose>
          <Button
            variant="primary"
            size="xs"
            onClick={() => {
              onQuickSave(draft);
              setOpen(false);
            }}
          >
            应用并生效
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ActionPillGroup({
  action,
  actionSchemas,
  editable,
  onChange,
  onQuickSave,
  hideHeader = false,
  className,
}: ActionPillGroupProps) {
  const safeAction = action ?? {};

  return (
    <div
      className={cn(
        'rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-4',
        className,
      )}
    >
      {!hideHeader && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-5 items-center rounded bg-[#1664FF] px-1.5 font-mono text-[11px] font-semibold tracking-wider text-white">
              THEN
            </span>
            <span className="text-xs font-medium text-[#1D2129]">
              执行动作载荷
            </span>
          </div>
          {!editable && onQuickSave && actionSchemas.length > 0 && (
            <span className="text-[11px] text-[#1664FF]">
              点击胶囊可快捷调参
            </span>
          )}
        </div>
      )}

      {actionSchemas.length === 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(safeAction).map(([key, value]) => (
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded-md border border-[#BFD5FF] bg-white px-2 py-1 text-xs"
            >
              <span className="font-mono text-[11px] text-slate-500">{key}:</span>
              <span className="font-medium tabular-nums text-slate-800">
                {typeof value === 'object' ? JSON.stringify(value) : String(value)}
              </span>
            </span>
          ))}
        </div>
      ) : editable ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {actionSchemas.map((schema) => {
            const tone = schema.tone ?? 'info';
            return (
              <div
                key={schema.key}
                className={cn(
                  'rounded-lg border bg-white p-2.5 shadow-[0_1px_1px_0_rgb(15_23_42/0.02)]',
                  PILL_TONE_BORDER[tone],
                )}
              >
                <div className="mb-2 flex items-center gap-1.5">
                  <span className={cn('size-1.5 rounded-full', PILL_TONE_DOT[tone])} />
                  <span className="text-xs font-semibold text-slate-800">
                    {schema.label}
                  </span>
                </div>
                <div className="space-y-2">
                  {schema.paramFields.map((pf) => (
                    <div key={pf.key} className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-500">
                        {pf.label}
                      </label>
                      <ParamFieldControl
                        field={pf}
                        value={readActionPath(safeAction, pf.key)}
                        onChange={(val) =>
                          onChange?.(writeActionPath(safeAction, pf.key, val))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {actionSchemas.map((schema) => (
            <QuickEditPill
              key={schema.key}
              schema={schema}
              action={safeAction}
              onQuickSave={onQuickSave}
            />
          ))}
        </div>
      )}
    </div>
  );
}
