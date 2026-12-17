import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const OrderAuditStrategyPage = lazy(() =>
  import('./OrderAuditStrategyPage').then((m) => ({ default: m.OrderAuditStrategyPage })),
);
const OrderSplitMergePage = lazy(() =>
  import('./OrderSplitMergePage').then((m) => ({ default: m.OrderSplitMergePage })),
);
const WarehouseRoutingPage = lazy(() =>
  import('./WarehouseRoutingPage').then((m) => ({ default: m.WarehouseRoutingPage })),
);
const LogisticsRoutingPage = lazy(() =>
  import('./LogisticsRoutingPage').then((m) => ({ default: m.LogisticsRoutingPage })),
);
const InventoryAllocationStrategyPage = lazy(() =>
  import('./InventoryAllocationStrategyPage').then((m) => ({
    default: m.InventoryAllocationStrategyPage,
  })),
);
const ChannelPricingPage = lazy(() =>
  import('./ChannelPricingPage').then((m) => ({ default: m.ChannelPricingPage })),
);
const GwpGiftsStrategyPage = lazy(() =>
  import('./GwpGiftsStrategyPage').then((m) => ({ default: m.GwpGiftsStrategyPage })),
);
const AntiScalperStrategyPage = lazy(() =>
  import('./AntiScalperStrategyPage').then((m) => ({ default: m.AntiScalperStrategyPage })),
);
const TaggingStrategyPage = lazy(() =>
  import('./TaggingStrategyPage').then((m) => ({ default: m.TaggingStrategyPage })),
);
const AftersalesInvoiceStrategyPage = lazy(() =>
  import('./AftersalesInvoiceStrategyPage').then((m) => ({
    default: m.AftersalesInvoiceStrategyPage,
  })),
);

/** 4. 策略中心 (#27~#36, 10页) */
export const strategyRoutes: RouteObject[] = [
  { path: '/strategy/order-audit', element: <OrderAuditStrategyPage /> },
  { path: '/strategy/order-split-merge', element: <OrderSplitMergePage /> },
  { path: '/strategy/warehouse-routing', element: <WarehouseRoutingPage /> },
  { path: '/strategy/logistics-routing', element: <LogisticsRoutingPage /> },
  { path: '/strategy/inventory-allocation', element: <InventoryAllocationStrategyPage /> },
  { path: '/strategy/channel-pricing', element: <ChannelPricingPage /> },
  { path: '/strategy/gwp-gifts', element: <GwpGiftsStrategyPage /> },
  { path: '/strategy/anti-scalper', element: <AntiScalperStrategyPage /> },
  { path: '/strategy/tagging', element: <TaggingStrategyPage /> },
  { path: '/strategy/aftersales-invoice', element: <AftersalesInvoiceStrategyPage /> },
];
