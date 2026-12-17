/**
 * 强盛科技全渠道OMS中台 - 无头业务引擎通用纯函数助手
 * 零 React / Zustand 依赖，供全量 engine/* 模块复用
 */

import { maskPhone } from '@/lib/format';
import type {
  ActionResult,
  AlertNotification,
  AlertType,
  ApiInterfaceName,
  ApiMessageLog,
  AuditLog,
  BaseMaterial,
  CenterKey,
  DocumentRef,
  JourneyRuleBadge,
  JourneyStage,
  LogicalWarehouse,
  LogisticsCarrier,
  OmsStoreState,
  OrderJourneyEvent,
  PhysicalWarehouse,
  SalesProduct,
  Shop,
  StoreOutlet,
} from '@/types';

/** 纯函数引擎统一返回信封 */
export interface EngineOutcome<T = unknown> {
  state: OmsStoreState;
  result: ActionResult<T>;
  /** 仅用于审计日志、令牌过期态或转换失败态等必须保留副作用的失败结果 */
  persistOnFailure?: boolean;
}

/** 构造成功回执 */
export function okResult<T = unknown>(
  code: string,
  message: string,
  extra?: Partial<Omit<ActionResult<T>, 'ok' | 'code' | 'message'>>,
): ActionResult<T> {
  return {
    ok: true,
    code,
    message,
    ...extra,
  };
}

/** 构造失败/守卫拦截回执 */
export function failResult<T = unknown>(
  code: string,
  message: string,
  extra?: Partial<Omit<ActionResult<T>, 'ok' | 'code' | 'message'>>,
): ActionResult<T> {
  return {
    ok: false,
    code,
    message,
    ...extra,
  };
}

/** 获取当前 ISO 时间戳 */
export function nowIso(): string {
  return new Date().toISOString();
}

/** 从 ISO 时间提取 YYYYMMDD 字符串 */
export function toBizDateStamp(iso?: string): string {
  const source = iso ?? nowIso();
  const d = new Date(source);
  if (Number.isNaN(d.getTime())) {
    return '20261216';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

/** 从 ISO 时间提取 YYYY-MM 账期字符串 */
export function toPeriodMonth(iso?: string): string {
  const stamp = toBizDateStamp(iso);
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}`;
}

/**
 * 确定性单号发号器（严格遵循权威裁定5：SO-/FO-/AS-/RMA-/RC-/TR-/VD-/PO-/AR-/AP-/INV-YYYYMMDD-NNNN）
 * 基于 state.meta.sequenceCounters 严格递增
 */
export function nextSequenceNo(
  state: OmsStoreState,
  prefix: string,
  dateIso?: string,
  padLength = 4,
): string {
  const current = state.meta.sequenceCounters[prefix] ?? 0;
  const next = current + 1;
  state.meta.sequenceCounters[prefix] = next;
  const datePart = toBizDateStamp(dateIso ?? state.meta.seedInitializedAt);
  return `${prefix}-${datePart}-${String(next).padStart(padLength, '0')}`;
}

/** 确定性内部实体 ID 生成器 */
export function nextEntityId(state: OmsStoreState, prefix: string): string {
  const key = `ID_${prefix.toUpperCase()}`;
  const current = state.meta.sequenceCounters[key] ?? 0;
  const next = current + 1;
  state.meta.sequenceCounters[key] = next;
  return `${prefix.toLowerCase()}-${String(next).padStart(5, '0')}`;
}

/**
 * 组合套装 / SKU费用 整数分比例分摊算法（向下取整 + 末行尾差兜底）
 * 严格保证 sum(result) === dealTotalCents，杜绝浮点误差
 */
export function apportionCentsByWeights(
  dealTotalCents: number,
  weights: number[],
): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const totalInt = Math.round(dealTotalCents);
  if (n === 1) return [totalInt];

  const safeWeights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const totalWeight = safeWeights.reduce((acc, w) => acc + w, 0);

  if (totalWeight <= 0) {
    const sign = totalInt < 0 ? -1 : 1;
    const absTotal = Math.abs(totalInt);
    const base = Math.floor(absTotal / n);
    const out: number[] = [];
    let allocated = 0;
    for (let i = 0; i < n - 1; i += 1) {
      const val = sign * base;
      out.push(val);
      allocated += val;
    }
    out.push(totalInt - allocated);
    return out;
  }

  const sign = totalInt < 0 ? -1 : 1;
  const absTotal = Math.abs(totalInt);
  let lastPositiveIdx = -1;
  for (let i = n - 1; i >= 0; i -= 1) {
    if (safeWeights[i] > 0) {
      lastPositiveIdx = i;
      break;
    }
  }
  const out: number[] = new Array<number>(n).fill(0);
  let allocatedAbs = 0;

  for (let i = 0; i < n; i += 1) {
    if (safeWeights[i] <= 0) {
      out[i] = 0;
      continue;
    }
    if (i === lastPositiveIdx) {
      out[i] = sign * (absTotal - allocatedAbs);
    } else {
      const shareAbs = Math.floor((absTotal * safeWeights[i]) / totalWeight);
      out[i] = sign * shareAbs;
      allocatedAbs += shareAbs;
    }
  }
  return out;
}

/**
 * 最大余数法万分比基点归一算法（严格保证 sum(result) === targetTotalBP，默认 10000）
 */
export function allocateBasisPointsLargestRemainder(
  values: number[],
  targetTotalBP = 10000,
): number[] {
  const n = values.length;
  if (n === 0) return [];

  const safeValues = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = safeValues.reduce((acc, v) => acc + v, 0);

  if (total <= 0) {
    const base = Math.floor(targetTotalBP / n);
    let rem = targetTotalBP - base * n;
    return safeValues.map(() => {
      if (rem > 0) {
        rem -= 1;
        return base + 1;
      }
      return base;
    });
  }

  const rawShares = safeValues.map((v, idx) => {
    const exact = (v / total) * targetTotalBP;
    const floored = Math.floor(exact);
    return { idx, floored, remainder: exact - floored };
  });

  const sumFloor = rawShares.reduce((acc, item) => acc + item.floored, 0);
  const diff = targetTotalBP - sumFloor;

  const sortedByRem = [...rawShares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.idx - b.idx;
  });

  const result = rawShares.map((item) => item.floored);
  for (let i = 0; i < diff; i += 1) {
    result[sortedByRem[i % n].idx] += 1;
  }
  return result;
}

/** 按 0.5 向上取整（托数换算专用） */
export function ceilHalf(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(value * 2) / 2;
}

/** 写入全站操作审计日志 */
export function appendAuditLog(
  state: OmsStoreState,
  params: {
    module: CenterKey | 'simulator' | 'engine';
    action: string;
    operator?: string;
    operatorRole?: string;
    refDoc?: DocumentRef;
    summary: string;
    beforeSnapshot?: Record<string, unknown>;
    afterSnapshot?: Record<string, unknown>;
    createdAt?: string;
  },
): AuditLog {
  const entry: AuditLog = {
    id: nextEntityId(state, 'AUD'),
    module: params.module,
    action: params.action,
    operator: params.operator ?? 'SYSTEM_ENGINE',
    operatorRole: params.operatorRole,
    refDoc: params.refDoc,
    summary: params.summary,
    beforeSnapshot: params.beforeSnapshot,
    afterSnapshot: params.afterSnapshot,
    createdAt: params.createdAt ?? nowIso(),
  };
  state.ops.auditLogs.unshift(entry);
  return entry;
}

/** 写入订单 7 节点溯源事件 */
export function appendJourneyEvent(
  state: OmsStoreState,
  params: {
    orderId: string;
    stage: JourneyStage;
    title: string;
    detail: string;
    status: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO';
    hitRuleId?: string;
    hitRuleCode?: string;
    hitRuleCategory?: OrderJourneyEvent['hitRuleCategory'];
    hitRuleName?: string;
    hitRuleVersion?: number;
    hitRuleOutcome?: JourneyRuleBadge['outcome'];
    branchNote?: string;
    linkedDocs?: DocumentRef[];
    operator?: string;
    timestamp?: string;
  },
): OrderJourneyEvent {
  const event: OrderJourneyEvent = {
    id: nextEntityId(state, 'JEV'),
    orderId: params.orderId,
    stage: params.stage,
    title: params.title,
    detail: params.detail,
    status: params.status,
    hitRuleId: params.hitRuleId,
    hitRuleCode: params.hitRuleCode,
    hitRuleCategory: params.hitRuleCategory,
    hitRuleName: params.hitRuleName,
    hitRuleVersion: params.hitRuleVersion,
    hitRuleOutcome: params.hitRuleOutcome,
    branchNote: params.branchNote,
    linkedDocs: params.linkedDocs ?? [],
    operator: params.operator ?? 'SYSTEM_ENGINE',
    timestamp: params.timestamp ?? nowIso(),
  };
  state.orders.journeyEvents.push(event);
  return event;
}

/** 写入业务异常预警通知并累加对应预警规则触发次数 */
export function appendAlert(
  state: OmsStoreState,
  params: {
    alertType: AlertType;
    severity?: 'HIGH' | 'MEDIUM' | 'LOW';
    title: string;
    detail: string;
    refDoc?: DocumentRef;
    createdAt?: string;
  },
): AlertNotification {
  const matchedRule = state.ops.alertRules.find((r) => r.alertType === params.alertType);
  if (matchedRule) {
    matchedRule.triggeredCount += 1;
    matchedRule.updatedAt = params.createdAt ?? nowIso();
  }
  const notification: AlertNotification = {
    id: nextEntityId(state, 'ALT'),
    alertType: params.alertType,
    ruleCode: matchedRule?.code,
    severity: params.severity ?? matchedRule?.severity ?? 'MEDIUM',
    title: params.title,
    detail: params.detail,
    refDoc: params.refDoc,
    read: false,
    handled: false,
    createdAt: params.createdAt ?? nowIso(),
  };
  state.ops.alerts.unshift(notification);
  return notification;
}

/** 写入接口报文日志 */
export function appendApiLog(
  state: OmsStoreState,
  params: {
    channelGroup: 'PLATFORM' | 'WMS' | 'EINVOICE';
    direction: 'INBOUND' | 'OUTBOUND';
    interfaceName: ApiInterfaceName;
    refDocNo: string;
    refDoc?: DocumentRef;
    status?: 'SUCCESS' | 'FAILED' | 'RETRYING';
    durationMs?: number;
    payloadSummary: string;
    requestJson?: string;
    responseJson?: string;
    errorMessage?: string;
    createdAt?: string;
  },
): ApiMessageLog {
  const log: ApiMessageLog = {
    id: nextEntityId(state, 'API'),
    logNo: nextSequenceNo(state, 'API', params.createdAt),
    channelGroup: params.channelGroup,
    direction: params.direction,
    interfaceName: params.interfaceName,
    refDocNo: params.refDocNo,
    refDoc: params.refDoc,
    status: params.status ?? 'SUCCESS',
    retryCount: 0,
    durationMs: params.durationMs ?? 42,
    payloadSummary: params.payloadSummary,
    requestJson: params.requestJson,
    responseJson: params.responseJson,
    errorMessage: params.errorMessage,
    createdAt: params.createdAt ?? nowIso(),
  };
  state.ops.apiLogs.unshift(log);
  return log;
}

// ==================== 容错查找助手（兼容 ID / Code 双匹配） ====================

export function findShop(state: OmsStoreState, idOrCode: string): Shop | undefined {
  return state.master.shops.find((s) => s.id === idOrCode || s.code === idOrCode);
}

export function findPhysicalWarehouse(
  state: OmsStoreState,
  idOrCode: string,
): PhysicalWarehouse | undefined {
  return state.master.physicalWarehouses.find((w) => w.id === idOrCode || w.code === idOrCode);
}

export function findLogicalWarehouse(
  state: OmsStoreState,
  idOrCode: string,
): LogicalWarehouse | undefined {
  return state.master.logicalWarehouses.find((w) => w.id === idOrCode || w.code === idOrCode);
}

export function findGoodLogicalWarehouse(
  state: OmsStoreState,
  physicalWarehouseId: string,
): LogicalWarehouse | undefined {
  const pw = findPhysicalWarehouse(state, physicalWarehouseId);
  const targetPwId = pw?.id ?? physicalWarehouseId;
  return state.master.logicalWarehouses.find(
    (lw) =>
      lw.physicalWarehouseId === targetPwId &&
      lw.logicalType === 'GOOD_SUPPLY' &&
      lw.status === 'ACTIVE',
  );
}

export function findDefectiveLogicalWarehouse(
  state: OmsStoreState,
  physicalWarehouseId: string,
): LogicalWarehouse | undefined {
  const pw = findPhysicalWarehouse(state, physicalWarehouseId);
  const targetPwId = pw?.id ?? physicalWarehouseId;
  return state.master.logicalWarehouses.find(
    (lw) => lw.physicalWarehouseId === targetPwId && lw.logicalType === 'DEFECTIVE',
  );
}

export function findStoreOutletByWarehouse(
  state: OmsStoreState,
  physicalWarehouseId: string,
): StoreOutlet | undefined {
  return state.master.storeOutlets.find(
    (st) => st.physicalWarehouseId === physicalWarehouseId || st.id === physicalWarehouseId,
  );
}

export function findMaterial(
  state: OmsStoreState,
  codeOrId: string,
): BaseMaterial | undefined {
  return state.product.baseMaterials.find((m) => m.code === codeOrId || m.id === codeOrId);
}

export function findSalesProduct(
  state: OmsStoreState,
  skuCodeOrId: string,
): SalesProduct | undefined {
  return state.product.salesProducts.find(
    (p) => p.skuCode === skuCodeOrId || p.id === skuCodeOrId,
  );
}

export function findCarrier(
  state: OmsStoreState,
  codeOrId: string,
): LogisticsCarrier | undefined {
  return state.master.carriers.find((c) => c.code === codeOrId || c.id === codeOrId);
}

/** 构造标准脱敏手机号 */
export function safeMaskPhone(phone: string): string {
  return maskPhone(phone, true);
}

// ==================== 全局定时器注册表（供一键重置 5 步清洁流程清空） ====================

type TimerEntry = {
  handle: ReturnType<typeof setTimeout>;
  kind: 'timeout' | 'interval';
};

class SimulatorTimerRegistryImpl {
  private timers = new Map<string, TimerEntry>();

  private seq = 0;

  registerTimeout(fn: () => void, delayMs: number, label?: string): string {
    this.seq += 1;
    const key = label ? `${label}-${this.seq}` : `timeout-${this.seq}`;
    const handle = setTimeout(() => {
      this.timers.delete(key);
      fn();
    }, delayMs);
    this.timers.set(key, { handle, kind: 'timeout' });
    return key;
  }

  registerInterval(fn: () => void, intervalMs: number, label?: string): string {
    this.seq += 1;
    const key = label ? `${label}-${this.seq}` : `interval-${this.seq}`;
    const handle = setInterval(fn, intervalMs);
    this.timers.set(key, { handle, kind: 'interval' });
    return key;
  }

  clear(key: string): void {
    const entry = this.timers.get(key);
    if (!entry) return;
    if (entry.kind === 'interval') {
      clearInterval(entry.handle);
    } else {
      clearTimeout(entry.handle);
    }
    this.timers.delete(key);
  }

  clearAll(): number {
    const count = this.timers.size;
    for (const entry of this.timers.values()) {
      if (entry.kind === 'interval') {
        clearInterval(entry.handle);
      } else {
        clearTimeout(entry.handle);
      }
    }
    this.timers.clear();
    return count;
  }

  get activeCount(): number {
    return this.timers.size;
  }
}

export const SimulatorTimerRegistry = new SimulatorTimerRegistryImpl();
