import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/cn';
import { OMS_STATE_STORAGE_KEY, savePersistedState } from '@/lib/storage';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  AlertRule,
  ApiInterfaceName,
  AuditLog,
  ChannelPlatform,
  ExternalSystemBinding,
  OmsAction,
  OmsStoreState,
  RawPlatformOrder,
  StatusTone,
  WmsResultCategory,
  WmsResultRecord,
} from '@/types';

// ==================== 接口与监控中心统一语义映射 ====================

export const PLATFORM_META: Record<ChannelPlatform, { label: string; tone: StatusTone }> = {
  TMALL: { label: '天猫旗舰', tone: 'danger' },
  JD: { label: '京东自营', tone: 'info' },
  DOUYIN: { label: '抖音直播', tone: 'special' },
  WECHAT_MINI: { label: '官网小程序', tone: 'success' },
  OFFLINE_STORE: { label: '线下体验店', tone: 'warning' },
  B2B_DEALER: { label: '经销商代发', tone: 'neutral' },
};

export const RAW_CONVERT_STATUS_META: Record<
  RawPlatformOrder['convertStatus'],
  { label: string; tone: StatusTone }
> = {
  CONVERTED: { label: '已转标准单', tone: 'success' },
  FAILED: { label: '转换失败', tone: 'danger' },
  MODIFIED_PENDING: { label: '改单待同步', tone: 'warning' },
};

export const WMS_CATEGORY_META: Record<
  WmsResultCategory,
  { label: string; shortLabel: string; tone: StatusTone; desc: string }
> = {
  SHIPMENT_OUTBOUND: {
    label: '发货结果单',
    shortLabel: '发货结果',
    tone: 'info',
    desc: '驱动履约单出库、实扣库存并绑定高值SN唯一码',
  },
  RETURN_INBOUND: {
    label: '退货结果单',
    shortLabel: '退货结果',
    tone: 'special',
    desc: '驱动售后逆向单签收进入逐单扫码质检池',
  },
  PURCHASE_OR_TRANSFER: {
    label: '采购与调拨出入库结果单',
    shortLabel: '采调出入库',
    tone: 'success',
    desc: '驱动采购入库解锁缺货单或调拨在途收货入账',
  },
  STOCKTAKE_RESULT: {
    label: '盘点与状态变更结果单',
    shortLabel: '盘点与变更',
    tone: 'warning',
    desc: '核对WMS实盘差异并触发账实调整入账',
  },
};

export const WMS_CONVERT_STATUS_META: Record<
  WmsResultRecord['convertStatus'],
  { label: string; tone: StatusTone }
> = {
  PENDING: { label: '待审核转换', tone: 'warning' },
  CONVERTED: { label: '已转换入账', tone: 'success' },
  FAILED: { label: '转换异常', tone: 'danger' },
  CANCELLED: { label: '已取消作废', tone: 'neutral' },
};

export const API_INTERFACE_LABEL: Record<ApiInterfaceName, string> = {
  PLATFORM_ORDER_PULL: '平台拉单接入',
  PLATFORM_SHIP_SYNC: '平台发货/发码回写',
  WMS_DISPATCH: '下发WMS出库指令',
  WMS_SHIPMENT_CALLBACK: 'WMS发货出库回传',
  WMS_CANCEL_REQUEST: 'WMS撤单拦截请求',
  WMS_INBOUND_CALLBACK: 'WMS退货/采购入库回传',
  INVENTORY_SYNC: '渠道镜像库存回写',
  EINVOICE_ISSUE: '数电蓝票开具推送',
  EINVOICE_RED_REVERSE: '数电红字冲红推送',
};

export const EXTERNAL_SYSTEM_TYPE_META: Record<
  ExternalSystemBinding['systemType'],
  { label: string; tone: StatusTone }
> = {
  ECOMMERCE_PLATFORM: { label: '电商开放平台', tone: 'special' },
  WMS: { label: '仓储WMS系统', tone: 'info' },
  EINVOICE_PROVIDER: { label: '数电税控服务商', tone: 'success' },
  ERP: { label: '集团财务ERP', tone: 'neutral' },
  POS: { label: '门店POS终端网关', tone: 'warning' },
};

export const AUTH_STATUS_META: Record<
  ExternalSystemBinding['authStatus'],
  { label: string; tone: StatusTone }
> = {
  CONNECTED: { label: '授权在线', tone: 'success' },
  EXPIRING: { label: '令牌临期', tone: 'warning' },
  DISCONNECTED: { label: '连接断开', tone: 'danger' },
};

export const ALERT_DOMAIN_META: Record<
  AlertRule['domain'],
  { label: string; tone: StatusTone }
> = {
  ORDER: { label: '订单与风控', tone: 'special' },
  INVENTORY: { label: '五层库存与效期', tone: 'info' },
  FULFILLMENT: { label: '大仓与O2O履约', tone: 'warning' },
  ALLOCATION: { label: '智能调拨排车', tone: 'success' },
  FINANCE: { label: '业财核销与税务', tone: 'neutral' },
  INTEGRATION: { label: '外部接口总线', tone: 'danger' },
};

export const ALERT_SEVERITY_META: Record<
  AlertRule['severity'],
  { label: string; tone: StatusTone }
> = {
  HIGH: { label: '高危 P1', tone: 'danger' },
  MEDIUM: { label: '中危 P2', tone: 'warning' },
  LOW: { label: '提示 P3', tone: 'info' },
};

export const NOTIFY_CHANNEL_LABEL: Record<
  AlertRule['notifyChannels'][number],
  string
> = {
  IN_APP: '站内工作台',
  DINGTALK: '企业群机器人',
  EMAIL: '告警邮件',
  SMS: '值班短信',
};

// ==================== Dispatch & 持久化辅助 ====================

export function useIntegrationDispatch() {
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
            : options?.errorTitle ?? '执行受阻',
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

export function mutateIntegrationStore(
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
    id: `AUD-INT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    module: 'integration',
    action: audit.action,
    operator: audit.operator ?? '接口监控值班员',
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

// ==================== 纯 React 高亮 JSON 报文查看器 ====================

function formatJsonPretty(raw: string | object | undefined | null): string {
  if (raw === undefined || raw === null) return '{}';
  if (typeof raw === 'object') {
    try {
      return JSON.stringify(raw, null, 2);
    } catch {
      return String(raw);
    }
  }
  const trimmed = raw.trim();
  if (!trimmed) return '{}';
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return trimmed;
  }
}

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

function renderHighlightedLine(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  JSON_TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null = JSON_TOKEN_REGEX.exec(line);
  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <span key={`p-${lastIndex}`} className="text-slate-400">
          {line.slice(lastIndex, match.index)}
        </span>,
      );
    }
    const token = match[0];
    let cls = 'text-amber-300'; // number
    if (token.startsWith('"')) {
      if (token.endsWith(':')) {
        cls = 'text-sky-300'; // key
      } else {
        cls = 'text-emerald-300'; // string
      }
    } else if (token === 'true' || token === 'false') {
      cls = 'text-[#7EB2FF]';
    } else if (token === 'null') {
      cls = 'text-rose-300';
    }
    nodes.push(
      <span key={`t-${match.index}`} className={cls}>
        {token}
      </span>,
    );
    lastIndex = match.index + token.length;
    match = JSON_TOKEN_REGEX.exec(line);
  }

  if (lastIndex < line.length) {
    nodes.push(
      <span key={`e-${lastIndex}`} className="text-slate-400">
        {line.slice(lastIndex)}
      </span>,
    );
  }
  return nodes;
}

export function JsonHighlightBlock({
  title,
  badge,
  data,
  maxHeightClass = 'max-h-80',
  className,
}: {
  title?: string;
  badge?: ReactNode;
  data: string | object | undefined | null;
  maxHeightClass?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const formatted = useMemo(() => formatJsonPretty(data), [data]);
  const lines = useMemo(() => formatted.split('\n'), [formatted]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(formatted);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略剪贴板受限异常
    }
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950 text-slate-100',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-slate-200">
            {title ?? 'JSON 报文快照'}
          </span>
          {badge}
          <span className="font-mono text-[11.5px] tabular-nums text-slate-500">
            {lines.length} 行
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-[#93B8FF]/70 hover:text-white"
        >
          {copied ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
          <span>{copied ? '已复制' : '复制 JSON'}</span>
        </button>
      </div>
      <div className={cn('overflow-auto p-3 font-mono text-[11.5px] leading-5', maxHeightClass)}>
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx} className="hover:bg-slate-900/70">
                <td className="w-8 select-none pr-3 text-right text-[11.5px] tabular-nums text-slate-600 align-top">
                  {idx + 1}
                </td>
                <td className="whitespace-pre break-all">{renderHighlightedLine(line)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ==================== 共享抽屉与表单小原语 ====================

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
