import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium',
    'transition-all duration-150 select-none',
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
    'disabled:pointer-events-none disabled:opacity-45',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        primary:
          'bg-[#1664FF] text-white shadow-[0_1px_2px_rgb(22_100_255/0.22)] hover:bg-[#0E52DB] active:bg-[#0942B8]',
        secondary:
          'border border-[#DCE1EA] bg-white text-[#1D2129] font-normal hover:border-[#B6C5DC] hover:bg-[#F7F9FC] active:bg-[#EFF3F9]',
        outline:
          'border border-[#BFD5FF] bg-[#EEF4FF]/65 text-[#1664FF] hover:border-[#93B8FF] hover:bg-[#E1ECFF] active:bg-[#D2E2FF] disabled:border-[#E5E8EF] disabled:bg-[#F7F9FC] disabled:text-[#86909C]',
        ghost:
          'bg-transparent text-[#4E5969] font-normal hover:bg-[#F2F4F8] hover:text-[#1D2129] active:bg-[#E8ECF2]',
        danger:
          'bg-[#F53F3F] text-white shadow-[0_1px_2px_rgb(245_63_63/0.2)] hover:bg-[#CB2634] active:bg-[#A1151E] focus-visible:outline-[#F53F3F]/50',
        link:
          'h-auto p-0 bg-transparent font-normal text-[#1664FF] hover:text-[#0E52DB] hover:underline underline-offset-2',
      },
      size: {
        xs: 'h-[26px] px-2.5 text-xs rounded-[5px] [&_svg]:size-3.5',
        sm: 'h-8 px-3 text-xs [&_svg]:size-3.5',
        md: 'h-[34px] px-3.5 text-[13px] [&_svg]:size-4',
        lg: 'h-9 px-4 text-[13px] [&_svg]:size-4',
        icon: 'h-8 w-8 p-0 [&_svg]:size-4',
        'icon-sm': 'h-[26px] w-[26px] p-0 rounded-[5px] [&_svg]:size-3.5',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;

    if (asChild) {
      return (
        <Slot
          ref={ref}
          className={cn(buttonVariants({ variant, size, className }))}
          aria-disabled={isDisabled || undefined}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {loading && <Loader2 className="animate-spin" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

Button.displayName = 'Button';
