/**
 * 报表中心公共聚合与可视化辅助工具（零硬编码假数字，全部基于 Store 实时派生）
 */

import type { ChannelPlatform, SalesOrderStatus, StatusTone, WarehouseType } from '@/types';

export const REPORT_CHART_COLORS = {
  indigo: '#4f46e5',
  sky: '#0284c7',
  emerald: '#059669',
  amber: '#d97706',
  rose: '#e11d48',
  violet: '#7c3aed',
  slate: '#64748b',
  teal: '#0d9488',
} as const;

export const PLATFORM_LABEL_MAP: Record<ChannelPlatform, string> = {
  TMALL: '天猫旗舰',
  JD: '京东自营',
  DOUYIN: '抖音直播',
  WECHAT_MINI: '官网小程序',
  OFFLINE_STORE: '线下体验店',
  B2B_DEALER: '经销商代发',
};

export const PLATFORM_COLOR_MAP: Record<ChannelPlatform, string> = {
  TMALL: '#4f46e5',
  JD: '#0284c7',
  DOUYIN: '#7c3aed',
  WECHAT_MINI: '#059669',
  OFFLINE_STORE: '#d97706',
  B2B_DEALER: '#475569',
};

export const WAREHOUSE_TYPE_LABEL: Record<WarehouseType, string> = {
  CENTRAL_WAREHOUSE: '中心大仓',
  REGIONAL_WAREHOUSE: '区域大仓',
  STORE_WAREHOUSE: '线下门店仓',
};

export const ORDER_STATUS_META: Record<SalesOrderStatus, { label: string; tone: StatusTone }> = {
  PENDING_AUDIT: { label: '待审单', tone: 'info' },
  HOLD: { label: 'Hold暂存', tone: 'warning' },
  EXCEPTION: { label: '异常订单', tone: 'danger' },
  REAUDIT: { label: '风控复审', tone: 'danger' },
  OUT_OF_STOCK: { label: '缺货拦截', tone: 'danger' },
  AUDITED: { label: '已审核', tone: 'success' },
  PENDING_ROUTING: { label: '待寻仓', tone: 'info' },
  ROUTED: { label: '已寻仓', tone: 'info' },
  PENDING_SHIPMENT: { label: '待发货', tone: 'info' },
  PARTIALLY_SHIPPED: { label: '部分发货', tone: 'warning' },
  SHIPPED: { label: '已发货', tone: 'success' },
  COMPLETED: { label: '已完成', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

/** 精简店铺显示名称，适配图表坐标轴 */
export function shortenShopName(name: string): string {
  return name
    .replace(/^强盛智联体验店·/, '')
    .replace(/强盛官方旗舰店$/, '旗舰店')
    .replace(/强盛自营旗舰店$/, '自营店')
    .replace(/强盛数码直播间$/, '直播间')
    .replace(/^强盛官网/, '官网')
    .replace(/^强盛/, '');
}

/** 精简仓库显示名称 */
export function shortenWarehouseName(name: string): string {
  return name
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/^强盛/, '')
    .trim();
}

/** ISO 日期串转周标签，如 2026-W51 */
export function toIsoWeekKey(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString.slice(0, 10);
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** 计算两个 ISO 时间之间的小时差（非负，保留1位小数） */
export function diffHours(startIso?: string, endIso?: string): number | null {
  if (!startIso || !endIso) return null;
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.round(((e - s) / 3_600_000) * 10) / 10;
}

/** 计算两个日期串的天数差 */
export function diffDays(earlierIso?: string, laterIso?: string): number {
  if (!earlierIso || !laterIso) return 0;
  const s = Date.parse(earlierIso);
  const e = Date.parse(laterIso);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.max(0, Math.floor((e - s) / 86_400_000));
}

/** 从 Store 全部订单与单据时间中推导动态参考基准时间，确保静态种子与新模拟单均可精准落窗 */
export function resolveReportReferenceMs(timestamps: Array<string | undefined>): number {
  let maxMs = 0;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > maxMs) {
      maxMs = ms;
    }
  }
  return maxMs > 0 ? maxMs : Date.now();
}

export interface ChartTooltipItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}
