import type { ColumnDef, SortingState } from '@tanstack/react-table';
import type { ReactNode } from 'react';
import type { StatusTone, TableDensity } from '@/types';

export type { StatusTone, TableDensity };

export interface StatusTabItem {
  key: string;
  label: string;
  count: number;
  tone?: StatusTone;
}

export interface FilterOption {
  label: string;
  value: string;
  badge?: string | number;
}

export interface FilterFieldConfig {
  key: string;
  label: string;
  type: 'text' | 'select' | 'multi-select' | 'date-range' | 'number-range';
  placeholder?: string;
  options?: FilterOption[];
  /** 是否在折叠区（高级筛选）中展示，false 或省略为常驻首行 */
  advanced?: boolean;
}

export interface DateRangeValue {
  from?: string;
  to?: string;
}

export interface NumberRangeValue {
  min?: string | number;
  max?: string | number;
}

export interface BulkActionItem<TData> {
  key: string;
  label: string;
  icon?: ReactNode;
  variant?: 'default' | 'primary' | 'danger';
  disabled?: (rows: TData[]) => boolean;
  disabledReason?: string | ((rows: TData[]) => string | undefined);
  onClick: (rows: TData[], clearSelection: () => void) => void;
}

export interface ProColumnMeta<TData = unknown> {
  align?: 'left' | 'center' | 'right';
  /** 是否为数值/金额/库存/托数列（强制 tabular-nums 右对齐） */
  numeric?: boolean;
  /** 是否为等宽单号/SKU列（font-mono tabular-nums） */
  mono?: boolean;
  /** 列设置面板与 CSV 导出优先使用的中文列名 */
  headerLabel?: string;
  /** 是否允许导出至 CSV（操作列默认 false） */
  csvExport?: boolean;
  /** 自定义 CSV 单元格文本格式化器 */
  csvFormatter?: (row: TData) => string | number | boolean | null | undefined;
  /** 表头与单元格附加样式 */
  headerClassName?: string;
  cellClassName?: string;
}

export interface ProTableProps<TData> {
  /** 唯一表格ID，用于对接 useTablePreferences 持久化密度与列显隐 */
  tableId: string;
  data: TData[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  getRowId: (row: TData) => string;

  /** 顶部状态Tab计数器 */
  statusTabs?: StatusTabItem[];
  activeStatusTab?: string;
  onStatusTabChange?: (tabKey: string) => void;

  /** 关键词与多维筛选栏 */
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  filterFields?: FilterFieldConfig[];
  filterValues?: Record<string, unknown>;
  onFilterChange?: (next: Record<string, unknown>) => void;
  onResetFilters?: () => void;

  /** 左右固定列（传入 column id） */
  pinnedLeft?: string[];
  pinnedRight?: string[];
  /** 首次打开未自定义列设置时的默认隐藏列ID（可在列设置面板随时勾选恢复） */
  defaultHiddenColumnIds?: string[];

  /** 行勾选与底部悬浮批量栏 */
  enableRowSelection?: boolean;
  bulkActions?: BulkActionItem<TData>[];

  /** 工具栏、密度、CSV导出、排序、分页与行点击 */
  toolbarExtra?: ReactNode;
  defaultDensity?: TableDensity;
  enableCsvExport?: boolean;
  csvFileName?: string;
  initialSorting?: SortingState;
  defaultPageSize?: number;
  onRowClick?: (row: TData) => void;

  /** 空态自定义 */
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  className?: string;
}
