import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Clock,
  Copy,
  CreditCard,
  PackageX,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Split,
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
  maskName,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  FulfillmentOrder,
  PurchaseOrder,
  SalesOrder,
} from '@/types';
import {
  commitOrderMetadataPatch,
  ORDER_STATUS_META,
  OrderItemsSummary,
  useOrderDispatch,
} from './shared';

interface ShortageAnalysisRow {
  order: SalesOrder;
  skuSummaries: Array<{
    baseMaterialCode: string;
    materialName: string;
    requiredQty: number;
    ecAvail: number;
    ncAvail: number;
    scAvail: number;
    storeAvail: number;
    totalAvail: number;
    maxSingleWhAvail: number;
    shortageGap: number;
  }>;
  totalRequiredQty: number;
  totalShortageGap: number;
  linkedPos: PurchaseOrder[];
}

interface VirtualCardRow {
  id: string;
  order: SalesOrder;
  virtualFo?: FulfillmentOrder;
  cardMaterialCode: string;
  cardName: string;
  qty: number;
  paidAmountCents: number;
  voucherCode?: string;
  issuedAt?: string;
  issueStatus: 'ISSUED' | 'PENDING';
}

export function OutOfStockSpecialPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const purchaseOrders = useOmsStore((s) => s.supplyPromo.purchaseOrders);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const shops = useOmsStore((s) => s.master.shops);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  const [activeTab, setActiveTab] = useState<'SHORTAGE' | 'PRESALE' | 'VIRTUAL'>('SHORTAGE');
  const [shortageSearch, setShortageSearch] = useState('');
  const [presaleSearch, setPresaleSearch] = useState('');
  const [virtualSearch, setVirtualSearch] = useState('');

  // 查看分仓实时可用对照弹窗
  const [warehouseMatrixTarget, setWarehouseMatrixTarget] = useState<SalesOrder | null>(null);

  // 虚拟卡券模拟核销态与复制态
  const [redeemedIds, setRedeemedIds] = useState<Record<string, boolean>>({});
  const [resendCounts, setResendCounts] = useState<Record<string, number>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((w) => [w.id, w])),
    [logicalWarehouses],
  );

  // ==================== Tab 1：缺货订单实时缺口计算 ====================

  const shortageRows = useMemo<ShortageAnalysisRow[]>(() => {
    const oosOrders = salesOrders.filter((o) => o.status === 'OUT_OF_STOCK');

    const getGoodAvailByWh = (pwId: string, matCode: string) =>
      logicalInventories
        .filter((li) => {
          const lw = lwMap.get(li.logicalWarehouseId);
          return (
            lw &&
            lw.logicalType === 'GOOD_SUPPLY' &&
            lw.physicalWarehouseId === pwId &&
            li.baseMaterialCode === matCode
          );
        })
        .reduce((s, li) => s + li.availableQty, 0);

    return oosOrders.map((order) => {
      const physicalLines = order.items.filter((i) => i.materialType !== 'VIRTUAL_CARD');
      const skuSummaries = physicalLines.map((item) => {
        const ecAvail = getGoodAvailByWh('WH-EC-SH', item.baseMaterialCode);
        const ncAvail = getGoodAvailByWh('WH-NC-BJ', item.baseMaterialCode);
        const scAvail = getGoodAvailByWh('WH-SC-SZ', item.baseMaterialCode);
        const storeAvail =
          getGoodAvailByWh('WH-ST-SH', item.baseMaterialCode) +
          getGoodAvailByWh('WH-ST-BJ', item.baseMaterialCode) +
          getGoodAvailByWh('WH-ST-SZ', item.baseMaterialCode);
        const totalAvail = ecAvail + ncAvail + scAvail + storeAvail;
        const maxSingleWhAvail = Math.max(ecAvail, ncAvail, scAvail);
        const shortageGap = Math.max(0, item.qty - maxSingleWhAvail);

        return {
          baseMaterialCode: item.baseMaterialCode,
          materialName: item.materialName,
          requiredQty: item.qty,
          ecAvail,
          ncAvail,
          scAvail,
          storeAvail,
          totalAvail,
          maxSingleWhAvail,
          shortageGap,
        };
      });

      const linkedPos = purchaseOrders.filter(
        (po) =>
          po.sourceShortageOrderIds.includes(order.id) ||
          (po.source === 'SHORTAGE_CONVERT' &&
            po.lines.some((pl) =>
              physicalLines.some((item) => item.baseMaterialCode === pl.baseMaterialCode),
            )),
      );

      return {
        order,
        skuSummaries,
        totalRequiredQty: skuSummaries.reduce((s, i) => s + i.requiredQty, 0),
        totalShortageGap: skuSummaries.reduce((s, i) => s + i.shortageGap, 0),
        linkedPos,
      };
    });
  }, [salesOrders, logicalInventories, lwMap, purchaseOrders]);

  const filteredShortageRows = useMemo(() => {
    const q = shortageSearch.trim().toLowerCase();
    if (!q) return shortageRows;
    return shortageRows.filter((r) =>
      [
        r.order.orderNo,
        r.order.platformOrderNo,
        r.order.buyerName,
        ...r.skuSummaries.map((s) => `${s.baseMaterialCode} ${s.materialName}`),
        ...r.linkedPos.map((p) => p.poNo),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [shortageRows, shortageSearch]);

  // ==================== Tab 2：预售订单 ====================

  const presaleOrders = useMemo(
    () =>
      salesOrders.filter(
        (o) =>
          o.orderType === 'PRESALE_DEPOSIT' ||
          o.orderType === 'PRESALE_FULL' ||
          o.tags.includes('TAG_PRESALE'),
      ),
    [salesOrders],
  );

  const filteredPresaleOrders = useMemo(() => {
    const q = presaleSearch.trim().toLowerCase();
    if (!q) return presaleOrders;
    return presaleOrders.filter((o) =>
      [o.orderNo, o.platformOrderNo, o.buyerName, ...o.items.map((i) => i.materialName)]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [presaleOrders, presaleSearch]);

  // ==================== Tab 3：虚拟电子卡券订单 ====================

  const virtualRows = useMemo<VirtualCardRow[]>(() => {
    const rows: VirtualCardRow[] = [];
    for (const order of salesOrders) {
      const cardLines = order.items.filter(
        (i) => i.materialType === 'VIRTUAL_CARD' || i.baseMaterialCode === 'QS-CARD-CARE',
      );
      if (cardLines.length === 0) continue;
      const virtualFo = fulfillments.find(
        (f) => f.orderId === order.id && f.fulfillmentNodeType === 'VIRTUAL',
      );
      for (const line of cardLines) {
        const isIssued = Boolean(virtualFo?.virtualVoucherCode) || virtualFo?.status === 'SHIPPED';
        rows.push({
          id: `${order.id}-${line.lineId}`,
          order,
          virtualFo,
          cardMaterialCode: line.baseMaterialCode,
          cardName: line.materialName,
          qty: line.qty,
          paidAmountCents: line.apportionedAmountCents,
          voucherCode: virtualFo?.virtualVoucherCode,
          issuedAt: virtualFo?.shippedAt ?? virtualFo?.dispatchedAt,
          issueStatus: isIssued ? 'ISSUED' : 'PENDING',
        });
      }
    }
    return rows;
  }, [salesOrders, fulfillments]);

  const filteredVirtualRows = useMemo(() => {
    const q = virtualSearch.trim().toLowerCase();
    if (!q) return virtualRows;
    return virtualRows.filter((r) =>
      [r.order.orderNo, r.cardMaterialCode, r.cardName, r.voucherCode ?? '', r.order.buyerName]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [virtualRows, virtualSearch]);

  // 模拟预售尾款支付并释放Hold
  const handlePresalePayBalanceAndRelease = (order: SalesOrder) => {
    commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === order.id);
      if (!target) return { ok: false, message: '未找到预售单' };
      target.presaleBalancePaid = true;
      target.sellerRemark = `${target.sellerRemark ? `${target.sellerRemark}；` : ''}买家尾款已支付到账`;
      return {
        ok: true,
        message: '已回写尾款已付标识',
        auditSummary: `预售单 ${target.orderNo} 模拟尾款支付到账`,
        orderId: target.id,
        orderNo: target.orderNo,
      };
    }, '预售业务专员');

    if (order.status === 'HOLD') {
      runAction(
        { type: 'ORDER_RELEASE_HOLD', orderId: order.id, operator: '预售尾款释放' },
        { successTitle: '尾款已付并释放 Hold 推履约' },
      );
    } else if (order.status === 'PENDING_AUDIT') {
      runAction(
        { type: 'ORDER_AUDIT_APPROVE', orderId: order.id, operator: '预售尾款审单' },
        { successTitle: '尾款已付并审核通过' },
      );
    } else {
      pushToast({
        tone: 'success',
        title: '尾款状态已更新',
        description: `预售单 ${order.orderNo} 已标记尾款付清。`,
      });
    }
  };

  // 重发电子卡券激活码
  const handleResendVirtualCode = (row: VirtualCardRow) => {
    const code = row.voucherCode;
    if (!code) {
      runAction(
        { type: 'ORDER_AUDIT_APPROVE', orderId: row.order.id, operator: '卡券发码员' },
        { successTitle: '已审核并通过虚拟轨自动生成激活码' },
      );
      return;
    }
    const nextCount = (resendCounts[row.id] ?? 0) + 1;
    setResendCounts((prev) => ({ ...prev, [row.id]: nextCount }));

    commitOrderMetadataPatch((draft) => {
      draft.ops.apiLogs.unshift({
        id: `api-vc-${Date.now()}`,
        logNo: `LOG-VC-${Date.now().toString().slice(-6)}`,
        channelGroup: 'PLATFORM',
        direction: 'OUTBOUND',
        interfaceName: 'PLATFORM_SHIP_SYNC',
        refDocNo: row.order.orderNo,
        status: 'SUCCESS',
        durationMs: 68,
        retryCount: nextCount,
        payloadSummary: `重发虚拟延保卡激活码 ${code} 至买家 ${row.order.buyerPhoneMasked}（第 ${nextCount} 次）`,
        requestJson: JSON.stringify({
          orderNo: row.order.orderNo,
          cardCode: row.cardMaterialCode,
          voucherCode: code,
          resendCount: nextCount,
        }),
        responseJson: JSON.stringify({ ok: true, smsStatus: 'DELIVERED' }),
        createdAt: new Date().toISOString(),
      });
      return {
        ok: true,
        message: 'ok',
        auditSummary: `重发电子卡券激活码 ${code}（订单 ${row.order.orderNo}）`,
        orderId: row.order.id,
        orderNo: row.order.orderNo,
      };
    }, '卡券运营');

    pushToast({
      tone: 'success',
      title: `激活码重发成功（第 ${nextCount} 次）`,
      description: `已将 ${row.cardMaterialCode} 激活码 ${code} 重新下发至买家短信及平台消息。`,
    });
  };

  const handleCopyCode = async (code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // 忽略剪贴板权限错误
    }
  };

  // ==================== Tab 1 列定义：缺货订单池 ====================

  const shortageColumns = useMemo<ColumnDef<ShortageAnalysisRow, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorFn: (r) => r.order.orderNo,
        header: '缺货订单 / 店铺',
        size: 195,
        meta: { headerLabel: '缺货订单', mono: true },
        cell: ({ row }) => {
          const { order } = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={order.orderNo} docType="SALES_ORDER" docId={order.id} />
              <div className="truncate text-[11px] text-slate-500">
                {shopMap.get(order.shopId)?.name ?? order.shopId}
              </div>
              <div className="text-[11.5px] text-slate-400">
                收货：{order.receiverProvince} {order.receiverCity}
              </div>
            </div>
          );
        },
      },
      {
        id: 'shortageSkus',
        header: '缺货SKU与需求数',
        size: 245,
        meta: { headerLabel: '缺货SKU' },
        cell: ({ row }) => (
          <div className="space-y-1.5">
            {row.original.skuSummaries.map((sku) => (
              <div key={sku.baseMaterialCode} className="text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-800">
                    {sku.baseMaterialCode}
                  </span>
                  <span className="font-mono text-[11px] font-medium tabular-nums text-slate-700">
                    需 {formatNumber(sku.requiredQty)} 件
                  </span>
                </div>
                <div className="truncate text-[11px] text-slate-500 max-w-[230px]">
                  {sku.materialName}
                </div>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'warehouseMatrix',
        header: '各逻辑仓实时可用对照（华东 / 华北 / 华南 / 门店）',
        size: 270,
        meta: { headerLabel: '各仓可用库存' },
        cell: ({ row }) => (
          <div className="space-y-1.5">
            {row.original.skuSummaries.map((sku) => (
              <div
                key={sku.baseMaterialCode}
                className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums"
              >
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                  华东:{formatNumber(sku.ecAvail)}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                  华北:{formatNumber(sku.ncAvail)}
                </span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                  华南:{formatNumber(sku.scAvail)}
                </span>
                <span className="rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[#1664FF]">
                  门店:{formatNumber(sku.storeAvail)}
                </span>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'shortageGap',
        accessorKey: 'totalShortageGap',
        header: '单仓最大缺口',
        size: 112,
        meta: { headerLabel: '净缺口数', numeric: true, align: 'right' },
        cell: ({ row }) => {
          const gap = row.original.totalShortageGap;
          return (
            <div className="text-right font-mono tabular-nums">
              <div
                className={
                  gap > 0
                    ? 'text-[12.5px] font-semibold text-[#CB2634]'
                    : 'text-[12.5px] font-semibold text-[#1D2129]'
                }
              >
                {gap > 0 ? `-${formatNumber(gap)} 件` : '已满足可释放'}
              </div>
              <div className="text-[11.5px] text-[#86909C]">
                全网可用{' '}
                {formatNumber(
                  row.original.skuSummaries.reduce((s, i) => s + i.totalAvail, 0),
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'linkedPos',
        header: '关联缺货转采购单',
        size: 175,
        meta: { headerLabel: '关联PO' },
        cell: ({ row }) => {
          const { linkedPos } = row.original;
          if (linkedPos.length === 0) {
            return <span className="text-xs text-slate-400">暂未转采</span>;
          }
          return (
            <div className="space-y-1">
              {linkedPos.slice(0, 2).map((po) => (
                <div key={po.id} className="flex items-center gap-1.5">
                  <DocLink
                    docNo={po.poNo}
                    docType="PURCHASE_ORDER"
                    docId={po.id}
                    size="xs"
                  />
                  <StatusPill
                    tone={po.status === 'COMPLETED' ? 'success' : 'info'}
                    size="sm"
                  >
                    {po.status === 'COMPLETED'
                      ? '已入库'
                      : po.status === 'DRAFT'
                        ? '草稿'
                        : '在途'}
                  </StatusPill>
                </div>
              ))}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '缺货处置',
        enableSorting: false,
        size: 278,
        meta: { headerLabel: '缺货处置', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const { order } = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'to-po',
                  label: '转采购',
                  tone: 'primary',
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_CONVERT_SHORTAGE_TO_PO',
                        orderId: order.id,
                        operator: '供应链计划员',
                      },
                      { successTitle: '已一键缺货转采购单（点击Toast联查PO）' },
                    ),
                },
                {
                  key: 'split-stock',
                  label: '拆发现货',
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_SPLIT_BY_STOCK',
                        orderId: order.id,
                        operator: '审单员',
                      },
                      { successTitle: '已按库存拆单先发现货' },
                    ),
                },
                {
                  key: 'rerun',
                  label: '补货重算释放',
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_RERUN_PIPELINE',
                        orderId: order.id,
                        operator: '审单员',
                      },
                      { successTitle: '已完成补货重算' },
                    ),
                },
                {
                  key: 'matrix',
                  label: '分仓水位',
                  onClick: () => setWarehouseMatrixTarget(order),
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, runAction],
  );

  const shortageBulkActions = useMemo<BulkActionItem<ShortageAnalysisRow>[]>(
    () => [
      {
        key: 'bulk-to-po',
        label: '批量缺货转采购单',
        icon: <ShoppingCart />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: { type: 'ORDER_CONVERT_SHORTAGE_TO_PO', orderId: r.order.id },
            })),
            '批量缺货转采购订单',
          );
          clear();
        },
      },
      {
        key: 'bulk-recalc',
        label: '批量补货重算释放',
        icon: <RefreshCw />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: { type: 'ORDER_RERUN_PIPELINE', orderId: r.order.id },
            })),
            '批量补货重算',
          );
          clear();
        },
      },
      {
        key: 'bulk-split-stock',
        label: '批量按库存拆单',
        icon: <Split />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: { type: 'ORDER_SPLIT_BY_STOCK', orderId: r.order.id },
            })),
            '批量按库存拆单先发',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // ==================== Tab 2 列定义：预售订单 ====================

  const presaleColumns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '预售订单 / 店铺',
        size: 195,
        meta: { headerLabel: '预售订单', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
              <div className="truncate text-[11px] text-slate-500">
                {shopMap.get(ord.shopId)?.name}
              </div>
            </div>
          );
        },
      },
      {
        id: 'presaleStage',
        header: '预售模式与定金/尾款态',
        size: 225,
        meta: { headerLabel: '预售尾款状态' },
        cell: ({ row }) => {
          const ord = row.original;
          const isDeposit = ord.orderType === 'PRESALE_DEPOSIT';
          const paidBalance = Boolean(ord.presaleBalancePaid);
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <StatusPill tone="special" size="sm">
                  {isDeposit ? '定金预售' : '全款预售'}
                </StatusPill>
                <StatusPill tone={paidBalance || !isDeposit ? 'success' : 'warning'} dot size="sm">
                  {!isDeposit ? '全款已付' : paidBalance ? '尾款已付清' : '定金已锁·待付尾款'}
                </StatusPill>
              </div>
              {ord.holdReleaseAt && (
                <div className="font-mono text-[11.5px] text-slate-400">
                  尾款/释放节点：{formatDateTime(ord.holdReleaseAt)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'orderStatus',
        accessorKey: 'status',
        header: '当前订单态',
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
        header: '预售商品与锁库明细',
        size: 245,
        meta: { headerLabel: '商品明细' },
        cell: ({ row }) => <OrderItemsSummary order={row.original} />,
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '合同/实付总额',
        size: 120,
        meta: { headerLabel: '实付总额', numeric: true, align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono text-[13px] font-semibold tabular-nums text-slate-900">
            {formatCents(row.original.paidAmountCents)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '预售操作',
        enableSorting: false,
        size: 195,
        meta: { headerLabel: '预售操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const ord = row.original;
          const waitingBalance = ord.status === 'HOLD' || !ord.presaleBalancePaid;
          const showPay = waitingBalance && ord.status !== 'CANCELLED';
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'pay-balance',
                  label: '模拟付尾款释放',
                  tone: 'primary',
                  hidden: !showPay,
                  onClick: () => handlePresalePayBalanceAndRelease(ord),
                },
                {
                  key: 'view',
                  label: '查看履约',
                  hidden: showPay,
                  onClick: () =>
                    pushDrawer({
                      docType: 'SALES_ORDER',
                      docId: ord.id,
                      docNo: ord.orderNo,
                      label: '销售订单',
                    }),
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, pushDrawer],
  );

  // ==================== Tab 3 列定义：虚拟电子卡券单 ====================

  const virtualColumns = useMemo<ColumnDef<VirtualCardRow, unknown>[]>(
    () => [
      {
        id: 'orderAndFo',
        header: '订单号 / 虚拟履约单',
        size: 205,
        meta: { headerLabel: '订单与履约单', mono: true },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-1">
              <DocLink docNo={r.order.orderNo} docType="SALES_ORDER" docId={r.order.id} />
              {r.virtualFo ? (
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>虚拟轨</span>
                  <DocLink
                    docNo={r.virtualFo.fulfillmentNo}
                    docType="FULFILLMENT"
                    docId={r.virtualFo.id}
                    size="xs"
                  />
                </div>
              ) : (
                <div className="text-[11px] text-[#86909C]">待审单发码</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'cardInfo',
        header: '电子卡券商品（QS-CARD-CARE）',
        size: 250,
        meta: { headerLabel: '卡券商品' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <StatusPill tone="special" size="sm" icon={<Sparkles />}>
                  {r.cardMaterialCode}
                </StatusPill>
                <span className="font-mono text-xs tabular-nums text-slate-500">×{r.qty}</span>
              </div>
              <div className="truncate text-xs text-slate-700 max-w-[240px]">{r.cardName}</div>
              <div className="text-[11px] text-slate-400">
                {shopMap.get(r.order.shopId)?.name} · 买家{' '}
                {maskName(r.order.buyerName, settings.maskCustomerName)}
              </div>
            </div>
          );
        },
      },
      {
        id: 'voucherCode',
        header: 'Care+ 电子激活码',
        size: 225,
        meta: { headerLabel: '激活码', mono: true },
        cell: ({ row }) => {
          const r = row.original;
          if (!r.voucherCode) {
            return <span className="text-xs text-slate-400">尚未生成激活码</span>;
          }
          const isCopied = copiedCode === r.voucherCode;
          return (
            <div className="flex items-center gap-1.5">
              <code className="rounded-md border border-[#BFD5FF] bg-[#EEF4FF] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
                {r.voucherCode}
              </code>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleCopyCode(r.voucherCode!);
                }}
                className="inline-flex size-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
                title="复制激活码"
              >
                {isCopied ? <Check className="size-3.5 text-[#1664FF]" /> : <Copy className="size-3" />}
              </button>
            </div>
          );
        },
      },
      {
        id: 'issueAndRedeem',
        header: '发码与核销状态',
        size: 195,
        meta: { headerLabel: '发码与核销态' },
        cell: ({ row }) => {
          const r = row.original;
          const redeemed = Boolean(redeemedIds[r.id]);
          const resendCnt = resendCounts[r.id] ?? 0;
          return (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1">
                <StatusPill tone={r.issueStatus === 'ISSUED' ? 'success' : 'warning'} dot size="sm">
                  {r.issueStatus === 'ISSUED' ? '已发码回传' : '待审发码'}
                </StatusPill>
                {r.issueStatus === 'ISSUED' && (
                  <StatusPill tone={redeemed ? 'info' : 'neutral'} size="sm">
                    {redeemed ? '已核销激活' : '未核销'}
                  </StatusPill>
                )}
              </div>
              <div className="font-mono text-[11.5px] text-slate-400">
                {r.issuedAt ? `发码：${formatDateTime(r.issuedAt)}` : '待触发虚拟轨发码'}
                {resendCnt > 0 ? ` · 已重发 ${resendCnt} 次` : ''}
              </div>
            </div>
          );
        },
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '卡券实付',
        size: 105,
        meta: { headerLabel: '卡券实付', numeric: true, align: 'right' },
        cell: ({ row }) => <TableMoneyCell cents={row.original.paidAmountCents} />,
      },
      {
        id: 'actions',
        header: '卡券操作',
        enableSorting: false,
        size: 175,
        meta: { headerLabel: '卡券操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const r = row.original;
          const redeemed = Boolean(redeemedIds[r.id]);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'issue',
                  label: r.issueStatus === 'ISSUED' ? '重发激活码' : '立即发码',
                  tone: 'primary',
                  onClick: () => handleResendVirtualCode(r),
                },
                {
                  key: 'redeem',
                  label: redeemed ? '取消核销' : '标记核销',
                  hidden: r.issueStatus !== 'ISSUED',
                  onClick: () => {
                    setRedeemedIds((prev) => ({ ...prev, [r.id]: !redeemed }));
                    pushToast({
                      tone: 'info',
                      title: redeemed ? '已撤销演示核销态' : '卡券已标记核销绑定设备',
                      description: `激活码 ${r.voucherCode} 状态已更新`,
                    });
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, copiedCode, redeemedIds, resendCounts],
  );

  // 分仓六口径水位矩阵（弹窗展示）
  const warehouseMatrixRows = useMemo(() => {
    if (!warehouseMatrixTarget) return [];
    const targetCodes = Array.from(
      new Set(
        warehouseMatrixTarget.items
          .filter((i) => i.materialType !== 'VIRTUAL_CARD')
          .map((i) => i.baseMaterialCode),
      ),
    );
    return targetCodes.map((code) => {
      const line = warehouseMatrixTarget.items.find((i) => i.baseMaterialCode === code);
      const warehouses = physicalWarehouses.map((pw) => {
        const goodLw = logicalWarehouses.find(
          (lw) => lw.physicalWarehouseId === pw.id && lw.logicalType === 'GOOD_SUPPLY',
        );
        const inv = goodLw
          ? logicalInventories.find(
              (li) => li.logicalWarehouseId === goodLw.id && li.baseMaterialCode === code,
            )
          : undefined;
        return {
          pw,
          goodLw,
          onHandQty: inv?.onHandQty ?? 0,
          reservedQty: inv?.reservedQty ?? 0,
          frozenQty: inv?.frozenQty ?? 0,
          availableQty: inv?.availableQty ?? 0,
          inTransitQty: inv?.inTransitQty ?? 0,
        };
      });
      return {
        code,
        name: line?.materialName ?? code,
        requiredQty: line?.qty ?? 0,
        warehouses,
      };
    });
  }, [warehouseMatrixTarget, physicalWarehouses, logicalWarehouses, logicalInventories]);

  return (
    <div className="space-y-4">
      <PageHeader title="缺货、预售与卡券订单" />

      {/* 3 Tab 工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'SHORTAGE' | 'PRESALE' | 'VIRTUAL')}
        >
          <TabsList variant="underline">
            <TabsTrigger
              value="SHORTAGE"
              icon={<PackageX />}
              badge={shortageRows.length}
              badgeTone={shortageRows.length > 0 ? 'danger' : 'neutral'}
            >
              缺货订单池（支持一键转采购）
            </TabsTrigger>
            <TabsTrigger
              value="PRESALE"
              icon={<Clock />}
              badge={presaleOrders.length}
              badgeTone="special"
            >
              预售订单（定金/尾款）
            </TabsTrigger>
            <TabsTrigger
              value="VIRTUAL"
              icon={<CreditCard />}
              badge={virtualRows.length}
              badgeTone="info"
            >
              虚拟电子卡券单（Care+激活码）
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: 缺货池 */}
          <TabsContent value="SHORTAGE" className="mt-4">
            <ProTable
              tableId="orders-shortage-pool"
              data={filteredShortageRows}
              columns={shortageColumns}
              getRowId={(r) => r.order.id}
              searchPlaceholder="搜索缺货单号、缺货SKU、物料名称或关联PO单号..."
              searchValue={shortageSearch}
              onSearchChange={setShortageSearch}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={shortageBulkActions}
              enableCsvExport
              csvFileName="强盛科技_缺货订单与缺口对照"
              onRowClick={(r) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: r.order.id,
                  docNo: r.order.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="当前无缺货拦截订单"
              emptyDescription="可在顶栏「业务演练模拟器」触发剧本①-E（缺货拦截单）即时演练一键缺货转采购与入库解锁闭环。"
            />
          </TabsContent>

          {/* Tab 2: 预售订单 */}
          <TabsContent value="PRESALE" className="mt-4">
            <ProTable
              tableId="orders-presale-pool"
              data={filteredPresaleOrders}
              columns={presaleColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索预售单号、平台单号、买家或预售商品..."
              searchValue={presaleSearch}
              onSearchChange={setPresaleSearch}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableCsvExport
              csvFileName="强盛科技_预售订单台账"
              onRowClick={(ord) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: ord.id,
                  docNo: ord.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="暂无预售订单"
              emptyDescription="当前没有定金预售或全款预售订单。"
            />
          </TabsContent>

          {/* Tab 3: 虚拟电子卡券单 */}
          <TabsContent value="VIRTUAL" className="mt-4">
            <ProTable
              tableId="orders-virtual-card-pool"
              data={filteredVirtualRows}
              columns={virtualColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索订单号、Care+激活码、卡券编码或买家..."
              searchValue={virtualSearch}
              onSearchChange={setVirtualSearch}
              pinnedLeft={['orderAndFo']}
              pinnedRight={['actions']}
              enableCsvExport
              csvFileName="强盛科技_虚拟电子卡券发码台账"
              onRowClick={(r) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: r.order.id,
                  docNo: r.order.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="暂无虚拟电子卡券订单"
              emptyDescription="在「零售主订单」手工新建包含 SP-CARD-CARE 的订单即可实时体验实虚拆单与自动发码。"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 弹窗：逐SKU全网逻辑仓实时库存六口径对照 */}
      <Dialog
        open={Boolean(warehouseMatrixTarget)}
        onOpenChange={(open) => {
          if (!open) setWarehouseMatrixTarget(null);
        }}
      >
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              全网逻辑仓实时可用库存对照 ·{' '}
              <span className="font-mono text-[#1664FF]">{warehouseMatrixTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              基于五层库存账本实时汇总正品供货仓（GOOD_SUPPLY）六口径数据，辅助决策缺货转采或拆单先发。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {warehouseMatrixRows.map((skuRow) => (
              <div
                key={skuRow.code}
                className="overflow-hidden rounded-xl border border-slate-200/80"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{skuRow.code}</span>
                    <span className="ml-2 text-slate-600">{skuRow.name}</span>
                  </div>
                  <StatusPill tone="danger" size="sm">
                    本单需求：{formatNumber(skuRow.requiredQty)} 件
                  </StatusPill>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-white text-[11px] font-medium text-slate-500">
                      <th className="px-3 py-1.5 text-left">实体仓 / 正品逻辑仓</th>
                      <th className="px-3 py-1.5 text-right">实物 onHand</th>
                      <th className="px-3 py-1.5 text-right">预占 reserved</th>
                      <th className="px-3 py-1.5 text-right">冻结 frozen</th>
                      <th className="px-3 py-1.5 text-right">实时可用 available</th>
                      <th className="px-3 py-1.5 text-right">采购/调拨在途</th>
                      <th className="px-3 py-1.5 text-right">本仓缺口</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {skuRow.warehouses.map((w) => {
                      const gap = Math.max(0, skuRow.requiredQty - w.availableQty);
                      return (
                        <tr key={w.pw.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-800">{w.pw.name}</div>
                            <div className="font-mono text-[11.5px] text-slate-400">
                              {w.goodLw?.code ?? '-'}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                            {formatNumber(w.onHandQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                            {formatNumber(w.reservedQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                            {formatNumber(w.frozenQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#1664FF]">
                            {formatNumber(w.availableQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                            {formatNumber(w.inTransitQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {gap > 0 ? (
                              <span className="text-[#CB2634]">-{formatNumber(gap)}</span>
                            ) : (
                              <span className="text-[#1D2129]">充足</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </div>
            ))}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setWarehouseMatrixTarget(null)}>
              关闭
            </Button>
            {warehouseMatrixTarget && (
              <Button
                variant="primary"
                onClick={() => {
                  const res = runAction(
                    {
                      type: 'ORDER_CONVERT_SHORTAGE_TO_PO',
                      orderId: warehouseMatrixTarget.id,
                      operator: '供应链计划员',
                    },
                    { successTitle: '已一键缺货转采购单' },
                  );
                  if (res.ok) setWarehouseMatrixTarget(null);
                }}
              >
                <ShoppingCart />
                一键缺货转采购订单
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
