import { useCallback, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { OMS_STATE_STORAGE_KEY, savePersistedState } from '@/lib/storage';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  AuditLog,
  GwpPromotionAction,
  OmsAction,
  OmsStoreState,
  PromotionCampaign,
  PurchaseOrder,
  PurchaseReceiptOrder,
  PurchaseReturnOrder,
  StatusTone,
} from '@/types';

// ==================== 采购与营销统一中文语义映射 ====================

export const PO_SOURCE_META: Record<
  PurchaseOrder['source'],
  { label: string; tone: StatusTone; desc: string }
> = {
  MANUAL: { label: '手工采购', tone: 'neutral', desc: '采购专员按计划手工建单' },
  SHORTAGE_CONVERT: { label: '缺货转采', tone: 'special', desc: '由缺货订单一键转化触发，入库自动解锁订单' },
  REPLENISH_SUGGEST: { label: '补货建议', tone: 'info', desc: '系统扫描低安全水位触发建议补货' },
};

export const PO_STATUS_META: Record<
  PurchaseOrder['status'],
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '草稿待审', tone: 'neutral' },
  APPROVED: { label: '已审核', tone: 'info' },
  IN_TRANSIT: { label: '采购在途', tone: 'warning' },
  PARTIAL_RECEIVED: { label: '部分收货', tone: 'warning' },
  COMPLETED: { label: '已入库完成', tone: 'success' },
  CANCELLED: { label: '已撤销', tone: 'neutral' },
};

export const RECEIPT_WMS_STATUS_META: Record<
  PurchaseReceiptOrder['wmsStatus'],
  { label: string; tone: StatusTone }
> = {
  PENDING_WMS: { label: '待WMS收货入库', tone: 'warning' },
  RECEIVED_WMS: { label: 'WMS已入库确认', tone: 'success' },
};

export const PURCHASE_RETURN_STATUS_META: Record<
  PurchaseReturnOrder['status'],
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '草稿待审', tone: 'neutral' },
  APPROVED: { label: '已审待推仓', tone: 'info' },
  DISPATCHED_WMS: { label: '已推WMS待出库', tone: 'warning' },
  COMPLETED: { label: '已退厂出库', tone: 'success' },
  CANCELLED: { label: '已撤销', tone: 'neutral' },
};

export const CAMPAIGN_STATUS_META: Record<
  PromotionCampaign['status'],
  { label: string; tone: StatusTone }
> = {
  SCHEDULED: { label: '待开始', tone: 'info' },
  ACTIVE: { label: '进行中', tone: 'success' },
  PAUSED: { label: '已暂停(已释库)', tone: 'warning' },
  ENDED: { label: '已结束', tone: 'neutral' },
};

export const GWP_GRANT_MODE_META: Record<
  GwpPromotionAction['grantMode'],
  { label: string; tone: StatusTone }
> = {
  TOP_M_LIMITED: { label: '前M名限量赠', tone: 'special' },
  AMOUNT_THRESHOLD: { label: '满额加赠', tone: 'info' },
  QTY_THRESHOLD: { label: '满件加赠', tone: 'success' },
  MEMBER_GIFT: { label: '会员专属礼', tone: 'warning' },
};

// ==================== 统一 Dispatch + Toast 与安全辅助持久化 ====================

export function useSupplyPromoDispatch() {
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  return useCallback(
    <T = unknown>(
      action: OmsAction,
      options?: { successTitle?: string; errorTitle?: string; silent?: boolean },
    ): ActionResult<T> => {
      const res = dispatch<T>(action);
      if (!options?.silent) {
        pushToast({
          tone: res.ok ? 'success' : 'error',
          title: res.ok
            ? options?.successTitle ?? '操作执行成功'
            : options?.errorTitle ?? '业务校验未通过',
          description: res.message,
          actionDoc: res.primaryDoc,
          actionLabel: res.primaryDoc ? '联查单据' : undefined,
        });
      }
      return res;
    },
    [dispatch, pushToast],
  );
}

/**
 * 针对引擎尚未独立覆盖的采购营销辅助状态写操作（如草稿撤销、补录批次、采退建单与应收结算单同步、活动备案关联等），
 * 原子更新 Store、落盘操作审计日志并实时持久化到 localStorage
 */
export function mutateSupplyPromoStore(
  updater: (prev: OmsStoreState) => Partial<OmsStoreState>,
  audit: {
    action: string;
    summary: string;
    operator?: string;
    refDoc?: AuditLog['refDoc'];
  },
): void {
  const now = new Date().toISOString();
  const auditEntry: AuditLog = {
    id: `AUD-SP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    module: 'supply-promo',
    action: audit.action,
    operator: audit.operator ?? '供应链运营',
    refDoc: audit.refDoc,
    summary: audit.summary,
    createdAt: now,
  };

  useOmsStore.setState((prev) => {
    const snapshot = extractOmsState(prev);
    const patch = updater(snapshot);
    const nextOps = patch.ops ?? prev.ops;
    return {
      ...patch,
      ops: {
        ...nextOps,
        auditLogs: [auditEntry, ...nextOps.auditLogs].slice(0, 300),
      },
    };
  });

  const persisted = extractOmsState(useOmsStore.getState());
  savePersistedState(OMS_STATE_STORAGE_KEY, persisted);
}

// ==================== 共享视觉原语（对齐方案A现代精密运营质感） ====================

export function FormField({
  label,
  required,
  hint,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </label>
      {children}
      {error ? (
        <p className="text-[11px] text-rose-600">{error}</p>
      ) : hint ? (
        <p className="text-[11px] text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function DrawerSection({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/75 px-3.5 py-2">
        <h4 className="text-xs font-semibold text-slate-700">{title}</h4>
        {extra}
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

export function DrawerKvGrid({
  items,
  cols = 2,
}: {
  items: Array<{ label: string; value: ReactNode; mono?: boolean }>;
  cols?: 2 | 3;
}) {
  return (
    <dl
      className={
        cols === 3
          ? 'grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-3'
          : 'grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2'
      }
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11px] font-medium text-slate-400">{item.label}</dt>
          <dd
            className={
              item.mono
                ? 'mt-0.5 font-mono text-xs tabular-nums text-slate-800 break-all'
                : 'mt-0.5 text-[13px] text-slate-800 break-words'
            }
          >
            {item.value ?? '-'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AuditLogList({
  logs,
  emptyText = '暂无关联操作审计记录',
}: {
  logs: AuditLog[];
  emptyText?: string;
}) {
  if (logs.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
      {logs.slice(0, 20).map((log) => (
        <div key={log.id} className="px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-800">{log.summary}</span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
              {log.createdAt.replace('T', ' ').slice(0, 19)}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
            <span>操作人：{log.operator}</span>
            <span>·</span>
            <span className="font-mono">{log.action}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function MeterBar({
  percent,
  tone = 'info',
  className,
}: {
  percent: number;
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'special';
  className?: string;
}) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const barColor: Record<typeof tone, string> = {
    info: 'bg-[#1664FF]',
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    danger: 'bg-[#CB2634]',
    special: 'bg-[#1664FF]',
  };
  return (
    <div
      className={cn(
        'h-1.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/60',
        className,
      )}
    >
      <div
        className={cn('h-full rounded-full transition-all duration-300', barColor[tone])}
        style={{ width: `${safe}%` }}
      />
    </div>
  );
}

/** 根据日期生成采购模块确定性业务单号 */
export function buildDateDocNo(prefix: string, existingNos: string[]): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const matched = existingNos.filter((n) => n.startsWith(`${prefix}-${stamp}-`));
  const seq = matched.length + 1;
  return `${prefix}-${stamp}-${String(seq).padStart(4, '0')}`;
}
