import { useEffect, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { useUiStore } from '@/store/useUiStore';
import { TooltipProvider } from '@/components/ui';
import { FooterDisclaimer } from './FooterDisclaimer';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { WelcomeDisclaimerDialog } from './WelcomeDisclaimerDialog';
import { WorkspaceTabs } from './WorkspaceTabs';

export interface AppShellProps {
  children: ReactNode;
  /** 顶栏右侧「业务演练模拟器」入口槽位 */
  simulatorSlot?: ReactNode;
  /** 兼容历史属性 */
  aiTriggerSlot?: ReactNode;
  /** 左侧菜单实时异常/待办计数 */
  badgeCounts?: Record<string, number>;
  /** 顶栏告警铃铛计数 */
  alertCount?: number;
  /** 点击告警铃铛回调 */
  onAlertClick?: () => void;
  /** 打开全局 Cmd/Ctrl+K 搜索回调 */
  onOpenSearch?: () => void;
  /** 顶栏操作员菜单一键重置演示数据回调 */
  onResetDemoData?: () => void;
  /** 页脚数据状态提示 */
  sandboxStatusText?: string;
  /** 页脚数据摘要提示 */
  dataSummaryText?: string;
  /** 页脚最近同步时间 ISO */
  lastSyncedAt?: string;
  /** 是否在外部自行挂载 WelcomeDisclaimerDialog */
  hideWelcomeDialog?: boolean;
  /** 主内容区自定义样式 */
  mainClassName?: string;
}

export function AppShell({
  children,
  simulatorSlot,
  badgeCounts,
  alertCount = 0,
  onAlertClick,
  onOpenSearch,
  onResetDemoData,
  sandboxStatusText,
  dataSummaryText,
  lastSyncedAt,
  hideWelcomeDialog = false,
  mainClassName,
}: AppShellProps) {
  const setSidebarAutoCollapsed = useUiStore((s) => s.setSidebarAutoCollapsed);

  // <1200px 窄屏视口仅切换临时自动折叠态，不覆盖用户持久化偏好，恢复宽屏后自动还原
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 1199px)');
    const handleChange = (e: MediaQueryListEvent | MediaQueryList) => {
      setSidebarAutoCollapsed(e.matches);
    };
    setSidebarAutoCollapsed(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [setSidebarAutoCollapsed]);

  return (
    <TooltipProvider delayDuration={220}>
      <div className="flex h-screen w-screen overflow-hidden bg-[#F4F6F9] text-[#1D2129]">
        <Sidebar badgeCounts={badgeCounts} />

        <div className="flex min-w-0 flex-1 flex-col h-full overflow-hidden">
          <Topbar
            simulatorSlot={simulatorSlot}
            alertCount={alertCount}
            onAlertClick={onAlertClick}
            onOpenSearch={onOpenSearch}
            onResetDemoData={onResetDemoData}
          />

          <WorkspaceTabs />

          <main
            className={cn(
              'flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-[#F4F6F9] p-4',
              mainClassName,
            )}
          >
            <div className="mx-auto w-full max-w-[1840px]">{children}</div>
          </main>

          <FooterDisclaimer
            statusText={sandboxStatusText}
            dataSummaryText={dataSummaryText}
            lastSyncedAt={lastSyncedAt}
          />
        </div>

        {!hideWelcomeDialog && <WelcomeDisclaimerDialog />}
      </div>
    </TooltipProvider>
  );
}
