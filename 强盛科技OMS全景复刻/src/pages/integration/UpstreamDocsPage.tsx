import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  MapPin,
  Receipt,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
import {
  Button,
  DetailDrawer,
  DocLink,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  formatCents,
  formatDateTime,
  maskAddress,
  maskName,
  maskPhone,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AfterSalesOrder, EInvoiceRecord, RawPlatformOrder } from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  JsonHighlightBlock,
  mutateIntegrationStore,
  PLATFORM_META,
  RAW_CONVERT_STATUS_META,
  useIntegrationDispatch,
} from './integrationUtils';

interface RawAfterSalesRow {
  id: string;
  rawAsNo: string;
  platform: 'TMALL' | 'JD' | 'DOUYIN' | 'WECHAT_MINI' | 'OFFLINE_STORE' | 'B2B_DEALER';
  shopId: string;
  orderId: string;
  orderNo: string;
  afterSalesId: string;
  afterSalesNo: string;
  type: AfterSalesOrder['type'];
  reasonText: string;
  appliedRefundCents: number;
  convertStatus: 'CONVERTED' | 'PENDING_SYNC';
  receivedAt: string;
  rawJson: string;
}

interface RawInvoiceReqRow {
  id: string;
  rawReqNo: string;
  shopId: string;
  orderId: string;
  orderNo: string;
  invoiceId: string;
  docNo: string;
  invoiceCategory: EInvoiceRecord['invoiceCategory'];
  buyerTitle: string;
  buyerTaxNo?: string;
  totalAmountCents: number;
  convertStatus: 'CONVERTED' | 'FAILED';
  failReason?: string;
  receivedAt: string;
  rawJson: string;
}

const AS_TYPE_LABEL: Record<AfterSalesOrder['type'], string> = {
  REFUND_ONLY: '仅退款申请',
  RETURN_REFUND: '退货退款申请',
  EXCHANGE: '换货申请',
  RESHIP: '补寄申请',
  COMPENSATE: '小额直赔',
};

export default function UpstreamDocsPage() {
  const navigate = useNavigate();
  const rawOrders = useOmsStore((s) => s.orders.rawOrders);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const invoices = useOmsStore((s) => s.finance.invoices);
  const shops = useOmsStore((s) => s.master.shops);
  const globalMaskPhone = useOmsStore((s) => s.ops.settings.maskCustomerPhone);
  const globalMaskName = useOmsStore((s) => s.ops.settings.maskCustomerName);

  const dispatchAction = useIntegrationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'orders' | 'aftersales' | 'invoices'>('orders');
  const [revealPlain, setRevealPlain] = useState(false);

  // Tab1 筛选
  const [rawStatusTab, setRawStatusTab] = useState('ALL');
  const [rawSearch, setRawSearch] = useState('');
  const [rawFilters, setRawFilters] = useState<Record<string, unknown>>({});

  // Tab2/Tab3 搜索
  const [asSearch, setAsSearch] = useState('');
  const [invSearch, setInvSearch] = useState('');

  // 详情抽屉（支持 3 种上游原始报文）
  const [selectedRawOrderId, setSelectedRawOrderId] = useState<string | null>(null);
  const [selectedRawAs, setSelectedRawAs] = useState<RawAfterSalesRow | null>(null);
  const [selectedRawInv, setSelectedRawInv] = useState<RawInvoiceReqRow | null>(null);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const orderMap = useMemo(
    () => new Map(salesOrders.map((o) => [o.id, o])),
    [salesOrders],
  );

  const shouldMaskName = globalMaskName && !revealPlain;
  const shouldMaskPhoneAndAddr = globalMaskPhone && !revealPlain;

  // 派生 Tab2 原始退换单报文队列
  const rawAfterSalesRows = useMemo<RawAfterSalesRow[]>(() => {
    return afterSales.map((a, idx) => {
      const shop = shopMap.get(a.shopId);
      const platform = shop?.platform ?? 'TMALL';
      const payload = {
        eventType: 'PLATFORM_AFTERSALES_PUSH',
        platform,
        shopId: a.shopId,
        platformRefundId: `RF-${platform}-${a.afterSalesNo.slice(-4)}`,
        sourceOrderNo: a.orderNo,
        afterSalesType: a.type,
        reasonCode: a.reasonCode,
        reasonDesc: a.reasonText,
        refundFeeFen: a.appliedRefundCents,
        items: a.items.map((it) => ({
          materialCode: it.baseMaterialCode,
          qty: it.qty,
          expectedSn: it.expectedSn ?? null,
        })),
        pushTime: a.createdAt,
      };
      return {
        id: `raw-as-${a.id}`,
        rawAsNo: `RAW-AS-${a.createdAt.slice(0, 10).replace(/-/g, '')}-${String(idx + 1).padStart(3, '0')}`,
        platform,
        shopId: a.shopId,
        orderId: a.orderId,
        orderNo: a.orderNo,
        afterSalesId: a.id,
        afterSalesNo: a.afterSalesNo,
        type: a.type,
        reasonText: a.reasonText,
        appliedRefundCents: a.appliedRefundCents,
        convertStatus: 'CONVERTED',
        receivedAt: a.createdAt,
        rawJson: JSON.stringify(payload, null, 2),
      };
    });
  }, [afterSales, shopMap]);

  // 派生 Tab3 原始开票申请报文队列
  const rawInvoiceRows = useMemo<RawInvoiceReqRow[]>(() => {
    return invoices
      .filter((inv) => inv.invoiceType === 'BLUE')
      .map((inv, idx) => {
        const failed = inv.status === 'ISSUE_FAILED';
        const payload = {
          eventType: 'BUYER_INVOICE_APPLY',
          shopId: inv.shopId,
          orderNo: inv.orderNo,
          invoiceCategory: inv.invoiceCategory,
          buyerTitle: inv.buyerTitle,
          buyerTaxNo: inv.buyerTaxNo ?? '',
          amountFen: inv.totalAmountCents,
          taxRatePercent: inv.taxRateBP / 100,
          items: inv.items.map((it) => ({
            sku: it.baseMaterialCode,
            name: it.itemName,
            qty: it.qty,
            amountExclTaxFen: it.amountExclTaxCents,
          })),
          applyTime: inv.createdAt,
        };
        return {
          id: `raw-inv-${inv.id}`,
          rawReqNo: `RAW-INV-${inv.createdAt.slice(0, 10).replace(/-/g, '')}-${String(idx + 1).padStart(3, '0')}`,
          shopId: inv.shopId,
          orderId: inv.orderId,
          orderNo: inv.orderNo,
          invoiceId: inv.id,
          docNo: inv.docNo,
          invoiceCategory: inv.invoiceCategory,
          buyerTitle: inv.buyerTitle,
          buyerTaxNo: inv.buyerTaxNo,
          totalAmountCents: inv.totalAmountCents,
          convertStatus: failed ? 'FAILED' : 'CONVERTED',
          failReason: inv.failReason,
          receivedAt: inv.createdAt,
          rawJson: JSON.stringify(payload, null, 2),
        };
      });
  }, [invoices]);

  // KPI 汇总
  const kpi = useMemo(() => {
    const failedCount = rawOrders.filter((r) => r.convertStatus === 'FAILED').length;
    const modifiedCount = rawOrders.filter(
      (r) => r.convertStatus === 'MODIFIED_PENDING' || r.hasAddressModified || r.hasSkuModified,
    ).length;
    const convertedCount = rawOrders.filter((r) => r.convertStatus === 'CONVERTED').length;
    const rate =
      rawOrders.length > 0 ? Math.round((convertedCount / rawOrders.length) * 1000) / 10 : 100;
    return { totalRaw: rawOrders.length, failedCount, modifiedCount, convertedCount, rate };
  }, [rawOrders]);

  // 模拟手工拉取一条上游平台原始报文（方便现场演示重试闭环）
  const handleSimulatePullRaw = () => {
    const now = new Date().toISOString();
    const seq = String(rawOrders.length + 1).padStart(4, '0');
    const isModDemo = rawOrders.length % 2 === 0;
    const newRaw: RawPlatformOrder = isModDemo
      ? {
          id: `raw-pull-${Date.now()}`,
          rawNo: `RAW-${now.slice(0, 10).replace(/-/g, '')}-${seq}`,
          platformOrderNo: `DY${now.slice(0, 10).replace(/-/g, '')}88${seq}`,
          shopId: 'SHOP-DY-01',
          platform: 'DOUYIN',
          buyerName: '林星宇',
          buyerPhoneMasked: '136****7420',
          receiverProvince: '广东省',
          receiverCity: '深圳市',
          receiverAddress: '广东省深圳市南山区科技园南区高新南七道12号惠恒大厦二期905',
          rawSkuSummary: 'DY-LIVE-140W × 1（买家直播间改地址同步）',
          paidAmountCents: 39900,
          convertStatus: 'MODIFIED_PENDING',
          hasAddressModified: true,
          hasSkuModified: false,
          rawPayloadJson: JSON.stringify({
            order_id: `DY${now.slice(0, 10).replace(/-/g, '')}88${seq}`,
            shop: 'SHOP-DY-01',
            event: 'BUYER_MODIFY_ADDRESS',
            outerSkuId: 'DY-LIVE-140W',
            qty: 1,
            paymentFen: 39900,
            newAddress: '广东省深圳市南山区科技园南区高新南七道12号惠恒大厦二期905',
          }),
          receivedAt: now,
        }
      : {
          id: `raw-pull-${Date.now()}`,
          rawNo: `RAW-${now.slice(0, 10).replace(/-/g, '')}-${seq}`,
          platformOrderNo: `TM${now.slice(0, 10).replace(/-/g, '')}99${seq}`,
          shopId: 'SHOP-TM-01',
          platform: 'TMALL',
          buyerName: '许若溪',
          buyerPhoneMasked: '185****3316',
          receiverProvince: '上海市',
          receiverCity: '上海市',
          receiverAddress: '上海市徐汇区漕河泾开发区桂平路418号A座11楼',
          rawSkuSummary: 'TM-SKU-TEMP-NEW × 1（新品预热临时外部链接）',
          paidAmountCents: 24900,
          convertStatus: 'FAILED',
          failReason: '外部货号 TM-SKU-TEMP-NEW 尚未绑定本地销售SKU，支持点击「一键转换重试」走兜底转单验证',
          hasAddressModified: false,
          hasSkuModified: true,
          rawPayloadJson: JSON.stringify({
            tid: `TM${now.slice(0, 10).replace(/-/g, '')}99${seq}`,
            shop: 'SHOP-TM-01',
            event: 'ORDER_CREATE_SKU_CHANGED',
            outerSkuId: 'TM-SKU-TEMP-NEW',
            qty: 1,
            paymentFen: 24900,
          }),
          receivedAt: now,
        };

    mutateIntegrationStore(
      (prev) => ({
        orders: {
          ...prev.orders,
          rawOrders: [newRaw, ...prev.orders.rawOrders],
        },
      }),
      {
        action: 'INTEGRATION_MANUAL_PULL_RAW_ORDER',
        summary: `手工模拟拉取平台原始单 ${newRaw.rawNo}（${newRaw.platform} · ${newRaw.convertStatus}）`,
      },
    );

    pushToast({
      tone: 'info',
      title: '已拉取模拟平台原始报文',
      description: `原始单 ${newRaw.rawNo} 已落入转换队列，可直接点击「一键转换重试」或查看 JSON 快照。`,
    });
  };

  // Tab1 筛选逻辑
  const rawStatusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (s: RawPlatformOrder['convertStatus']) =>
      rawOrders.filter((r) => r.convertStatus === s).length;
    return [
      { key: 'ALL', label: '全部原始单', count: rawOrders.length },
      { key: 'FAILED', label: '转换失败', count: cnt('FAILED'), tone: 'danger' },
      { key: 'MODIFIED_PENDING', label: '改单待同步', count: cnt('MODIFIED_PENDING'), tone: 'warning' },
      { key: 'CONVERTED', label: '已转标准单', count: cnt('CONVERTED'), tone: 'success' },
    ];
  }, [rawOrders]);

  const rawFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'platform',
        label: '来源平台',
        type: 'select',
        options: [
          { label: '天猫旗舰', value: 'TMALL' },
          { label: '京东自营', value: 'JD' },
          { label: '抖音直播', value: 'DOUYIN' },
          { label: '官网小程序', value: 'WECHAT_MINI' },
        ],
      },
      {
        key: 'modifyTag',
        label: '买家改单标记',
        type: 'select',
        options: [
          { label: '含买家改地址', value: 'ADDR' },
          { label: '含买家改SKU', value: 'SKU' },
          { label: '任意改单', value: 'ANY_MOD' },
        ],
      },
    ],
    [],
  );

  const filteredRawOrders = useMemo(() => {
    const q = rawSearch.trim().toLowerCase();
    const plat = rawFilters.platform as string | undefined;
    const mod = rawFilters.modifyTag as string | undefined;
    return rawOrders.filter((r) => {
      if (rawStatusTab !== 'ALL' && r.convertStatus !== rawStatusTab) return false;
      if (plat && plat !== 'ALL' && r.platform !== plat) return false;
      if (mod === 'ADDR' && !r.hasAddressModified) return false;
      if (mod === 'SKU' && !r.hasSkuModified) return false;
      if (mod === 'ANY_MOD' && !r.hasAddressModified && !r.hasSkuModified) return false;
      if (!q) return true;
      return (
        r.rawNo.toLowerCase().includes(q) ||
        r.platformOrderNo.toLowerCase().includes(q) ||
        r.buyerName.toLowerCase().includes(q) ||
        r.rawSkuSummary.toLowerCase().includes(q) ||
        (r.failReason ?? '').toLowerCase().includes(q)
      );
    });
  }, [rawOrders, rawStatusTab, rawFilters, rawSearch]);

  const filteredRawAs = useMemo(() => {
    const q = asSearch.trim().toLowerCase();
    if (!q) return rawAfterSalesRows;
    return rawAfterSalesRows.filter(
      (r) =>
        r.rawAsNo.toLowerCase().includes(q) ||
        r.afterSalesNo.toLowerCase().includes(q) ||
        r.orderNo.toLowerCase().includes(q) ||
        r.reasonText.toLowerCase().includes(q),
    );
  }, [rawAfterSalesRows, asSearch]);

  const filteredRawInv = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    if (!q) return rawInvoiceRows;
    return rawInvoiceRows.filter(
      (r) =>
        r.rawReqNo.toLowerCase().includes(q) ||
        r.orderNo.toLowerCase().includes(q) ||
        r.buyerTitle.toLowerCase().includes(q) ||
        r.docNo.toLowerCase().includes(q),
    );
  }, [rawInvoiceRows, invSearch]);

  // ==================== Tab1 列定义 ====================
  const rawOrderColumns = useMemo<ColumnDef<RawPlatformOrder, unknown>[]>(
    () => [
      {
        id: 'rawNo',
        accessorKey: 'rawNo',
        header: '原始单号 / 平台单号',
        size: 195,
        meta: { mono: true, headerLabel: '原始单号' },
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
              {row.original.rawNo}
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">
              {row.original.platformOrderNo}
            </div>
          </div>
        ),
      },
      {
        id: 'platform',
        accessorKey: 'platform',
        header: '来源平台 / 店铺',
        size: 175,
        meta: { headerLabel: '来源平台' },
        cell: ({ row }) => {
          const pMeta = PLATFORM_META[row.original.platform];
          return (
            <div>
              <StatusPill tone={pMeta.tone} size="sm">
                {pMeta.label}
              </StatusPill>
              <div className="mt-0.5 truncate text-[11px] text-slate-500">
                {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'buyer',
        header: '买家与收货地址',
        size: 230,
        meta: { headerLabel: '收货人信息' },
        cell: ({ row }) => {
          const r = row.original;
          const linkedOrder = r.convertedOrderId ? orderMap.get(r.convertedOrderId) : undefined;
          const displayPhone = revealPlain
            ? linkedOrder?.buyerPhonePlain ?? r.buyerPhoneMasked.replace('****', '6820')
            : maskPhone(r.buyerPhoneMasked, shouldMaskPhoneAndAddr);
          return (
            <div className="min-w-0 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-slate-800">
                  {maskName(r.buyerName, shouldMaskName)}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {displayPhone}
                </span>
              </div>
              <div
                className="mt-0.5 truncate text-[11px] text-slate-500"
                title={revealPlain ? r.receiverAddress : undefined}
              >
                {maskAddress(r.receiverAddress, shouldMaskPhoneAndAddr)}
              </div>
            </div>
          );
        },
      },
      {
        id: 'rawSkuSummary',
        accessorKey: 'rawSkuSummary',
        header: '原始商品 / 改单标记',
        size: 255,
        meta: { headerLabel: '原始商品摘要' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-1 text-xs">
              <div className="truncate text-slate-800" title={r.rawSkuSummary}>
                {r.rawSkuSummary}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {r.hasAddressModified && (
                  <StatusPill tone="warning" size="sm">
                    <MapPin className="size-2.5" />
                    买家改地址
                  </StatusPill>
                )}
                {r.hasSkuModified && (
                  <StatusPill tone="special" size="sm">
                    改SKU规格
                  </StatusPill>
                )}
                {r.failReason && (
                  <span className="truncate text-[11px] text-rose-600" title={r.failReason}>
                    诊断：{r.failReason}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '实付额',
        size: 105,
        meta: { numeric: true, headerLabel: '实付金额' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
            {formatCents(row.original.paidAmountCents)}
          </span>
        ),
      },
      {
        id: 'convertStatus',
        accessorKey: 'convertStatus',
        header: '转换状态 / 关联单',
        size: 175,
        meta: { headerLabel: '转换状态' },
        cell: ({ row }) => {
          const r = row.original;
          const m = RAW_CONVERT_STATUS_META[r.convertStatus];
          const ord = r.convertedOrderId ? orderMap.get(r.convertedOrderId) : undefined;
          return (
            <div className="space-y-1">
              <StatusPill tone={m.tone} dot size="sm">
                {m.label}
              </StatusPill>
              {ord && (
                <div>
                  <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} size="xs" />
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'receivedAt',
        accessorKey: 'receivedAt',
        header: '拉单时间',
        size: 140,
        meta: { mono: true, headerLabel: '拉单时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.receivedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '队列操作',
        size: 215,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'retry',
                  label: '一键转换重试',
                  tone: 'primary',
                  hidden: r.convertStatus === 'CONVERTED',
                  onClick: () =>
                    dispatchAction(
                      {
                        type: 'INTEGRATION_RETRY_RAW_ORDER',
                        rawOrderId: r.id,
                        operator: '接口重试',
                      },
                      { successTitle: '原始订单转换重试成功' },
                    ),
                },
                {
                  key: 'json',
                  label: 'JSON',
                  onClick: () => setSelectedRawOrderId(r.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [dispatchAction, orderMap, revealPlain, shopMap, shouldMaskName, shouldMaskPhoneAndAddr],
  );

  // ==================== Tab2 原始退换单列定义 ====================
  const rawAsColumns = useMemo<ColumnDef<RawAfterSalesRow, unknown>[]>(
    () => [
      {
        id: 'rawAsNo',
        accessorKey: 'rawAsNo',
        header: '原始退换报文号',
        size: 185,
        meta: { mono: true, headerLabel: '原始退换号' },
      },
      {
        id: 'platform',
        header: '平台 / 店铺',
        size: 170,
        meta: { headerLabel: '平台' },
        cell: ({ row }) => (
          <div>
            <StatusPill tone={PLATFORM_META[row.original.platform].tone} size="sm">
              {PLATFORM_META[row.original.platform].label}
            </StatusPill>
            <div className="mt-0.5 truncate text-[11px] text-slate-500">
              {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
            </div>
          </div>
        ),
      },
      {
        id: 'type',
        header: '逆向类型与原因',
        size: 240,
        meta: { headerLabel: '类型与原因' },
        cell: ({ row }) => (
          <div>
            <StatusPill tone="warning" size="sm">
              {AS_TYPE_LABEL[row.original.type]}
            </StatusPill>
            <div className="mt-0.5 truncate text-xs text-slate-600">{row.original.reasonText}</div>
          </div>
        ),
      },
      {
        id: 'linkedDocs',
        header: '已转售后单 / 原订单',
        size: 195,
        meta: { headerLabel: '关联系统单号' },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.afterSalesNo}
              docType="AFTER_SALES"
              docId={row.original.afterSalesId}
            />
            <div>
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
                size="xs"
              />
            </div>
          </div>
        ),
      },
      {
        id: 'appliedRefundCents',
        header: '申退金额',
        size: 115,
        meta: { numeric: true, headerLabel: '申退金额' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-rose-600">
            -{formatCents(row.original.appliedRefundCents)}
          </span>
        ),
      },
      {
        id: 'receivedAt',
        header: '接收时间',
        size: 145,
        meta: { mono: true, headerLabel: '接收时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.receivedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '报文',
        size: 110,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'json',
                label: '查看JSON',
                onClick: () => setSelectedRawAs(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [shopMap],
  );

  // ==================== Tab3 原始开票申请列定义 ====================
  const rawInvColumns = useMemo<ColumnDef<RawInvoiceReqRow, unknown>[]>(
    () => [
      {
        id: 'rawReqNo',
        accessorKey: 'rawReqNo',
        header: '开票申请报文号',
        size: 185,
        meta: { mono: true, headerLabel: '申请报文号' },
      },
      {
        id: 'buyerTitle',
        header: '购方抬头与税号',
        size: 235,
        meta: { headerLabel: '购方抬头' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-800">{row.original.buyerTitle}</div>
            <div className="font-mono text-[11px] text-slate-400">
              {row.original.invoiceCategory === 'SPECIAL_E' ? '数电专票' : '数电普票'} ·{' '}
              {row.original.buyerTaxNo ?? '个人免填税号'}
            </div>
          </div>
        ),
      },
      {
        id: 'linked',
        header: '关联订单 / 数电票',
        size: 195,
        meta: { headerLabel: '关联单号' },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.docNo}
              docType="EINVOICE"
              docId={row.original.invoiceId}
            />
            <div>
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
                size="xs"
              />
            </div>
          </div>
        ),
      },
      {
        id: 'totalAmountCents',
        header: '申开价税合计',
        size: 120,
        meta: { numeric: true, headerLabel: '开票金额' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
            {formatCents(row.original.totalAmountCents)}
          </span>
        ),
      },
      {
        id: 'status',
        header: '转化/开票态',
        size: 145,
        meta: { headerLabel: '状态' },
        cell: ({ row }) => (
          <div>
            <StatusPill
              tone={row.original.convertStatus === 'FAILED' ? 'danger' : 'success'}
              dot
              size="sm"
            >
              {row.original.convertStatus === 'FAILED' ? '税号校验失败' : '已转开票队列'}
            </StatusPill>
            {row.original.failReason && (
              <div className="mt-0.5 truncate text-[11px] text-rose-600" title={row.original.failReason}>
                {row.original.failReason}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'actions',
        header: '报文',
        size: 110,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'json',
                label: '查看JSON',
                onClick: () => setSelectedRawInv(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const selectedRawOrder = useMemo(
    () => rawOrders.find((r) => r.id === selectedRawOrderId) ?? null,
    [rawOrders, selectedRawOrderId],
  );
  const selectedLinkedSalesOrder = useMemo(
    () => (selectedRawOrder?.convertedOrderId ? orderMap.get(selectedRawOrder.convertedOrderId) : undefined),
    [orderMap, selectedRawOrder],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="上游原始单据转换队列"
        actions={
          <>
            <div className="inline-flex h-8 items-center gap-2 rounded-md border border-slate-200/90 bg-white px-2.5 text-xs">
              {revealPlain ? (
                <Eye className="size-3.5 text-[#1664FF]" />
              ) : (
                <EyeOff className="size-3.5 text-slate-400" />
              )}
              <span className="font-medium text-slate-700">
                {revealPlain ? '收货人已明文解密' : '收货人默认脱敏'}
              </span>
              <Switch
                size="sm"
                checked={revealPlain}
                onCheckedChange={setRevealPlain}
                aria-label="切换收货人明文解密"
              />
            </div>
            <Button variant="primary" size="sm" onClick={handleSimulatePullRaw}>
              <Download />
              模拟手工拉取平台单
            </Button>
          </>
        }
      />

      {/* 3 Tab 主工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as typeof mainTab)}>
          <TabsList variant="underline">
            <TabsTrigger
              value="orders"
              icon={<FileText />}
              badge={rawOrders.length}
              badgeTone={kpi.failedCount > 0 ? 'danger' : 'neutral'}
            >
              原始订单队列
            </TabsTrigger>
            <TabsTrigger value="aftersales" icon={<RotateCcw />} badge={rawAfterSalesRows.length}>
              原始退换单
            </TabsTrigger>
            <TabsTrigger value="invoices" icon={<Receipt />} badge={rawInvoiceRows.length}>
              原始开票申请
            </TabsTrigger>
          </TabsList>

          {/* Tab1 原始订单队列 */}
          <TabsContent value="orders">
            <ProTable
              tableId="integration-upstream-raw-orders"
              data={filteredRawOrders}
              columns={rawOrderColumns}
              getRowId={(r) => r.id}
              statusTabs={rawStatusTabs}
              activeStatusTab={rawStatusTab}
              onStatusTabChange={setRawStatusTab}
              searchPlaceholder="搜索原始单号、平台单号、买家、外部货号或失败诊断..."
              searchValue={rawSearch}
              onSearchChange={setRawSearch}
              filterFields={rawFilterFields}
              filterValues={rawFilters}
              onFilterChange={setRawFilters}
              onResetFilters={() => {
                setRawFilters({});
                setRawSearch('');
                setRawStatusTab('ALL');
              }}
              pinnedLeft={['rawNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_上游原始订单转换队列"
              onRowClick={(r) => setSelectedRawOrderId(r.id)}
            />
          </TabsContent>

          {/* Tab2 原始退换单 */}
          <TabsContent value="aftersales">
            <ProTable
              tableId="integration-upstream-raw-aftersales"
              data={filteredRawAs}
              columns={rawAsColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索原始退换报文号、售后单号、订单号或退换原因..."
              searchValue={asSearch}
              onSearchChange={setAsSearch}
              pinnedLeft={['rawAsNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_上游原始退换单队列"
              onRowClick={(r) => setSelectedRawAs(r)}
            />
          </TabsContent>

          {/* Tab3 原始开票申请 */}
          <TabsContent value="invoices">
            <ProTable
              tableId="integration-upstream-raw-invoices"
              data={filteredRawInv}
              columns={rawInvColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索开票申请单号、购方抬头、订单号或数电票号..."
              searchValue={invSearch}
              onSearchChange={setInvSearch}
              pinnedLeft={['rawReqNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_上游原始开票申请队列"
              onRowClick={(r) => setSelectedRawInv(r)}
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* Tab1 原始订单详情与高亮 JSON 抽屉 */}
      <DetailDrawer
        open={Boolean(selectedRawOrder)}
        onOpenChange={(open) => {
          if (!open) setSelectedRawOrderId(null);
        }}
        size="lg"
        title="上游原始订单报文详情"
        docNo={selectedRawOrder?.rawNo}
        status={
          selectedRawOrder ? (
            <StatusPill tone={RAW_CONVERT_STATUS_META[selectedRawOrder.convertStatus].tone} dot size="sm">
              {RAW_CONVERT_STATUS_META[selectedRawOrder.convertStatus].label}
            </StatusPill>
          ) : undefined
        }
        subtitle={
          selectedRawOrder
            ? `平台单号 ${selectedRawOrder.platformOrderNo} · ${shopMap.get(selectedRawOrder.shopId)?.name ?? selectedRawOrder.shopId}`
            : undefined
        }
      >
        {selectedRawOrder && (
          <div className="space-y-4">
            {/* 快捷处置条 */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {selectedRawOrder.convertStatus !== 'CONVERTED' ? (
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'INTEGRATION_RETRY_RAW_ORDER',
                          rawOrderId: selectedRawOrder.id,
                          operator: '接口重试',
                        },
                        { successTitle: '原始订单重试转换成功' },
                      )
                    }
                  >
                    <RefreshCw />
                    一键转换重试（生成标准销售单）
                  </Button>
                ) : (
                  <StatusPill tone="success" dot size="sm">
                    已成功转换为标准销售订单
                  </StatusPill>
                )}
                {selectedRawOrder.failReason?.includes('映射') && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      setSelectedRawOrderId(null);
                      navigate('/product/platform-mapping');
                    }}
                  >
                    前往修复平台货号映射
                    <ExternalLink className="size-3" />
                  </Button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRevealPlain((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-[#93B8FF] hover:text-[#0E52DB]"
              >
                {revealPlain ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                <span>{revealPlain ? '恢复脱敏' : '明文查看'}</span>
              </button>
            </div>

            {selectedRawOrder.failReason && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/75 px-3.5 py-2.5 text-xs text-rose-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <span className="font-semibold">转换失败诊断：</span>
                  <span>{selectedRawOrder.failReason}</span>
                </div>
              </div>
            )}

            {(selectedRawOrder.hasAddressModified || selectedRawOrder.hasSkuModified) && (
              <DrawerSection title="买家改单前后差异对比">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                    <div className="text-[11px] font-medium text-slate-400">原系统销售单记录</div>
                    <div className="mt-1 text-slate-700">
                      {selectedLinkedSalesOrder
                        ? maskAddress(selectedLinkedSalesOrder.receiverAddress, shouldMaskPhoneAndAddr)
                        : '原单待同步或首次拉单变更'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-amber-200/90 bg-amber-50/60 p-3">
                    <div className="text-[11px] font-medium text-amber-700">平台最新变更推送</div>
                    <div className="mt-1 font-medium text-amber-950">
                      {maskAddress(selectedRawOrder.receiverAddress, shouldMaskPhoneAndAddr)}
                    </div>
                  </div>
                </div>
              </DrawerSection>
            )}

            <DrawerSection title="原始单据解析快照">
              <DrawerKvGrid
                cols={2}
                items={[
                  { label: '平台原始单号', value: selectedRawOrder.platformOrderNo, mono: true },
                  {
                    label: '已转标准销售单',
                    value: selectedLinkedSalesOrder ? (
                      <DocLink
                        docNo={selectedLinkedSalesOrder.orderNo}
                        docType="SALES_ORDER"
                        docId={selectedLinkedSalesOrder.id}
                      />
                    ) : (
                      '尚未转单成功'
                    ),
                  },
                  {
                    label: '买家姓名 / 手机',
                    value: `${maskName(selectedRawOrder.buyerName, shouldMaskName)} / ${
                      revealPlain
                        ? selectedLinkedSalesOrder?.buyerPhonePlain ??
                          selectedRawOrder.buyerPhoneMasked.replace('****', '6820')
                        : maskPhone(selectedRawOrder.buyerPhoneMasked, shouldMaskPhoneAndAddr)
                    }`,
                  },
                  { label: '买家实付额', value: formatCents(selectedRawOrder.paidAmountCents), mono: true },
                  {
                    label: '收货省市与地址',
                    value: `${selectedRawOrder.receiverProvince} ${selectedRawOrder.receiverCity} · ${maskAddress(
                      selectedRawOrder.receiverAddress,
                      shouldMaskPhoneAndAddr,
                    )}`,
                  },
                  { label: '拉单接收时间', value: formatDateTime(selectedRawOrder.receivedAt, true), mono: true },
                  { label: '原始货品摘要', value: selectedRawOrder.rawSkuSummary },
                ]}
              />
            </DrawerSection>

            <JsonHighlightBlock
              title="原始平台 JSON 报文快照"
              badge={
                <StatusPill tone={PLATFORM_META[selectedRawOrder.platform].tone} size="sm">
                  {selectedRawOrder.platform}
                </StatusPill>
              }
              data={selectedRawOrder.rawPayloadJson}
            />
          </div>
        )}
      </DetailDrawer>

      {/* Tab2 原始退换单 JSON 抽屉 */}
      <DetailDrawer
        open={Boolean(selectedRawAs)}
        onOpenChange={(open) => {
          if (!open) setSelectedRawAs(null);
        }}
        size="md"
        title="平台原始退换单报文"
        docNo={selectedRawAs?.rawAsNo}
      >
        {selectedRawAs && (
          <div className="space-y-4">
            <DrawerSection title="关联系统逆向单据">
              <DrawerKvGrid
                cols={2}
                items={[
                  {
                    label: '已转售后申请单',
                    value: (
                      <DocLink
                        docNo={selectedRawAs.afterSalesNo}
                        docType="AFTER_SALES"
                        docId={selectedRawAs.afterSalesId}
                      />
                    ),
                  },
                  {
                    label: '关联销售订单',
                    value: (
                      <DocLink
                        docNo={selectedRawAs.orderNo}
                        docType="SALES_ORDER"
                        docId={selectedRawAs.orderId}
                      />
                    ),
                  },
                  { label: '逆向类型', value: AS_TYPE_LABEL[selectedRawAs.type] },
                  { label: '申请退款金额', value: formatCents(selectedRawAs.appliedRefundCents), mono: true },
                ]}
              />
            </DrawerSection>
            <JsonHighlightBlock title="平台推送逆向 JSON 报文" data={selectedRawAs.rawJson} />
          </div>
        )}
      </DetailDrawer>

      {/* Tab3 原始开票申请 JSON 抽屉 */}
      <DetailDrawer
        open={Boolean(selectedRawInv)}
        onOpenChange={(open) => {
          if (!open) setSelectedRawInv(null);
        }}
        size="md"
        title="平台原始开票申请报文"
        docNo={selectedRawInv?.rawReqNo}
      >
        {selectedRawInv && (
          <div className="space-y-4">
            <DrawerSection title="关联订单与数电发票">
              <DrawerKvGrid
                cols={2}
                items={[
                  {
                    label: '关联数电票单',
                    value: (
                      <DocLink
                        docNo={selectedRawInv.docNo}
                        docType="EINVOICE"
                        docId={selectedRawInv.invoiceId}
                      />
                    ),
                  },
                  {
                    label: '关联销售订单',
                    value: (
                      <DocLink
                        docNo={selectedRawInv.orderNo}
                        docType="SALES_ORDER"
                        docId={selectedRawInv.orderId}
                      />
                    ),
                  },
                  { label: '购方抬头', value: selectedRawInv.buyerTitle },
                  { label: '购方税号', value: selectedRawInv.buyerTaxNo ?? '个人免填', mono: true },
                ]}
              />
            </DrawerSection>
            <JsonHighlightBlock title="买家开票申请 JSON 报文" data={selectedRawInv.rawJson} />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
