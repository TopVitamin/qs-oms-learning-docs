/**
 * 强盛科技全渠道OMS中台 - Zustand v5 业务主 Store
 * 特性：
 * - 从 localStorage (qs_oms_sandbox_state_v1) 版本化水合，损坏或版本不符自动自愈重建
 * - 200ms 节流持久化写入 + 跨浏览器 Tab storage 事件实时同步
 * - dispatch(action) 同步调用纯函数 applyOmsAction 并立即返回 ActionResult
 * - resetAll() 严格执行 5 步无残留清洁重置并运行六口径守恒自检
 */

import { create } from 'zustand';
import { createInitialSeedState } from '@/data';
import {
  applyOmsAction,
  failResult,
  okResult,
  SimulatorTimerRegistry,
  verifyInventoryConservation,
} from '@/engine';
import {
  clearAllSandboxStorage,
  createThrottledSaver,
  CURRENT_SCHEMA_VERSION,
  loadPersistedState,
  OMS_STATE_STORAGE_KEY,
  subscribeCrossTabStorage,
} from '@/lib/storage';
import type {
  ActionResult,
  OmsAction,
  OmsStoreState,
  SimulatorRunReceipt,
} from '@/types';
import { useUiStore } from './useUiStore';

/** 运行时深度结构校验（防止损坏或半残的持久化 JSON 导致水合崩溃） */
function isValidOmsStoreState(data: unknown): data is OmsStoreState {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<OmsStoreState>;
  return Boolean(
    candidate.meta &&
      candidate.meta.schemaVersion === CURRENT_SCHEMA_VERSION &&
      candidate.meta.sequenceCounters &&
      typeof candidate.meta.sequenceCounters === 'object' &&
      candidate.master &&
      Array.isArray(candidate.master.shops) &&
      candidate.master.shops.length > 0 &&
      Array.isArray(candidate.master.physicalWarehouses) &&
      Array.isArray(candidate.master.logicalWarehouses) &&
      Array.isArray(candidate.master.carriers) &&
      candidate.product &&
      Array.isArray(candidate.product.baseMaterials) &&
      Array.isArray(candidate.product.salesProducts) &&
      candidate.inventory &&
      Array.isArray(candidate.inventory.logicalInventories) &&
      Array.isArray(candidate.inventory.batches) &&
      Array.isArray(candidate.inventory.snItems) &&
      Array.isArray(candidate.inventory.ledgers) &&
      Array.isArray(candidate.inventory.stockDocuments) &&
      Array.isArray(candidate.inventory.shopMirrors) &&
      Array.isArray(candidate.inventory.stockoutAlerts) &&
      Array.isArray(candidate.strategies) &&
      candidate.orders &&
      Array.isArray(candidate.orders.rawOrders) &&
      Array.isArray(candidate.orders.salesOrders) &&
      Array.isArray(candidate.orders.fulfillments) &&
      Array.isArray(candidate.orders.packages) &&
      Array.isArray(candidate.orders.afterSales) &&
      Array.isArray(candidate.orders.returnQcRecords) &&
      Array.isArray(candidate.orders.recallOrders) &&
      candidate.allocation &&
      Array.isArray(candidate.allocation.transferOrders) &&
      candidate.finance &&
      Array.isArray(candidate.finance.receivableBills) &&
      Array.isArray(candidate.finance.statementBills) &&
      Array.isArray(candidate.finance.reconciliations) &&
      Array.isArray(candidate.finance.invoices) &&
      candidate.supplyPromo &&
      Array.isArray(candidate.supplyPromo.purchaseOrders) &&
      candidate.ops &&
      candidate.ops.settings &&
      typeof candidate.ops.settings === 'object' &&
      Array.isArray(candidate.ops.alerts) &&
      Array.isArray(candidate.ops.roles) &&
      Array.isArray(candidate.ops.auditLogs) &&
      Array.isArray(candidate.ops.apiLogs) &&
      Array.isArray(candidate.ops.aiMessages) &&
      Array.isArray(candidate.ops.aiPendingActions) &&
      Array.isArray(candidate.ops.aiAuditLogs),
  );
}

/** 从 Store 对象中提取纯 OmsStoreState 业务切片 */
export function extractOmsState(store: OmsStoreState): OmsStoreState {
  return {
    meta: store.meta,
    master: store.master,
    product: store.product,
    inventory: store.inventory,
    strategies: store.strategies,
    orders: store.orders,
    allocation: store.allocation,
    finance: store.finance,
    supplyPromo: store.supplyPromo,
    ops: store.ops,
  };
}

function hydrateInitialOmsState(): OmsStoreState {
  const loaded = loadPersistedState<OmsStoreState>(
    OMS_STATE_STORAGE_KEY,
    CURRENT_SCHEMA_VERSION,
    isValidOmsStoreState,
  );
  if (loaded) {
    return loaded;
  }
  return structuredClone(createInitialSeedState());
}

const stateSaver = createThrottledSaver<OmsStoreState>(
  OMS_STATE_STORAGE_KEY,
  200,
  CURRENT_SCHEMA_VERSION,
);

export interface OmsStoreInstance extends OmsStoreState {
  /** 同步分发任意业务动作并即时返回结构化回执 */
  dispatch: <T = unknown>(action: OmsAction) => ActionResult<T>;
  /** 剧本⑤：严格执行 5 步无残留清洁重置 */
  resetAll: () => SimulatorRunReceipt;
  /** 获取当前纯数据快照（不含方法） */
  getOmsSnapshot: () => OmsStoreState;
  /** 导出当前沙箱 JSON 快照（供教学案例留存） */
  exportSnapshotJson: () => string;
  /** 导入并校验 JSON 快照恢复现场 */
  importSnapshotJson: (jsonText: string) => ActionResult;
}

const initialState = hydrateInitialOmsState();

export const useOmsStore = create<OmsStoreInstance>((set, get) => ({
  ...initialState,

  getOmsSnapshot: () => extractOmsState(get()),

  dispatch: <T = unknown>(action: OmsAction): ActionResult<T> => {
    if (action.type === 'RESET_ALL_DEMO_DATA') {
      const receipt = get().resetAll();
      return okResult<T>('SIMULATOR_RESET_OK', receipt.summary, {
        data: receipt as unknown as T,
        sideEffects: receipt.sideEffects,
      });
    }

    const currentSnapshot = extractOmsState(get());
    const outcome = applyOmsAction(currentSnapshot, action);

    if (outcome.result.ok || outcome.persistOnFailure) {
      set({
        meta: outcome.state.meta,
        master: outcome.state.master,
        product: outcome.state.product,
        inventory: outcome.state.inventory,
        strategies: outcome.state.strategies,
        orders: outcome.state.orders,
        allocation: outcome.state.allocation,
        finance: outcome.state.finance,
        supplyPromo: outcome.state.supplyPromo,
        ops: outcome.state.ops,
      });
      stateSaver.scheduleSave(outcome.state);
    }

    return outcome.result as ActionResult<T>;
  },

  resetAll: (): SimulatorRunReceipt => {
    // 第 1 步：清空全部模拟器/倒计时定时器与节流保存定时器
    const clearedTimers = SimulatorTimerRegistry.clearAll();
    stateSaver.cancel();

    // 第 2 步：遍历清除全部 qs_oms_sandbox_ 前缀持久化缓存键
    const removedKeys = clearAllSandboxStorage();

    // 第 3 步：通过 structuredClone 深拷贝重建初始业务态与发号器
    const freshSeed = structuredClone(createInitialSeedState());
    set({
      meta: freshSeed.meta,
      master: freshSeed.master,
      product: freshSeed.product,
      inventory: freshSeed.inventory,
      strategies: freshSeed.strategies,
      orders: freshSeed.orders,
      allocation: freshSeed.allocation,
      finance: freshSeed.finance,
      supplyPromo: freshSeed.supplyPromo,
      ops: freshSeed.ops,
    });

    // 第 4 步：清空 UI 瞬态抽屉栈、弹窗、行勾选与表格偏好
    useUiStore.getState().resetUiTransientState();

    // 第 5 步：执行六口径数学守恒自检并弹出重置成功 Toast
    const conservation = verifyInventoryConservation(freshSeed);
    const summary = conservation.ok
      ? `已完成 5 步无残留重置（清理 ${clearedTimers} 个定时器与 ${removedKeys.length} 个本地缓存键），六口径库存守恒校验 100% 通过`
      : `已重置初始数据，但守恒自检发现 ${conservation.violations.length} 项异常`;

    useUiStore.getState().pushToast({
      tone: conservation.ok ? 'success' : 'warning',
      title: '演示数据已纯净重置',
      description: summary,
    });

    return {
      id: `sim-reset-${Date.now()}`,
      scenario: 'RESET_ALL_DEMO_DATA',
      title: '剧本⑤：一键重置全部演示数据',
      executedAt: new Date().toISOString(),
      status: conservation.ok ? 'success' : 'warning',
      summary,
      sideEffects: [
        `清理定时器 ${clearedTimers} 个`,
        `移除本地存储键 ${removedKeys.length} 个`,
        '深拷贝重建强盛科技初始种子态与发号器',
        '重置抽屉栈与全部筛选上下文',
        conservation.ok
          ? '六口径数学守恒自检通过'
          : `守恒自检警告：${conservation.violations[0]}`,
      ],
    };
  },

  exportSnapshotJson: (): string => {
    const snapshot = extractOmsState(get());
    return JSON.stringify(
      {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        data: snapshot,
      },
      null,
      2,
    );
  },

  importSnapshotJson: (jsonText: string): ActionResult => {
    try {
      const parsed = JSON.parse(jsonText) as {
        schemaVersion?: string;
        data?: unknown;
      };
      const candidate = parsed && 'data' in parsed ? parsed.data : parsed;
      if (!isValidOmsStoreState(candidate)) {
        return failResult('INVALID_SNAPSHOT', '导入的 JSON 快照结构或版本号与当前系统不兼容');
      }
      const cloned = structuredClone(candidate);
      set(cloned);
      stateSaver.scheduleSave(cloned);
      return okResult('SNAPSHOT_IMPORTED', '已成功导入并恢复沙箱状态快照');
    } catch {
      return failResult('JSON_PARSE_ERROR', '快照 JSON 解析失败，请检查文件内容');
    }
  },
}));

// 跨浏览器标签页实时同步
if (typeof window !== 'undefined') {
  subscribeCrossTabStorage<OmsStoreState>(
    OMS_STATE_STORAGE_KEY,
    (nextData) => {
      // 必须先取消当前标签页待落盘防抖写，避免把旧快照回写覆盖另一标签页的新态或重置态
      stateSaver.cancel();
      if (nextData && isValidOmsStoreState(nextData)) {
        useOmsStore.setState(extractOmsState(nextData));
      } else if (nextData === null) {
        const fresh = structuredClone(createInitialSeedState());
        useOmsStore.setState(fresh);
        useUiStore.getState().resetUiTransientState();
      }
    },
    CURRENT_SCHEMA_VERSION,
  );
}
