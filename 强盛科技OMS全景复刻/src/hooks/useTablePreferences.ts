import { useCallback, useMemo } from 'react';
import { useUiStore, type TablePreference } from '@/store/useUiStore';
import type { TableDensity } from '@/types';

export interface UseTablePreferencesResult {
  density: TableDensity;
  hiddenColumnIds: string[];
  columnVisibility: Record<string, boolean>;
  pageSize: number;
  setDensity: (density: TableDensity) => void;
  toggleColumnVisibility: (columnId: string) => void;
  setHiddenColumnIds: (columnIds: string[]) => void;
  setPageSize: (pageSize: number) => void;
  resetPreferences: () => void;
}

/**
 * 持久化读写 ProTable 行高密度、列显隐与每页条数偏好（按 tableId 隔离）
 */
export function useTablePreferences(
  tableId: string,
  defaults?: { density?: TableDensity; pageSize?: number; hiddenColumnIds?: string[] },
): UseTablePreferencesResult {
  const pref: TablePreference | undefined = useUiStore((s) => s.tablePrefs[tableId]);
  const setTablePreference = useUiStore((s) => s.setTablePreference);
  const resetTablePreference = useUiStore((s) => s.resetTablePreference);

  const density =
    pref?.density && ['compact', 'default', 'relaxed'].includes(pref.density)
      ? pref.density
      : defaults?.density ?? 'compact';
  const defaultHiddenKey = (defaults?.hiddenColumnIds ?? []).join('|');
  const hiddenColumnIds = useMemo(
    () =>
      pref && Array.isArray(pref.hiddenColumnIds)
        ? pref.hiddenColumnIds.filter((id): id is string => typeof id === 'string')
        : defaultHiddenKey
          ? defaultHiddenKey.split('|')
          : [],
    [pref, defaultHiddenKey],
  );
  const pageSize =
    typeof pref?.pageSize === 'number' && Number.isFinite(pref.pageSize) && pref.pageSize > 0
      ? pref.pageSize
      : defaults?.pageSize ?? 20;

  const columnVisibility = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const id of hiddenColumnIds) {
      map[id] = false;
    }
    return map;
  }, [hiddenColumnIds]);

  const setDensity = useCallback(
    (nextDensity: TableDensity) => {
      setTablePreference(tableId, { density: nextDensity });
    },
    [setTablePreference, tableId],
  );

  const setHiddenColumnIds = useCallback(
    (columnIds: string[]) => {
      setTablePreference(tableId, { hiddenColumnIds: columnIds });
    },
    [setTablePreference, tableId],
  );

  const toggleColumnVisibility = useCallback(
    (columnId: string) => {
      const exists = hiddenColumnIds.includes(columnId);
      const next = exists
        ? hiddenColumnIds.filter((id) => id !== columnId)
        : [...hiddenColumnIds, columnId];
      setTablePreference(tableId, { hiddenColumnIds: next });
    },
    [hiddenColumnIds, setTablePreference, tableId],
  );

  const setPageSize = useCallback(
    (nextPageSize: number) => {
      setTablePreference(tableId, { pageSize: nextPageSize });
    },
    [setTablePreference, tableId],
  );

  const resetPreferences = useCallback(() => {
    resetTablePreference(tableId);
  }, [resetTablePreference, tableId]);

  return {
    density,
    hiddenColumnIds,
    columnVisibility,
    pageSize,
    setDensity,
    toggleColumnVisibility,
    setHiddenColumnIds,
    setPageSize,
    resetPreferences,
  };
}
