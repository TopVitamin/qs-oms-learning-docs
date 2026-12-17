import { lazy } from 'react';
import type { RouteObject } from 'react-router';

const OrgPage = lazy(() => import('./OrgPage'));
const EmployeesPage = lazy(() => import('./EmployeesPage'));
const PartnersPage = lazy(() => import('./PartnersPage'));
const ChannelsPage = lazy(() => import('./ChannelsPage'));
const WarehousesPage = lazy(() => import('./WarehousesPage'));
const RegionalWarehousesPage = lazy(() => import('./RegionalWarehousesPage'));
const LogisticsRegionsPage = lazy(() => import('./LogisticsRegionsPage'));
const TagsPage = lazy(() => import('./TagsPage'));

/** 1. 基础中心 (#2~#9, 8页) */
export const foundationRoutes: RouteObject[] = [
  { path: '/foundation/org', element: <OrgPage /> },
  { path: '/foundation/employees', element: <EmployeesPage /> },
  { path: '/foundation/partners', element: <PartnersPage /> },
  { path: '/foundation/channels', element: <ChannelsPage /> },
  { path: '/foundation/warehouses', element: <WarehousesPage /> },
  { path: '/foundation/regional-warehouses', element: <RegionalWarehousesPage /> },
  { path: '/foundation/logistics-regions', element: <LogisticsRegionsPage /> },
  { path: '/foundation/tags', element: <TagsPage /> },
];
