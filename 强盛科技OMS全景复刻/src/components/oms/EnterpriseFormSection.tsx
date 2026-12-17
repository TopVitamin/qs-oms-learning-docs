import { cloneElement, isValidElement, useId, useState, type ReactElement, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui';

export interface EnterpriseFormHeaderProps {
  title: string;
  subtitle?: ReactNode;
  badge?: ReactNode;
  onBack: () => void;
  backLabel?: string;
  extra?: ReactNode;
  anchors?: Array<{ id: string; label: string }>;
}

/**
 * 全宽企业级新建/编辑表单顶部栏（清爽通透结构 + 快速分段锚点导航）
 */
export function EnterpriseFormHeader({
  title,
  subtitle,
  badge,
  onBack,
  backLabel = '返回列表',
  extra,
  anchors,
}: EnterpriseFormHeaderProps) {
  const scrollToAnchor = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="rounded-lg border border-[#E8ECF2] bg-white px-5 py-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Button variant="secondary" size="xs" onClick={onBack}>
            <ArrowLeft className="size-3.5" />
            <span>{backLabel}</span>
          </Button>
          <span className="h-4 w-px bg-[#EBEEF5]" aria-hidden="true" />
          <h1 className="text-[16px] leading-6 font-semibold tracking-[-0.01em] text-[#1D2129]">
            {title}
          </h1>
          {badge}
        </div>
        {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
      </div>

      {subtitle && (
        <p className="mt-2 text-xs leading-5 text-[#86909C]">{subtitle}</p>
      )}

      {anchors && anchors.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#F0F2F6] pt-3 text-xs">
          <span className="mr-1 text-[#86909C]">快速定位</span>
          {anchors.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => scrollToAnchor(a.id)}
              className="rounded-md bg-[#F2F4F8] px-2.5 py-1 text-xs font-medium text-[#4E5969] transition-colors hover:bg-[#EEF4FF] hover:text-[#1664FF]"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface EnterpriseFormSectionProps {
  id?: string;
  title: string;
  description?: ReactNode;
  extra?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * 现代一线B端全宽折叠表单分区（纯白卡片 + 品牌竖条指示 + 充裕留白，去灰底硬框感）
 */
export function EnterpriseFormSection({
  id,
  title,
  description,
  extra,
  defaultOpen = true,
  children,
  className,
  bodyClassName,
}: EnterpriseFormSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      id={id}
      className={cn(
        'overflow-hidden rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className={cn(
          'flex items-center justify-between gap-3 bg-white px-5 py-3.5 select-none transition-colors hover:bg-[#FAFBFD]',
          open && 'border-b border-[#F0F2F6]',
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="h-3.5 w-[3px] rounded-full bg-[#1664FF]" aria-hidden="true" />
          <h2 className="text-[14px] font-semibold text-[#1D2129]">{title}</h2>
          {description && (
            <span className="text-xs text-[#86909C]">{description}</span>
          )}
          <span className="ml-0.5 inline-flex items-center text-[#86909C]">
            {open ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
          </span>
        </div>

        {extra && (
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="flex shrink-0 items-center gap-2"
          >
            {extra}
          </div>
        )}
      </div>

      {open && (
        <div className={cn('p-5', bodyClassName)}>
          {children}
        </div>
      )}
    </section>
  );
}

export interface EnterpriseFieldProps {
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  span?: 1 | 2 | 3 | 4;
  children: ReactNode;
  className?: string;
}

/**
 * 标准企业表单项（清晰字色层次 + 舒展上下间距）
 */
export function EnterpriseField({
  label,
  required = false,
  hint,
  error,
  span = 1,
  children,
  className,
}: EnterpriseFieldProps) {
  const autoId = useId();
  const helperId = error || hint ? `${autoId}-desc` : undefined;

  let control: ReactNode = children;
  let resolvedId: string | undefined;
  if (isValidElement<Record<string, unknown>>(children)) {
    const existingId = typeof children.props.id === 'string' ? children.props.id : undefined;
    resolvedId = existingId ?? autoId;
    const existingDescribedBy =
      typeof children.props['aria-describedby'] === 'string'
        ? children.props['aria-describedby']
        : undefined;
    const mergedDescribedBy = [existingDescribedBy, helperId].filter(Boolean).join(' ') || undefined;
    control = cloneElement(children as ReactElement<Record<string, unknown>>, {
      ...(existingId ? {} : { id: resolvedId }),
      ...(mergedDescribedBy ? { 'aria-describedby': mergedDescribedBy } : {}),
    });
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-1.5',
        span === 2 && 'sm:col-span-2',
        span === 3 && 'sm:col-span-2 lg:col-span-3',
        span === 4 && 'sm:col-span-2 lg:col-span-4',
        className,
      )}
    >
      <label
        htmlFor={resolvedId}
        className="inline-flex items-center gap-1 text-xs font-medium text-[#4E5969]"
      >
        {required && <span className="text-[#F53F3F]">*</span>}
        <span>{label}</span>
      </label>
      <div>{control}</div>
      {error ? (
        <p id={helperId} className="text-[11px] leading-4 text-[#F53F3F]">
          {error}
        </p>
      ) : hint ? (
        <p id={helperId} className="text-[11px] leading-4 text-[#6B7785]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface EnterpriseFormFooterProps {
  summary?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * 全宽建档/建单页底部吸底操作栏（独立外边距预留空间，避免遮挡末行字段说明文字）
 */
export function EnterpriseFormFooter({
  summary,
  children,
  className,
}: EnterpriseFormFooterProps) {
  return (
    <div className="sticky bottom-0 z-[var(--z-sticky)] mt-6 bg-[#F4F6F9] pt-2">
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8ECF2] bg-white px-5 py-3 shadow-[0_-4px_16px_-6px_rgb(15_23_42/0.08)]',
          className,
        )}
      >
        <div className="min-w-0 text-xs text-[#4E5969]">{summary}</div>
        <div className="ml-auto flex shrink-0 items-center gap-2.5">{children}</div>
      </div>
    </div>
  );
}
