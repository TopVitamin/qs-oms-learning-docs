import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui';

export interface ScenarioButtonCardProps {
  stepBadge: string;
  title: string;
  description: string;
  icon?: ReactNode;
  badgeTone?: 'indigo' | 'emerald' | 'amber' | 'rose';
  actionLabel: string;
  actionVariant?: 'primary' | 'secondary' | 'danger';
  actionDisabled?: boolean;
  onExecute: () => void;
  children?: ReactNode;
  className?: string;
}

const BADGE_TONE_CLASS = {
  indigo: 'bg-[#EEF4FF] text-[#1664FF]',
  emerald: 'bg-[#E8FFEA] text-[#009A29]',
  amber: 'bg-[#FFF3E0] text-[#D25F00]',
  rose: 'bg-[#FFECE8] text-[#CB2634]',
} as const;

export function ScenarioButtonCard({
  stepBadge,
  title,
  description,
  icon,
  badgeTone = 'indigo',
  actionLabel,
  actionVariant = 'secondary',
  actionDisabled = false,
  onExecute,
  children,
  className,
}: ScenarioButtonCardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[#E8ECF2] bg-white p-3.5 transition-colors hover:border-[#CFD8E6]',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className={cn(
              'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-md text-[11px] font-bold',
              BADGE_TONE_CLASS[badgeTone],
            )}
          >
            {stepBadge}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {icon && (
                <span className="inline-flex shrink-0 text-[#4E5969] [&_svg]:size-3.5">
                  {icon}
                </span>
              )}
              <h4 className="text-[13px] font-semibold text-[#1D2129]">{title}</h4>
            </div>
            <p className="mt-0.5 text-[11px] leading-4 text-[#86909C]">
              {description}
            </p>
          </div>
        </div>
      </div>

      {children && <div className="mt-2.5 space-y-2">{children}</div>}

      <div className="mt-3 flex justify-end">
        <Button
          variant={actionVariant}
          size="sm"
          disabled={actionDisabled}
          onClick={onExecute}
        >
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}
