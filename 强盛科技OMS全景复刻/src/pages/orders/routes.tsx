import type { RouteObject } from 'react-router';
import { forwardOrderRoutes } from './routes.forward';
import { reverseOrderRoutes } from './routes.reverse';

/** 5. 订单中心薄合并入口 (#37~#46, 10页) */
export const ordersRoutes: RouteObject[] = [
  ...forwardOrderRoutes,
  ...reverseOrderRoutes,
];
