import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const InventoryOverviewPage = lazy(() => import('./InventoryOverviewPage'));
const EntityStockPage = lazy(() => import('./EntityStockPage'));
const LogicStockPage = lazy(() => import('./LogicStockPage'));
const ChannelSyncPage = lazy(() => import('./ChannelSyncPage'));
const DispatchPoolPage = lazy(() => import('./DispatchPoolPage'));
const ReservationsPage = lazy(() => import('./ReservationsPage'));
const AdjustmentsPage = lazy(() => import('./AdjustmentsPage'));
const TransfersPage = lazy(() => import('./TransfersPage'));
const BatchSnPage = lazy(() => import('./BatchSnPage'));

/** 3. 库存中心 (#18~#26, 9页) */
export const inventoryRoutes: RouteObject[] = [
  { path: '/inventory/overview', element: <InventoryOverviewPage /> },
  { path: '/inventory/entity-stock', element: <EntityStockPage /> },
  { path: '/inventory/logic-stock', element: <LogicStockPage /> },
  { path: '/inventory/channel-sync', element: <ChannelSyncPage /> },
  { path: '/inventory/dispatch-pool', element: <DispatchPoolPage /> },
  { path: '/inventory/reservations', element: <ReservationsPage /> },
  { path: '/inventory/adjustments', element: <AdjustmentsPage /> },
  { path: '/inventory/transfers', element: <TransfersPage /> },
  { path: '/inventory/batch-sn', element: <BatchSnPage /> },
];
