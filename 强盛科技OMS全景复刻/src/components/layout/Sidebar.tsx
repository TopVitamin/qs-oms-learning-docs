import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BadgeDollarSign,
  BarChart3,
  BellRing,
  BookOpen,
  Bot,
  Boxes,
  Building2,
  Calculator,
  CalendarRange,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  ClipboardList,
  Compass,
  Container,
  Cpu,
  CreditCard,
  Database,
  Download,
  FileCheck2,
  FileMinus2,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Gauge,
  Gift,
  GitFork,
  Globe,
  Handshake,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  MapPinned,
  MoveHorizontal,
  Network,
  Package,
  PackageCheck,
  PackageX,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  Percent,
  PieChart,
  Printer,
  QrCode,
  Radar,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  ScanBarcode,
  Send,
  Settings,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Split,
  Store,
  Tag,
  Tags,
  Terminal,
  Timer,
  TrendingUp,
  Truck,
  Undo2,
  Upload,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  getNavItemByPath,
  getNavTree,
  NAV_ITEMS,
  type NavCenterTree,
  type NavItem,
} from '@/data/navigation';
import { useUiStore } from '@/store/useUiStore';
import { SimpleTooltip } from '@/components/ui';
import type { CenterKey } from '@/types';

const NAV_ICON_MAP: Record<string, LucideIcon> = {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BadgeDollarSign,
  BarChart3,
  BellRing,
  BookOpen,
  Bot,
  Boxes,
  Building2,
  Calculator,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Compass,
  Container,
  Cpu,
  CreditCard,
  Database,
  Download,
  FileCheck2,
  FileMinus2,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Gauge,
  Gift,
  GitFork,
  Globe,
  Handshake,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  MapPinned,
  MoveHorizontal,
  Network,
  Package,
  PackageCheck,
  PackageX,
  PauseCircle,
  Percent,
  PieChart,
  Printer,
  QrCode,
  Radar,
  Radio,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  ScanBarcode,
  Send,
  Settings,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Split,
  Store,
  Tag,
  Tags,
  Terminal,
  Timer,
  TrendingUp,
  Truck,
  Undo2,
  Upload,
  Users,
  Wallet,
  Warehouse,
};

/** 首页「经营工作台」选中时，右侧子导航呈现高频核心作业快捷入口，避免空白感 */
const DASHBOARD_QUICK_PATHS = [
  '/orders/retail',
  '/orders/fulfillment-orders',
  '/inventory/overview',
  '/product/materials',
  '/product/sales-skus',
  '/strategy/order-audit',
  '/fulfillment/deliveries',
  '/finance/reconciliation',
] as const;

function renderNavIcon(name: string, className?: string) {
  const Icon = NAV_ICON_MAP[name] ?? Circle;
  return <Icon className={className} strokeWidth={1.75} aria-hidden="true" />;
}

/** 强盛科技 OMS 现代企业蓝几何品牌徽标 */
export function QiangshengLogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('size-8 shrink-0', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="qs-oms-logo-bg"
          x1="2"
          y1="2"
          x2="30"
          y2="30"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#1664FF" />
          <stop offset="100%" stopColor="#0942B8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#qs-oms-logo-bg)" />
      <path
        d="M16 6.5L24.5 11.25V20.75L16 25.5L7.5 20.75V11.25L16 6.5Z"
        stroke="white"
        strokeOpacity="0.96"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M16 15.8L24.2 11.3M16 15.8L7.8 11.3M16 15.8V25.2"
        stroke="white"
        strokeOpacity="0.72"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="16" cy="15.8" r="2.25" fill="#EEF4FF" />
    </svg>
  );
}

export interface SidebarProps {
  /** 兼容历史属性（左侧导航保持纯净无红点，待办汇总由工作台卡片与顶栏铃铛承接） */
  badgeCounts?: Record<string, number>;
  className?: string;
}

/**
 * 现代中国一线B端双栏三层导航架构（彻底废除鼠标悬停漂浮菜单）：
 * - 左轨（68px）：13个一级业务中心图标 + 简明短名导轨，清爽有序
 * - 右栏（196px，可折叠）：当前业务中心下全部二级分组与三级菜单常驻白底直达列表，零截断、零滑脱
 */
export function Sidebar({ className }: SidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const collapsed = useUiStore((s) => s.sidebarCollapsed || s.sidebarAutoCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  const clearDrawerStack = useUiStore((s) => s.clearDrawerStack);
  const pushToast = useUiStore((s) => s.pushToast);

  const navTree = useMemo(() => getNavTree(), []);
  const activePath = location.pathname.replace(/\/+$/, '') || '/dashboard';
  const activeNavItem = getNavItemByPath(activePath);
  const routeCenterKey: CenterKey = activeNavItem?.centerKey ?? 'dashboard';

  // 当前右侧白底子导航面板正在展示的一级业务中心（路由或路径变化时自动同步回当前页面中心）
  const [selectedCenterKey, setSelectedCenterKey] = useState<CenterKey>(routeCenterKey);

  useEffect(() => {
    setSelectedCenterKey(routeCenterKey);
  }, [activePath, routeCenterKey]);

  const activeCenter = useMemo(
    () => navTree.find((c) => c.key === selectedCenterKey) ?? navTree[0],
    [navTree, selectedCenterKey],
  );

  const quickNavItems = useMemo(
    () =>
      DASHBOARD_QUICK_PATHS.map((p) => getNavItemByPath(p)).filter(
        (item): item is NavItem => Boolean(item),
      ),
    [],
  );

  const handleNavigateItem = (item: NavItem) => {
    clearDrawerStack();
    if (item.unbuilt) {
      pushToast({
        tone: 'warning',
        title: item.shortTitle,
        description: '功能尚未搭建，请查看其他模块',
      });
    }
  };

  const handleSelectCenterRail = (center: NavCenterTree) => {
    setSelectedCenterKey(center.key);

    if (center.items.length === 1) {
      const onlyItem = center.items[0];
      handleNavigateItem(onlyItem);
      if (activePath !== onlyItem.path) {
        navigate(onlyItem.path);
      }
      return;
    }

    // 收起态点击多页业务中心时，平滑展开白底子导航栏，绝不弹出悬浮漂浮窗
    if (collapsed) {
      setSidebarCollapsed(false);
    }
  };

  return (
    <aside
      aria-label="OMS主导航"
      className={cn(
        'z-[var(--z-chrome)] flex h-full shrink-0 select-none transition-[width] duration-200 ease-out',
        collapsed
          ? 'w-[var(--oms-sidebar-collapsed-w)]'
          : 'w-[var(--oms-sidebar-w)]',
        className,
      )}
    >
      {/* 左侧 68px 一级业务中心图标导轨 */}
      <div className="flex h-full w-[var(--oms-rail-w)] shrink-0 flex-col border-r border-[#E8ECF2] bg-[#F7F9FC]">
        {/* 顶部品牌徽标 */}
        <div className="flex h-[var(--oms-topbar-h)] shrink-0 items-center justify-center border-b border-[#EBEEF5]">
          <SimpleTooltip side="right" content="强盛科技全渠道OMS中台 · 返回首页">
            <Link
              to="/dashboard"
              onClick={() => {
                clearDrawerStack();
                setSelectedCenterKey('dashboard');
              }}
              aria-label="强盛科技全渠道OMS中台"
              className="inline-flex items-center justify-center rounded-lg p-1 transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1664FF]/50"
            >
              <QiangshengLogoMark />
            </Link>
          </SimpleTooltip>
        </div>

        {/* 13个一级业务中心导轨列表 */}
        <nav
          aria-label="一级业务中心"
          className="flex-1 min-h-0 overflow-y-auto px-1.5 py-2 space-y-1"
        >
          {navTree.map((center) => {
            const isSelected = center.key === selectedCenterKey;
            const isRouteHere = center.key === routeCenterKey;

            return (
              <SimpleTooltip
                key={center.key}
                side="right"
                disabled={!collapsed}
                content={`${center.title} (${center.items.length})`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectCenterRail(center)}
                  aria-current={isRouteHere ? 'true' : undefined}
                  aria-pressed={isSelected}
                  className={cn(
                    'group relative flex w-full flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 px-1 transition-all duration-150',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
                    isSelected
                      ? 'bg-[#1664FF] text-white shadow-[0_2px_8px_-2px_rgb(22_100_255/0.45)]'
                      : isRouteHere
                        ? 'bg-[#E8F0FF] text-[#1664FF]'
                        : 'text-[#4E5969] hover:bg-[#EBEEF5]/80 hover:text-[#1D2129]',
                  )}
                >
                  <span className="inline-flex items-center justify-center">
                    {renderNavIcon(
                      center.icon,
                      cn(
                        'size-[17px] transition-colors',
                        isSelected
                          ? 'text-white'
                          : isRouteHere
                            ? 'text-[#1664FF]'
                            : 'text-[#6B7785] group-hover:text-[#1D2129]',
                      ),
                    )}
                  </span>
                  <span
                    className={cn(
                      'max-w-full truncate text-[11px] leading-[15px]',
                      isSelected || isRouteHere ? 'font-medium' : 'font-normal',
                    )}
                  >
                    {center.shortTitle}
                  </span>
                </button>
              </SimpleTooltip>
            );
          })}
        </nav>

        {/* 导轨底部：仅在子导航收起时展示展开入口 */}
        <div className="flex h-[var(--oms-footer-h)] shrink-0 items-center justify-center border-t border-[#EBEEF5]">
          <SimpleTooltip
            side="right"
            content={collapsed ? '展开二级菜单栏' : '收起二级菜单栏'}
          >
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={collapsed ? '展开左侧导航栏' : '收起左侧导航栏'}
              className="inline-flex size-7 items-center justify-center rounded-md text-[#86909C] transition-colors hover:bg-[#EAEEF5] hover:text-[#1664FF]"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-3.5" />
              ) : (
                <PanelLeftClose className="size-3.5" />
              )}
            </button>
          </SimpleTooltip>
        </div>
      </div>

      {/* 右侧 196px 二三级常驻白底子导航栏（收起时隐藏，零悬停漂浮菜单） */}
      {!collapsed && activeCenter && (
        <div className="flex h-full w-[var(--oms-subnav-w)] shrink-0 flex-col border-r border-[#E8ECF2] bg-white">
          {/* 顶部当前中心标题 / 品牌抬头 */}
          <div className="flex h-[var(--oms-topbar-h)] shrink-0 items-center justify-between border-b border-[#F0F2F6] px-4">
            {activeCenter.key === 'dashboard' ? (
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#1D2129]">
                    强盛科技
                  </span>
                  <span className="rounded bg-[#EEF4FF] px-1.5 py-0 text-[11px] font-semibold text-[#1664FF]">
                    OMS
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#86909C]">
                  订单与库存运营中台
                </p>
              </div>
            ) : (
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#1D2129]">
                  {activeCenter.title}
                </div>
                <p className="mt-0.5 text-[11px] tabular-nums text-[#86909C]">
                  {activeCenter.groupedItems.length} 个业务分组 · {activeCenter.items.length} 项
                </p>
              </div>
            )}
          </div>

          {/* 二级分组 + 三级直达菜单列表 */}
          <nav
            aria-label={`${activeCenter.title}子导航`}
            className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3"
          >
            {activeCenter.key === 'dashboard' ? (
              <div className="space-y-4">
                <div>
                  <div className="mb-1 px-2.5 text-[11px] font-medium text-[#86909C]">
                    经营总览
                  </div>
                  <div className="space-y-0.5">
                    {activeCenter.items.map((item) => {
                      const isActive = activePath === item.path;
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => handleNavigateItem(item)}
                          className={cn(
                            'flex h-[34px] items-center justify-between gap-2 rounded-md px-2.5 text-[13px] transition-colors',
                            isActive
                              ? 'bg-[#EEF4FF] font-medium text-[#1664FF]'
                              : 'text-[#4E5969] hover:bg-[#F5F7FA] hover:text-[#1D2129]',
                          )}
                        >
                          <span className="truncate">{item.shortTitle}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 px-2.5 text-[11px] font-medium text-[#86909C]">
                    高频业务直达
                  </div>
                  <div className="space-y-0.5">
                    {quickNavItems.map((item) => {
                      const isActive = activePath === item.path;
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => handleNavigateItem(item)}
                          className={cn(
                            'flex h-[32px] items-center justify-between gap-2 rounded-md px-2.5 text-xs transition-colors',
                            isActive
                              ? 'bg-[#EEF4FF] font-medium text-[#1664FF]'
                              : 'text-[#4E5969] hover:bg-[#F5F7FA] hover:text-[#1D2129]',
                          )}
                        >
                          <span className="truncate">{item.shortTitle}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {activeCenter.groupedItems.map((grp) => (
                  <div key={grp.group}>
                    <div className="mb-1 flex items-center justify-between px-2.5">
                      <span className="text-[11px] font-medium text-[#86909C]">
                        {grp.group}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      {grp.items.map((item) => {
                        const isActive = activePath === item.path;

                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => handleNavigateItem(item)}
                            aria-current={isActive ? 'page' : undefined}
                            className={cn(
                              'group/item flex h-[34px] items-center justify-between gap-2 rounded-md px-2.5 text-[12.5px] transition-colors',
                              isActive
                                ? 'bg-[#EEF4FF] font-medium text-[#1664FF]'
                                : item.unbuilt
                                  ? 'text-[#A9AEB8] hover:bg-[#F7F9FC] hover:text-[#86909C]'
                                  : 'text-[#4E5969] hover:bg-[#F5F7FA] hover:text-[#1D2129]',
                            )}
                          >
                            <span className="truncate">{item.shortTitle}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </nav>

          {/* 底部全景路由计数统计条（与页脚 32px 严丝合缝对齐） */}
          <div className="flex h-[var(--oms-footer-h)] shrink-0 items-center justify-between border-t border-[#F0F2F6] px-4">
            <span className="truncate text-[11px] tabular-nums text-[#86909C]">
              13中心 · {NAV_ITEMS.length}菜单
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
