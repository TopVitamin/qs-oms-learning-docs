import { lazy } from 'react';
import type { RouteObject } from 'react-router';
import { UnbuiltModuleView } from '@/components/oms';

const BusinessParamsPage = lazy(() => import('./BusinessParamsPage'));
const DictionariesPage = lazy(() => import('./DictionariesPage'));

/** 12. 配置与权限 (#76~#79, 4页) */
export const settingsRoutes: RouteObject[] = [
  { path: '/settings/business-params', element: <BusinessParamsPage /> },
  { path: '/settings/dictionaries', element: <DictionariesPage /> },
  { path: '/settings/rbac-audit', element: <UnbuiltModuleView /> },
  { path: '/settings/ai-assistant', element: <UnbuiltModuleView /> },
];
