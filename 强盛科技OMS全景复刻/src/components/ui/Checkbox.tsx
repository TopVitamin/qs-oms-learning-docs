import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/cn';

export type CheckboxProps = ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>;

export const Checkbox = forwardRef<
  ElementRef<typeof CheckboxPrimitive.Root>,
  CheckboxProps
>(({ className, checked, ...props }, ref) => {
  return (
    <CheckboxPrimitive.Root
      ref={ref}
      checked={checked}
      className={cn(
        'peer inline-flex size-[15px] shrink-0 items-center justify-center rounded-[4px] border border-[#C9D2DF] bg-white',
        'transition-all duration-150',
        'hover:border-[#1664FF]',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
        'data-[state=checked]:border-[#1664FF] data-[state=checked]:bg-[#1664FF] data-[state=checked]:text-white',
        'data-[state=indeterminate]:border-[#1664FF] data-[state=indeterminate]:bg-[#1664FF] data-[state=indeterminate]:text-white',
        'disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        {checked === 'indeterminate' ? (
          <Minus className="size-3 stroke-[2.75]" />
        ) : (
          <Check className="size-3 stroke-[2.75]" />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
});

Checkbox.displayName = 'Checkbox';
