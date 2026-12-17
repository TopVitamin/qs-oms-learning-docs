import { useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Flag,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Truck,
} from 'lucide-react';
import {
  Button,
  DetailDrawer,
  DocLink,
  EmptyState,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type DrawerBreadcrumbItem,
  type StatusTone,
} from '@/components/ui';
import { OrderJourney } from '@/components/oms/OrderJourney';
import { buildOrderJourneySteps, selectOrderLinkGraph } from '@/lib/docTrace';
import {
  formatBasisPoints,
  formatCents,
  formatDateTime,
  formatNumber,
  formatWeightGrams,
  maskAddress,
  maskName,
  maskPhone,
} from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  DocType,
  DocumentRef,
  DrawerStackEntry,
  OmsAction,
  OmsStoreState,
  StrategyCategory,
} from '@/types';

export interface DrawerPanelComponentProps {
  entry: DrawerStackEntry;
  state: OmsStoreState;
  dispatchAndNotify: (action: OmsAction, successTitle?: string) => ActionResult;
  onOpenLinkedDoc: (doc: DocumentRef) => void;
  onInspectRule: (ruleId: string, category: StrategyCategory) => void;
  onNavigate: (path: string) => void;
  onCloseAll: () => void;
}

const customDrawerPanels = new Map<DocType, ComponentType<DrawerPanelComponentProps>>();

/**
 * 供 Phase 1~4 各业务中心按 DocType 注册/覆盖专属详情面板（零耦合扩展点）
 */
export function registerDrawerPanel(
  docType: DocType,
  component: ComponentType<DrawerPanelComponentProps>,
): void {
  customDrawerPanels.set(docType, component);
}

export function unregisterDrawerPanel(docType: DocType): void {
  customDrawerPanels.delete(docType);
}

const DOC_TYPE_LABELS: Record<DocType, string> = {
  RAW_ORDER: '上游原始订单',
  SALES_ORDER: '销售订单详情',
  FULFILLMENT: '履约发货单详情',
  PACKAGE: '物流包裹详情',
  AFTER_SALES: '售后申请单详情',
  RETURN_QC: '退换货逐单质检单',
  RECALL: '包裹拦截追回单',
  STOCK_DOC: '仓内库存作业单',
  TRANSFER_ORDER: '仓间调拨单详情',
  PURCHASE_ORDER: '采购订单详情',
  RECEIVABLE_BILL: '应收/应退单详情',
  STATEMENT_BILL: '平台实收实退流水',
  RECONCILIATION: '业财核销与差异排查',
  EINVOICE: '数电蓝红发票详情',
  SN_ITEM: 'SN 唯一码全生命周期',
  ALLOCATION_PLAN: '智能调拨与排车计划',
  STRATEGY_RULE: '策略规则配置详情',
};

const MD_DOC_TYPES = new Set<DocType>([
  'RAW_ORDER',
  'PACKAGE',
  'STOCK_DOC',
  'STATEMENT_BILL',
  'SN_ITEM',
  'STRATEGY_RULE',
]);

const STRATEGY_CATEGORY_ROUTES: Record<StrategyCategory, string> = {
  AUTO_AUDIT: '/strategy/order-audit',
  HOLD_RULE: '/strategy/order-audit',
  MERGE_SPLIT: '/strategy/order-split-merge',
  WAREHOUSE_ROUTING: '/strategy/warehouse-routing',
  LOGISTICS_MATCH: '/strategy/logistics-routing',
  INVENTORY_SYNC: '/strategy/inventory-allocation',
  GWP_PROMOTION: '/strategy/gwp-gifts',
  SCALPER_GUARD: '/strategy/anti-scalper',
  ORDER_TAGGING: '/strategy/tagging',
  AFTERSALES_AUTO_AUDIT: '/strategy/aftersales-invoice',
  INVOICE_DELAY: '/strategy/aftersales-invoice',
};

function getStatusTone(status?: string): StatusTone {
  if (!status) return 'neutral';
  const s = status.toUpperCase();
  if (s === 'REROUTED_CLOSED' || s === 'CANCELLED' || s === 'CLOSED' || s === 'VOID') {
    return 'neutral';
  }
  if (
    s.includes('ERROR') ||
    s.includes('FAIL') ||
    s.includes('EXCEPTION') ||
    s.includes('REJECT') ||
    s.includes('TIMEOUT') ||
    s.includes('MISMATCH') ||
    s.includes('SCALPER') ||
    s.includes('SHORTAGE') ||
    s.includes('OUT_OF_STOCK') ||
    s.includes('DEFECTIVE') ||
    s.includes('RED_ISSUED')
  ) {
    return 'danger';
  }
  if (
    s === 'PENDING_SHIPMENT' ||
    s === 'PENDING_ROUTING' ||
    s === 'PENDING_AUDIT' ||
    s.includes('DISPATCH') ||
    s.includes('PICKING') ||
    s.includes('TRANSIT') ||
    s.includes('ROUTED') ||
    s.includes('ALLOCAT') ||
    s.includes('LABEL') ||
    s.includes('PROCESSING')
  ) {
    return 'info';
  }
  if (
    s.includes('HOLD') ||
    s.includes('REAUDIT') ||
    s.includes('PENDING') ||
    s.includes('DIFF') ||
    s.includes('PARTIAL') ||
    s.includes('INTERCEPT') ||
    s.includes('RECALL') ||
    s.includes('WAITING')
  ) {
    return 'warning';
  }
  if (
    s.includes('COMPLETE') ||
    s.includes('SHIPPED') ||
    s.includes('SIGNED') ||
    s.includes('AUDITED') ||
    s.includes('MATCHED') ||
    s.includes('ISSUED_BLUE') ||
    s.includes('GOOD') ||
    s.includes('SUCCESS') ||
    s.includes('ACTIVE') ||
    s.includes('IN_STOCK') ||
    s.includes('CONFIRMED')
  ) {
    return 'success';
  }
  if (
    s.includes('DISPATCH') ||
    s.includes('PICKING') ||
    s.includes('TRANSIT') ||
    s.includes('ROUTED') ||
    s.includes('ALLOCAT') ||
    s.includes('LABEL') ||
    s.includes('PROCESSING')
  ) {
    return 'info';
  }
  if (s.includes('VIRTUAL') || s.includes('STORE') || s.includes('BUNDLE')) {
    return 'special';
  }
  return 'neutral';
}

function SectionCard({
  title,
  extra,
  children,
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-[#FAFBFD] p-4 ring-1 ring-[#EEF1F6]">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-3.5 w-[3px] rounded-full bg-[#1664FF]" aria-hidden="true" />
          <h4 className="text-[13px] font-semibold text-[#1D2129]">{title}</h4>
        </div>
        {extra}
      </div>
      <div>{children}</div>
    </div>
  );
}

function KvGrid({
  items,
  cols = 2,
}: {
  items: Array<{ label: string; value: ReactNode; mono?: boolean; span?: 1 | 2 | 3 | 4 }>;
  cols?: 2 | 3 | 4;
}) {
  return (
    <dl
      className={
        cols === 4
          ? 'grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2 lg:grid-cols-4'
          : cols === 3
            ? 'grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-3'
            : 'grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2'
      }
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={
            item.span === 4
              ? 'min-w-0 sm:col-span-2 lg:col-span-4'
              : item.span === 3
                ? 'min-w-0 sm:col-span-2 lg:col-span-3'
                : item.span === 2
                  ? 'min-w-0 sm:col-span-2'
                  : 'min-w-0'
          }
        >
          <dt className="text-[11.5px] font-normal text-[#86909C]">{item.label}</dt>
          <dd
            className={
              item.mono
                ? 'mt-1 text-[13px] font-medium tabular-nums text-[#1D2129] break-all'
                : 'mt-1 text-[13px] font-medium text-[#1D2129] break-words'
            }
          >
            {item.value ?? '-'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const FLAG_LABEL_MAP: Record<string, { label: string; colorClass: string }> = {
  RED: { label: '红旗 (加急/投诉)', colorClass: 'text-[#F53F3F]' },
  YELLOW: { label: '黄旗 (待核实)', colorClass: 'text-[#FA8C16]' },
  GREEN: { label: '绿旗 (正常放行)', colorClass: 'text-[#00B42A]' },
  BLUE: { label: '蓝旗 (企业/发票)', colorClass: 'text-[#1664FF]' },
  PURPLE: { label: '紫旗 (VIP定制)', colorClass: 'text-[#597EF7]' },
};

const PAYMENT_METHOD_LABEL_MAP: Record<string, string> = {
  ALIPAY: '支付宝担保交易',
  WECHAT_PAY: '微信支付',
  BANK_TRANSFER: '企业公户转账',
  GIFT_CARD: '品牌礼品卡抵扣',
  COD: '货到付款 (COD)',
};

const CREATE_SOURCE_LABEL_MAP: Record<string, string> = {
  PLATFORM_SYNC: '平台接口自动拉单',
  MANUAL_CREATE: '运营手工新建',
  CLONE_SIMILAR: '相似订单复制创建',
  EXCHANGE_AUTO: '售后换货自动生成',
};

const ORDER_TYPE_LABEL_MAP: Record<string, string> = {
  NORMAL: '普通零售',
  PRESALE_DEPOSIT: '定金预售',
  PRESALE_FULL: '全款预售',
  EXCHANGE: '换货补发',
  RESHIP: '售后补寄',
  O2O_PICKUP: '门店自提',
  DEALER_DROP: '经销代发',
};

const PLATFORM_LABEL_MAP: Record<string, string> = {
  TMALL: '天猫官方旗舰',
  JD: '京东自营渠道',
  DOUYIN: '抖音兴趣电商',
  WECHAT_MINI: '微信官方商城',
  OFFLINE_STORE: '线下智联体验店',
  B2B_DEALER: 'B2B经销分销',
};

const DOC_STATUS_LABEL_MAP: Record<string, string> = {
  PENDING_AUDIT: '待审核',
  HOLD: 'Hold暂存',
  EXCEPTION: '异常拦截',
  REAUDIT: '风控复审',
  OUT_OF_STOCK: '缺货挂起',
  AUDITED: '已审核',
  PENDING_ROUTING: '待寻仓',
  ROUTED: '已寻仓',
  PENDING_SHIPMENT: '待发货',
  PARTIALLY_SHIPPED: '部分发货',
  SHIPPED: '已发货',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  CREATED: '待下发WMS',
  DISPATCHED_WMS: '已下发WMS',
  PICKING_PACKING: '拣货打包中',
  LABEL_PRINTED: '已打单待称重',
  STORE_PENDING_ACCEPT: '待门店接单',
  STORE_ACCEPTED: '门店已接单',
  STORE_READY_PICKUP: '待到店自提',
  STORE_REJECTED: '门店已拒单',
  STORE_TIMEOUT: '门店接单超时',
  REROUTED_CLOSED: '熔断已改派',
  VIRTUAL_ISSUED: '卡券已发码',
  CANCEL_REQUESTED: '拦截撤单中',
  INTERCEPT_FAILED_SHIPPED: '已出库转追回',
  ACTIVE: '已启用',
  DISABLED: '已停用',
};

// ==================== 1. 销售订单全宽工作区详情页（6大标准页签） ====================

function SalesOrderPanel(props: DrawerPanelComponentProps) {
  const { entry, state } = props;
  const graph = useMemo(
    () => selectOrderLinkGraph(state, entry.docId) ?? selectOrderLinkGraph(state, entry.docNo),
    [state, entry.docId, entry.docNo],
  );

  if (!graph) {
    return (
      <EmptyState
        compact
        title="未找到该销售订单"
        description={`单号 ${entry.docNo} 可能已在沙箱重置后移除。`}
      />
    );
  }

  return <SalesOrderPanelBody key={graph.order.id} {...props} graph={graph} />;
}

function SalesOrderPanelBody({
  entry,
  state,
  graph,
  dispatchAndNotify,
  onOpenLinkedDoc,
  onInspectRule,
}: DrawerPanelComponentProps & {
  graph: NonNullable<ReturnType<typeof selectOrderLinkGraph>>;
}) {
  const setActiveDrawerTab = useUiStore((s) => s.setActiveDrawerTab);
  const [revealSensitive, setRevealSensitive] = useState(false);

  const journeySteps = useMemo(
    () => buildOrderJourneySteps(state, graph.order.id),
    [state, graph.order.id],
  );

  const { order } = graph;
  const shop = state.master.shops.find((s) => s.id === order.shopId);
  const specWh = order.specifiedWarehouseId
    ? state.master.physicalWarehouses.find((w) => w.id === order.specifiedWarehouseId)
    : undefined;
  const specCarrier = order.specifiedCarrierCode
    ? state.master.carriers.find((c) => c.code === order.specifiedCarrierCode)
    : undefined;
  const settings = state.ops.settings;
  const shouldMaskPhone = settings.maskCustomerPhone && !revealSensitive;
  const shouldMaskName = settings.maskCustomerName && !revealSensitive;

  // 兼容旧版 Tab Key 映射至标准 6 页签
  const rawTab = entry.activeTab || 'overview';
  const activeTab =
    rawTab === 'fulfillment'
      ? 'logistics'
      : rawTab === 'finance'
        ? 'payments'
        : ['overview', 'items', 'fees', 'payments', 'logistics', 'logs'].includes(rawTab)
          ? rawTab
          : 'overview';

  const orderAuditLogs = state.ops.auditLogs.filter(
    (l) => l.refDoc?.docId === order.id || l.refDoc?.docNo === order.orderNo,
  );
  const orderPackages = state.orders.packages.filter((p) => p.orderId === order.id);

  // 构造上层销售商品交易子单（若种子订单未显式存储 orderObjects，则按 salesProductSkuCode 实时归并展示）
  const displayOrderObjects = useMemo(() => {
    if (order.orderObjects && order.orderObjects.length > 0) {
      return order.orderObjects;
    }
    const grouped = new Map<
      string,
      {
        oid: string;
        salesProductSkuCode: string;
        salesProductName: string;
        qty: number;
        unitPriceCents: number;
        lineDiscountCents: number;
        manualAdjustCents: number;
        paidSubtotalCents: number;
        isGift: boolean;
      }
    >();
    order.items.forEach((it, idx) => {
      const key = `${it.bundleParentSkuCode ?? it.salesProductSkuCode}-${it.isGift ? 'G' : 'N'}`;
      const existing = grouped.get(key);
      if (!existing) {
        const sp = state.product.salesProducts.find(
          (p) => p.skuCode === (it.bundleParentSkuCode ?? it.salesProductSkuCode),
        );
        grouped.set(key, {
          oid: `OID-${order.orderNo.slice(-4)}-${idx + 1}`,
          salesProductSkuCode: it.bundleParentSkuCode ?? it.salesProductSkuCode,
          salesProductName:
            sp?.name ?? it.salesProductName ?? it.materialName,
          qty: it.isFromBundle ? 1 : it.qty,
          unitPriceCents: sp?.retailPriceCents ?? it.unitStandardPriceCents,
          lineDiscountCents: 0,
          manualAdjustCents: 0,
          paidSubtotalCents: it.apportionedAmountCents,
          isGift: it.isGift,
        });
      } else {
        if (!it.isFromBundle) {
          existing.qty += it.qty;
        }
        existing.paidSubtotalCents += it.apportionedAmountCents;
      }
    });
    return Array.from(grouped.values());
  }, [order, state.product.salesProducts]);

  // 支付流水（兼容种子订单默认单笔支付流水）
  const displayPayments = useMemo(() => {
    if (order.paymentRecords && order.paymentRecords.length > 0) {
      return order.paymentRecords;
    }
    return [
      {
        id: `pay-default-${order.id}`,
        paymentNo: `PAY-${order.platformOrderNo}`,
        method: (order.isCod ? 'COD' : order.platform === 'WECHAT_MINI' ? 'WECHAT_PAY' : 'ALIPAY') as
          | 'ALIPAY'
          | 'WECHAT_PAY'
          | 'COD',
        amountCents: order.paidAmountCents,
        paidAt: order.paidAt,
      },
    ];
  }, [order]);

  const canReverseAudit = ['AUDITED', 'PENDING_ROUTING', 'ROUTED', 'PENDING_SHIPMENT'].includes(
    order.status,
  );
  const canIssueInvoice =
    ['SHIPPED', 'COMPLETED'].includes(order.status) &&
    !graph.invoices.some((i) => i.invoiceType === 'BLUE' && i.status === 'ISSUED_BLUE');

  const flagMeta = order.sellerFlagColor ? FLAG_LABEL_MAP[order.sellerFlagColor] : undefined;

  return (
    <div className="space-y-4">
      {/* 快捷状态机操作工具条（置顶紧凑单行，6大页签紧随其后直达首屏） */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F7F9FC] px-4 py-2.5">
        <span className="mr-1 text-xs font-medium text-[#4E5969]">订单作业操作</span>
        {order.status === 'PENDING_AUDIT' && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify({ type: 'ORDER_AUDIT_APPROVE', orderId: order.id }, '审单通过')
              }
            >
              <CheckCircle2 />
              审单通过
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                dispatchAndNotify(
                  {
                    type: 'ORDER_HOLD',
                    orderId: order.id,
                    holdReasonCode: 'MANUAL_HOLD',
                    holdReasonLabel: '订单详情页人工临时挂起',
                    durationMinutes: 60,
                  },
                  '订单已Hold挂起',
                )
              }
            >
              Hold暂存
            </Button>
          </>
        )}
        {order.status === 'HOLD' && (
          <Button
            size="xs"
            variant="primary"
            onClick={() =>
              dispatchAndNotify({ type: 'ORDER_RELEASE_HOLD', orderId: order.id }, '已解除Hold')
            }
          >
            解除 Hold 并重跑
          </Button>
        )}
        {order.status === 'REAUDIT' && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'ORDER_REAUDIT_APPROVE', orderId: order.id },
                  '复审放行通过',
                )
              }
            >
              复审放行
            </Button>
            <Button
              size="xs"
              variant="danger"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'ORDER_REAUDIT_CANCEL_SCALPER', orderId: order.id },
                  '已判定刷单关闭',
                )
              }
            >
              判定黄牛关闭
            </Button>
          </>
        )}
        {order.status === 'EXCEPTION' && (
          <Button
            size="xs"
            variant="primary"
            onClick={() =>
              dispatchAndNotify(
                { type: 'ORDER_FIX_EXCEPTION_AND_RERUN', orderId: order.id },
                '异常修复并重跑',
              )
            }
          >
            <RefreshCw />
            修复异常并重跑
          </Button>
        )}
        {order.status === 'OUT_OF_STOCK' && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'ORDER_SPLIT_BY_STOCK', orderId: order.id },
                  '已按库存拆单',
                )
              }
            >
              按库存拆单先发
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'ORDER_CONVERT_SHORTAGE_TO_PO', orderId: order.id },
                  '已缺货转采购单',
                )
              }
            >
              缺货一键转采购
            </Button>
          </>
        )}
        {canReverseAudit && (
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              dispatchAndNotify(
                { type: 'ORDER_REVERSE_AUDIT', orderId: order.id, reason: '订单详情页人工反审核' },
                '反审核完成',
              )
            }
          >
            <RotateCcw />
            反审核撤回
          </Button>
        )}
        {order.status === 'SHIPPED' && (
          <Button
            size="xs"
            variant="primary"
            onClick={() =>
              dispatchAndNotify(
                { type: 'ORDER_CONFIRM_RECEIPT', orderId: order.id },
                '已确认签收完成',
              )
            }
          >
            确认签收完成
          </Button>
        )}
        {canIssueInvoice && (
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              dispatchAndNotify(
                { type: 'FINANCE_ISSUE_BLUE_INVOICE', orderId: order.id },
                '已开具数电蓝票',
              )
            }
          >
            <Receipt />
            开具数电蓝票
          </Button>
        )}
        {!['CANCELLED', 'COMPLETED', 'SHIPPED'].includes(order.status) && (
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto text-[#F53F3F] hover:bg-[#FFF1F0]"
            onClick={() =>
              dispatchAndNotify(
                { type: 'ORDER_CANCEL', orderId: order.id, reason: '运营人工撤单' },
                '订单已取消',
              )
            }
          >
            取消订单
          </Button>
        )}
      </div>

      {/* 6大标准企业级下划线页签（窄视口可平滑横滚） */}
      <Tabs value={activeTab} onValueChange={setActiveDrawerTab}>
        <div className="overflow-x-auto pb-0.5">
          <TabsList variant="underline" className="min-w-max">
            <TabsTrigger value="overview">基本信息</TabsTrigger>
            <TabsTrigger value="items" badge={order.items.length}>
              商品与货品明细
            </TabsTrigger>
            <TabsTrigger value="fees">优惠与费用信息</TabsTrigger>
            <TabsTrigger
              value="payments"
              badge={displayPayments.length + graph.afterSales.length}
            >
              支付与退款信息
            </TabsTrigger>
            <TabsTrigger
              value="logistics"
              badge={graph.fulfillments.length}
            >
              物流与包裹信息
            </TabsTrigger>
            <TabsTrigger
              value="logs"
              badge={
                graph.journeyEvents.length +
                (order.replacementHistory?.length ?? 0)
              }
            >
              操作日志与替换记录
            </TabsTrigger>
          </TabsList>
        </div>

        {/* 页签1：基本信息（含7节点全链路追踪） */}
        <TabsContent value="overview" className="space-y-4">
          <OrderJourney
            orderNo={order.orderNo}
            steps={journeySteps}
            onOpenLinkedDoc={onOpenLinkedDoc}
            onInspectRule={onInspectRule}
          />
          {(order.exceptionReason || order.reauditReason || order.holdReasonLabel) && (
            <div className="flex items-start gap-2.5 rounded-lg bg-[#FFF7E8] px-4 py-2.5 text-xs text-[#B85400]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#FF7D00]" />
              <div>
                <span className="font-semibold">当前拦截/暂存原因：</span>
                <span>
                  {order.reauditReason ?? order.exceptionReason ?? order.holdReasonLabel}
                </span>
                {order.holdReleaseAt && (
                  <span className="ml-2 text-[11px] tabular-nums">
                    预计自动释放：{formatDateTime(order.holdReleaseAt)}
                  </span>
                )}
              </div>
            </div>
          )}

          <SectionCard title="订单交易与归属信息">
            <KvGrid
              cols={4}
              items={[
                { label: 'OMS主订单号', value: order.orderNo, mono: true },
                { label: '外部平台交易单号', value: order.platformOrderNo, mono: true },
                { label: '销售店铺', value: shop ? `${shop.name} (${shop.code})` : order.shopId },
                { label: '渠道平台', value: PLATFORM_LABEL_MAP[order.platform] ?? order.platform },
                { label: '订单业务类型', value: ORDER_TYPE_LABEL_MAP[order.orderType] ?? order.orderType },
                {
                  label: '建单来源',
                  value:
                    CREATE_SOURCE_LABEL_MAP[order.createSource ?? 'PLATFORM_SYNC'] ??
                    '平台接口拉单',
                },
                {
                  label: '相似复制源单 / 补发原因',
                  value:
                    [order.sourceCloneOrderNo, order.reshipReasonTag]
                      .filter(Boolean)
                      .join(' · ') || '-',
                },
                { label: '结算模式', value: order.isCod ? '货到付款 (COD)' : '款到发货 (在线担保)' },
                {
                  label: '预指定发货仓',
                  value: specWh ? `${specWh.name} (${specWh.code})` : '按寻仓策略自动分配',
                },
                {
                  label: '指定物流承运商',
                  value: specCarrier ? `${specCarrier.name} (${specCarrier.code})` : '按物流策略自动匹配',
                },
                { label: '导购员 / 主播归属', value: order.salespersonName || '-' },
                { label: '经销框架合同号', value: order.dealerContractNo || '-', mono: true },
                { label: '下单创建时间', value: formatDateTime(order.createdAt), mono: true },
                { label: '买家付款时间', value: formatDateTime(order.paidAt), mono: true },
                {
                  label: '审单通过时间 / 审核人',
                  value: order.auditedAt
                    ? `${formatDateTime(order.auditedAt)} (${order.auditorName ?? '系统自审'})`
                    : '待审核',
                },
                {
                  label: '承诺最晚发货SLA',
                  value: order.latestShipAt ? formatDateTime(order.latestShipAt) : '-',
                  mono: true,
                },
              ]}
            />
          </SectionCard>

          <SectionCard
            title="会员档案与收货人信息（会员与收货人分离）"
            extra={
              <button
                type="button"
                onClick={() => setRevealSensitive((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#4E5969] ring-1 ring-[#E5E8EF] transition-colors hover:text-[#1664FF] hover:ring-[#BFD5FF]"
              >
                {revealSensitive ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                <span>{revealSensitive ? '恢复脱敏显示' : '查看明文信息'}</span>
              </button>
            }
          >
            <KvGrid
              cols={4}
              items={[
                { label: '会员ID / 会员账号', value: order.memberAccount ?? order.buyerId, mono: true },
                { label: '下单买家姓名', value: maskName(order.buyerName, shouldMaskName) },
                { label: '实际收货人姓名', value: maskName(order.receiverName, shouldMaskName) },
                {
                  label: '收货人手机号',
                  value: revealSensitive
                    ? order.buyerPhonePlain ?? order.buyerPhoneMasked
                    : maskPhone(order.buyerPhoneMasked, shouldMaskPhone),
                  mono: true,
                },
                { label: '固定电话', value: order.receiverTel || '-', mono: true },
                {
                  label: '四级行政区划',
                  value: [
                    order.receiverProvince,
                    order.receiverCity,
                    order.receiverDistrict,
                    order.receiverStreet,
                  ]
                    .filter(Boolean)
                    .join(' / '),
                },
                { label: '邮政编码', value: order.receiverZip || '-', mono: true },
                { label: '电子邮箱', value: order.receiverEmail || '-' },
                {
                  label: '收货详细地址',
                  value: revealSensitive
                    ? order.receiverAddress
                    : maskAddress(order.receiverAddress, shouldMaskPhone),
                  span: 3,
                },
                { label: '期望送达时段', value: order.expectedDeliveryTime || '工作日/双休日均可' },
              ]}
            />
          </SectionCard>

          <SectionCard title="留言备注、5色客服旗标与定制VAS">
            <KvGrid
              cols={4}
              items={[
                {
                  label: '买家订单留言',
                  value: order.buyerRemark || '无买家留言',
                  span: 2,
                },
                {
                  label: '卖家客服旗标',
                  value: flagMeta ? (
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Flag className={`size-3.5 fill-current ${flagMeta.colorClass}`} />
                      <span>{flagMeta.label}</span>
                    </span>
                  ) : (
                    '无旗标'
                  ),
                },
                {
                  label: '定制刻字 / 礼品贺卡VAS',
                  value: order.vasGiftCardNote || '-',
                },
                {
                  label: '卖家客服内部备注',
                  value: order.sellerRemark || '无客服备注',
                  span: 2,
                },
                {
                  label: '订单业务标签',
                  value:
                    order.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {order.tags.map((tag) => {
                          const def = state.master.tags.find((t) => t.code === tag);
                          return (
                            <StatusPill key={tag} tone={def?.tone ?? 'special'} size="sm">
                              {def?.name ?? tag}
                            </StatusPill>
                          );
                        })}
                      </div>
                    ) : (
                      '无标签'
                    ),
                  span: 2,
                },
              ]}
            />
          </SectionCard>

          {graph.allRefs.length > 0 && (
            <SectionCard title="全链路关联单据（点击即刻联查）">
              <div className="flex flex-wrap gap-2">
                {graph.allRefs.map((ref) => (
                  <div
                    key={`${ref.docType}-${ref.docId}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E8ECF2] bg-[#FAFBFD] px-2.5 py-1 text-xs"
                  >
                    <span className="text-[#6B7785]">{ref.label}</span>
                    <DocLink docNo={ref.docNo} docRef={ref} onOpen={onOpenLinkedDoc} />
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </TabsContent>

        {/* 页签2：商品与货品明细（上层交易子单 + 下层履约基础物料拆解双表） */}
        <TabsContent value="items" className="space-y-3">
          <SectionCard
            title={`销售商品交易子单层 (order_objects · 共 ${displayOrderObjects.length} 行)`}
            extra={
              <span className="text-[11px] text-[#6B7785]">
                对应前端电商平台原始购买SKU与行级优惠
              </span>
            }
          >
            <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                    <th className="px-2.5">交易子单号(OID)</th>
                    <th className="px-2.5">销售商品SKU</th>
                    <th className="px-2.5">销售商品名称</th>
                    <th className="px-2.5 text-center">性质</th>
                    <th className="px-2.5 text-right">购买数量</th>
                    <th className="px-2.5 text-right">销售单价</th>
                    <th className="px-2.5 text-right">单品优惠</th>
                    <th className="px-2.5 text-right">手工调价</th>
                    <th className="px-2.5 text-right">子单实付小计</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEEF5]">
                  {displayOrderObjects.map((obj) => (
                    <tr key={obj.oid} className="h-[34px] hover:bg-[#F5F9FF]">
                      <td className="px-2.5 tabular-nums text-[#4E5969]">{obj.oid}</td>
                      <td className="px-2.5 font-medium text-[#1D2129]">
                        {obj.salesProductSkuCode}
                      </td>
                      <td className="px-2.5 text-[#333333]">{obj.salesProductName}</td>
                      <td className="px-2.5 text-center">
                        {obj.isGift ? (
                          <StatusPill tone="warning" size="sm">
                            赠品
                          </StatusPill>
                        ) : (
                          <StatusPill tone="neutral" size="sm">
                            正价商品
                          </StatusPill>
                        )}
                      </td>
                      <td className="px-2.5 text-right tabular-nums">{formatNumber(obj.qty)}</td>
                      <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                        {formatCents(obj.unitPriceCents)}
                      </td>
                      <td className="px-2.5 text-right tabular-nums text-[#F53F3F]">
                        {obj.lineDiscountCents > 0 ? `-${formatCents(obj.lineDiscountCents)}` : '-'}
                      </td>
                      <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                        {obj.manualAdjustCents !== 0
                          ? `${obj.manualAdjustCents > 0 ? '+' : ''}${formatCents(obj.manualAdjustCents)}`
                          : '-'}
                      </td>
                      <td className="px-2.5 text-right font-semibold tabular-nums text-[#1D2129]">
                        {formatCents(obj.paidSubtotalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title={`基础物料履约拆解明细层 (order_items · 共 ${order.items.length} 行)`}
            extra={
              <span className="text-[11px] text-[#6B7785]">
                经组合套BOM拆解、整数分摊与GWP满赠注入后的实际仓库拣货出库行
              </span>
            }
          >
            <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                    <th className="w-10 px-2.5 text-center">序号</th>
                    <th className="px-2.5">基础物料编码</th>
                    <th className="px-2.5">基础物料名称</th>
                    <th className="px-2.5">拆解来源</th>
                    <th className="px-2.5">物料属性</th>
                    <th className="px-2.5 text-right">应发数</th>
                    <th className="px-2.5 text-right">已发/已退</th>
                    <th className="px-2.5 text-right">标准单价</th>
                    <th className="px-2.5 text-right">整数分摊实付</th>
                    <th className="px-2.5">预占逻辑仓</th>
                    <th className="px-2.5">绑定SN唯一码</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEEF5]">
                  {order.items.map((line, idx) => {
                    const lw = line.assignedLogicalWarehouseId
                      ? state.master.logicalWarehouses.find(
                          (w) => w.id === line.assignedLogicalWarehouseId,
                        )
                      : undefined;
                    return (
                      <tr key={line.lineId} className="h-[36px] hover:bg-[#F5F9FF]">
                        <td className="px-2.5 text-center tabular-nums text-[#6B7785]">
                          {idx + 1}
                        </td>
                        <td className="px-2.5 font-medium whitespace-nowrap text-[#1D2129]">
                          {line.baseMaterialCode}
                        </td>
                        <td className="px-2.5 text-[#333333]">{line.materialName}</td>
                        <td className="px-2.5 whitespace-nowrap">
                          {line.isFromBundle && line.bundleParentSkuCode ? (
                            <span className="rounded-md border border-[#91CAFF] bg-[#EEF4FF] px-1.5 py-0.5 text-[11px] text-[#0958D9]">
                              组合拆解:{line.bundleParentSkuCode}
                            </span>
                          ) : line.giftRuleId ? (
                            <span className="rounded-md border border-[#FFD591] bg-[#FFF7E6] px-1.5 py-0.5 text-[11px] text-[#D46B08]">
                              策略加赠
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#6B7785]">
                              {line.salesProductSkuCode}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 whitespace-nowrap">
                          {line.isGift ? (
                            <StatusPill tone="warning" size="sm">
                              GWP赠品
                            </StatusPill>
                          ) : line.materialType === 'VIRTUAL_CARD' ? (
                            <StatusPill tone="info" size="sm">
                              虚拟卡券
                            </StatusPill>
                          ) : (
                            <StatusPill tone="neutral" size="sm">
                              实物商品
                            </StatusPill>
                          )}
                        </td>
                        <td className="px-2.5 text-right font-medium tabular-nums text-[#1D2129]">
                          {formatNumber(line.qty)}
                        </td>
                        <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                          {line.shippedQty}/{line.refundedQty}
                        </td>
                        <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                          {formatCents(line.unitStandardPriceCents)}
                        </td>
                        <td className="px-2.5 text-right font-semibold tabular-nums text-[#1664FF]">
                          {formatCents(line.apportionedAmountCents)}
                        </td>
                        <td className="px-2.5 whitespace-nowrap text-[11px] text-[#4E5969]">
                          {lw ? lw.name : '-'}
                        </td>
                        <td className="px-2.5">
                          {line.assignedSns.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {line.assignedSns.map((sn) => (
                                <DocLink
                                  key={sn}
                                  docNo={sn}
                                  docType="SN_ITEM"
                                  docId={sn}
                                  size="xs"
                                  onOpen={onOpenLinkedDoc}
                                />
                              ))}
                            </div>
                          ) : (
                            <span className="text-[#BFBFBF]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        {/* 页签3：优惠与费用信息 */}
        <TabsContent value="fees" className="space-y-3">
          {(() => {
            const manualAdjust = order.orderManualAdjustCents ?? 0;
            // orderEngine 已将负向整单调价并入 discountTotalCents，展示时剥离以避免视觉重复扣减
            const promoDiscountCents = Math.max(
              0,
              order.discountTotalCents - Math.max(0, -manualAdjust),
            );
            return (
              <SectionCard title="订单费用结算公式明细（整数分精确核算）">
                <div className="overflow-x-auto rounded-lg border border-[#EBEEF5]">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="h-[34px] border-b border-[#EBEEF5] bg-[#F7F9FC] text-left text-[11px] font-medium text-[#4E5969]">
                        <th className="px-3">费用科目</th>
                        <th className="px-3">核算方向</th>
                        <th className="px-3 text-right">金额 (元)</th>
                        <th className="px-3">业财记账说明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F2F6]">
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">商品标准总价</td>
                        <td className="px-3 text-[#4E5969]">+ 应收基数</td>
                        <td className="px-3 text-right tabular-nums text-[#1D2129]">
                          {formatCents(order.goodsTotalCents)}
                        </td>
                        <td className="px-3 text-[#6B7785]">按明细物料标准吊牌/零售价汇总</td>
                      </tr>
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">店铺及单品优惠立减</td>
                        <td className="px-3 text-[#F53F3F]">- 商家让利</td>
                        <td className="px-3 text-right tabular-nums text-[#F53F3F]">
                          -{formatCents(promoDiscountCents)}
                        </td>
                        <td className="px-3 text-[#6B7785]">含套装组合立减、店铺满减与单品折扣</td>
                      </tr>
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">平台补贴抵扣</td>
                        <td className="px-3 text-[#F53F3F]">- 平台补贴</td>
                        <td className="px-3 text-right tabular-nums text-[#F53F3F]">
                          -{formatCents(order.platformSubsidyCents ?? 0)}
                        </td>
                        <td className="px-3 text-[#6B7785]">平台百亿补贴/消费券，对账单由平台另行结算</td>
                      </tr>
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">买家实付运费</td>
                        <td className="px-3 text-[#4E5969]">+ 附加费用</td>
                        <td className="px-3 text-right tabular-nums text-[#1D2129]">
                          +{formatCents(order.freightCents)}
                        </td>
                        <td className="px-3 text-[#6B7785]">计入订单物流收入项，不参与商品退货分摊</td>
                      </tr>
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">物流保价服务费</td>
                        <td className="px-3 text-[#4E5969]">+ 附加费用</td>
                        <td className="px-3 text-right tabular-nums text-[#1D2129]">
                          +{formatCents(order.insuredFeeCents ?? 0)}
                        </td>
                        <td className="px-3 text-[#6B7785]">高客单3C数码运输保价费</td>
                      </tr>
                      <tr className="h-[36px]">
                        <td className="px-3 font-medium text-[#1D2129]">整单手工调价</td>
                        <td className="px-3 text-[#4E5969]">± 人工调整</td>
                        <td
                          className={`px-3 text-right tabular-nums ${
                            manualAdjust < 0 ? 'text-[#F53F3F]' : 'text-[#1D2129]'
                          }`}
                        >
                          {manualAdjust >= 0 ? '+' : ''}
                          {formatCents(manualAdjust)}
                        </td>
                        <td className="px-3 text-[#6B7785]">客服改价抹零或补差金额</td>
                      </tr>
                      <tr className="h-[40px] bg-[#FAFBFD] font-semibold">
                        <td className="px-3 text-[#1D2129]">订单买家应收实付合计</td>
                        <td className="px-3 text-[#1664FF]">= 最终结算</td>
                        <td className="px-3 text-right text-sm tabular-nums text-[#1664FF]">
                          {formatCents(order.paidAmountCents)}
                        </td>
                        <td className="px-3 font-normal text-[#4E5969]">
                          子物料分摊实付之和 + 运费/保价 = 实付总额（零尾差）
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            );
          })()}

          <SectionCard title="随单发票诉求与税率规则">
            {order.invoiceRequest?.needed ? (
              <KvGrid
                cols={4}
                items={[
                  {
                    label: '申请发票种类',
                    value:
                      order.invoiceRequest.kind === 'SPECIAL_E'
                        ? '数电增值税专用发票'
                        : '数电普通发票',
                  },
                  {
                    label: '抬头类型',
                    value: order.invoiceRequest.titleType === 'COMPANY' ? '企业单位' : '个人',
                  },
                  { label: '购方发票抬头', value: order.invoiceRequest.title },
                  { label: '纳税人识别号', value: order.invoiceRequest.taxNo || '-', mono: true },
                  { label: '开户行及账号', value: order.invoiceRequest.bankAccount || '-', span: 2 },
                  { label: '收票邮箱', value: order.invoiceRequest.receiverEmail || '-', span: 2 },
                ]}
              />
            ) : (
              <p className="text-xs text-[#6B7785]">
                下单时未登记随单开票；签收后可在上方操作栏点击「开具数电蓝票」按硬件13% / 延保服务6%税率补开。
              </p>
            )}
          </SectionCard>
        </TabsContent>

        {/* 页签4：支付与退款信息 */}
        <TabsContent value="payments" className="space-y-3">
          <SectionCard title={`支付交易流水明细 (${displayPayments.length})`}>
            <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                    <th className="px-3">支付交易流水号</th>
                    <th className="px-3">支付方式</th>
                    <th className="px-3 text-right">支付金额</th>
                    <th className="px-3">支付完成时间</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEEF5]">
                  {displayPayments.map((pay) => (
                    <tr key={pay.id} className="h-[34px]">
                      <td className="px-3 tabular-nums font-medium text-[#1D2129]">
                        {pay.paymentNo}
                      </td>
                      <td className="px-3 text-[#333333]">
                        {PAYMENT_METHOD_LABEL_MAP[pay.method] ?? pay.method}
                      </td>
                      <td className="px-3 text-right font-medium tabular-nums text-[#1D2129]">
                        {formatCents(pay.amountCents)}
                      </td>
                      <td className="px-3 tabular-nums text-[#4E5969]">
                        {formatDateTime(pay.paidAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title={`售后退款与逆向单 (${graph.afterSales.length})`}>
            {graph.afterSales.length === 0 ? (
              <p className="text-xs text-[#6B7785]">当前订单暂无售后退款申请记录</p>
            ) : (
              <div className="space-y-2">
                {graph.afterSales.map((as) => (
                  <div
                    key={as.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E8ECF2] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <DocLink
                        docNo={as.afterSalesNo}
                        docType="AFTER_SALES"
                        docId={as.id}
                        onOpen={onOpenLinkedDoc}
                      />
                      <StatusPill tone={getStatusTone(as.status)} dot size="sm">
                        {as.status}
                      </StatusPill>
                      <span className="text-[#4E5969]">{as.reasonText}</span>
                    </div>
                    <span className="font-semibold tabular-nums text-[#F53F3F]">
                      -{formatCents(as.refundAmountCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <SectionCard title={`业财应收/应退单 (${graph.receivableBills.length})`}>
              {graph.receivableBills.length === 0 ? (
                <p className="text-xs text-[#6B7785]">出库发货后自动生成应收结算单</p>
              ) : (
                <div className="space-y-2">
                  {graph.receivableBills.map((bill) => (
                    <div
                      key={bill.id}
                      className="flex items-center justify-between rounded-md border border-[#E8ECF2] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <DocLink
                          docNo={bill.billNo}
                          docType="RECEIVABLE_BILL"
                          docId={bill.id}
                          onOpen={onOpenLinkedDoc}
                        />
                        <StatusPill tone={getStatusTone(bill.reconciliationStatus)} size="sm">
                          {bill.reconciliationStatus}
                        </StatusPill>
                      </div>
                      <span
                        className={
                          bill.direction === 'AP_REFUND'
                            ? 'font-semibold tabular-nums text-[#F53F3F]'
                            : 'font-semibold tabular-nums text-[#1D2129]'
                        }
                      >
                        {bill.direction === 'AP_REFUND' ? '-' : ''}
                        {formatCents(bill.totalAmountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title={`数电蓝红发票记录 (${graph.invoices.length})`}>
              {graph.invoices.length === 0 ? (
                <p className="text-xs text-[#6B7785]">暂无已开具数电发票记录</p>
              ) : (
                <div className="space-y-2">
                  {graph.invoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between rounded-md border border-[#E8ECF2] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <DocLink
                          docNo={inv.docNo}
                          docType="EINVOICE"
                          docId={inv.id}
                          onOpen={onOpenLinkedDoc}
                        />
                        <StatusPill tone={getStatusTone(inv.status)} size="sm">
                          {inv.invoiceType === 'BLUE' ? '数电蓝票' : '数电红票'} · {inv.status}
                        </StatusPill>
                      </div>
                      <span className="font-semibold tabular-nums text-[#1D2129]">
                        {formatCents(inv.totalAmountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </TabsContent>

        {/* 页签5：物流与包裹信息 */}
        <TabsContent value="logistics" className="space-y-3">
          <SectionCard title={`履约发货单明细 (${graph.fulfillments.length})`}>
            {graph.fulfillments.length === 0 ? (
              <p className="text-xs text-[#6B7785]">订单尚未寻仓生成履约发货单</p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                      <th className="px-3">履约发货单号</th>
                      <th className="px-3">履约模式</th>
                      <th className="px-3">发货实体仓</th>
                      <th className="px-3">物流承运商</th>
                      <th className="px-3">物流运单号</th>
                      <th className="px-3">履约状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBEEF5]">
                    {graph.fulfillments.map((fo) => {
                      const wh = state.master.physicalWarehouses.find(
                        (w) => w.id === fo.physicalWarehouseId,
                      );
                      const car = state.master.carriers.find((c) => c.code === fo.carrierCode);
                      return (
                        <tr key={fo.id} className="h-[34px]">
                          <td className="px-3 whitespace-nowrap">
                            <DocLink
                              docNo={fo.fulfillmentNo}
                              docType="FULFILLMENT"
                              docId={fo.id}
                              onOpen={onOpenLinkedDoc}
                            />
                          </td>
                          <td className="px-3 text-[#4E5969]">{fo.fulfillmentNodeType}</td>
                          <td className="px-3 text-[#1D2129]">
                            {wh?.name ?? fo.physicalWarehouseId}
                          </td>
                          <td className="px-3 text-[#1664FF]">
                            {car?.name ?? fo.carrierCode}
                          </td>
                          <td className="px-3 tabular-nums text-[#333333]">
                            {fo.waybillNo || '-'}
                          </td>
                          <td className="px-3">
                            <StatusPill tone={getStatusTone(fo.status)} dot size="sm">
                              {fo.status}
                            </StatusPill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {orderPackages.length > 0 && (
            <SectionCard title={`物理出库包裹与称重明细 (${orderPackages.length})`}>
              <div className="space-y-2">
                {orderPackages.map((pkg) => {
                  const car = state.master.carriers.find((c) => c.code === pkg.carrierCode);
                  return (
                    <div
                      key={pkg.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E8ECF2] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Package className="size-3.5 text-[#1664FF]" />
                        <DocLink
                          docNo={pkg.waybillNo}
                          docType="PACKAGE"
                          docId={pkg.id}
                          onOpen={onOpenLinkedDoc}
                        />
                        <span className="text-[#4E5969]">
                          {car?.name ?? pkg.carrierCode} · 履约单 {pkg.fulfillmentNo}
                        </span>
                      </div>
                      <span className="tabular-nums text-[#4E5969]">
                        称重 {pkg.actualWeightGrams ? formatWeightGrams(pkg.actualWeightGrams) : '-'} · {pkg.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </SectionCard>
          )}

          {graph.storeRejectRecords.length > 0 && (
            <SectionCard title="门店O2O拒单/超时熔断重派记录">
              <div className="space-y-2">
                {graph.storeRejectRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-md border border-[#FFA39E] bg-[#FFF1F0] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#CF1322]">
                        {rec.storeName} · {rec.reasonLabel}
                      </span>
                      <span className="text-[11px] tabular-nums text-[#4E5969]">
                        {formatDateTime(rec.rejectedAt)}
                      </span>
                    </div>
                    <div className="mt-1 text-[#333333]">
                      已自动熔断改派至 <span className="font-medium">{rec.reroutedToWarehouseName}</span>{' '}
                      → 新发货单{' '}
                      <DocLink
                        docNo={rec.newFulfillmentNo}
                        docType="FULFILLMENT"
                        docId={rec.newFulfillmentId}
                        size="xs"
                        onOpen={onOpenLinkedDoc}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </TabsContent>

        {/* 页签6：操作日志与替换记录 */}
        <TabsContent value="logs" className="space-y-3">
          <SectionCard
            title={`审单商品替换审计记录 (${order.replacementHistory?.length ?? 0})`}
          >
            {!order.replacementHistory || order.replacementHistory.length === 0 ? (
              <p className="text-xs text-[#6B7785]">
                当前订单暂无审单商品替换记录（可在主审单台对未发货订单执行「替换商品」）
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                      <th className="px-3">替换时间</th>
                      <th className="px-3">原基础物料</th>
                      <th className="px-3">新替换物料</th>
                      <th className="px-3 text-right">替换数量</th>
                      <th className="px-3">替换原因</th>
                      <th className="px-3">操作人</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBEEF5]">
                    {order.replacementHistory.map((rep) => (
                      <tr key={rep.id} className="h-[34px]">
                        <td className="px-3 tabular-nums text-[#4E5969]">
                          {formatDateTime(rep.replacedAt)}
                        </td>
                        <td className="px-3 text-[#6B7785]">
                          [{rep.oldMaterialCode}] {rep.oldMaterialName}
                        </td>
                        <td className="px-3 font-medium text-[#1664FF]">
                          [{rep.newMaterialCode}] {rep.newMaterialName}
                        </td>
                        <td className="px-3 text-right tabular-nums">{formatNumber(rep.qty)}</td>
                        <td className="px-3 text-[#333333]">{rep.reason}</td>
                        <td className="px-3 text-[#4E5969]">{rep.operator}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <SectionCard title="订单全链路状态流转与操作审计日志">
            <div className="overflow-x-auto rounded-md border border-[#E8ECF2]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-left text-[11px] font-medium text-[#4E5969]">
                    <th className="w-40 px-3">发生时间</th>
                    <th className="w-44 px-3">动作节点</th>
                    <th className="px-3">流转详情与命中规则</th>
                    <th className="w-28 px-3">操作人</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEEF5]">
                  {graph.journeyEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#F5F9FF]">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#4E5969]">
                        {formatDateTime(ev.timestamp)}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#1D2129]">{ev.title}</td>
                      <td className="px-3 py-2 text-[#333333]">{ev.detail}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-[#4E5969]">
                        {ev.operator}
                      </td>
                    </tr>
                  ))}
                  {orderAuditLogs.map((log) => (
                    <tr key={log.id} className="bg-[#FAFBFD] hover:bg-[#F5F9FF]">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#4E5969]">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#1664FF]">
                        [审计] {log.action}
                      </td>
                      <td className="px-3 py-2 text-[#333333]">{log.summary}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-[#4E5969]">
                        {log.operator}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ==================== 2. 履约发货单抽屉 ====================

function FulfillmentPanel({
  entry,
  state,
  dispatchAndNotify,
  onOpenLinkedDoc,
  onInspectRule,
}: DrawerPanelComponentProps) {
  const fo = state.orders.fulfillments.find(
    (f) => f.id === entry.docId || f.fulfillmentNo === entry.docNo,
  );
  if (!fo) {
    return <EmptyState compact title="未找到履约发货单" description={entry.docNo} />;
  }

  const wh = state.master.physicalWarehouses.find((w) => w.id === fo.physicalWarehouseId);
  const lwh = state.master.logicalWarehouses.find((w) => w.id === fo.logicalWarehouseId);
  const pkg = state.orders.packages.find((p) => p.fulfillmentId === fo.id);
  const steps = buildOrderJourneySteps(state, fo.orderId);

  return (
    <div className="space-y-4">
      {steps.length > 0 && (
        <OrderJourney
          orderNo={fo.orderNo}
          steps={steps}
          compact
          onOpenLinkedDoc={onOpenLinkedDoc}
          onInspectRule={onInspectRule}
        />
      )}

      {/* 履约快捷操作 */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
        <span className="mr-1 text-xs font-medium text-slate-500">履约作业操作：</span>
        {fo.fulfillmentNodeType === 'WAREHOUSE' && fo.status === 'CREATED' && (
          <Button
            size="xs"
            variant="primary"
            onClick={() =>
              dispatchAndNotify(
                { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: fo.id },
                '已下发WMS',
              )
            }
          >
            下发 WMS 出库指令
          </Button>
        )}
        {fo.fulfillmentNodeType === 'WAREHOUSE' &&
          ['DISPATCHED_WMS', 'PICKING_PACKING'].includes(fo.status) && (
            <>
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'FULFILLMENT_PRINT_WAYBILL', fulfillmentId: fo.id },
                    '已获取电子面单',
                  )
                }
              >
                获取电子面单
              </Button>
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'FULFILLMENT_WMS_OUTBOUND', fulfillmentId: fo.id },
                    'WMS回传出库成功',
                  )
                }
              >
                <Truck />
                模拟 WMS 出库回传
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="text-rose-600"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'FULFILLMENT_REQUEST_CANCEL', fulfillmentId: fo.id },
                    '撤回WMS出库单成功',
                  )
                }
              >
                申请撤回
              </Button>
            </>
          )}
        {fo.fulfillmentNodeType === 'WAREHOUSE' && fo.status === 'LABEL_PRINTED' && (
          <Button
            size="xs"
            variant="primary"
            onClick={() =>
              dispatchAndNotify(
                { type: 'FULFILLMENT_WMS_OUTBOUND', fulfillmentId: fo.id },
                'WMS回传出库成功',
              )
            }
          >
            <Truck />
            模拟 WMS 扫描出库
          </Button>
        )}
        {fo.fulfillmentNodeType === 'STORE_O2O' && fo.status === 'STORE_PENDING_ACCEPT' && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'FULFILLMENT_STORE_ACCEPT', fulfillmentId: fo.id },
                  '门店已接单',
                )
              }
            >
              门店确认接单
            </Button>
            <Button
              size="xs"
              variant="danger"
              onClick={() =>
                dispatchAndNotify(
                  {
                    type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
                    fulfillmentId: fo.id,
                    reason: 'OUT_OF_STOCK',
                  },
                  '门店缺货拒单，已熔断重派大仓',
                )
              }
            >
              缺货拒单重派大仓
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                dispatchAndNotify(
                  {
                    type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
                    fulfillmentId: fo.id,
                    reason: 'ACCEPT_TIMEOUT',
                  },
                  '15分钟超时熔断重派大仓',
                )
              }
            >
              模拟超时熔断
            </Button>
          </>
        )}
        {fo.fulfillmentNodeType === 'STORE_O2O' &&
          ['STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(fo.status) && (
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'FULFILLMENT_STORE_SHIP', fulfillmentId: fo.id },
                  '门店发货/自提核销完成',
                )
              }
            >
              确认门店发货 / 核销
            </Button>
          )}
      </div>

      <SectionCard title="履约单基础信息">
        <KvGrid
          cols={3}
          items={[
            {
              label: '关联销售订单',
              value: (
                <DocLink
                  docNo={fo.orderNo}
                  docType="SALES_ORDER"
                  docId={fo.orderId}
                  onOpen={onOpenLinkedDoc}
                />
              ),
            },
            { label: '履约节点类型', value: fo.fulfillmentNodeType },
            { label: '发货仓 / 门店', value: wh?.name ?? fo.physicalWarehouseId },
            { label: '逻辑仓', value: lwh?.name ?? fo.logicalWarehouseId },
            { label: '承运商', value: fo.carrierCode },
            {
              label: '电子面单号',
              value: pkg ? (
                <DocLink
                  docNo={pkg.waybillNo}
                  docType="PACKAGE"
                  docId={pkg.id}
                  onOpen={onOpenLinkedDoc}
                />
              ) : (
                fo.waybillNo ?? '未生成'
              ),
              mono: true,
            },
            {
              label: '预估/实测重量',
              value: `${formatWeightGrams(fo.estimatedWeightGrams ?? 0)} / ${formatWeightGrams(
                fo.measuredWeightGrams ?? 0,
              )}`,
              mono: true,
            },
            { label: '下发时间', value: formatDateTime(fo.dispatchedAt), mono: true },
            { label: '出库时间', value: formatDateTime(fo.shippedAt), mono: true },
          ]}
        />
      </SectionCard>

      <SectionCard title="发货商品明细与 SN / 批次">
        <div className="space-y-2">
          {fo.items.map((item) => (
            <div
              key={item.lineId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-mono font-medium text-slate-900">
                  {item.baseMaterialCode}
                </span>
                <span className="ml-2 text-slate-500">{item.materialName}</span>
                {item.assignedBatchNo && (
                  <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                    批次 {item.assignedBatchNo}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <span className="tabular-nums font-medium">数量 ×{item.qty}</span>
                {item.assignedSns.map((sn) => (
                  <DocLink
                    key={sn}
                    docNo={sn}
                    docType="SN_ITEM"
                    docId={sn}
                    size="xs"
                    onOpen={onOpenLinkedDoc}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

// ==================== 3. 售后申请单抽屉 ====================

function AfterSalesPanel({
  entry,
  state,
  dispatchAndNotify,
  onOpenLinkedDoc,
  onInspectRule,
}: DrawerPanelComponentProps) {
  const as = state.orders.afterSales.find(
    (a) => a.id === entry.docId || a.afterSalesNo === entry.docNo,
  );
  if (!as) {
    return <EmptyState compact title="未找到售后申请单" description={entry.docNo} />;
  }

  const steps = buildOrderJourneySteps(state, as.orderId);
  const qc = state.orders.returnQcRecords.find((q) => q.afterSalesId === as.id);
  const recall = state.orders.recallOrders.find((r) => r.afterSalesId === as.id);

  return (
    <div className="space-y-4">
      {steps.length > 0 && (
        <OrderJourney
          orderNo={as.orderNo}
          steps={steps}
          compact
          onOpenLinkedDoc={onOpenLinkedDoc}
          onInspectRule={onInspectRule}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
        <span className="mr-1 text-xs font-medium text-slate-500">售后处理动作：</span>
        {['SUBMITTED', 'PENDING_MANUAL_AUDIT'].includes(as.status) && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify({ type: 'AFTERSALES_APPROVE', afterSalesId: as.id }, '售后已同意')
              }
            >
              审核通过
            </Button>
            <Button
              size="xs"
              variant="danger"
              onClick={() =>
                dispatchAndNotify(
                  { type: 'AFTERSALES_REJECT', afterSalesId: as.id, comment: '人工审核驳回' },
                  '售后已驳回',
                )
              }
            >
              驳回申请
            </Button>
          </>
        )}
        {['PENDING_QC', 'RECALLED_PENDING_QC'].includes(as.status) && (
          <>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                dispatchAndNotify(
                  {
                    type: 'AFTERSALES_EXECUTE_QC',
                    afterSalesId: as.id,
                    items: as.items.map((i) => ({
                      baseMaterialCode: i.baseMaterialCode,
                      goodQty: i.qty,
                      defectiveQty: 0,
                      scannedSn: i.expectedSn,
                    })),
                  },
                  '质检良品入库并自动推进退款',
                )
              }
            >
              良品通过质检（SN一致）
            </Button>
            <Button
              size="xs"
              variant="danger"
              onClick={() =>
                dispatchAndNotify(
                  {
                    type: 'AFTERSALES_EXECUTE_QC',
                    afterSalesId: as.id,
                    items: as.items.map((i) => ({
                      baseMaterialCode: i.baseMaterialCode,
                      goodQty: 0,
                      defectiveQty: i.qty,
                      scannedSn: i.expectedSn ? `${i.expectedSn}-FAKE` : 'SN-MISMATCH-999',
                    })),
                  },
                  '触发 SN 防调包阻断',
                )
              }
            >
              模拟 SN 不符阻断
            </Button>
          </>
        )}
        {as.status === 'QC_SN_MISMATCH' && (
          <Button
            size="xs"
            variant="danger"
            onClick={() =>
              dispatchAndNotify(
                { type: 'AFTERSALES_RETURN_TO_SENDER', afterSalesId: as.id },
                '已生成原样寄回记录',
              )
            }
          >
            拒退并原样寄回买家
          </Button>
        )}
      </div>

      <SectionCard title="售后申请档案">
        <KvGrid
          cols={3}
          items={[
            {
              label: '原销售订单',
              value: (
                <DocLink
                  docNo={as.orderNo}
                  docType="SALES_ORDER"
                  docId={as.orderId}
                  onOpen={onOpenLinkedDoc}
                />
              ),
            },
            { label: '售后类型', value: as.type },
            { label: '售后原因', value: as.reasonText },
            { label: '申请退款金额', value: formatCents(as.appliedRefundCents), mono: true },
            {
              label: '核准退款金额',
              value: (
                <span className="font-semibold text-rose-600">
                  {formatCents(as.refundAmountCents)}
                </span>
              ),
              mono: true,
            },
            { label: '退回运单号', value: as.returnWaybillNo ?? '-', mono: true },
            {
              label: '关联质检单',
              value: qc ? (
                <DocLink
                  docNo={qc.qcNo}
                  docType="RETURN_QC"
                  docId={qc.id}
                  onOpen={onOpenLinkedDoc}
                />
              ) : (
                '-'
              ),
            },
            {
              label: '关联追回单',
              value: recall ? (
                <DocLink
                  docNo={recall.recallNo}
                  docType="RECALL"
                  docId={recall.id}
                  onOpen={onOpenLinkedDoc}
                />
              ) : (
                '-'
              ),
            },
            { label: '创建时间', value: formatDateTime(as.createdAt), mono: true },
          ]}
        />
      </SectionCard>

      <SectionCard title="退换商品与 SN 核验">
        <div className="space-y-2">
          {as.items.map((item, idx) => (
            <div
              key={`${item.lineId}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-mono font-medium text-slate-900">
                  {item.baseMaterialCode}
                </span>
                <span className="ml-2 text-slate-500">×{item.qty}</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                {item.expectedSn && <span className="text-slate-500">原发:{item.expectedSn}</span>}
                {item.returnedSn && <span className="text-[#1664FF]">实扫:{item.returnedSn}</span>}
                {item.qcGrade && (
                  <StatusPill tone={getStatusTone(item.qcGrade)} size="sm">
                    {item.qcGrade}
                  </StatusPill>
                )}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

// ==================== 4. 其余 14 类单据高密详情面板 ====================

function GenericDocPanel({
  entry,
  state,
  dispatchAndNotify,
  onOpenLinkedDoc,
  onNavigate,
  onCloseAll,
}: DrawerPanelComponentProps) {
  switch (entry.docType) {
    case 'RETURN_QC': {
      const qc = state.orders.returnQcRecords.find(
        (q) => q.id === entry.docId || q.qcNo === entry.docNo,
      );
      if (!qc) return <EmptyState compact title="未找到质检单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          <SectionCard title="逐单质检结论（SN 防调包校验）">
            <KvGrid
              cols={3}
              items={[
                {
                  label: '关联售后单',
                  value: (
                    <DocLink
                      docNo={qc.afterSalesNo}
                      docType="AFTER_SALES"
                      docId={qc.afterSalesId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                {
                  label: '关联销售单',
                  value: (
                    <DocLink
                      docNo={qc.orderNo}
                      docType="SALES_ORDER"
                      docId={qc.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '质检员', value: qc.inspector },
                { label: '质检仓', value: qc.warehouseId },
                { label: '质检时间', value: formatDateTime(qc.inspectedAt), mono: true },
                { label: '备注', value: qc.remark ?? '-' },
              ]}
            />
          </SectionCard>
          <SectionCard title="逐行 SN 与品相核验">
            <div className="space-y-2">
              {qc.items.map((it, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-slate-200/80 px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      {it.baseMaterialCode}
                    </span>
                    <StatusPill tone={getStatusTone(it.grade)} size="sm">
                      {it.grade}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap gap-4 text-slate-500 tabular-nums">
                    <span>应收 {it.expectedQty}</span>
                    <span>实收 {it.receivedQty}</span>
                    <span className="text-emerald-600">良品 {it.goodQty}</span>
                    <span className="text-rose-600">残次 {it.defectiveQty}</span>
                  </div>
                  {(it.expectedSn || it.scannedSn) && (
                    <div className="font-mono text-[11px] text-slate-600">
                      原发SN：{it.expectedSn ?? '-'} ｜ 扫码SN：{it.scannedSn ?? '-'}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'RECALL': {
      const rc = state.orders.recallOrders.find(
        (r) => r.id === entry.docId || r.recallNo === entry.docNo,
      );
      if (!rc) return <EmptyState compact title="未找到包裹追回单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          {['INTERCEPTING', 'RECALL_IN_TRANSIT'].includes(rc.status) && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK', recallId: rc.id },
                    '追回包裹已回库质检完成',
                  )
                }
              >
                模拟包裹截回入库并质检
              </Button>
            </div>
          )}
          <SectionCard title="包裹拦截追回信息">
            <KvGrid
              cols={3}
              items={[
                {
                  label: '关联订单',
                  value: (
                    <DocLink
                      docNo={rc.orderNo}
                      docType="SALES_ORDER"
                      docId={rc.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                {
                  label: '关联售后单',
                  value: (
                    <DocLink
                      docNo={rc.afterSalesNo}
                      docType="AFTER_SALES"
                      docId={rc.afterSalesId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                {
                  label: '原履约单',
                  value: (
                    <DocLink
                      docNo={rc.fulfillmentNo}
                      docType="FULFILLMENT"
                      docId={rc.fulfillmentId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '承运商', value: rc.carrierCode },
                { label: '运单号', value: rc.waybillNo, mono: true },
                { label: '发起方', value: rc.initiator },
              ]}
            />
          </SectionCard>
          <SectionCard title="追回执行时间轴">
            <div className="space-y-2.5">
              {rc.timeline.map((t, i) => (
                <div key={i} className="flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-800">{t.action}</div>
                    <div className="text-slate-500">{t.detail}</div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                    {formatDateTime(t.time)}
                  </span>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'PACKAGE': {
      const pkg = state.orders.packages.find(
        (p) => p.id === entry.docId || p.waybillNo === entry.docNo,
      );
      if (!pkg) return <EmptyState compact title="未找到物流包裹" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          <SectionCard title="包裹基本信息">
            <KvGrid
              cols={2}
              items={[
                { label: '承运商', value: pkg.carrierCode },
                { label: '电子面单号', value: pkg.waybillNo, mono: true },
                {
                  label: '关联订单',
                  value: (
                    <DocLink
                      docNo={pkg.orderNo}
                      docType="SALES_ORDER"
                      docId={pkg.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                {
                  label: '关联发货单',
                  value: (
                    <DocLink
                      docNo={pkg.fulfillmentNo}
                      docType="FULFILLMENT"
                      docId={pkg.fulfillmentId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '预估运费', value: formatCents(pkg.estimatedFreightCents), mono: true },
                {
                  label: '实测重量',
                  value: formatWeightGrams(pkg.actualWeightGrams ?? 0),
                  mono: true,
                },
              ]}
            />
          </SectionCard>
          <SectionCard title="物流轨迹追踪">
            <div className="space-y-3 border-l-2 border-[#DCE8FF] pl-3.5">
              {pkg.traces.map((tr, i) => (
                <div key={i} className="relative text-xs">
                  <span className="absolute -left-[19px] top-1 size-2 rounded-full bg-[#1664FF] ring-2 ring-white" />
                  <div className="font-medium text-slate-800">{tr.description}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    <span>{tr.location}</span>
                    <span className="font-mono tabular-nums">{formatDateTime(tr.time)}</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'RAW_ORDER': {
      const raw = state.orders.rawOrders.find(
        (r) => r.id === entry.docId || r.rawNo === entry.docNo,
      );
      if (!raw) return <EmptyState compact title="未找到原始订单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          {raw.convertStatus !== 'CONVERTED' && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'INTEGRATION_RETRY_RAW_ORDER', rawOrderId: raw.id },
                    '已重新转换原始订单',
                  )
                }
              >
                <RefreshCw />
                重试转换为标准销售订单
              </Button>
            </div>
          )}
          <SectionCard title="原始平台订单概况">
            <KvGrid
              cols={2}
              items={[
                { label: '平台单号', value: raw.platformOrderNo, mono: true },
                { label: '平台 / 店铺', value: `${raw.platform} / ${raw.shopId}` },
                {
                  label: '买家 / 手机',
                  value: `${maskName(raw.buyerName, state.ops.settings.maskCustomerName)} (${raw.buyerPhoneMasked})`,
                },
                { label: '实付金额', value: formatCents(raw.paidAmountCents), mono: true },
                { label: '原始商品摘要', value: raw.rawSkuSummary },
                { label: '失败原因', value: raw.failReason ?? '-' },
              ]}
            />
          </SectionCard>
          <SectionCard title="原始 JSON 报文">
            <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-5 text-slate-100">
              {raw.rawPayloadJson}
            </pre>
          </SectionCard>
        </div>
      );
    }

    case 'STOCK_DOC': {
      const doc = state.inventory.stockDocuments.find(
        (d) => d.id === entry.docId || d.docNo === entry.docNo,
      );
      if (doc) {
        return (
          <div className="space-y-4">
            <SectionCard title="仓内作业单信息">
              <KvGrid
                cols={2}
                items={[
                  { label: '单据类型', value: doc.docType },
                  { label: '实体仓', value: doc.physicalWarehouseId },
                  { label: '来源逻辑仓', value: doc.fromLogicalWarehouseId ?? '-' },
                  { label: '目标逻辑仓', value: doc.toLogicalWarehouseId ?? '-' },
                  { label: '作业原因', value: doc.reasonText ?? doc.reasonCode ?? '-' },
                  { label: '操作人 / 时间', value: `${doc.operator} · ${formatDateTime(doc.createdAt)}` },
                ]}
              />
            </SectionCard>
            <SectionCard title="物料明细行">
              <div className="space-y-1.5">
                {doc.lines.map((l, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-medium text-slate-900">
                      {l.baseMaterialCode}
                    </span>
                    <span className="tabular-nums font-semibold">数量 {formatNumber(l.qty)}</span>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        );
      }
      const pr = state.supplyPromo.purchaseReturns.find(
        (r) => r.id === entry.docId || r.returnNo === entry.docNo,
      );
      if (pr) {
        return (
          <div className="space-y-4">
            <SectionCard title="采购退货出库单信息">
              <KvGrid
                cols={2}
                items={[
                  { label: '采退单号', value: pr.returnNo, mono: true },
                  { label: '关联原PO', value: pr.poNo, mono: true },
                  { label: '供应商', value: pr.supplierName },
                  { label: '退货仓 / 逻辑仓', value: `${pr.fromWarehouseId} / ${pr.fromLogicalWarehouseId}` },
                  { label: '退货总额', value: formatCents(pr.totalAmountCents), mono: true },
                  { label: '状态 / 时间', value: `${pr.status} · ${formatDateTime(pr.createdAt)}` },
                  { label: '退货原因', value: pr.reason },
                ]}
              />
            </SectionCard>
            <SectionCard title="采退物料明细">
              <div className="space-y-1.5">
                {pr.lines.map((l, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-medium text-slate-900">
                      {l.baseMaterialCode}
                      {l.batchNo ? ` (${l.batchNo})` : ''}
                    </span>
                    <span className="tabular-nums font-semibold">
                      退 {formatNumber(l.returnQty)} 件 · {formatCents(l.unitCostCents)}/件
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        );
      }
      const sr = state.orders.storeReturnOrders.find(
        (r) => r.id === entry.docId || r.docNo === entry.docNo,
      );
      if (sr) {
        return (
          <div className="space-y-4">
            <SectionCard title="门店退货/返仓单信息">
              <KvGrid
                cols={2}
                items={[
                  { label: '单据号', value: sr.docNo, mono: true },
                  { label: '单据类型', value: sr.docType },
                  { label: '门店实体仓', value: sr.storeWarehouseId },
                  { label: '目标中心仓', value: sr.targetCentralWarehouseId ?? '-' },
                  { label: '状态', value: sr.status },
                  { label: '操作人 / 时间', value: `${sr.operator} · ${formatDateTime(sr.createdAt)}` },
                ]}
              />
            </SectionCard>
            <SectionCard title="物料明细行">
              <div className="space-y-1.5">
                {sr.lines.map((l, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-medium text-slate-900">
                      {l.baseMaterialCode}
                    </span>
                    <span className="tabular-nums font-semibold">
                      总 {formatNumber(l.qty)}（良 {formatNumber(l.goodQty ?? l.qty)} / 次 {formatNumber(l.defectiveQty ?? 0)}）
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>
        );
      }
      return <EmptyState compact title="未找到仓内单据" description={entry.docNo} />;
    }

    case 'TRANSFER_ORDER': {
      const tr = state.allocation.transferOrders.find(
        (t) => t.id === entry.docId || t.transferNo === entry.docNo,
      );
      if (!tr) return <EmptyState compact title="未找到调拨单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
            {['CREATED', 'APPROVED'].includes(tr.status) && (
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify({ type: 'TRANSFER_SHIP_OUT', transferId: tr.id }, '调拨已出库')
                }
              >
                执行调拨出库（转在途）
              </Button>
            )}
            {tr.status === 'OUTBOUND_IN_TRANSIT' && (
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'TRANSFER_RECEIVE_IN', transferId: tr.id },
                    '调拨入库完成',
                  )
                }
              >
                确认目的仓收货入库
              </Button>
            )}
          </div>
          <SectionCard title="调拨单概况">
            <KvGrid
              cols={3}
              items={[
                { label: '来源', value: tr.source },
                { label: '调出仓', value: tr.fromWarehouseId },
                { label: '调入仓', value: tr.toWarehouseId },
                { label: '关联排车单', value: tr.dispatchNo ?? '-', mono: true },
                { label: '创建人', value: tr.operator },
                { label: '创建时间', value: formatDateTime(tr.createdAt), mono: true },
              ]}
            />
          </SectionCard>
          <SectionCard title="调拨物料明细">
            <div className="space-y-2">
              {tr.lines.map((l, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs tabular-nums"
                >
                  <div>
                    <span className="font-mono font-medium">{l.baseMaterialCode}</span>
                    {l.batchNo && (
                      <span className="ml-2 font-mono text-[11px] text-slate-400">{l.batchNo}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span>计划 {l.plannedQty}</span>
                    <span className="text-sky-600">已发 {l.shippedQty}</span>
                    <span className="text-emerald-600">已收 {l.receivedQty}</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'PURCHASE_ORDER': {
      const po = state.supplyPromo.purchaseOrders.find(
        (p) => p.id === entry.docId || p.poNo === entry.docNo,
      );
      if (!po) return <EmptyState compact title="未找到采购订单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
            {po.status === 'DRAFT' && (
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify({ type: 'PURCHASE_APPROVE_ORDER', poId: po.id }, '采购单已审核')
                }
              >
                审核并转在途
              </Button>
            )}
            {['APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(po.status) && (
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    { type: 'PURCHASE_RECEIVE_INBOUND', poId: po.id },
                    '采购入库并重算缺货单',
                  )
                }
              >
                模拟收货入库（解锁缺货单）
              </Button>
            )}
          </div>
          <SectionCard title="采购订单信息">
            <KvGrid
              cols={3}
              items={[
                { label: '供应商', value: po.supplierName },
                { label: '入库目标仓', value: po.targetWarehouseId },
                { label: '来源类型', value: po.source },
                { label: '采购总额', value: formatCents(po.totalAmountCents), mono: true },
                { label: '制单人', value: po.operator },
                { label: '创建时间', value: formatDateTime(po.createdAt), mono: true },
              ]}
            />
          </SectionCard>
          <SectionCard title="采购物料明细">
            <div className="space-y-2">
              {po.lines.map((l, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs tabular-nums"
                >
                  <div>
                    <span className="font-mono font-medium">{l.baseMaterialCode}</span>
                    <span className="ml-2 text-slate-500">{l.materialName}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span>
                      {l.receivedQty}/{l.orderQty} 件
                    </span>
                    <span className="font-medium">{formatCents(l.unitCostCents)}/件</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'RECEIVABLE_BILL': {
      const bill = state.finance.receivableBills.find(
        (b) => b.id === entry.docId || b.billNo === entry.docNo,
      );
      if (!bill) return <EmptyState compact title="未找到应收/应退单" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          <SectionCard title="应收/应退单据概况">
            <KvGrid
              cols={3}
              items={[
                {
                  label: '关联订单',
                  value: (
                    <DocLink
                      docNo={bill.orderNo}
                      docType="SALES_ORDER"
                      docId={bill.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '方向', value: bill.direction === 'AR' ? '应收单 (AR)' : '应退单 (AP)' },
                { label: '会计账期', value: bill.periodMonth, mono: true },
                { label: '货款金额', value: formatCents(bill.goodsAmountCents), mono: true },
                { label: '运费金额', value: formatCents(bill.freightAmountCents), mono: true },
                { label: '单据总额', value: formatCents(bill.totalAmountCents), mono: true },
                { label: '已核销额', value: formatCents(bill.reconciledAmountCents), mono: true },
                { label: '关账锁定', value: bill.closed ? '已关账锁定' : '开放账期' },
                { label: '创建时间', value: formatDateTime(bill.createdAt), mono: true },
              ]}
            />
          </SectionCard>
          <SectionCard title="SKU 费用分摊明细">
            <div className="space-y-2">
              {bill.skuDetails.map((s, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs tabular-nums"
                >
                  <div>
                    <span className="font-mono font-medium">{s.baseMaterialCode}</span>
                    <span className="ml-2 text-slate-500">×{s.qty}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span>应收 {formatCents(s.receivableCents)}</span>
                    <span className="text-slate-500">分摊费 {formatCents(s.apportionedFeeCents)}</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      );
    }

    case 'STATEMENT_BILL': {
      const st = state.finance.statementBills.find(
        (s) => s.id === entry.docId || s.statementNo === entry.docNo,
      );
      if (!st) return <EmptyState compact title="未找到平台流水" description={entry.docNo} />;
      return (
        <SectionCard title="平台实收/扣费流水详情">
          <KvGrid
            cols={2}
            items={[
              { label: '渠道资金账户', value: st.channelAccountName },
              { label: '平台单号', value: st.platformOrderNo, mono: true },
              { label: '费项分类', value: st.billCategory },
              {
                label: '金额',
                value: (
                  <span className={st.amountCents < 0 ? 'text-rose-600 font-semibold' : 'font-semibold'}>
                    {formatCents(st.amountCents, { showPlus: true })}
                  </span>
                ),
                mono: true,
              },
              { label: '结算时间', value: formatDateTime(st.settledAt), mono: true },
              { label: '备注', value: st.remark ?? '-' },
            ]}
          />
        </SectionCard>
      );
    }

    case 'RECONCILIATION': {
      const rec = state.finance.reconciliations.find(
        (r) => r.id === entry.docId || r.reconcileNo === entry.docNo,
      );
      if (!rec) return <EmptyState compact title="未找到核销记录" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          {rec.status === 'DIFF_PENDING' && !rec.closed && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
              <Button
                size="xs"
                variant="primary"
                onClick={() =>
                  dispatchAndNotify(
                    {
                      type: 'FINANCE_RESOLVE_DIFF',
                      reconciliationId: rec.id,
                      resolveNote: '财务已确认差异原因并手工调账平账',
                    },
                    '核销差异已手工平账',
                  )
                }
              >
                确认差异并手工调账核销
              </Button>
            </div>
          )}
          <SectionCard title="业财自动核销与差异归因">
            <KvGrid
              cols={3}
              items={[
                {
                  label: '关联销售订单',
                  value: (
                    <DocLink
                      docNo={rec.orderNo}
                      docType="SALES_ORDER"
                      docId={rec.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '账期', value: rec.periodMonth, mono: true },
                { label: '差异归因分类', value: rec.diffCategory ?? '无差异' },
                { label: '应收净额', value: formatCents(rec.expectedNetCents), mono: true },
                { label: '实收货款净额', value: formatCents(rec.actualGoodsNetCents), mono: true },
                {
                  label: '核销差异额',
                  value: (
                    <span className={rec.diffCents !== 0 ? 'font-semibold text-rose-600' : 'text-emerald-600'}>
                      {formatCents(rec.diffCents, { showPlus: true })}
                    </span>
                  ),
                  mono: true,
                },
                { label: '渠道扣费合计', value: formatCents(rec.totalFeeCents), mono: true },
                { label: '调账备注', value: rec.resolveNote ?? '-' },
                { label: '核销时间', value: formatDateTime(rec.reconciledAt), mono: true },
              ]}
            />
          </SectionCard>
        </div>
      );
    }

    case 'EINVOICE': {
      const inv = state.finance.invoices.find(
        (i) => i.id === entry.docId || i.docNo === entry.docNo || i.invoiceNo === entry.docNo,
      );
      if (!inv) return <EmptyState compact title="未找到数电发票" description={entry.docNo} />;
      return (
        <div className="space-y-4">
          {inv.invoiceType === 'BLUE' && inv.status === 'ISSUED_BLUE' && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <Button
                size="xs"
                variant="danger"
                onClick={() =>
                  dispatchAndNotify(
                    {
                      type: 'FINANCE_ISSUE_RED_INVOICE',
                      blueInvoiceId: inv.id,
                      reason: '抽屉人工发起数电红冲',
                    },
                    '数电红票已开具',
                  )
                }
              >
                发起数电红冲
              </Button>
            </div>
          )}
          <div className="rounded-xl border border-[#BFD5FF] bg-gradient-to-br from-[#EEF4FF]/50 via-white to-slate-50/60 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#DCE8FF] pb-2.5">
              <div>
                <div className="text-sm font-semibold text-[#1D2129]">
                  电子发票（{inv.invoiceCategory === 'SPECIAL_E' ? '增值税专用发票' : '普通发票'}）
                </div>
                <div className="font-mono text-xs tabular-nums text-slate-500">
                  发票号码：{inv.invoiceNo}
                </div>
              </div>
              <StatusPill tone={getStatusTone(inv.status)} dot>
                {inv.invoiceType === 'BLUE' ? '蓝字发票' : '红字发票'} · {inv.status}
              </StatusPill>
            </div>
            <KvGrid
              cols={2}
              items={[
                { label: '购方抬头', value: inv.buyerTitle },
                { label: '购方税号', value: inv.buyerTaxNo ?? '个人免填', mono: true },
                { label: '销方名称', value: inv.sellerName },
                { label: '销方税号', value: inv.sellerTaxNo, mono: true },
                {
                  label: '关联订单',
                  value: (
                    <DocLink
                      docNo={inv.orderNo}
                      docType="SALES_ORDER"
                      docId={inv.orderId}
                      onOpen={onOpenLinkedDoc}
                    />
                  ),
                },
                { label: '适用税率', value: formatBasisPoints(inv.taxRateBP, 0), mono: true },
                { label: '不含税金额', value: formatCents(inv.amountExclTaxCents), mono: true },
                { label: '税额', value: formatCents(inv.taxAmountCents), mono: true },
                {
                  label: '价税合计',
                  value: (
                    <span className="font-semibold text-slate-900">
                      {formatCents(inv.totalAmountCents)}
                    </span>
                  ),
                  mono: true,
                },
                { label: '开票时间', value: formatDateTime(inv.issuedAt), mono: true },
              ]}
            />
          </div>
        </div>
      );
    }

    case 'SN_ITEM': {
      const sn = state.inventory.snItems.find(
        (s) => s.snCode === entry.docId || s.snCode === entry.docNo,
      );
      if (!sn) return <EmptyState compact title="未找到 SN 唯一码" description={entry.docNo} />;
      const events = state.inventory.snLedgers.filter((e) => e.snCode === sn.snCode);
      const boundOrder = sn.boundOrderId
        ? state.orders.salesOrders.find((o) => o.id === sn.boundOrderId)
        : undefined;
      return (
        <div className="space-y-4">
          <SectionCard title="SN 唯一码档案（L0 序列号级）">
            <KvGrid
              cols={2}
              items={[
                { label: 'SN 唯一码', value: sn.snCode, mono: true },
                { label: '基础物料', value: sn.baseMaterialCode, mono: true },
                { label: '实体仓 / 逻辑仓', value: `${sn.physicalWarehouseId} / ${sn.logicalWarehouseId}` },
                { label: 'L0 货位 / 批次', value: `${sn.binLocation ?? '-'} / ${sn.batchNo ?? '-'}`, mono: true },
                {
                  label: '绑定销售订单',
                  value: boundOrder ? (
                    <DocLink
                      docNo={boundOrder.orderNo}
                      docType="SALES_ORDER"
                      docId={boundOrder.id}
                      onOpen={onOpenLinkedDoc}
                    />
                  ) : (
                    '-'
                  ),
                },
                { label: '流转次数', value: `${sn.circulateCount} 次`, mono: true },
                { label: '入库时间', value: formatDateTime(sn.inboundAt), mono: true },
                { label: '出库时间', value: formatDateTime(sn.outboundAt), mono: true },
              ]}
            />
          </SectionCard>
          <SectionCard title={`SN 生命周期流水 (${events.length})`}>
            {events.length === 0 ? (
              <p className="text-xs text-slate-400">暂无额外异动流水</p>
            ) : (
              <div className="space-y-2">
                {events.map((ev) => (
                  <div key={ev.id} className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-800">
                        {ev.fromStatus} → {ev.toStatus}
                      </div>
                      <div className="text-slate-500">{ev.note}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {formatDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      );
    }

    case 'ALLOCATION_PLAN': {
      const vp = state.allocation.vehiclePlans.find(
        (v) => v.id === entry.docId || v.dispatchNo === entry.docNo,
      );
      if (vp) {
        return (
          <div className="space-y-4">
            {vp.validationResult.passed && vp.status !== 'DISPATCHED' && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() =>
                    dispatchAndNotify(
                      { type: 'ALLOCATION_DISPATCH_TO_TRANSFER', vehiclePlanId: vp.id },
                      '已落单生成仓间调拨单',
                    )
                  }
                >
                  三方校验通过 · 下发生成调拨单
                </Button>
              </div>
            )}
            <SectionCard title="排车三方容量校验">
              <KvGrid
                cols={3}
                items={[
                  { label: '调出仓 → 调入仓', value: `${vp.fromWarehouseId} → ${vp.toWarehouseId}` },
                  { label: '发运日期 / 车型', value: `${vp.shipDate} · ${vp.vehicleType}`, mono: true },
                  {
                    label: '总托数 / 装载率',
                    value: `${vp.totalPallets} / ${vp.vehicleMaxPallets} 托 (${vp.palletLoadRatePercent}%)`,
                    mono: true,
                  },
                  {
                    label: '总重量 / 核载',
                    value: `${vp.totalWeightKg} / ${vp.vehicleMaxWeightKg} kg`,
                    mono: true,
                  },
                  {
                    label: '主仓当日托数占用',
                    value: `${vp.validationResult.warehouseDailyUsedPallets} / ${vp.validationResult.warehouseDailyCapPallets} 托`,
                    mono: true,
                  },
                  {
                    label: '关联调拨单',
                    value: vp.transferOrderId ? (
                      <DocLink
                        docNo={
                          state.allocation.transferOrders.find((t) => t.id === vp.transferOrderId)
                            ?.transferNo ?? vp.transferOrderId
                        }
                        docType="TRANSFER_ORDER"
                        docId={vp.transferOrderId}
                        onOpen={onOpenLinkedDoc}
                      />
                    ) : (
                      '-'
                    ),
                  },
                ]}
              />
              {vp.validationResult.alerts.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  {vp.validationResult.alerts.map((al, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
                    >
                      <ShieldAlert className="size-3.5 shrink-0" />
                      <span>{al.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        );
      }
      const bp = state.allocation.batchPlans.find(
        (b) => b.id === entry.docId || b.planNo === entry.docNo,
      );
      if (!bp) {
        return <EmptyState compact title="未找到调拨或排车计划" description={entry.docNo} />;
      }
      return (
        <SectionCard title="总量与 FEFO 批次调拨计划">
          <KvGrid
            cols={3}
            items={[
              { label: '月份 / 物料', value: `${bp.month} · ${bp.baseMaterialCode}`, mono: true },
              { label: '调出中心仓', value: bp.fromWarehouseId },
              { label: '供需四场景', value: bp.scenario },
              { label: '可调拨库存', value: formatNumber(bp.allocatableStockQty), mono: true },
              { label: '门店总需求', value: formatNumber(bp.totalDemandQty), mono: true },
              { label: '供需比', value: `${(bp.supplyDemandRatio * 100).toFixed(1)}%`, mono: true },
            ]}
          />
        </SectionCard>
      );
    }

    case 'STRATEGY_RULE': {
      const rule = state.strategies.find(
        (r) => r.id === entry.docId || r.code === entry.docNo,
      );
      if (!rule) return <EmptyState compact title="未找到策略规则" description={entry.docNo} />;
      const targetRoute = STRATEGY_CATEGORY_ROUTES[rule.category];
      return (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <Switch
                size="sm"
                checked={rule.enabled}
                onCheckedChange={(checked) =>
                  dispatchAndNotify(
                    { type: 'STRATEGY_TOGGLE', ruleId: rule.id, enabled: checked },
                    checked ? '策略已实时启用' : '策略已实时停用',
                  )
                }
              />
              <span className="text-xs font-medium text-slate-700">
                {rule.enabled ? '当前启用（实时驱动模拟器跑单）' : '当前已停用'}
              </span>
            </div>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                onCloseAll();
                onNavigate(targetRoute);
              }}
            >
              <Sliders />
              <span>打开策略编排器</span>
              <ExternalLink className="size-3" />
            </Button>
          </div>

          <SectionCard title="策略规则元数据">
            <KvGrid
              cols={2}
              items={[
                { label: '规则编码', value: rule.code, mono: true },
                { label: '所属策略类', value: rule.category },
                { label: '优先级 / 版本', value: `#${rule.priority} · v${rule.version}`, mono: true },
                { label: '累计命中次数', value: `${rule.hitCount} 次`, mono: true },
                { label: '规则说明', value: rule.description },
                { label: '最近更新', value: formatDateTime(rule.updatedAt), mono: true },
              ]}
            />
          </SectionCard>

          <SectionCard title={`IF 条件表达式 (${rule.conditionGroup.logic})`}>
            {rule.conditionGroup.conditions.length === 0 ? (
              <p className="text-xs text-slate-500">无附加条件（全量命中）</p>
            ) : (
              <div className="space-y-1.5">
                {rule.conditionGroup.conditions.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center gap-2 rounded-md border border-slate-200/70 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                  >
                    <span className="font-semibold text-[#1664FF]">{c.field}</span>
                    <span className="text-slate-400">{c.operator}</span>
                    <span className="text-slate-800">{JSON.stringify(c.value)}</span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard title="THEN 执行动作载荷">
            <pre className="max-h-60 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-5 text-slate-100">
              {JSON.stringify(rule.action, null, 2)}
            </pre>
          </SectionCard>
        </div>
      );
    }

    default:
      return (
        <EmptyState
          compact
          icon={<Package />}
          title="暂未匹配单据面板"
          description={`${entry.docType} · ${entry.docNo}`}
        />
      );
  }
}

// ==================== 全局抽屉分发宿主 ====================

export function DocumentDrawerHost() {
  const hasActiveDrawer = useUiStore((s) => s.drawerStack.length > 0);
  // 抽屉未打开时不订阅 OMS 业务 Store，避免任何后台状态变更引发无意义的宿主重渲染
  if (!hasActiveDrawer) return null;
  return <DocumentDrawerHostActive />;
}

function DocumentDrawerHostActive() {
  const navigate = useNavigate();
  const drawerStack = useUiStore((s) => s.drawerStack);
  const popDrawer = useUiStore((s) => s.popDrawer);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const jumpToDrawerIndex = useUiStore((s) => s.jumpToDrawerIndex);
  const clearDrawerStack = useUiStore((s) => s.clearDrawerStack);
  const pushToast = useUiStore((s) => s.pushToast);

  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const activeEntry = drawerStack[drawerStack.length - 1];
  const open = Boolean(activeEntry);

  const dispatchAndNotify = (action: OmsAction, successTitle?: string): ActionResult => {
    const res = store.dispatch(action);
    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? successTitle ?? '操作执行成功' : '操作被规则拦截',
      description: res.message,
      actionDoc: res.primaryDoc,
      actionLabel: res.primaryDoc ? '联查新单据' : undefined,
    });
    return res;
  };

  const handleOpenLinkedDoc = (doc: DocumentRef) => {
    pushDrawer({
      docType: doc.docType,
      docId: doc.docId,
      docNo: doc.docNo,
      label: doc.label,
    });
  };

  const handleInspectRule = (ruleId: string, category: StrategyCategory) => {
    clearDrawerStack();
    const baseRoute = STRATEGY_CATEGORY_ROUTES[category] ?? '/strategy/order-audit';
    const params = new URLSearchParams();
    if (ruleId) {
      params.set('ruleId', ruleId);
    }
    if (category === 'HOLD_RULE') {
      params.set('tab', 'HOLD_RULE');
    } else if (category === 'INVOICE_DELAY') {
      params.set('tab', 'INVOICE_DELAY');
    }
    const qs = params.toString();
    navigate(qs ? `${baseRoute}?${qs}` : baseRoute);
  };

  if (!activeEntry) return null;

  // 解析实时状态文案供顶栏 StatusPill 展示
  const liveStatusText = (() => {
    switch (activeEntry.docType) {
      case 'SALES_ORDER':
        return omsState.orders.salesOrders.find(
          (o) => o.id === activeEntry.docId || o.orderNo === activeEntry.docNo,
        )?.status;
      case 'FULFILLMENT':
        return omsState.orders.fulfillments.find(
          (f) => f.id === activeEntry.docId || f.fulfillmentNo === activeEntry.docNo,
        )?.status;
      case 'AFTER_SALES':
        return omsState.orders.afterSales.find(
          (a) => a.id === activeEntry.docId || a.afterSalesNo === activeEntry.docNo,
        )?.status;
      case 'RETURN_QC':
        return omsState.orders.returnQcRecords.find(
          (q) => q.id === activeEntry.docId || q.qcNo === activeEntry.docNo,
        )?.result;
      case 'RECALL':
        return omsState.orders.recallOrders.find(
          (r) => r.id === activeEntry.docId || r.recallNo === activeEntry.docNo,
        )?.status;
      case 'PACKAGE':
        return omsState.orders.packages.find(
          (p) => p.id === activeEntry.docId || p.waybillNo === activeEntry.docNo,
        )?.status;
      case 'TRANSFER_ORDER':
        return omsState.allocation.transferOrders.find(
          (t) => t.id === activeEntry.docId || t.transferNo === activeEntry.docNo,
        )?.status;
      case 'PURCHASE_ORDER':
        return omsState.supplyPromo.purchaseOrders.find(
          (p) => p.id === activeEntry.docId || p.poNo === activeEntry.docNo,
        )?.status;
      case 'RECONCILIATION':
        return omsState.finance.reconciliations.find(
          (r) => r.id === activeEntry.docId || r.reconcileNo === activeEntry.docNo,
        )?.status;
      case 'EINVOICE':
        return omsState.finance.invoices.find(
          (i) => i.id === activeEntry.docId || i.docNo === activeEntry.docNo,
        )?.status;
      case 'SN_ITEM':
        return omsState.inventory.snItems.find(
          (s) => s.snCode === activeEntry.docId || s.snCode === activeEntry.docNo,
        )?.status;
      case 'STRATEGY_RULE': {
        const rule = omsState.strategies.find(
          (r) => r.id === activeEntry.docId || r.code === activeEntry.docNo,
        );
        return rule ? (rule.enabled ? 'ACTIVE' : 'DISABLED') : undefined;
      }
      default:
        return undefined;
    }
  })();

  const breadcrumbs: DrawerBreadcrumbItem[] = drawerStack.map((item, idx) => ({
    id: `${item.docType}-${item.docId}-${idx}`,
    label: item.label ?? DOC_TYPE_LABELS[item.docType],
    docNo: item.docNo,
    onClick: idx < drawerStack.length - 1 ? () => jumpToDrawerIndex(idx) : undefined,
  }));

  const CustomPanel = customDrawerPanels.get(activeEntry.docType);
  const panelProps: DrawerPanelComponentProps = {
    entry: activeEntry,
    state: omsState,
    dispatchAndNotify,
    onOpenLinkedDoc: handleOpenLinkedDoc,
    onInspectRule: handleInspectRule,
    onNavigate: (path) => navigate(path),
    onCloseAll: clearDrawerStack,
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) clearDrawerStack();
      }}
      size={MD_DOC_TYPES.has(activeEntry.docType) ? 'md' : 'lg'}
      title={activeEntry.label ?? DOC_TYPE_LABELS[activeEntry.docType]}
      docNo={activeEntry.docNo}
      status={
        liveStatusText ? (
          <StatusPill tone={getStatusTone(liveStatusText)} dot size="sm">
            {DOC_STATUS_LABEL_MAP[liveStatusText] ?? liveStatusText}
          </StatusPill>
        ) : undefined
      }
      breadcrumbs={breadcrumbs}
      onBack={drawerStack.length > 1 ? popDrawer : undefined}
    >
      {CustomPanel ? (
        <CustomPanel key={`${activeEntry.docType}:${activeEntry.docId}`} {...panelProps} />
      ) : activeEntry.docType === 'SALES_ORDER' ? (
        <SalesOrderPanel key={`${activeEntry.docType}:${activeEntry.docId}`} {...panelProps} />
      ) : activeEntry.docType === 'FULFILLMENT' ? (
        <FulfillmentPanel key={`${activeEntry.docType}:${activeEntry.docId}`} {...panelProps} />
      ) : activeEntry.docType === 'AFTER_SALES' ? (
        <AfterSalesPanel key={`${activeEntry.docType}:${activeEntry.docId}`} {...panelProps} />
      ) : (
        <GenericDocPanel key={`${activeEntry.docType}:${activeEntry.docId}`} {...panelProps} />
      )}
    </DetailDrawer>
  );
}
