import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { SimpleTooltip } from '@/components/ui';
import type { BulkActionItem } from './types';

export interface BulkActionBarProps<TData> {
  selectedRows: TData[];
  actions: BulkActionItem<TData>[];
  onClearSelection: () => void;
  className?: string;
}

export function BulkActionBar<TData>({
  selectedRows,
  actions,
  onClearSelection,
  className,
}: BulkActionBarProps<TData>) {
  if (selectedRows.length === 0 || actions.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="批量操作栏"
      className={cn(
        'oms-bulkbar-enter fixed bottom-5 left-1/2 z-[var(--z-bulkbar)] -translate-x-1/2',
        'flex max-w-[calc(100vw-32px)] items-center gap-2.5 rounded-full border border-[#2C3444]',
        'bg-[#1D2129]/95 px-4 py-2 text-white shadow-[var(--shadow-floating)] backdrop-blur-md',
        className,
      )}
    >
      {/* 已选计数 */}
      <div className="flex shrink-0 items-center gap-2 pr-1">
        <span className="inline-flex size-2 rounded-full bg-[#4C8BFF]" aria-hidden="true" />
        <span className="text-xs text-[#C9CDD4] whitespace-nowrap">
          已选{' '}
          <strong className="font-semibold tabular-nums text-white">
            {formatNumber(selectedRows.length)}
          </strong>{' '}
          项
        </span>
      </div>

      <span className="h-4 w-px shrink-0 bg-white/15" aria-hidden="true" />

      {/* 批量动作按钮 */}
      <div className="flex items-center gap-1.5 overflow-x-auto">
        {actions.map((action) => {
          const isDisabled = action.disabled ? action.disabled(selectedRows) : false;
          const resolvedReason =
            typeof action.disabledReason === 'function'
              ? action.disabledReason(selectedRows)
              : action.disabledReason;

          const variantClass =
            action.variant === 'primary'
              ? 'bg-[#1664FF] text-white hover:bg-[#0E52DB] border-transparent'
              : action.variant === 'danger'
                ? 'bg-[#F53F3F] text-white hover:bg-[#CB2634] border-transparent'
                : 'bg-white/10 text-white hover:bg-white/18 border-white/10';

          const buttonEl = (
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => action.onClick(selectedRows, onClearSelection)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors whitespace-nowrap',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4C8BFF]',
                isDisabled
                  ? 'cursor-not-allowed border-white/10 bg-white/5 text-white/40 opacity-60'
                  : variantClass,
              )}
            >
              {action.icon && (
                <span className="inline-flex shrink-0 [&_svg]:size-3.5" aria-hidden="true">
                  {action.icon}
                </span>
              )}
              <span>{action.label}</span>
            </button>
          );

          if (isDisabled && resolvedReason) {
            return (
              <SimpleTooltip key={action.key} content={resolvedReason} side="top">
                <span className="inline-flex shrink-0">{buttonEl}</span>
              </SimpleTooltip>
            );
          }

          return <span key={action.key} className="inline-flex shrink-0">{buttonEl}</span>;
        })}
      </div>

      <span className="h-4 w-px shrink-0 bg-white/15" aria-hidden="true" />

      {/* 清空勾选 */}
      <button
        type="button"
        onClick={onClearSelection}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs text-[#C9CDD4] transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
      >
        <X className="size-3.5" />
        <span>清空</span>
      </button>
    </div>
  );
}
