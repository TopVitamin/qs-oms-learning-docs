import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Flag,
  MapPin,
  MoreHorizontal,
  PauseCircle,
  Plus,
  Receipt,
  ShieldAlert,
  Wand2,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  type BulkActionItem,
  type DateRangeValue,
  type FilterFieldConfig,
  type NumberRangeValue,
  type StatusTabItem,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Textarea,
} from '@/components/ui';
import {
  formatCents,
  formatDate,
  formatDateTime,
  maskName,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { SalesOrder, SellerFlagColor } from '@/types';
import { ManualOrderFormView } from './ManualOrderDialog';
import {
  commitOrderMetadataPatch,
  ORDER_STATUS_META,
  ORDER_TYPE_META,
  OrderItemsSummary,
  OrderTagBadges,
  parseChineseAddressText,
  ReceiverCell,
  RECONCILE_STATUS_META,
  SELLER_FLAG_META,
  SellerFlagBadge,
  TO_SHIP_STATUSES,
  useOrderDispatch,
} from './shared';

const FLAG_COLORS: SellerFlagColor[] = ['RED', 'YELLOW', 'GREEN', 'BLUE', 'PURPLE'];

export function RetailOrdersPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const invoices = useOmsStore((s) => s.finance.invoices);
  const shops = useOmsStore((s) => s.master.shops);
  const tags = useOmsStore((s) => s.master.tags);
  const reasonDicts = useOmsStore((s) => s.master.reasonDicts);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  // 页面视图模式：列表台账 / 全宽手工建单
  const [viewMode, setViewMode] = useState<'list' | 'create'>('list');

  // 筛选与 Tab 状态
  const [activeTab, setActiveTab] = useState<string>('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 业务弹窗状态（编辑地址备注旗标、开票、取消）
  const [addressTarget, setAddressTarget] = useState<SalesOrder | null>(null);
  const [addrPasteText, setAddrPasteText] = useState('');
  const [addrForm, setAddrForm] = useState({
    receiverName: '',
    receiverProvince: '',
    receiverCity: '',
    receiverDistrict: '',
    receiverStreet: '',
    receiverAddress: '',
    sellerFlagColor: undefined as SellerFlagColor | undefined,
    sellerRemark: '',
  });

  const [invoiceTarget, setInvoiceTarget] = useState<SalesOrder | null>(null);
  const [invoiceForm, setInvoiceForm] = useState({
    buyerTitle: '',
    buyerTaxNo: '',
    invoiceCategory: 'ORDINARY_E' as 'ORDINARY_E' | 'SPECIAL_E',
  });

  const [cancelTarget, setCancelTarget] = useState<SalesOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('买家申请发货前仅退款');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const cancelReasons = useMemo(
    () => reasonDicts.filter((r) => r.category === 'CANCEL' && r.enabled),
    [reasonDicts],
  );

  // 状态 Tab 实时计数
  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const countBy = (pred: (o: SalesOrder) => boolean) => salesOrders.filter(pred).length;
    return [
      { key: 'ALL', label: '全部', count: salesOrders.length, tone: 'neutral' },
      { key: 'PENDING_AUDIT', label: '待审', count: countBy((o) => o.status === 'PENDING_AUDIT'), tone: 'info' },
      { key: 'HOLD', label: 'Hold暂存', count: countBy((o) => o.status === 'HOLD'), tone: 'warning' },
      { key: 'REAUDIT', label: '风控复审', count: countBy((o) => o.status === 'REAUDIT'), tone: 'warning' },
      { key: 'EXCEPTION', label: '异常拦截', count: countBy((o) => o.status === 'EXCEPTION'), tone: 'danger' },
      { key: 'OUT_OF_STOCK', label: '缺货挂起', count: countBy((o) => o.status === 'OUT_OF_STOCK'), tone: 'danger' },
      { key: 'TO_SHIP', label: '待发货', count: countBy((o) => TO_SHIP_STATUSES.includes(o.status)), tone: 'info' },
      { key: 'SHIPPED', label: '已发货', count: countBy((o) => o.status === 'SHIPPED'), tone: 'success' },
      { key: 'COMPLETED', label: '已完成', count: countBy((o) => o.status === 'COMPLETED'), tone: 'success' },
      { key: 'CANCELLED', label: '已取消', count: countBy((o) => o.status === 'CANCELLED'), tone: 'neutral' },
    ];
  }, [salesOrders]);

  // 4列对齐筛选字段配置
  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'orderType',
        label: '订单类型',
        type: 'select',
        options: Object.entries(ORDER_TYPE_META).map(([value, meta]) => ({
          label: meta.label,
          value,
        })),
      },
      {
        key: 'platformOrderNo',
        label: '平台单号',
        type: 'text',
        placeholder: '输入外部平台交易号',
      },
      {
        key: 'tags',
        label: '订单标签',
        type: 'multi-select',
        advanced: true,
        options: tags.map((t) => ({ label: t.name, value: t.code })),
      },
      {
        key: 'sellerFlagColor',
        label: '客服旗标',
        type: 'select',
        advanced: true,
        options: FLAG_COLORS.map((c) => ({
          label: SELLER_FLAG_META[c].label,
          value: c,
        })),
      },
      {
        key: 'createSource',
        label: '建单来源',
        type: 'select',
        advanced: true,
        options: [
          { label: '平台接口拉单', value: 'PLATFORM_SYNC' },
          { label: '手工新建订单', value: 'MANUAL_CREATE' },
          { label: '相似单复制', value: 'CLONE_SIMILAR' },
          { label: '售后换货生成', value: 'EXCHANGE_AUTO' },
        ],
      },
      {
        key: 'reconciliationStatus',
        label: '核销状态',
        type: 'select',
        advanced: true,
        options: [
          { label: '待核销', value: 'UNRECONCILED' },
          { label: '已核销', value: 'RECONCILED' },
          { label: '核销差异', value: 'DIFF' },
        ],
      },
      {
        key: 'paidYuanRange',
        label: '实付金额(元)',
        type: 'number-range',
        advanced: true,
      },
      {
        key: 'createdDateRange',
        label: '下单日期',
        type: 'date-range',
        advanced: true,
      },
    ],
    [shops, tags],
  );

  // 数据过滤（支持多单号空格/逗号/换行批量粘贴检索）
  const filteredOrders = useMemo(() => {
    const rawQ = searchValue.trim().toLowerCase();
    const qTokens = rawQ ? rawQ.split(/[\s,，;；\n]+/).filter(Boolean) : [];
    const shopId = filterValues.shopId as string | undefined;
    const orderType = filterValues.orderType as string | undefined;
    const platformNoQ = ((filterValues.platformOrderNo as string | undefined) ?? '')
      .trim()
      .toLowerCase();
    const selectedTags = filterValues.tags as string[] | undefined;
    const flagColor = filterValues.sellerFlagColor as string | undefined;
    const createSrc = filterValues.createSource as string | undefined;
    const reconStatus = filterValues.reconciliationStatus as string | undefined;
    const paidRange = filterValues.paidYuanRange as NumberRangeValue | undefined;
    const dateRange = filterValues.createdDateRange as DateRangeValue | undefined;

    return salesOrders.filter((o) => {
      if (activeTab === 'TO_SHIP') {
        if (!TO_SHIP_STATUSES.includes(o.status)) return false;
      } else if (activeTab !== 'ALL' && o.status !== activeTab) {
        return false;
      }

      if (qTokens.length > 0) {
        const hay = [
          o.orderNo,
          o.platformOrderNo,
          o.memberAccount ?? '',
          o.buyerName,
          o.receiverName,
          o.buyerPhoneMasked,
          o.receiverAddress,
          ...o.items.map((i) => `${i.salesProductSkuCode} ${i.baseMaterialCode} ${i.materialName}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!qTokens.some((tok) => hay.includes(tok))) return false;
      }

      if (shopId && o.shopId !== shopId) return false;
      if (orderType && o.orderType !== orderType) return false;
      if (platformNoQ && !o.platformOrderNo.toLowerCase().includes(platformNoQ)) return false;
      if (selectedTags && selectedTags.length > 0) {
        if (!selectedTags.some((code) => o.tags.includes(code))) return false;
      }
      if (flagColor && o.sellerFlagColor !== flagColor) return false;
      if (createSrc) {
        const actualSrc = o.createSource ?? 'PLATFORM_SYNC';
        if (actualSrc !== createSrc) return false;
      }
      if (reconStatus && o.reconciliationStatus !== reconStatus) return false;

      if (paidRange) {
        const yuan = o.paidAmountCents / 100;
        if (paidRange.min !== undefined && String(paidRange.min).trim() !== '') {
          if (yuan < Number(paidRange.min)) return false;
        }
        if (paidRange.max !== undefined && String(paidRange.max).trim() !== '') {
          if (yuan > Number(paidRange.max)) return false;
        }
      }

      if (dateRange) {
        const day = formatDate(o.createdAt);
        if (dateRange.from && day < dateRange.from) return false;
        if (dateRange.to && day > dateRange.to) return false;
      }

      return true;
    });
  }, [salesOrders, activeTab, searchValue, filterValues]);

  // 打开改地址备注与旗标弹窗
  const openEditAddress = (order: SalesOrder) => {
    setAddressTarget(order);
    setAddrPasteText('');
    setAddrForm({
      receiverName: order.receiverName,
      receiverProvince: order.receiverProvince,
      receiverCity: order.receiverCity,
      receiverDistrict: order.receiverDistrict,
      receiverStreet: order.receiverStreet ?? '',
      receiverAddress: order.receiverAddress,
      sellerFlagColor: order.sellerFlagColor,
      sellerRemark: order.sellerRemark,
    });
  };

  const handleSaveAddress = () => {
    if (!addressTarget) return;
    if (!addrForm.receiverAddress.trim()) {
      pushToast({ tone: 'warning', title: '收货详细地址不能为空' });
      return;
    }

    if (addressTarget.status === 'EXCEPTION') {
      const res = runAction(
        {
          type: 'ORDER_FIX_EXCEPTION_AND_RERUN',
          orderId: addressTarget.id,
          receiverName: addrForm.receiverName.trim() || undefined,
          receiverProvince: addrForm.receiverProvince.trim() || undefined,
          receiverCity: addrForm.receiverCity.trim() || undefined,
          receiverDistrict: addrForm.receiverDistrict.trim() || undefined,
          receiverAddress: addrForm.receiverAddress.trim(),
          sellerRemark: addrForm.sellerRemark,
          operator: '订单运营',
        },
        { successTitle: '异常地址已修复并重跑策略管线' },
      );
      if (res.ok) {
        if (addrForm.sellerFlagColor !== addressTarget.sellerFlagColor) {
          commitOrderMetadataPatch((draft) => {
            const target = draft.orders.salesOrders.find((o) => o.id === addressTarget.id);
            if (target) target.sellerFlagColor = addrForm.sellerFlagColor;
            return { ok: true, message: '已同步旗标' };
          });
        }
        setAddressTarget(null);
      }
      return;
    }

    const isTerminalOrShipped = ['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(
      addressTarget.status,
    );

    const res = commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === addressTarget.id);
      if (!target) return { ok: false, message: '未找到订单' };
      if (!isTerminalOrShipped) {
        target.receiverName = addrForm.receiverName.trim() || target.receiverName;
        target.receiverProvince = addrForm.receiverProvince.trim() || target.receiverProvince;
        target.receiverCity = addrForm.receiverCity.trim() || target.receiverCity;
        target.receiverDistrict = addrForm.receiverDistrict.trim() || target.receiverDistrict;
        target.receiverStreet = addrForm.receiverStreet.trim() || undefined;
        target.receiverAddress = addrForm.receiverAddress.trim();
      }
      target.sellerFlagColor = addrForm.sellerFlagColor;
      target.sellerRemark = addrForm.sellerRemark;
      return {
        ok: true,
        message: isTerminalOrShipped
          ? `已更新订单 ${target.orderNo} 客服旗标与卖家备注`
          : `已更新订单 ${target.orderNo} 收货地址、旗标与卖家备注`,
        auditSummary: `更新订单 ${target.orderNo} 地址/旗标/备注`,
        orderId: target.id,
        orderNo: target.orderNo,
      };
    });
    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? '订单信息已更新' : '更新失败',
      description: res.message,
    });
    if (res.ok) setAddressTarget(null);
  };

  // 打开申请开票弹窗
  const openInvoiceDialog = (order: SalesOrder) => {
    setInvoiceTarget(order);
    setInvoiceForm({
      buyerTitle: order.invoiceRequest?.title || order.buyerName,
      buyerTaxNo: order.invoiceRequest?.taxNo || '',
      invoiceCategory: order.invoiceRequest?.kind || 'ORDINARY_E',
    });
  };

  const handleSubmitInvoice = () => {
    if (!invoiceTarget) return;
    const res = runAction(
      {
        type: 'FINANCE_ISSUE_BLUE_INVOICE',
        orderId: invoiceTarget.id,
        buyerTitle: invoiceForm.buyerTitle.trim() || invoiceTarget.buyerName,
        buyerTaxNo: invoiceForm.buyerTaxNo.trim() || undefined,
        invoiceCategory: invoiceForm.invoiceCategory,
        operator: '订单运营',
      },
      { successTitle: '数电蓝票已开具' },
    );
    if (res.ok) setInvoiceTarget(null);
  };

  const handleConfirmCancel = () => {
    if (!cancelTarget) return;
    const res = runAction(
      {
        type: 'ORDER_CANCEL',
        orderId: cancelTarget.id,
        reason: cancelReason,
        operator: '订单运营',
      },
      { successTitle: '订单已取消并释放预占库存' },
    );
    if (res.ok) setCancelTarget(null);
  };

  // 高密度单行台账列定义（单号不截断、状态纯文本圆点、首屏容纳12~14行）
  const columns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: 'OMS订单号',
        size: 160,
        meta: {
          headerLabel: 'OMS订单号',
          mono: true,
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => row.orderNo,
        },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.id}
            label="销售订单"
          />
        ),
      },
      {
        id: 'platformOrderNo',
        accessorKey: 'platformOrderNo',
        header: '外部平台单号',
        size: 170,
        meta: {
          headerLabel: '外部平台单号',
          mono: true,
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => row.platformOrderNo,
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-xs text-[#262626]">
            {row.original.platformOrderNo}
          </span>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '销售店铺',
        size: 132,
        meta: {
          headerLabel: '销售店铺',
          csvFormatter: (row: SalesOrder) => shopMap.get(row.shopId)?.name ?? row.shopId,
        },
        cell: ({ row }) => {
          const shop = shopMap.get(row.original.shopId);
          return (
            <span
              className="block max-w-[122px] truncate text-xs text-[#333333]"
              title={shop?.name ?? row.original.shopId}
            >
              {shop?.name ?? row.original.shopId}
            </span>
          );
        },
      },
      {
        id: 'orderType',
        accessorKey: 'orderType',
        header: '订单类型',
        size: 92,
        meta: {
          headerLabel: '订单类型',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => ORDER_TYPE_META[row.orderType].label,
        },
        cell: ({ row }) => {
          const typeMeta = ORDER_TYPE_META[row.original.orderType];
          return (
            <StatusPill tone={typeMeta.tone} size="sm">
              {typeMeta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '订单状态',
        size: 96,
        meta: {
          headerLabel: '订单状态',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => ORDER_STATUS_META[row.status].label,
        },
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
        id: 'tags',
        header: '异常与业务标签',
        enableSorting: false,
        size: 155,
        meta: {
          headerLabel: '订单标签',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => row.tags.join('; '),
        },
        cell: ({ row }) =>
          row.original.tags.length > 0 ? (
            <OrderTagBadges tagCodes={row.original.tags} tagDefs={tags} maxVisible={2} />
          ) : (
            <span className="text-[11px] text-[#BFBFBF]">-</span>
          ),
      },
      {
        id: 'sellerFlag',
        header: '旗标/备注',
        enableSorting: false,
        size: 125,
        meta: {
          headerLabel: '客服旗标与备注',
          csvFormatter: (row: SalesOrder) =>
            `${row.sellerFlagColor ? SELLER_FLAG_META[row.sellerFlagColor].label : ''} ${row.sellerRemark}`.trim(),
        },
        cell: ({ row }) => (
          <SellerFlagBadge
            color={row.original.sellerFlagColor}
            remark={row.original.sellerRemark || row.original.buyerRemark}
          />
        ),
      },
      {
        id: 'itemsSummary',
        header: '商品明细摘要',
        enableSorting: false,
        size: 210,
        meta: {
          headerLabel: '商品明细摘要',
          csvFormatter: (row: SalesOrder) =>
            row.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('; '),
        },
        cell: ({ row }) => (
          <div className="max-w-[190px] overflow-hidden">
            <OrderItemsSummary order={row.original} />
          </div>
        ),
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '实付金额',
        size: 100,
        meta: {
          headerLabel: '实付金额',
          numeric: true,
          align: 'right',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => (row.paidAmountCents / 100).toFixed(2),
        },
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-xs text-[#1D2129]">
            {formatCents(row.original.paidAmountCents)}
          </span>
        ),
      },
      {
        id: 'receiver',
        header: '收货人信息',
        enableSorting: false,
        size: 235,
        meta: {
          headerLabel: '收货人信息',
          csvFormatter: (row: SalesOrder) =>
            `${maskName(row.receiverName, settings.maskCustomerName)} ${
              settings.maskCustomerPhone
                ? row.buyerPhoneMasked
                : row.buyerPhonePlain ?? row.buyerPhoneMasked
            } ${row.receiverProvince}${row.receiverCity}`,
        },
        cell: ({ row }) => (
          <ReceiverCell
            order={row.original}
            maskNameGlobal={settings.maskCustomerName}
            maskPhoneGlobal={settings.maskCustomerPhone}
          />
        ),
      },
      {
        id: 'payShipRefund',
        header: '履约/售后/开票',
        enableSorting: false,
        size: 155,
        meta: {
          headerLabel: '履约售后财务态',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) =>
            RECONCILE_STATUS_META[row.reconciliationStatus].label,
        },
        cell: ({ row }) => {
          const order = row.original;
          const orderFos = fulfillments.filter(
            (f) => f.orderId === order.id && f.status !== 'REROUTED_CLOSED',
          );
          const shippedFoCount = orderFos.filter((f) => f.status === 'SHIPPED').length;
          const orderAs = afterSales.filter((a) => a.orderId === order.id);
          const orderInvs = invoices.filter((i) => i.orderId === order.id);
          const hasBlue = orderInvs.some((i) => i.status === 'ISSUED_BLUE');
          const hasRed = orderInvs.some((i) => i.status === 'RED_ISSUED');

          return (
            <div className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] tabular-nums text-[#4E5969]">
              <span className="text-[#4E5969]">{order.isCod ? 'COD' : '已付'}</span>
              <span className="text-[#E5E8EF]">|</span>
              <span>
                {orderFos.length > 0 ? `发${shippedFoCount}/${orderFos.length}` : '待寻仓'}
              </span>
              {orderAs.length > 0 && (
                <>
                  <span className="text-[#E5E8EF]">|</span>
                  <span className="text-[#CB2634]">退×{orderAs.length}</span>
                </>
              )}
              {(hasBlue || hasRed) && (
                <>
                  <span className="text-[#E5E8EF]">|</span>
                  <span className={hasRed ? 'text-[#CB2634]' : 'text-[#1664FF]'}>
                    {hasRed ? '红冲' : '蓝票'}
                  </span>
                </>
              )}
            </div>
          );
        },
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '下单时间',
        size: 145,
        meta: {
          headerLabel: '下单时间',
          mono: true,
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (row: SalesOrder) => formatDateTime(row.createdAt),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-xs text-[#4E5969]">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        size: 128,
        meta: { headerLabel: '操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const order = row.original;
          const isScalperTagged = order.tags.includes('TAG_SCALPER_SUSPECT');
          const canCancel = !['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status);

          return (
            <div
              className="flex items-center justify-start gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              {order.status === 'PENDING_AUDIT' ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      { type: 'ORDER_AUDIT_APPROVE', orderId: order.id, operator: '订单运营' },
                      { successTitle: '订单审核通过' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  审核
                </button>
              ) : order.status === 'HOLD' ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      { type: 'ORDER_RELEASE_HOLD', orderId: order.id, operator: '订单运营' },
                      { successTitle: '已提前解Hold' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  解Hold
                </button>
              ) : order.status === 'REAUDIT' ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      { type: 'ORDER_REAUDIT_APPROVE', orderId: order.id, operator: '风控复审' },
                      { successTitle: '复审放行通过' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  放行
                </button>
              ) : order.status === 'SHIPPED' ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      { type: 'ORDER_CONFIRM_RECEIPT', orderId: order.id, operator: '订单运营' },
                      { successTitle: '已确认签收完成' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  签收
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    pushDrawer({
                      docType: 'SALES_ORDER',
                      docId: order.id,
                      docNo: order.orderNo,
                      label: '销售订单',
                    })
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  详情
                </button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant="ghost" aria-label="更多操作">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onSelect={() =>
                      pushDrawer({
                        docType: 'SALES_ORDER',
                        docId: order.id,
                        docNo: order.orderNo,
                        label: '销售订单',
                      })
                    }
                  >
                    <FileText />
                    查看全宽详情与链路溯源
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openEditAddress(order)}>
                    <MapPin />
                    修改地址 / 旗标 / 备注
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() =>
                      runAction(
                        isScalperTagged
                          ? { type: 'ORDER_REMOVE_TAG', orderId: order.id, tagCode: 'TAG_SCALPER_SUSPECT' }
                          : { type: 'ORDER_ADD_TAG', orderId: order.id, tagCode: 'TAG_SCALPER_SUSPECT' },
                        { successTitle: isScalperTagged ? '已移除黄牛标记' : '已标记疑似黄牛' },
                      )
                    }
                  >
                    <ShieldAlert />
                    {isScalperTagged ? '移除疑似黄牛标记' : '标记疑似黄牛'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openInvoiceDialog(order)}>
                    <Receipt />
                    申请开具数电蓝票
                  </DropdownMenuItem>
                  {['PENDING_AUDIT', 'AUDITED', 'ROUTED', 'OUT_OF_STOCK'].includes(order.status) && (
                    <DropdownMenuItem
                      onSelect={() =>
                        runAction(
                          {
                            type: 'ORDER_HOLD',
                            orderId: order.id,
                            holdReasonCode: 'MANUAL_HOLD',
                            holdReasonLabel: '零售主单台账手工Hold暂存',
                            durationMinutes: 60,
                          },
                          { successTitle: '订单已Hold暂存60分钟' },
                        )
                      }
                    >
                      <PauseCircle />
                      手工 Hold 暂存
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    danger
                    disabled={!canCancel}
                    onSelect={() => {
                      setCancelTarget(order);
                      setCancelReason(cancelReasons[0]?.label ?? '运营人工撤单');
                    }}
                  >
                    <XCircle />
                    取消订单并释放库存
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [
      shopMap,
      tags,
      settings.maskCustomerName,
      settings.maskCustomerPhone,
      fulfillments,
      afterSales,
      invoices,
      cancelReasons,
      runAction,
      pushDrawer,
    ],
  );

  // 常驻工具栏批量操作按钮
  const bulkActions = useMemo<BulkActionItem<SalesOrder>[]>(
    () => [
      {
        key: 'bulk-audit',
        label: '批量审核',
        icon: <CheckCircle2 />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_AUDIT_APPROVE', orderId: r.id, operator: '订单运营' },
            })),
            '批量审核',
          );
          clear();
        },
      },
      {
        key: 'bulk-scalper',
        label: '标记黄牛',
        icon: <ShieldAlert />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_ADD_TAG', orderId: r.id, tagCode: 'TAG_SCALPER_SUSPECT' },
            })),
            '批量标记疑似黄牛',
          );
          clear();
        },
      },
      {
        key: 'bulk-invoice',
        label: '批量开票',
        icon: <Receipt />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: {
                type: 'FINANCE_ISSUE_BLUE_INVOICE',
                orderId: r.id,
                buyerTitle: r.buyerName,
                invoiceCategory: 'ORDINARY_E',
              },
            })),
            '批量开具数电蓝票',
          );
          clear();
        },
      },
      {
        key: 'bulk-cancel',
        label: '批量取消',
        icon: <XCircle />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_CANCEL', orderId: r.id, reason: '零售主订单台账批量撤单' },
            })),
            '批量取消订单',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // 全宽手工建单视图
  if (viewMode === 'create') {
    return (
      <ManualOrderFormView
        onBack={() => setViewMode('list')}
        onCreated={() => setViewMode('list')}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      <PageHeader title="零售主订单" />

      <ProTable
        tableId="orders-retail-main"
        data={filteredOrders}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={activeTab}
        onStatusTabChange={setActiveTab}
        searchPlaceholder="搜索OMS单号、平台单号(支持空格/换行批量粘贴)、会员号、姓名、手机、SKU..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
          setActiveTab('ALL');
        }}
        toolbarExtra={
          <>
            <Button size="xs" variant="primary" onClick={() => setViewMode('create')}>
              <Plus />
              新建订单
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                runAction(
                  {
                    type: 'SETTINGS_UPDATE',
                    patch: {
                      maskCustomerPhone: !settings.maskCustomerPhone,
                      maskCustomerName: !settings.maskCustomerName,
                    },
                  },
                  {
                    successTitle: settings.maskCustomerPhone
                      ? '已全局关闭收货人脱敏'
                      : '已全局开启收货人脱敏',
                  },
                )
              }
            >
              {settings.maskCustomerPhone ? <Eye /> : <EyeOff />}
              {settings.maskCustomerPhone ? '脱敏保护中' : '全局明文'}
            </Button>
          </>
        }
        pinnedLeft={['orderNo']}
        pinnedRight={['actions']}
        defaultHiddenColumnIds={[
          'platformOrderNo',
          'orderType',
          'sellerFlag',
          'receiver',
          'payShipRefund',
          'createdAt',
        ]}
        enableRowSelection
        bulkActions={bulkActions}
        enableCsvExport
        csvFileName="强盛科技_零售主订单"
        initialSorting={[{ id: 'createdAt', desc: true }]}
        defaultPageSize={20}
        onRowClick={(order) =>
          pushDrawer({
            docType: 'SALES_ORDER',
            docId: order.id,
            docNo: order.orderNo,
            label: '销售订单',
          })
        }
        emptyTitle="当前筛选条件下暂无零售订单"
        emptyDescription="可调整上方状态页签与筛选条件，或点击「新建订单」/ 顶栏「业务演练模拟器」创建订单。"
        emptyAction={
          <Button size="xs" variant="primary" onClick={() => setViewMode('create')}>
            <Plus />
            新建订单
          </Button>
        }
      />

      {/* 修改地址、旗标与卖家备注弹窗 */}
      <Dialog
        open={Boolean(addressTarget)}
        onOpenChange={(open) => {
          if (!open) setAddressTarget(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              修改收货地址、客服旗标与备注 ·{' '}
              <span className="text-[#1664FF]">{addressTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              {addressTarget?.status === 'EXCEPTION'
                ? '该单当前处于异常拦截池，保存修复后将自动触发异常重审并重跑策略管线。'
                : ['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')
                  ? '订单已出库或终结，仅允许修改客服旗标与卖家备注，不可更改历史收货地址。'
                  : '未出库订单可直接修正省市区街道地址、客服旗标与备注并记入审计日志。'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {!['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '') && (
              <div className="rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#1D2129]">
                  <Wand2 className="size-3.5 text-[#1664FF]" />
                  <span>粘贴新收货地址一键解析</span>
                </div>
                <div className="mt-1.5 flex gap-2">
                  <Input
                    inputSize="sm"
                    className="flex-1 bg-white"
                    value={addrPasteText}
                    onChange={(e) => setAddrPasteText(e.target.value)}
                    placeholder="粘贴新地址，如：周凯文 13917228810 江苏省南京市鼓楼区中山北路218号8栋402"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const p = parseChineseAddressText(addrPasteText);
                      setAddrForm((prev) => ({
                        ...prev,
                        receiverName: p.receiverName ?? prev.receiverName,
                        receiverProvince: p.province ?? prev.receiverProvince,
                        receiverCity: p.city ?? prev.receiverCity,
                        receiverDistrict: p.district ?? prev.receiverDistrict,
                        receiverAddress: p.address ?? prev.receiverAddress,
                      }));
                    }}
                  >
                    解析填充
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#333333]">收货人</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverName}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverName: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#333333]">省份</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverProvince}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverProvince: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#333333]">城市</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverCity}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverCity: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#333333]">区 / 县</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverDistrict}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverDistrict: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#333333]">街道 / 乡镇</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverStreet}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverStreet: e.target.value }))}
                />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <label className="text-xs font-medium text-[#333333]">详细地址</label>
                <Input
                  inputSize="sm"
                  disabled={['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(addressTarget?.status ?? '')}
                  value={addrForm.receiverAddress}
                  onChange={(e) => setAddrForm((f) => ({ ...f, receiverAddress: e.target.value }))}
                />
              </div>
              <div className="space-y-1 sm:col-span-4">
                <label className="text-xs font-medium text-[#333333]">客服5色旗标</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddrForm((f) => ({ ...f, sellerFlagColor: undefined }))}
                    className={`inline-flex h-[28px] items-center rounded-lg border px-2 text-xs ${
                      !addrForm.sellerFlagColor
                        ? 'border-[#1664FF] bg-[#EEF4FF] font-medium text-[#1664FF]'
                        : 'border-[#E8ECF2] bg-white text-[#4E5969]'
                    }`}
                  >
                    无旗标
                  </button>
                  {FLAG_COLORS.map((color) => {
                    const meta = SELLER_FLAG_META[color];
                    const active = addrForm.sellerFlagColor === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setAddrForm((f) => ({ ...f, sellerFlagColor: color }))}
                        className={`inline-flex h-[28px] items-center gap-1 rounded-lg border px-2 text-xs ${
                          active
                            ? `${meta.activeBgClass} font-medium`
                            : 'border-[#E8ECF2] bg-white text-[#4E5969]'
                        }`}
                      >
                        <Flag className={`size-3 fill-current ${meta.textClass}`} />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-1 sm:col-span-4">
                <label className="text-xs font-medium text-[#333333]">卖家客服备注</label>
                <Textarea
                  rows={2}
                  value={addrForm.sellerRemark}
                  onChange={(e) => setAddrForm((f) => ({ ...f, sellerRemark: e.target.value }))}
                  placeholder="填写客服核实记录、加急或发货交代..."
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAddressTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSaveAddress}>
              {addressTarget?.status === 'EXCEPTION' ? '保存修复并重跑管线' : '保存修改'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 申请开具数电蓝票弹窗 */}
      <Dialog
        open={Boolean(invoiceTarget)}
        onOpenChange={(open) => {
          if (!open) setInvoiceTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>申请开具数电蓝票</DialogTitle>
            <DialogDescription>
              订单 <span>{invoiceTarget?.orderNo}</span>，实付金额{' '}
              <span className="font-semibold text-[#1D2129]">
                {formatCents(invoiceTarget?.paidAmountCents)}
              </span>
              （硬件13% / 延保服务6%税率自动按子行核算）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">发票种类</label>
              <Select
                value={invoiceForm.invoiceCategory}
                onValueChange={(v) =>
                  setInvoiceForm((f) => ({
                    ...f,
                    invoiceCategory: v as 'ORDINARY_E' | 'SPECIAL_E',
                  }))
                }
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ORDINARY_E">数电普通发票（个人/企业）</SelectItem>
                  <SelectItem value="SPECIAL_E">数电增值税专用发票（企业）</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">购方抬头 *</label>
              <Input
                inputSize="sm"
                value={invoiceForm.buyerTitle}
                onChange={(e) => setInvoiceForm((f) => ({ ...f, buyerTitle: e.target.value }))}
                placeholder="个人姓名或企业全称"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">纳税人识别号（企业抬头必填）</label>
              <Input
                inputSize="sm"
                mono
                value={invoiceForm.buyerTaxNo}
                onChange={(e) => setInvoiceForm((f) => ({ ...f, buyerTaxNo: e.target.value }))}
                placeholder="例如：91310115MA1K88290X"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setInvoiceTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSubmitInvoice}>
              <Receipt />
              立即开具蓝票
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 取消订单确认弹窗 */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>取消销售订单并释放预占库存</DialogTitle>
            <DialogDescription>
              确认取消 <span>{cancelTarget?.orderNo}</span>？系统将自动撤销未出库履约单、释放逻辑仓预占并刷新店铺可售镜像。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">取消原因</label>
              <Select value={cancelReason} onValueChange={setCancelReason}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {cancelReasons.map((r) => (
                    <SelectItem key={r.id} value={r.label}>
                      {r.label}
                    </SelectItem>
                  ))}
                  <SelectItem value="运营人工核实撤单">运营人工核实撤单</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCancelTarget(null)}>
              暂不取消
            </Button>
            <Button variant="danger" onClick={handleConfirmCancel}>
              确认取消订单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
