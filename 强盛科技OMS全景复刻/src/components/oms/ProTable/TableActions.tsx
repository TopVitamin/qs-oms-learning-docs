import type { ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SimpleTooltip,
} from '@/components/ui';

export type TableActionTone = 'primary' | 'secondary' | 'danger';

export interface TableActionItem {
  key: string;
  label: string;
  onClick: () => void;
  /** primary: #1664FF 主操作; secondary: #4E5969 次操作; danger: #CB2634 危险/阻断重推 */
  tone?: TableActionTone;
  icon?: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
  hidden?: boolean;
}

export interface TableActionsProps {
  items: TableActionItem[];
  /** 最多直出项数（默认 2 项直出，第 3 项起自动收口至「更多」菜单） */
  maxVisible?: number;
  className?: string;
}

const LINK_TONE_CLASS: Record<TableActionTone, string> = {
  primary: 'font-medium text-[#1664FF] hover:bg-[#EEF4FF] hover:text-[#0E52DB]',
  secondary: 'font-normal text-[#4E5969] hover:bg-[#F2F4F8] hover:text-[#1664FF]',
  danger: 'font-medium text-[#CB2634] hover:bg-[#FFF2F0] hover:text-[#A1151E]',
};

/**
 * 标准表格左对齐轻量操作组原语：
 * - 永远左对齐（justify-start），保证各行操作按钮垂直成列
 * - 采用克制文本链接样式（12.5px），最多直出 2 项，超出自动收口至「更多」下拉菜单
 */
export function TableActions({
  items,
  maxVisible = 2,
  className,
}: TableActionsProps) {
  const activeItems = items.filter((item) => !item.hidden);
  if (activeItems.length === 0) {
    return <span className="text-[12.5px] text-[#86909C]">-</span>;
  }

  const visibleItems = activeItems.slice(0, maxVisible);
  const overflowItems = activeItems.slice(maxVisible);

  return (
    <div
      data-stop-row-click="true"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'inline-flex items-center justify-start gap-2 whitespace-nowrap',
        className,
      )}
    >
      {visibleItems.map((item) => {
        const tone = item.tone ?? 'primary';
        const btn = (
          <button
            key={item.key}
            type="button"
            disabled={item.disabled}
            onClick={(e) => {
              e.stopPropagation();
              if (!item.disabled) item.onClick();
            }}
            className={cn(
              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12.5px] leading-[18px] transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
              'disabled:pointer-events-none disabled:opacity-45',
              LINK_TONE_CLASS[tone],
            )}
          >
            {item.label}
          </button>
        );

        if (item.disabled && item.disabledReason) {
          return (
            <SimpleTooltip key={item.key} content={item.disabledReason}>
              <span className="inline-flex">{btn}</span>
            </SimpleTooltip>
          );
        }
        return btn;
      })}

      {overflowItems.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="更多操作"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex size-6 items-center justify-center rounded text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF] focus-visible:outline-2 focus-visible:outline-[#1664FF]/50"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[136px]">
            {overflowItems.map((item) => (
              <DropdownMenuItem
                key={item.key}
                disabled={item.disabled}
                danger={item.tone === 'danger'}
                onSelect={() => {
                  if (!item.disabled) item.onClick();
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
