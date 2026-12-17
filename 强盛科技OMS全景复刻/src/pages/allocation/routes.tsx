import { lazy } from 'react';
import type { RouteObject } from 'react-router';
import { UnbuiltModuleView } from '@/components/oms';

const AllocationDemandPage = lazy(() =>
  import('./AllocationDemandPage').then((m) => ({ default: m.AllocationDemandPage })),
);
const AllocationRatioPage = lazy(() =>
  import('./AllocationRatioPage').then((m) => ({ default: m.AllocationRatioPage })),
);
const AllocationEnginePage = lazy(() =>
  import('./AllocationEnginePage').then((m) => ({ default: m.AllocationEnginePage })),
);
const AllocationVehicleDispatchPage = lazy(() =>
  import('./AllocationVehicleDispatchPage').then((m) => ({
    default: m.AllocationVehicleDispatchPage,
  })),
);

/** 7. 智能调拨中心 (#51~#55, 5页) */
export const allocationRoutes: RouteObject[] = [
  { path: '/allocation/demand', element: <AllocationDemandPage /> },
  { path: '/allocation/ratio', element: <AllocationRatioPage /> },
  { path: '/allocation/engine', element: <AllocationEnginePage /> },
  { path: '/allocation/dispatch-vehicles', element: <AllocationVehicleDispatchPage /> },
  { path: '/allocation/dio-analytics', element: <UnbuiltModuleView /> },
];
