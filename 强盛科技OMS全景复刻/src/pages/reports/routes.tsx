import type { RouteObject } from 'react-router';
import { UnbuiltModuleView } from '@/components/oms';

/** 11. 报表中心 (#71~#75, 5页 — 菜单入口保留，统一提示功能尚未搭建) */
export const reportsRoutes: RouteObject[] = [
  { path: '/reports/channel-sales', element: <UnbuiltModuleView /> },
  { path: '/reports/sku-sales', element: <UnbuiltModuleView /> },
  { path: '/reports/fulfillment-sla', element: <UnbuiltModuleView /> },
  { path: '/reports/aftersales-analysis', element: <UnbuiltModuleView /> },
  { path: '/reports/psi-procurement', element: <UnbuiltModuleView /> },
];
