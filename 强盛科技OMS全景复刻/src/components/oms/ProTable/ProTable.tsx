import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type ColumnPinningState,
  type FilterFn,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import {
  AlignJustify,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  Rows3,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { exportToCsv, type CsvColumn } from '@/lib/csvExport';
import { formatNumber } from '@/lib/format';
import { useTablePreferences } from '@/hooks/useTablePreferences';
import { useUiStore } from '@/store/useUiStore';
import {
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SimpleTooltip,
} from '@/components/ui';
import { ColumnSettingsPopover, type ColumnVisibilityOption } from './ColumnSettingsPopover';
import { FilterBar } from './FilterBar';
import { StatusTabs } from './StatusTabs';
import type { ProColumnMeta, ProTableProps, TableDensity } from './types';

const SELECT_COL_ID = '__select';
const INDEX_COL_ID = '__index';

const DENSITY_OPTIONS: Array<{
  value: TableDensity;
  label: string;
  hint: string;
  rowClass: string;
  cellClass: string;
}> = [
  {
    value: 'compact',
    label: '紧凑',
    hint: '高密度单行台账 (40px 行高)',
    rowClass: 'h-[40px]',
    cellClass: 'py-1.5 px-3 text-[12.5px] leading-[19px]',
  },
  {
    value: 'default',
    label: '舒适',
    hint: '标准舒适行高 (46px 行高)',
    rowClass: 'h-[46px]',
    cellClass: 'py-2 px-3.5 text-[13px] leading-5',
  },
  {
    value: 'relaxed',
    label: '宽松',
    hint: '宽松行高 (52px 行高)',
    rowClass: 'h-[52px]',
    cellClass: 'py-2.5 px-3.5 text-[13px] leading-5',
  },
];

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** 支持空格、逗号、分号、换行批量粘贴多单号或编码检索 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const multiTokenGlobalFilterFn: FilterFn<any> = (row, _columnId, filterValue) => {
  const raw = String(filterValue ?? '').trim().toLowerCase();
  if (!raw) return true;
  const tokens = raw.split(/[\s,，;；\n]+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const rowText = Object.values(row.original ?? {})
    .map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')))
    .join(' ')
    .toLowerCase();
  if (tokens.length === 1) {
    return rowText.includes(tokens[0]);
  }
  return tokens.some((token) => rowText.includes(token));
};

function getColumnDisplayLabel<TData>(column: Column<TData, unknown>): string {
  const meta = column.columnDef.meta as ProColumnMeta<TData> | undefined;
  if (meta?.headerLabel) return meta.headerLabel;
  if (typeof column.columnDef.header === 'string') return column.columnDef.header;
  return column.id;
}

function getColumnAlignment<TData>(column: Column<TData, unknown>): 'left' | 'center' | 'right' {
  // 全站规范：操作列统一左对齐，保证各行操作按钮垂直成列；仅数值/金额列右对齐
  if (column.id === 'actions') return 'left';
  const meta = column.columnDef.meta as ProColumnMeta<TData> | undefined;
  if (meta?.align) return meta.align;
  if (meta?.numeric) return 'right';
  return 'left';
}

function getPinnedCellStyle<TData>(
  column: Column<TData, unknown>,
  isHeader: boolean,
): CSSProperties {
  const pinned = column.getIsPinned();
  if (!pinned) return {};
  return {
    position: 'sticky',
    left: pinned === 'left' ? `${column.getStart('left')}px` : undefined,
    right: pinned === 'right' ? `${column.getAfter('right')}px` : undefined,
    zIndex: isHeader ? 15 : 10,
  };
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      'button, a, input, select, textarea, label, [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"], [data-stop-row-click="true"]',
    ),
  );
}

/**
 * 现代一线企业中台五段式台账表格组件（双卡片呼吸感架构）：
 * - 上卡：独立 FilterBar 查询栏
 * - 下卡：StatusTabs 状态视角 → 纯白业务操作工具栏 → 无竖线清爽数据表 → 现代分页栏
 */
export function ProTable<TData>({
  tableId,
  data,
  columns,
  getRowId,
  statusTabs,
  activeStatusTab,
  onStatusTabChange,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  filterFields,
  filterValues,
  onFilterChange,
  onResetFilters,
  pinnedLeft = [],
  pinnedRight = [],
  defaultHiddenColumnIds,
  enableRowSelection = false,
  bulkActions = [],
  toolbarExtra,
  defaultDensity = 'compact',
  enableCsvExport = true,
  csvFileName,
  initialSorting = [],
  defaultPageSize = 20,
  onRowClick,
  emptyTitle,
  emptyDescription,
  emptyAction,
  className,
}: ProTableProps<TData>) {
  const {
    density,
    columnVisibility,
    pageSize,
    setDensity,
    toggleColumnVisibility,
    setHiddenColumnIds,
    setPageSize,
    resetPreferences,
  } = useTablePreferences(tableId, {
    density: defaultDensity,
    pageSize: defaultPageSize,
    hiddenColumnIds: defaultHiddenColumnIds,
  });

  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pageIndex, setPageIndex] = useState(0);
  const [localSearch, setLocalSearch] = useState('');
  const [jumpInput, setJumpInput] = useState('1');
  const resetEpoch = useUiStore((s) => s.resetEpoch);

  // 演示数据重置后立即清空本地批量勾选态与分页游标
  useEffect(() => {
    if (resetEpoch > 0) {
      setRowSelection({});
      setPageIndex(0);
    }
  }, [resetEpoch]);

  const isSearchControlled = searchValue !== undefined || onSearchChange !== undefined;
  const effectiveSearch = isSearchControlled ? searchValue ?? '' : localSearch;

  useEffect(() => {
    setJumpInput(String(pageIndex + 1));
  }, [pageIndex]);

  // 水平滚动边缘阴影检测
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdge, setScrollEdge] = useState({ left: false, right: false });

  const updateScrollShadow = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 1;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollEdge((prev) =>
      prev.left === canLeft && prev.right === canRight
        ? prev
        : { left: canLeft, right: canRight },
    );
  }, []);

  useEffect(() => {
    updateScrollShadow();
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScrollShadow);
    observer.observe(el);
    if (el.firstElementChild) {
      observer.observe(el.firstElementChild);
    }
    return () => observer.disconnect();
  }, [updateScrollShadow, data.length, columnVisibility, density]);

  const maxPageIndex = Math.max(0, Math.ceil(data.length / pageSize) - 1);
  useEffect(() => {
    if (pageIndex > maxPageIndex) {
      setPageIndex(0);
    }
  }, [maxPageIndex, pageIndex]);

  useEffect(() => {
    const existingIds = new Set(data.map((row) => getRowId(row)));
    setRowSelection((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next: RowSelectionState = {};
      for (const k of keys) {
        if (prev[k] && existingIds.has(k)) {
          next[k] = true;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [data, getRowId]);

  const effectiveColumns = useMemo<ColumnDef<TData, unknown>[]>(() => {
    const prefixCols: ColumnDef<TData, unknown>[] = [];

    if (enableRowSelection) {
      prefixCols.push({
        id: SELECT_COL_ID,
        size: 40,
        minSize: 40,
        maxSize: 40,
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: 'center',
          csvExport: false,
          headerLabel: '勾选',
        } satisfies ProColumnMeta<TData>,
        header: ({ table }) => {
          const isAllSelected = table.getIsAllPageRowsSelected();
          const isSomeSelected = table.getIsSomePageRowsSelected();
          return (
            <div className="flex items-center justify-center" data-stop-row-click="true">
              <Checkbox
                aria-label="全选当前页"
                checked={isAllSelected ? true : isSomeSelected ? 'indeterminate' : false}
                onCheckedChange={(checked) =>
                  table.toggleAllPageRowsSelected(Boolean(checked))
                }
              />
            </div>
          );
        },
        cell: ({ row }) => (
          <div className="flex items-center justify-center" data-stop-row-click="true">
            <Checkbox
              aria-label={`选择第 ${row.index + 1} 行`}
              checked={row.getIsSelected()}
              disabled={!row.getCanSelect()}
              onCheckedChange={(checked) => row.toggleSelected(Boolean(checked))}
            />
          </div>
        ),
      });
    }

    // 标准企业台账序号列
    prefixCols.push({
      id: INDEX_COL_ID,
      size: 50,
      minSize: 50,
      maxSize: 56,
      enableSorting: false,
      enableHiding: false,
      meta: {
        align: 'center',
        csvExport: false,
        headerLabel: '序号',
      } satisfies ProColumnMeta<TData>,
      header: () => '序号',
      cell: ({ row, table }) => {
        const { pageIndex: pIdx, pageSize: pSize } = table.getState().pagination;
        return (
          <span className="tabular-nums text-xs text-[#86909C]">
            {pIdx * pSize + row.index + 1}
          </span>
        );
      },
    });

    return [...prefixCols, ...(columns as ColumnDef<TData, unknown>[])];
  }, [columns, enableRowSelection]);

  const columnPinning = useMemo<ColumnPinningState>(() => {
    const left = [...pinnedLeft];
    if (left.length > 0) {
      if (!left.includes(INDEX_COL_ID)) {
        left.unshift(INDEX_COL_ID);
      }
      if (enableRowSelection && !left.includes(SELECT_COL_ID)) {
        left.unshift(SELECT_COL_ID);
      }
    }
    return {
      left,
      right: pinnedRight,
    };
  }, [enableRowSelection, pinnedLeft, pinnedRight]);

  const pagination = useMemo<PaginationState>(
    () => ({ pageIndex, pageSize }),
    [pageIndex, pageSize],
  );

  const table = useReactTable({
    data,
    columns: effectiveColumns,
    defaultColumn: {
      size: 140,
      minSize: 80,
      maxSize: 520,
    },
    globalFilterFn: multiTokenGlobalFilterFn,
    getRowId: (row) => getRowId(row),
    state: {
      sorting,
      columnVisibility,
      columnPinning,
      rowSelection,
      pagination,
      globalFilter: isSearchControlled ? undefined : localSearch,
    },
    enableRowSelection,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: (updater) => {
      const next = typeof updater === 'function' ? updater(pagination) : updater;
      setPageIndex(next.pageIndex);
      if (next.pageSize !== pageSize) {
        setPageSize(next.pageSize);
      }
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const densitySpec =
    DENSITY_OPTIONS.find((opt) => opt.value === density) ?? DENSITY_OPTIONS[0];

  const allHideableColumns = useMemo<ColumnVisibilityOption[]>(
    () =>
      table
        .getAllLeafColumns()
        .filter((col) => col.id !== SELECT_COL_ID && col.id !== INDEX_COL_ID && col.getCanHide())
        .map((col) => ({
          id: col.id,
          label: getColumnDisplayLabel(col),
          visible: col.getIsVisible(),
          pinned: col.getIsPinned(),
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, columns, columnVisibility, columnPinning],
  );

  const selectedRows = useMemo(
    () => table.getFilteredSelectedRowModel().rows.map((r) => r.original),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, rowSelection, data, localSearch, effectiveSearch],
  );

  const clearSelection = useCallback(() => {
    setRowSelection({});
  }, []);

  const totalFilteredCount = table.getPrePaginationRowModel().rows.length;
  const pageCount = Math.max(1, table.getPageCount());
  const currentRows = table.getRowModel().rows;

  const handleExportCsv = () => {
    const exportableCols = table.getVisibleLeafColumns().filter((col) => {
      if (
        col.id === SELECT_COL_ID ||
        col.id === INDEX_COL_ID ||
        col.id === 'actions' ||
        col.id === '__actions'
      ) {
        return false;
      }
      const meta = col.columnDef.meta as ProColumnMeta<TData> | undefined;
      return meta?.csvExport !== false;
    });

    const csvColumns: CsvColumn<TData>[] = exportableCols.map((col) => {
      const meta = col.columnDef.meta as ProColumnMeta<TData> | undefined;
      return {
        header: getColumnDisplayLabel(col),
        accessor: (row) => {
          if (meta?.csvFormatter) {
            return meta.csvFormatter(row);
          }
          const colDef = col.columnDef as {
            accessorKey?: string;
            accessorFn?: (originalRow: TData, index: number) => unknown;
          };
          let raw: unknown;
          if (colDef.accessorFn) {
            raw = colDef.accessorFn(row, 0);
          } else if (colDef.accessorKey && row && typeof row === 'object') {
            raw = (row as Record<string, unknown>)[colDef.accessorKey];
          } else if (row && typeof row === 'object') {
            raw = (row as Record<string, unknown>)[col.id];
          }
          if (raw === null || raw === undefined) return '';
          if (Array.isArray(raw)) return raw.join('; ');
          if (typeof raw === 'object') return JSON.stringify(raw);
          return raw as string | number | boolean;
        },
      };
    });

    const rowsToExport = table.getPrePaginationRowModel().rows.map((r) => r.original);
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    exportToCsv(csvFileName ?? `${tableId}_${today}.csv`, rowsToExport, csvColumns);
  };

  const handleRowClick = (e: MouseEvent<HTMLTableRowElement>, row: TData) => {
    if (!onRowClick) return;
    if (isInteractiveElement(e.target)) return;
    onRowClick(row);
  };

  const handleJumpPageKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const parsed = Number.parseInt(jumpInput, 10);
      if (Number.isFinite(parsed)) {
        const clamped = Math.min(pageCount, Math.max(1, parsed));
        table.setPageIndex(clamped - 1);
        setJumpInput(String(clamped));
      } else {
        setJumpInput(String(pageIndex + 1));
      }
    }
  };

  const showFilterBar =
    Boolean(onSearchChange || searchPlaceholder || (filterFields && filterFields.length > 0));

  const hasActiveFilters =
    effectiveSearch.trim().length > 0 ||
    Object.values(filterValues ?? {}).some((v) => {
      if (v === undefined || v === null || v === '') return false;
      if (Array.isArray(v)) return v.length > 0;
      return true;
    });

  const visiblePageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(0, pageIndex - 2);
    const end = Math.min(pageCount - 1, start + maxButtons - 1);
    start = Math.max(0, end - maxButtons + 1);
    for (let i = start; i <= end; i += 1) {
      pages.push(i);
    }
    return pages;
  }, [pageCount, pageIndex]);

  return (
    <div className={cn('space-y-3', className)}>
      {/* 独立查询筛选卡 */}
      {showFilterBar && (
        <FilterBar
          showSearch={Boolean(onSearchChange || searchPlaceholder)}
          searchPlaceholder={searchPlaceholder}
          searchValue={effectiveSearch}
          onSearchChange={(val) => {
            setPageIndex(0);
            if (isSearchControlled) {
              onSearchChange?.(val);
            } else {
              setLocalSearch(val);
            }
          }}
          filterFields={filterFields}
          filterValues={filterValues}
          onFilterChange={(next) => {
            setPageIndex(0);
            onFilterChange?.(next);
          }}
          onResetFilters={() => {
            setPageIndex(0);
            if (onResetFilters) {
              onResetFilters();
              return;
            }
            if (isSearchControlled) {
              onSearchChange?.('');
            } else {
              setLocalSearch('');
            }
            onFilterChange?.({});
          }}
        />
      )}

      {/* 独立数据台账主卡 */}
      {(() => {
        const hasStatusTabs = Boolean(statusTabs && statusTabs.length > 0);
        const hasLeftToolbar = Boolean(toolbarExtra) || bulkActions.length > 0;
        const mergeToolsIntoStatusBar = hasStatusTabs && !hasLeftToolbar;

        const rightUtilityControls = (
          <>
            <SimpleTooltip
              content={density === 'compact' ? '切换至舒适行高' : '切换至紧凑高密度行高'}
            >
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDensity(density === 'compact' ? 'default' : 'compact')}
                aria-label="切换表格行高密度"
              >
                {density === 'compact' ? (
                  <AlignJustify className="size-3.5 text-[#4E5969]" />
                ) : (
                  <Rows3 className="size-3.5 text-[#4E5969]" />
                )}
                <span className="hidden xl:inline">
                  {density === 'compact' ? '紧凑' : '舒适'}
                </span>
              </Button>
            </SimpleTooltip>

            {allHideableColumns.length > 0 && (
              <ColumnSettingsPopover
                columns={allHideableColumns}
                onToggleColumn={toggleColumnVisibility}
                onShowAll={() => setHiddenColumnIds([])}
                onReset={resetPreferences}
              />
            )}

            {enableCsvExport && (
              <SimpleTooltip
                content={`导出当前筛选结果为CSV（共 ${formatNumber(totalFilteredCount)} 条）`}
              >
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleExportCsv}
                  disabled={totalFilteredCount === 0}
                >
                  <Download className="size-3.5 text-[#4E5969]" />
                  <span className="hidden sm:inline">导出</span>
                </Button>
              </SimpleTooltip>
            )}
          </>
        );

        return (
          <div className="overflow-hidden rounded-lg border border-[#E8ECF2] bg-white shadow-[var(--shadow-card)]">
            {/* 状态视角分组条（当无左侧业务按钮时，把右侧密度/列设置/导出并入同行，杜绝重复计数与空工具栏） */}
            {hasStatusTabs && statusTabs && (
              <StatusTabs
                items={statusTabs}
                activeKey={activeStatusTab}
                onChange={(key) => {
                  setPageIndex(0);
                  onStatusTabChange?.(key);
                }}
                rightSlot={mergeToolsIntoStatusBar ? rightUtilityControls : undefined}
              />
            )}

            {/* 纯白清爽单行业务工具栏：仅在存在业务按钮/批量操作，或无状态页签时渲染 */}
            {!mergeToolsIntoStatusBar && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-5 py-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {toolbarExtra}

                  {bulkActions.length > 0 && selectedRows.length === 0 && (
                    <SimpleTooltip content="请先在下方列表勾选1条或多条记录后执行批量作业">
                      <span className="inline-flex">
                        <Button size="sm" variant="secondary" disabled>
                          <Layers className="size-3.5" />
                          <span>批量操作 ({bulkActions.length})</span>
                        </Button>
                      </span>
                    </SimpleTooltip>
                  )}

                  {bulkActions.length > 0 && selectedRows.length > 0 && (
                    <>
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#EEF4FF] px-2.5 text-xs tabular-nums text-[#1664FF]">
                        <span>已选 {formatNumber(selectedRows.length)} 项</span>
                        <button
                          type="button"
                          onClick={clearSelection}
                          className="text-[11px] font-medium text-[#0E52DB] hover:underline"
                        >
                          取消
                        </button>
                      </span>

                      {bulkActions.slice(0, 3).map((action) => {
                        const customDisabled = Boolean(action.disabled?.(selectedRows));
                        const reason =
                          typeof action.disabledReason === 'function'
                            ? action.disabledReason(selectedRows)
                            : action.disabledReason;

                        const btn = (
                          <Button
                            key={action.key}
                            size="sm"
                            variant={
                              customDisabled
                                ? 'secondary'
                                : action.variant === 'danger'
                                  ? 'secondary'
                                  : action.variant === 'primary'
                                    ? 'primary'
                                    : 'outline'
                            }
                            disabled={customDisabled}
                            onClick={() => action.onClick(selectedRows, clearSelection)}
                            className={cn(
                              action.variant === 'danger' &&
                                !customDisabled &&
                                'border-[#FFD1C9] bg-[#FFF5F4] text-[#CB2634] hover:border-[#F53F3F] hover:bg-[#FFECE8] hover:text-[#A1151E]',
                            )}
                          >
                            {action.icon && <span className="[&_svg]:size-3.5">{action.icon}</span>}
                            <span>{action.label}</span>
                          </Button>
                        );

                        if (customDisabled && reason) {
                          return (
                            <SimpleTooltip key={action.key} content={reason}>
                              <span className="inline-flex">{btn}</span>
                            </SimpleTooltip>
                          );
                        }
                        return btn;
                      })}

                      {bulkActions.length > 3 && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="outline">
                              <span>更多批量 ({bulkActions.length - 3})</span>
                              <ChevronDown className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-44">
                            {bulkActions.slice(3).map((action) => {
                              const customDisabled = Boolean(action.disabled?.(selectedRows));
                              return (
                                <DropdownMenuItem
                                  key={action.key}
                                  disabled={customDisabled}
                                  onSelect={() => action.onClick(selectedRows, clearSelection)}
                                  className={cn(
                                    action.variant === 'danger' && 'text-[#CB2634] focus:text-[#CB2634]',
                                  )}
                                >
                                  {action.icon && <span className="[&_svg]:size-3.5">{action.icon}</span>}
                                  <span>{action.label}</span>
                                </DropdownMenuItem>
                              );
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {rightUtilityControls}
                </div>
              </div>
            )}

            {/* 清爽无竖线数据表格（左右固定列柔滑投影 + 40px 柔灰表头） */}
            <div
              ref={scrollContainerRef}
              onScroll={updateScrollShadow}
              tabIndex={0}
              role="region"
              aria-label="数据列表"
              className={cn(
                'relative w-full overflow-x-auto focus:outline-none',
                !mergeToolsIntoStatusBar && 'border-t border-[#F0F2F6]',
              )}
            >
          <table className="w-full border-separate border-spacing-0 text-left">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="bg-[#F7F9FC]"
                >
                  {headerGroup.headers.map((header) => {
                    const col = header.column;
                    const meta = col.columnDef.meta as ProColumnMeta<TData> | undefined;
                    const align = getColumnAlignment(col);
                    const pinned = col.getIsPinned();
                    const isLastLeft = pinned === 'left' && col.getIsLastColumn('left');
                    const isFirstRight = pinned === 'right' && col.getIsFirstColumn('right');
                    const canSort = col.getCanSort();
                    const sortDir = col.getIsSorted();

                    return (
                      <th
                        key={header.id}
                        scope="col"
                        colSpan={header.colSpan}
                        style={{
                          ...getPinnedCellStyle(col, true),
                          width: header.getSize(),
                          minWidth: col.columnDef.minSize ?? 80,
                        }}
                        className={cn(
                          'h-[40px] select-none whitespace-nowrap border-b border-[#EBEEF5] px-3 text-xs font-medium text-[#4E5969]',
                          pinned && 'bg-[#F7F9FC]',
                          isLastLeft &&
                            scrollEdge.left &&
                            'border-r border-[#E5E7EB] after:pointer-events-none after:absolute after:inset-y-0 after:-right-3 after:w-3 after:bg-gradient-to-r after:from-slate-900/[0.06] after:to-transparent',
                          isFirstRight &&
                            scrollEdge.right &&
                            'border-l border-[#E5E7EB] before:pointer-events-none before:absolute before:inset-y-0 before:-left-3 before:w-3 before:bg-gradient-to-l before:from-slate-900/[0.06] before:to-transparent',
                          align === 'right' && 'text-right',
                          align === 'center' && 'text-center',
                          meta?.headerClassName,
                        )}
                      >
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type="button"
                            onClick={col.getToggleSortingHandler()}
                            className={cn(
                              'group/sort inline-flex items-center gap-1 rounded transition-colors hover:text-[#1664FF]',
                              align === 'right' && 'ml-auto flex-row-reverse',
                              align === 'center' && 'mx-auto',
                              sortDir && 'text-[#1664FF] font-semibold',
                            )}
                          >
                            <span>
                              {flexRender(
                                col.columnDef.header,
                                header.getContext(),
                              )}
                            </span>
                            <span className="inline-flex shrink-0 text-[#A9AEB8] group-hover/sort:text-[#1664FF]">
                              {sortDir === 'asc' ? (
                                <ArrowUp className="size-3 text-[#1664FF]" />
                              ) : sortDir === 'desc' ? (
                                <ArrowDown className="size-3 text-[#1664FF]" />
                              ) : (
                                <ArrowUpDown className="size-3 opacity-50 group-hover/sort:opacity-100" />
                              )}
                            </span>
                          </button>
                        ) : (
                          flexRender(col.columnDef.header, header.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>

            <tbody className="[&>tr:not(:last-child)>td]:border-b [&>tr:not(:last-child)>td]:border-[#F0F2F6]">
              {currentRows.length > 0 ? (
                currentRows.map((row) => {
                  const selected = row.getIsSelected();
                  return (
                    <tr
                      key={row.id}
                      data-state={selected ? 'selected' : undefined}
                      onClick={(e) => handleRowClick(e, row.original)}
                      className={cn(
                        'group/row transition-colors duration-100',
                        densitySpec.rowClass,
                        selected
                          ? 'bg-[#EEF4FF]/70 hover:bg-[#EEF4FF]'
                          : 'bg-white hover:bg-[#F7FAFF]',
                        onRowClick && 'cursor-pointer',
                      )}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const col = cell.column;
                        const meta = col.columnDef.meta as ProColumnMeta<TData> | undefined;
                        const align = getColumnAlignment(col);
                        const pinned = col.getIsPinned();
                        const isLastLeft = pinned === 'left' && col.getIsLastColumn('left');
                        const isFirstRight =
                          pinned === 'right' && col.getIsFirstColumn('right');

                        return (
                          <td
                            key={cell.id}
                            style={{
                              ...getPinnedCellStyle(col, false),
                              width: col.getSize(),
                              minWidth: col.columnDef.minSize ?? 80,
                            }}
                            className={cn(
                              'align-middle text-[#1D2129]',
                              densitySpec.cellClass,
                              pinned &&
                                (selected
                                  ? 'bg-[#EEF4FF] group-hover/row:bg-[#E5EEFF]'
                                  : 'bg-white group-hover/row:bg-[#F7FAFF]'),
                              isLastLeft &&
                                scrollEdge.left &&
                                'border-r border-[#E5E7EB] after:pointer-events-none after:absolute after:inset-y-0 after:-right-3 after:w-3 after:bg-gradient-to-r after:from-slate-900/[0.06] after:to-transparent',
                              isFirstRight && 'border-l border-[#F0F2F6]',
                              isFirstRight &&
                                scrollEdge.right &&
                                'border-l-[#E5E7EB] before:pointer-events-none before:absolute before:inset-y-0 before:-left-3 before:w-3 before:bg-gradient-to-l before:from-slate-900/[0.06] before:to-transparent',
                              align === 'right' && 'text-right',
                              align === 'center' && 'text-center',
                              meta?.numeric &&
                                'tabular-nums font-medium text-[#1D2129] whitespace-nowrap',
                              meta?.mono && 'tabular-nums text-xs whitespace-nowrap',
                              meta?.cellClassName,
                            )}
                          >
                            {flexRender(col.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={table.getVisibleLeafColumns().length} className="p-0">
                    <EmptyState
                      compact
                      title={emptyTitle ?? (hasActiveFilters ? '无匹配查询记录' : '暂无业务数据')}
                      description={
                        emptyDescription ??
                        (hasActiveFilters
                          ? '请调整筛选条件或点击重置后重新查询。'
                          : '可通过上方操作栏新增记录，或使用顶栏业务演练模拟器生成数据。')
                      }
                      action={emptyAction}
                      actionLabel={
                        !emptyAction && hasActiveFilters ? '重置筛选条件' : undefined
                      }
                      onAction={
                        !emptyAction && hasActiveFilters
                          ? () => {
                              setPageIndex(0);
                              if (onResetFilters) {
                                onResetFilters();
                                return;
                              }
                              if (isSearchControlled) {
                                onSearchChange?.('');
                              } else {
                                setLocalSearch('');
                              }
                              onFilterChange?.({});
                            }
                          : undefined
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 现代分页栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0F2F6] bg-white px-5 py-3 text-xs text-[#4E5969]">
          <span className="tabular-nums text-[#86909C]">
            共{' '}
            <strong className="font-semibold text-[#1D2129]">
              {formatNumber(totalFilteredCount)}
            </strong>{' '}
            条记录
          </span>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              value={String(pageSize)}
              onValueChange={(val) => {
                setPageSize(Number(val));
                setPageIndex(0);
              }}
            >
              <SelectTrigger size="sm" className="h-[28px] w-[94px] px-2.5 text-xs tabular-nums">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    <span className="tabular-nums">{size} 条/页</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="上一页"
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
                className="inline-flex size-7 items-center justify-center rounded-md border border-[#E5E8EF] bg-white text-[#4E5969] transition-colors hover:border-[#BFD5FF] hover:bg-[#F7FAFF] hover:text-[#1664FF] disabled:pointer-events-none disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" />
              </button>

              {visiblePageNumbers.map((idx) => {
                const active = idx === pageIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`第 ${idx + 1} 页`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => table.setPageIndex(idx)}
                    className={cn(
                      'inline-flex h-7 min-w-[28px] items-center justify-center rounded-md px-2 text-xs tabular-nums transition-colors',
                      active
                        ? 'bg-[#1664FF] font-medium text-white shadow-[0_1px_2px_rgb(22_100_255/0.25)]'
                        : 'border border-transparent bg-transparent text-[#4E5969] hover:bg-[#F2F4F8] hover:text-[#1D2129]',
                    )}
                  >
                    {idx + 1}
                  </button>
                );
              })}

              <button
                type="button"
                aria-label="下一页"
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
                className="inline-flex size-7 items-center justify-center rounded-md border border-[#E5E8EF] bg-white text-[#4E5969] transition-colors hover:border-[#BFD5FF] hover:bg-[#F7FAFF] hover:text-[#1664FF] disabled:pointer-events-none disabled:opacity-40"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-[#86909C]">
              <span>跳至</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label="跳转页码"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value.replace(/[^\d]/g, ''))}
                onKeyDown={handleJumpPageKeyDown}
                className="h-7 w-[44px] rounded-md border border-[#DCE1EA] bg-white px-1.5 text-center text-xs tabular-nums text-[#1D2129] transition-colors focus:border-[#1664FF] focus:outline-none focus:ring-2 focus:ring-[#1664FF]/15"
              />
              <span>页</span>
            </div>
          </div>
        </div>
      </div>
        );
      })()}
    </div>
  );
}
