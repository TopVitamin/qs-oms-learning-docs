import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import type { StatusTabItem } from './types';

export interface StatusTabsProps {
  items: StatusTabItem[];
  activeKey?: string;
  onChange?: (tabKey: string) => void;
  rightSlot?: ReactNode;
  className?: string;
}

/**
 * 现代企业中台状态分组页签条（置于数据主卡顶部）
 * 干净文字 + 轻盈计数 + 选中态圆角品牌蓝底条，支持左右方向键/Home/End 键盘导航
 */
export function StatusTabs({
  items,
  activeKey,
  onChange,
  rightSlot,
  className,
}: StatusTabsProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  if (!items.length) return null;

  const resolvedActive = activeKey ?? items[0]?.key;

  const focusAndSelect = (idx: number) => {
    const target = items[idx];
    if (!target) return;
    onChange?.(target.key);
    tabRefs.current[idx]?.focus();
  };

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4 border-b border-[var(--oms-border-default)] bg-white px-5',
        className,
      )}
    >
      <div
        role="tablist"
        aria-label="单据状态分组"
        className="flex min-w-0 flex-1 items-center gap-6 overflow-x-auto"
      >
        {items.map((tab, idx) => {
          const isActive = tab.key === resolvedActive;

          return (
            <button
              key={tab.key}
              ref={(node) => {
                tabRefs.current[idx] = node;
              }}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              onClick={() => onChange?.(tab.key)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  focusAndSelect((idx + 1) % items.length);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  focusAndSelect((idx - 1 + items.length) % items.length);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  focusAndSelect(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  focusAndSelect(items.length - 1);
                }
              }}
              className={cn(
                'relative inline-flex h-[46px] shrink-0 items-center gap-1.5 text-[13px] whitespace-nowrap transition-colors',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--oms-brand)]/50',
                isActive
                  ? 'font-semibold text-[var(--oms-brand)]'
                  : 'font-normal text-[#4E5969] hover:text-[#1D2129]',
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  'tabular-nums text-[11.5px] font-medium',
                  isActive ? 'text-[var(--oms-brand)]' : 'text-[#86909C]',
                )}
              >
                {formatNumber(tab.count)}
              </span>
              {isActive && (
                <span
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--oms-brand)]"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {rightSlot && (
        <div className="flex shrink-0 items-center gap-2 py-1.5">{rightSlot}</div>
      )}
    </div>
  );
}
