import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';

export type TableMoneyTone = 'default' | 'secondary' | 'muted' | 'link' | 'danger';
export type TableMoneySubTone = 'muted' | 'secondary' | 'danger';

export interface TableMoneyCellProps {
  /** 整数分金额（传入后自动走 formatCents 格式化） */
  cents?: number | null;
  /** 自定义已格式化展示文本（与 cents 二选一，如百分比、件数等） */
  value?: ReactNode;
  /** formatCents 选项 */
  withSymbol?: boolean;
  showPlus?: boolean;
  /** 可选次行注释（锁死 11.5px，如毛利/余量/含税额） */
  sub?: ReactNode;
  /** 仅违例/破价/阻断态允许 danger (#CB2634) */
  tone?: TableMoneyTone;
  subTone?: TableMoneySubTone;
  /** 划线原价/吊牌价 */
  strikethrough?: boolean;
  /** 对齐方式（默认 right） */
  align?: 'right' | 'left';
  className?: string;
}

const VALUE_TONE_CLASS: Record<TableMoneyTone, string> = {
  default: 'font-medium text-[#1D2129]',
  secondary: 'font-normal text-[#4E5969]',
  muted: 'font-normal text-[#86909C]',
  link: 'font-medium text-[#1664FF]',
  danger: 'font-medium text-[#CB2634]',
};

const SUB_TONE_CLASS: Record<TableMoneySubTone, string> = {
  muted: 'text-[#86909C]',
  secondary: 'text-[#4E5969]',
  danger: 'font-medium text-[#CB2634]',
};

/**
 * 标准表格金额与数值单元格原语：
 * - 锁死右对齐 tabular-nums，主行 12.5px + 次行 11.5px
 * - 严控中性色体系，仅违例/破价/异常态标红 (#CB2634)
 */
export function TableMoneyCell({
  cents,
  value,
  withSymbol = true,
  showPlus = false,
  sub,
  tone = 'default',
  subTone = 'muted',
  strikethrough = false,
  align = 'right',
  className,
}: TableMoneyCellProps) {
  const displayValue =
    value !== undefined
      ? value
      : cents !== undefined && cents !== null
        ? formatCents(cents, { withSymbol, showPlus })
        : '-';

  return (
    <div
      className={cn(
        'tabular-nums whitespace-nowrap',
        align === 'right' ? 'text-right' : 'text-left',
        className,
      )}
    >
      <div
        className={cn(
          'text-[12.5px] leading-[18px]',
          VALUE_TONE_CLASS[tone],
          strikethrough && 'line-through font-normal text-[#86909C]',
        )}
      >
        {displayValue}
      </div>

      {sub !== undefined && sub !== null && sub !== '' && (
        <div className={cn('mt-0.5 text-[11.5px] leading-4', SUB_TONE_CLASS[subTone])}>
          {sub}
        </div>
      )}
    </div>
  );
}
