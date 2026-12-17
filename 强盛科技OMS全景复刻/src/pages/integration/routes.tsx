import { lazy } from 'react';
import type { RouteObject } from 'react-router';
import { UnbuiltModuleView } from '@/components/oms';

const UpstreamDocsPage = lazy(() => import('./UpstreamDocsPage'));
const WmsResultsPage = lazy(() => import('./WmsResultsPage'));

/** 10. 接口与监控 (#67~#70, 4页) */
export const integrationRoutes: RouteObject[] = [
  { path: '/integration/upstream-docs', element: <UpstreamDocsPage /> },
  { path: '/integration/wms-results', element: <WmsResultsPage /> },
  { path: '/integration/api-logs', element: <UnbuiltModuleView /> },
  { path: '/integration/alerts', element: <UnbuiltModuleView /> },
];
