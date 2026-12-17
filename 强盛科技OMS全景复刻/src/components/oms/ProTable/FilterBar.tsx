import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  Button,
  Checkbox,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import type {
  DateRangeValue,
  FilterFieldConfig,
  NumberRangeValue,
} from './types';

const ALL_SENTINEL = '__OMS_FILTER_ALL__';

export interface FilterBarProps {
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  showSearch?: boolean;
  filterFields?: FilterFieldConfig[];
  filterValues?: Record<string, unknown>;
  onFilterChange?: (next: Record<string, unknown>) => void;
  onResetFilters?: () => void;
  className?: string;
}

function isFilterValueActive(val: unknown): boolean {
  if (val === undefined || val === null || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'object') {
    const record = val as Record<string, unknown>;
    return Object.values(record).some(
      (v) => v !== undefined && v !== null && String(v).trim() !== '',
    );
  }
  return true;
}

function formatFilterChipValue(field: FilterFieldConfig, val: unknown): string {
  if (field.type === 'select' && typeof val === 'string') {
    return field.options?.find((o) => o.value === val)?.label ?? val;
  }
  if (field.type === 'multi-select' && Array.isArray(val)) {
    const labels = val.map(
      (item) => field.options?.find((o) => o.value === String(item))?.label ?? String(item),
    );
    if (labels.length <= 2) return labels.join('、');
    return `${labels.slice(0, 2).join('、')} +${labels.length - 2}`;
  }
  if (field.type === 'date-range' && val && typeof val === 'object') {
    const { from, to } = val as DateRangeValue;
    if (from && to) return `${from} ~ ${to}`;
    if (from) return `>= ${from}`;
    if (to) return `<= ${to}`;
  }
  if (field.type === 'number-range' && val && typeof val === 'object') {
    const { min, max } = val as NumberRangeValue;
    const hasMin = min !== undefined && String(min).trim() !== '';
    const hasMax = max !== undefined && String(max).trim() !== '';
    if (hasMin && hasMax) return `${min} ~ ${max}`;
    if (hasMin) return `>= ${min}`;
    if (hasMax) return `<= ${max}`;
  }
  return String(val ?? '');
}

interface FilterControlProps {
  field: FilterFieldConfig;
  value: unknown;
  onChange: (nextValue: unknown) => void;
}

function FilterControl({ field, value, onChange }: FilterControlProps) {
  if (field.type === 'select') {
    const strVal = typeof value === 'string' && value.length > 0 ? value : ALL_SENTINEL;
    const isAll = strVal === ALL_SENTINEL;
    return (
      <Select
        value={strVal}
        onValueChange={(next) => onChange(next === ALL_SENTINEL ? undefined : next)}
      >
        <SelectTrigger
          size="sm"
          className={cn(
            'w-full',
            isAll
              ? 'text-[#86909C]'
              : 'border-[#BFD5FF] bg-[#F7FAFF] font-medium text-[#1D2129]',
          )}
        >
          <SelectValue placeholder="全部" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_SENTINEL}>全部</SelectItem>
          {(field.options ?? [])
            .filter((opt) => opt.value !== '')
            .map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                <span className="inline-flex w-full items-center justify-between gap-2">
                  <span>{opt.label}</span>
                  {opt.badge !== undefined && (
                    <span className="ml-2 text-[11px] tabular-nums text-[#86909C]">
                      ({opt.badge})
                    </span>
                  )}
                </span>
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    );
  }

  if (field.type === 'multi-select') {
    const selected = Array.isArray(value) ? value.map(String) : [];
    const options = field.options ?? [];

    const toggleVal = (optVal: string) => {
      const next = selected.includes(optVal)
        ? selected.filter((v) => v !== optVal)
        : [...selected, optVal];
      onChange(next.length > 0 ? next : undefined);
    };

    const summaryLabel =
      selected.length === 0
        ? field.placeholder ?? '请选择'
        : selected.length === 1
          ? options.find((o) => o.value === selected[0])?.label ?? selected[0]
          : `已选 ${selected.length} 项`;

    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex h-8 w-full items-center justify-between gap-1.5 rounded-md border bg-white px-2.5 text-xs transition-all duration-150',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1664FF]/15',
              selected.length > 0
                ? 'border-[#1664FF] bg-[#F5F9FF] font-medium text-[#1664FF]'
                : 'border-[#DCE1EA] text-[#86909C] hover:border-[#B6C5DC]',
            )}
          >
            <span className="truncate">{summaryLabel}</span>
            <ChevronDown className="size-3.5 shrink-0 text-[#86909C]" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-56 p-2">
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <span className="text-[11px] font-medium text-[#4E5969]">
              {field.label}（多选）
            </span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => onChange(undefined)}
                className="text-[11px] text-[#1664FF] hover:underline"
              >
                清空
              </button>
            )}
          </div>
          <div className="max-h-52 space-y-0.5 overflow-y-auto">
            {options.map((opt) => {
              const checked = selected.includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[5px] px-2 py-1.5 text-xs text-[#1D2129] transition-colors hover:bg-[#F2F5FA]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleVal(opt.value)}
                    />
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {opt.badge !== undefined && (
                    <span className="shrink-0 text-[11px] tabular-nums text-[#86909C]">
                      {opt.badge}
                    </span>
                  )}
                </label>
              );
            })}
            {options.length === 0 && (
              <div className="py-3 text-center text-xs text-[#86909C]">暂无可选项</div>
            )}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  if (field.type === 'date-range') {
    const range = (value && typeof value === 'object' ? value : {}) as DateRangeValue;
    const updateRange = (patch: Partial<DateRangeValue>) => {
      const next = { ...range, ...patch };
      if (!next.from && !next.to) {
        onChange(undefined);
      } else {
        onChange(next);
      }
    };
    return (
      <div className="flex items-center gap-1.5">
        <Input
          type="date"
          inputSize="sm"
          aria-label={`${field.label}起始日期`}
          value={range.from ?? ''}
          onChange={(e) => updateRange({ from: e.target.value || undefined })}
          className="px-2 text-[11.5px]"
        />
        <span className="shrink-0 text-[#C9D2DF]">-</span>
        <Input
          type="date"
          inputSize="sm"
          aria-label={`${field.label}结束日期`}
          value={range.to ?? ''}
          onChange={(e) => updateRange({ to: e.target.value || undefined })}
          className="px-2 text-[11.5px]"
        />
      </div>
    );
  }

  if (field.type === 'number-range') {
    const range = (value && typeof value === 'object' ? value : {}) as NumberRangeValue;
    const updateRange = (patch: Partial<NumberRangeValue>) => {
      const next = { ...range, ...patch };
      const hasMin = next.min !== undefined && String(next.min).trim() !== '';
      const hasMax = next.max !== undefined && String(next.max).trim() !== '';
      onChange(!hasMin && !hasMax ? undefined : next);
    };
    return (
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          inputSize="sm"
          placeholder="最小"
          aria-label={`${field.label}最小值`}
          value={range.min ?? ''}
          onChange={(e) =>
            updateRange({ min: e.target.value === '' ? undefined : e.target.value })
          }
          className="text-right tabular-nums"
        />
        <span className="shrink-0 text-[#C9D2DF]">~</span>
        <Input
          type="number"
          inputSize="sm"
          placeholder="最大"
          aria-label={`${field.label}最大值`}
          value={range.max ?? ''}
          onChange={(e) =>
            updateRange({ max: e.target.value === '' ? undefined : e.target.value })
          }
          className="text-right tabular-nums"
        />
      </div>
    );
  }

  const strVal = typeof value === 'string' ? value : '';
  return (
    <Input
      inputSize="sm"
      clearable
      value={strVal}
      placeholder={field.placeholder ?? '请输入'}
      onChange={(e) => onChange(e.target.value || undefined)}
      onClear={() => onChange(undefined)}
    />
  );
}

/**
 * 现代一线B端标准等宽网格筛选卡（Arco / Ant Design Pro QueryFilter 范式）：
 * - 左侧严格等宽网格（1440px 3列 / 1920px 4列），搜索框与全部筛选项共享统一标签宽度与列宽，跨行严丝合缝对齐
 * - 收起态始终严控单行满排；展开态所有行上下像素对齐
 * - 右侧独立动作区（竖向微灰分隔线 + 重置/展开收起），永不折行漂浮或横向跳动
 */
export function FilterBar({
  searchPlaceholder = '单号/编码/手机号（支持空格或逗号批量粘贴）',
  searchValue = '',
  onSearchChange,
  showSearch = true,
  filterFields = [],
  filterValues = {},
  onFilterChange,
  onResetFilters,
  className,
}: FilterBarProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [isWideScreen, setIsWideScreen] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1536px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1536px)');
    const onChange = (e: MediaQueryListEvent) => setIsWideScreen(e.matches);
    setIsWideScreen(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const rowColumns = isWideScreen ? 4 : 3;
  const firstRowFieldCap = showSearch ? rowColumns - 1 : rowColumns;

  const { visibleFields, hiddenFieldsCount } = useMemo(() => {
    const nonAdv = filterFields.filter((f) => !f.advanced);
    const explicitAdv = filterFields.filter((f) => f.advanced);
    const ordered = [...nonAdv, ...explicitAdv];
    const hiddenCount = Math.max(0, ordered.length - firstRowFieldCap);
    return {
      visibleFields: advancedOpen ? ordered : ordered.slice(0, firstRowFieldCap),
      hiddenFieldsCount: hiddenCount,
    };
  }, [advancedOpen, filterFields, firstRowFieldCap]);

  const activeFilterEntries = useMemo(
    () =>
      filterFields
        .filter((f) => isFilterValueActive(filterValues[f.key]))
        .map((field) => ({
          field,
          display: formatFilterChipValue(field, filterValues[field.key]),
        })),
    [filterFields, filterValues],
  );

  if (!showSearch && filterFields.length === 0) return null;

  const hasAnyActiveFilter =
    Boolean(searchValue.trim()) || activeFilterEntries.length > 0;

  const updateField = (key: string, nextVal: unknown) => {
    const next = { ...filterValues };
    if (nextVal === undefined) {
      delete next[key];
    } else {
      next[key] = nextVal;
    }
    onFilterChange?.(next);
  };

  const handleReset = () => {
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    onSearchChange?.('');
    onFilterChange?.({});
  };

  const isSearchOnly = showSearch && filterFields.length === 0;

  return (
    <div
      className={cn(
        'rounded-lg border border-[#E8ECF2] bg-white px-5 py-3.5 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {isSearchOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 max-w-[420px] items-center gap-2.5">
            <label
              htmlFor="oms-filter-keyword"
              className="w-[56px] shrink-0 text-right text-xs text-[#4E5969]"
            >
              综合搜索
            </label>
            <div className="min-w-0 flex-1">
              <Input
                id="oms-filter-keyword"
                inputSize="sm"
                clearable
                leftIcon={<Search className="size-3.5" />}
                value={searchValue}
                placeholder={searchPlaceholder}
                onChange={(e) => onSearchChange?.(e.target.value)}
                onClear={() => onSearchChange?.('')}
              />
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleReset}
            disabled={!hasAnyActiveFilter}
            className="text-[#4E5969]"
          >
            <RotateCcw className="size-3.5" />
            <span>重置</span>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-5">
          {/* 左侧严格等宽网格：每列统一 70px 标签宽与 32px 控件高度，跨行严丝合缝对齐 */}
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {showSearch && (
              <div className="flex min-w-0 items-center gap-2.5">
                <label
                  htmlFor="oms-filter-keyword"
                  className="w-[70px] shrink-0 truncate text-right text-xs text-[#4E5969]"
                >
                  综合搜索
                </label>
                <div className="min-w-0 flex-1">
                  <Input
                    id="oms-filter-keyword"
                    inputSize="sm"
                    clearable
                    leftIcon={<Search className="size-3.5" />}
                    value={searchValue}
                    placeholder={searchPlaceholder}
                    onChange={(e) => onSearchChange?.(e.target.value)}
                    onClear={() => onSearchChange?.('')}
                  />
                </div>
              </div>
            )}

            {visibleFields.map((field) => (
              <div key={field.key} className="flex min-w-0 items-center gap-2.5">
                <label
                  title={field.label}
                  className="w-[70px] shrink-0 truncate text-right text-xs text-[#4E5969]"
                >
                  {field.label}
                </label>
                <div className="min-w-0 flex-1">
                  <FilterControl
                    field={field}
                    value={filterValues[field.key]}
                    onChange={(val) => updateField(field.key, val)}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* 右侧固定锚点动作区：竖向微灰分隔线，展开/收起时横向位置零漂移 */}
          <div className="flex shrink-0 items-end justify-end gap-2 border-t border-[#F0F2F6] pt-2.5 lg:border-l lg:border-t-0 lg:border-[#EBEEF5] lg:pl-4 lg:pt-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleReset}
              className="text-[#4E5969]"
            >
              <RotateCcw className="size-3.5" />
              <span>重置</span>
            </Button>

            {hiddenFieldsCount > 0 && (
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
              >
                <span>{advancedOpen ? '收起' : `展开(${hiddenFieldsCount})`}</span>
                {advancedOpen ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 仅在存在激活筛选条件时渲染已选标签条 */}
      {activeFilterEntries.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#F0F2F6] pt-2.5">
          <span className="text-[11px] text-[#6B7785]">已筛选:</span>
          {activeFilterEntries.map(({ field, display }) => (
            <span
              key={field.key}
              className="inline-flex items-center gap-1 rounded-[4px] bg-[#EEF4FF] px-2 py-0.5 text-[11px] leading-4 text-[#1664FF]"
            >
              <span>{field.label}:</span>
              <span className="max-w-[140px] truncate font-medium">{display}</span>
              <button
                type="button"
                aria-label={`移除筛选条件 ${field.label}`}
                onClick={() => updateField(field.key, undefined)}
                className="inline-flex size-3.5 items-center justify-center rounded text-[#1664FF]/80 hover:bg-[#DCE8FF] hover:text-[#0E52DB]"
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
