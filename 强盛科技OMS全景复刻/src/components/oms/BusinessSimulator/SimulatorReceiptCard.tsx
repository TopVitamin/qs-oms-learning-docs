import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatShortDateTime } from '@/lib/format';
import { StatusPill } from '@/components/ui';
import type { DocumentRef, SimulatorRunReceipt } from './types';

export interface SimulatorReceiptCardProps {
  receipt: SimulatorRunReceipt;
  highlight?: boolean;
  onOpenDoc: (doc: DocumentRef) => void;
  className?: string;
}

const STATUS_META = {
  success: {
    label: '执行成功',
    tone: 'success' as const,
    icon: CheckCircle2,
    border: 'border-[#C6F0CE] bg-[#F2FFF5]',
  },
  warning: {
    label: '预警分支',
    tone: 'warning' as const,
    icon: AlertTriangle,
    border: 'border-[#FFE1B8] bg-[#FFF9F0]',
  },
  blocked: {
    label: '已拦截',
    tone: 'danger' as const,
    icon: ShieldAlert,
    border: 'border-[#FFD1C9] bg-[#FFF5F4]',
  },
} as const;

export function SimulatorReceiptCard({
  receipt,
  highlight = false,
  onOpenDoc,
  className,
}: SimulatorReceiptCardProps) {
  const meta = STATUS_META[receipt.status] ?? STATUS_META.success;
  const IconComp = meta.icon;

  return (
    <div
      className={cn(
        'rounded-lg border p-2.5 text-xs transition-colors',
        highlight ? meta.border : 'border-slate-200/80 bg-white',
        className,
      )}
    >
      {/* 标题行 */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <IconComp
            className={cn(
              'size-3.5 shrink-0',
              receipt.status === 'success'
                ? 'text-emerald-600'
                : receipt.status === 'warning'
                  ? 'text-amber-600'
                  : 'text-rose-600',
            )}
          />
          <span className="truncate font-semibold text-slate-900">
            {receipt.title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StatusPill tone={meta.tone} size="sm">
            {meta.label}
          </StatusPill>
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            {formatShortDateTime(receipt.executedAt)}
          </span>
        </div>
      </div>

      {/* 摘要 */}
      <p className="mt-1.5 text-[11px] leading-4 text-slate-600">
        {receipt.summary}
      </p>

      {/* 命中策略规则 */}
      {receipt.hitRules && receipt.hitRules.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#1664FF]">
            <Sparkles className="size-2.5" />
            命中策略:
          </span>
          {receipt.hitRules.map((rule) => (
            <span
              key={rule}
              className="rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[11px] font-medium text-[#0E52DB] ring-1 ring-inset ring-[#BFD5FF]"
            >
              {rule}
            </span>
          ))}
        </div>
      )}

      {/* 跨模块副效应清单 */}
      {receipt.sideEffects.length > 0 && (
        <ul className="mt-2 space-y-0.5 rounded-md bg-slate-50/90 px-2 py-1.5 text-[11px] text-slate-600">
          {receipt.sideEffects.map((effect, idx) => (
            <li key={idx} className="flex items-start gap-1.5 leading-4">
              <span
                className="mt-1.5 size-1 shrink-0 rounded-full bg-[#1664FF]/70"
                aria-hidden="true"
              />
              <span className="tabular-nums">{effect}</span>
            </li>
          ))}
        </ul>
      )}

      {/* 主关联单据快捷抽屉入口 */}
      {receipt.primaryDoc && (
        <div className="mt-2 flex items-center justify-between border-t border-slate-200/60 pt-2">
          <span className="text-[11px] text-slate-400">
            主关联单据：{receipt.primaryDoc.label}
          </span>
          <button
            type="button"
            onClick={() => onOpenDoc(receipt.primaryDoc!)}
            className="inline-flex items-center gap-1 rounded-md bg-[#EEF4FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1664FF] transition-colors hover:bg-[#DCE8FF]"
          >
            <span>{receipt.primaryDoc.docNo}</span>
            <ExternalLink className="size-3" />
          </button>
        </div>
      )}
    </div>
  );
}
