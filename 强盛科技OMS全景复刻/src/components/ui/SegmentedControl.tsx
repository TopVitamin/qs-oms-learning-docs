import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  badge?: number | string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** sm=32px（与标准表单/工具栏按钮完全等高），xs=28px（紧凑卡片内图表切换） */
  size?: 'xs' | 'sm';
  ariaLabel?: string;
  className?: string;
}

/**
 * 现代一线B端统一分段视图切换器（Arco / 飞书 / Linear 范式）：
 * - 柔灰底槽 + 纯白微投影悬浮滑块，不与主操作蓝按钮抢视觉焦点
 * - sm 严格 32px 高（内项 26px + 上下 3px 槽边距），与 Input / Select / Button 像素级齐平
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = 'sm',
  ariaLabel = '视图切换',
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-[7px] bg-[#F2F3F5] p-[3px] select-none',
        size === 'sm' ? 'h-8' : 'h-7',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            onClick={() => {
              if (!opt.disabled && opt.value !== value) {
                onChange(opt.value);
              }
            }}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] transition-all duration-150',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
              'disabled:pointer-events-none disabled:opacity-45',
              size === 'sm'
                ? 'h-[26px] px-2.5 text-xs [&_svg]:size-3.5'
                : 'h-[22px] px-2 text-[11.5px] [&_svg]:size-3',
              active
                ? 'bg-white font-medium text-[#1D2129] shadow-[0_1px_3px_rgb(15_23_42/0.08),0_0.5px_1px_rgb(15_23_42/0.04)]'
                : 'font-normal text-[#4E5969] hover:text-[#1D2129]',
            )}
          >
            {opt.icon && (
              <span
                className={cn(
                  'inline-flex items-center',
                  active ? 'text-[#1664FF]' : 'text-[#86909C]',
                )}
                aria-hidden="true"
              >
                {opt.icon}
              </span>
            )}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={cn(
                  'tabular-nums text-[11px]',
                  active ? 'text-[#1664FF]' : 'text-[#86909C]',
                )}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
