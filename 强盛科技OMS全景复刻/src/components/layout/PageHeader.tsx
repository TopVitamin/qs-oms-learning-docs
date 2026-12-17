import type { ReactNode } from 'react';
import { ArrowLeft, HelpCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { SimpleTooltip } from '@/components/ui';

export interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  badge?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  backLink?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}

/**
 * 现代企业中台无框通透页头：
 * - 无操作/返回/元信息时仅保留语义 h1，把全部首屏空间留给业务内容
 * - 有操作区时直接平铺在画布顶部，去除多余外框盒，提升页面呼吸感
 */
export function PageHeader({
  title,
  subtitle,
  badge,
  meta,
  actions,
  backLink,
  className,
}: PageHeaderProps) {
  const hasVisibleBar = Boolean(actions || backLink || meta || badge || subtitle);

  if (!hasVisibleBar) {
    return <h1 className="sr-only">{title}</h1>;
  }

  return (
    <div
      className={cn(
        'mb-3.5 flex flex-wrap items-center justify-between gap-3 px-0.5',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        {backLink && (
          <button
            type="button"
            onClick={backLink.onClick}
            className="inline-flex h-[30px] items-center gap-1 rounded-md border border-[var(--oms-border-strong)] bg-white px-2.5 text-xs font-medium text-[#4E5969] transition-colors hover:border-[#BFD5FF] hover:text-[var(--oms-brand)]"
          >
            <ArrowLeft className="size-3.5" />
            <span>{backLink.label}</span>
          </button>
        )}
        <h1 className="text-[16px] leading-6 font-semibold tracking-[-0.01em] text-[#1D2129]">
          {title}
        </h1>
        {badge}
        {subtitle && (
          <SimpleTooltip
            content={
              <div className="max-w-xs text-xs leading-5">{subtitle}</div>
            }
          >
            <button
              type="button"
              className="inline-flex size-5 items-center justify-center rounded-full text-[#6B7785] transition-colors hover:bg-[#EEF4FF] hover:text-[var(--oms-brand)] focus-visible:outline-2 focus-visible:outline-[var(--oms-brand)]"
              aria-label="查看页面业务规则说明"
            >
              <HelpCircle className="size-3.5" />
            </button>
          </SimpleTooltip>
        )}
        {meta && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7785]">
            {meta}
          </div>
        )}
      </div>

      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}
