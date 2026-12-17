import { Columns3, RotateCcw } from 'lucide-react';
import {
  Button,
  Checkbox,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui';

export interface ColumnVisibilityOption {
  id: string;
  label: string;
  visible: boolean;
  pinned?: 'left' | 'right' | false;
}

export interface ColumnSettingsPopoverProps {
  columns: ColumnVisibilityOption[];
  onToggleColumn: (columnId: string) => void;
  onShowAll: () => void;
  onReset: () => void;
}

export function ColumnSettingsPopover({
  columns,
  onToggleColumn,
  onShowAll,
  onReset,
}: ColumnSettingsPopoverProps) {
  const visibleCount = columns.filter((c) => c.visible).length;
  const hiddenCount = columns.length - visibleCount;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" className="gap-1.5">
          <Columns3 className="size-3.5 text-[#4E5969]" />
          <span>列设置</span>
          {hiddenCount > 0 && (
            <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#EEF4FF] px-1.5 text-[11px] font-semibold tabular-nums text-[#1664FF]">
              {visibleCount}/{columns.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0 overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#F0F2F6] px-3.5 py-2.5">
          <div>
            <div className="text-xs font-semibold text-[#1D2129]">展示列配置</div>
            <div className="text-[11px] tabular-nums text-[#86909C]">
              已显示 {visibleCount} / {columns.length} 列（自动记忆）
            </div>
          </div>
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={onShowAll}
              className="text-[11px] font-medium text-[#1664FF] hover:text-[#0E52DB]"
            >
              全部显示
            </button>
          )}
        </div>

        <div className="max-h-64 space-y-0.5 overflow-y-auto p-1.5">
          {columns.map((col) => {
            const isLastVisible = col.visible && visibleCount <= 1;
            return (
              <label
                key={col.id}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-[#1D2129] transition-colors hover:bg-[#F5F7FA]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Checkbox
                    checked={col.visible}
                    disabled={isLastVisible}
                    onCheckedChange={() => onToggleColumn(col.id)}
                  />
                  <span className="truncate">{col.label}</span>
                </span>
                {col.pinned && (
                  <span className="shrink-0 rounded bg-[#F2F4F8] px-1.5 py-0.5 text-[11px] font-medium text-[#86909C]">
                    {col.pinned === 'left' ? '左固定' : '右固定'}
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-[#F0F2F6] bg-[#FAFBFD] px-3.5 py-2">
          <span className="text-[11px] text-[#86909C]">按表格独立保存</span>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4E5969] transition-colors hover:text-[#1664FF]"
          >
            <RotateCcw className="size-3" />
            恢复默认
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
