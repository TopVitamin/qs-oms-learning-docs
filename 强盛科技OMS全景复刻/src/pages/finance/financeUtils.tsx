import type { ReactNode } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  OMS_STATE_STORAGE_KEY,
  savePersistedState,
} from '@/lib/storage';
import { formatCents, parseSafeYuanToCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  ApiMessageLog,
  AuditLog,
  ChannelPlatform,
  DocumentRef,
  EInvoiceStatus,
  FeeSplitRule,
  LogisticsReconciliationBill,
  OmsStoreState,
  OrderJourneyEvent,
  PlatformStatementBill,
  PurchaseSettlementBill,
  ReceivableBill,
  ReconciliationDiffCategory,
  ReconciliationRecord,
  RefundSettlementRecord,
  StatementBillCategory,
  StatusTone,
  ToastItem,
} from '@/types';

// ==================== 财务领域语义枚举与视觉映射 ====================

export const PLATFORM_FINANCE_META: Record<
  ChannelPlatform,
  { label: string; shortLabel: string; tone: StatusTone; defaultAccount: string }
> = {
  TMALL: { label: '天猫', shortLabel: '天猫', tone: 'danger', defaultAccount: '支付宝企业户(强盛天猫)' },
  JD: { label: '京东', shortLabel: '京东', tone: 'warning', defaultAccount: '京东钱包企业结算户' },
  DOUYIN: { label: '抖音', shortLabel: '抖音', tone: 'special', defaultAccount: '抖音聚合结算账户' },
  WECHAT_MINI: { label: '官网小程序', shortLabel: '小程序', tone: 'success', defaultAccount: '微信支付商户号(强盛官网)' },
  OFFLINE_STORE: { label: '线下体验店', shortLabel: '体验店', tone: 'info', defaultAccount: '门店POS聚合收银户' },
  B2B_DEALER: { label: '经销商代发', shortLabel: '经销商', tone: 'neutral', defaultAccount: '对公基本结算户' },
};

export const BILL_DIRECTION_META: Record<
  ReceivableBill['direction'],
  { label: string; shortLabel: string; tone: StatusTone }
> = {
  AR: { label: '应收单 (AR)', shortLabel: '应收', tone: 'info' },
  AP_REFUND: { label: '应退单 (AP)', shortLabel: '应退', tone: 'danger' },
};

export const BILL_AUDIT_META: Record<
  'DRAFT' | 'PENDING' | 'AUDITED',
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '草稿待审', tone: 'warning' },
  PENDING: { label: '待审核', tone: 'warning' },
  AUDITED: { label: '已审核', tone: 'success' },
};

export const RECEIVABLE_RECONCILE_META: Record<
  ReceivableBill['reconciliationStatus'],
  { label: string; tone: StatusTone }
> = {
  UNRECONCILED: { label: '待核销', tone: 'info' },
  MATCHED: { label: '已核销平账', tone: 'success' },
  DIFF_PENDING: { label: '核销差异', tone: 'warning' },
};

export const RECONCILIATION_STATUS_META: Record<
  ReconciliationRecord['status'],
  { label: string; tone: StatusTone }
> = {
  MATCHED: { label: '自动平账', tone: 'success' },
  DIFF_PENDING: { label: '待排查差异', tone: 'danger' },
  MANUALLY_CLOSED: { label: '人工调账闭环', tone: 'special' },
};

export const DIFF_CATEGORY_META: Record<
  ReconciliationDiffCategory,
  {
    code: ReconciliationDiffCategory;
    label: string;
    shortLabel: string;
    tone: StatusTone;
    color: string;
    description: string;
    suggestedAction: string;
  }
> = {
  MISSING_STATEMENT: {
    code: 'MISSING_STATEMENT',
    label: '未结算到账',
    shortLabel: '未结算到账',
    tone: 'info',
    color: '#1664FF',
    description: '订单已出库生成应收单，但对应平台货款结算流水尚未导入或买家未确认收货。',
    suggestedAction: '建议先在平台账单页导入对应渠道资金流水，或暂挂在途应收待次期平账。',
  },
  COMMISSION_MISMATCH: {
    code: 'COMMISSION_MISMATCH',
    label: '佣金超扣差异',
    shortLabel: '佣金超扣',
    tone: 'danger',
    color: '#CB2634',
    description: '平台实际扣收的技术服务费或类目佣金偏离店铺协议扣点（超容差阈值）。',
    suggestedAction: '核对平台类目扣点协议，发起商家后台申诉退差并手工调账挂应收。',
  },
  PROMO_SUBSIDY_GAP: {
    code: 'PROMO_SUBSIDY_GAP',
    label: '平台补贴缺口',
    shortLabel: '补贴未入账',
    tone: 'special',
    color: '#3B82F6',
    description: '平台百亿补贴/官方立减由平台次周单独打款，导致当期货款净实收小于净应收。',
    suggestedAction: '暂挂「其他应收款-平台营销补贴」并附凭证备注，待补贴打款后冲抵。',
  },
  REFUND_TIMING_LAG: {
    code: 'REFUND_TIMING_LAG',
    label: '退款跨期差异',
    shortLabel: '退款跨期',
    tone: 'warning',
    color: '#D97706',
    description: '当期售后已完成并生成应退单(AP_REFUND)，但平台资金扣回流水尚未出账。',
    suggestedAction: '核实退款通道执行状态，确认跨期差异后执行挂账或待次日流水回填冲销。',
  },
  FREIGHT_DIFF: {
    code: 'FREIGHT_DIFF',
    label: '运费超重差异',
    shortLabel: '运费差异',
    tone: 'neutral',
    color: '#64748B',
    description: '平台代扣快递续重或保价费用与订单预估运费存在差额。',
    suggestedAction: '联查「物流账单与运费对账」核对包裹称重明细，确认超重后调账入运费成本。',
  },
};

export const STATEMENT_CATEGORY_META: Record<
  StatementBillCategory,
  { label: string; shortLabel: string; direction: 'INCOME' | 'EXPENSE'; tone: StatusTone }
> = {
  GOODS_RECEIPT: { label: '商品货款实收', shortLabel: '货款实收', direction: 'INCOME', tone: 'success' },
  GOODS_REFUND: { label: '售后货款实退', shortLabel: '货款实退', direction: 'EXPENSE', tone: 'danger' },
  PLATFORM_COMMISSION: { label: '平台技术服务佣金', shortLabel: '平台佣金', direction: 'EXPENSE', tone: 'warning' },
  PROMO_FEE: { label: '平台满减与补贴分摊', shortLabel: '营销满减', direction: 'EXPENSE', tone: 'special' },
  FREIGHT_INSURANCE: { label: '退货运费险代扣', shortLabel: '运费险', direction: 'EXPENSE', tone: 'neutral' },
  INFLUENCER_COMMISSION: { label: '直播达人分佣', shortLabel: '达人分佣', direction: 'EXPENSE', tone: 'info' },
};

export const FEE_RULE_TYPE_META: Record<
  FeeSplitRule['feeType'],
  { label: string; tone: StatusTone }
> = {
  PLATFORM_COMMISSION: { label: '平台佣金/服务费', tone: 'warning' },
  PROMO_SUBSIDY: { label: '平台补贴/满减', tone: 'special' },
  EXPRESS_DEDUCTION: { label: '快递/运费险代扣', tone: 'neutral' },
  INFLUENCER_COMMISSION: { label: '直播达人分佣', tone: 'info' },
};

export const APPORTION_METHOD_META: Record<
  FeeSplitRule['apportionMethod'],
  { label: string; formula: string }
> = {
  BY_SKU_RECEIVABLE_RATIO: {
    label: '按SKU应收额占比分摊',
    formula: '⌊费用 × SKU应收额 / ΣSKU应收额⌋，末行吸收尾差',
  },
  BY_QTY_RATIO: {
    label: '按商品件数占比分摊',
    formula: '⌊费用 × SKU件数 / ΣSKU件数⌋，末行吸收尾差',
  },
};

export const REFUND_SETTLEMENT_STATUS_META: Record<
  RefundSettlementRecord['status'],
  { label: string; tone: StatusTone }
> = {
  PENDING_CONFIRM: { label: '待财务确认', tone: 'warning' },
  CONFIRMED: { label: '已确认打款', tone: 'success' },
  REJECTED: { label: '已驳回挂起', tone: 'danger' },
};

export const PURCHASE_SETTLEMENT_STATUS_META: Record<
  PurchaseSettlementBill['status'],
  { label: string; tone: StatusTone }
> = {
  UNSETTLED: { label: '未结算', tone: 'warning' },
  PARTIAL_SETTLED: { label: '部分结算', tone: 'info' },
  SETTLED: { label: '已结清', tone: 'success' },
};

export const LOGISTICS_BILL_STATUS_META: Record<
  LogisticsReconciliationBill['status'],
  { label: string; tone: StatusTone }
> = {
  PENDING: { label: '待核对', tone: 'info' },
  MATCHED: { label: '无差异待结', tone: 'success' },
  DISPUTED: { label: '超重复议中', tone: 'danger' },
  SETTLED: { label: '已核销结算', tone: 'neutral' },
};

export const EINVOICE_STATUS_META: Record<
  EInvoiceStatus,
  { label: string; tone: StatusTone }
> = {
  PENDING_ISSUE: { label: '待开具蓝票', tone: 'info' },
  ISSUING: { label: '税控开具中', tone: 'info' },
  ISSUED_BLUE: { label: '已开数电蓝票', tone: 'success' },
  ISSUE_FAILED: { label: '开票异常失败', tone: 'danger' },
  RED_PENDING: { label: '待红冲确认', tone: 'warning' },
  RED_ISSUED: { label: '已开数电红票', tone: 'danger' },
  REVERSED_BY_RED: { label: '已被红冲作废', tone: 'neutral' },
};

export const PUSH_STATUS_META: Record<
  'NOT_PUSHED' | 'PUSHED' | 'FAILED',
  { label: string; tone: StatusTone }
> = {
  NOT_PUSHED: { label: '未回传', tone: 'neutral' },
  PUSHED: { label: '已回传平台', tone: 'success' },
  FAILED: { label: '回传失败', tone: 'danger' },
};

export const SELLER_COMPANY_CONFIG = {
  sellerName: '深圳强盛科技股份有限公司',
  sellerTaxNo: '91440300MA5QS8810X',
  sellerAddressPhone: '深圳市南山区高新南九道强盛科技大厦18层 0755-86221888',
  sellerBankAccount: '招商银行深圳高新园支行 7559 0882 1010 908',
  defaultIssuer: '沈佳宜',
  defaultReviewer: '周致远',
  hardwareTaxRateBP: 1300,
  serviceTaxRateBP: 600,
} as const;

export const PERIOD_MONTH_OPTIONS = [
  { value: '2026-11', label: '2026-11（已关账）' },
  { value: '2026-12', label: '2026-12（当前账期）' },
  { value: '2027-01', label: '2027-01（下期预备）' },
];

// ==================== 金额解析与人民币大写转换 ====================

export function yuanTextToCents(text: string): number {
  const parsed = parseSafeYuanToCents(text, { allowNegative: true });
  return parsed.ok ? parsed.cents : 0;
}

export function centsToYuanText(cents: number | undefined): string {
  const safe = typeof cents === 'number' && Number.isFinite(cents) ? cents : 0;
  return (safe / 100).toFixed(2);
}

/**
 * 整数分转标准人民币大写（供仿真实数电发票票面使用）
 * 如：64800 -> '陆佰肆拾捌元整'，-49800 -> '（负数）肆佰玖拾捌元整'，12345 -> '壹佰贰拾叁元肆角伍分'
 */
export function centsToChineseUppercase(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  if (safe === 0) return '零元整';

  const isNegative = safe < 0;
  const absCents = Math.abs(safe);
  const integerYuan = Math.floor(absCents / 100);
  const jiao = Math.floor((absCents % 100) / 10);
  const fen = absCents % 10;

  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
  const smallUnits = ['', '拾', '佰', '仟'];
  const bigUnits = ['', '万', '亿', '兆'];

  let intPart = '';
  if (integerYuan === 0) {
    intPart = '';
  } else {
    const str = String(integerYuan);
    const groups: string[] = [];
    for (let i = str.length; i > 0; i -= 4) {
      groups.unshift(str.slice(Math.max(0, i - 4), i));
    }

    let needZero = false;
    groups.forEach((group, groupIdx) => {
      const unitIdx = groups.length - 1 - groupIdx;
      const numVal = Number(group);
      if (numVal === 0) {
        if (intPart.length > 0) needZero = true;
        return;
      }
      if (needZero) {
        intPart += '零';
        needZero = false;
      }
      let groupStr = '';
      let zeroInside = false;
      for (let i = 0; i < group.length; i += 1) {
        const d = Number(group[i]);
        const pos = group.length - 1 - i;
        if (d === 0) {
          if (groupStr.length > 0 || (intPart.length > 0 && i === 0)) {
            zeroInside = true;
          }
        } else {
          if (zeroInside) {
            groupStr += '零';
            zeroInside = false;
          }
          groupStr += digits[d] + smallUnits[pos];
        }
      }
      intPart += groupStr + bigUnits[unitIdx];
    });
    intPart += '元';
  }

  let decPart = '';
  if (jiao === 0 && fen === 0) {
    decPart = '整';
  } else if (jiao === 0 && fen > 0) {
    decPart = `${intPart ? '零' : ''}${digits[fen]}分`;
  } else if (jiao > 0 && fen === 0) {
    decPart = `${digits[jiao]}角整`;
  } else {
    decPart = `${digits[jiao]}角${digits[fen]}分`;
  }

  return `${isNegative ? '（负数）' : ''}${intPart}${decPart}`;
}

/** 校验某账期（可选指定店铺）是否已月度关账锁定 */
export function isPeriodLocked(
  state: OmsStoreState,
  periodMonth: string,
  shopId?: string,
): boolean {
  return state.finance.periodClosings.some(
    (pc) =>
      pc.periodMonth === periodMonth &&
      pc.status === 'CLOSED' &&
      (pc.shopId === 'ALL' || (shopId !== undefined && pc.shopId === shopId)),
  );
}

/** 获取指定应收/应退单展示金额（AP_REFUND 视作负向额展示） */
export function getSignedBillAmountCents(bill: ReceivableBill): number {
  return bill.direction === 'AP_REFUND'
    ? -Math.abs(bill.totalAmountCents)
    : Math.abs(bill.totalAmountCents);
}

/** 计算单据未核销差额（已核销 - 应收/应退基准） */
export function getUnreconciledGapCents(bill: ReceivableBill): number {
  if (bill.reconciliationStatus === 'MATCHED') return 0;
  if (bill.direction === 'AP_REFUND') {
    return -(Math.abs(bill.totalAmountCents) - Math.abs(bill.reconciledAmountCents));
  }
  return bill.reconciledAmountCents - bill.totalAmountCents;
}

// ==================== Store 持久化助手与统一 Toast ====================

export function pushFinanceToast(
  tone: ToastItem['tone'],
  title: string,
  description?: string,
  actionDoc?: DocumentRef,
): void {
  useUiStore.getState().pushToast({
    tone,
    title,
    description,
    actionDoc,
    actionLabel: actionDoc ? '查看单据' : undefined,
  });
}

export function notifyFinanceResult(result: ActionResult, successTitle?: string): void {
  pushFinanceToast(
    result.ok ? 'success' : 'error',
    result.ok ? successTitle ?? '操作执行成功' : '操作被规则拦截',
    result.message,
    result.primaryDoc,
  );
}

/**
 * 财务中心辅助变更持久化工具（用于无专属 OmsAction 的审单/改账期/分类字典/采购付款/超重争议/部分红冲等操作）
 * 严格同步写入 Zustand Store、审计日志与 localStorage，确保一键重置可 100% 还原。
 */
export function updateFinanceSlice(
  updater: (prev: OmsStoreState['finance'], full: OmsStoreState) => OmsStoreState['finance'],
  options?: {
    audit?: { action: string; summary: string; operator?: string; refDoc?: DocumentRef };
    apiLog?: Omit<ApiMessageLog, 'id' | 'logNo' | 'retryCount' | 'durationMs' | 'createdAt'>;
    journeyEvent?: Omit<OrderJourneyEvent, 'id' | 'timestamp'>;
    bumpSequenceKey?: string;
  },
): void {
  const ts = new Date().toISOString();
  useOmsStore.setState((state) => {
    const fullSnapshot = extractOmsState(state);
    const nextFinance = updater(state.finance, fullSnapshot);

    const nextSeqCounters = { ...state.meta.sequenceCounters };
    if (options?.bumpSequenceKey) {
      nextSeqCounters[options.bumpSequenceKey] =
        (nextSeqCounters[options.bumpSequenceKey] ?? 100) + 1;
    }

    const nextAuditLogs: AuditLog[] = options?.audit
      ? [
          {
            id: `aud-fin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            module: 'finance',
            action: options.audit.action,
            operator: options.audit.operator ?? '沈佳宜',
            operatorRole: '业财结算经理',
            refDoc: options.audit.refDoc,
            summary: options.audit.summary,
            createdAt: ts,
          },
          ...state.ops.auditLogs,
        ]
      : state.ops.auditLogs;

    const nextApiLogs: ApiMessageLog[] = options?.apiLog
      ? [
          {
            ...options.apiLog,
            id: `api-fin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            logNo: `API-${ts.slice(0, 10).replace(/-/g, '')}-${String(
              state.ops.apiLogs.length + 1,
            ).padStart(4, '0')}`,
            retryCount: 0,
            durationMs: 38,
            createdAt: ts,
          },
          ...state.ops.apiLogs,
        ]
      : state.ops.apiLogs;

    const nextJourneyEvents: OrderJourneyEvent[] = options?.journeyEvent
      ? [
          ...state.orders.journeyEvents,
          {
            ...options.journeyEvent,
            id: `jev-fin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            timestamp: ts,
          },
        ]
      : state.orders.journeyEvents;

    return {
      meta: options?.bumpSequenceKey
        ? { ...state.meta, sequenceCounters: nextSeqCounters }
        : state.meta,
      finance: nextFinance,
      orders: options?.journeyEvent
        ? { ...state.orders, journeyEvents: nextJourneyEvents }
        : state.orders,
      ops:
        options?.audit || options?.apiLog
          ? { ...state.ops, auditLogs: nextAuditLogs, apiLogs: nextApiLogs }
          : state.ops,
    };
  });

  const snapshot = extractOmsState(useOmsStore.getState());
  savePersistedState(OMS_STATE_STORAGE_KEY, snapshot, CURRENT_SCHEMA_VERSION);
}

/** 获取指定订单/单号的平台账单集合 */
export function groupStatementsByPlatformOrder(statements: PlatformStatementBill[]) {
  const map = new Map<
    string,
    {
      key: string;
      shopId: string;
      platform: ChannelPlatform;
      platformOrderNo: string;
      periodMonth: string;
      channelAccountName: string;
      goodsReceiptCents: number;
      goodsRefundCents: number;
      commissionCents: number;
      promoFeeCents: number;
      freightInsCents: number;
      netReceivedCents: number;
      matchedReconciliationId?: string;
      latestSettledAt: string;
      statements: PlatformStatementBill[];
    }
  >();

  for (const st of statements) {
    const key = `${st.shopId}::${st.platformOrderNo}`;
    const existing = map.get(key) ?? {
      key,
      shopId: st.shopId,
      platform: st.platform,
      platformOrderNo: st.platformOrderNo,
      periodMonth: st.periodMonth,
      channelAccountName: st.channelAccountName,
      goodsReceiptCents: 0,
      goodsRefundCents: 0,
      commissionCents: 0,
      promoFeeCents: 0,
      freightInsCents: 0,
      netReceivedCents: 0,
      matchedReconciliationId: st.matchedReconciliationId,
      latestSettledAt: st.settledAt,
      statements: [],
    };

    existing.statements.push(st);
    if (st.matchedReconciliationId && !existing.matchedReconciliationId) {
      existing.matchedReconciliationId = st.matchedReconciliationId;
    }
    if (st.settledAt > existing.latestSettledAt) {
      existing.latestSettledAt = st.settledAt;
    }

    switch (st.billCategory) {
      case 'GOODS_RECEIPT':
        existing.goodsReceiptCents += st.amountCents;
        break;
      case 'GOODS_REFUND':
        existing.goodsRefundCents += st.amountCents;
        break;
      case 'PLATFORM_COMMISSION':
      case 'INFLUENCER_COMMISSION':
        existing.commissionCents += st.amountCents;
        break;
      case 'PROMO_FEE':
        existing.promoFeeCents += st.amountCents;
        break;
      case 'FREIGHT_INSURANCE':
        existing.freightInsCents += st.amountCents;
        break;
    }
    existing.netReceivedCents += st.amountCents;
    map.set(key, existing);
  }

  return Array.from(map.values()).sort((a, b) =>
    b.latestSettledAt.localeCompare(a.latestSettledAt),
  );
}

// ==================== 财务通用精密 UI 原语 ====================

export function AmountText({
  cents,
  showPlus = false,
  highlightZero = false,
  positiveEmerald = false,
  className,
}: {
  cents: number;
  showPlus?: boolean;
  highlightZero?: boolean;
  positiveEmerald?: boolean;
  className?: string;
}) {
  const isNegative = cents < 0;
  const isZero = cents === 0;
  return (
    <span
      className={cn(
        'tabular-nums font-medium whitespace-nowrap',
        isNegative
          ? 'text-rose-600'
          : isZero && highlightZero
            ? 'text-slate-400 font-normal'
            : positiveEmerald && cents > 0
              ? 'text-emerald-700'
              : 'text-slate-900',
        className,
      )}
    >
      {formatCents(cents, { showPlus })}
    </span>
  );
}

export function FinanceSection({
  title,
  extra,
  children,
  className,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-slate-200/80 bg-white',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/75 px-3.5 py-2">
        <h4 className="text-xs font-semibold text-slate-700">{title}</h4>
        {extra}
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

export function FinanceKvGrid({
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
                ? 'mt-0.5 break-all font-mono text-xs tabular-nums text-slate-800'
                : 'mt-0.5 break-words text-[13px] text-slate-800'
            }
          >
            {item.value ?? '-'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function FinanceFormField({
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
      <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
        <span>{label}</span>
        {required && <span className="text-rose-500">*</span>}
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
