import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  BadgePercent,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  TableTextCell,
  type BulkActionItem,
  type FilterFieldConfig,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { computeBundleAvailableQty } from '@/engine/inventoryEngine';
import {
  formatCents,
  formatDateTime,
  formatNumber,
  formatRatioPercent,
  parseSafeYuanToCents,
} from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { StoreProductListing } from '@/types';
import {
  centsToYuanText,
  DrawerKvGrid,
  DrawerSection,
  formatMarginPercent,
  FormField,
  notifyActionResult,
  PLATFORM_META,
  SYNC_STATUS_META,
  updateProductSlice,
  yuanTextToCents,
} from './productUtils';

type PriceAdjustMode = 'FIXED' | 'DELTA' | 'DISCOUNT_PERCENT';

export function StoreProductsPage() {
  const fullStore = useOmsStore();
  const omsState = useMemo(() => extractOmsState(fullStore), [fullStore]);
  const storeProducts = fullStore.product.storeProducts;
  const salesProducts = fullStore.product.salesProducts;
  const shops = fullStore.master.shops;
  const shopMirrors = fullStore.inventory.shopMirrors;
  const auditLogs = fullStore.ops.auditLogs;
  const dispatch = fullStore.dispatch;
  const pushToast = useUiStore((s) => s.pushToast);

  const [statusTab, setStatusTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('detail');

  // 单条/批量调价模拟弹窗
  const [priceTargets, setPriceTargets] = useState<StoreProductListing[]>([]);
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [adjustMode, setAdjustMode] = useState<PriceAdjustMode>('DELTA');
  const [adjustInput, setAdjustInput] = useState('-10.00');
  const [enforceMinLimit, setEnforceMinLimit] = useState(true);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const salesSkuMap = useMemo(
    () => new Map(salesProducts.map((p) => [p.skuCode, p])),
    [salesProducts],
  );
  const mirrorByShopSku = useMemo(
    () =>
      new Map(shopMirrors.map((m) => [`${m.shopId}::${m.salesProductSkuCode}`, m])),
    [shopMirrors],
  );

  const getMirrorForListing = (row: StoreProductListing) =>
    mirrorByShopSku.get(`${row.shopId}::${row.salesProductSkuCode}`);

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部在售目录', count: storeProducts.length },
      {
        key: 'ON_SALE',
        label: '出售中',
        count: storeProducts.filter((p) => p.shelfStatus === 'ON_SALE').length,
        tone: 'success',
      },
      {
        key: 'IN_STOCK_OFF_SHELF',
        label: '仓库中下架',
        count: storeProducts.filter((p) => p.shelfStatus === 'IN_STOCK_OFF_SHELF').length,
        tone: 'neutral',
      },
      {
        key: 'PRICE_FAILED',
        label: '价格同步失败',
        count: storeProducts.filter((p) => p.priceSyncStatus === 'FAILED').length,
        tone: 'danger',
      },
      {
        key: 'EXCEPTION',
        label: '异常预警商品',
        count: storeProducts.filter((p) => p.hasException).length,
        tone: 'warning',
      },
    ],
    [storeProducts],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'platform',
        label: '渠道平台',
        type: 'select',
        options: (Object.keys(PLATFORM_META) as Array<keyof typeof PLATFORM_META>).map((k) => ({
          label: PLATFORM_META[k].label,
          value: k,
        })),
      },
      {
        key: 'autoSyncInventory',
        label: '库存自同步',
        type: 'select',
        options: [
          { label: '已开启自动同步', value: 'ON' },
          { label: '已暂停同步', value: 'OFF' },
        ],
      },
    ],
    [shops],
  );

  const filteredData = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    return storeProducts.filter((item) => {
      if (statusTab === 'ON_SALE' && item.shelfStatus !== 'ON_SALE') return false;
      if (statusTab === 'IN_STOCK_OFF_SHELF' && item.shelfStatus !== 'IN_STOCK_OFF_SHELF') {
        return false;
      }
      if (statusTab === 'PRICE_FAILED' && item.priceSyncStatus !== 'FAILED') return false;
      if (statusTab === 'EXCEPTION' && !item.hasException) return false;
      if (filterValues.shopId && item.shopId !== filterValues.shopId) return false;
      if (filterValues.platform && item.platform !== filterValues.platform) return false;
      if (filterValues.autoSyncInventory === 'ON' && !item.autoSyncInventory) return false;
      if (filterValues.autoSyncInventory === 'OFF' && item.autoSyncInventory) return false;
      if (!q) return true;
      return (
        item.salesProductSkuCode.toLowerCase().includes(q) ||
        item.platformOuterSkuId.toLowerCase().includes(q) ||
        item.productTitle.toLowerCase().includes(q) ||
        (shopMap.get(item.shopId)?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [storeProducts, statusTab, filterValues, searchValue, shopMap]);

  const handleToggleAutoSync = (row: StoreProductListing, enabled: boolean) => {
    const mirror = getMirrorForListing(row);
    if (mirror) {
      dispatch({
        type: 'INVENTORY_TOGGLE_SHOP_SYNC',
        mirrorId: mirror.id,
        enabled,
        operator: '店铺目录运营',
      });
    }
    updateProductSlice(
      (prev) => ({
        ...prev,
        storeProducts: prev.storeProducts.map((p) =>
          p.id === row.id
            ? { ...p, autoSyncInventory: enabled, updatedAt: new Date().toISOString() }
            : p,
        ),
      }),
      {
        action: 'STORE_PRODUCT_TOGGLE_INVENTORY_SYNC',
        summary: `${enabled ? '开启' : '关闭'} ${shopMap.get(row.shopId)?.name ?? row.shopId} 的 ${
          row.salesProductSkuCode
        } 库存自动同步`,
      },
    );
    pushToast({
      tone: 'success',
      title: enabled ? '已开启库存自动同步' : '已暂停库存自动同步',
      description: `${row.salesProductSkuCode}（${shopMap.get(row.shopId)?.name ?? row.shopId}）${
        mirror ? '已同步联动五层库存店铺镜像开关。' : '已更新目录配置。'
      }`,
    });
  };

  const handleToggleShelf = (rows: StoreProductListing[], targetStatus: 'ON_SALE' | 'IN_STOCK_OFF_SHELF') => {
    const ids = new Set(rows.map((r) => r.id));
    updateProductSlice(
      (prev) => ({
        ...prev,
        storeProducts: prev.storeProducts.map((p) =>
          ids.has(p.id)
            ? { ...p, shelfStatus: targetStatus, updatedAt: new Date().toISOString() }
            : p,
        ),
      }),
      {
        action: targetStatus === 'ON_SALE' ? 'STORE_PRODUCT_ON_SALE' : 'STORE_PRODUCT_OFF_SHELF',
        summary: `批量${targetStatus === 'ON_SALE' ? '上架' : '下架'} ${rows.length} 条店铺在售商品`,
      },
    );
    pushToast({
      tone: 'success',
      title: targetStatus === 'ON_SALE' ? '模拟上架推送成功' : '模拟下架推送成功',
      description: `已将 ${rows.length} 条店铺在售目录置为「${
        targetStatus === 'ON_SALE' ? '出售中' : '仓库中下架'
      }」。`,
    });
  };

  const handleRetryPriceSync = (row: StoreProductListing) => {
    updateProductSlice(
      (prev) => ({
        ...prev,
        storeProducts: prev.storeProducts.map((p) =>
          p.id === row.id
            ? {
                ...p,
                priceSyncStatus: 'SYNCED',
                hasException: false,
                exceptionReason: undefined,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      }),
      {
        action: 'STORE_PRODUCT_PRICE_SYNC_RETRY',
        summary: `重推 ${row.platformOuterSkuId} 售价 ${formatCents(row.salePriceCents)} 至平台成功`,
      },
    );
    pushToast({
      tone: 'success',
      title: '价格重推平台成功',
      description: `${row.platformOuterSkuId} 售价 ${formatCents(row.salePriceCents)} 已同步对齐。`,
    });
  };

  const openPriceDialog = (rows: StoreProductListing[]) => {
    setPriceTargets(rows);
    if (rows.length === 1) {
      setAdjustMode('FIXED');
      setAdjustInput(centsToYuanText(rows[0].salePriceCents));
    } else {
      setAdjustMode('DELTA');
      setAdjustInput('-10.00');
    }
    setEnforceMinLimit(true);
    setPriceModalOpen(true);
  };

  // 计算批量调价预览
  const pricePreviewRows = useMemo(() => {
    const rawNum = Number.parseFloat(adjustInput);
    return priceTargets.map((row) => {
      const sp = salesSkuMap.get(row.salesProductSkuCode);
      const minLimit = sp?.minLimitPriceCents ?? row.costPriceCents;
      let nextPrice = row.salePriceCents;
      if (Number.isFinite(rawNum)) {
        if (adjustMode === 'FIXED') {
          nextPrice = yuanTextToCents(adjustInput);
        } else if (adjustMode === 'DELTA') {
          nextPrice = Math.max(100, row.salePriceCents + Math.round(rawNum * 100));
        } else {
          nextPrice = Math.max(100, Math.round((row.salePriceCents * rawNum) / 100));
        }
      }
      const breachesLimit = nextPrice < minLimit;
      return {
        row,
        minLimit,
        nextPrice,
        breachesLimit,
      };
    });
  }, [priceTargets, adjustMode, adjustInput, salesSkuMap]);

  const anyPriceBreach = pricePreviewRows.some((r) => r.breachesLimit);

  const handleConfirmBatchPrice = () => {
    if (adjustMode === 'FIXED') {
      const parsed = parseSafeYuanToCents(adjustInput);
      if (!parsed.ok) {
        pushToast({
          tone: 'warning',
          title: '统一调价金额无效',
          description: parsed.error ?? '请输入合法的非负售价金额',
        });
        return;
      }
    } else if (adjustMode === 'DELTA') {
      const parsed = parseSafeYuanToCents(adjustInput, { allowNegative: true });
      if (!parsed.ok) {
        pushToast({
          tone: 'warning',
          title: '调价幅度无效',
          description: parsed.error ?? '请输入合法的有限调价金额',
        });
        return;
      }
    } else {
      const pct = Number(adjustInput.trim());
      if (!adjustInput.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 1000) {
        pushToast({
          tone: 'warning',
          title: '调价百分比无效',
          description: '请输入 (0, 1000] 之间的有效百分比数值',
        });
        return;
      }
    }
    if (enforceMinLimit && anyPriceBreach) {
      pushToast({
        tone: 'error',
        title: '触发最低限价红线阻断',
        description: '存在调后售价低于销售SKU最低限价保护的商品，请提高调价金额或关闭保护校验。',
      });
      return;
    }
    const priceById = new Map(pricePreviewRows.map((p) => [p.row.id, p.nextPrice]));
    updateProductSlice(
      (prev) => ({
        ...prev,
        storeProducts: prev.storeProducts.map((item) => {
          const nextPrice = priceById.get(item.id);
          if (nextPrice === undefined) return item;
          return {
            ...item,
            salePriceCents: nextPrice,
            priceSyncStatus: 'SYNCED',
            hasException: item.priceSyncStatus === 'FAILED' ? false : item.hasException,
            exceptionReason:
              item.priceSyncStatus === 'FAILED' ? undefined : item.exceptionReason,
            updatedAt: new Date().toISOString(),
          };
        }),
      }),
      {
        action: 'STORE_PRODUCT_BATCH_PRICE_ADJUST',
        summary: `批量调价模拟完成（涉及 ${pricePreviewRows.length} 条店铺在售商品）`,
      },
    );
    setPriceModalOpen(false);
    pushToast({
      tone: 'success',
      title: `已完成 ${pricePreviewRows.length} 条商品调价并模拟推送平台`,
      description: '店铺目录售价与价格同步状态已实时更新。',
    });
  };

  const bulkActions = useMemo<BulkActionItem<StoreProductListing>[]>(
    () => [
      {
        key: 'bulk-price',
        label: '批量调价模拟',
        icon: <BadgePercent />,
        variant: 'primary',
        onClick: (rows, clear) => {
          openPriceDialog(rows);
          clear();
        },
      },
      {
        key: 'bulk-on-sale',
        label: '批量上架',
        icon: <ArrowUpFromLine />,
        onClick: (rows, clear) => {
          handleToggleShelf(rows, 'ON_SALE');
          clear();
        },
      },
      {
        key: 'bulk-off-shelf',
        label: '批量下架',
        icon: <ArrowDownToLine />,
        onClick: (rows, clear) => {
          handleToggleShelf(rows, 'IN_STOCK_OFF_SHELF');
          clear();
        },
      },
      {
        key: 'bulk-sync-on',
        label: '开启库存自同步',
        onClick: (rows, clear) => {
          for (const r of rows) {
            if (!r.autoSyncInventory) handleToggleAutoSync(r, true);
          }
          clear();
        },
      },
    ],
    [shopMap, mirrorByShopSku],
  );

  const columns = useMemo<ColumnDef<StoreProductListing>[]>(
    () => [
      {
        id: 'shop',
        header: '销售店铺',
        size: 168,
        accessorFn: (r) => shopMap.get(r.shopId)?.name ?? r.shopId,
        cell: ({ row }) => (
          <TableTextCell primary={shopMap.get(row.original.shopId)?.name ?? row.original.shopId} />
        ),
      },
      {
        accessorKey: 'salesProductSkuCode',
        header: '销售SKU / 外部编码',
        size: 180,
        meta: { mono: true, headerLabel: '销售SKU' } satisfies ProColumnMeta<StoreProductListing>,
        cell: ({ row }) => (
          <TableTextCell
            primary={row.original.salesProductSkuCode}
            sub={row.original.platformOuterSkuId}
            mono
            onClick={() => {
              setDrawerId(row.original.id);
              setDrawerTab('detail');
            }}
          />
        ),
      },
      {
        accessorKey: 'productTitle',
        header: '店铺商品标题与异常标记',
        size: 255,
        cell: ({ row }) => (
          <TableTextCell
            primary={row.original.productTitle}
            sub={row.original.hasException ? row.original.exceptionReason : undefined}
            subTone="danger"
          />
        ),
      },
      {
        accessorKey: 'costPriceCents',
        header: '进价',
        size: 95,
        meta: { numeric: true, headerLabel: '进价' } satisfies ProColumnMeta<StoreProductListing>,
        cell: ({ row }) => <TableMoneyCell cents={row.original.costPriceCents} tone="secondary" />,
      },
      {
        accessorKey: 'tagPriceCents',
        header: '吊牌价',
        size: 95,
        meta: { numeric: true, headerLabel: '吊牌价' } satisfies ProColumnMeta<StoreProductListing>,
        cell: ({ row }) => (
          <TableMoneyCell cents={row.original.tagPriceCents} tone="muted" strikethrough />
        ),
      },
      {
        accessorKey: 'salePriceCents',
        header: '在售价格',
        size: 115,
        meta: { numeric: true, headerLabel: '在售价格' } satisfies ProColumnMeta<StoreProductListing>,
        cell: ({ row }) => (
          <TableMoneyCell
            cents={row.original.salePriceCents}
            sub={`毛利 ${formatMarginPercent(row.original.salePriceCents, row.original.costPriceCents)}`}
          />
        ),
      },
      {
        id: 'liveStock',
        header: '实时镜像可售',
        size: 120,
        meta: { numeric: true, headerLabel: '实时镜像可售' } satisfies ProColumnMeta<StoreProductListing>,
        accessorFn: (row) => {
          const mirror = getMirrorForListing(row);
          if (mirror) return mirror.publishedQty;
          const sp = salesSkuMap.get(row.salesProductSkuCode);
          return sp ? computeBundleAvailableQty(omsState, sp) : 0;
        },
        cell: ({ row, getValue }) => {
          const mirror = getMirrorForListing(row.original);
          const qty = getValue<number>();
          return (
            <TableMoneyCell
              value={formatNumber(qty)}
              tone={qty === 0 ? 'danger' : 'default'}
              sub={
                mirror
                  ? `池 ${formatNumber(mirror.basePoolAvailableQty)} · λ=${mirror.ladderFactor}`
                  : undefined
              }
            />
          );
        },
      },
      {
        accessorKey: 'shelfStatus',
        header: '上下架态',
        size: 105,
        cell: ({ row }) => (
          <StatusPill tone={row.original.shelfStatus === 'ON_SALE' ? 'success' : 'neutral'} dot>
            {row.original.shelfStatus === 'ON_SALE' ? '出售中' : '仓库下架'}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'priceSyncStatus',
        header: '价格同步态',
        size: 115,
        cell: ({ row }) => {
          const meta = SYNC_STATUS_META[row.original.priceSyncStatus];
          return (
            <StatusPill
              tone={meta.tone}
              dot
              pulse={row.original.priceSyncStatus === 'FAILED'}
            >
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'autoSyncInventory',
        header: '库存自同步',
        size: 110,
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1.5" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.autoSyncInventory}
              onCheckedChange={(checked) => handleToggleAutoSync(row.original, checked)}
            />
            <span className="text-xs text-slate-500">
              {row.original.autoSyncInventory ? '开' : '关'}
            </span>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 160,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<StoreProductListing>,
        cell: ({ row }) => (
          <TableActions
            items={[
              row.original.priceSyncStatus === 'FAILED'
                ? {
                    key: 'retry',
                    label: '重推价格',
                    tone: 'danger',
                    onClick: () => handleRetryPriceSync(row.original),
                  }
                : {
                    key: 'adjust',
                    label: '调价',
                    tone: 'primary',
                    onClick: () => openPriceDialog([row.original]),
                  },
              {
                key: 'stock',
                label: '可售',
                tone: 'secondary',
                onClick: () => {
                  setDrawerId(row.original.id);
                  setDrawerTab('stock');
                },
              },
            ]}
          />
        ),
      },
    ],
    [shopMap, salesSkuMap, mirrorByShopSku, omsState],
  );

  const inspectedItem = useMemo(
    () => storeProducts.find((p) => p.id === drawerId) ?? null,
    [storeProducts, drawerId],
  );
  const inspectedMirror = inspectedItem ? getMirrorForListing(inspectedItem) : undefined;
  const inspectedSalesProduct = inspectedItem
    ? salesSkuMap.get(inspectedItem.salesProductSkuCode)
    : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title="店铺商品在售目录"
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const res = dispatch({
                  type: 'INVENTORY_RECALC_SHOP_MIRRORS',
                  operator: '店铺目录重算',
                });
                notifyActionResult(res, '全店实时可售镜像已重算');
              }}
            >
              <RefreshCw />
              刷新全店实时可售镜像
            </Button>
            <Button
              size="sm"
              onClick={() => openPriceDialog(filteredData.slice(0, 5))}
            >
              <BadgePercent />
              批量调价模拟
            </Button>
          </div>
        }
      />

      <ProTable
        tableId="product-store-products"
        data={filteredData}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={statusTab}
        onStatusTabChange={setStatusTab}
        searchPlaceholder="搜索店铺名、销售SKU、外部编码或商品标题..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setStatusTab('ALL');
          setSearchValue('');
          setFilterValues({});
        }}
        pinnedLeft={['shop', 'salesProductSkuCode']}
        pinnedRight={['actions']}
        enableRowSelection
        bulkActions={bulkActions}
        csvFileName="强盛科技_店铺商品在售目录"
        onRowClick={(row) => {
          setDrawerId(row.id);
          setDrawerTab('detail');
        }}
      />

      {/* 批量/单条调价模拟弹窗 */}
      <Dialog open={priceModalOpen} onOpenChange={setPriceModalOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>店铺商品调价模拟与平台推送（{priceTargets.length} 条）</DialogTitle>
            <DialogDescription>
              支持固定定价、金额增减或百分比折扣，内置强盛控价最低限价保护校验
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label="调价方式">
                <Select
                  value={adjustMode}
                  onValueChange={(v) => setAdjustMode(v as PriceAdjustMode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FIXED">统一设固定售价 (元)</SelectItem>
                    <SelectItem value="DELTA">按原售价增减金额 (元)</SelectItem>
                    <SelectItem value="DISCOUNT_PERCENT">按原售价折扣占比 (%)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label={
                  adjustMode === 'FIXED'
                    ? '目标售价 (元)'
                    : adjustMode === 'DELTA'
                      ? '增减金额 (如 -10 或 +20)'
                      : '折扣百分比 (如 95 代表95折)'
                }
                required
              >
                <Input
                  type="number"
                  step={adjustMode === 'DISCOUNT_PERCENT' ? '1' : '0.01'}
                  mono
                  value={adjustInput}
                  onChange={(e) => setAdjustInput(e.target.value)}
                />
              </FormField>
              <div className="flex items-end">
                <div className="flex w-full items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <span className="text-xs font-medium text-slate-700">最低限价红线阻断</span>
                  <Switch
                    size="sm"
                    checked={enforceMinLimit}
                    onCheckedChange={setEnforceMinLimit}
                  />
                </div>
              </div>
            </div>

            {anyPriceBreach && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertTriangle className="size-4 shrink-0 text-rose-600" />
                <span>
                  检测到部分商品调后售价低于销售SKU最低限价保护线！
                  {enforceMinLimit ? '当前已开启红线阻断，禁止提交。' : '已手动放行，请谨慎操作。'}
                </span>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200/80">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                    <th className="px-3 py-2">店铺 / SKU</th>
                    <th className="px-3 py-2 text-right">当前售价</th>
                    <th className="px-3 py-2 text-right">最低限价</th>
                    <th className="px-3 py-2 text-right">调后预览价</th>
                    <th className="px-3 py-2 text-center">校验</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pricePreviewRows.map(({ row, minLimit, nextPrice, breachesLimit }) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2">
                        <div className="font-mono font-semibold text-slate-800">
                          {row.salesProductSkuCode}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {shopMap.get(row.shopId)?.name ?? row.shopId}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                        {formatCents(row.salePriceCents)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-[12.5px] text-[#4E5969]">
                        {formatCents(minLimit)}
                      </td>
                      <td
                        className={[
                          'px-3 py-2 text-right text-[12.5px] font-medium tabular-nums',
                          breachesLimit ? 'text-[#CB2634]' : 'text-[#1664FF]',
                        ].join(' ')}
                      >
                        {formatCents(nextPrice)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {breachesLimit ? (
                          <StatusPill tone="danger" size="sm">
                            低于限价
                          </StatusPill>
                        ) : (
                          <StatusPill tone="success" size="sm">
                            合规
                          </StatusPill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPriceModalOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={enforceMinLimit && anyPriceBreach}
              onClick={handleConfirmBatchPrice}
            >
              确认调价并模拟推送
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 店铺商品详情与实时可售抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedItem)}
        onOpenChange={(open) => !open && setDrawerId(null)}
        size="md"
        title={inspectedItem?.productTitle ?? '店铺在售商品详情'}
        docNo={inspectedItem?.platformOuterSkuId}
        status={
          inspectedItem && (
            <StatusPill
              tone={inspectedItem.shelfStatus === 'ON_SALE' ? 'success' : 'neutral'}
              dot
            >
              {inspectedItem.shelfStatus === 'ON_SALE' ? '出售中' : '仓库中下架'}
            </StatusPill>
          )
        }
        headerActions={
          inspectedItem && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                setDrawerId(null);
                openPriceDialog([inspectedItem]);
              }}
            >
              调价模拟
            </Button>
          )
        }
      >
        {inspectedItem && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="detail">商品与价格</TabsTrigger>
              <TabsTrigger value="stock">实时可售快览</TabsTrigger>
              <TabsTrigger value="logs">同步与日志</TabsTrigger>
            </TabsList>

            <TabsContent value="detail" className="space-y-3.5">
              {inspectedItem.hasException && inspectedItem.exceptionReason && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/75 p-3 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-semibold">当前商品异常提示</div>
                    <div className="mt-0.5">{inspectedItem.exceptionReason}</div>
                  </div>
                </div>
              )}
              <DrawerSection title="店铺商品基础与价格毛利">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    {
                      label: '所属店铺',
                      value: shopMap.get(inspectedItem.shopId)?.name ?? inspectedItem.shopId,
                    },
                    { label: '本地销售 SKU', value: inspectedItem.salesProductSkuCode, mono: true },
                    { label: '平台外部编码', value: inspectedItem.platformOuterSkuId, mono: true },
                    {
                      label: '采购进价',
                      value: formatCents(inspectedItem.costPriceCents),
                      mono: true,
                    },
                    {
                      label: '吊牌价',
                      value: formatCents(inspectedItem.tagPriceCents),
                      mono: true,
                    },
                    {
                      label: '当前在售价',
                      value: (
                        <span className="font-semibold text-[#1664FF]">
                          {formatCents(inspectedItem.salePriceCents)}
                        </span>
                      ),
                      mono: true,
                    },
                    {
                      label: '最低限价保护',
                      value: inspectedSalesProduct?.minLimitPriceCents
                        ? formatCents(inspectedSalesProduct.minLimitPriceCents)
                        : '-',
                      mono: true,
                    },
                    {
                      label: '预估毛利率',
                      value: (
                        <span className="font-semibold text-emerald-600">
                          {formatMarginPercent(
                            inspectedItem.salePriceCents,
                            inspectedItem.costPriceCents,
                          )}
                        </span>
                      ),
                      mono: true,
                    },
                    {
                      label: '价格同步态',
                      value: (
                        <StatusPill tone={SYNC_STATUS_META[inspectedItem.priceSyncStatus].tone} dot size="sm">
                          {SYNC_STATUS_META[inspectedItem.priceSyncStatus].label}
                        </StatusPill>
                      ),
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="stock" className="space-y-3.5">
              <DrawerSection
                title="五层库存 L4 店铺同步镜像快览"
                extra={
                  <div className="inline-flex items-center gap-1.5 text-xs">
                    <span className="text-slate-500">库存自同步</span>
                    <Switch
                      size="sm"
                      checked={inspectedItem.autoSyncInventory}
                      onCheckedChange={(checked) => handleToggleAutoSync(inspectedItem, checked)}
                    />
                  </div>
                }
              >
                {inspectedMirror ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-[11px] text-slate-400">L3 可发布池</div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-800">
                          {formatNumber(inspectedMirror.basePoolAvailableQty)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-[11px] text-slate-400">渠道分配比例</div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-800">
                          {formatRatioPercent(inspectedMirror.channelRatio, 0)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-[11px] text-slate-400">阶梯防超卖 λ</div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-amber-700">
                          ×{inspectedMirror.ladderFactor}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] p-2.5">
                        <div className="text-[11px] text-[#1664FF]">L4 实际发布量</div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#1664FF]">
                          {formatNumber(inspectedMirror.publishedQty)}
                        </div>
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 font-mono text-[11px] text-slate-600">
                      公式穿透：max(0, ⌊{inspectedMirror.basePoolAvailableQty} ×{' '}
                      {inspectedMirror.channelRatio} × {inspectedMirror.ladderFactor}⌋ - 安全库存{' '}
                      {inspectedMirror.shopSafetyStockQty}) ={' '}
                      <strong className="text-[#1664FF]">{inspectedMirror.publishedQty}</strong>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      当前全仓估算可售：
                      <strong className="font-mono text-slate-800">
                        {inspectedSalesProduct
                          ? formatNumber(computeBundleAvailableQty(omsState, inspectedSalesProduct))
                          : 0}
                      </strong>
                    </span>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        notifyActionResult(
                          dispatch({
                            type: 'INVENTORY_RECALC_SHOP_MIRRORS',
                            shopId: inspectedItem.shopId,
                          }),
                          '店铺镜像已重算',
                        )
                      }
                    >
                      立即生成店铺镜像
                    </Button>
                  </div>
                )}
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <DrawerSection title="价格与库存同步日志">
                <div className="space-y-2">
                  {auditLogs
                    .filter(
                      (l) =>
                        l.summary.includes(inspectedItem.salesProductSkuCode) ||
                        l.summary.includes(inspectedItem.platformOuterSkuId),
                    )
                    .slice(0, 8)
                    .map((log) => (
                      <div key={log.id} className="flex items-start justify-between gap-2 text-xs">
                        <span className="text-slate-700">{log.summary}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  <div className="flex items-center gap-1.5 pt-2 text-[11px] text-slate-400">
                    <CheckCircle2 className="size-3.5 text-emerald-500" />
                    <span>最近更新时间：{formatDateTime(inspectedItem.updatedAt)}</span>
                  </div>
                </div>
              </DrawerSection>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
