import type { HTMLAttributes, ReactNode } from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { StatusTone } from '@/types';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const CARD_PADDING_CLASS: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  className,
  hoverable = false,
  padding = 'none',
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]',
        hoverable && 'transition-all duration-150 hover:border-[#CFD8E6] hover:shadow-[0_4px_12px_-2px_rgb(15_23_42/0.06)]',
        CARD_PADDING_CLASS[padding],
        className,
      )}
      {...props}
    />
  );
}

export interface CardHeaderProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode;
  description?: ReactNode;
  extra?: ReactNode;
  bordered?: boolean;
}

export function CardHeader({
  title,
  description,
  extra,
  bordered = false,
  className,
  children,
  ...props
}: CardHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 px-5 py-3.5',
        bordered && 'border-b border-[#F0F2F6]',
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <div className="min-w-0">
            {title && (
              <h3 className="text-[14.5px] leading-5 font-semibold tracking-[-0.01em] text-[#1D2129] truncate">
                {title}
              </h3>
            )}
            {description && (
              <p className="mt-0.5 text-xs leading-4 text-[#86909C]">
                {description}
              </p>
            )}
          </div>
          {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
        </>
      )}
    </div>
  );
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn('text-[14.5px] leading-5 font-semibold tracking-[-0.01em] text-[#1D2129]', className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs leading-4 text-[#86909C]', className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 pb-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 border-t border-[#F0F2F6] px-5 py-3',
        className,
      )}
      {...props}
    />
  );
}

export interface KpiTrend {
  value: string;
  direction: 'up' | 'down' | 'flat';
  positiveIsGood?: boolean;
}

export interface KpiCardProps {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  trend?: KpiTrend;
  icon?: ReactNode;
  tone?: StatusTone;
  badge?: ReactNode;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * 现代企业级轻盈统计指标卡（层次清爽、数值突出、克制边线）
 */
export function KpiCard({
  label,
  value,
  subtext,
  trend,
  badge,
  active = false,
  onClick,
  className,
}: KpiCardProps) {
  const isPositive =
    trend &&
    (trend.direction === 'flat'
      ? null
      : (trend.direction === 'up') === (trend.positiveIsGood ?? true));

  const trendClass =
    isPositive === null
      ? 'text-[#86909C]'
      : isPositive
        ? 'text-[#00B42A]'
        : 'text-[#F53F3F]';

  const clickable = Boolean(onClick);

  return (
    <div
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={cn(
        'rounded-lg border bg-white px-4 py-3 shadow-[var(--shadow-card)] transition-all duration-150',
        active
          ? 'border-[#1664FF] bg-[#F5F9FF] ring-1 ring-[#1664FF]/15'
          : 'border-[#E8ECF2]',
        clickable &&
          'cursor-pointer hover:border-[#BFD5FF] hover:bg-[#FAFBFD] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#4E5969] truncate">{label}</span>
        {badge && <span className="shrink-0">{badge}</span>}
      </div>

      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <div className="text-[20px] leading-7 font-semibold tabular-nums tracking-tight text-[#1D2129]">
          {value}
        </div>
        {trend && (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums',
              trendClass,
            )}
          >
            {trend.direction === 'up' && <TrendingUp className="size-3" />}
            {trend.direction === 'down' && <TrendingDown className="size-3" />}
            {trend.direction === 'flat' && <Minus className="size-3" />}
            {trend.value}
          </span>
        )}
      </div>

      {subtext && (
        <div className="mt-1 text-[11px] leading-4 text-[#86909C] truncate">
          {subtext}
        </div>
      )}
    </div>
  );
}
