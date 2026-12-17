import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const RetailOrdersPage = lazy(() =>
  import('./forward/RetailOrdersPage').then((m) => ({ default: m.RetailOrdersPage })),
);
const FulfillmentOrdersWorkbenchPage = lazy(() =>
  import('./forward/FulfillmentOrdersWorkbenchPage').then((m) => ({
    default: m.FulfillmentOrdersWorkbenchPage,
  })),
);
const HoldReauditPoolPage = lazy(() =>
  import('./forward/HoldReauditPoolPage').then((m) => ({ default: m.HoldReauditPoolPage })),
);
const ExceptionPoolPage = lazy(() =>
  import('./forward/ExceptionPoolPage').then((m) => ({ default: m.ExceptionPoolPage })),
);
const OutOfStockSpecialPage = lazy(() =>
  import('./forward/OutOfStockSpecialPage').then((m) => ({ default: m.OutOfStockSpecialPage })),
);
const DistributionOrdersPage = lazy(() =>
  import('./forward/DistributionOrdersPage').then((m) => ({ default: m.DistributionOrdersPage })),
);

/** 5. 订单中心 - 正向销售与专题池 (#37~#42, 6页，Phase 2独占) */
export const forwardOrderRoutes: RouteObject[] = [
  { path: '/orders/retail', element: <RetailOrdersPage /> },
  { path: '/orders/fulfillment-orders', element: <FulfillmentOrdersWorkbenchPage /> },
  { path: '/orders/hold-pool', element: <HoldReauditPoolPage /> },
  { path: '/orders/exception-pool', element: <ExceptionPoolPage /> },
  { path: '/orders/out-of-stock', element: <OutOfStockSpecialPage /> },
  { path: '/orders/distribution', element: <DistributionOrdersPage /> },
];
