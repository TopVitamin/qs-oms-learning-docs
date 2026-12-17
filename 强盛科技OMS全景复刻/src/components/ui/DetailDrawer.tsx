import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ArrowLeft, Check, ChevronRight, Copy, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/store/useUiStore';

export interface DrawerBreadcrumbItem {
  id?: string;
  label: string;
  docNo?: string;
  onClick?: () => void;
}

export interface DetailDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 兼容历史属性：统一以全宽工作区详情子页承载 */
  size?: 'md' | 'lg';
  width?: 'md' | 'lg';
  title: ReactNode;
  subtitle?: ReactNode;
  docNo?: string;
  status?: ReactNode;
  breadcrumbs?: DrawerBreadcrumbItem[];
  onBack?: () => void;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}

/**
 * 全宽工作区单据详情子页面容器
 * 挂载在主工作区画布区域（完整保留左侧双栏导航、顶部栏与多页签条可随时切换）
 */
export function DetailDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  docNo,
  status,
  breadcrumbs,
  onBack,
  headerActions,
  footer,
  children,
  className,
  bodyClassName,
  onEscapeKeyDown,
}: DetailDrawerProps) {
  const [copied, setCopied] = useState(false);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed || s.sidebarAutoCollapsed);
  const hasMultiTrail = Boolean(breadcrumbs && breadcrumbs.length > 1);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyDocNo = async () => {
    if (!docNo) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(docNo);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1400);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  const handleEscape = (event: KeyboardEvent) => {
    if (onEscapeKeyDown) {
      onEscapeKeyDown(event);
      return;
    }
    if (hasMultiTrail && onBack) {
      event.preventDefault();
      event.stopPropagation();
      onBack();
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          onEscapeKeyDown={handleEscape}
          onInteractOutside={(e) => e.preventDefault()}
          aria-describedby={undefined}
          style={{
            left: sidebarCollapsed
              ? 'var(--oms-sidebar-collapsed-w)'
              : 'var(--oms-sidebar-w)',
            top: 'calc(var(--oms-topbar-h) + var(--oms-tabs-h))',
            bottom: 'var(--oms-footer-h)',
          }}
          className={cn(
            'oms-drawer-content fixed right-0 z-[var(--z-drawer)] flex flex-col bg-[#F4F6F9] p-4 focus:outline-none transition-[left] duration-200 ease-out',
            className,
          )}
        >
          <div className="mx-auto flex flex-1 min-h-0 w-full max-w-[1840px] flex-col overflow-hidden rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]">
            {/* 顶部返回列表与多级单据联查导航栏 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#F0F2F6] bg-white px-5 py-3.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (hasMultiTrail && onBack) {
                      onBack();
                    } else {
                      onOpenChange(false);
                    }
                  }}
                  className="inline-flex h-[28px] items-center gap-1.5 rounded-md border border-[#DCE1EA] bg-white px-2.5 text-xs font-medium text-[#4E5969] transition-colors hover:border-[#BFD5FF] hover:bg-[#F7FAFF] hover:text-[#1664FF]"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>{hasMultiTrail ? '返回上一单' : '返回列表'}</span>
                </button>

                <span className="h-4 w-px bg-[#EBEEF5]" aria-hidden="true" />

                <DialogPrimitive.Title className="text-[15px] leading-5 font-semibold tracking-[-0.01em] text-[#1D2129]">
                  {title}
                </DialogPrimitive.Title>

                {docNo && (
                  <button
                    type="button"
                    onClick={handleCopyDocNo}
                    title={copied ? '已复制单号' : '点击复制单号'}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F2F4F8] px-2.5 py-1 text-xs tabular-nums font-medium text-[#1D2129] transition-colors hover:bg-[#EBF3FF] hover:text-[#1664FF]"
                  >
                    <span>{docNo}</span>
                    {copied ? (
                      <Check className="size-3 text-[#00B42A]" />
                    ) : (
                      <Copy className="size-3 text-[#86909C]" />
                    )}
                  </button>
                )}

                {status}

                {breadcrumbs && breadcrumbs.length > 1 && (
                  <nav
                    aria-label="单据联查路径"
                    className="hidden lg:flex min-w-0 items-center gap-1 text-xs text-[#86909C]"
                  >
                    <span className="mx-1 text-[#E5E8EF]">|</span>
                    <span>联查链路:</span>
                    {breadcrumbs.map((crumb, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <span
                          key={crumb.id ?? `${crumb.docNo ?? crumb.label}-${idx}`}
                          className="inline-flex shrink-0 items-center gap-1"
                        >
                          {idx > 0 && (
                            <ChevronRight className="size-3 text-[#C9D2DF]" aria-hidden="true" />
                          )}
                          {isLast || !crumb.onClick ? (
                            <span
                              className={cn(
                                'tabular-nums',
                                isLast ? 'font-medium text-[#1D2129]' : 'text-[#86909C]',
                              )}
                            >
                              {crumb.docNo ?? crumb.label}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={crumb.onClick}
                              className="tabular-nums text-[#1664FF] hover:underline"
                            >
                              {crumb.docNo ?? crumb.label}
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </nav>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {headerActions}
                {hasMultiTrail && (
                  <DialogPrimitive.Close
                    aria-label="关闭全部详情"
                    title="关闭全部详情返回列表"
                    className="inline-flex size-7 items-center justify-center rounded-md text-[#6B7785] transition-colors hover:bg-[#F2F4F8] hover:text-[#1D2129]"
                  >
                    <X className="size-4" />
                  </DialogPrimitive.Close>
                )}
              </div>
            </div>

            {subtitle && (
              <div className="shrink-0 border-b border-[#F0F2F6] bg-[#FAFBFD] px-5 py-2 text-xs text-[#4E5969]">
                {subtitle}
              </div>
            )}

            {/* 全宽主内容滚动区 */}
            <div
              className={cn(
                'flex-1 min-h-0 overflow-y-auto bg-white px-6 py-5',
                bodyClassName,
              )}
            >
              {children}
            </div>

            {/* 底部固定操作栏 */}
            {footer && (
              <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#F0F2F6] bg-[#FAFBFD] px-6 py-3">
                {footer}
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
