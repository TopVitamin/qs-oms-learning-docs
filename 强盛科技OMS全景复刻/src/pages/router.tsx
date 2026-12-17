import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useRoutes, type RouteObject } from 'react-router';
import { AlertTriangle, Compass, Loader2, RefreshCw, Search } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { useUiStore } from '@/store/useUiStore';
import { allocationRoutes } from './allocation/routes';
import { dashboardRoutes } from './dashboard/routes';
import { financeRoutes } from './finance/routes';
import { foundationRoutes } from './foundation/routes';
import { fulfillmentRoutes } from './fulfillment/routes';
import { integrationRoutes } from './integration/routes';
import { inventoryRoutes } from './inventory/routes';
import { ordersRoutes } from './orders/routes';
import { productRoutes } from './product/routes';
import { reportsRoutes } from './reports/routes';
import { settingsRoutes } from './settings/routes';
import { strategyRoutes } from './strategy/routes';
import { supplyPromoRoutes } from './supply-promo/routes';

interface RouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '业务模块加载或渲染异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[OmsRouterView] RouteErrorBoundary caught:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[55vh] items-center justify-center p-4">
          <Card padding="lg" className="max-w-md w-full text-center space-y-3.5">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertTriangle className="size-6" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">当前业务页面加载异常</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {this.state.errorMessage}。左侧导航与其余业务中心保持可用，您可以重试加载当前页或切换其他页面。
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              >
                <RefreshCw className="size-3.5" />
                重试当前模块
              </Button>
            </div>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}

function NotFoundRecoveryPage() {
  const navigate = useNavigate();
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Card padding="lg" className="max-w-md w-full text-center space-y-3.5">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#EEF4FF] text-[#1664FF]">
          <Compass className="size-6" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-900">未找到对应业务页面 (404)</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            您访问的路径不在强盛科技 OMS 79 个全景业务路由中，请返回经营工作台或使用全局搜索直达目标页面。
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 pt-1">
          <Button variant="secondary" size="sm" onClick={() => setCommandPaletteOpen(true)}>
            <Search className="size-3.5" />
            打开 ⌘K 检索
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/dashboard')}>
            返回经营工作台
          </Button>
        </div>
      </Card>
    </div>
  );
}

function RouteSuspenseFallback() {
  return (
    <div className="flex min-h-[320px] items-center justify-center gap-2 text-xs text-slate-500">
      <Loader2 className="size-4 animate-spin text-[#1664FF]" />
      <span>正在加载业务工作台模块...</span>
    </div>
  );
}

/** 全部 13 个一级中心的薄聚合业务路由表（精确 79 条，供冒烟测试做双向完备性断言） */
export const ALL_CENTER_ROUTES: RouteObject[] = [
  ...dashboardRoutes,
  ...foundationRoutes,
  ...productRoutes,
  ...inventoryRoutes,
  ...strategyRoutes,
  ...ordersRoutes,
  ...fulfillmentRoutes,
  ...allocationRoutes,
  ...financeRoutes,
  ...supplyPromoRoutes,
  ...integrationRoutes,
  ...reportsRoutes,
  ...settingsRoutes,
];

export const OMS_APP_ROUTES: RouteObject[] = [
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  ...ALL_CENTER_ROUTES,
  { path: '*', element: <NotFoundRecoveryPage /> },
];

export function OmsRouterView() {
  const location = useLocation();
  const element = useRoutes(OMS_APP_ROUTES);
  return (
    <RouteErrorBoundary resetKey={`${location.pathname}${location.search}`}>
      <Suspense fallback={<RouteSuspenseFallback />}>{element}</Suspense>
    </RouteErrorBoundary>
  );
}
