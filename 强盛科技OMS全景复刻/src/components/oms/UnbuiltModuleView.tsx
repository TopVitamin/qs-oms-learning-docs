import { useLocation, useNavigate } from 'react-router';
import { ArrowLeft, Compass, Layers, Package, ShoppingBag } from 'lucide-react';
import { getNavCenterByKey, getNavItemByPath } from '@/data/navigation';
import { Button } from '@/components/ui';

export interface UnbuiltModuleViewProps {
  title?: string;
}

/**
 * 已裁剪非核心模块的统一提示视图
 * 保留左侧菜单与路由入口，明确提示“功能尚未搭建，请查看其他模块”，并提供核心业务模块直达入口
 */
export function UnbuiltModuleView({ title }: UnbuiltModuleViewProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const activePath = location.pathname.replace(/\/+$/, '');
  const navItem = getNavItemByPath(activePath);
  const centerMeta = navItem ? getNavCenterByKey(navItem.centerKey) : undefined;
  const resolvedTitle = title ?? navItem?.title ?? '模块提示';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div>
          <h1 className="text-[16px] leading-6 font-semibold tracking-[-0.01em] text-[#1D2129]">
            {resolvedTitle}
          </h1>
          {centerMeta && navItem && (
            <p className="mt-0.5 text-xs text-[#86909C]">
              所属模块：{centerMeta.title} / {navItem.group}
            </p>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate('/dashboard')}>
          <ArrowLeft className="size-3.5" />
          <span>返回系统首页</span>
        </Button>
      </div>

      <div className="flex min-h-[440px] flex-col items-center justify-center rounded-lg border border-[#E8ECF2] bg-white px-6 py-14 text-center shadow-[var(--shadow-card)]">
        <div className="flex size-12 items-center justify-center rounded-full bg-[#F2F4F8] text-[#86909C]">
          <Compass className="size-6" />
        </div>

        <p className="mt-4 text-[16px] font-semibold text-[#1D2129]">
          功能尚未搭建，请查看其他模块
        </p>
        <p className="mt-2 max-w-md text-xs leading-5 text-[#86909C]">
          为聚焦全渠道OMS核心主数据建档、订单审单拆单、策略规则与五层库存账本学习，当前扩展模块仅保留导航菜单结构，您可以直接切换至以下核心业务模块体验完整闭环。
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/orders/retail')}
          >
            <ShoppingBag className="size-3.5" />
            <span>全渠道零售订单</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/orders/fulfillment-orders')}
          >
            <span>订单审核主工作台</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/product/materials')}
          >
            <Package className="size-3.5" />
            <span>基础物料档案</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/inventory/overview')}
          >
            <Layers className="size-3.5" />
            <span>五层库存全景</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

export default UnbuiltModuleView;
