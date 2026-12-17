/**
 * UI 瞬态与界面偏好 Store（Zustand v5）
 * 管理侧栏折叠、展开中心、顶部多页签工作区、单据全宽详情栈、Cmd+K弹窗、业务演练模拟器、免责弹窗、Toast与表格偏好
 */

import { create } from 'zustand';
import {
  loadPersistedState,
  OMS_UI_STORAGE_KEY,
  savePersistedState,
} from '@/lib/storage';
import type {
  DrawerStackEntry,
  SimulatorRunReceipt,
  TableDensity,
  ToastItem,
} from '@/types';

export interface TablePreference {
  density: TableDensity;
  hiddenColumnIds?: string[];
  pageSize?: number;
}

export interface WorkspaceTabItem {
  path: string;
  title: string;
  pinned?: boolean;
}

const HOME_TAB: WorkspaceTabItem = {
  path: '/dashboard',
  title: '系统首页',
  pinned: true,
};

interface PersistedUiPrefs {
  sidebarCollapsed: boolean;
  welcomeDismissed: boolean;
  tablePrefs: Record<string, TablePreference>;
}

const DEFAULT_PERSISTED_UI: PersistedUiPrefs = {
  sidebarCollapsed: false,
  welcomeDismissed: false,
  tablePrefs: {},
};

const VALID_DENSITIES = new Set<TableDensity>(['compact', 'default', 'relaxed']);

function sanitizeTablePrefs(raw: unknown): Record<string, TablePreference> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, TablePreference> = {};
  for (const [tableId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const item = value as Partial<TablePreference>;
    const density: TableDensity =
      typeof item.density === 'string' && VALID_DENSITIES.has(item.density as TableDensity)
        ? (item.density as TableDensity)
        : 'compact';
    const hiddenColumnIds = Array.isArray(item.hiddenColumnIds)
      ? item.hiddenColumnIds.filter((id): id is string => typeof id === 'string')
      : undefined;
    const pageSize =
      typeof item.pageSize === 'number' && Number.isFinite(item.pageSize) && item.pageSize > 0
        ? item.pageSize
        : undefined;
    result[tableId] = { density, hiddenColumnIds, pageSize };
  }
  return result;
}

function hydrateUiPrefs(): PersistedUiPrefs {
  const loaded = loadPersistedState<PersistedUiPrefs>(OMS_UI_STORAGE_KEY);
  if (!loaded || typeof loaded !== 'object') {
    return {
      ...DEFAULT_PERSISTED_UI,
      tablePrefs: {},
    };
  }
  return {
    sidebarCollapsed: Boolean(loaded.sidebarCollapsed),
    welcomeDismissed: Boolean(loaded.welcomeDismissed),
    tablePrefs: sanitizeTablePrefs(loaded.tablePrefs),
  };
}

function persistUiSnapshot(state: UiStoreState): void {
  savePersistedState<PersistedUiPrefs>(OMS_UI_STORAGE_KEY, {
    sidebarCollapsed: state.sidebarCollapsed,
    welcomeDismissed: state.welcomeDismissed,
    tablePrefs: state.tablePrefs,
  });
}

let toastSeq = 0;

export interface UiStoreState {
  // 侧边栏（用户显式偏好 + 窄屏临时折叠态分离）
  sidebarCollapsed: boolean;
  sidebarAutoCollapsed: boolean;
  // 顶部多页签工作区
  openTabs: WorkspaceTabItem[];
  // 多级单据详情页栈（全宽工作区详情视图）
  drawerStack: DrawerStackEntry[];
  // 全局弹层开关
  commandPaletteOpen: boolean;
  simulatorOpen: boolean;
  aiDrawerOpen: boolean;
  welcomeDismissed: boolean;
  welcomeDialogOpen: boolean;
  // Toast 通知队列
  toasts: ToastItem[];
  // 表格列显隐与密度偏好（按 tableId 记忆）
  tablePrefs: Record<string, TablePreference>;
  // 模拟器最近执行回执列表（最多保留 15 条）
  recentReceipts: SimulatorRunReceipt[];
  // 当前演练操作员角色 ID
  activeRoleId: string;
  // 一键重置递增代次
  resetEpoch: number;

  // Actions
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarAutoCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;

  syncWorkspaceTab: (path: string, title: string) => void;
  closeWorkspaceTab: (path: string, isActiveTab?: boolean) => string;
  closeOtherWorkspaceTabs: (keepPath: string) => void;
  closeAllWorkspaceTabs: () => void;

  pushDrawer: (entry: DrawerStackEntry) => void;
  popDrawer: () => void;
  replaceDrawer: (entry: DrawerStackEntry) => void;
  setActiveDrawerTab: (tab: string) => void;
  jumpToDrawerIndex: (index: number) => void;
  clearDrawerStack: () => void;

  setCommandPaletteOpen: (open: boolean) => void;
  setSimulatorOpen: (open: boolean) => void;
  setAiDrawerOpen: (open: boolean) => void;
  setWelcomeDialogOpen: (open: boolean) => void;
  dismissWelcome: (persistDismiss?: boolean) => void;

  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;

  setTablePreference: (tableId: string, patch: Partial<TablePreference>) => void;
  resetTablePreference: (tableId: string) => void;

  pushSimulatorReceipt: (receipt: SimulatorRunReceipt) => void;
  clearSimulatorReceipts: () => void;
  setActiveRoleId: (roleId: string) => void;

  /** 供剧本⑤一键重置调用：重置全部瞬态上下文与筛选偏好 */
  resetUiTransientState: () => void;
}

const initialPrefs = hydrateUiPrefs();

export const useUiStore = create<UiStoreState>((set, get) => ({
  sidebarCollapsed: initialPrefs.sidebarCollapsed,
  sidebarAutoCollapsed: false,
  openTabs: [HOME_TAB],
  drawerStack: [],
  commandPaletteOpen: false,
  simulatorOpen: false,
  aiDrawerOpen: false,
  welcomeDismissed: initialPrefs.welcomeDismissed,
  welcomeDialogOpen: !initialPrefs.welcomeDismissed,
  toasts: [],
  tablePrefs: initialPrefs.tablePrefs,
  recentReceipts: [],
  activeRoleId: 'ROLE-SUPER-ADMIN',
  resetEpoch: 0,

  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed, sidebarAutoCollapsed: false });
    persistUiSnapshot(get());
  },

  setSidebarAutoCollapsed: (collapsed) => {
    set({ sidebarAutoCollapsed: collapsed });
  },

  toggleSidebar: () => {
    set((s) => {
      const effectiveCollapsed = s.sidebarCollapsed || s.sidebarAutoCollapsed;
      return {
        sidebarCollapsed: !effectiveCollapsed,
        sidebarAutoCollapsed: false,
      };
    });
    persistUiSnapshot(get());
  },

  syncWorkspaceTab: (path, title) => {
    if (!path || path === '/dashboard') return;
    set((s) => {
      const existing = s.openTabs.find((t) => t.path === path);
      if (existing) {
        if (existing.title === title) return s;
        return {
          openTabs: s.openTabs.map((t) => (t.path === path ? { ...t, title } : t)),
        };
      }
      const next = [...s.openTabs, { path, title }];
      // 最多保留首页 + 12个业务页签，超出时淘汰最早打开的非固定页签
      if (next.length > 13) {
        const firstRemovableIdx = next.findIndex((t) => !t.pinned);
        if (firstRemovableIdx >= 0) {
          next.splice(firstRemovableIdx, 1);
        }
      }
      return { openTabs: next };
    });
  },

  closeWorkspaceTab: (path, isActiveTab = false) => {
    const currentTabs = get().openTabs;
    const idx = currentTabs.findIndex((t) => t.path === path);
    if (idx <= 0 || currentTabs[idx]?.pinned) {
      return '/dashboard';
    }
    const nextTabs = currentTabs.filter((t) => t.path !== path);
    const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)]?.path ?? '/dashboard';
    set((s) => ({
      openTabs: nextTabs,
      drawerStack: isActiveTab ? [] : s.drawerStack,
    }));
    return fallback;
  },

  closeOtherWorkspaceTabs: (keepPath) => {
    set((s) => ({
      openTabs: s.openTabs.filter((t) => t.pinned || t.path === keepPath),
    }));
  },

  closeAllWorkspaceTabs: () => {
    set({
      openTabs: [HOME_TAB],
      drawerStack: [],
    });
  },

  pushDrawer: (entry) => {
    set((s) => {
      const top = s.drawerStack[s.drawerStack.length - 1];
      if (top && top.docType === entry.docType && top.docId === entry.docId) {
        if (entry.activeTab && entry.activeTab !== top.activeTab) {
          const next = [...s.drawerStack];
          next[next.length - 1] = { ...top, activeTab: entry.activeTab };
          return { drawerStack: next };
        }
        return s;
      }
      return { drawerStack: [...s.drawerStack, entry] };
    });
  },

  popDrawer: () => {
    set((s) => ({
      drawerStack: s.drawerStack.length > 0 ? s.drawerStack.slice(0, -1) : [],
    }));
  },

  replaceDrawer: (entry) => {
    set((s) => {
      if (s.drawerStack.length === 0) return { drawerStack: [entry] };
      const next = [...s.drawerStack];
      next[next.length - 1] = entry;
      return { drawerStack: next };
    });
  },

  setActiveDrawerTab: (tab) => {
    set((s) => {
      if (s.drawerStack.length === 0) return s;
      const next = [...s.drawerStack];
      const top = next[next.length - 1];
      next[next.length - 1] = { ...top, activeTab: tab };
      return { drawerStack: next };
    });
  },

  jumpToDrawerIndex: (index) => {
    set((s) => {
      if (index < 0 || index >= s.drawerStack.length) return s;
      return { drawerStack: s.drawerStack.slice(0, index + 1) };
    });
  },

  clearDrawerStack: () => set({ drawerStack: [] }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSimulatorOpen: (open) => set({ simulatorOpen: open }),
  setAiDrawerOpen: (open) => set({ aiDrawerOpen: open }),
  setWelcomeDialogOpen: (open) => set({ welcomeDialogOpen: open }),

  dismissWelcome: (persistDismiss = true) => {
    set((s) => ({
      welcomeDialogOpen: false,
      welcomeDismissed: persistDismiss ? true : s.welcomeDismissed,
    }));
    if (persistDismiss) {
      persistUiSnapshot(get());
    }
  },

  pushToast: (toast) => {
    toastSeq += 1;
    const id = `toast-${Date.now()}-${toastSeq}`;
    const nextItem: ToastItem = {
      ...toast,
      id,
      durationMs: toast.durationMs ?? 4500,
      createdAt: Date.now(),
    };
    set((s) => ({
      toasts: [...s.toasts.slice(-4), nextItem],
    }));
    return id;
  },

  dismissToast: (id) => {
    set((s) => ({
      toasts: s.toasts.filter((t) => t.id !== id),
    }));
  },

  clearToasts: () => set({ toasts: [] }),

  setTablePreference: (tableId, patch) => {
    set((s) => {
      const prev = s.tablePrefs[tableId] ?? { density: 'compact' };
      return {
        tablePrefs: {
          ...s.tablePrefs,
          [tableId]: {
            density: patch.density ?? prev.density,
            hiddenColumnIds:
              patch.hiddenColumnIds !== undefined ? patch.hiddenColumnIds : prev.hiddenColumnIds,
            pageSize: patch.pageSize ?? prev.pageSize,
          },
        },
      };
    });
    persistUiSnapshot(get());
  },

  resetTablePreference: (tableId) => {
    set((s) => {
      const next = { ...s.tablePrefs };
      delete next[tableId];
      return { tablePrefs: next };
    });
    persistUiSnapshot(get());
  },

  pushSimulatorReceipt: (receipt) => {
    set((s) => ({
      recentReceipts: [receipt, ...s.recentReceipts].slice(0, 15),
    }));
  },

  clearSimulatorReceipts: () => set({ recentReceipts: [] }),

  setActiveRoleId: (roleId) => set({ activeRoleId: roleId }),

  resetUiTransientState: () => {
    set((s) => ({
      openTabs: [HOME_TAB],
      drawerStack: [],
      commandPaletteOpen: false,
      simulatorOpen: false,
      aiDrawerOpen: false,
      recentReceipts: [],
      tablePrefs: {},
      resetEpoch: s.resetEpoch + 1,
    }));
  },
}));
