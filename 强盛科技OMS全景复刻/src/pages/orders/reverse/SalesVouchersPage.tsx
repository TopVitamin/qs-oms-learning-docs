import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Download,
  Eye,
  EyeOff,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, TableMoneyCell, type FilterFieldConfig } from '@/components/oms';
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
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { exportToCsv, type CsvColumn } from '@/lib/csvExport';
import {
  formatCents,
  formatDateTime,
  formatNumber,
  maskAddress,
  maskName,
  maskPhone,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { SalesVoucher } from '@/types';

export function SalesVouchersPage() {
  const salesVouchers = useOmsStore((s) => s.orders.salesVouchers);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const receivableBills = useOmsStore((s) => s.finance.receivableBills);
  const invoices = useOmsStore((s) => s.finance.invoices);
  const shops = useOmsStore((s) => s.master.shops);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<'SALES_OUTBOUND' | 'SALES_RETURN'>('SALES_OUTBOUND');
  const [revealPlaintext, setRevealPlaintext] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});
  const [detailVoucher, setDetailVoucher] = useState<SalesVoucher | null>(null);

  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const whMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const billByIdMap = useMemo(
    () => new Map(receivableBills.map((b) => [b.id, b])),
    [receivableBills],
  );

  // 为每张凭证解析对应的财务应收/应退单（优先 relatedReceivableId，兜底按 orderId + direction 匹配）
  const resolveFinanceBill = (voucher: SalesVoucher) => {
    if (voucher.relatedReceivableId) {
      const exact = billByIdMap.get(voucher.relatedReceivableId);
      if (exact) return exact;
    }
    const wantedDir = voucher.voucherType === 'SALES_RETURN' ? 'AP_REFUND' : 'AR';
    return receivableBills.find(
      (b) => b.orderId === voucher.orderId && b.direction === wantedDir,
    );
  };

  const outboundVouchers = useMemo(
    () => salesVouchers.filter((v) => v.voucherType === 'SALES_OUTBOUND'),
    [salesVouchers],
  );
  const returnVouchers = useMemo(
    () => salesVouchers.filter((v) => v.voucherType === 'SALES_RETURN'),
    [salesVouchers],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '来源店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'warehouseId',
        label: activeTab === 'SALES_OUTBOUND' ? '发货仓库' : '退入仓库',
        type: 'select',
        options: physicalWarehouses.map((w) => ({ label: w.name, value: w.id })),
      },
    ],
    [shops, physicalWarehouses, activeTab],
  );

  const currentTabRows = activeTab === 'SALES_OUTBOUND' ? outboundVouchers : returnVouchers;

  const filteredVouchers = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const shopId = filterValues.shopId as string | undefined;
    const whId = filterValues.warehouseId as string | undefined;

    return currentTabRows.filter((v) => {
      if (shopId && v.shopId !== shopId) return false;
      if (whId && v.warehouseId !== whId) return false;
      if (q) {
        const ord = orderMap.get(v.orderId);
        const bill = resolveFinanceBill(v);
        const hay = [
          v.voucherNo,
          v.orderNo,
          bill?.billNo ?? '',
          ord?.buyerName ?? '',
          ord?.platformOrderNo ?? '',
          ...(ord?.items.map((i) => `${i.baseMaterialCode} ${i.materialName}`) ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [currentTabRows, searchValue, filterValues, orderMap, billByIdMap, receivableBills]);

  const shouldMaskName = settings.maskCustomerName && !revealPlaintext;
  const shouldMaskPhone = settings.maskCustomerPhone && !revealPlaintext;

  const handleTogglePlaintext = () => {
    const next = !revealPlaintext;
    setRevealPlaintext(next);
    pushToast({
      tone: next ? 'warning' : 'info',
      title: next ? '已临时解密业财凭证敏感信息' : '已恢复隐私脱敏保护',
      description: next
        ? `当前操作员已明文查看买家姓名与手机号（有效时长 ${settings.decryptValidMinutes} 分钟，已纳入审计规范）`
        : '凭证列表买家姓名、手机号与收件地址已恢复脱敏展示',
    });
  };

  const handleExportVouchersCsv = () => {
    const cols: CsvColumn<SalesVoucher>[] = [
      { header: '凭证编号', accessor: (v) => v.voucherNo },
      {
        header: '凭证类型',
        accessor: (v) => (v.voucherType === 'SALES_OUTBOUND' ? '销售出库凭证' : '销售退货凭证'),
      },
      { header: '关联销售订单', accessor: (v) => v.orderNo },
      { header: '店铺', accessor: (v) => shopMap.get(v.shopId)?.name ?? v.shopId },
      {
        header: '买家姓名',
        accessor: (v) => {
          const ord = orderMap.get(v.orderId);
          return maskName(ord?.buyerName ?? '-', shouldMaskName);
        },
      },
      { header: '仓库', accessor: (v) => whMap.get(v.warehouseId)?.name ?? v.warehouseId },
      { header: '良品数', accessor: (v) => v.goodQty },
      { header: '次品数', accessor: (v) => v.defectiveQty },
      { header: '商品总额(元)', accessor: (v) => (v.goodsAmountCents / 100).toFixed(2) },
      { header: '优惠立减(元)', accessor: (v) => (v.discountCents / 100).toFixed(2) },
      { header: '运费(元)', accessor: (v) => (v.freightCents / 100).toFixed(2) },
      { header: '凭证净额(元)', accessor: (v) => (v.netAmountCents / 100).toFixed(2) },
      {
        header: '关联财务AR/AP单',
        accessor: (v) => resolveFinanceBill(v)?.billNo ?? '-',
      },
      { header: '发生时间', accessor: (v) => formatDateTime(v.occurredAt) },
    ];

    exportToCsv(
      activeTab === 'SALES_OUTBOUND'
        ? 'qiangsheng_sales_outbound_vouchers.csv'
        : 'qiangsheng_sales_return_vouchers.csv',
      filteredVouchers,
      cols,
    );
    pushToast({
      tone: 'success',
      title: '业财凭证 CSV 已导出',
      description: `已导出 ${filteredVouchers.length} 笔凭证（UTF-8 BOM 格式）`,
    });
  };

  const columns = useMemo<ColumnDef<SalesVoucher>[]>(
    () => [
      {
        id: 'voucherNo',
        accessorKey: 'voucherNo',
        header: '凭证编号',
        size: 168,
        meta: { mono: true, headerLabel: '凭证编号' },
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetailVoucher(row.original);
            }}
            className="font-mono text-xs font-medium tabular-nums text-[#1664FF] hover:underline"
          >
            {row.original.voucherNo}
          </button>
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联销售单 / 店铺',
        size: 185,
        meta: { mono: true, headerLabel: '关联销售单' },
        cell: ({ row }) => {
          const v = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={v.orderNo} docType="SALES_ORDER" docId={v.orderId} />
              <div className="text-[11px] text-slate-400 truncate max-w-[168px]">
                {shopMap.get(v.shopId)?.name ?? v.shopId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'buyer',
        header: '买家与联系方式',
        size: 155,
        enableSorting: false,
        meta: {
          headerLabel: '买家信息',
          csvFormatter: (v: SalesVoucher) => {
            const ord = orderMap.get(v.orderId);
            return ord
              ? `${maskName(ord.buyerName, shouldMaskName)} ${
                  revealPlaintext
                    ? ord.buyerPhonePlain ?? ord.buyerPhoneMasked
                    : maskPhone(ord.buyerPhoneMasked, shouldMaskPhone)
                }`
              : '-';
          },
        },
        cell: ({ row }) => {
          const ord = orderMap.get(row.original.orderId);
          if (!ord) return <span className="text-xs text-slate-400">-</span>;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {maskName(ord.buyerName, shouldMaskName)}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                {revealPlaintext
                  ? ord.buyerPhonePlain ?? ord.buyerPhoneMasked
                  : maskPhone(ord.buyerPhoneMasked, shouldMaskPhone)}
              </div>
            </div>
          );
        },
      },
      {
        id: 'warehouseId',
        accessorKey: 'warehouseId',
        header: activeTab === 'SALES_OUTBOUND' ? '发货仓库' : '退入仓库',
        size: 152,
        meta: { headerLabel: '仓库' },
        cell: ({ row }) => {
          const wh = whMap.get(row.original.warehouseId);
          return (
            <div className="text-xs">
              <div className="font-medium text-slate-800">
                {wh?.name ?? row.original.warehouseId}
              </div>
              <div className="font-mono text-[11.5px] text-slate-400">{row.original.warehouseId}</div>
            </div>
          );
        },
      },
      {
        id: 'skuSummary',
        header: '逐SKU分摊净价摘要',
        size: 225,
        enableSorting: false,
        meta: {
          headerLabel: 'SKU分摊明细',
          csvFormatter: (v: SalesVoucher) => {
            const ord = orderMap.get(v.orderId);
            return ord
              ? ord.items
                  .map(
                    (i) =>
                      `${i.baseMaterialCode}×${i.qty}=${(i.apportionedAmountCents / 100).toFixed(2)}`,
                  )
                  .join('; ')
              : '-';
          },
        },
        cell: ({ row }) => {
          const ord = orderMap.get(row.original.orderId);
          if (!ord) return <span className="text-xs text-slate-400">-</span>;
          return (
            <div className="space-y-0.5">
              {ord.items.slice(0, 2).map((line) => (
                <div
                  key={line.lineId}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="font-mono text-slate-700 truncate max-w-[130px]">
                    {line.baseMaterialCode}×{line.qty}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatCents(line.apportionedAmountCents)}
                  </span>
                </div>
              ))}
              {ord.items.length > 2 && (
                <div className="text-[11.5px] text-[#1664FF]">
                  +{ord.items.length - 2} 行（点右侧查完整分摊）
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'qty',
        header: activeTab === 'SALES_OUTBOUND' ? '出库件数' : '正 / 次品退数',
        size: 118,
        meta: {
          numeric: true,
          headerLabel: '数量',
          csvFormatter: (v: SalesVoucher) => `正${v.goodQty}/次${v.defectiveQty}`,
        },
        cell: ({ row }) => {
          const v = row.original;
          return activeTab === 'SALES_OUTBOUND' ? (
            <span className="font-semibold tabular-nums text-[#1D2129]">
              {formatNumber(v.goodQty)} 件
            </span>
          ) : (
            <div className="text-right tabular-nums text-xs">
              <span className="font-semibold text-[#1D2129]">正 {formatNumber(v.goodQty)}</span>
              <span className="mx-1 text-[#C9CDD4]">/</span>
              <span className="font-semibold text-[#4E5969]">
                次 {formatNumber(v.defectiveQty)}
              </span>
            </div>
          );
        },
      },
      {
        id: 'netAmountCents',
        accessorKey: 'netAmountCents',
        header: '凭证净额',
        size: 132,
        meta: {
          numeric: true,
          headerLabel: '凭证净额',
          csvFormatter: (v: SalesVoucher) => (v.netAmountCents / 100).toFixed(2),
        },
        cell: ({ row }) => {
          const v = row.original;
          const isNeg = v.netAmountCents < 0 || v.voucherType === 'SALES_RETURN';
          return (
            <TableMoneyCell
              cents={v.netAmountCents}
              tone={isNeg ? 'danger' : 'default'}
              sub={v.discountCents > 0 ? `含优 -${formatCents(v.discountCents)}` : undefined}
            />
          );
        },
      },
      {
        id: 'financeBill',
        header: '关联财务 AR / AP 单',
        size: 175,
        enableSorting: false,
        meta: { headerLabel: '关联财务单', csvExport: false },
        cell: ({ row }) => {
          const bill = resolveFinanceBill(row.original);
          if (!bill) {
            return <span className="text-xs text-slate-400">待财务记账</span>;
          }
          return (
            <div className="flex flex-col items-start gap-1">
              <DocLink
                docNo={bill.billNo}
                docType="RECEIVABLE_BILL"
                docId={bill.id}
                label={bill.direction === 'AP_REFUND' ? '财务应退单' : '财务应收单'}
              />
              <StatusPill
                tone={
                  bill.reconciliationStatus === 'MATCHED'
                    ? 'success'
                    : bill.reconciliationStatus === 'DIFF_PENDING'
                      ? 'warning'
                      : 'neutral'
                }
                size="sm"
              >
                {bill.direction === 'AP_REFUND' ? 'AP应退' : 'AR应收'} · {bill.reconciliationStatus}
              </StatusPill>
            </div>
          );
        },
      },
      {
        id: 'occurredAt',
        accessorKey: 'occurredAt',
        header: '发生时间',
        size: 142,
        meta: { mono: true, headerLabel: '发生时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.occurredAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 148,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const v = row.original;
          const bill = resolveFinanceBill(v);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'apportion',
                  label: 'SKU分摊',
                  tone: 'primary',
                  onClick: () => setDetailVoucher(v),
                },
                {
                  key: 'bill',
                  label: '财务单',
                  hidden: !bill,
                  onClick: () =>
                    bill &&
                    pushDrawer({
                      docType: 'RECEIVABLE_BILL',
                      docId: bill.id,
                      docNo: bill.billNo,
                      label: bill.direction === 'AP_REFUND' ? '应退单' : '应收单',
                    }),
                },
              ]}
            />
          );
        },
      },
    ],
    [
      activeTab,
      shopMap,
      whMap,
      orderMap,
      shouldMaskName,
      shouldMaskPhone,
      revealPlaintext,
      receivableBills,
      billByIdMap,
      pushDrawer,
    ],
  );

  const detailOrder = detailVoucher ? orderMap.get(detailVoucher.orderId) : undefined;
  const detailBill = detailVoucher ? resolveFinanceBill(detailVoucher) : undefined;
  const detailInvoices = detailVoucher
    ? invoices.filter((i) => i.orderId === detailVoucher.orderId)
    : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="销售单与销退单凭证"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleTogglePlaintext}>
              {revealPlaintext ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              {revealPlaintext ? '恢复脱敏展示' : '明文解密查看'}
            </Button>
            <Button variant="primary" size="sm" onClick={handleExportVouchersCsv}>
              <Download className="size-3.5" />
              导出业财凭证CSV
            </Button>
          </>
        }
      />

      {/* 2 Tab */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'SALES_OUTBOUND' | 'SALES_RETURN')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="SALES_OUTBOUND" badge={outboundVouchers.length} badgeTone="success">
            销售出库凭证
          </TabsTrigger>
          <TabsTrigger value="SALES_RETURN" badge={returnVouchers.length} badgeTone="danger">
            销售退货凭证
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <ProTable
        tableId={`orders-sales-vouchers-${activeTab}`}
        data={filteredVouchers}
        columns={columns}
        getRowId={(v) => v.id}
        searchPlaceholder="搜索凭证编号、销售单号、财务AR/AP单号、买家或SKU编码..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
        }}
        pinnedLeft={['voucherNo']}
        pinnedRight={['actions']}
        csvFileName={
          activeTab === 'SALES_OUTBOUND'
            ? 'qiangsheng_sales_outbound_vouchers'
            : 'qiangsheng_sales_return_vouchers'
        }
        onRowClick={(v) => setDetailVoucher(v)}
      />

      {/* 逐 SKU 分摊净价与业财联查明细弹窗 */}
      <Dialog open={Boolean(detailVoucher)} onOpenChange={(o) => !o && setDetailVoucher(null)}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="font-mono tabular-nums">{detailVoucher?.voucherNo}</span>
              <StatusPill
                tone={detailVoucher?.voucherType === 'SALES_RETURN' ? 'danger' : 'success'}
                size="sm"
              >
                {detailVoucher?.voucherType === 'SALES_RETURN' ? '销售退货凭证' : '销售出库凭证'}
              </StatusPill>
            </DialogTitle>
            <DialogDescription>
              逐SKU整数分摊净价核对（尾差末行兜底，零1分误差）与关联财务应收/应退、数电发票联查。
            </DialogDescription>
          </DialogHeader>
          {detailVoucher && (
            <DialogBody className="space-y-4">
              {/* 顶部摘要 */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <div className="text-[11px] text-slate-400">关联销售订单</div>
                  <div className="mt-0.5">
                    <DocLink
                      docNo={detailVoucher.orderNo}
                      docType="SALES_ORDER"
                      docId={detailVoucher.orderId}
                    />
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <div className="text-[11px] text-slate-400">关联财务 AR/AP 单</div>
                  <div className="mt-0.5">
                    {detailBill ? (
                      <DocLink
                        docNo={detailBill.billNo}
                        docType="RECEIVABLE_BILL"
                        docId={detailBill.id}
                      />
                    ) : (
                      <span className="text-slate-400">未生成</span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <div className="text-[11px] text-slate-400">仓库 / 店铺</div>
                  <div className="mt-0.5 font-medium text-slate-800 truncate">
                    {whMap.get(detailVoucher.warehouseId)?.name ?? detailVoucher.warehouseId}
                  </div>
                </div>
                <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2">
                  <div className="text-[11px] text-[#1664FF]">凭证核算净额</div>
                  <div
                    className={`mt-0.5 text-sm font-semibold tabular-nums ${
                      detailVoucher.netAmountCents < 0 ? 'text-rose-600' : 'text-[#1664FF]'
                    }`}
                  >
                    {formatCents(detailVoucher.netAmountCents)}
                  </div>
                </div>
              </div>

              {/* 买家归因与脱敏/明文展示 */}
              {detailOrder && (
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      买家：<strong>{maskName(detailOrder.buyerName, shouldMaskName)}</strong>
                    </span>
                    <span className="font-mono tabular-nums">
                      手机：
                      {revealPlaintext
                        ? detailOrder.buyerPhonePlain ?? detailOrder.buyerPhoneMasked
                        : maskPhone(detailOrder.buyerPhoneMasked, shouldMaskPhone)}
                    </span>
                    <span>
                      收件地：
                      {maskAddress(detailOrder.receiverAddress, shouldMaskPhone)}
                    </span>
                  </div>
                  <span className="text-slate-500">
                    渠道归因：{shopMap.get(detailOrder.shopId)?.name} ({detailOrder.platform})
                  </span>
                </div>
              )}

              {/* 逐 SKU 分摊净价表 */}
              <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-3 py-2">基础物料 / 礼盒来源</th>
                      <th className="px-3 py-2 text-right">数量</th>
                      <th className="px-3 py-2 text-right">标准单价</th>
                      <th className="px-3 py-2 text-right">分摊净价</th>
                      <th className="px-3 py-2 text-right">占比</th>
                      <th className="px-3 py-2">绑定 SN 唯一码</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(detailOrder?.items ?? []).map((item) => {
                      const totalApportioned = Math.max(
                        1,
                        (detailOrder?.items ?? []).reduce((s, i) => s + i.apportionedAmountCents, 0),
                      );
                      const pct = ((item.apportionedAmountCents / totalApportioned) * 100).toFixed(2);
                      return (
                        <tr key={item.lineId} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-semibold text-slate-900">
                              {item.baseMaterialCode}
                            </div>
                            <div className="text-[11px] text-slate-500">{item.materialName}</div>
                            {item.isFromBundle && item.bundleParentSkuCode && (
                              <span className="mt-0.5 inline-block rounded bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[11.5px] text-[#1664FF]">
                                拆自礼盒 {item.bundleParentSkuCode}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(item.qty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                            {formatCents(item.unitStandardPriceCents)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatCents(item.apportionedAmountCents)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                            {pct}%
                          </td>
                          <td className="px-3 py-2.5">
                            {item.assignedSns.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {item.assignedSns.map((sn) => (
                                  <DocLink key={sn} docNo={sn} docType="SN_ITEM" docId={sn} size="xs" />
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 关联数电发票 */}
              {detailInvoices.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-slate-600">关联数电发票：</span>
                  {detailInvoices.map((inv) => (
                    <div key={inv.id} className="inline-flex items-center gap-1.5">
                      <DocLink docNo={inv.docNo} docType="EINVOICE" docId={inv.id} size="xs" />
                      <StatusPill tone={inv.invoiceType === 'RED' ? 'danger' : 'success'} size="sm">
                        {inv.invoiceType === 'RED' ? '红票' : '蓝票'} · {inv.status}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              )}
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDetailVoucher(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
