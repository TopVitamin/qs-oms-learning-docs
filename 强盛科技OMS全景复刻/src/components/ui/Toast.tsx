import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from 'react';
import * as ToastPrimitive from '@radix-ui/react-toast';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ToastItem } from '@/types';

export type ToastTone = ToastItem['tone'];

export const ToastProvider = ToastPrimitive.Provider;

export const ToastViewport = forwardRef<
  ElementRef<typeof ToastPrimitive.Viewport>,
  ComponentPropsWithoutRef<typeof ToastPrimitive.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Viewport
    ref={ref}
    className={cn(
      'fixed bottom-11 right-4 z-[var(--z-toast)] flex max-h-screen w-[380px] max-w-[calc(100vw-32px)] flex-col gap-2 outline-none',
      className,
    )}
    {...props}
  />
));
ToastViewport.displayName = 'ToastViewport';

const TOAST_TONE_RING: Record<ToastTone, string> = {
  info: 'border-[#DCE8FF]',
  success: 'border-[#C6F0CE]',
  warning: 'border-[#FFE1B8]',
  error: 'border-[#FFD1C9]',
};

const TOAST_ICON_CLASS: Record<ToastTone, string> = {
  info: 'text-[#1664FF] bg-[#EEF4FF]',
  success: 'text-[#00B42A] bg-[#E8FFEA]',
  warning: 'text-[#FF7D00] bg-[#FFF3E0]',
  error: 'text-[#F53F3F] bg-[#FFECE8]',
};

export function ToastToneIcon({ tone }: { tone: ToastTone }) {
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'error'
          ? XCircle
          : Info;
  return (
    <span
      className={cn(
        'mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full',
        TOAST_ICON_CLASS[tone],
      )}
      aria-hidden="true"
    >
      <Icon className="size-3.5" />
    </span>
  );
}

export interface ToastProps
  extends ComponentPropsWithoutRef<typeof ToastPrimitive.Root> {
  tone?: ToastTone;
}

export const Toast = forwardRef<ElementRef<typeof ToastPrimitive.Root>, ToastProps>(
  ({ className, tone = 'info', ...props }, ref) => (
    <ToastPrimitive.Root
      ref={ref}
      className={cn(
        'oms-popover-content group pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-xl border bg-white p-3.5 pr-8',
        'shadow-[var(--shadow-floating)] transition-all',
        TOAST_TONE_RING[tone],
        className,
      )}
      {...props}
    />
  ),
);
Toast.displayName = 'Toast';

export const ToastTitle = forwardRef<
  ElementRef<typeof ToastPrimitive.Title>,
  ComponentPropsWithoutRef<typeof ToastPrimitive.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Title
    ref={ref}
    className={cn('text-[13px] leading-5 font-semibold text-[#1D2129]', className)}
    {...props}
  />
));
ToastTitle.displayName = 'ToastTitle';

export const ToastDescription = forwardRef<
  ElementRef<typeof ToastPrimitive.Description>,
  ComponentPropsWithoutRef<typeof ToastPrimitive.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Description
    ref={ref}
    className={cn('mt-0.5 text-xs leading-4 text-[#4E5969]', className)}
    {...props}
  />
));
ToastDescription.displayName = 'ToastDescription';

export const ToastAction = forwardRef<
  ElementRef<typeof ToastPrimitive.Action>,
  ComponentPropsWithoutRef<typeof ToastPrimitive.Action>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Action
    ref={ref}
    className={cn(
      'mt-2 inline-flex h-7 items-center justify-center rounded-md bg-[#EEF4FF] px-2.5 text-xs font-medium text-[#1664FF]',
      'transition-colors hover:bg-[#DCE8FF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
      className,
    )}
    {...props}
  />
));
ToastAction.displayName = 'ToastAction';

export const ToastClose = forwardRef<
  ElementRef<typeof ToastPrimitive.Close>,
  ComponentPropsWithoutRef<typeof ToastPrimitive.Close>
>(({ className, ...props }, ref) => (
  <ToastPrimitive.Close
    ref={ref}
    toast-close=""
    aria-label="关闭通知"
    className={cn(
      'absolute right-2.5 top-2.5 inline-flex size-6 items-center justify-center rounded-md text-[#86909C] transition-colors hover:bg-[#F2F4F8] hover:text-[#1D2129] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
      className,
    )}
    {...props}
  >
    <X className="size-3.5" />
  </ToastPrimitive.Close>
));
ToastClose.displayName = 'ToastClose';
