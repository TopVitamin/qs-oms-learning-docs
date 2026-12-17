import { Info } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDateTime, SANDBOX_DISCLAIMER } from '@/lib/format';
import { useUiStore } from '@/store/useUiStore';

export interface FooterDisclaimerProps {
  /** 沙箱状态简述（如：本地沙箱已同步） */
  statusText?: string;
  /** 可选数据规模或版本简述 */
  dataSummaryText?: string;
  /** 最近一次状态同步时间 ISO 字符串 */
  lastSyncedAt?: string;
  className?: string;
}

export function FooterDisclaimer({
  statusText = '本地沙箱已就绪',
  dataSummaryText,
  lastSyncedAt,
  className,
}: FooterDisclaimerProps) {
  const setWelcomeDialogOpen = useUiStore((s) => s.setWelcomeDialogOpen);

  return (
    <footer
      role="contentinfo"
      className={cn(
        'flex h-[var(--oms-footer-h)] shrink-0 items-center justify-between gap-4 border-t border-[#EBEEF5] bg-white px-4 text-xs text-[#86909C]',
        className,
      )}
    >
      {/* 强制免责声明展示位③：底部全路由常驻 32px 状态条 */}
      <div className="flex min-w-0 items-center gap-2">
        <Info className="size-3.5 shrink-0 text-[#1664FF]" aria-hidden="true" />
        <p className="truncate text-[11.5px] text-[#4E5969]" title={SANDBOX_DISCLAIMER}>
          {SANDBOX_DISCLAIMER}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-3 text-[11.5px] text-[#86909C]">
        <span className="hidden md:inline-flex items-center gap-1.5 text-[#4E5969]">
          <span className="size-1.5 rounded-full bg-[#00B42A]" aria-hidden="true" />
          <span>{statusText}</span>
        </span>
        {dataSummaryText && (
          <span className="hidden lg:inline tabular-nums text-[#86909C]">
            {dataSummaryText}
          </span>
        )}
        {lastSyncedAt && (
          <span className="hidden xl:inline text-[11px] tabular-nums text-[#A9AEB8]">
            同步于 {formatDateTime(lastSyncedAt)}
          </span>
        )}
        <button
          type="button"
          onClick={() => setWelcomeDialogOpen(true)}
          className="font-medium text-[#1664FF] transition-colors hover:text-[#0E52DB] hover:underline underline-offset-2"
        >
          演示导览
        </button>
      </div>
    </footer>
  );
}
