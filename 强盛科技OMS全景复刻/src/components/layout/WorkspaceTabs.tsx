import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronDown, FileText, Home, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { getNavItemByPath } from '@/data/navigation';
import { useUiStore } from '@/store/useUiStore';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui';

export function WorkspaceTabs() {
  const location = useLocation();
  const navigate = useNavigate();

  const openTabs = useUiStore((s) => s.openTabs);
  const drawerStack = useUiStore((s) => s.drawerStack);
  const resetEpoch = useUiStore((s) => s.resetEpoch);
  const syncWorkspaceTab = useUiStore((s) => s.syncWorkspaceTab);
  const closeWorkspaceTab = useUiStore((s) => s.closeWorkspaceTab);
  const closeOtherWorkspaceTabs = useUiStore((s) => s.closeOtherWorkspaceTabs);
  const closeAllWorkspaceTabs = useUiStore((s) => s.closeAllWorkspaceTabs);
  const clearDrawerStack = useUiStore((s) => s.clearDrawerStack);
  const tabItemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const activePath = location.pathname.replace(/\/+$/, '') || '/dashboard';
  const activeNavItem = getNavItemByPath(activePath);
  const topDrawerEntry =
    drawerStack.length > 0 ? drawerStack[drawerStack.length - 1] : null;

  useEffect(() => {
    if (activeNavItem && activePath !== '/dashboard') {
      syncWorkspaceTab(activePath, activeNavItem.shortTitle);
    }
  }, [activeNavItem, activePath, syncWorkspaceTab, resetEpoch]);

  useEffect(() => {
    const activeNode = tabItemRefs.current[activePath];
    activeNode?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activePath, openTabs.length]);

  const handleSelectTab = (path: string) => {
    if (drawerStack.length > 0) {
      clearDrawerStack();
    }
    if (path !== activePath) {
      navigate(path);
    }
  };

  const handleCloseTab = (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    const isActive = path === activePath;
    const fallbackPath = closeWorkspaceTab(path, isActive);
    if (isActive) {
      navigate(fallbackPath);
    }
  };

  return (
    <div
      role="navigation"
      aria-label="工作区多页签栏"
      className="flex h-[var(--oms-tabs-h)] shrink-0 items-center justify-between border-b border-[#E8ECF2] bg-[#F7F9FC] px-3 select-none"
    >
      {/* 左侧轻盈胶囊芯片式多页签列表 */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1">
        {openTabs.map((tab) => {
          const isCurrentRoute = tab.path === activePath;
          const isVisuallyActive = isCurrentRoute && !topDrawerEntry;

          return (
            <div
              key={tab.path}
              ref={(node) => {
                tabItemRefs.current[tab.path] = node;
              }}
              role="button"
              tabIndex={0}
              onClick={() => handleSelectTab(tab.path)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleSelectTab(tab.path);
                }
              }}
              className={cn(
                'group relative inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-xs transition-all duration-150',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
                isVisuallyActive
                  ? 'border border-[#E5E8EF] bg-white font-medium text-[#1664FF] shadow-[0_1px_2px_rgb(15_23_42/0.05)]'
                  : isCurrentRoute
                    ? 'bg-[#EEF2F7] text-[#1D2129] hover:text-[#1664FF]'
                    : 'bg-transparent text-[#4E5969] hover:bg-[#EDF1F7] hover:text-[#1D2129]',
              )}
            >
              {tab.pinned && (
                <Home className="size-3 shrink-0 opacity-85" aria-hidden="true" />
              )}
              <span className="max-w-[132px] truncate">{tab.title}</span>
              {!tab.pinned && (
                <button
                  type="button"
                  aria-label={`关闭页签 ${tab.title}`}
                  onClick={(e) => handleCloseTab(e, tab.path)}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={cn(
                    'inline-flex size-4 items-center justify-center rounded transition-all',
                    isVisuallyActive
                      ? 'text-[#1664FF]/70 hover:bg-[#EEF4FF] hover:text-[#1664FF]'
                      : 'text-[#86909C] opacity-0 hover:bg-[#E2E7F0] hover:text-[#1D2129] group-hover:opacity-100 focus-visible:opacity-100',
                  )}
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* 当前打开的全宽单据详情页签 */}
        {topDrawerEntry && (
          <div
            className="inline-flex h-[26px] shrink-0 items-center gap-1.5 rounded-md bg-[#EEF4FF] px-2.5 text-xs font-medium text-[#1664FF] ring-1 ring-[#BFD5FF]/70"
          >
            <FileText className="size-3 shrink-0" aria-hidden="true" />
            <span className="max-w-[190px] truncate tabular-nums">
              {topDrawerEntry.label ? `${topDrawerEntry.label}: ` : '详情: '}
              {topDrawerEntry.docNo}
            </span>
            <button
              type="button"
              aria-label="关闭单据详情页签"
              onClick={clearDrawerStack}
              className="inline-flex size-4 items-center justify-center rounded text-[#1664FF]/75 transition-colors hover:bg-[#DCE8FF] hover:text-[#0E52DB]"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>

      {/* 右侧页签快捷操作菜单 */}
      <div className="ml-2 flex shrink-0 items-center border-l border-[#EBEEF5] pl-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="页签管理操作"
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs text-[#4E5969] transition-colors hover:bg-[#EFF2F7] hover:text-[#1664FF]"
            >
              <span className="hidden sm:inline">页签操作</span>
              <ChevronDown className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            {topDrawerEntry && (
              <>
                <DropdownMenuItem onSelect={clearDrawerStack}>
                  关闭当前详情视图
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              disabled={activePath === '/dashboard'}
              onSelect={() => {
                const fallback = closeWorkspaceTab(activePath, true);
                navigate(fallback);
              }}
            >
              关闭当前页签
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                closeOtherWorkspaceTabs(activePath);
              }}
            >
              关闭其他页签
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                closeAllWorkspaceTabs();
                navigate('/dashboard');
              }}
            >
              关闭全部页签
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
