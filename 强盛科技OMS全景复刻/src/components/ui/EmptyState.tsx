import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: ReactNode;
  title?: string;
  description?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title = '暂无符合条件的数据',
  description = '可尝试调整筛选条件、清空关键词，或使用顶栏业务演练模拟器生成演示单据。',
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'py-10 px-4' : 'py-16 px-6',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-full bg-[#F2F4F8] text-[#86909C]',
          compact ? 'size-10 [&_svg]:size-4' : 'size-12 [&_svg]:size-5',
        )}
        aria-hidden="true"
      >
        {icon ?? <Inbox />}
      </div>
      <h4
        className={cn(
          'font-semibold text-[#1D2129]',
          compact ? 'mt-3 text-[13px]' : 'mt-4 text-sm',
        )}
      >
        {title}
      </h4>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-5 text-[#86909C]">
          {description}
        </p>
      )}
      {(action || actionLabel || secondaryActionLabel) && (
        <div className="mt-4 flex items-center justify-center gap-2">
          {action ?? (
            <>
              {secondaryActionLabel && onSecondaryAction && (
                <Button variant="secondary" size="sm" onClick={onSecondaryAction}>
                  {secondaryActionLabel}
                </Button>
              )}
              {actionLabel && onAction && (
                <Button variant="primary" size="sm" onClick={onAction}>
                  {actionLabel}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
