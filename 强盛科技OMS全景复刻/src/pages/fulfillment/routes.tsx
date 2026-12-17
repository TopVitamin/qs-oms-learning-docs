import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const DeliveriesPage = lazy(() =>
  import('./DeliveriesPage').then((m) => ({ default: m.DeliveriesPage })),
);
const WaybillVerifyPage = lazy(() =>
  import('./WaybillVerifyPage').then((m) => ({ default: m.WaybillVerifyPage })),
);
const StoreO2oBoardPage = lazy(() =>
  import('./StoreO2oBoardPage').then((m) => ({ default: m.StoreO2oBoardPage })),
);
const StoreReturnsPage = lazy(() =>
  import('./StoreReturnsPage').then((m) => ({ default: m.StoreReturnsPage })),
);

/** 6. 履约中心 (#47~#50, 4页) */
export const fulfillmentRoutes: RouteObject[] = [
  { path: '/fulfillment/deliveries', element: <DeliveriesPage /> },
  { path: '/fulfillment/waybill-verify', element: <WaybillVerifyPage /> },
  { path: '/fulfillment/store-o2o', element: <StoreO2oBoardPage /> },
  { path: '/fulfillment/store-returns', element: <StoreReturnsPage /> },
];
