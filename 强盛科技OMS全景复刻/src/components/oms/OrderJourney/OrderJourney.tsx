import { useMemo, useState } from 'react';
import {
  ChevronUp,
  ExternalLink,
  GitBranch,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import type { StatusTone } from '@/types';
import { StatusPill } from '@/components/ui';
import { JourneyNode } from './JourneyNode';
import {
  JOURNEY_NODE_STATE_LABELS,
  STANDARD_JOURNEY_STAGES,
  type JourneyNodeState,
  type JourneyRuleBadge,
  type JourneyStage,
  type JourneyStepNode,
  type OrderJourneyProps,
} from './types';

const STATE_TO_TONE: Record<JourneyNodeState, StatusTone> = {
  completed: 'success',
  active: 'info',
  warning: 'warning',
  error: 'danger',
  skipped: 'neutral',
  pending: 'neutral',
};

const BADGE_OUTCOME_TONE: Record<JourneyRuleBadge['outcome'], StatusTone> = {
  pass: 'success',
  hold: 'warning',
  gift: 'special',
  block: 'danger',
  route: 'info',
};

export function OrderJourney({
  orderNo,
  steps,
  activeStage,
  compact = false,
  defaultExpandedStage,
  onOpenLinkedDoc,
  onInspectRule,
  className,
}: OrderJourneyProps) {
  const [selectedStage, setSelectedStage] = useState<JourneyStage | null>(
    defaultExpandedStage ?? null,
  );

  // 确保7大标准节点始终按权威顺序呈现
  const normalizedSteps = useMemo<JourneyStepNode[]>(() => {
    const map = new Map(steps.map((s) => [s.stage, s]));
    return STANDARD_JOURNEY_STAGES.map((meta) => {
      const existing = map.get(meta.stage);
      if (existing) return existing;
      return {
        stage: meta.stage,
        title: meta.defaultTitle,
        state: 'pending',
        summary: '等待上游流转到达',
      };
    });
  }, [steps]);

  const selectedNode = useMemo(
    () => normalizedSteps.find((s) => s.stage === selectedStage) ?? null,
    [normalizedSteps, selectedStage],
  );

  const handleToggleNode = (stage: JourneyStage) => {
    setSelectedStage((prev) => (prev === stage ? null : stage));
  };

  return (
    <section
      aria-label={`订单全链路溯源时间轴 ${orderNo}`}
      className={cn(
        'overflow-hidden rounded-lg bg-[#F7F9FC] border border-[#EBEEF5]',
        className,
      )}
    >
      {/* 横向7节点清透进度轨道 */}
      <div className="overflow-x-auto px-5 py-4">
        <div className="grid min-w-[720px] grid-cols-7 gap-1">
          {normalizedSteps.map((step, idx) => (
            <JourneyNode
              key={step.stage}
              step={step}
              index={idx}
              isLast={idx === normalizedSteps.length - 1}
              isSelected={selectedStage === step.stage}
              isActiveStage={activeStage === step.stage}
              compact={compact}
              nextState={normalizedSteps[idx + 1]?.state}
              onSelect={() => handleToggleNode(step.stage)}
              onOpenLinkedDoc={onOpenLinkedDoc}
              onInspectRule={onInspectRule}
            />
          ))}
        </div>
      </div>

      {/* 点击节点展开的轨迹明细行 */}
      {selectedNode && (
        <div className="border-t border-[#EBEEF5] bg-white px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[13px] font-semibold text-[#1D2129]">
                {selectedNode.title}
              </span>
              <StatusPill tone={STATE_TO_TONE[selectedNode.state]} size="sm" dot>
                {JOURNEY_NODE_STATE_LABELS[selectedNode.state]}
              </StatusPill>
              {selectedNode.timestamp && (
                <span className="text-[11px] tabular-nums text-[#86909C]">
                  {formatDateTime(selectedNode.timestamp, true)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedStage(null)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF]"
            >
              <span>收起节点详情</span>
              <ChevronUp className="size-3.5" />
            </button>
          </div>

          <p className="mt-1.5 text-xs leading-5 text-[#4E5969]">{selectedNode.summary}</p>

          {selectedNode.branchNote && (
            <div
              className={cn(
                'mt-2.5 flex items-start gap-2 rounded-md px-3 py-2 text-xs',
                selectedNode.state === 'error'
                  ? 'bg-[#FFECE8] text-[#CB2634]'
                  : 'bg-[#FFF3E0] text-[#D25F00]',
              )}
            >
              <GitBranch className="mt-0.5 size-3.5 shrink-0" />
              <div>
                <span className="font-semibold">异常分支说明：</span>
                <span>{selectedNode.branchNote}</span>
              </div>
            </div>
          )}

          {selectedNode.detailLines && selectedNode.detailLines.length > 0 && (
            <ul className="mt-2.5 space-y-1 rounded-md bg-[#F7F9FC] px-3.5 py-2.5 text-xs text-[#4E5969]">
              {selectedNode.detailLines.map((line, i) => (
                <li key={i} className="flex items-start gap-2 leading-5">
                  <span
                    className="mt-2 size-1 shrink-0 rounded-full bg-[#1664FF]"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">{line}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-4">
            {selectedNode.ruleBadges && selectedNode.ruleBadges.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4E5969]">
                  <Sparkles className="size-3 text-[#1664FF]" />
                  命中策略规则：
                </span>
                {selectedNode.ruleBadges.map((badge) => (
                  <button
                    key={`${badge.ruleId}-${badge.version}`}
                    type="button"
                    onClick={() => onInspectRule?.(badge.ruleId, badge.category)}
                    className={cn(
                      'inline-flex items-center gap-1 transition-opacity',
                      onInspectRule ? 'cursor-pointer hover:opacity-85' : 'cursor-default',
                    )}
                  >
                    <StatusPill tone={BADGE_OUTCOME_TONE[badge.outcome]} size="sm">
                      <span>{badge.ruleName}</span>
                      <span className="text-[11px] opacity-80">
                        ({badge.ruleCode}·v{badge.version})
                      </span>
                    </StatusPill>
                  </button>
                ))}
              </div>
            )}

            {selectedNode.linkedDocs && selectedNode.linkedDocs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-[#4E5969]">关联单据：</span>
                {selectedNode.linkedDocs.map((doc) => (
                  <button
                    key={`${doc.docType}-${doc.docNo}`}
                    type="button"
                    onClick={() => onOpenLinkedDoc(doc)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#EEF4FF] px-2.5 py-1 text-xs text-[#1664FF] transition-colors hover:bg-[#DCE8FF]"
                  >
                    <span className="text-[11px] text-[#4E5969]">{doc.label}</span>
                    <span className="font-semibold tabular-nums">{doc.docNo}</span>
                    {doc.statusText && (
                      <span className="rounded bg-white px-1.5 py-0 text-[11px] text-[#4E5969]">
                        {doc.statusText}
                      </span>
                    )}
                    <ExternalLink className="size-3" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
