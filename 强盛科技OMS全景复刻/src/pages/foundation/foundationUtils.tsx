import { useCallback, type ReactNode } from 'react';
import { OMS_STATE_STORAGE_KEY, savePersistedState } from '@/lib/storage';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  AuditLog,
  BusinessPartner,
  ChannelPlatform,
  ChannelType,
  Company,
  CompanyOrgNode,
  CustomerProfile,
  LogicalWarehouseType,
  LogisticsCarrier,
  OmsAction,
  OmsStoreState,
  Shop,
  StatusTone,
  TagDefinition,
  WarehouseType,
} from '@/types';

// ==================== 基础中心统一中文枚举与语义映射 ====================

export const PLATFORM_LABEL_MAP: Record<ChannelPlatform, string> = {
  TMALL: '天猫旗舰',
  JD: '京东自营',
  DOUYIN: '抖音直播',
  WECHAT_MINI: '官网小程序',
  OFFLINE_STORE: '线下体验店',
  B2B_DEALER: '经销商代发',
};

export const PLATFORM_TONE_MAP: Record<ChannelPlatform, StatusTone> = {
  TMALL: 'danger',
  JD: 'info',
  DOUYIN: 'special',
  WECHAT_MINI: 'success',
  OFFLINE_STORE: 'warning',
  B2B_DEALER: 'neutral',
};

export const CHANNEL_TYPE_LABEL_MAP: Record<ChannelType, string> = {
  PUBLIC: '公域电商',
  PRIVATE: '品牌私域',
  O2O: '门店O2O',
  DEALER: 'B2B分销',
};

export const BUSINESS_MODE_LABEL_MAP: Record<Shop['businessMode'], string> = {
  SELF_OPERATED: '自营直管',
  POP_FLAGSHIP: 'POP官方旗舰',
  LIVE_COMMERCE: '内容直播电商',
  O2O_RETAIL: '门店即时零售',
  B2B_DROP: '经销商一件代发',
};

export const ORG_TYPE_META: Record<
  CompanyOrgNode['orgType'],
  { label: string; tone: StatusTone }
> = {
  GROUP: { label: '集团总部', tone: 'special' },
  DEPARTMENT: { label: '职能部门', tone: 'info' },
  REGION: { label: '区域事业部', tone: 'warning' },
  STORE_TEAM: { label: '体验店运营组', tone: 'success' },
  AUDIT_GROUP: { label: '专业审单组', tone: 'neutral' },
};

export const PROCUREMENT_MODE_LABEL: Record<Company['procurementMode'], string> = {
  CENTRALIZED: '集团统采',
  INDEPENDENT: '子公司自采',
};

export const COOPERATION_MODE_LABEL: Record<BusinessPartner['cooperationMode'], string> = {
  DIRECT_PURCHASE: '直采经销',
  CONSIGNMENT: '代销寄售',
  DROPSHIP: '一件代发',
  WHOLESALE: '批量经销',
};

export const SETTLEMENT_TERMS_LABEL: Record<BusinessPartner['settlementTerms'], string> = {
  PREPAID: '款到发货(预付)',
  MONTHLY_30: '月结30天',
  MONTHLY_60: '月结60天',
};

export const MEMBER_LEVEL_META: Record<
  CustomerProfile['memberLevel'],
  { label: string; tone: StatusTone }
> = {
  NORMAL: { label: '普通会员', tone: 'neutral' },
  SILVER: { label: '白银会员', tone: 'info' },
  GOLD: { label: '黄金会员', tone: 'warning' },
  BLACK_GOLD: { label: '黑金会员', tone: 'special' },
};

export const WAREHOUSE_TYPE_META: Record<WarehouseType, { label: string; tone: StatusTone }> = {
  CENTRAL_WAREHOUSE: { label: '中心大仓', tone: 'info' },
  REGIONAL_WAREHOUSE: { label: '区域大仓', tone: 'success' },
  STORE_WAREHOUSE: { label: '线下门店仓', tone: 'special' },
};

export const REGION_GROUP_LABEL: Record<
  'EAST_CHINA' | 'NORTH_CHINA' | 'SOUTH_CHINA' | 'STORE_O2O',
  string
> = {
  EAST_CHINA: '华东大区',
  NORTH_CHINA: '华北大区',
  SOUTH_CHINA: '华南大区',
  STORE_O2O: '同城门店网点',
};

export const LOGICAL_TYPE_META: Record<
  LogicalWarehouseType,
  { label: string; tone: StatusTone; desc: string }
> = {
  GOOD_SUPPLY: { label: '正品供货仓', tone: 'success', desc: '参与全渠道正常销售与寻仓履约' },
  PROMO_RESERVE: { label: '大促备货仓', tone: 'special', desc: '专供直播/大促活动锁库池' },
  DEFECTIVE: { label: '残次品仓', tone: 'danger', desc: '不可售隔离仓，同实体仓严格限设1个' },
};

export const CARRIER_SERVICE_LABEL: Record<LogisticsCarrier['serviceType'], string> = {
  EXPRESS: '快递标快',
  INTRA_CITY: '同城闪送',
  TRUNK_FREIGHT: '干线快运',
};

export const TAG_TARGET_LABEL: Record<
  TagDefinition['applyTargets'][number],
  string
> = {
  SALES_ORDER: '销售订单',
  FULFILLMENT: '履约发货单',
  AFTER_SALES: '逆向售后单',
  CUSTOMER: '客户档案',
};

export const STATUS_TONE_OPTIONS: Array<{ value: StatusTone; label: string }> = [
  { value: 'neutral', label: '中性灰 (neutral)' },
  { value: 'info', label: '信息蓝 (info)' },
  { value: 'success', label: '成功绿 (success)' },
  { value: 'warning', label: '预警琥珀 (warning)' },
  { value: 'danger', label: '高危玫红 (danger)' },
  { value: 'special', label: '专属靛紫 (special)' },
];

// ==================== 统一 Dispatch + Toast 封装 ====================

export function useFoundationDispatch() {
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
            ? options?.successTitle ?? '保存成功'
            : options?.errorTitle ?? '操作被拦截',
          description: res.message,
          actionDoc: res.primaryDoc,
          actionLabel: res.primaryDoc ? '查看单据' : undefined,
        });
      }
      return res;
    },
    [dispatch, pushToast],
  );
}

/**
 * 针对暂未纳入 MASTER_UPSERT_ENTITY 枚举的 5 类辅助主数据表
 * （regionalWarehouses / regionWarehouseRules / regions / tagGroups / customers）
 * 原子更新 Store、写入审计日志并同步持久化至 localStorage
 */
export function updateAuxiliaryMaster(
  updater: (master: OmsStoreState['master']) => OmsStoreState['master'],
  audit: { action: string; summary: string; operator?: string },
): void {
  const now = new Date().toISOString();
  const auditEntry: AuditLog = {
    id: `AUD-FND-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    module: 'foundation',
    action: audit.action,
    operator: audit.operator ?? '主数据管理员',
    summary: audit.summary,
    createdAt: now,
  };

  useOmsStore.setState((prev) => ({
    master: updater(prev.master),
    ops: {
      ...prev.ops,
      auditLogs: [auditEntry, ...prev.ops.auditLogs].slice(0, 300),
    },
  }));

  const snapshot = extractOmsState(useOmsStore.getState());
  savePersistedState(OMS_STATE_STORAGE_KEY, snapshot);
}

// ==================== 公共布局与抽屉小原语 ====================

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
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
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
  emptyText = '暂无该模块的操作审计记录',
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
