import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const AfterSalesPage = lazy(() =>
  import('./reverse/AfterSalesPage').then((m) => ({ default: m.AfterSalesPage })),
);
const ReturnsQcPage = lazy(() =>
  import('./reverse/ReturnsQcPage').then((m) => ({ default: m.ReturnsQcPage })),
);
const InterceptTrackingPage = lazy(() =>
  import('./reverse/InterceptTrackingPage').then((m) => ({ default: m.InterceptTrackingPage })),
);
const SalesVouchersPage = lazy(() =>
  import('./reverse/SalesVouchersPage').then((m) => ({ default: m.SalesVouchersPage })),
);

/** 5. 订单中心 - 逆向售后与凭证 (#43~#46, 4页，Phase 3独占) */
export const reverseOrderRoutes: RouteObject[] = [
  { path: '/orders/aftersales', element: <AfterSalesPage /> },
  { path: '/orders/returns-qc', element: <ReturnsQcPage /> },
  { path: '/orders/intercept-tracking', element: <InterceptTrackingPage /> },
  { path: '/orders/sales-vouchers', element: <SalesVouchersPage /> },
];
