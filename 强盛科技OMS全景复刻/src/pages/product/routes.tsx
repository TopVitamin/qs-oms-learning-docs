import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const TaxonomyPage = lazy(() => import('./TaxonomyPage').then((m) => ({ default: m.TaxonomyPage })));
const MaterialsPage = lazy(() => import('./MaterialsPage').then((m) => ({ default: m.MaterialsPage })));
const MaterialSyncPage = lazy(() => import('./MaterialSyncPage').then((m) => ({ default: m.MaterialSyncPage })));
const SalesSkusPage = lazy(() => import('./SalesSkusPage').then((m) => ({ default: m.SalesSkusPage })));
const BundlesPage = lazy(() => import('./BundlesPage').then((m) => ({ default: m.BundlesPage })));
const PlatformMappingPage = lazy(() =>
  import('./PlatformMappingPage').then((m) => ({ default: m.PlatformMappingPage })),
);
const StoreProductsPage = lazy(() =>
  import('./StoreProductsPage').then((m) => ({ default: m.StoreProductsPage })),
);
const PricingPage = lazy(() => import('./PricingPage').then((m) => ({ default: m.PricingPage })));

/** 2. 商品中心 (#10~#17, 8页) */
export const productRoutes: RouteObject[] = [
  { path: '/product/taxonomy', element: <TaxonomyPage /> },
  { path: '/product/materials', element: <MaterialsPage /> },
  { path: '/product/material-sync', element: <MaterialSyncPage /> },
  { path: '/product/sales-skus', element: <SalesSkusPage /> },
  { path: '/product/bundles', element: <BundlesPage /> },
  { path: '/product/platform-mapping', element: <PlatformMappingPage /> },
  { path: '/product/store-products', element: <StoreProductsPage /> },
  { path: '/product/pricing', element: <PricingPage /> },
];
