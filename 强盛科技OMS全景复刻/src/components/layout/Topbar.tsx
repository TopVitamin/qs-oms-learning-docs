import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  Bell,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { SANDBOX_DISCLAIMER } from '@/lib/format';
import {
  getNavCenterByKey,
  getNavItemByPath,
  getNavItemsByCenter,
} from '@/data/navigation';
import { useUiStore } from '@/store/useUiStore';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  SimpleTooltip,
} from '@/components/ui';

export interface TopbarProps {
  /** 右侧业务演练模拟器入口槽位 */
  simulatorSlot?: ReactNode;
  /** 兼容历史属性 */
  aiTriggerSlot?: ReactNode;
  /** 未处理异常告警数 */
  alertCount?: number;
  /** 点击告警铃铛回调 */
  onAlertClick?: () => void;
  /** 打开全局 Cmd/Ctrl+K 搜索回调 */
  onOpenSearch?: () => void;
  /** 可选：在操作员菜单中展示一键重置演示数据入口 */
  onResetDemoData?: () => void;
  className?: string;
}

export function Topbar({
  simulatorSlot,
  alertCount = 0,
  onAlertClick,
  onOpenSearch,
  onResetDemoData,
  className,
}: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed || s.sidebarAutoCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const setWelcomeDialogOpen = useUiStore((s) => s.setWelcomeDialogOpen);
  const clearDrawerStack = useUiStore((s) => s.clearDrawerStack);
  const pushToast = useUiStore((s) => s.pushToast);

  const activePath = location.pathname.replace(/\/+$/, '') || '/dashboard';
  const navItem = getNavItemByPath(activePath);
  const centerMeta = navItem ? getNavCenterByKey(navItem.centerKey) : undefined;
  const centerFirstItem = navItem
    ? getNavItemsByCenter(navItem.centerKey)[0]
    : undefined;

  const handleOpenSearch = () => {
    if (onOpenSearch) {
      onOpenSearch();
    } else {
      setCommandPaletteOpen(true);
    }
  };

  const handleAlertClick = () => {
    clearDrawerStack();
    pushToast({
      tone: 'warning',
      title: '22类异常预警',
      description: '功能尚未搭建，请查看其他模块',
    });
    if (onAlertClick) {
      onAlertClick();
    } else {
      navigate('/integration/alerts');
    }
  };

  return (
    <header
      className={cn(
        'sticky top-0 z-[var(--z-chrome)] flex h-[var(--oms-topbar-h)] shrink-0 items-center justify-between gap-2 sm:gap-4',
        'border-b border-[#EBEEF5] bg-white px-3 sm:px-4',
        className,
      )}
    >
      {/* 左侧子导航折叠开关 + 清晰面包屑 */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <SimpleTooltip
          side="bottom"
          content={sidebarCollapsed ? '展开子导航栏' : '收起子导航栏'}
        >
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? '展开导航菜单' : '收起导航菜单'}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        </SimpleTooltip>

        <nav aria-label="当前位置" className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
          {centerMeta && navItem ? (
            <>
              {centerFirstItem ? (
                <Link
                  to={centerFirstItem.path}
                  onClick={() => clearDrawerStack()}
                  className="shrink-0 text-[#86909C] transition-colors hover:text-[#1664FF]"
                >
                  {centerMeta.title}
                </Link>
              ) : (
                <span className="shrink-0 text-[#86909C]">{centerMeta.title}</span>
              )}
              {navItem.centerKey !== 'dashboard' && (
                <>
                  <ChevronRight
                    className="size-3.5 shrink-0 text-[#C9D2DF]"
                    aria-hidden="true"
                  />
                  <span className="hidden lg:inline shrink-0 text-[#86909C]">
                    {navItem.group}
                  </span>
                </>
              )}
              <ChevronRight
                className="size-3.5 shrink-0 text-[#C9D2DF]"
                aria-hidden="true"
              />
              <span className="truncate font-medium text-[#1D2129]">
                {navItem.title}
              </span>
            </>
          ) : (
            <span className="font-medium text-[#1D2129]">强盛科技全渠道OMS中台</span>
          )}
        </nav>
      </div>

      {/* 右侧轻量化工具区：无框柔底搜索 + 演练模拟器 + 消息 + 演示说明 + 操作员 */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={handleOpenSearch}
          aria-label="打开全局快捷搜索 (Cmd+K)"
          className={cn(
            'hidden md:flex h-8 w-[220px] lg:w-[260px] shrink-0 items-center justify-between gap-2',
            'rounded-lg bg-[#F2F4F8] px-3 text-xs text-[#86909C]',
            'transition-all duration-150 hover:bg-[#EAEFF6] hover:text-[#4E5969]',
            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search className="size-3.5 shrink-0 text-[#86909C]" aria-hidden="true" />
            <span className="truncate">搜单号 / SKU / SN / 菜单...</span>
          </span>
          <kbd className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#86909C] shadow-[0_1px_1px_rgb(15_23_42/0.05)]">
            ⌘K
          </kbd>
        </button>

        <SimpleTooltip content="全局快捷搜索 (⌘K)">
          <button
            type="button"
            onClick={handleOpenSearch}
            aria-label="打开全局快捷搜索"
            className="inline-flex md:hidden size-8 items-center justify-center rounded-md text-[#4E5969] hover:bg-[#F2F4F8] hover:text-[#1664FF]"
          >
            <Search className="size-4" />
          </button>
        </SimpleTooltip>

        {/* 业务演练模拟器 */}
        {simulatorSlot}

        {/* 消息铃铛 */}
        <SimpleTooltip content="系统消息与预警">
          <button
            type="button"
            onClick={handleAlertClick}
            aria-label="业务异常预警中心"
            className="relative inline-flex size-8 items-center justify-center rounded-md text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF]"
          >
            <Bell className="size-4" strokeWidth={1.75} />
            {alertCount > 0 && (
              <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[#F53F3F]" />
            )}
          </button>
        </SimpleTooltip>

        {/* 强制免责声明展示位②：顶栏「演示说明」轻量信息入口 */}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF]"
            >
              <Info className="size-3.5 text-[#1664FF]" aria-hidden="true" />
              <span className="hidden sm:inline">演示说明</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-4">
            <div className="min-w-0">
              <h4 className="text-[13.5px] font-semibold text-[#1D2129]">
                强盛科技OMS教学演示沙箱
              </h4>
              <p className="mt-2 rounded-lg bg-[#FFF7E8] px-3 py-2 text-xs leading-5 text-[#B85400]">
                {SANDBOX_DISCLAIMER}
              </p>
              <p className="mt-2.5 text-xs leading-5 text-[#4E5969]">
                全部业务状态、五层库存与策略规则均持久化在浏览器本地，您可随时在模拟器或操作员菜单中一键恢复初始种子数据。
              </p>
              <div className="mt-3.5 flex items-center justify-end">
                <PopoverClose asChild>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => setWelcomeDialogOpen(true)}
                  >
                    <BookOpen className="size-3.5" />
                    查看体验导览
                  </Button>
                </PopoverClose>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <span className="hidden sm:inline-block h-4 w-px bg-[#EBEEF5]" aria-hidden="true" />

        {/* 管理员操作菜单 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-2 rounded-full pl-1 pr-2 text-xs transition-colors hover:bg-[#F2F4F8]"
            >
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-[#1664FF] text-[11px] font-semibold text-white">
                陈
              </span>
              <span className="hidden lg:inline text-xs font-medium text-[#1D2129]">
                陈明远
              </span>
              <ChevronDown className="size-3.5 text-[#86909C]" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal py-2">
              <div className="text-xs font-semibold text-[#1D2129]">陈明远（OMS管理员）</div>
              <div className="mt-0.5 text-[11px] text-[#86909C]">
                深圳强盛科技股份有限公司
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setWelcomeDialogOpen(true)}>
              <Info className="text-[#1664FF]" />
              <span>演示说明与体验导览</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                clearDrawerStack();
                navigate('/settings/business-params');
              }}
            >
              <Settings className="text-[#4E5969]" />
              <span>全局业务参数与脱敏</span>
            </DropdownMenuItem>
            {onResetDemoData && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem danger onSelect={onResetDemoData}>
                  <RotateCcw />
                  <span>一键重置演示数据</span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
