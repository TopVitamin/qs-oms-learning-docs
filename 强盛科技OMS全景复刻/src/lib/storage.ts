/**
 * 强盛科技全渠道OMS中台 - localStorage 版本化持久化与跨Tab同步工具
 * 严格遵循权威裁定9：
 * - 业务主键：qs_oms_sandbox_state_v1
 * - UI偏好键：qs_oms_sandbox_ui_v1
 * - 一键重置清理全部 qs_oms_sandbox_ 前缀键
 */

export const STORAGE_PREFIX = 'qs_oms_sandbox_';
export const OMS_STATE_STORAGE_KEY = 'qs_oms_sandbox_state_v1';
export const OMS_UI_STORAGE_KEY = 'qs_oms_sandbox_ui_v1';
export const CURRENT_SCHEMA_VERSION = '1.0.0';

export interface PersistedEnvelope<T> {
  schemaVersion: string;
  savedAt: string;
  data: T;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 读取版本化封装状态；版本不符或损坏时自动清理并返回 null
 */
export function loadPersistedState<T>(
  key: string,
  expectedSchemaVersion = CURRENT_SCHEMA_VERSION,
  validator?: (data: unknown) => data is T,
): T | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedEnvelope<unknown>>;
    if (!parsed || parsed.schemaVersion !== expectedSchemaVersion || !parsed.data) {
      storage.removeItem(key);
      return null;
    }
    if (validator && !validator(parsed.data)) {
      storage.removeItem(key);
      return null;
    }
    return parsed.data as T;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

/** 按 storage key 记录同步直写代次，避免 200ms 延迟节流写入覆盖更晚完成的直写快照 */
const writeGenByKey = new Map<string, number>();

/**
 * 同步写入版本化状态
 */
export function savePersistedState<T>(
  key: string,
  data: T,
  schemaVersion = CURRENT_SCHEMA_VERSION,
): boolean {
  const storage = getSafeLocalStorage();
  if (!storage) return false;
  try {
    const envelope: PersistedEnvelope<T> = {
      schemaVersion,
      savedAt: new Date().toISOString(),
      data,
    };
    storage.setItem(key, JSON.stringify(envelope));
    writeGenByKey.set(key, (writeGenByKey.get(key) ?? 0) + 1);
    return true;
  } catch {
    return false;
  }
}

/**
 * 创建 200ms 节流写入器，支持 cancel() 与 flush()（供一键重置时杜绝残留异步写入）
 */
export function createThrottledSaver<T>(
  key: string,
  delayMs = 200,
  schemaVersion = CURRENT_SCHEMA_VERSION,
): {
  scheduleSave: (data: T) => void;
  flush: () => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingData: T | null = null;
  let scheduledGen = 0;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pendingData = null;
  };

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pendingData !== null) {
      if ((writeGenByKey.get(key) ?? 0) === scheduledGen) {
        savePersistedState(key, pendingData, schemaVersion);
      }
      pendingData = null;
    }
  };

  const scheduleSave = (data: T) => {
    pendingData = data;
    scheduledGen = writeGenByKey.get(key) ?? 0;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      flush();
    }, delayMs);
  };

  return { scheduleSave, flush, cancel };
}

/**
 * 订阅跨浏览器标签页的 localStorage 变更事件
 */
export function subscribeCrossTabStorage<T>(
  key: string,
  onSync: (nextData: T | null) => void,
  expectedSchemaVersion = CURRENT_SCHEMA_VERSION,
): () => void {
  if (typeof window === 'undefined') {
    return () => {
      // noop
    };
  }

  const handler = (event: StorageEvent) => {
    if (event.key !== null && event.key !== key) return;
    if (event.newValue === null) {
      onSync(null);
      return;
    }
    try {
      const parsed = JSON.parse(event.newValue) as Partial<PersistedEnvelope<T>>;
      if (parsed && parsed.schemaVersion === expectedSchemaVersion && parsed.data) {
        onSync(parsed.data);
      }
    } catch {
      // ignore corrupted external payload
    }
  };

  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener('storage', handler);
  };
}

/**
 * 一键清理全部以 qs_oms_sandbox_ 为前缀的持久化键（供一键重置 5 步清洁流程调用）
 */
export function clearAllSandboxStorage(): string[] {
  const storage = getSafeLocalStorage();
  if (!storage) return [];

  const removedKeys: string[] = [];
  const keysToRemove: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const k = storage.key(i);
    if (k && k.startsWith(STORAGE_PREFIX)) {
      keysToRemove.push(k);
    }
  }
  for (const key of keysToRemove) {
    storage.removeItem(key);
    removedKeys.push(key);
  }
  return removedKeys;
}
