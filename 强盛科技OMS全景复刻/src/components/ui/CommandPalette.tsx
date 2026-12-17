import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Compass,
  CornerDownLeft,
  FileText,
  Package,
  QrCode,
  RotateCcw,
  Search,
  ShoppingBag,
  Sliders,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/store/useUiStore';
import type { DocumentRef, StatusTone } from '@/types';
import { StatusPill } from './StatusPill';

export type CommandEntryCategory =
  | 'page'
  | 'order'
  | 'fulfillment'
  | 'aftersales'
  | 'sku'
  | 'sn'
  | 'strategy'
  | 'doc'
  | 'action';

export interface CommandPaletteEntry {
  id: string;
  category: CommandEntryCategory;
  categoryLabel?: string;
  title: string;
  subtitle?: string;
  /** 单号 / SKU / SN 等宽代码 */
  code?: string;
  keywords?: string[];
  badge?: string;
  badgeTone?: StatusTone;
  icon?: ReactNode;
  path?: string;
  docRef?: DocumentRef;
  onSelect?: () => void;
}

export interface CommandPaletteProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  entries: CommandPaletteEntry[];
  onSelectEntry?: (entry: CommandPaletteEntry) => void;
  placeholder?: string;
  emptyText?: string;
}

const CATEGORY_ORDER: CommandEntryCategory[] = [
  'page',
  'order',
  'fulfillment',
  'aftersales',
  'sku',
  'sn',
  'strategy',
  'doc',
  'action',
];

const CATEGORY_DEFAULT_LABEL: Record<CommandEntryCategory, string> = {
  page: '导航菜单页面',
  order: '销售订单',
  fulfillment: '履约发货单',
  aftersales: '售后与逆向单',
  sku: '商品与基础物料',
  sn: 'SN 唯一码台账',
  strategy: '策略规则',
  doc: '其他关联单据',
  action: '快捷演练动作',
};

function CategoryIcon({ category }: { category: CommandEntryCategory }) {
  switch (category) {
    case 'page':
      return <Compass className="size-3.5" />;
    case 'order':
      return <ShoppingBag className="size-3.5" />;
    case 'fulfillment':
      return <Truck className="size-3.5" />;
    case 'aftersales':
      return <RotateCcw className="size-3.5" />;
    case 'sku':
      return <Package className="size-3.5" />;
    case 'sn':
      return <QrCode className="size-3.5" />;
    case 'strategy':
      return <Sliders className="size-3.5" />;
    case 'action':
      return <Sparkles className="size-3.5" />;
    default:
      return <FileText className="size-3.5" />;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (terms.length === 0) return <>{text}</>;

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = terms.some((t) => part.toLowerCase() === t.toLowerCase());
        return isMatch ? (
          <mark
            key={idx}
            className="rounded-lg bg-[#EEF4FF] px-0.5 font-medium text-[#1664FF]"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        );
      })}
    </>
  );
}

export function CommandPalette({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  entries,
  onSelectEntry,
  placeholder = '搜索 79 页菜单、单号 (SO-/FO-/AS-)、SN码、SKU 或策略规则...',
  emptyText = '未找到匹配的菜单、单据或商品，请更换关键词重试。',
}: CommandPaletteProps) {
  const storeOpen = useUiStore((s) => s.commandPaletteOpen);
  const setStoreOpen = useUiStore((s) => s.setCommandPaletteOpen);

  const open = controlledOpen ?? storeOpen;
  const setOpen = controlledOnOpenChange ?? setStoreOpen;

  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<CommandEntryCategory | 'ALL'>('ALL');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // 每次打开重置搜索词与游标
  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveCategory('ALL');
      setActiveIndex(0);
    }
  }, [open]);

  const availableCategories = useMemo(() => {
    const present = new Set<CommandEntryCategory>();
    for (const entry of entries) present.add(entry.category);
    return CATEGORY_ORDER.filter((c) => present.has(c));
  }, [entries]);

  const groupedResults = useMemo(() => {
    const normalizedTerms = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const filtered = entries.filter((entry) => {
      if (activeCategory !== 'ALL' && entry.category !== activeCategory) {
        return false;
      }
      if (normalizedTerms.length === 0) return true;
      const haystack = [
        entry.title,
        entry.subtitle ?? '',
        entry.code ?? '',
        entry.badge ?? '',
        entry.categoryLabel ?? CATEGORY_DEFAULT_LABEL[entry.category],
        ...(entry.keywords ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return normalizedTerms.every((term) => haystack.includes(term));
    });

    // 无搜索词时每组最多展示 6 条，搜索时每组最多展示 12 条，保证渲染极速
    const perGroupLimit = normalizedTerms.length === 0 ? 6 : 12;
    const groups: Array<{
      category: CommandEntryCategory;
      label: string;
      items: CommandPaletteEntry[];
    }> = [];

    for (const cat of CATEGORY_ORDER) {
      const catItems = filtered.filter((e) => e.category === cat).slice(0, perGroupLimit);
      if (catItems.length > 0) {
        groups.push({
          category: cat,
          label: catItems[0].categoryLabel ?? CATEGORY_DEFAULT_LABEL[cat],
          items: catItems,
        });
      }
    }

    const flatItems = groups.flatMap((g) => g.items);
    return { groups, flatItems, totalMatches: filtered.length };
  }, [entries, query, activeCategory]);

  // 结果变化时将高亮游标收敛至合法范围
  useEffect(() => {
    setActiveIndex(0);
  }, [query, activeCategory]);

  const safeActiveIndex =
    groupedResults.flatItems.length === 0
      ? 0
      : Math.min(activeIndex, groupedResults.flatItems.length - 1);

  useEffect(() => {
    const el = itemRefs.current[safeActiveIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [safeActiveIndex]);

  const executeEntry = (entry: CommandPaletteEntry) => {
    setOpen(false);
    entry.onSelect?.();
    onSelectEntry?.(entry);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const count = groupedResults.flatItems.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (count > 0) setActiveIndex((prev) => (prev + 1) % count);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (count > 0) setActiveIndex((prev) => (prev - 1 + count) % count);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = groupedResults.flatItems[safeActiveIndex];
      if (target) executeEntry(target);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  let runningIndex = -1;
  const activeOptionId =
    groupedResults.flatItems.length > 0
      ? `oms-cmd-opt-${groupedResults.flatItems[safeActiveIndex]?.id}`
      : undefined;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="oms-overlay fixed inset-0 z-[var(--z-dialog)] bg-[var(--oms-scrim)] backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className={cn(
            'oms-dialog-content fixed left-1/2 top-[15%] z-[var(--z-dialog)] w-[580px] max-w-[calc(100vw-32px)] -translate-x-1/2',
            'flex max-h-[72vh] flex-col overflow-hidden rounded-xl border border-[var(--oms-border)] bg-white shadow-[var(--shadow-floating)] focus:outline-none',
          )}
          style={{
            animation: 'oms-fade-in 150ms ease-out',
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            全局快捷命令与单据搜索
          </DialogPrimitive.Title>

          {/* 顶部搜索输入栏 */}
          <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--oms-border-subtle)] px-4 py-3.5">
            <Search className="size-4 shrink-0 text-[var(--oms-brand)]" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls="oms-command-listbox"
              aria-autocomplete="list"
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              className="flex-1 bg-transparent text-sm text-[#1D2129] placeholder:text-[#86909C] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="清空搜索"
                className="inline-flex size-5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="size-3.5" />
              </button>
            )}
            <kbd className="hidden sm:inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-400">
              ESC
            </kbd>
          </div>

          {/* 快捷分类过滤条（固定高度不压缩、横向平滑滚动） */}
          {availableCategories.length > 1 && (
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[#F0F2F6] bg-[#FAFBFD] px-3 py-2">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={cn(
                  'shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                  activeCategory === 'ALL'
                    ? 'bg-[#1664FF] text-white'
                    : 'text-[#4E5969] hover:bg-[#EAEEF5] hover:text-[#1D2129]',
                )}
              >
                全部
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    'shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                    activeCategory === cat
                      ? 'bg-[#1664FF] text-white'
                      : 'text-[#4E5969] hover:bg-[#EAEEF5] hover:text-[#1D2129]',
                  )}
                >
                  {CATEGORY_DEFAULT_LABEL[cat]}
                </button>
              ))}
            </div>
          )}

          {/* 分组搜索结果列表 */}
          <div
            id="oms-command-listbox"
            className="flex-1 overflow-y-auto p-2"
            role="listbox"
            aria-label="搜索结果"
          >
            {groupedResults.groups.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-[13px] font-medium text-slate-600">{emptyText}</p>
                <p className="mt-1 text-xs text-slate-400">
                  支持多关键词空格组合检索，如「天猫 礼盒」「SO-」「QS-GAN」
                </p>
              </div>
            ) : (
              groupedResults.groups.map((group) => (
                <div key={group.category} className="mb-2 last:mb-0">
                  <div className="px-2.5 py-1 text-[11px] font-medium tracking-wide text-slate-400">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((entry) => {
                      runningIndex += 1;
                      const currentIdx = runningIndex;
                      const isActive = currentIdx === safeActiveIndex;

                      return (
                        <button
                          key={entry.id}
                          id={`oms-cmd-opt-${entry.id}`}
                          ref={(node) => {
                            itemRefs.current[currentIdx] = node;
                          }}
                          type="button"
                          tabIndex={-1}
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() => executeEntry(entry)}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                            isActive
                              ? 'bg-[#EEF4FF] text-[#1D2129]'
                              : 'text-[#4E5969] hover:bg-[#F7F9FC]',
                          )}
                        >
                          <span
                            className={cn(
                              'inline-flex size-7 shrink-0 items-center justify-center rounded-md',
                              isActive
                                ? 'bg-white text-[#1664FF] shadow-[0_1px_2px_rgb(22_100_255/0.12)]'
                                : 'bg-[#F2F4F8] text-[#86909C]',
                            )}
                            aria-hidden="true"
                          >
                            {entry.icon ?? <CategoryIcon category={entry.category} />}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {entry.code && (
                                <span className="text-xs tabular-nums font-medium text-[#1664FF] shrink-0">
                                  <HighlightText text={entry.code} query={query} />
                                </span>
                              )}
                              <span className="truncate text-[13px] font-medium text-[#1D2129]">
                                <HighlightText text={entry.title} query={query} />
                              </span>
                            </div>
                            {entry.subtitle && (
                              <div className="mt-0.5 truncate text-xs text-[#86909C]">
                                <HighlightText text={entry.subtitle} query={query} />
                              </div>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {entry.badge && (
                              <StatusPill tone={entry.badgeTone ?? 'neutral'} size="sm">
                                {entry.badge}
                              </StatusPill>
                            )}
                            {isActive && (
                              <CornerDownLeft
                                className="size-3.5 text-[#1664FF]"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 底部键盘引导条 */}
          <div className="flex shrink-0 items-center justify-between border-t border-[#F0F2F6] bg-[#FAFBFD] px-4 py-2 text-[11px] text-[#6B7785]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-[#E5E8EF] bg-white px-1 py-0.5 font-mono text-[11px]">
                  ↑↓
                </kbd>
                切换
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-[#E5E8EF] bg-white px-1 py-0.5 font-mono text-[11px]">
                  ↵
                </kbd>
                打开页面或单据详情
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-[#E5E8EF] bg-white px-1 py-0.5 font-mono text-[11px]">
                  Esc
                </kbd>
                关闭
              </span>
            </div>
            <span className="tabular-nums text-[#6B7785]">
              {query.trim()
                ? `匹配 ${groupedResults.totalMatches} 项`
                : '快捷导航 · 输入关键词检索全站单据'}
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
