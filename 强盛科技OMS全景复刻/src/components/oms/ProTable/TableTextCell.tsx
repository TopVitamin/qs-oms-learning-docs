import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type TableTextTone = 'default' | 'secondary' | 'muted' | 'link' | 'danger';
export type TableSubTone = 'muted' | 'secondary' | 'danger' | 'link';

export interface TableTextCellProps {
  /** 主行文案（锁死 12.5px） */
  primary: ReactNode;
  /** 可选次行辅助文案（锁死 11.5px） */
  sub?: ReactNode;
  /** 主行语义色（严格 3 色 + 仅阻断态红） */
  tone?: TableTextTone;
  /** 次行语义色 */
  subTone?: TableSubTone;
  /** 是否使用 font-medium 强调（推荐仅用于单号或核心名称） */
  strong?: boolean;
  /** 是否等宽对齐（单号/编码/时间） */
  mono?: boolean;
  /** 是否截断单行省略 */
  truncate?: boolean;
  /** 原生 title 提示（默认 primary 为 string 时自动补齐） */
  title?: string;
  /** 点击主行文本（自动切换为 #1664FF 可点击链接并阻断行点击冒泡） */
  onClick?: () => void;
  className?: string;
}

const PRIMARY_TONE_CLASS: Record<TableTextTone, string> = {
  default: 'text-[#1D2129]',
  secondary: 'text-[#4E5969]',
  muted: 'text-[#86909C]',
  link: 'text-[#1664FF]',
  danger: 'text-[#CB2634]',
};

const SUB_TONE_CLASS: Record<TableSubTone, string> = {
  muted: 'text-[#86909C]',
  secondary: 'text-[#4E5969]',
  danger: 'font-medium text-[#CB2634]',
  link: 'text-[#1664FF]',
};

/**
 * 标准表格文本单元格原语：
 * - 锁死主行 text-[12.5px] #1D2129（或可点击 #1664FF）+ 次行 text-[11.5px] #86909C
 * - 杜绝单行内混用多档字号与彩虹色彩
 */
export function TableTextCell({
  primary,
  sub,
  tone,
  subTone = 'muted',
  strong,
  mono = false,
  truncate = true,
  title,
  onClick,
  className,
}: TableTextCellProps) {
  const resolvedTone: TableTextTone = tone ?? (onClick ? 'link' : 'default');
  const resolvedStrong = strong ?? Boolean(onClick || resolvedTone === 'danger');
  const resolvedTitle =
    title ?? (typeof primary === 'string' && truncate ? primary : undefined);

  const primaryClass = cn(
    'text-[12.5px] leading-[18px]',
    resolvedStrong ? 'font-medium' : 'font-normal',
    mono && 'tabular-nums',
    truncate && 'block truncate',
    PRIMARY_TONE_CLASS[resolvedTone],
  );

  return (
    <div className={cn('min-w-0', className)} title={resolvedTitle}>
      {onClick ? (
        <button
          type="button"
          data-stop-row-click="true"
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
          className={cn(
            primaryClass,
            'max-w-full text-left hover:underline focus-visible:outline-2 focus-visible:outline-[#1664FF]/50',
          )}
        >
          {primary}
        </button>
      ) : (
        <div className={primaryClass}>{primary}</div>
      )}

      {sub !== undefined && sub !== null && sub !== '' && (
        <div
          className={cn(
            'mt-0.5 text-[11.5px] leading-4',
            mono && 'tabular-nums',
            truncate && 'truncate',
            SUB_TONE_CLASS[subTone],
          )}
        >
          {sub}
        </div>
      )}
    </div>
  );
}
