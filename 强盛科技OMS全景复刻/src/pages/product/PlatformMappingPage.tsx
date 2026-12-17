import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  CheckCircle2,
  DownloadCloud,
  FolderGit2,
  Link2,
  SearchCheck,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  TableTextCell,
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
  DocLink,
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
import { formatCents, formatDateTime } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { PlatformSkuMapping, SalesOrder, SalesProduct } from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  FormField,
  MATCH_STATUS_META,
  PLATFORM_META,
  updateProductSlice,
} from './productUtils';

interface CategorySpecMappingRow {
  id: string;
  platform: PlatformSkuMapping['platform'];
  platformCategoryName: string;
  platformSpecName: string;
  sampleOuterSkuId: string;
  localCategoryId: string;
  mappedCount: number;
}

/** 按平台商品标题智能推荐最匹配的本地销售SKU */
function suggestLocalSalesSku(
  mapping: PlatformSkuMapping,
  salesProducts: SalesProduct[],
): SalesProduct | undefined {
  const title = mapping.platformTitle.toLowerCase();
  if (title.includes('盲盒') || title.includes('福袋')) {
    return salesProducts.find((p) => p.skuCode === 'SP-LUCKY-GEEK');
  }
  if (title.includes('集线器') || title.includes('hub')) {
    return salesProducts.find((p) => p.skuCode === 'SP-HUB-MINI');
  }
  if (title.includes('140w') || title.includes('氮化镓')) {
    return salesProducts.find((p) => p.skuCode === 'SP-GAN-140W');
  }
  if (title.includes('qi2') || title.includes('无线充')) {
    return salesProducts.find((p) => p.skuCode === 'SP-MAG-QI2');
  }
  if (title.includes('扩展坞') || title.includes('usb4')) {
    return salesProducts.find((p) => p.skuCode === 'SP-DOCK-USB4');
  }
  if (title.includes('移动电源') || title.includes('20000')) {
    return salesProducts.find((p) => p.skuCode === 'SP-PB-20K');
  }
  if (title.includes('礼盒') || title.includes('套装')) {
    return salesProducts.find((p) => p.skuCode === 'SP-BUNDLE-TRAVEL');
  }
  if (title.includes('延保') || title.includes('care')) {
    return salesProducts.find((p) => p.skuCode === 'SP-CARD-CARE');
  }
  return salesProducts[0];
}

export function PlatformMappingPage() {
  const mappings = useOmsStore((s) => s.product.platformSkuMappings);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const categories = useOmsStore((s) => s.product.categories);
  const shops = useOmsStore((s) => s.master.shops);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'sku-mapping' | 'cat-spec'>('sku-mapping');
  const [statusTab, setStatusTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 手工绑定弹窗
  const [bindTarget, setBindTarget] = useState<PlatformSkuMapping | null>(null);
  const [bindSkuCode, setBindSkuCode] = useState('');

  // 最近一次修复异常订单联动回执
  const [lastCascadeReceipt, setLastCascadeReceipt] = useState<{
    outerSkuId: string;
    localSkuCode: string;
    fixedOrders: SalesOrder[];
  } | null>(null);

  // 详情抽屉
  const [drawerMappingId, setDrawerMappingId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('snapshot');

  // Tab2 平台类目本地对照自定义覆盖
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, string>>({});

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const salesSkuMap = useMemo(
    () => new Map(salesProducts.map((p) => [p.skuCode, p])),
    [salesProducts],
  );
  const leafCategories = useMemo(
    () => categories.filter((c) => c.level >= 2),
    [categories],
  );

  // 关联受阻异常订单查找
  const getBlockedOrdersForMapping = (mapping: PlatformSkuMapping): SalesOrder[] =>
    salesOrders.filter(
      (o) =>
        o.status === 'EXCEPTION' &&
        o.shopId === mapping.shopId &&
        (o.exceptionReason?.includes('映射') ||
          o.exceptionReason?.includes(mapping.platformOuterSkuId) ||
          o.items.some((it) => it.salesProductSkuCode === mapping.platformOuterSkuId)),
    );

  const allUnmappedMappings = useMemo(
    () => mappings.filter((m) => m.matchStatus === 'UNMAPPED'),
    [mappings],
  );

  const allMappingBlockedOrders = useMemo(
    () =>
      salesOrders.filter(
        (o) =>
          o.status === 'EXCEPTION' &&
          (o.exceptionReason?.includes('映射') ||
            allUnmappedMappings.some(
              (m) =>
                m.shopId === o.shopId &&
                (o.exceptionReason?.includes(m.platformOuterSkuId) ||
                  o.items.some((it) => it.salesProductSkuCode === m.platformOuterSkuId)),
            )),
      ),
    [salesOrders, allUnmappedMappings],
  );

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部映射', count: mappings.length },
      {
        key: 'UNMAPPED',
        label: '未匹配失败',
        count: mappings.filter((m) => m.matchStatus === 'UNMAPPED').length,
        tone: 'danger',
      },
      {
        key: 'MATCHED',
        label: '已匹配',
        count: mappings.filter((m) => m.matchStatus === 'MATCHED').length,
        tone: 'success',
      },
      {
        key: 'CONFLICT',
        label: '编码冲突',
        count: mappings.filter((m) => m.matchStatus === 'CONFLICT').length,
        tone: 'warning',
      },
    ],
    [mappings],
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
        label: '销售平台',
        type: 'select',
        options: (Object.keys(PLATFORM_META) as Array<keyof typeof PLATFORM_META>).map((k) => ({
          label: PLATFORM_META[k].label,
          value: k,
        })),
      },
    ],
    [shops],
  );

  const filteredMappings = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    return mappings.filter((m) => {
      if (statusTab !== 'ALL' && m.matchStatus !== statusTab) return false;
      if (filterValues.shopId && m.shopId !== filterValues.shopId) return false;
      if (filterValues.platform && m.platform !== filterValues.platform) return false;
      if (!q) return true;
      return (
        m.platformOuterSkuId.toLowerCase().includes(q) ||
        m.platformTitle.toLowerCase().includes(q) ||
        m.salesProductSkuCode.toLowerCase().includes(q) ||
        (m.platformOuterItemId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [mappings, statusTab, filterValues, searchValue]);

  const openBindDialog = (mapping: PlatformSkuMapping) => {
    setBindTarget(mapping);
    if (mapping.salesProductSkuCode && salesSkuMap.has(mapping.salesProductSkuCode)) {
      setBindSkuCode(mapping.salesProductSkuCode);
    } else {
      const suggested = suggestLocalSalesSku(mapping, salesProducts);
      setBindSkuCode(suggested?.skuCode ?? salesProducts[0]?.skuCode ?? '');
    }
  };

  const handleConfirmBind = () => {
    if (!bindTarget || !bindSkuCode) return;
    const preBlockedIds = getBlockedOrdersForMapping(bindTarget).map((o) => o.id);

    const res = dispatch<{ mapping: PlatformSkuMapping; fixedOrders: number }>({
      type: 'PRODUCT_BIND_PLATFORM_MAPPING',
      mappingId: bindTarget.id,
      salesProductSkuCode: bindSkuCode,
      operator: '商品运营',
    });

    if (res.ok) {
      const latestOrders = useOmsStore.getState().orders.salesOrders;
      const updatedFixedOrders = latestOrders.filter((o) => preBlockedIds.includes(o.id));
      if (updatedFixedOrders.length > 0 || (res.data?.fixedOrders ?? 0) > 0) {
        setLastCascadeReceipt({
          outerSkuId: bindTarget.platformOuterSkuId,
          localSkuCode: bindSkuCode,
          fixedOrders: updatedFixedOrders,
        });
      }
      pushToast({
        tone: 'success',
        title:
          (res.data?.fixedOrders ?? 0) > 0
            ? `绑定成功并自动修复 ${res.data?.fixedOrders} 笔异常订单`
            : '平台 SKU 手工绑定成功',
        description: res.message,
      });
      setBindTarget(null);
    } else {
      pushToast({ tone: 'error', title: '绑定失败', description: res.message });
    }
  };

  const handleUnbindMapping = (mapping: PlatformSkuMapping) => {
    updateProductSlice(
      (prev) => ({
        ...prev,
        platformSkuMappings: prev.platformSkuMappings.map((m) =>
          m.id === mapping.id
            ? {
                ...m,
                salesProductSkuCode: '',
                matchStatus: 'UNMAPPED',
                autoSyncInventory: false,
                updatedAt: new Date().toISOString(),
              }
            : m,
        ),
      }),
      {
        action: 'PLATFORM_MAPPING_UNBOUND',
        summary: `解绑平台外部SKU ${mapping.platformOuterSkuId}（已回退为未匹配态）`,
      },
    );
    pushToast({
      tone: 'warning',
      title: '已解除本地 SKU 映射',
      description: `${mapping.platformOuterSkuId} 已置为 UNMAPPED 未匹配态并暂停库存同步。`,
    });
  };

  const handleMockPullPlatformGoods = () => {
    const seq = mappings.length + 1;
    const newRec: PlatformSkuMapping = {
      id: `MAP-PULL-${Date.now()}`,
      shopId: 'SHOP-TM-01',
      platform: 'TMALL',
      platformOuterSkuId: `TM-OUTER-NEW-${900 + seq}`,
      platformOuterItemId: `768300${seq}`,
      platformTitle: `【新拉取活动款】强盛140W氮化镓旅行快充套装(${seq})`,
      platformSpecName: '曜石黑/双十二限定',
      platformCategoryName: '手机配件/充电器',
      salesProductSkuCode: '',
      matchStatus: 'UNMAPPED',
      autoSyncInventory: false,
      shopSafetyStockQty: 2,
      updatedAt: new Date().toISOString(),
    };
    updateProductSlice(
      (prev) => ({
        ...prev,
        platformSkuMappings: [newRec, ...prev.platformSkuMappings],
      }),
      {
        action: 'PLATFORM_GOODS_PULLED',
        summary: `手工拉取天猫平台商品 ${newRec.platformOuterSkuId}（待人工匹配本地SKU）`,
      },
    );
    setStatusTab('UNMAPPED');
    pushToast({
      tone: 'info',
      title: '已模拟拉取 1 条平台在售商品',
      description: `外部编码 ${newRec.platformOuterSkuId} 未命中本地商家编码，已标红待手工绑定。`,
    });
  };

  const handleAutoMatchCheck = () => {
    const unmapped = mappings.filter((m) => m.matchStatus === 'UNMAPPED');
    if (unmapped.length === 0) {
      pushToast({
        tone: 'success',
        title: '全量自动匹配检查通过',
        description: `全部 ${mappings.length} 条平台商品映射均已准确绑定本地销售SKU，无货号缺失。`,
      });
      return;
    }
    setStatusTab('UNMAPPED');
    pushToast({
      tone: 'warning',
      title: `检出 ${unmapped.length} 条货号未匹配记录`,
      description: `已定位至未匹配列表（关联 ${allMappingBlockedOrders.length} 笔异常订单），点击「手工绑定本地SKU」即可修复并自动重跑异常单。`,
    });
  };

  const skuMappingColumns = useMemo<ColumnDef<PlatformSkuMapping>[]>(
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
        accessorKey: 'platformOuterSkuId',
        header: '平台外部 SKU 编码',
        size: 175,
        meta: { mono: true, headerLabel: '平台外部SKU' } satisfies ProColumnMeta<PlatformSkuMapping>,
        cell: ({ row }) => (
          <TableTextCell
            primary={row.original.platformOuterSkuId}
            sub={row.original.platformOuterItemId ? `ID: ${row.original.platformOuterItemId}` : undefined}
            tone={row.original.matchStatus === 'UNMAPPED' ? 'danger' : 'link'}
            mono
            onClick={() => {
              setDrawerMappingId(row.original.id);
              setDrawerTab('snapshot');
            }}
          />
        ),
      },
      {
        accessorKey: 'platformTitle',
        header: '平台商品标题与规格',
        size: 270,
        cell: ({ row }) => (
          <TableTextCell
            primary={row.original.platformTitle}
            sub={[row.original.platformSpecName ?? '默认规格', row.original.platformCategoryName]
              .filter(Boolean)
              .join(' · ')}
          />
        ),
      },
      {
        accessorKey: 'salesProductSkuCode',
        header: '映射本地销售 SKU',
        size: 205,
        cell: ({ row }) => {
          const sp = salesSkuMap.get(row.original.salesProductSkuCode);
          if (row.original.matchStatus === 'UNMAPPED' || !row.original.salesProductSkuCode) {
            const blocked = getBlockedOrdersForMapping(row.original);
            return (
              <div className="space-y-1">
                <StatusPill tone="danger" dot pulse size="sm">
                  未匹配 · 货号映射缺失
                </StatusPill>
                {blocked.length > 0 && (
                  <div className="text-[11.5px] font-medium text-[#CB2634]">
                    正阻断 {blocked.length} 笔异常订单 ({blocked[0].orderNo})
                  </div>
                )}
              </div>
            );
          }
          return (
            <TableTextCell
              primary={row.original.salesProductSkuCode}
              sub={sp?.name}
              strong
              mono
            />
          );
        },
      },
      {
        accessorKey: 'matchStatus',
        header: '匹配检查结果',
        size: 120,
        cell: ({ row }) => {
          const meta = MATCH_STATUS_META[row.original.matchStatus];
          return (
            <StatusPill
              tone={meta.tone}
              dot
              pulse={row.original.matchStatus === 'UNMAPPED'}
            >
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'platformPriceAndShelf',
        header: '平台售价 / 上下架',
        size: 135,
        meta: { numeric: true, headerLabel: '平台售价' } satisfies ProColumnMeta<PlatformSkuMapping>,
        cell: ({ row }) => {
          const sp = salesSkuMap.get(row.original.salesProductSkuCode);
          const price = row.original.platformPriceCents ?? sp?.retailPriceCents ?? 39900;
          const onSale = (row.original.platformShelfStatus ?? 'ON_SALE') === 'ON_SALE';
          return <TableMoneyCell cents={price} sub={onSale ? '在售' : '仓库中'} />;
        },
      },
      {
        accessorKey: 'shopSafetyStockQty',
        header: '安全库存',
        size: 90,
        meta: { numeric: true, headerLabel: '店铺安全库存' } satisfies ProColumnMeta<PlatformSkuMapping>,
        cell: ({ row }) => <TableMoneyCell value={row.original.shopSafetyStockQty} tone="secondary" />,
      },
      {
        accessorKey: 'updatedAt',
        header: '更新时间',
        size: 145,
        meta: { mono: true, headerLabel: '更新时间' } satisfies ProColumnMeta<PlatformSkuMapping>,
        cell: ({ row }) => (
          <TableTextCell primary={formatDateTime(row.original.updatedAt)} tone="muted" mono />
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 165,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PlatformSkuMapping>,
        cell: ({ row }) => (
          <TableActions
            items={
              row.original.matchStatus !== 'MATCHED'
                ? [
                    {
                      key: 'bind',
                      label: '手工绑定本地SKU',
                      tone: 'primary',
                      onClick: () => openBindDialog(row.original),
                    },
                  ]
                : [
                    {
                      key: 'rebind',
                      label: '换绑',
                      tone: 'primary',
                      onClick: () => openBindDialog(row.original),
                    },
                    {
                      key: 'unbind',
                      label: '解绑',
                      tone: 'danger',
                      onClick: () => handleUnbindMapping(row.original),
                    },
                  ]
            }
          />
        ),
      },
    ],
    [shopMap, salesSkuMap, salesOrders],
  );

  // ==================== Tab 2: 平台类目与规格映射 ====================
  const categorySpecRows = useMemo<CategorySpecMappingRow[]>(() => {
    const grouped = new Map<string, CategorySpecMappingRow>();
    for (const m of mappings) {
      const catName = m.platformCategoryName || '3C数码/通用配件';
      const specName = m.platformSpecName || '标准版';
      const key = `${m.platform}::${catName}::${specName}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.mappedCount += 1;
        continue;
      }
      // 推导默认本地品类
      let defaultLocalCatId = leafCategories[0]?.id ?? 'CAT-01-01';
      if (catName.includes('无线充')) defaultLocalCatId = 'CAT-01-02';
      else if (catName.includes('移动电源')) defaultLocalCatId = 'CAT-01-03';
      else if (catName.includes('扩展坞')) defaultLocalCatId = 'CAT-02-01';
      else if (catName.includes('集线器')) defaultLocalCatId = 'CAT-02-02';
      else if (catName.includes('数据线')) defaultLocalCatId = 'CAT-03-01';
      else if (catName.includes('礼盒') || catName.includes('套装')) defaultLocalCatId = 'CAT-03-02';
      else if (catName.includes('延保')) defaultLocalCatId = 'CAT-04-01';

      grouped.set(key, {
        id: key,
        platform: m.platform,
        platformCategoryName: catName,
        platformSpecName: specName,
        sampleOuterSkuId: m.platformOuterSkuId,
        localCategoryId: categoryOverrides[key] ?? defaultLocalCatId,
        mappedCount: 1,
      });
    }
    return Array.from(grouped.values());
  }, [mappings, leafCategories, categoryOverrides]);

  const catSpecColumns = useMemo<ColumnDef<CategorySpecMappingRow>[]>(
    () => [
      {
        accessorKey: 'platform',
        header: '外部平台',
        size: 115,
        cell: ({ row }) => (
          <StatusPill tone={PLATFORM_META[row.original.platform].tone}>
            {PLATFORM_META[row.original.platform].label}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'platformCategoryName',
        header: '平台类目路径',
        size: 185,
        cell: ({ row }) => (
          <span className="font-medium text-slate-800">{row.original.platformCategoryName}</span>
        ),
      },
      {
        accessorKey: 'platformSpecName',
        header: '平台销售规格',
        size: 165,
      },
      {
        id: 'localCategory',
        header: '映射本地强盛品类（可实时切换）',
        size: 240,
        enableSorting: false,
        cell: ({ row }) => (
          <div data-stop-row-click="true">
            <Select
              value={row.original.localCategoryId}
              onValueChange={(nextCatId) => {
                setCategoryOverrides((prev) => ({ ...prev, [row.original.id]: nextCatId }));
                const cat = leafCategories.find((c) => c.id === nextCatId);
                pushToast({
                  tone: 'success',
                  title: '平台类目映射已更新',
                  description: `${row.original.platformCategoryName} → ${cat?.name ?? nextCatId}`,
                });
              }}
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {leafCategories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}（{c.code}）
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ),
      },
      {
        accessorKey: 'sampleOuterSkuId',
        header: '示例外部编码',
        size: 165,
        meta: { mono: true, headerLabel: '示例外部编码' } satisfies ProColumnMeta<CategorySpecMappingRow>,
      },
      {
        accessorKey: 'mappedCount',
        header: '命中 SKU 数',
        size: 105,
        meta: { numeric: true, headerLabel: '命中SKU数' } satisfies ProColumnMeta<CategorySpecMappingRow>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-slate-700">
            {row.original.mappedCount}
          </span>
        ),
      },
    ],
    [leafCategories, pushToast],
  );

  const inspectedMapping = useMemo(
    () => mappings.find((m) => m.id === drawerMappingId) ?? null,
    [mappings, drawerMappingId],
  );
  const inspectedBlockedOrders = useMemo(
    () => (inspectedMapping ? getBlockedOrdersForMapping(inspectedMapping) : []),
    [inspectedMapping, salesOrders],
  );
  const bindTargetBlockedOrders = useMemo(
    () => (bindTarget ? getBlockedOrdersForMapping(bindTarget) : []),
    [bindTarget, salesOrders],
  );
  const bindTargetSuggested = useMemo(
    () => (bindTarget ? suggestLocalSalesSku(bindTarget, salesProducts) : undefined),
    [bindTarget, salesProducts],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="平台商品映射与匹配检查"
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={handleMockPullPlatformGoods}>
              <DownloadCloud />
              手工拉取平台商品
            </Button>
            <Button size="sm" onClick={handleAutoMatchCheck}>
              <SearchCheck />
              执行自动匹配检查
            </Button>
          </div>
        }
      />

      {/* 异常阻断高优提示横幅 */}
      {allUnmappedMappings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
            <div>
              <div className="font-semibold text-rose-900">
                当前有 {allUnmappedMappings.length} 条平台外部货号匹配失败（UNMAPPED）
                {allMappingBlockedOrders.length > 0
                  ? `，正在阻断 ${allMappingBlockedOrders.length} 笔异常订单进入审单寻仓`
                  : ''}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-rose-700">
                <span>受影响异常单：</span>
                {allMappingBlockedOrders.map((ord) => (
                  <DocLink
                    key={ord.id}
                    docNo={ord.orderNo}
                    docType="SALES_ORDER"
                    docId={ord.id}
                    size="xs"
                  />
                ))}
                {allMappingBlockedOrders.length === 0 && (
                  <span>点击下方「手工绑定本地SKU」即可完成货号对齐</span>
                )}
              </div>
            </div>
          </div>
          <Button
            size="xs"
            variant="danger"
            onClick={() => {
              setMainTab('sku-mapping');
              setStatusTab('UNMAPPED');
            }}
          >
            定位 {allUnmappedMappings.length} 条未匹配记录
          </Button>
        </div>
      )}

      {/* 联动修复异常订单回执横幅 */}
      {lastCascadeReceipt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            <div>
              <span className="font-semibold">
                映射修复联动成功：{lastCascadeReceipt.outerSkuId} → {lastCascadeReceipt.localSkuCode}
              </span>
              {lastCascadeReceipt.fixedOrders.length > 0 && (
                <span className="ml-2">
                  已自动触发重试并释放异常订单：
                  {lastCascadeReceipt.fixedOrders.map((o) => (
                    <span key={o.id} className="ml-1.5 inline-flex items-center gap-1">
                      <DocLink docNo={o.orderNo} docType="SALES_ORDER" docId={o.id} size="xs" />
                      <StatusPill tone="info" size="sm">
                        当前态：{o.status}
                      </StatusPill>
                    </span>
                  ))}
                </span>
              )}
            </div>
          </div>
          <Button size="xs" variant="ghost" onClick={() => setLastCascadeReceipt(null)}>
            收起提示
          </Button>
        </div>
      )}

      {/* 2Tab 切换 */}
      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as 'sku-mapping' | 'cat-spec')}>
        <TabsList variant="underline">
          <TabsTrigger
            value="sku-mapping"
            badge={
              allUnmappedMappings.length > 0
                ? `${allUnmappedMappings.length} 未匹配`
                : mappings.length
            }
            badgeTone={allUnmappedMappings.length > 0 ? 'danger' : 'neutral'}
            icon={<Link2 />}
          >
            平台商品映射
          </TabsTrigger>
          <TabsTrigger
            value="cat-spec"
            badge={categorySpecRows.length}
            icon={<FolderGit2 />}
          >
            平台类目与规格映射
          </TabsTrigger>
        </TabsList>

        <TabsContent value="sku-mapping">
          <ProTable
            tableId="product-platform-sku-mapping"
            data={filteredMappings}
            columns={skuMappingColumns}
            getRowId={(r) => r.id}
            statusTabs={statusTabs}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            searchPlaceholder="搜索平台外部SKU、商品标题、外部ID或本地SKU..."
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
            pinnedLeft={['shop', 'platformOuterSkuId']}
            pinnedRight={['actions']}
            csvFileName="强盛科技_平台商品映射台账"
            onRowClick={(row) => {
              setDrawerMappingId(row.id);
              setDrawerTab('snapshot');
            }}
          />
        </TabsContent>

        <TabsContent value="cat-spec">
          <ProTable
            tableId="product-platform-category-spec"
            data={categorySpecRows}
            columns={catSpecColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索平台类目路径或销售规格..."
            csvFileName="强盛科技_平台类目规格映射"
          />
        </TabsContent>
      </Tabs>

      {/* 核心弹窗：手工绑定本地 SKU（联动重试异常订单） */}
      <Dialog open={Boolean(bindTarget)} onOpenChange={(open) => !open && setBindTarget(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>手工绑定本地销售 SKU</DialogTitle>
            <DialogDescription>
              将平台外部货号绑定至本地销售商品（SP-*），确认后将立即重算店铺库存镜像并自动联动重试关联的异常拦截订单
            </DialogDescription>
          </DialogHeader>
          {bindTarget && (
            <DialogBody className="space-y-4">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={PLATFORM_META[bindTarget.platform].tone}>
                    {PLATFORM_META[bindTarget.platform].label}
                  </StatusPill>
                  <span className="font-semibold text-slate-900">
                    {shopMap.get(bindTarget.shopId)?.name ?? bindTarget.shopId}
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold text-rose-600 ring-1 ring-inset ring-slate-200">
                    {bindTarget.platformOuterSkuId}
                  </span>
                </div>
                <div className="mt-2 font-medium text-slate-800">{bindTarget.platformTitle}</div>
                <div className="mt-1 text-slate-500">
                  规格：{bindTarget.platformSpecName ?? '默认规格'} · 平台类目：
                  {bindTarget.platformCategoryName ?? '-'}
                </div>
              </div>

              {bindTargetSuggested && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs text-[#1D2129]">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="size-3.5 text-[#1664FF]" />
                    <span>
                      系统语义推荐：
                      <strong className="font-mono">{bindTargetSuggested.skuCode}</strong>（
                      {bindTargetSuggested.name}）
                    </span>
                  </div>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setBindSkuCode(bindTargetSuggested.skuCode)}
                  >
                    采用推荐
                  </Button>
                </div>
              )}

              <FormField label="选择映射目标本地销售商品 (SP-*)" required>
                <Select value={bindSkuCode} onValueChange={setBindSkuCode}>
                  <SelectTrigger>
                    <SelectValue placeholder="请选择本地销售SKU" />
                  </SelectTrigger>
                  <SelectContent>
                    {salesProducts.map((sp) => (
                      <SelectItem key={sp.skuCode} value={sp.skuCode}>
                        {sp.skuCode} · {sp.name}（{formatCents(sp.retailPriceCents)}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              {bindTargetBlockedOrders.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/75 p-3.5 text-xs text-amber-900">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                    <AlertTriangle className="size-4 text-amber-600" />
                    <span>
                      将自动联动重试 {bindTargetBlockedOrders.length} 笔受阻异常订单：
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {bindTargetBlockedOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <DocLink
                            docNo={ord.orderNo}
                            docType="SALES_ORDER"
                            docId={ord.id}
                            size="xs"
                          />
                          <StatusPill tone="danger" size="sm">
                            {ord.status}
                          </StatusPill>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          实付 {formatCents(ord.paidAmountCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBindTarget(null)}>
              取消
            </Button>
            <Button size="sm" disabled={!bindSkuCode} onClick={handleConfirmBind}>
              <Link2 />
              确认绑定并联动重试异常单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 平台映射详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedMapping)}
        onOpenChange={(open) => !open && setDrawerMappingId(null)}
        size="md"
        title={inspectedMapping?.platformTitle ?? '平台映射详情'}
        docNo={inspectedMapping?.platformOuterSkuId}
        status={
          inspectedMapping && (
            <StatusPill tone={MATCH_STATUS_META[inspectedMapping.matchStatus].tone} dot>
              {MATCH_STATUS_META[inspectedMapping.matchStatus].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedMapping && (
            <Button
              size="xs"
              variant="primary"
              onClick={() => {
                setDrawerMappingId(null);
                openBindDialog(inspectedMapping);
              }}
            >
              <Link2 />
              {inspectedMapping.matchStatus === 'MATCHED' ? '更换绑定' : '手工绑定本地SKU'}
            </Button>
          )
        }
      >
        {inspectedMapping && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="snapshot">平台商品快照</TabsTrigger>
              <TabsTrigger
                value="blocked"
                badge={inspectedBlockedOrders.length}
                badgeTone={inspectedBlockedOrders.length > 0 ? 'danger' : 'neutral'}
              >
                关联失败订单
              </TabsTrigger>
              <TabsTrigger value="logs">操作日志</TabsTrigger>
            </TabsList>

            <TabsContent value="snapshot" className="space-y-3.5">
              <DrawerSection title="平台侧元数据与本地绑定">
                <DrawerKvGrid
                  items={[
                    {
                      label: '所属店铺',
                      value: shopMap.get(inspectedMapping.shopId)?.name ?? inspectedMapping.shopId,
                    },
                    {
                      label: '平台渠道',
                      value: (
                        <StatusPill tone={PLATFORM_META[inspectedMapping.platform].tone}>
                          {PLATFORM_META[inspectedMapping.platform].label}
                        </StatusPill>
                      ),
                    },
                    {
                      label: '平台外部 SKU',
                      value: inspectedMapping.platformOuterSkuId,
                      mono: true,
                    },
                    {
                      label: '平台 Item ID',
                      value: inspectedMapping.platformOuterItemId ?? '-',
                      mono: true,
                    },
                    {
                      label: '映射本地 SKU',
                      value: inspectedMapping.salesProductSkuCode || '未匹配',
                      mono: true,
                    },
                    {
                      label: '店铺安全库存',
                      value: `${inspectedMapping.shopSafetyStockQty} 件`,
                      mono: true,
                    },
                    {
                      label: '平台规格',
                      value: inspectedMapping.platformSpecName ?? '-',
                    },
                    {
                      label: '平台类目',
                      value: inspectedMapping.platformCategoryName ?? '-',
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="blocked">
              <DrawerSection title={`受该货号映射阻断的异常订单 (${inspectedBlockedOrders.length})`}>
                {inspectedBlockedOrders.length === 0 ? (
                  <p className="text-xs text-slate-400">当前无因该映射异常滞留在异常池的订单</p>
                ) : (
                  <div className="space-y-2">
                    {inspectedBlockedOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="rounded-lg border border-rose-200/80 bg-rose-50/50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
                          <StatusPill tone="danger" dot size="sm">
                            {ord.status}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-rose-800">{ord.exceptionReason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <DrawerSection title="映射操作日志">
                <div className="space-y-2">
                  {auditLogs
                    .filter((l) => l.summary.includes(inspectedMapping.platformOuterSkuId))
                    .slice(0, 8)
                    .map((log) => (
                      <div key={log.id} className="flex items-start justify-between gap-2 text-xs">
                        <span className="text-slate-700">{log.summary}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  {auditLogs.filter((l) => l.summary.includes(inspectedMapping.platformOuterSkuId))
                    .length === 0 && (
                    <p className="text-xs text-slate-400">暂无该映射记录的近期操作日志</p>
                  )}
                </div>
              </DrawerSection>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
