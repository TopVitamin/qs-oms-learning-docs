import {
  AlertTriangle,
  Check,
  ExternalLink,
  GitBranch,
  Minus,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatShortDateTime } from '@/lib/format';
import { SimpleTooltip } from '@/components/ui';
import type {
  DocumentRef,
  JourneyNodeState,
  JourneyStepNode,
  StrategyCategory,
} from './types';

export interface JourneyNodeProps {
  step: JourneyStepNode;
  index: number;
  isLast: boolean;
  isSelected: boolean;
  isActiveStage: boolean;
  compact: boolean;
  nextState?: JourneyNodeState;
  onSelect: () => void;
  onOpenLinkedDoc: (doc: DocumentRef) => void;
  onInspectRule?: (ruleId: string, category: StrategyCategory) => void;
}

const NODE_DOT_STYLE: Record<JourneyNodeState, string> = {
  completed: 'border-[#1664FF] bg-[#1664FF] text-white',
  active: 'border-[#1664FF] bg-white text-[#1664FF] ring-4 ring-[#1664FF]/15',
  warning: 'border-[#FF7D00] bg-[#FFF3E0] text-[#D25F00]',
  error: 'border-[#F53F3F] bg-[#FFECE8] text-[#CB2634]',
  skipped: 'border-dashed border-[#C9D2DF] bg-white text-[#86909C]',
  pending: 'border-[#D0D7E2] bg-white text-[#86909C]',
};

function getLineClass(currState: JourneyNodeState, nextState?: JourneyNodeState): string {
  if (currState === 'error') return 'bg-[#FFACA3]';
  if (currState === 'warning') return 'bg-[#FFD09B]';
  if (
    currState === 'completed' &&
    nextState &&
    nextState !== 'pending' &&
    nextState !== 'skipped'
  ) {
    return 'bg-[#1664FF]';
  }
  if (currState === 'completed') return 'bg-[#93B8FF]';
  return 'bg-[#DCE2EC]';
}

export function JourneyNode({
  step,
  index,
  isLast,
  isSelected,
  isActiveStage,
  compact,
  nextState,
  onSelect,
  onOpenLinkedDoc,
  onInspectRule,
}: JourneyNodeProps) {
  const renderIcon = () => {
    if (step.state === 'completed') return <Check className="size-3.5 stroke-[2.5]" />;
    if (step.state === 'error') return <XCircle className="size-3.5" />;
    if (step.state === 'warning') return <AlertTriangle className="size-3" />;
    if (step.state === 'skipped') return <Minus className="size-3" />;
    return <span className="text-[11px] font-semibold tabular-nums">{index + 1}</span>;
  };

  return (
    <div className="relative flex min-w-0 flex-col items-center text-center">
      {/* 横向步骤圆点与连接线 */}
      <div className="relative flex w-full items-center">
        <div
          aria-hidden="true"
          className={cn(
            'h-[2px] flex-1',
            index === 0
              ? 'bg-transparent'
              : step.state === 'pending' || step.state === 'skipped'
                ? 'bg-[#DCE2EC]'
                : step.state === 'error'
                  ? 'bg-[#FFACA3]'
                  : step.state === 'warning'
                    ? 'bg-[#FFD09B]'
                    : 'bg-[#1664FF]',
          )}
        />

        <button
          type="button"
          onClick={onSelect}
          aria-expanded={isSelected}
          aria-label={`${step.title}：${step.summary}`}
          className={cn(
            'relative z-[1] inline-flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all',
            NODE_DOT_STYLE[step.state],
            (isSelected || isActiveStage) && 'ring-4 ring-[#1664FF]/20',
          )}
        >
          {renderIcon()}
        </button>

        <div
          aria-hidden="true"
          className={cn(
            'h-[2px] flex-1',
            isLast ? 'bg-transparent' : getLineClass(step.state, nextState),
          )}
        />
      </div>

      {/* 步骤标题与时间戳 */}
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          'mt-2 flex max-w-full flex-col items-center rounded-md px-2 py-1 transition-colors',
          isSelected ? 'bg-white shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-[#BFD5FF]' : 'hover:bg-white/80',
        )}
      >
        <span
          className={cn(
            'truncate text-xs font-medium',
            step.state === 'pending' || step.state === 'skipped'
              ? 'text-[#86909C]'
              : step.state === 'error'
                ? 'text-[#CB2634]'
                : step.state === 'warning'
                  ? 'text-[#D25F00]'
                  : 'text-[#1D2129]',
          )}
        >
          {step.title}
        </span>

        {step.timestamp ? (
          <span className="mt-0.5 truncate text-[11px] tabular-nums text-[#86909C]">
            {formatShortDateTime(step.timestamp)}
          </span>
        ) : (
          <span className="mt-0.5 text-[11px] text-[#A9AEB8]">待流转</span>
        )}
      </button>

      {/* 紧凑关联规则与单据标签 */}
      {!compact && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
          {step.branchNote && (
            <SimpleTooltip content={step.branchNote}>
              <span className="inline-flex max-w-[130px] items-center gap-0.5 rounded-[4px] bg-[#FFF3E0] px-1.5 py-0 text-[11px] leading-4 font-medium text-[#D25F00]">
                <GitBranch className="size-2.5 shrink-0" />
                <span className="truncate">异常分支</span>
              </span>
            </SimpleTooltip>
          )}

          {step.ruleBadges && step.ruleBadges.length > 0 && (
            <SimpleTooltip
              content={step.ruleBadges
                .map((b) => `${b.ruleCode} ${b.ruleName} (v${b.version})`)
                .join('；')}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const first = step.ruleBadges![0];
                  if (first && onInspectRule) {
                    onInspectRule(first.ruleId, first.category);
                  } else {
                    onSelect();
                  }
                }}
                className="inline-flex items-center rounded-[4px] bg-[#EEF4FF] px-1.5 py-0 text-[11px] leading-4 font-medium text-[#1664FF] transition-colors hover:bg-[#DCE8FF]"
              >
                策略×{step.ruleBadges.length}
              </button>
            </SimpleTooltip>
          )}

          {step.linkedDocs &&
            step.linkedDocs.slice(0, 1).map((doc) => (
              <SimpleTooltip
                key={`${doc.docType}-${doc.docNo}`}
                content={`${doc.label}：${doc.docNo}`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenLinkedDoc(doc);
                  }}
                  className="inline-flex max-w-[125px] items-center gap-0.5 rounded-[4px] bg-white px-1.5 py-0 text-[11px] leading-4 tabular-nums text-[#1664FF] ring-1 ring-[#E5E8EF] transition-colors hover:ring-[#1664FF]"
                >
                  <span className="truncate">{doc.docNo}</span>
                  <ExternalLink className="size-2.5 shrink-0" />
                </button>
              </SimpleTooltip>
            ))}
        </div>
      )}
    </div>
  );
}
