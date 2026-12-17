import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Boxes,
  Pencil,
  Plus,
  Share2,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  EnterpriseField,
  EnterpriseFormFooter,
  EnterpriseFormHeader,
  EnterpriseFormSection,
  ProTable,
  TableActions,
  type BulkActionItem,
  type FilterFieldConfig,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Checkbox,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  SegmentedControl,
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
import { formatCents, formatDateTime, formatNumber, parseSafeYuanToCents } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { SalesProduct, SalesProductType } from '@/types';
import {
  centsToYuanText,
  DrawerKvGrid,
  DrawerSection,
  notifyActionResult,
  PLATFORM_META,
  SALES_TYPE_META,
} from './productUtils';

interface SalesSkuFormState {
  id: string;
  skuCode: string;
  spuCode: string;
  barcode: string;
  name: string;
  salesType: SalesProductType;
  baseMaterialCode: string;
  multiChoicePoolCodes: string[];
  multiChoiceDispatchRule: NonNullable<SalesProduct['multiChoiceDispatchRule']>;
  customerCategory: string;
  operationOrgName: string;
  taxRateBP: string;
  taxItemName: string;
  taxCategoryCode: string;
  retailPriceYuan: string;
  minLimitPriceYuan: string;
  assignedShopIds: string[];
  assignedStoreIds: string[];
  ignoreComponentPriceSync: boolean;
  status: 'ON_SHELF' | 'OFF_SHELF';
}

export function SalesSkusPage() {
  const navigate = useNavigate();
  const fullStore = useOmsStore();
  const omsState = useMemo(() => extractOmsState(fullStore), [fullStore]);
  const salesProducts = fullStore.product.salesProducts;
  const baseMaterials = fullStore.product.baseMaterials;
  const shops = fullStore.master.shops;
  const storeOutlets = fullStore.master.storeOutlets;
  const auditLogs = fullStore.ops.auditLogs;
  const dispatch = fullStore.dispatch;
  const pushToast = useUiStore((s) => s.pushToast);

  const [viewDimension, setViewDimension] = useState<'SKU' | 'SPU'>('SKU');
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [drawerSkuId, setDrawerSkuId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('price');

  // 新增/编辑销售商品（全宽工作区表单模式）
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState<SalesSkuFormState>({
    id: '',
    skuCode: '',
    spuCode: '',
    barcode: '',
    name: '',
    salesType: 'SINGLE',
    baseMaterialCode: baseMaterials[0]?.code ?? 'QS-GAN-140W',
    multiChoicePoolCodes: [],
    multiChoiceDispatchRule: 'MAX_AVAILABLE_FIRST',
    customerCategory: '全渠道零售',
    operationOrgName: '全渠道电商运营部',
    taxRateBP: '1300',
    taxItemName: '*电子元件*智能快充终端',
    taxCategoryCode: '1090511010000000000',
    retailPriceYuan: '199.00',
    minLimitPriceYuan: '179.00',
    assignedShopIds: shops.slice(0, 4).map((s) => s.id),
    assignedStoreIds: storeOutlets.map((st) => st.id),
    ignoreComponentPriceSync: false,
    status: 'ON_SHELF',
  });

  // 分配线上店铺/线下门店弹窗（单品或批量）
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [assignTargets, setAssignTargets] = useState<SalesProduct[]>([]);
  const [assignShopIds, setAssignShopIds] = useState<string[]>([]);
  const [assignStoreIds, setAssignStoreIds] = useState<string[]>([]);

  // 按基础物料批生弹窗
  const [batchGenOpen, setBatchGenOpen] = useState(false);
  const [batchGenCodes, setBatchGenCodes] = useState<string[]>([]);

  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const storeMap = useMemo(() => new Map(storeOutlets.map((st) => [st.id, st])), [storeOutlets]);

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部销售SKU', count: salesProducts.length },
      {
        key: 'SINGLE',
        label: '常规单品',
        count: salesProducts.filter((p) => p.salesType === 'SINGLE').length,
      },
      {
        key: 'BUNDLE',
        label: '组合礼盒',
        count: salesProducts.filter((p) => p.salesType === 'BUNDLE').length,
        tone: 'special',
      },
      {
        key: 'MULTI_CHOICE',
        label: '多选一福袋',
        count: salesProducts.filter((p) => p.salesType === 'MULTI_CHOICE').length,
        tone: 'warning',
      },
      {
        key: 'VIRTUAL',
        label: '虚拟延保',
        count: salesProducts.filter((p) => p.salesType === 'VIRTUAL').length,
        tone: 'info',
      },
      {
        key: 'OFF_SHELF',
        label: '已下架',
        count: salesProducts.filter((p) => p.status === 'OFF_SHELF').length,
        tone: 'neutral',
      },
    ],
    [salesProducts],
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
        key: 'storeId',
        label: '体验门店',
        type: 'select',
        options: storeOutlets.map((st) => ({ label: st.name, value: st.id })),
      },
      {
        key: 'status',
        label: '在售状态',
        type: 'select',
        options: [
          { label: '在售上架', value: 'ON_SHELF' },
          { label: '仓库下架', value: 'OFF_SHELF' },
        ],
      },
    ],
    [shops, storeOutlets],
  );

  const filteredData = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    return salesProducts.filter((sp) => {
      if (activeTab === 'OFF_SHELF') {
        if (sp.status !== 'OFF_SHELF') return false;
      } else if (activeTab !== 'ALL' && sp.salesType !== activeTab) {
        return false;
      }
      if (filterValues.shopId && !sp.assignedShopIds.includes(String(filterValues.shopId))) {
        return false;
      }
      if (filterValues.storeId && !sp.assignedStoreIds.includes(String(filterValues.storeId))) {
        return false;
      }
      if (filterValues.status && sp.status !== filterValues.status) return false;
      if (!q) return true;
      return (
        sp.skuCode.toLowerCase().includes(q) ||
        sp.name.toLowerCase().includes(q) ||
        sp.components.some((c) => c.baseMaterialCode.toLowerCase().includes(q))
      );
    });
  }, [salesProducts, activeTab, filterValues, searchValue]);

  const openEditDialog = (sp?: SalesProduct) => {
    if (sp) {
      if (sp.salesType === 'BUNDLE') {
        navigate('/product/bundles');
        return;
      }
      const primaryMat = materialMap.get(sp.components[0]?.baseMaterialCode ?? '');
      setForm({
        id: sp.id,
        skuCode: sp.skuCode,
        spuCode: sp.spuCode ?? primaryMat?.spuCode ?? '',
        barcode: sp.barcode ?? primaryMat?.barcode ?? '',
        name: sp.name,
        salesType: sp.salesType,
        baseMaterialCode: sp.components[0]?.baseMaterialCode ?? baseMaterials[0]?.code ?? '',
        multiChoicePoolCodes: sp.multiChoicePoolCodes ?? [],
        multiChoiceDispatchRule: sp.multiChoiceDispatchRule ?? 'MAX_AVAILABLE_FIRST',
        customerCategory: sp.customerCategory ?? '全渠道零售',
        operationOrgName: sp.operationOrgName ?? '全渠道电商运营部',
        taxRateBP: String(sp.taxRateBP ?? primaryMat?.taxRateBP ?? 1300),
        taxItemName: sp.taxItemName ?? primaryMat?.taxItemName ?? `*电子元件*${sp.name}`,
        taxCategoryCode: sp.taxCategoryCode ?? primaryMat?.taxCategoryCode ?? '1090511010000000000',
        retailPriceYuan: centsToYuanText(sp.retailPriceCents),
        minLimitPriceYuan: centsToYuanText(sp.minLimitPriceCents ?? sp.retailPriceCents),
        assignedShopIds: [...sp.assignedShopIds],
        assignedStoreIds: [...sp.assignedStoreIds],
        ignoreComponentPriceSync: sp.ignoreComponentPriceSync,
        status: sp.status,
      });
    } else {
      const mat = baseMaterials[0];
      setForm({
        id: '',
        skuCode: `SP-CUSTOM-${String(salesProducts.length + 1).padStart(2, '0')}`,
        spuCode: mat?.spuCode ?? `SPU-QS-${String(salesProducts.length + 1).padStart(2, '0')}`,
        barcode: mat?.barcode ?? '',
        name: '',
        salesType: 'SINGLE',
        baseMaterialCode: mat?.code ?? 'QS-GAN-140W',
        multiChoicePoolCodes: ['QS-HUB-MINI', 'QS-CBL-240W', 'QS-GIFT-BAG'],
        multiChoiceDispatchRule: 'MAX_AVAILABLE_FIRST',
        customerCategory: '全渠道零售',
        operationOrgName: '全渠道电商运营部',
        taxRateBP: String(mat?.taxRateBP ?? 1300),
        taxItemName: mat?.taxItemName ?? '*电子元件*智能快充终端',
        taxCategoryCode: mat?.taxCategoryCode ?? '1090511010000000000',
        retailPriceYuan: centsToYuanText(mat?.standardPriceCents ?? 19900),
        minLimitPriceYuan: centsToYuanText(Math.round((mat?.standardPriceCents ?? 19900) * 0.9)),
        assignedShopIds: shops.slice(0, 4).map((s) => s.id),
        assignedStoreIds: storeOutlets.map((st) => st.id),
        ignoreComponentPriceSync: false,
        status: 'ON_SHELF',
      });
    }
    setEditOpen(true);
  };

  const handleSaveSalesSku = () => {
    const skuCode = form.skuCode.trim().toUpperCase();
    const name = form.name.trim();
    if (!skuCode || !name) {
      pushToast({ tone: 'warning', title: '校验失败', description: '请填写销售编码与商品名称' });
      return;
    }
    if (!form.id && salesProducts.some((p) => p.skuCode === skuCode)) {
      pushToast({ tone: 'error', title: '销售编码重复', description: `销售SKU ${skuCode} 已存在` });
      return;
    }

    const parsedRetail = parseSafeYuanToCents(form.retailPriceYuan);
    if (!parsedRetail.ok) {
      pushToast({
        tone: 'warning',
        title: '建议零售价无效',
        description: parsedRetail.error ?? '请输入合法的非负零售价',
      });
      return;
    }
    const parsedMinLimit =
      form.minLimitPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.minLimitPriceYuan);
    if (!parsedMinLimit.ok) {
      pushToast({
        tone: 'warning',
        title: '最低限价无效',
        description: parsedMinLimit.error ?? '请输入合法的非负最低限价',
      });
      return;
    }
    const retailCents = parsedRetail.cents;
    const minLimitCents = parsedMinLimit.cents;
    if (minLimitCents > retailCents) {
      pushToast({
        tone: 'warning',
        title: '价格逻辑提醒',
        description: '最低限价高于零售价，请调整后保存',
      });
      return;
    }

    const primaryMatCode =
      form.salesType === 'MULTI_CHOICE'
        ? form.multiChoicePoolCodes[0] ?? form.baseMaterialCode
        : form.baseMaterialCode;
    const refMat = materialMap.get(primaryMatCode);

    const product: SalesProduct = {
      id: form.id,
      skuCode,
      spuCode: form.spuCode.trim() || refMat?.spuCode,
      barcode: form.barcode.trim() || refMat?.barcode,
      name,
      salesType: form.salesType,
      brandId: refMat?.brandId,
      categoryId: refMat?.categoryId,
      unitName: refMat?.unitName ?? '件',
      customerCategory: form.customerCategory.trim() || '全渠道零售',
      operationOrgName: form.operationOrgName.trim() || '全渠道电商运营部',
      taxRateBP:
        form.taxRateBP.trim() !== '' &&
        Number.isFinite(Number(form.taxRateBP)) &&
        Number(form.taxRateBP) >= 0
          ? Math.round(Number(form.taxRateBP))
          : 1300,
      taxItemName: form.taxItemName.trim() || undefined,
      taxCategoryCode: form.taxCategoryCode.trim() || '1090511010000000000',
      multiChoiceDispatchRule:
        form.salesType === 'MULTI_CHOICE' ? form.multiChoiceDispatchRule : undefined,
      retailPriceCents: retailCents,
      minLimitPriceCents: minLimitCents,
      components: [{ baseMaterialCode: primaryMatCode, qty: 1, shareRatioBP: 10000 }],
      multiChoicePoolCodes:
        form.salesType === 'MULTI_CHOICE' ? form.multiChoicePoolCodes : undefined,
      assignedShopIds: form.assignedShopIds,
      assignedStoreIds: form.assignedStoreIds,
      ignoreComponentPriceSync: form.ignoreComponentPriceSync,
      status: form.status,
      updatedAt: new Date().toISOString(),
    };

    const res = dispatch({ type: 'PRODUCT_UPSERT_SALES_SKU', product, operator: '商品运营' });
    notifyActionResult(res, form.id ? '销售商品已更新' : '销售商品已新增');
    if (res.ok) setEditOpen(false);
  };

  const openAssignDialog = (targets: SalesProduct[]) => {
    setAssignTargets(targets);
    if (targets.length === 1) {
      setAssignShopIds([...targets[0].assignedShopIds]);
      setAssignStoreIds([...targets[0].assignedStoreIds]);
    } else {
      setAssignShopIds(shops.map((s) => s.id));
      setAssignStoreIds(storeOutlets.map((st) => st.id));
    }
    setAssignDialogOpen(true);
  };

  const handleConfirmAssign = () => {
    let okCount = 0;
    for (const sp of assignTargets) {
      const res = dispatch({
        type: 'PRODUCT_UPSERT_SALES_SKU',
        product: {
          ...sp,
          assignedShopIds: [...assignShopIds],
          assignedStoreIds: [...assignStoreIds],
        },
        operator: '渠道分配',
      });
      if (res.ok) okCount += 1;
    }
    setAssignDialogOpen(false);
    pushToast({
      tone: 'success',
      title: `已完成 ${okCount} 款销售商品的渠道分配`,
      description: `已实时分配至 ${assignShopIds.length} 家线上店铺与 ${assignStoreIds.length} 家线下体验店，并重算店铺镜像。`,
    });
  };

  const handleBatchGenerateFromMaterials = () => {
    if (batchGenCodes.length === 0) {
      pushToast({ tone: 'warning', title: '请选择基础物料', description: '至少勾选 1 个基础物料生成销售SKU' });
      return;
    }
    let created = 0;
    for (const code of batchGenCodes) {
      const mat = materialMap.get(code);
      if (!mat) continue;
      const baseCode = code.startsWith('QS-') ? `SP-${code.slice(3)}` : `SP-${code}`;
      const skuCode = salesProducts.some((sp) => sp.skuCode === baseCode)
        ? `${baseCode}-D${salesProducts.length + created + 1}`
        : baseCode;
      const res = dispatch({
        type: 'PRODUCT_UPSERT_SALES_SKU',
        product: {
          id: '',
          skuCode,
          name: mat.name,
          salesType: mat.materialType === 'VIRTUAL_CARD' ? 'VIRTUAL' : 'SINGLE',
          retailPriceCents: mat.standardPriceCents,
          minLimitPriceCents: Math.round((mat.standardPriceCents * 0.9) / 100) * 100,
          components: [{ baseMaterialCode: mat.code, qty: 1, shareRatioBP: 10000 }],
          assignedShopIds: shops.slice(0, 4).map((s) => s.id),
          assignedStoreIds: storeOutlets.map((st) => st.id),
          ignoreComponentPriceSync: false,
          status: 'ON_SHELF',
          updatedAt: new Date().toISOString(),
        },
        operator: '批量生销售品',
      });
      if (res.ok) created += 1;
    }
    setBatchGenOpen(false);
    setBatchGenCodes([]);
    pushToast({
      tone: 'success',
      title: `已按物料批量生成 ${created} 款销售商品`,
      description: '已写入销售商品库并完成默认店铺与门店分配。',
    });
  };

  const bulkActions = useMemo<BulkActionItem<SalesProduct>[]>(
    () => [
      {
        key: 'assign-channels',
        label: '一键分配至店铺/门店',
        icon: <Share2 />,
        variant: 'primary',
        onClick: (rows, clear) => {
          openAssignDialog(rows);
          clear();
        },
      },
      {
        key: 'bulk-on-shelf',
        label: '批量上架',
        onClick: (rows, clear) => {
          for (const sp of rows) {
            dispatch({
              type: 'PRODUCT_UPSERT_SALES_SKU',
              product: { ...sp, status: 'ON_SHELF' },
              operator: '批量上架',
            });
          }
          pushToast({ tone: 'success', title: `已批量上架 ${rows.length} 款销售SKU` });
          clear();
        },
      },
      {
        key: 'bulk-off-shelf',
        label: '批量下架',
        variant: 'danger',
        onClick: (rows, clear) => {
          for (const sp of rows) {
            dispatch({
              type: 'PRODUCT_UPSERT_SALES_SKU',
              product: { ...sp, status: 'OFF_SHELF' },
              operator: '批量下架',
            });
          }
          pushToast({ tone: 'warning', title: `已批量下架 ${rows.length} 款销售SKU` });
          clear();
        },
      },
    ],
    [shops, storeOutlets, dispatch, pushToast],
  );

  const columns = useMemo<ColumnDef<SalesProduct>[]>(
    () => [
      {
        accessorKey: 'skuCode',
        header: '销售编码 (SP-*)',
        size: 165,
        meta: { mono: true, headerLabel: '销售SKU编码' } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => {
              setDrawerSkuId(row.original.id);
              setDrawerTab('price');
            }}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.skuCode}
          </button>
        ),
      },
      {
        accessorKey: 'name',
        header: '销售商品名称',
        size: 245,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{row.original.name}</div>
            {row.original.ignoreComponentPriceSync && (
              <span className="text-[11px] text-slate-400">独立定价（忽略子件价格同步）</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'salesType',
        header: '销售形态',
        size: 115,
        cell: ({ row }) => {
          const meta = SALES_TYPE_META[row.original.salesType];
          return <StatusPill tone={meta.tone}>{meta.label}</StatusPill>;
        },
      },
      {
        id: 'materials',
        header: '绑定基础物料构成',
        size: 225,
        enableSorting: false,
        cell: ({ row }) => {
          const sp = row.original;
          if (sp.salesType === 'MULTI_CHOICE' && sp.multiChoicePoolCodes?.length) {
            const first = sp.multiChoicePoolCodes[0];
            const rest = sp.multiChoicePoolCodes.length - 1;
            return (
              <div
                className="flex items-center gap-1.5 whitespace-nowrap"
                title={sp.multiChoicePoolCodes.join('、')}
              >
                <span className="rounded bg-[#FFF7E8] px-1.5 py-0.5 font-mono text-[11px] text-[#B85400]">
                  {first}
                </span>
                {rest > 0 && (
                  <span className="rounded bg-[#F2F4F8] px-1.5 py-0.5 text-[11px] text-[#4E5969]">
                    +{rest}候选
                  </span>
                )}
              </div>
            );
          }
          const primary = sp.components[0];
          const extraCount = Math.max(0, sp.components.length - 1);
          const fullTitle = sp.components
            .map((c) => `${c.baseMaterialCode} ×${c.qty}`)
            .join(' + ');
          if (!primary) return <span className="text-xs text-[#6B7785]">-</span>;
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap" title={fullTitle}>
              <span className="inline-flex items-center gap-1 rounded bg-[#F2F4F8] px-1.5 py-0.5 font-mono text-[11px] text-[#1D2129]">
                <span>{primary.baseMaterialCode}</span>
                <span className="text-[#4E5969]">×{primary.qty}</span>
              </span>
              {extraCount > 0 && (
                <span className="rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[11px] font-medium text-[#1664FF]">
                  +{extraCount}件
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'retailPriceCents',
        header: '零售价 / 限价',
        size: 130,
        meta: {
          numeric: true,
          headerLabel: '零售价',
          csvFormatter: (r) => formatCents(r.retailPriceCents, { withSymbol: false }),
        } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums">
            <div className="font-semibold text-slate-900">
              {formatCents(row.original.retailPriceCents)}
            </div>
            {row.original.minLimitPriceCents !== undefined && (
              <div className="text-[11px] text-slate-400">
                限价 {formatCents(row.original.minLimitPriceCents)}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'availableSets',
        header: '全仓可售',
        size: 105,
        meta: { numeric: true, headerLabel: '全仓实时可售' } satisfies ProColumnMeta<SalesProduct>,
        accessorFn: (row) => computeBundleAvailableQty(omsState, row),
        cell: ({ row, getValue }) => {
          const val = getValue<number>();
          return row.original.salesType === 'VIRTUAL' ? (
            <span className="text-[12.5px] tabular-nums text-[#86909C]">虚拟无限</span>
          ) : (
            <span className="text-[12.5px] font-medium tabular-nums text-[#1D2129]">
              {formatNumber(val)} {row.original.salesType === 'BUNDLE' ? '套' : '件'}
            </span>
          );
        },
      },
      {
        id: 'channels',
        header: '已分配渠道 (店/门店)',
        size: 170,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5" data-stop-row-click="true">
            <button
              type="button"
              onClick={() => openAssignDialog([row.original])}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50/80 px-2 py-0.5 text-xs text-slate-700 transition-colors hover:border-[#93B8FF] hover:bg-[#EEF4FF] hover:text-[#0E52DB]"
            >
              <ShoppingBag className="size-3 text-[#1664FF]" />
              <span className="tabular-nums font-medium">{row.original.assignedShopIds.length}店</span>
              <span className="text-[#E5E8EF]">/</span>
              <Store className="size-3 text-[#4E5969]" />
              <span className="tabular-nums font-medium">{row.original.assignedStoreIds.length}门店</span>
            </button>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: '在售状态',
        size: 115,
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ON_SHELF'}
              onCheckedChange={(checked) => {
                const res = dispatch({
                  type: 'PRODUCT_UPSERT_SALES_SKU',
                  product: { ...row.original, status: checked ? 'ON_SHELF' : 'OFF_SHELF' },
                  operator: '商品运营',
                });
                notifyActionResult(res, checked ? '销售商品已上架' : '销售商品已下架');
              }}
            />
            <StatusPill tone={row.original.status === 'ON_SHELF' ? 'success' : 'neutral'} size="sm">
              {row.original.status === 'ON_SHELF' ? '在售' : '下架'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 175,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'assign',
                label: '分配渠道',
                tone: 'primary',
                onClick: () => openAssignDialog([row.original]),
              },
              {
                key: 'edit',
                label: row.original.salesType === 'BUNDLE' ? '去配BOM' : '编辑',
                tone: 'secondary',
                onClick: () => openEditDialog(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [omsState, dispatch],
  );

  const inspectedSku = useMemo(
    () => salesProducts.find((p) => p.id === drawerSkuId) ?? null,
    [salesProducts, drawerSkuId],
  );

  const inspectedLogs = useMemo(
    () =>
      inspectedSku
        ? auditLogs
            .filter(
              (l) => l.summary.includes(inspectedSku.skuCode) || l.summary.includes(inspectedSku.name),
            )
            .slice(0, 10)
        : [],
    [inspectedSku, auditLogs],
  );

  const spuRows = useMemo(() => {
    const map = new Map<
      string,
      {
        spuCode: string;
        leadName: string;
        skus: SalesProduct[];
        minPrice: number;
        maxPrice: number;
        shopSet: Set<string>;
      }
    >();
    for (const sp of filteredData) {
      const code = sp.spuCode ?? `SPU-${sp.skuCode.replace(/^SP-/, '')}`;
      const existing = map.get(code);
      if (existing) {
        existing.skus.push(sp);
        existing.minPrice = Math.min(existing.minPrice, sp.retailPriceCents);
        existing.maxPrice = Math.max(existing.maxPrice, sp.retailPriceCents);
        sp.assignedShopIds.forEach((id) => existing.shopSet.add(id));
      } else {
        map.set(code, {
          spuCode: code,
          leadName: sp.name,
          skus: [sp],
          minPrice: sp.retailPriceCents,
          maxPrice: sp.retailPriceCents,
          shopSet: new Set(sp.assignedShopIds),
        });
      }
    }
    return Array.from(map.values());
  }, [filteredData]);

  if (editOpen) {
    return (
      <div className="space-y-3">
        <EnterpriseFormHeader
          title={form.id ? `编辑销售商品档案 · ${form.skuCode}` : '新建销售商品档案'}
          subtitle="全渠道售卖层商品（可独立定价、配置开票名称与渠道授权，与底层基础物料解耦）"
          onBack={() => setEditOpen(false)}
          anchors={[
            { id: 'sp-sec-basic', label: '1. 基本信息与分类' },
            { id: 'sp-sec-mat', label: '2. 绑定基础物料与价格' },
            { id: 'sp-sec-tax', label: '3. 开票税务与渠道分配' },
          ]}
        />

        <EnterpriseFormSection id="sp-sec-basic" title="基本信息与运营归属">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="销售SKU编码" required>
              <Input
                disabled={Boolean(form.id)}
                value={form.skuCode}
                onChange={(e) => setForm((p) => ({ ...p, skuCode: e.target.value }))}
                placeholder="如 SP-GAN-140W"
              />
            </EnterpriseField>
            <EnterpriseField label="所属款号 (SPU)">
              <Input
                value={form.spuCode}
                onChange={(e) => setForm((p) => ({ ...p, spuCode: e.target.value }))}
                placeholder="如 SPU-QS-GAN140"
              />
            </EnterpriseField>
            <EnterpriseField label="销售条形码">
              <Input
                value={form.barcode}
                onChange={(e) => setForm((p) => ({ ...p, barcode: e.target.value }))}
                placeholder="69开头的13位条码"
              />
            </EnterpriseField>
            <EnterpriseField label="销售形态" required>
              <Select
                value={form.salesType}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, salesType: v as SalesProductType }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SINGLE">常规单品</SelectItem>
                  <SelectItem value="MULTI_CHOICE">多选一福袋</SelectItem>
                  <SelectItem value="VIRTUAL">虚拟延保卡券</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>
            <EnterpriseField label="销售商品名称" required span={2}>
              <Input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="面向消费者展示的标准销售品名称"
              />
            </EnterpriseField>
            <EnterpriseField label="客户分类">
              <Select
                value={form.customerCategory}
                onValueChange={(v) => setForm((p) => ({ ...p, customerCategory: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="全渠道零售">全渠道零售</SelectItem>
                  <SelectItem value="直播间福袋专供">直播间福袋专供</SelectItem>
                  <SelectItem value="企业集采与经销商">企业集采与经销商</SelectItem>
                  <SelectItem value="增值保障服务">增值保障服务</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>
            <EnterpriseField label="运营组织">
              <Input
                value={form.operationOrgName}
                onChange={(e) => setForm((p) => ({ ...p, operationOrgName: e.target.value }))}
              />
            </EnterpriseField>
          </div>
        </EnterpriseFormSection>

        <EnterpriseFormSection id="sp-sec-mat" title="绑定底层基础物料与价格管控">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            {form.salesType !== 'MULTI_CHOICE' ? (
              <EnterpriseField label="绑定基础物料 (1:1映射)" required span={2}>
                <Select
                  value={form.baseMaterialCode}
                  onValueChange={(code) => {
                    const mat = materialMap.get(code);
                    setForm((p) => ({
                      ...p,
                      baseMaterialCode: code,
                      spuCode: p.spuCode || mat?.spuCode || '',
                      barcode: p.barcode || mat?.barcode || '',
                      name: p.name || mat?.name || '',
                      retailPriceYuan: mat
                        ? centsToYuanText(mat.standardPriceCents)
                        : p.retailPriceYuan,
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {baseMaterials.map((m) => (
                      <SelectItem key={m.code} value={m.code}>
                        {m.code} · {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </EnterpriseField>
            ) : (
              <EnterpriseField label="多选一发货优选规则" span={2}>
                <Select
                  value={form.multiChoiceDispatchRule}
                  onValueChange={(v) =>
                    setForm((p) => ({
                      ...p,
                      multiChoiceDispatchRule:
                        v as NonNullable<SalesProduct['multiChoiceDispatchRule']>,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MAX_AVAILABLE_FIRST">优先发可用库存最多的候选物料</SelectItem>
                    <SelectItem value="MIN_COST_FIRST">优先发加权成本最低的候选物料</SelectItem>
                    <SelectItem value="ORDER_FIXED">按候选顺序顺延匹配</SelectItem>
                  </SelectContent>
                </Select>
              </EnterpriseField>
            )}

            <EnterpriseField label="标准零售价 (元)" required>
              <Input
                type="number"
                step="0.01"
                value={form.retailPriceYuan}
                onChange={(e) => setForm((p) => ({ ...p, retailPriceYuan: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="渠道最低限价保护 (元)" required>
              <Input
                type="number"
                step="0.01"
                value={form.minLimitPriceYuan}
                onChange={(e) => setForm((p) => ({ ...p, minLimitPriceYuan: e.target.value }))}
              />
            </EnterpriseField>
          </div>

          {form.salesType === 'MULTI_CHOICE' && (
            <div className="mt-3 rounded-lg border border-[#FFD591] bg-[#FFF7E6]/60 p-3">
              <div className="mb-2 text-xs font-medium text-[#AD4E00]">
                勾选多选一福袋候选基础物料池：
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {baseMaterials.map((m) => {
                  const checked = form.multiChoicePoolCodes.includes(m.code);
                  return (
                    <label
                      key={m.code}
                      className="flex cursor-pointer items-center gap-2 rounded-md border border-[#E8ECF2] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setForm((p) => ({
                            ...p,
                            multiChoicePoolCodes: checked
                              ? p.multiChoicePoolCodes.filter((c) => c !== m.code)
                              : [...p.multiChoicePoolCodes, m.code],
                          }))
                        }
                      />
                      <span className="tabular-nums font-medium">{m.code}</span>
                      <span className="truncate text-[#4E5969]">{m.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </EnterpriseFormSection>

        <EnterpriseFormSection id="sp-sec-tax" title="发票税务信息与销售渠道授权">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="销项税率">
              <Select
                value={form.taxRateBP}
                onValueChange={(v) => setForm((p) => ({ ...p, taxRateBP: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1300">13.00%</SelectItem>
                  <SelectItem value="600">6.00%</SelectItem>
                  <SelectItem value="0">0.00%</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>
            <EnterpriseField label="开票名称">
              <Input
                value={form.taxItemName}
                onChange={(e) => setForm((p) => ({ ...p, taxItemName: e.target.value }))}
              />
            </EnterpriseField>
            <EnterpriseField label="税收分类编码">
              <Input
                value={form.taxCategoryCode}
                onChange={(e) => setForm((p) => ({ ...p, taxCategoryCode: e.target.value }))}
              />
            </EnterpriseField>
            <EnterpriseField label="独立定价保护">
              <div className="flex h-[30px] items-center justify-between rounded-lg border border-[#DCE1EA] px-2.5 text-xs">
                <span>忽略底层物料改价覆盖</span>
                <Switch
                  size="sm"
                  checked={form.ignoreComponentPriceSync}
                  onCheckedChange={(c) =>
                    setForm((p) => ({ ...p, ignoreComponentPriceSync: c }))
                  }
                />
              </div>
            </EnterpriseField>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#F0F2F5] pt-3.5 lg:grid-cols-2">
            <div>
              <div className="mb-2 text-xs font-medium text-[#333333]">
                授权线上店铺 ({form.assignedShopIds.length}/{shops.length})
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {shops.map((shop) => {
                  const checked = form.assignedShopIds.includes(shop.id);
                  return (
                    <label
                      key={shop.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E8ECF2] px-2.5 py-1.5 text-xs"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setForm((p) => ({
                            ...p,
                            assignedShopIds: checked
                              ? p.assignedShopIds.filter((id) => id !== shop.id)
                              : [...p.assignedShopIds, shop.id],
                          }))
                        }
                      />
                      <span className="truncate">{shop.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-medium text-[#333333]">
                授权线下体验门店 ({form.assignedStoreIds.length}/{storeOutlets.length})
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {storeOutlets.map((st) => {
                  const checked = form.assignedStoreIds.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E8ECF2] px-2.5 py-1.5 text-xs"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setForm((p) => ({
                            ...p,
                            assignedStoreIds: checked
                              ? p.assignedStoreIds.filter((id) => id !== st.id)
                              : [...p.assignedStoreIds, st.id],
                          }))
                        }
                      />
                      <span className="truncate">{st.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </EnterpriseFormSection>

        <EnterpriseFormFooter>
          <Button variant="secondary" size="md" onClick={() => setEditOpen(false)}>
            取消返回
          </Button>
          <Button variant="primary" size="md" onClick={handleSaveSalesSku}>
            保存销售商品
          </Button>
        </EnterpriseFormFooter>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <PageHeader title="销售商品管理" />

      {viewDimension === 'SPU' ? (
        <div className="overflow-hidden rounded-lg border border-[#E8ECF2] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E9F0] bg-[#FAFBFD] px-3.5 py-2">
            <div className="flex items-center gap-3">
              <SegmentedControl
                size="sm"
                ariaLabel="销售商品展示维度"
                value={viewDimension}
                onChange={setViewDimension}
                options={[
                  { value: 'SKU', label: '货品视图 (SKU)' },
                  { value: 'SPU', label: '款式视图 (SPU)' },
                ]}
              />
              <span className="text-xs text-[#6B7785]">
                共聚合 <strong className="font-semibold tabular-nums text-[#1D2129]">{spuRows.length}</strong> 个商品款式
              </span>
            </div>
            <Button size="sm" onClick={() => openEditDialog()}>
              <Plus className="size-3.5" />
              新增销售商品
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E8ECF2] bg-[#F5F7FA] font-semibold text-[#333333]">
                <th className="h-[36px] px-3">款式编码 (SPU)</th>
                <th className="h-[36px] px-3">代表商品名称</th>
                <th className="h-[36px] px-3">包含销售SKU</th>
                <th className="h-[36px] px-3 text-right">售价区间</th>
                <th className="h-[36px] px-3 text-right">覆盖店铺数</th>
                <th className="h-[36px] px-3 text-left">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F6]">
              {spuRows.map((row) => (
                <tr key={row.spuCode} className="h-[38px] hover:bg-[#F5F9FF]">
                  <td className="px-3 tabular-nums font-medium text-[#1664FF]">{row.spuCode}</td>
                  <td className="px-3 font-medium text-[#1D2129]">{row.leadName}</td>
                  <td className="px-3 text-[#4E5969]">
                    {row.skus.map((s) => s.skuCode).join('、')}（{row.skus.length}款）
                  </td>
                  <td className="px-3 text-right tabular-nums font-medium">
                    {row.minPrice === row.maxPrice
                      ? formatCents(row.minPrice)
                      : `${formatCents(row.minPrice)} ~ ${formatCents(row.maxPrice)}`}
                  </td>
                  <td className="px-3 text-right tabular-nums">{row.shopSet.size} 家</td>
                  <td className="px-3 text-left">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchValue(row.skus[0]?.skuCode.slice(0, 6) ?? '');
                        setViewDimension('SKU');
                      }}
                      className="text-[#1664FF] hover:underline"
                    >
                      查看货品明细
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ) : (
        <ProTable
          tableId="product-sales-skus"
          data={filteredData}
          columns={columns}
          getRowId={(r) => r.id}
          statusTabs={statusTabs}
          activeStatusTab={activeTab}
          onStatusTabChange={setActiveTab}
          searchPlaceholder="销售编码(SP-*)/商品名称/款号/底层物料号"
          searchValue={searchValue}
          onSearchChange={setSearchValue}
          filterFields={filterFields}
          filterValues={filterValues}
          onFilterChange={setFilterValues}
          onResetFilters={() => {
            setActiveTab('ALL');
            setSearchValue('');
            setFilterValues({});
          }}
          toolbarExtra={
            <>
              <Button size="sm" variant="primary" onClick={() => openEditDialog()}>
                <Plus className="size-3.5" />
                <span>新增销售商品</span>
              </Button>
              <SegmentedControl
                size="sm"
                ariaLabel="销售商品展示维度"
                value={viewDimension}
                onChange={setViewDimension}
                options={[
                  { value: 'SKU', label: '货品视图' },
                  { value: 'SPU', label: '款式视图' },
                ]}
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setBatchGenCodes([]);
                  setBatchGenOpen(true);
                }}
              >
                <Sparkles className="size-3.5 text-[#1664FF]" />
                <span>按物料批量生成</span>
              </Button>
              <Button size="sm" variant="secondary" onClick={() => navigate('/product/bundles')}>
                <span>组合礼盒BOM管理</span>
              </Button>
            </>
          }
          pinnedLeft={['skuCode']}
          pinnedRight={['actions']}
          defaultHiddenColumnIds={['channels', 'status']}
          enableRowSelection
          bulkActions={bulkActions}
          csvFileName="强盛科技_销售商品目录"
          onRowClick={(row) => {
            setDrawerSkuId(row.id);
            setDrawerTab('price');
          }}
        />
      )}

      {/* 一键分配至线上店铺与线下门店弹窗 */}
      <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              一键分配销售渠道（{assignTargets.length} 款 SKU）
            </DialogTitle>
            <DialogDescription>
              勾选销售商品可售的线上电商店铺与线下体验门店，保存后实时回写 Store 并重算店铺可售镜像
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {assignTargets.map((sp) => (
                <StatusPill key={sp.id} tone="special" size="sm">
                  {sp.skuCode} · {sp.name}
                </StatusPill>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  线上店铺与销售触点 ({assignShopIds.length}/{shops.length})
                </span>
                <div className="flex gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setAssignShopIds(shops.map((s) => s.id))}
                  >
                    全选
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setAssignShopIds([])}>
                    清空
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {shops.map((shop) => {
                  const checked = assignShopIds.includes(shop.id);
                  return (
                    <label
                      key={shop.id}
                      className={[
                        'flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                        checked
                          ? 'border-[#BFD5FF] bg-[#EEF4FF]'
                          : 'border-slate-200/80 hover:border-slate-300',
                      ].join(' ')}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() =>
                            setAssignShopIds((prev) =>
                              checked ? prev.filter((id) => id !== shop.id) : [...prev, shop.id],
                            )
                          }
                        />
                        <span className="truncate font-medium text-slate-800">{shop.name}</span>
                      </div>
                      <StatusPill tone={PLATFORM_META[shop.platform].tone} size="sm">
                        {PLATFORM_META[shop.platform].label}
                      </StatusPill>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  线下强盛智联体验店 ({assignStoreIds.length}/{storeOutlets.length})
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    setAssignStoreIds(
                      assignStoreIds.length === storeOutlets.length
                        ? []
                        : storeOutlets.map((st) => st.id),
                    )
                  }
                >
                  {assignStoreIds.length === storeOutlets.length ? '清空' : '全选门店'}
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {storeOutlets.map((store) => {
                  const checked = assignStoreIds.includes(store.id);
                  return (
                    <label
                      key={store.id}
                      className={[
                        'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                        checked
                          ? 'border-emerald-300 bg-emerald-50/50'
                          : 'border-slate-200/80 hover:border-slate-300',
                      ].join(' ')}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setAssignStoreIds((prev) =>
                            checked ? prev.filter((id) => id !== store.id) : [...prev, store.id],
                          )
                        }
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800">{store.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {store.city} · SLA {store.acceptSlaMinutes}分钟
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setAssignDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleConfirmAssign}>
              确认分配并同步镜像
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 按基础物料批生销售商品弹窗 */}
      <Dialog open={batchGenOpen} onOpenChange={setBatchGenOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>按基础物料批量 1:1 生成销售商品</DialogTitle>
            <DialogDescription>勾选基础物料（QS-*），一键按标准价生成销售SKU并自动分配默认渠道</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            {baseMaterials.map((mat) => {
              const checked = batchGenCodes.includes(mat.code);
              const expectedSpCode = mat.code.startsWith('QS-')
                ? `SP-${mat.code.slice(3)}`
                : `SP-${mat.code}`;
              const alreadyExists = salesProducts.some((sp) => sp.skuCode === expectedSpCode);
              return (
                <label
                  key={mat.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs hover:bg-slate-50"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() =>
                        setBatchGenCodes((prev) =>
                          checked ? prev.filter((c) => c !== mat.code) : [...prev, mat.code],
                        )
                      }
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#1664FF]">{mat.code}</span>
                        {alreadyExists && (
                          <StatusPill tone="neutral" size="sm">
                            已有 {expectedSpCode}（将生成衍生款）
                          </StatusPill>
                        )}
                      </div>
                      <div className="truncate text-slate-600">{mat.name}</div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono tabular-nums text-slate-800">
                    {formatCents(mat.standardPriceCents)}
                  </span>
                </label>
              );
            })}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBatchGenOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleBatchGenerateFromMaterials}>
              生成 {batchGenCodes.length} 款销售商品
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 销售商品详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedSku)}
        onOpenChange={(open) => !open && setDrawerSkuId(null)}
        size="md"
        title={inspectedSku?.name ?? '销售商品详情'}
        docNo={inspectedSku?.skuCode}
        status={
          inspectedSku && (
            <StatusPill tone={inspectedSku.status === 'ON_SHELF' ? 'success' : 'neutral'} dot>
              {inspectedSku.status === 'ON_SHELF' ? '在售中' : '已下架'}
            </StatusPill>
          )
        }
        headerActions={
          inspectedSku && (
            <div className="flex items-center gap-1.5">
              <Button size="xs" variant="secondary" onClick={() => openAssignDialog([inspectedSku])}>
                <Share2 />
                分配渠道
              </Button>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setDrawerSkuId(null);
                  openEditDialog(inspectedSku);
                }}
              >
                <Pencil />
                {inspectedSku.salesType === 'BUNDLE' ? '编辑BOM' : '编辑'}
              </Button>
            </div>
          )
        }
      >
        {inspectedSku && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="price">价格与属性</TabsTrigger>
              <TabsTrigger value="materials" badge={inspectedSku.components.length}>
                绑定基础物料
              </TabsTrigger>
              <TabsTrigger
                value="channels"
                badge={inspectedSku.assignedShopIds.length + inspectedSku.assignedStoreIds.length}
              >
                已分配店/门店
              </TabsTrigger>
              <TabsTrigger value="logs" badge={inspectedLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="price" className="space-y-3.5">
              <DrawerSection title="价格与限价保护">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    { label: '销售 SKU 编码', value: inspectedSku.skuCode, mono: true },
                    {
                      label: '销售形态',
                      value: (
                        <StatusPill tone={SALES_TYPE_META[inspectedSku.salesType].tone}>
                          {SALES_TYPE_META[inspectedSku.salesType].label}
                        </StatusPill>
                      ),
                    },
                    {
                      label: '全仓可售量',
                      value:
                        inspectedSku.salesType === 'VIRTUAL'
                          ? '无限(虚拟发码)'
                          : `${formatNumber(computeBundleAvailableQty(omsState, inspectedSku))} ${
                              inspectedSku.salesType === 'BUNDLE' ? '套' : '件'
                            }`,
                      mono: true,
                    },
                    {
                      label: '建议零售价',
                      value: (
                        <span className="font-semibold text-slate-900">
                          {formatCents(inspectedSku.retailPriceCents)}
                        </span>
                      ),
                      mono: true,
                    },
                    {
                      label: '最低限价保护',
                      value:
                        inspectedSku.minLimitPriceCents !== undefined
                          ? formatCents(inspectedSku.minLimitPriceCents)
                          : '-',
                      mono: true,
                    },
                    {
                      label: '更新时间',
                      value: formatDateTime(inspectedSku.updatedAt),
                      mono: true,
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="materials" className="space-y-3.5">
              <DrawerSection title="绑定基础物料明细 (QS-*)">
                <div className="space-y-2">
                  {inspectedSku.components.map((comp) => {
                    const mat = materialMap.get(comp.baseMaterialCode);
                    return (
                      <div
                        key={comp.baseMaterialCode}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <Boxes className="size-3.5 text-[#1664FF]" />
                            <span className="font-mono font-semibold text-[#1664FF]">
                              {comp.baseMaterialCode}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                              × {comp.qty}
                            </span>
                          </div>
                          <div className="mt-0.5 text-slate-600">{mat?.name ?? comp.baseMaterialCode}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-slate-900">
                            {formatCents((mat?.standardPriceCents ?? 0) * comp.qty)}
                          </div>
                          {comp.shareRatioBP !== undefined && (
                            <div className="text-[11px] text-slate-400">
                              分摊 {(comp.shareRatioBP / 100).toFixed(2)}%
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </DrawerSection>
              {inspectedSku.multiChoicePoolCodes && inspectedSku.multiChoicePoolCodes.length > 0 && (
                <DrawerSection title="多选一福袋候选物料池">
                  <div className="flex flex-wrap gap-2">
                    {inspectedSku.multiChoicePoolCodes.map((code) => (
                      <StatusPill key={code} tone="warning">
                        {code} · {materialMap.get(code)?.name ?? ''}
                      </StatusPill>
                    ))}
                  </div>
                </DrawerSection>
              )}
            </TabsContent>

            <TabsContent value="channels" className="space-y-3.5">
              <DrawerSection
                title={`已分配线上店铺 (${inspectedSku.assignedShopIds.length})`}
                extra={
                  <Button size="xs" variant="secondary" onClick={() => openAssignDialog([inspectedSku])}>
                    调整分配
                  </Button>
                }
              >
                <div className="flex flex-wrap gap-2">
                  {inspectedSku.assignedShopIds.map((shopId) => {
                    const shop = shopMap.get(shopId);
                    return (
                      <StatusPill
                        key={shopId}
                        tone={shop ? PLATFORM_META[shop.platform].tone : 'neutral'}
                      >
                        {shop?.name ?? shopId}
                      </StatusPill>
                    );
                  })}
                  {inspectedSku.assignedShopIds.length === 0 && (
                    <span className="text-xs text-slate-400">暂未分配线上店铺</span>
                  )}
                </div>
              </DrawerSection>

              <DrawerSection title={`已分配线下体验店 (${inspectedSku.assignedStoreIds.length})`}>
                <div className="flex flex-wrap gap-2">
                  {inspectedSku.assignedStoreIds.map((storeId) => {
                    const st = storeMap.get(storeId);
                    return (
                      <StatusPill key={storeId} tone="info">
                        {st?.name ?? storeId}
                      </StatusPill>
                    );
                  })}
                  {inspectedSku.assignedStoreIds.length === 0 && (
                    <span className="text-xs text-slate-400">暂未分配线下体验门店</span>
                  )}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <DrawerSection title="操作日志">
                {inspectedLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无该销售SKU的变更操作日志</p>
                ) : (
                  <div className="space-y-2">
                    {inspectedLogs.map((log) => (
                      <div key={log.id} className="flex items-start justify-between gap-2 text-xs">
                        <span className="text-slate-700">{log.summary}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
