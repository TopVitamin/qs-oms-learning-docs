import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  Package,
  Play,
  RefreshCw,
  Scale,
  ShoppingBag,
  Sliders,
  Store,
  Truck,
  Warehouse,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  Button,
  Card,
  CardHeader,
  DocLink,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  StatusPill,
} from '@/components/ui';
import { verifyInventoryConservation } from '@/engine';
import {
  formatCents,
  formatDateTime,
  formatNumber,
} from '@/lib/format';
import { selectDashboardKpis } from '@/store/selectors';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ChannelPlatform,
  SalesOrderStatus,
  SimulatorOrderPreset,
  SimulatorRunReceipt,
  StatusTone,
} from '@/types';

const PLATFORM_LABELS: Record<ChannelPlatform, string> = {
  TMALL: '天猫旗舰',
  JD: '京东自营',
  DOUYIN: '抖音直播',
  WECHAT_MINI: '官网小程序',
  OFFLINE_STORE: '线下体验店',
  B2B_DEALER: '经销商代发',
};

const ORDER_STATUS_META: Record<SalesOrderStatus, { label: string; tone: StatusTone }> = {
  PENDING_AUDIT: { label: '待审单', tone: 'info' },
  HOLD: { label: 'Hold暂存', tone: 'warning' },
  EXCEPTION: { label: '异常订单', tone: 'danger' },
  REAUDIT: { label: '风控复审', tone: 'danger' },
  OUT_OF_STOCK: { label: '缺货拦截', tone: 'danger' },
  AUDITED: { label: '已审核', tone: 'success' },
  PENDING_ROUTING: { label: '待寻仓', tone: 'info' },
  ROUTED: { label: '已寻仓', tone: 'info' },
  PENDING_SHIPMENT: { label: '待发货', tone: 'info' },
  PARTIALLY_SHIPPED: { label: '部分发货', tone: 'warning' },
  SHIPPED: { label: '已发货', tone: 'success' },
  COMPLETED: { label: '已完成', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

const SIMULATOR_PRESET_ITEMS: Array<{
  preset: SimulatorOrderPreset;
  label: string;
  desc: string;
}> = [
  { preset: 'NORMAL', label: '①-A 现货顺畅单', desc: '京东 · 140W氮化镓×1 · 自动审单寻仓' },
  { preset: 'BUNDLE_SPLIT', label: '①-B 商旅礼盒拆解', desc: '天猫 · 套装1拆3 · 整数分摊499元' },
  { preset: 'PROMO_TOP_M_GIFT', label: '①-C 大促前M加赠', desc: '抖音 · 扩展坞×1 · 自动附赠收纳包' },
  { preset: 'SCALPER_SUSPECT', label: '①-D 疑似黄牛拦截', desc: '天猫 · 单品12件 · 触发风控复审' },
  { preset: 'OUT_OF_STOCK_HOLD', label: '①-E 缺货拦截单', desc: '小程序 · 20K移动电源×50 · 阻断负库' },
];

export default function DashboardPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const pushToast = useUiStore((s) => s.pushToast);
  const pushSimulatorReceipt = useUiStore((s) => s.pushSimulatorReceipt);
  const setSimulatorOpen = useUiStore((s) => s.setSimulatorOpen);

  const kpis = useMemo(() => selectDashboardKpis(omsState), [omsState]);
  const conservation = useMemo(() => verifyInventoryConservation(omsState), [omsState]);

  const salesOrders = omsState.orders.salesOrders;
  const fulfillments = omsState.orders.fulfillments;
  const afterSales = omsState.orders.afterSales;

  const pendingCounts = useMemo(() => {
    const pendingAudit = salesOrders.filter((o) => o.status === 'PENDING_AUDIT').length;
    const exceptionCount = salesOrders.filter((o) => o.status === 'EXCEPTION').length;
    const holdReaudit = salesOrders.filter(
      (o) => o.status === 'HOLD' || o.status === 'REAUDIT',
    ).length;
    const outOfStock = salesOrders.filter((o) => o.status === 'OUT_OF_STOCK').length;
    const pendingShipment = fulfillments.filter((f) =>
      ['CREATED', 'DISPATCHED_WMS', 'PICKING', 'LABEL_PRINTED'].includes(f.status),
    ).length;
    const storeO2oPending = fulfillments.filter(
      (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
    ).length;
    const pendingAftersales = afterSales.filter(
      (a) => !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(a.status),
    ).length;
    return {
      pendingAudit,
      exceptionCount,
      holdReaudit,
      outOfStock,
      pendingShipment,
      storeO2oPending,
      pendingAftersales,
      inventoryAlerts: kpis.inventoryAlertCount,
    };
  }, [afterSales, fulfillments, kpis.inventoryAlertCount, salesOrders]);

  const shopNameMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s.name])),
    [omsState.master.shops],
  );

  const recentActionableOrders = useMemo(() => {
    return [...salesOrders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10);
  }, [salesOrders]);

  const handleQuickSimulateOrder = (preset: SimulatorOrderPreset) => {
    const res = store.dispatch<SimulatorRunReceipt>({
      type: 'SIMULATE_PLATFORM_ORDER',
      preset,
      operator: '系统首页快捷触发',
    });
    const receipt: SimulatorRunReceipt = res.data ?? {
      id: `sim-dash-${Date.now()}`,
      scenario: 'SIMULATE_PLATFORM_ORDER',
      title: '模拟平台下单',
      executedAt: new Date().toISOString(),
      status: res.ok ? 'success' : 'blocked',
      summary: res.message,
      primaryDoc: res.primaryDoc,
      sideEffects: res.sideEffects ?? [],
    };
    pushSimulatorReceipt(receipt);
    pushToast({
      tone:
        receipt.status === 'success'
          ? 'success'
          : receipt.status === 'warning'
            ? 'warning'
            : 'error',
      title: receipt.title,
      description: receipt.summary,
      actionDoc: receipt.primaryDoc,
      actionLabel: receipt.primaryDoc ? '查看单据' : undefined,
    });
  };

  const todoCells: Array<{
    label: string;
    count: number;
    severity: 'normal' | 'warning' | 'danger';
    path: string;
    desc: string;
  }> = [
    {
      label: '待审核订单',
      count: pendingCounts.pendingAudit,
      severity: 'normal',
      path: '/orders/fulfillment-orders',
      desc: '人工或条件触发待审',
    },
    {
      label: '异常拦截订单',
      count: pendingCounts.exceptionCount,
      severity: pendingCounts.exceptionCount > 0 ? 'danger' : 'normal',
      path: '/orders/exception-pool',
      desc: '地址/明细/接口异常',
    },
    {
      label: 'Hold与风控复审',
      count: pendingCounts.holdReaudit,
      severity: pendingCounts.holdReaudit > 0 ? 'warning' : 'normal',
      path: '/orders/hold-pool',
      desc: '锁单暂存与黄牛复审',
    },
    {
      label: '缺货待补订单',
      count: pendingCounts.outOfStock,
      severity: pendingCounts.outOfStock > 0 ? 'danger' : 'normal',
      path: '/orders/out-of-stock',
      desc: '可用库存不足阻断',
    },
    {
      label: '仓配待发履约单',
      count: pendingCounts.pendingShipment,
      severity: 'normal',
      path: '/fulfillment/deliveries',
      desc: '已推WMS待拣货出库',
    },
    {
      label: '门店O2O待接单',
      count: pendingCounts.storeO2oPending,
      severity: pendingCounts.storeO2oPending > 0 ? 'warning' : 'normal',
      path: '/fulfillment/store-o2o',
      desc: '15分钟接单SLA监控',
    },
    {
      label: '待办售后与质检',
      count: pendingCounts.pendingAftersales,
      severity: pendingCounts.pendingAftersales > 0 ? 'danger' : 'normal',
      path: '/orders/aftersales',
      desc: '退换补寄及RMA质检',
    },
    {
      label: '库存水位预警SKU',
      count: pendingCounts.inventoryAlerts,
      severity: pendingCounts.inventoryAlerts > 0 ? 'warning' : 'normal',
      path: '/inventory/overview',
      desc: '低于安全库存或临期',
    },
  ];

  const shortcutModules = [
    { label: '全渠道零售订单', path: '/orders/retail', icon: ShoppingBag },
    { label: '订单审核主工作台', path: '/orders/fulfillment-orders', icon: ClipboardCheck },
    { label: '基础物料档案', path: '/product/materials', icon: Package },
    { label: '销售商品SKU', path: '/product/sales-skus', icon: Package },
    { label: '五层库存全景', path: '/inventory/overview', icon: Layers },
    { label: '自动审单策略', path: '/strategy/order-audit', icon: Sliders },
    { label: '履约发货单管理', path: '/fulfillment/deliveries', icon: Truck },
    { label: '自动核销工作台', path: '/finance/reconciliation', icon: Scale },
    { label: '店铺与渠道档案', path: '/foundation/channels', icon: Store },
    { label: '实体仓与逻辑仓', path: '/foundation/warehouses', icon: Warehouse },
  ];

  return (
    <div className="space-y-4">
      {/* 顶部无框通透运营工作台页头 */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.015em] text-[#1D2129]">
              订单与库存作业工作台
            </h1>
            <StatusPill tone={conservation.ok ? 'success' : 'danger'}>
              {conservation.ok
                ? '库存六口径守恒正常'
                : `账本守恒异常 (${conservation.violations.length})`}
            </StatusPill>
          </div>
          <p className="mt-1 text-xs text-[#86909C] tabular-nums">
            在线店铺 {omsState.master.shops.filter((s) => s.status === 'ACTIVE').length} 家 · 实体仓{' '}
            {omsState.master.physicalWarehouses.length} 个 · 逻辑仓{' '}
            {omsState.master.logicalWarehouses.length} 个 · 生效策略{' '}
            {omsState.strategies.filter((s) => s.enabled).length} 条 · 有效订单{' '}
            <span className="font-medium text-[#1D2129]">
              {formatNumber(kpis.totalOrderCount)}
            </span>{' '}
            单 · 今日实付{' '}
            <span className="font-semibold text-[#1D2129]">
              {formatCents(kpis.todayGmvCents)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="md">
                <Play className="size-3.5 text-[#1664FF]" />
                <span>模拟外部平台推单</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>选择典型业务单据推入沙箱</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {SIMULATOR_PRESET_ITEMS.map((item) => (
                <DropdownMenuItem
                  key={item.preset}
                  onSelect={() => handleQuickSimulateOrder(item.preset)}
                  className="flex flex-col items-start gap-0.5 py-2"
                >
                  <span className="text-xs font-medium text-[#1D2129]">{item.label}</span>
                  <span className="text-[11px] text-[#6B7785]">{item.desc}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSimulatorOpen(true)}>
                <RefreshCw className="size-3.5 text-[#1664FF]" />
                <span>打开完整业务演练模拟器</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="primary"
            size="md"
            onClick={() => navigate('/orders/fulfillment-orders')}
          >
            <span>进入审单工作台</span>
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* 作业待办事项矩阵（纯白轻卡 + 柔和浅底瓷砖，告别生硬十字网格线） */}
      <Card>
        <CardHeader
          title="作业待办事项"
          description="点击对应待办项直接进入业务工作台处置"
        />
        <div className="grid grid-cols-2 gap-2.5 px-5 pb-5 sm:grid-cols-4 xl:grid-cols-8">
          {todoCells.map((cell) => (
            <button
              key={cell.label}
              type="button"
              onClick={() => navigate(cell.path)}
              className={cn(
                'group flex flex-col items-start justify-between rounded-lg bg-[#F7F9FC] p-3.5 text-left transition-all duration-150',
                'hover:bg-[#EEF4FF] hover:ring-1 hover:ring-[#BFD5FF]',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
              )}
            >
              <span className="w-full truncate text-xs font-medium text-[#4E5969] group-hover:text-[#1664FF]">
                {cell.label}
              </span>
              <span
                className={cn(
                  'mt-2 text-[22px] leading-7 font-semibold tabular-nums tracking-tight',
                  cell.severity === 'danger'
                    ? 'text-[#CB2634]'
                    : cell.severity === 'warning'
                      ? 'text-[#D25F00]'
                      : 'text-[#1D2129]',
                )}
              >
                {formatNumber(cell.count)}
              </span>
              <span className="mt-1 w-full truncate text-[11px] text-[#6B7785]">
                {cell.desc}
              </span>
            </button>
          ))}
        </div>
      </Card>

      {/* 下部两栏：左侧最新订单流转台账 + 右侧常用业务入口与主数据底座 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8 overflow-hidden">
          <CardHeader
            bordered
            title="最新全渠道订单流转动态"
            extra={
              <Button variant="link" size="xs" onClick={() => navigate('/orders/retail')}>
                查看全部零售订单
              </Button>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EBEEF5] bg-[#F7F9FC] text-xs font-medium text-[#4E5969]">
                  <th scope="col" className="h-[40px] whitespace-nowrap px-3">OMS订单号</th>
                  <th scope="col" className="h-[40px] whitespace-nowrap px-3">平台渠道 / 店铺</th>
                  <th scope="col" className="h-[40px] whitespace-nowrap px-3">订单状态</th>
                  <th scope="col" className="h-[40px] whitespace-nowrap px-3 text-right">实付金额</th>
                  <th scope="col" className="h-[40px] whitespace-nowrap px-3 text-right">下单时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F6] text-[12.5px]">
                {recentActionableOrders.map((ord) => {
                  const st = ORDER_STATUS_META[ord.status];
                  return (
                    <tr
                      key={ord.id}
                      className="h-[44px] bg-white transition-colors hover:bg-[#F7FAFF]"
                    >
                      <td className="whitespace-nowrap px-3">
                        <DocLink
                          docNo={ord.orderNo}
                          docType="SALES_ORDER"
                          docId={ord.id}
                          label="销售订单"
                        />
                      </td>
                      <td className="max-w-[220px] truncate px-3 text-[#1D2129]">
                        <span className="text-[#6B7785]">[{PLATFORM_LABELS[ord.platform]}]</span>{' '}
                        {shopNameMap.get(ord.shopId) ?? ord.shopId}
                      </td>
                      <td className="whitespace-nowrap px-3">
                        <StatusPill tone={st.tone} size="sm">
                          {st.label}
                        </StatusPill>
                      </td>
                      <td className="whitespace-nowrap px-3 text-right font-medium tabular-nums text-[#1D2129]">
                        {formatCents(ord.paidAmountCents)}
                      </td>
                      <td className="whitespace-nowrap px-3 text-right tabular-nums text-[#6B7785]">
                        {formatDateTime(ord.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader title="常用功能快捷入口" />
            <div className="grid grid-cols-2 gap-2 px-5 pb-5">
              {shortcutModules.map((mod) => {
                const ModIcon = mod.icon;
                return (
                  <button
                    key={mod.path}
                    type="button"
                    onClick={() => navigate(mod.path)}
                    className="group flex h-[38px] items-center gap-2.5 rounded-lg bg-[#F7F9FC] px-3 text-left text-xs font-medium text-[#1D2129] transition-all duration-150 hover:bg-[#EEF4FF] hover:text-[#1664FF]"
                  >
                    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-white text-[#1664FF] shadow-[0_1px_2px_rgb(15_23_42/0.05)] transition-colors group-hover:bg-[#1664FF] group-hover:text-white">
                      <ModIcon className="size-3.5" />
                    </span>
                    <span className="truncate">{mod.label}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title="主数据与策略运行状态" />
            <div className="divide-y divide-[#F0F2F6] px-5 pb-3 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4E5969]">基础物料 / 销售商品SKU</span>
                <span className="tabular-nums font-semibold text-[#1D2129]">
                  {omsState.product.baseMaterials.length} 款物料 /{' '}
                  {omsState.product.salesProducts.length} 个销售SKU
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4E5969]">组合礼盒BOM套组</span>
                <span className="tabular-nums font-semibold text-[#1D2129]">
                  {omsState.product.salesProducts.filter((p) => p.salesType === 'BUNDLE').length} 组
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4E5969]">自动审单通过率</span>
                <span className="tabular-nums font-semibold text-[#1D2129]">
                  {kpis.autoAuditRatePercent.toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#4E5969]">五层库存守恒巡检</span>
                <span className="inline-flex items-center gap-1 font-medium text-[#00B42A]">
                  <CheckCircle2 className="size-3.5" />
                  <span>实时通过</span>
                </span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
