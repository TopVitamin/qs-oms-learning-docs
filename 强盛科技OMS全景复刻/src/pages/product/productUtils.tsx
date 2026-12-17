import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  apportionCentsByWeights,
  allocateBasisPointsLargestRemainder,
} from '@/engine/helpers';
import { parseSafeYuanToCents } from '@/lib/format';
import {
  CURRENT_SCHEMA_VERSION,
  OMS_STATE_STORAGE_KEY,
  savePersistedState,
} from '@/lib/storage';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  AuditLog,
  BaseMaterial,
  BundleComponent,
  ChannelPlatform,
  MaterialCategory,
  OmsStoreState,
  SalesProductType,
  StatusTone,
} from '@/types';

// ==================== 领域标签与语义色盘映射 ====================

export const MATERIAL_TYPE_META: Record<
  MaterialCategory,
  { label: string; tone: StatusTone }
> = {
  FINISHED: { label: '成品', tone: 'info' },
  SEMI_FINISHED: { label: '半成品', tone: 'info' },
  ACCESSORY: { label: '配件', tone: 'neutral' },
  GIFT: { label: '赠品', tone: 'special' },
  PACKAGING: { label: '包材', tone: 'warning' },
  CONSUMABLE: { label: '耗材', tone: 'neutral' },
  GIFT_BOX: { label: '礼盒', tone: 'special' },
  VIRTUAL: { label: '虚拟商品', tone: 'special' },
  VIRTUAL_CARD: { label: '电子卡券', tone: 'special' },
};

export const SALES_TYPE_META: Record<
  SalesProductType,
  { label: string; tone: StatusTone }
> = {
  SINGLE: { label: '单品', tone: 'neutral' },
  BUNDLE: { label: '组合礼盒', tone: 'special' },
  MULTI_CHOICE: { label: '多选一福袋', tone: 'warning' },
  VIRTUAL: { label: '虚拟延保', tone: 'info' },
};

export const PLATFORM_META: Record<
  ChannelPlatform,
  { label: string; tone: StatusTone }
> = {
  TMALL: { label: '天猫', tone: 'danger' },
  JD: { label: '京东', tone: 'warning' },
  DOUYIN: { label: '抖音', tone: 'special' },
  WECHAT_MINI: { label: '官网小程序', tone: 'success' },
  OFFLINE_STORE: { label: '线下体验店', tone: 'info' },
  B2B_DEALER: { label: '经销商代发', tone: 'neutral' },
};

export const SYNC_STATUS_META: Record<
  'SYNCED' | 'PENDING' | 'FAILED',
  { label: string; tone: StatusTone }
> = {
  SYNCED: { label: '已同步', tone: 'success' },
  PENDING: { label: '待同步', tone: 'info' },
  FAILED: { label: '同步失败', tone: 'danger' },
};

export const MATCH_STATUS_META: Record<
  'MATCHED' | 'UNMAPPED' | 'CONFLICT',
  { label: string; tone: StatusTone }
> = {
  MATCHED: { label: '已匹配', tone: 'success' },
  UNMAPPED: { label: '未匹配失败', tone: 'danger' },
  CONFLICT: { label: '编码冲突', tone: 'warning' },
};

export const PRICE_AUDIT_META: Record<
  'DRAFT' | 'AUDITED' | 'EXPIRED',
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '草稿待审', tone: 'warning' },
  AUDITED: { label: '已审核生效', tone: 'success' },
  EXPIRED: { label: '已失效', tone: 'neutral' },
};

export const INPUT_TYPE_LABEL: Record<
  'TEXT' | 'SINGLE_SELECT' | 'MULTI_SELECT' | 'NUMBER',
  string
> = {
  TEXT: '单行文本',
  SINGLE_SELECT: '单选枚举',
  MULTI_SELECT: '多选枚举',
  NUMBER: '数值录入',
};

// ==================== 套装分摊计算（与 orderEngine.ts 保持100%同口径） ====================

export interface BundleTrialRow {
  baseMaterialCode: string;
  materialName: string;
  qty: number;
  unitStandardPriceCents: number;
  lineStandardTotalCents: number;
  shareRatioBP: number;
  apportionedCents: number;
  isTailRow: boolean;
}

export interface BundleTrialCalculation {
  rows: BundleTrialRow[];
  sumStandardCents: number;
  sumShareBP: number;
  sumApportionedCents: number;
  isRatioValid: boolean;
  usedCustomBP: boolean;
}

/**
 * 计算组合套装各子件标准价占比万分比（严格归一至 10000bp）
 */
export function calcDefaultShareBPByStdPrice(
  components: BundleComponent[],
  materials: BaseMaterial[],
): number[] {
  const weights = components.map((comp) => {
    const mat = materials.find((m) => m.code === comp.baseMaterialCode);
    const stdUnit = mat?.standardPriceCents ?? 0;
    return Math.max(1, stdUnit * Math.max(1, comp.qty));
  });
  return allocateBasisPointsLargestRemainder(weights, 10000);
}

/**
 * 组合套装实时成交价分摊试算（严格复现 orderEngine.ts 整数分向下取整+末行尾差兜底逻辑）
 */
export function computeBundleTrialApportionment(
  components: BundleComponent[],
  materials: BaseMaterial[],
  dealTotalCents: number,
): BundleTrialCalculation {
  if (components.length === 0) {
    return {
      rows: [],
      sumStandardCents: 0,
      sumShareBP: 0,
      sumApportionedCents: 0,
      isRatioValid: false,
      usedCustomBP: false,
    };
  }

  const rawRows = components.map((comp) => {
    const mat = materials.find((m) => m.code === comp.baseMaterialCode);
    const unitStd = mat?.standardPriceCents ?? 0;
    const safeQty = Math.max(1, Math.floor(comp.qty || 1));
    const lineStd = unitStd * safeQty;
    const stdWeight = Math.max(1, lineStd);
    return {
      comp,
      mat,
      unitStd,
      safeQty,
      lineStd,
      stdWeight,
    };
  });

  const sumStandardCents = rawRows.reduce((acc, r) => acc + r.lineStd, 0);
  const defaultBps = allocateBasisPointsLargestRemainder(
    rawRows.map((r) => r.stdWeight),
    10000,
  );

  const resolvedBps = rawRows.map((r, idx) =>
    typeof r.comp.shareRatioBP === 'number' && Number.isFinite(r.comp.shareRatioBP)
      ? Math.round(r.comp.shareRatioBP)
      : defaultBps[idx],
  );
  const sumShareBP = resolvedBps.reduce((acc, bp) => acc + bp, 0);
  const isRatioValid = sumShareBP === 10000 && rawRows.every((r) => r.safeQty > 0);
  const hasExplicitValidBp =
    rawRows.every(
      (r) => typeof r.comp.shareRatioBP === 'number' && Number.isFinite(r.comp.shareRatioBP) && r.comp.shareRatioBP >= 0,
    ) && sumShareBP === 10000;
  const usedCustomBP =
    hasExplicitValidBp && rawRows.some((_r, idx) => resolvedBps[idx] !== defaultBps[idx]);

  const weights = rawRows.map((r) =>
    usedCustomBP ? Math.round(r.comp.shareRatioBP!) : r.stdWeight,
  );
  const apportioned = apportionCentsByWeights(Math.max(0, Math.round(dealTotalCents)), weights);

  const rows: BundleTrialRow[] = rawRows.map((r, idx) => ({
    baseMaterialCode: r.comp.baseMaterialCode,
    materialName: r.mat?.name ?? r.comp.baseMaterialCode,
    qty: r.safeQty,
    unitStandardPriceCents: r.unitStd,
    lineStandardTotalCents: r.lineStd,
    shareRatioBP: resolvedBps[idx],
    apportionedCents: apportioned[idx] ?? 0,
    isTailRow: idx === rawRows.length - 1 && rawRows.length > 1,
  }));

  const sumApportionedCents = rows.reduce((acc, r) => acc + r.apportionedCents, 0);

  return {
    rows,
    sumStandardCents,
    sumShareBP,
    sumApportionedCents,
    isRatioValid,
    usedCustomBP,
  };
}

// ==================== Store 持久化变更与 Toast 通知助手 ====================

/**
 * 用于无专属 OmsAction 的商品中心附属台账（分类/品牌/属性/包装单位/条码变更/店铺目录）
 * 安全更新 Zustand Store、写入操作日志并同步持久化至 localStorage，重置时可纯净还原。
 */
export function updateProductSlice(
  updater: (prev: OmsStoreState['product']) => OmsStoreState['product'],
  audit?: { action: string; summary: string; operator?: string },
): void {
  const ts = new Date().toISOString();
  useOmsStore.setState((state) => {
    const nextProduct = updater(state.product);
    const nextAuditLogs: AuditLog[] = audit
      ? [
          {
            id: `aud-prod-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            module: 'product',
            action: audit.action,
            operator: audit.operator ?? '商品运营',
            summary: audit.summary,
            createdAt: ts,
          },
          ...state.ops.auditLogs,
        ]
      : state.ops.auditLogs;

    return {
      product: nextProduct,
      ops: audit ? { ...state.ops, auditLogs: nextAuditLogs } : state.ops,
    };
  });

  const snapshot = extractOmsState(useOmsStore.getState());
  savePersistedState(OMS_STATE_STORAGE_KEY, snapshot, CURRENT_SCHEMA_VERSION);
}

/** 将分值表单字符串（元）安全转为整数分（拒绝 Infinity / 越界数值） */
export function yuanTextToCents(text: string): number {
  const parsed = parseSafeYuanToCents(text);
  return parsed.ok ? parsed.cents : 0;
}

/** 整数分转为表单元字符串（两位小数） */
export function centsToYuanText(cents: number | undefined): string {
  const safe = typeof cents === 'number' && Number.isFinite(cents) ? cents : 0;
  return (safe / 100).toFixed(2);
}

/** 计算毛利率百分比字符串 */
export function formatMarginPercent(saleCents: number, costCents: number): string {
  if (!Number.isFinite(saleCents) || saleCents <= 0) return '0.0%';
  const margin = ((saleCents - costCents) / saleCents) * 100;
  return `${margin.toFixed(1)}%`;
}

/** 统一 Toast 反馈分发结果 */
export function notifyActionResult(result: ActionResult, successTitle?: string): void {
  useUiStore.getState().pushToast({
    tone: result.ok ? 'success' : 'error',
    title: result.ok ? successTitle ?? '操作成功' : '操作被拦截',
    description: result.message,
  });
}

// ==================== 统一轻量布局原语（与方案A / DocumentDrawerHost 风格一致） ====================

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
    <div className="rounded-lg bg-[#FAFBFD] p-4 ring-1 ring-[#EEF1F6]">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-3.5 w-[3px] rounded-full bg-[#1664FF]" aria-hidden="true" />
          <h4 className="text-[13px] font-semibold text-[#1D2129]">{title}</h4>
        </div>
        {extra}
      </div>
      <div>{children}</div>
    </div>
  );
}

export function DrawerKvGrid({
  items,
  cols = 2,
}: {
  items: Array<{ label: string; value: ReactNode; mono?: boolean; alignRight?: boolean }>;
  cols?: 2 | 3;
}) {
  return (
    <dl
      className={
        cols === 3
          ? 'grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-3'
          : 'grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2'
      }
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11.5px] font-normal text-[#86909C]">{item.label}</dt>
          <dd
            className={[
              'mt-1 break-words font-medium text-[#1D2129]',
              item.mono
                ? 'text-[13px] tabular-nums'
                : 'text-[13px]',
              item.alignRight ? 'tabular-nums' : '',
            ].join(' ')}
          >
            {item.value ?? '-'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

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
  const autoId = useId();
  const descId = error || hint ? `${autoId}-desc` : undefined;
  let control: ReactNode = children;
  let resolvedId: string | undefined;
  if (isValidElement<Record<string, unknown>>(children)) {
    const existingId = typeof children.props.id === 'string' ? children.props.id : undefined;
    resolvedId = existingId ?? autoId;
    control = cloneElement(children as ReactElement<Record<string, unknown>>, {
      ...(existingId ? {} : { id: resolvedId }),
      ...(descId ? { 'aria-describedby': descId } : {}),
    });
  }

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={resolvedId}
        className="flex items-center gap-1 text-xs font-medium text-[#4E5969]"
      >
        {required && <span className="text-[#F53F3F]">*</span>}
        <span>{label}</span>
      </label>
      {control}
      {error ? (
        <p id={descId} className="text-[11px] text-[#F53F3F]">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[11px] text-[#6B7785]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
