import type { HTMLAttributes, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';
import type { StatusTone } from '@/types';

export type { StatusTone };

/**
 * 现代企业中台状态与业务徽标规范（Arco / AntD5 克制清透质感）：
 * - 常规流转态（neutral / info / success）：精致 6px 语义圆点 + 干净正文，零多余边框噪音
 * - 异常、阻断或业务标识（warning / danger / special）：4px 柔和圆角无硬边框浅底软徽标
 */
export const statusPillVariants = cva(
  'inline-flex items-center gap-1.5 whitespace-nowrap select-none tabular-nums',
  {
    variants: {
      tone: {
        neutral: 'text-[#4E5969] font-normal',
        info: 'text-[#1D2129] font-normal',
        success: 'text-[#1D2129] font-normal',
        warning:
          'rounded-[4px] bg-[#FFF3E0] px-2 text-[#D25F00] font-medium',
        danger:
          'rounded-[4px] bg-[#FFECE8] px-2 text-[#CB2634] font-medium',
        special:
          'rounded-[4px] bg-[#EBF3FF] px-2 text-[#1664FF] font-medium',
      },
      size: {
        sm: 'h-[20px] text-[11.5px] leading-4',
        md: 'h-[22px] text-xs leading-4',
      },
    },
    defaultVariants: {
      tone: 'neutral',
      size: 'md',
    },
  },
);

const DOT_TONE_CLASS: Record<StatusTone, string> = {
  neutral: 'bg-[#A9AEB8]',
  info: 'bg-[#1664FF]',
  success: 'bg-[#00B42A]',
  warning: 'bg-[#FF7D00]',
  danger: 'bg-[#F53F3F]',
  special: 'bg-[#1664FF]',
};

export interface StatusPillProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, 'color'>,
    VariantProps<typeof statusPillVariants> {
  tone?: StatusTone;
  dot?: boolean;
  pulse?: boolean;
  icon?: ReactNode;
}

export function StatusPill({
  tone = 'neutral',
  size = 'md',
  dot,
  pulse = false,
  icon,
  className,
  children,
  ...props
}: StatusPillProps) {
  const isPlainState = tone === 'neutral' || tone === 'info' || tone === 'success';
  const showDot = dot ?? (isPlainState && !icon);

  return (
    <span
      className={cn(statusPillVariants({ tone, size }), className)}
      {...props}
    >
      {showDot && (
        <span className="relative flex size-1.5 shrink-0" aria-hidden="true">
          {pulse && (
            <span
              className={cn(
                'absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full opacity-60',
                DOT_TONE_CLASS[tone],
              )}
            />
          )}
          <span
            className={cn(
              'relative inline-flex size-1.5 rounded-full',
              DOT_TONE_CLASS[tone],
            )}
          />
        </span>
      )}
      {!showDot && icon && (
        <span className="inline-flex shrink-0 items-center [&_svg]:size-3" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
