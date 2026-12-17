import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const PurchaseOrdersPage = lazy(() => import('./PurchaseOrdersPage'));
const PurchaseReturnsPage = lazy(() => import('./PurchaseReturnsPage'));
const CampaignsPage = lazy(() => import('./CampaignsPage'));
const GiftRecordsPage = lazy(() => import('./GiftRecordsPage'));

/** 9. 采购与营销 (#63~#66, 4页) */
export const supplyPromoRoutes: RouteObject[] = [
  { path: '/supply-promo/purchase-orders', element: <PurchaseOrdersPage /> },
  { path: '/supply-promo/purchase-returns', element: <PurchaseReturnsPage /> },
  { path: '/supply-promo/campaigns', element: <CampaignsPage /> },
  { path: '/supply-promo/gift-records', element: <GiftRecordsPage /> },
];
