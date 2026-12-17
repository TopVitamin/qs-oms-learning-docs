import {
  createContext,
  forwardRef,
  useContext,
  type ComponentPropsWithoutRef,
  type ElementRef,
  type ReactNode,
} from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '@/lib/cn';
import type { StatusTone } from '@/types';

export type TabsVariant = 'underline' | 'pills';

const TabsVariantContext = createContext<TabsVariant>('underline');

export const Tabs = TabsPrimitive.Root;

export interface TabsListProps
  extends ComponentPropsWithoutRef<typeof TabsPrimitive.List> {
  variant?: TabsVariant;
}

export const TabsList = forwardRef<
  ElementRef<typeof TabsPrimitive.List>,
  TabsListProps
>(({ className, variant = 'underline', ...props }, ref) => (
  <TabsVariantContext.Provider value={variant}>
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        variant === 'underline'
          ? 'inline-flex h-10 w-full items-center gap-6 overflow-x-auto border-b border-[#D5DCE6]'
          : 'inline-flex h-8 shrink-0 items-center gap-0.5 rounded-[7px] bg-[#F2F3F5] p-[3px]',
        className,
      )}
      {...props}
    />
  </TabsVariantContext.Provider>
));
TabsList.displayName = 'TabsList';

export interface TabsTriggerProps
  extends ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> {
  badge?: number | string;
  badgeTone?: StatusTone;
  icon?: ReactNode;
}

const BADGE_TONE_CLASS: Record<StatusTone, string> = {
  neutral:
    'text-[#86909C] group-data-[state=active]/tab:text-[#1664FF]',
  info: 'text-[#1664FF]',
  success: 'text-[#009A29]',
  warning: 'text-[#D25F00]',
  danger: 'text-[#CB2634]',
  special: 'text-[#1664FF]',
};

export const TabsTrigger = forwardRef<
  ElementRef<typeof TabsPrimitive.Trigger>,
  TabsTriggerProps
>(({ className, children, badge, badgeTone, icon, ...props }, ref) => {
  const variant = useContext(TabsVariantContext);

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        'group/tab inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap transition-all duration-150 select-none',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--oms-brand)]/50',
        'disabled:pointer-events-none disabled:opacity-45',
        variant === 'underline'
          ? [
              'relative h-full px-0.5 text-[13px] font-normal text-[#4E5969] hover:text-[#1D2129]',
              'data-[state=active]:font-semibold data-[state=active]:text-[var(--oms-brand)]',
              'after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent after:transition-colors',
              'data-[state=active]:after:bg-[var(--oms-brand)]',
            ]
          : [
              'h-[26px] rounded-[5px] px-2.5 text-xs font-normal text-[#4E5969] hover:text-[#1D2129]',
              'data-[state=active]:bg-white data-[state=active]:font-medium data-[state=active]:text-[#1D2129] data-[state=active]:shadow-[0_1px_3px_rgb(15_23_42/0.08),0_0.5px_1px_rgb(15_23_42/0.04)]',
            ],
        className,
      )}
      {...props}
    >
      {icon && (
        <span
          className="inline-flex items-center text-current opacity-85 [&_svg]:size-3.5"
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <span>{children}</span>
      {badge !== undefined && (
        <span
          className={cn(
            'tabular-nums text-[11.5px] font-medium',
            BADGE_TONE_CLASS[badgeTone ?? 'neutral'],
          )}
        >
          {badge}
        </span>
      )}
    </TabsPrimitive.Trigger>
  );
});
TabsTrigger.displayName = 'TabsTrigger';

export const TabsContent = forwardRef<
  ElementRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn('mt-4 focus-visible:outline-none', className)}
    {...props}
  />
));
TabsContent.displayName = 'TabsContent';
