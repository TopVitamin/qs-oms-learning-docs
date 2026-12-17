import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Building2,
  Plus,
  Send,
  Truck,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  type BulkActionItem,
} from '@/components/oms';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  formatCents,
  formatDateTime,
  formatNumber,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { FulfillmentOrder, SalesOrder } from '@/types';
import {
  commitOrderMetadataPatch,
  FULFILLMENT_STATUS_META,
  ORDER_STATUS_META,
  OrderItemsSummary,
  useOrderDispatch,
} from './shared';

const SETTLEMENT_LABELS: Record<string, string> = {
  PREPAID: '预付款核销',
  MONTHLY_30: '月结30天',
  MONTHLY_60: '月结60天',
};

export function DistributionOrdersPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const partners = useOmsStore((s) => s.master.partners);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  const [activeTab, setActiveTab] = useState<'MAIN' | 'FULFILLMENT'>('MAIN');
  const [mainSearch, setMainSearch] = useState('');
  const [foSearch, setFoSearch] = useState('');

  // 确认/审核指定仓与物流弹窗
  const [routeTarget, setRouteTarget] = useState<SalesOrder | null>(null);
  const [routeWhId, setRouteWhId] = useState<string>('WH-EC-SH');
  const [routeCarrier, setRouteCarrier] = useState<string>('SF');

  // 新建经销商代发单弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    dealerId: 'PART-DLR-01',
    contractNo: 'CON-2026-D008',
    skuCode: 'SP-GAN-140W',
    qty: 5,
    receiverName: '范晓东（杭州数智互联代发）',
    buyerPhone: '18657109105',
    province: '浙江省',
    city: '杭州市',
    district: '滨江区',
    address: '浙江省杭州市滨江区江南大道3850号创新大厦12楼',
    remark: '经销商一件代发，随箱不附零售价签',
  });

  const dealers = useMemo(
    () => partners.filter((p) => p.partnerType === 'DEALER'),
    [partners],
  );
  const centralWarehouses = useMemo(
    () => physicalWarehouses.filter((w) => w.type !== 'STORE_WAREHOUSE'),
    [physicalWarehouses],
  );
  const whMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((w) => [w.id, w])),
    [logicalWarehouses],
  );
  const carrierMap = useMemo(() => new Map(carriers.map((c) => [c.code, c])), [carriers]);

  // 1. 分销主订单集合
  const distributionOrders = useMemo(
    () =>
      salesOrders.filter(
        (o) =>
          o.orderType === 'DEALER_DROP' ||
          o.platform === 'B2B_DEALER' ||
          o.shopId === 'SHOP-B2B-01',
      ),
    [salesOrders],
  );
  const distOrderMap = useMemo(
    () => new Map(distributionOrders.map((o) => [o.id, o])),
    [distributionOrders],
  );

  // 2. 分销履约单集合
  const distributionFulfillments = useMemo(
    () =>
      fulfillments.filter(
        (f) => f.shopId === 'SHOP-B2B-01' || distOrderMap.has(f.orderId),
      ),
    [fulfillments, distOrderMap],
  );

  const filteredMainOrders = useMemo(() => {
    const q = mainSearch.trim().toLowerCase();
    if (!q) return distributionOrders;
    return distributionOrders.filter((o) =>
      [
        o.orderNo,
        o.platformOrderNo,
        o.dealerContractNo ?? '',
        o.receiverName,
        o.buyerName,
        ...o.items.map((i) => `${i.baseMaterialCode} ${i.materialName}`),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [distributionOrders, mainSearch]);

  const filteredFulfillments = useMemo(() => {
    const q = foSearch.trim().toLowerCase();
    if (!q) return distributionFulfillments;
    return distributionFulfillments.filter((f) => {
      const parent = distOrderMap.get(f.orderId);
      return [
        f.fulfillmentNo,
        f.orderNo,
        f.waybillNo ?? '',
        parent?.dealerContractNo ?? '',
        whMap.get(f.physicalWarehouseId)?.name ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [distributionFulfillments, foSearch, distOrderMap, whMap]);

  // 解析每笔分销单对应的经销商档案
  const matchDealerForOrder = (order: SalesOrder) => {
    return (
      dealers.find(
        (d) =>
          order.receiverName.includes(d.shortName) ||
          order.receiverAddress.includes(d.city) ||
          order.sellerRemark.includes(d.shortName),
      ) ?? dealers[0]
    );
  };

  // 确认分销单并指定仓路由下发WMS
  const handleConfirmRouteAndDispatch = () => {
    if (!routeTarget) return;

    // 针对已审核待寻仓（AUDITED / PENDING_ROUTING），先经由反审重置到 PENDING_AUDIT，再统一审核寻仓并指定仓物流
    if (routeTarget.status === 'AUDITED' || routeTarget.status === 'PENDING_ROUTING') {
      const rev = runAction(
        {
          type: 'ORDER_REVERSE_AUDIT',
          orderId: routeTarget.id,
          reason: '分销单确认指定仓重寻仓',
          operator: 'B2B分销主管',
        },
        { silent: true },
      );
      if (!rev.ok) {
        pushToast({ tone: 'error', title: '确认分销单失败', description: rev.message });
        return;
      }
    } else if (routeTarget.status === 'HOLD') {
      const rel = runAction(
        { type: 'ORDER_RELEASE_HOLD', orderId: routeTarget.id, operator: 'B2B分销主管' },
        { silent: true },
      );
      if (!rel.ok) {
        pushToast({ tone: 'error', title: '释放分销单Hold失败', description: rel.message });
        return;
      }
    }

    const latestOrder = useOmsStore
      .getState()
      .orders.salesOrders.find((o) => o.id === routeTarget.id);

    if (latestOrder && (latestOrder.status === 'PENDING_AUDIT' || latestOrder.status === 'REAUDIT')) {
      const approveRes = runAction(
        {
          type: 'ORDER_AUDIT_APPROVE',
          orderId: routeTarget.id,
          operator: 'B2B分销主管',
        },
        { silent: true },
      );
      if (!approveRes.ok) {
        pushToast({ tone: 'error', title: '分销单审核寻仓失败', description: approveRes.message });
        return;
      }
    }

    // 指定目标仓与物流承运商
    const changeRes = runAction(
      {
        type: 'ORDER_CHANGE_WAREHOUSE_CARRIER',
        orderId: routeTarget.id,
        physicalWarehouseId: routeWhId,
        carrierCode: routeCarrier,
        operator: 'B2B分销主管',
      },
      { successTitle: '分销单已确认并指定发货仓与承运商' },
    );

    if (changeRes.ok) {
      // 若生成的履约单为 CREATED，立即下发 WMS
      const createdFos = useOmsStore
        .getState()
        .orders.fulfillments.filter(
          (f) => f.orderId === routeTarget.id && f.status === 'CREATED',
        );
      for (const fo of createdFos) {
        runAction(
          { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: fo.id, operator: 'B2B分销主管' },
          { silent: true },
        );
      }
      setRouteTarget(null);
    }
  };

  // 新建经销商代发单
  const handleCreateDealerOrder = () => {
    const dealer = dealers.find((d) => d.id === createForm.dealerId);
    const res = runAction<{ order: SalesOrder }>(
      {
        type: 'CREATE_MANUAL_ORDER',
        payload: {
          shopId: 'SHOP-B2B-01',
          buyerName: dealer?.contactName ?? '经销商采购',
          buyerPhone: createForm.buyerPhone.trim(),
          receiverName: createForm.receiverName.trim(),
          receiverProvince: createForm.province.trim(),
          receiverCity: createForm.city.trim(),
          receiverDistrict: createForm.district.trim(),
          receiverAddress: createForm.address.trim(),
          buyerRemark: createForm.remark.trim(),
          items: [{ salesProductSkuCode: createForm.skuCode, qty: Math.max(1, createForm.qty) }],
        },
        operator: 'B2B分销专员',
      },
      { successTitle: '分销代发单已创建' },
    );

    if (res.ok && res.data?.order) {
      const createdId = res.data.order.id;
      commitOrderMetadataPatch((draft) => {
        const target = draft.orders.salesOrders.find((o) => o.id === createdId);
        if (target) {
          target.orderType = 'DEALER_DROP';
          target.dealerContractNo = createForm.contractNo.trim() || 'CON-2026-D008';
          target.sellerRemark = `经销商：${dealer?.name ?? '合作经销商'}；合同号 ${target.dealerContractNo}`;
        }
        return { ok: true, message: 'ok' };
      }, 'B2B分销专员');
      setCreateOpen(false);
    }
  };

  // ==================== Tab 1 列定义：分销主单 ====================

  const mainColumns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '分销主单号 / 平台单号',
        size: 205,
        meta: { headerLabel: '分销主单号', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                {ord.platformOrderNo}
              </div>
            </div>
          );
        },
      },
      {
        id: 'dealerAndContract',
        header: '合作经销商 / 合同号',
        size: 235,
        meta: { headerLabel: '经销商与合同号' },
        cell: ({ row }) => {
          const ord = row.original;
          const dealer = matchDealerForOrder(ord);
          return (
            <div className="space-y-1 min-w-0 max-w-[225px]">
              <div className="truncate text-xs font-semibold text-slate-800">
                {dealer?.name ?? '强盛授权经销商'}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill tone="info" size="sm">
                  {ord.dealerContractNo ?? 'CON-2026-B2B'}
                </StatusPill>
                {dealer && (
                  <span className="text-[11.5px] text-slate-500">
                    {SETTLEMENT_LABELS[dealer.settlementTerms] ?? dealer.settlementTerms}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '订单状态',
        size: 120,
        meta: { headerLabel: '订单状态' },
        cell: ({ row }) => {
          const meta = ORDER_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'items',
        header: '代发商品明细',
        size: 235,
        meta: { headerLabel: '商品明细' },
        cell: ({ row }) => <OrderItemsSummary order={row.original} />,
      },
      {
        id: 'qtyProgress',
        header: '销售 / 确认 / 已发数',
        size: 150,
        meta: { headerLabel: '销售确认发货数', numeric: true, align: 'right' },
        cell: ({ row }) => {
          const ord = row.original;
          const total = ord.items.reduce((s, i) => s + i.qty, 0);
          const confirmed = ['PENDING_AUDIT', 'HOLD', 'CANCELLED'].includes(ord.status) ? 0 : total;
          const shipped = ord.items.reduce((s, i) => s + i.shippedQty, 0);
          return (
            <div className="text-right font-mono text-xs tabular-nums">
              <span className="font-semibold text-slate-900">{formatNumber(total)}</span>
              <span className="mx-1 text-slate-300">/</span>
              <span className="text-[#1664FF]">{formatNumber(confirmed)}</span>
              <span className="mx-1 text-slate-300">/</span>
              <span className="text-[#1D2129]">{formatNumber(shipped)}</span>
            </div>
          );
        },
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '合同成交总额',
        size: 132,
        meta: { headerLabel: '成交总额', numeric: true, align: 'right' },
        cell: ({ row }) => (
          <TableMoneyCell
            cents={row.original.paidAmountCents}
            sub={
              row.original.discountTotalCents > 0
                ? `折让 -${formatCents(row.original.discountTotalCents)}`
                : undefined
            }
          />
        ),
      },
      {
        id: 'linkedFos',
        header: '关联分销履约单',
        size: 165,
        meta: { headerLabel: '分销履约单' },
        cell: ({ row }) => {
          const fos = fulfillments.filter(
            (f) => f.orderId === row.original.id && f.status !== 'CANCELLED',
          );
          if (fos.length === 0) {
            return <span className="text-xs text-slate-400">待确认生履约单</span>;
          }
          return (
            <div className="flex flex-col gap-1">
              {fos.map((f) => (
                <DocLink
                  key={f.id}
                  docNo={f.fulfillmentNo}
                  docType="FULFILLMENT"
                  docId={f.id}
                  size="xs"
                />
              ))}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        size: 205,
        meta: { headerLabel: '操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const ord = row.original;
          const canConfirm = [
            'PENDING_AUDIT',
            'HOLD',
            'AUDITED',
            'PENDING_ROUTING',
            'ROUTED',
          ].includes(ord.status);
          const canCancel = !['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(ord.status);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'confirm',
                  label: '确认指定仓',
                  tone: 'primary',
                  hidden: !canConfirm,
                  onClick: () => {
                    setRouteTarget(ord);
                    setRouteWhId('WH-EC-SH');
                    setRouteCarrier(ord.specifiedCarrierCode || 'SF');
                  },
                },
                {
                  key: 'cancel',
                  label: '撤销',
                  tone: 'danger',
                  hidden: !canCancel,
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_CANCEL',
                        orderId: ord.id,
                        reason: 'B2B分销单撤销并释放预占库存',
                        operator: 'B2B分销主管',
                      },
                      { successTitle: '分销单已撤销并释库' },
                    ),
                },
              ]}
            />
          );
        },
      },
    ],
    [dealers, fulfillments, runAction],
  );

  const mainBulkActions = useMemo<BulkActionItem<SalesOrder>[]>(
    () => [
      {
        key: 'bulk-dist-cancel',
        label: '批量撤销分销单',
        icon: <XCircle />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_CANCEL', orderId: r.id, reason: '批量撤销分销单' },
            })),
            '批量撤销分销单',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // ==================== Tab 2 列定义：分销履约单 ====================

  const foColumns = useMemo<ColumnDef<FulfillmentOrder, unknown>[]>(
    () => [
      {
        id: 'fulfillmentNo',
        accessorKey: 'fulfillmentNo',
        header: '分销履约单 / 主单',
        size: 205,
        meta: { headerLabel: '分销履约单', mono: true },
        cell: ({ row }) => {
          const fo = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={fo.fulfillmentNo} docType="FULFILLMENT" docId={fo.id} />
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <span>主单</span>
                <DocLink
                  docNo={fo.orderNo}
                  docType="SALES_ORDER"
                  docId={fo.orderId}
                  size="xs"
                />
              </div>
            </div>
          );
        },
      },
      {
        id: 'contract',
        header: '经销商合同号',
        size: 155,
        meta: { headerLabel: '合同号', mono: true },
        cell: ({ row }) => {
          const parent = distOrderMap.get(row.original.orderId);
          return (
            <StatusPill tone="info" size="sm">
              {parent?.dealerContractNo ?? 'CON-2026-B2B'}
            </StatusPill>
          );
        },
      },
      {
        id: 'warehouse',
        header: '发货实体仓 / 逻辑仓',
        size: 210,
        meta: { headerLabel: '发货仓' },
        cell: ({ row }) => {
          const fo = row.original;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {whMap.get(fo.physicalWarehouseId)?.name ?? fo.physicalWarehouseId}
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                {lwMap.get(fo.logicalWarehouseId)?.name ?? fo.logicalWarehouseId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'carrier',
        header: '承运商 / 运单号',
        size: 185,
        meta: { headerLabel: '物流与运单' },
        cell: ({ row }) => {
          const fo = row.original;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {carrierMap.get(fo.carrierCode)?.name ?? fo.carrierCode}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                {fo.waybillNo ?? '待WMS称重回传运单'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '履约状态',
        size: 135,
        meta: { headerLabel: '履约状态' },
        cell: ({ row }) => {
          const meta = FULFILLMENT_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'qty',
        header: '发货件数',
        size: 90,
        meta: { headerLabel: '件数', numeric: true, align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-800">
            {formatNumber(row.original.items.reduce((s, i) => s + i.qty, 0))}
          </span>
        ),
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '创建时间',
        size: 140,
        meta: { headerLabel: '创建时间', mono: true },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '履约执行',
        enableSorting: false,
        size: 245,
        meta: { headerLabel: '履约执行', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const fo = row.original;
          const parent = distOrderMap.get(fo.orderId);
          const canEditWarehouse =
            Boolean(parent) && ['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING'].includes(fo.status);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'dispatch-wms',
                  label: '下发WMS',
                  tone: 'primary',
                  hidden: fo.status !== 'CREATED',
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_DISPATCH_WMS',
                        fulfillmentId: fo.id,
                        operator: 'B2B分销主管',
                      },
                      { successTitle: '分销履约单已下发WMS' },
                    ),
                },
                {
                  key: 'wms-outbound',
                  label: '模拟出库',
                  tone: 'primary',
                  hidden: !['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED'].includes(fo.status),
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_WMS_OUTBOUND',
                        fulfillmentId: fo.id,
                        operator: 'WMS回传模拟',
                      },
                      { successTitle: '分销履约单已出库并生成AR应收单' },
                    ),
                },
                {
                  key: 'reroute',
                  label: '改仓',
                  hidden: !canEditWarehouse,
                  onClick: () => {
                    if (!parent) return;
                    setRouteTarget(parent);
                    setRouteWhId(fo.physicalWarehouseId);
                    setRouteCarrier(fo.carrierCode);
                  },
                },
                {
                  key: 'reverse-audit',
                  label: '反审撤回',
                  hidden: !canEditWarehouse,
                  onClick: () => {
                    if (!parent) return;
                    runAction(
                      {
                        type: 'ORDER_REVERSE_AUDIT',
                        orderId: parent.id,
                        reason: '分销履约单反审核撤回',
                        operator: 'B2B分销主管',
                      },
                      { successTitle: '已反审核撤回分销履约单' },
                    );
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [distOrderMap, whMap, lwMap, carrierMap, runAction],
  );

  const foBulkActions = useMemo<BulkActionItem<FulfillmentOrder>[]>(
    () => [
      {
        key: 'bulk-fo-wms',
        label: '批量下发WMS',
        icon: <Send />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: r.id },
            })),
            '批量下发分销履约单至WMS',
          );
          clear();
        },
      },
      {
        key: 'bulk-fo-ship',
        label: '批量模拟WMS出库',
        icon: <Truck />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: { type: 'FULFILLMENT_WMS_OUTBOUND', fulfillmentId: r.id },
            })),
            '批量模拟分销单出库',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="分销与经销商订单"
        actions={
          <Button size="sm" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus />
            新建经销商代发单
          </Button>
        }
      />

      {/* 2 Tab 工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'MAIN' | 'FULFILLMENT')}>
          <TabsList variant="underline">
            <TabsTrigger
              value="MAIN"
              icon={<Building2 />}
              badge={distributionOrders.length}
              badgeTone="info"
            >
              分销主单（经销商与合同号）
            </TabsTrigger>
            <TabsTrigger
              value="FULFILLMENT"
              icon={<Truck />}
              badge={distributionFulfillments.length}
              badgeTone="special"
            >
              分销履约单（指定仓与WMS下发）
            </TabsTrigger>
          </TabsList>

          <TabsContent value="MAIN" className="mt-4">
            <ProTable
              tableId="orders-distribution-main"
              data={filteredMainOrders}
              columns={mainColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索分销主单号、合同号、经销商或代发收件人..."
              searchValue={mainSearch}
              onSearchChange={setMainSearch}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={mainBulkActions}
              enableCsvExport
              csvFileName="强盛科技_分销与经销商主订单"
              onRowClick={(ord) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: ord.id,
                  docNo: ord.orderNo,
                  label: '分销主订单',
                })
              }
              emptyTitle="暂无分销与经销商订单"
              emptyDescription="点击右上角「新建经销商代发单」即可创建新合同代发单。"
            />
          </TabsContent>

          <TabsContent value="FULFILLMENT" className="mt-4">
            <ProTable
              tableId="orders-distribution-fulfillments"
              data={filteredFulfillments}
              columns={foColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索履约单号、主单号、合同号、发货仓或运单号..."
              searchValue={foSearch}
              onSearchChange={setFoSearch}
              pinnedLeft={['fulfillmentNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={foBulkActions}
              enableCsvExport
              csvFileName="强盛科技_分销履约发货单"
              onRowClick={(fo) =>
                pushDrawer({
                  docType: 'FULFILLMENT',
                  docId: fo.id,
                  docNo: fo.fulfillmentNo,
                  label: '分销履约单',
                })
              }
              emptyTitle="暂无已生成的分销履约单"
              emptyDescription="在「分销主单」Tab 对待寻仓分销单点击「确认并指定仓」，系统将自动锁库生成分销履约单。"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 弹窗1：确认分销单并指定仓与物流 */}
      <Dialog
        open={Boolean(routeTarget)}
        onOpenChange={(open) => {
          if (!open) setRouteTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              确认分销单并指定仓物流 ·{' '}
              <span className="font-mono text-[#1664FF]">{routeTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              合同号 <span className="font-mono">{routeTarget?.dealerContractNo ?? 'CON-2026-B2B'}</span>
              ，确认后将锁定指定中心仓正品预占、生成分销履约单并下发WMS。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">指定中心发货仓 *</label>
              <Select value={routeWhId} onValueChange={setRouteWhId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {centralWarehouses.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}（{w.code} · {w.province}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">指定物流承运商 *</label>
              <Select value={routeCarrier} onValueChange={setRouteCarrier}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carriers
                    .filter((c) => c.serviceType === 'EXPRESS')
                    .map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name}（{c.code}）
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRouteTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmRouteAndDispatch}>
              <Send />
              确认指定仓并下发WMS
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗2：新建经销商代发单 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>新建经销商一件代发订单</DialogTitle>
            <DialogDescription>
              通过强盛经销商代发渠道（SHOP-B2B-01）下单并绑定合同号，提交后立即进入策略与库存预占管线。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">合作经销商 *</label>
              <Select
                value={createForm.dealerId}
                onValueChange={(id) => {
                  const d = dealers.find((item) => item.id === id);
                  setCreateForm((prev) => ({
                    ...prev,
                    dealerId: id,
                    receiverName: d ? `${d.contactName}（${d.shortName}代发）` : prev.receiverName,
                    province: d?.province ?? prev.province,
                    city: d?.city ?? prev.city,
                    address: d?.address ?? prev.address,
                  }));
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dealers.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}（{d.code}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">经销商合同号 *</label>
              <Input
                inputSize="sm"
                mono
                value={createForm.contractNo}
                onChange={(e) => setCreateForm((f) => ({ ...f, contractNo: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">代发商品SKU *</label>
              <Select
                value={createForm.skuCode}
                onValueChange={(v) => setCreateForm((f) => ({ ...f, skuCode: v }))}
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {salesProducts
                    .filter((sp) => sp.salesType !== 'VIRTUAL')
                    .map((sp) => (
                      <SelectItem key={sp.skuCode} value={sp.skuCode}>
                        [{sp.skuCode}] {sp.name}（{formatCents(sp.retailPriceCents)}）
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">代发数量 *</label>
              <Input
                type="number"
                min={1}
                max={20}
                inputSize="sm"
                mono
                className="text-right"
                value={createForm.qty}
                onChange={(e) =>
                  setCreateForm((f) => ({
                    ...f,
                    qty: Math.max(1, parseInt(e.target.value, 10) || 1),
                  }))
                }
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">代发收件人</label>
              <Input
                inputSize="sm"
                value={createForm.receiverName}
                onChange={(e) => setCreateForm((f) => ({ ...f, receiverName: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">联系电话</label>
              <Input
                inputSize="sm"
                mono
                value={createForm.buyerPhone}
                onChange={(e) => setCreateForm((f) => ({ ...f, buyerPhone: e.target.value }))}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium text-slate-600">代发收货详细地址</label>
              <Input
                inputSize="sm"
                value={createForm.address}
                onChange={(e) => setCreateForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium text-slate-600">代发装箱备注</label>
              <Input
                inputSize="sm"
                value={createForm.remark}
                onChange={(e) => setCreateForm((f) => ({ ...f, remark: e.target.value }))}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleCreateDealerOrder}>
              <Plus />
              提交创建分销代发单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
