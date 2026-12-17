import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Copy,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  EnterpriseField,
  EnterpriseFormFooter,
  EnterpriseFormHeader,
  EnterpriseFormSection,
  ProTable,
  type BulkActionItem,
  type FilterFieldConfig,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Checkbox,
  DetailDrawer,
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
import {
  formatBasisPoints,
  formatCents,
  formatDateTime,
  formatNumber,
  formatWeightGrams,
  parseSafeYuanToCents,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  BaseMaterial,
  MaterialCategory,
  MaterialGiftType,
  MaterialSaleLifecycle,
  SalesProduct,
  SemiFinishedBomItem,
} from '@/types';
import {
  centsToYuanText,
  DrawerKvGrid,
  DrawerSection,
  formatMarginPercent,
  MATERIAL_TYPE_META,
  notifyActionResult,
  SALES_TYPE_META,
  yuanTextToCents,
} from './productUtils';

const GIFT_TYPE_LABELS: Record<MaterialGiftType, string> = {
  NON_GIFT: '非赠品',
  NORMAL_GIFT: '普通赠品',
  PURCHASED_GIFT: '外采赠品',
};

const SALE_LIFECYCLE_LABELS: Record<MaterialSaleLifecycle, string> = {
  ON_SALE: '在售',
  STOP_SALE: '停售',
  DELISTED: '退市',
};

const SOURCE_SYSTEM_LABELS: Record<NonNullable<BaseMaterial['sourceSystem']>, string> = {
  LOCAL: 'OMS本地建档',
  ERP_SYNC: 'ERP主档下发',
  PIM_SYNC: '商品中台同步',
};

const SCAN_MODE_LABELS: Record<NonNullable<BaseMaterial['specialScanMode']>, string> = {
  NONE: '标准逐件条码/SN扫描',
  RANGE_SCAN: '号段起止区间批量扫描',
  COMPLEX_BARCODE: 'GS1复合二维码解析',
};

interface MaterialFormState {
  id: string;
  code: string;
  name: string;
  barcode: string;
  spuCode: string;
  erpExternalCode: string;
  specifications: string;
  brandId: string;
  categoryId: string;
  materialType: MaterialCategory;
  giftType: MaterialGiftType;
  bbuOrgName: string;
  sourceSystem: NonNullable<BaseMaterial['sourceSystem']>;
  saleLifecycle: MaterialSaleLifecycle;
  isCtrlStore: boolean;
  omnichannelEnabled: boolean;
  o2oSalesEnabled: boolean;
  specialScanMode: NonNullable<BaseMaterial['specialScanMode']>;
  colorName: string;
  attributeValues: Record<string, string>;
  semiFinishedComponents: SemiFinishedBomItem[];
  unitName: string;
  snManaged: boolean;
  batchManaged: boolean;
  shelfLifeDays: string;
  warningThresholdDays: string;
  quitStockDays: string;
  rejectInboundDays: string;
  forbidOutboundDays: string;
  standardPriceYuan: string;
  costPriceYuan: string;
  purchasingPriceYuan: string;
  processingFeeYuan: string;
  currency: 'CNY' | 'USD' | 'HKD';
  taxRateBP: string;
  taxItemName: string;
  taxCategoryCode: string;
  weightGrams: string;
  netWeightGrams: string;
  lengthMm: string;
  widthMm: string;
  heightMm: string;
  volumeCm3: string;
  unitsPerCarton: string;
  cartonsPerPallet: string;
  allocatedWarehouseIds: string[];
  stopInventorySync: boolean;
}

export function MaterialsPage() {
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const brands = useOmsStore((s) => s.product.brands);
  const categories = useOmsStore((s) => s.product.categories);
  const attributes = useOmsStore((s) => s.product.attributes);
  const packagingUnits = useOmsStore((s) => s.product.packagingUnits);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const shops = useOmsStore((s) => s.master.shops);
  const storeOutlets = useOmsStore((s) => s.master.storeOutlets);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const snItems = useOmsStore((s) => s.inventory.snItems);
  const batches = useOmsStore((s) => s.inventory.batches);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const [viewMode, setViewMode] = useState<'list' | 'form'>('list');
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // 全宽详情视图
  const [drawerMaterialId, setDrawerMaterialId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('basic');

  const createEmptyForm = (): MaterialFormState => {
    const seq = String(baseMaterials.length + 1).padStart(2, '0');
    return {
      id: '',
      code: `QS-NEW-${seq}`,
      name: '',
      barcode: `69758810900${seq}`,
      spuCode: `SPU-QS-NEW${seq}`,
      erpExternalCode: `ERP-3C-1090${seq}`,
      specifications: '',
      brandId: brands[0]?.id ?? 'BRAND-QS',
      categoryId: categories.find((c) => c.level === 2)?.id ?? 'CAT-01-01',
      materialType: 'FINISHED',
      giftType: 'NON_GIFT',
      bbuOrgName: '强盛中国区数码零售事业部',
      sourceSystem: 'LOCAL',
      saleLifecycle: 'ON_SALE',
      isCtrlStore: true,
      omnichannelEnabled: true,
      o2oSalesEnabled: true,
      specialScanMode: 'NONE',
      colorName: '钛空灰',
      attributeValues: {},
      semiFinishedComponents: [],
      unitName: '件',
      snManaged: true,
      batchManaged: false,
      shelfLifeDays: '365',
      warningThresholdDays: '90',
      quitStockDays: '30',
      rejectInboundDays: '240',
      forbidOutboundDays: '15',
      standardPriceYuan: '299.00',
      costPriceYuan: '135.00',
      purchasingPriceYuan: '128.00',
      processingFeeYuan: '0.00',
      currency: 'CNY',
      taxRateBP: '1300',
      taxItemName: '*电子元件*智能快充数码终端',
      taxCategoryCode: '1090511010000000000',
      weightGrams: '280',
      netWeightGrams: '235',
      lengthMm: '110',
      widthMm: '75',
      heightMm: '30',
      volumeCm3: '248',
      unitsPerCarton: '20',
      cartonsPerPallet: '24',
      allocatedWarehouseIds: physicalWarehouses.map((w) => w.id),
      stopInventorySync: false,
    };
  };

  const [form, setForm] = useState<MaterialFormState>(createEmptyForm);
  const resetEpoch = useUiStore((s) => s.resetEpoch);

  // 演示数据重置后立即退出编辑态并清空旧草稿，防止旧 ID 复活写回新沙箱
  useEffect(() => {
    if (resetEpoch > 0) {
      setViewMode('list');
      setForm(createEmptyForm());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetEpoch]);

  const brandMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const attributeMap = useMemo(() => new Map(attributes.map((a) => [a.id, a])), [attributes]);

  // 统计每个物料的全仓在库实物与可用库存（在库>0时禁止中途修改SN/批次属性）
  const stockByMaterial = useMemo(() => {
    const map = new Map<string, { onHand: number; available: number }>();
    for (const inv of logicalInventories) {
      const cur = map.get(inv.baseMaterialCode) ?? { onHand: 0, available: 0 };
      cur.onHand += inv.onHandQty;
      if (inv.logicalType === 'GOOD_SUPPLY') {
        cur.available += inv.availableQty;
      }
      map.set(inv.baseMaterialCode, cur);
    }
    return map;
  }, [logicalInventories]);

  const linkedSalesByMaterial = useMemo(() => {
    const map = new Map<string, SalesProduct[]>();
    for (const sp of salesProducts) {
      const codes = new Set([
        ...sp.components.map((c) => c.baseMaterialCode),
        ...(sp.multiChoicePoolCodes ?? []),
      ]);
      for (const code of codes) {
        const list = map.get(code) ?? [];
        list.push(sp);
        map.set(code, list);
      }
    }
    return map;
  }, [salesProducts]);

  // 当前所选类目绑定的动态属性列表（含父类目继承属性）
  const currentCategoryAttributes = useMemo(() => {
    const cat = categoryMap.get(form.categoryId);
    if (!cat) return [];
    const parentCat = cat.parentId ? categoryMap.get(cat.parentId) : undefined;
    const ids = Array.from(
      new Set([...(parentCat?.boundAttributeIds ?? []), ...cat.boundAttributeIds]),
    );
    return ids
      .map((id) => attributeMap.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a && a.status === 'ACTIVE'));
  }, [attributeMap, categoryMap, form.categoryId]);

  const editingStockOnHand = useMemo(() => {
    if (!form.id) return 0;
    return stockByMaterial.get(form.code)?.onHand ?? 0;
  }, [form.code, form.id, stockByMaterial]);

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部物料', count: baseMaterials.length },
      {
        key: 'FINISHED',
        label: '成品',
        count: baseMaterials.filter((m) => m.materialType === 'FINISHED').length,
      },
      {
        key: 'ACCESSORY',
        label: '配件',
        count: baseMaterials.filter((m) => m.materialType === 'ACCESSORY').length,
      },
      {
        key: 'GIFT',
        label: '赠品',
        count: baseMaterials.filter(
          (m) => m.materialType === 'GIFT' || (m.giftType && m.giftType !== 'NON_GIFT'),
        ).length,
      },
      {
        key: 'VIRTUAL_CARD',
        label: '虚拟与卡券',
        count: baseMaterials.filter(
          (m) => m.materialType === 'VIRTUAL_CARD' || m.materialType === 'VIRTUAL',
        ).length,
      },
      {
        key: 'DISCONTINUED',
        label: '停售/退市',
        count: baseMaterials.filter(
          (m) => m.status === 'DISCONTINUED' || m.saleLifecycle === 'DELISTED',
        ).length,
      },
    ],
    [baseMaterials],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'brandId',
        label: '所属品牌',
        type: 'select',
        options: brands.map((b) => ({ label: b.name, value: b.id })),
      },
      {
        key: 'categoryId',
        label: '物料分类',
        type: 'select',
        options: categories
          .filter((c) => c.level > 1)
          .map((c) => ({ label: c.name, value: c.id })),
      },
      {
        key: 'materialType',
        label: '物料类型',
        type: 'select',
        options: (Object.keys(MATERIAL_TYPE_META) as MaterialCategory[]).map((k) => ({
          label: MATERIAL_TYPE_META[k].label,
          value: k,
        })),
      },
      {
        key: 'giftType',
        label: '赠品属性',
        type: 'select',
        advanced: true,
        options: [
          { label: '非赠品', value: 'NON_GIFT' },
          { label: '普通赠品', value: 'NORMAL_GIFT' },
          { label: '外采赠品', value: 'PURCHASED_GIFT' },
        ],
      },
      {
        key: 'controlMode',
        label: '批次/唯一码',
        type: 'select',
        advanced: true,
        options: [
          { label: 'SN唯一码管控', value: 'SN' },
          { label: 'FEFO保质期管控', value: 'FEFO' },
          { label: 'SN+保质期双管控', value: 'BOTH' },
          { label: '已停传库存', value: 'STOP_SYNC' },
        ],
      },
      {
        key: 'saleLifecycle',
        label: '销售状态',
        type: 'select',
        advanced: true,
        options: [
          { label: '在售', value: 'ON_SALE' },
          { label: '停售', value: 'STOP_SALE' },
          { label: '退市', value: 'DELISTED' },
        ],
      },
    ],
    [brands, categories],
  );

  const filteredData = useMemo(() => {
    const tokens = searchValue
      .trim()
      .toLowerCase()
      .split(/[\s,，;；\n]+/)
      .filter(Boolean);

    return baseMaterials.filter((m) => {
      const lifecycle =
        m.saleLifecycle ?? (m.status === 'ACTIVE' ? 'ON_SALE' : 'STOP_SALE');
      if (activeTab === 'DISCONTINUED') {
        if (m.status !== 'DISCONTINUED' && lifecycle === 'ON_SALE') return false;
      } else if (activeTab === 'GIFT') {
        if (m.materialType !== 'GIFT' && (!m.giftType || m.giftType === 'NON_GIFT')) {
          return false;
        }
      } else if (activeTab === 'VIRTUAL_CARD') {
        if (m.materialType !== 'VIRTUAL_CARD' && m.materialType !== 'VIRTUAL') return false;
      } else if (activeTab !== 'ALL' && m.materialType !== activeTab) {
        return false;
      }

      if (filterValues.brandId && m.brandId !== filterValues.brandId) return false;
      if (filterValues.categoryId && m.categoryId !== filterValues.categoryId) return false;
      if (filterValues.materialType && m.materialType !== filterValues.materialType) return false;
      if (filterValues.giftType && (m.giftType ?? 'NON_GIFT') !== filterValues.giftType) {
        return false;
      }
      if (filterValues.saleLifecycle && lifecycle !== filterValues.saleLifecycle) return false;
      if (filterValues.controlMode === 'SN' && !m.snManaged) return false;
      if (filterValues.controlMode === 'FEFO' && !m.batchManaged) return false;
      if (filterValues.controlMode === 'BOTH' && !(m.snManaged && m.batchManaged)) return false;
      if (filterValues.controlMode === 'STOP_SYNC' && !m.stopInventorySync) return false;

      if (tokens.length === 0) return true;
      const haystack = [
        m.code,
        m.name,
        m.barcode,
        m.spuCode ?? '',
        m.erpExternalCode ?? '',
        m.specifications ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.some((t) => haystack.includes(t));
    });
  }, [baseMaterials, activeTab, filterValues, searchValue]);

  const openMaterialForm = (mat?: BaseMaterial) => {
    setDrawerMaterialId(null);
    if (mat) {
      const calcVol =
        mat.volumeCm3 ??
        (mat.lengthMm && mat.widthMm && mat.heightMm
          ? Math.round((mat.lengthMm * mat.widthMm * mat.heightMm) / 1000)
          : 0);
      setForm({
        id: mat.id,
        code: mat.code,
        name: mat.name,
        barcode: mat.barcode,
        spuCode: mat.spuCode ?? '',
        erpExternalCode: mat.erpExternalCode ?? '',
        specifications: mat.specifications ?? '',
        brandId: mat.brandId,
        categoryId: mat.categoryId,
        materialType: mat.materialType,
        giftType: mat.giftType ?? (mat.materialType === 'GIFT' ? 'NORMAL_GIFT' : 'NON_GIFT'),
        bbuOrgName: mat.bbuOrgName ?? '强盛中国区数码零售事业部',
        sourceSystem: mat.sourceSystem ?? 'LOCAL',
        saleLifecycle:
          mat.saleLifecycle ?? (mat.status === 'ACTIVE' ? 'ON_SALE' : 'STOP_SALE'),
        isCtrlStore: mat.isCtrlStore ?? mat.materialType !== 'VIRTUAL_CARD',
        omnichannelEnabled: mat.omnichannelEnabled ?? true,
        o2oSalesEnabled: mat.o2oSalesEnabled ?? true,
        specialScanMode: mat.specialScanMode ?? 'NONE',
        colorName: mat.colorName ?? '',
        attributeValues: { ...(mat.attributeValues ?? {}) },
        semiFinishedComponents: [...(mat.semiFinishedComponents ?? [])],
        unitName: mat.unitName,
        snManaged: mat.snManaged,
        batchManaged: mat.batchManaged,
        shelfLifeDays: String(mat.shelfLifeDays ?? 365),
        warningThresholdDays: String(mat.warningThresholdDays ?? 90),
        quitStockDays: String(mat.quitStockDays ?? 30),
        rejectInboundDays: String(mat.rejectInboundDays ?? 240),
        forbidOutboundDays: String(mat.forbidOutboundDays ?? 15),
        standardPriceYuan: centsToYuanText(mat.standardPriceCents),
        costPriceYuan: centsToYuanText(mat.costPriceCents),
        purchasingPriceYuan: centsToYuanText(mat.purchasingPriceCents ?? mat.costPriceCents),
        processingFeeYuan: centsToYuanText(mat.processingFeeCents ?? 0),
        currency: mat.currency ?? 'CNY',
        taxRateBP: String(mat.taxRateBP),
        taxItemName: mat.taxItemName ?? `*电子元件*${mat.name}`,
        taxCategoryCode: mat.taxCategoryCode,
        weightGrams: String(mat.weightGrams),
        netWeightGrams: String(mat.netWeightGrams ?? Math.round(mat.weightGrams * 0.85)),
        lengthMm: String(mat.lengthMm ?? ''),
        widthMm: String(mat.widthMm ?? ''),
        heightMm: String(mat.heightMm ?? ''),
        volumeCm3: calcVol > 0 ? String(calcVol) : '',
        unitsPerCarton: String(mat.unitsPerCarton),
        cartonsPerPallet: String(mat.cartonsPerPallet),
        allocatedWarehouseIds: [...mat.allocatedWarehouseIds],
        stopInventorySync: Boolean(mat.stopInventorySync),
      });
    } else {
      setForm(createEmptyForm());
    }
    setViewMode('form');
  };

  const updateDimension = (field: 'lengthMm' | 'widthMm' | 'heightMm', val: string) => {
    setForm((prev) => {
      const next = { ...prev, [field]: val };
      const l = Number(next.lengthMm) || 0;
      const w = Number(next.widthMm) || 0;
      const h = Number(next.heightMm) || 0;
      if (l > 0 && w > 0 && h > 0) {
        next.volumeCm3 = String(Math.max(1, Math.round((l * w * h) / 1000)));
      }
      return next;
    });
  };

  const handleSaveMaterial = () => {
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    if (!code || !name) {
      pushToast({
        tone: 'warning',
        title: '必填项未完整',
        description: '请填写物料编码与物料名称后再保存。',
      });
      return;
    }
    if (!form.id && baseMaterials.some((m) => m.code === code)) {
      pushToast({
        tone: 'error',
        title: '物料编码重复',
        description: `基础物料编码 ${code} 已存在，请更换唯一编码。`,
      });
      return;
    }

    // 校验必填动态类目属性
    for (const attr of currentCategoryAttributes) {
      if (attr.required && !String(form.attributeValues[attr.id] ?? '').trim()) {
        pushToast({
          tone: 'warning',
          title: `类目必填属性未填写：${attr.name}`,
          description: '请在「类目扩展属性与子物料关联」分区补全必填项。',
        });
        return;
      }
    }

    const isActiveSale = form.saleLifecycle === 'ON_SALE';
    const parsedStd = parseSafeYuanToCents(form.standardPriceYuan);
    const parsedCost =
      form.costPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.costPriceYuan);
    const parsedPurchase =
      form.purchasingPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.purchasingPriceYuan);
    const parsedProcessing =
      form.processingFeeYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.processingFeeYuan);
    const invalidMatMoney = [
      { label: '吊牌价/标准售价', res: parsedStd },
      { label: '参考成本价', res: parsedCost },
      { label: '参考采购价', res: parsedPurchase },
      { label: '加工费', res: parsedProcessing },
    ].find((item) => !item.res.ok);
    if (invalidMatMoney) {
      pushToast({
        tone: 'warning',
        title: `${invalidMatMoney.label}金额无效`,
        description: invalidMatMoney.res.error ?? '请输入合法的非负有限金额',
      });
      return;
    }

    const material: BaseMaterial = {
      id: form.id,
      code,
      name,
      barcode: form.barcode.trim() || `6975881${Date.now().toString().slice(-6)}`,
      spuCode: form.spuCode.trim() || undefined,
      erpExternalCode: form.erpExternalCode.trim() || undefined,
      specifications: form.specifications.trim() || undefined,
      brandId: form.brandId,
      categoryId: form.categoryId,
      materialType: form.materialType,
      giftType: form.giftType,
      bbuOrgName: form.bbuOrgName.trim() || '强盛中国区数码零售事业部',
      sourceSystem: form.sourceSystem,
      saleLifecycle: form.saleLifecycle,
      isCtrlStore: form.isCtrlStore,
      omnichannelEnabled: form.omnichannelEnabled,
      o2oSalesEnabled: form.o2oSalesEnabled,
      specialScanMode: form.specialScanMode,
      colorName: form.colorName.trim() || undefined,
      attributeValues: form.attributeValues,
      semiFinishedComponents:
        form.semiFinishedComponents.length > 0 ? form.semiFinishedComponents : undefined,
      unitName: form.unitName.trim() || '件',
      snManaged: form.snManaged,
      batchManaged: form.batchManaged,
      shelfLifeDays: form.batchManaged ? Math.max(15, Number(form.shelfLifeDays) || 365) : undefined,
      warningThresholdDays: form.batchManaged
        ? Math.max(5, Number(form.warningThresholdDays) || 90)
        : undefined,
      quitStockDays: form.batchManaged
        ? Math.max(1, Number(form.quitStockDays) || 30)
        : undefined,
      rejectInboundDays: form.batchManaged
        ? Math.max(1, Number(form.rejectInboundDays) || 240)
        : undefined,
      forbidOutboundDays: form.batchManaged
        ? Math.max(1, Number(form.forbidOutboundDays) || 15)
        : undefined,
      standardPriceCents: parsedStd.cents,
      costPriceCents: parsedCost.cents,
      purchasingPriceCents: parsedPurchase.cents,
      processingFeeCents: parsedProcessing.cents,
      currency: form.currency,
      taxRateBP:
        form.taxRateBP.trim() !== '' &&
        Number.isFinite(Number(form.taxRateBP)) &&
        Number(form.taxRateBP) >= 0
          ? Math.round(Number(form.taxRateBP))
          : 1300,
      taxItemName: form.taxItemName.trim() || undefined,
      taxCategoryCode: form.taxCategoryCode.trim() || '1090511010000000000',
      weightGrams: Math.max(0, Math.round(Number(form.weightGrams) || 0)),
      netWeightGrams: Math.max(0, Math.round(Number(form.netWeightGrams) || 0)),
      lengthMm: form.lengthMm ? Number(form.lengthMm) : undefined,
      widthMm: form.widthMm ? Number(form.widthMm) : undefined,
      heightMm: form.heightMm ? Number(form.heightMm) : undefined,
      volumeCm3: form.volumeCm3 ? Number(form.volumeCm3) : undefined,
      unitsPerCarton: Math.max(1, Math.round(Number(form.unitsPerCarton) || 20)),
      cartonsPerPallet: Math.max(1, Math.round(Number(form.cartonsPerPallet) || 24)),
      allocatedWarehouseIds: form.allocatedWarehouseIds,
      stopInventorySync: !isActiveSale ? true : form.stopInventorySync,
      status: isActiveSale ? 'ACTIVE' : 'DISCONTINUED',
      updatedAt: new Date().toISOString(),
    };

    const res = dispatch({ type: 'PRODUCT_UPSERT_MATERIAL', material, operator: '商品主档管理员' });
    notifyActionResult(res, form.id ? '基础物料档案已更新' : '基础物料档案已新建');
    if (res.ok) {
      setViewMode('list');
    }
  };

  const handleGenerateOneToOneSalesSku = (mat: BaseMaterial) => {
    const baseSkuCode = mat.code.startsWith('QS-')
      ? `SP-${mat.code.slice(3)}`
      : `SP-${mat.code}`;
    const existingDirect = salesProducts.find((sp) => sp.skuCode === baseSkuCode);
    const skuCode = existingDirect ? `${baseSkuCode}-V${salesProducts.length + 1}` : baseSkuCode;

    const minLimit = Math.max(
      mat.costPriceCents,
      Math.round((mat.standardPriceCents * 0.9) / 100) * 100,
    );
    const salesProduct: SalesProduct = {
      id: '',
      skuCode,
      spuCode: mat.spuCode,
      barcode: mat.barcode,
      name: existingDirect ? `${mat.name}（新渠道款）` : mat.name,
      salesType:
        mat.materialType === 'VIRTUAL_CARD' || mat.materialType === 'VIRTUAL'
          ? 'VIRTUAL'
          : 'SINGLE',
      brandId: mat.brandId,
      categoryId: mat.categoryId,
      unitName: mat.unitName,
      customerCategory: '全渠道零售',
      operationOrgName: '全渠道电商运营部',
      taxRateBP: mat.taxRateBP,
      taxItemName: mat.taxItemName,
      taxCategoryCode: mat.taxCategoryCode,
      retailPriceCents: mat.standardPriceCents,
      minLimitPriceCents: minLimit,
      components: [{ baseMaterialCode: mat.code, qty: 1, shareRatioBP: 10000 }],
      assignedShopIds: shops.slice(0, 4).map((s) => s.id),
      assignedStoreIds: mat.o2oSalesEnabled === false ? [] : storeOutlets.map((s) => s.id),
      ignoreComponentPriceSync: false,
      status: 'ON_SHELF',
      updatedAt: new Date().toISOString(),
    };
    const res = dispatch({
      type: 'PRODUCT_UPSERT_SALES_SKU',
      product: salesProduct,
      operator: '商品主档管理员',
    });
    notifyActionResult(res, `已1:1生成销售商品 ${skuCode}`);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  const bulkActions = useMemo<BulkActionItem<BaseMaterial>[]>(
    () => [
      {
        key: 'gen-sales',
        label: '1:1生成销售商品',
        icon: <Sparkles />,
        onClick: (rows, clear) => {
          let created = 0;
          for (const mat of rows) {
            const targetCode = mat.code.startsWith('QS-')
              ? `SP-${mat.code.slice(3)}`
              : `SP-${mat.code}`;
            if (salesProducts.some((sp) => sp.skuCode === targetCode)) continue;
            handleGenerateOneToOneSalesSku(mat);
            created += 1;
          }
          pushToast({
            tone: created > 0 ? 'success' : 'info',
            title: created > 0 ? `已批量生成 ${created} 款销售商品` : '所选物料均已存在对应销售商品',
            description:
              created > 0
                ? '已按1:1映射写入销售商品库并重算店铺库存镜像。'
                : '如需创建多渠道衍生款，可点击单行「生销售品」。',
          });
          clear();
        },
      },
      {
        key: 'alloc-all-wh',
        label: '批量下发至全部仓库',
        icon: <Warehouse />,
        onClick: (rows, clear) => {
          const allWhIds = physicalWarehouses.map((w) => w.id);
          for (const mat of rows) {
            dispatch({
              type: 'PRODUCT_UPSERT_MATERIAL',
              material: { ...mat, allocatedWarehouseIds: allWhIds },
              operator: '批量仓储分配',
            });
          }
          pushToast({
            tone: 'success',
            title: '批量仓储分配完成',
            description: `已为 ${rows.length} 项基础物料分配全部 ${allWhIds.length} 个实体仓。`,
          });
          clear();
        },
      },
      {
        key: 'stop-sale',
        label: '批量停售并停传库存',
        variant: 'danger',
        onClick: (rows, clear) => {
          for (const mat of rows) {
            dispatch({
              type: 'PRODUCT_UPSERT_MATERIAL',
              material: {
                ...mat,
                saleLifecycle: 'STOP_SALE',
                status: 'DISCONTINUED',
                stopInventorySync: true,
              },
              operator: '批量停售',
            });
          }
          pushToast({
            tone: 'warning',
            title: '已批量停售并停传库存',
            description: `${rows.length} 项物料已置为停售且停止对外同步库存镜像。`,
          });
          clear();
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [salesProducts, physicalWarehouses, dispatch, pushToast],
  );

  const columns = useMemo<ColumnDef<BaseMaterial>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '物料编码',
        size: 158,
        minSize: 158,
        meta: { mono: true, headerLabel: '物料编码' } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => {
          const code = row.original.code;
          return (
            <div className="inline-flex items-center gap-1 whitespace-nowrap" data-stop-row-click="true">
              <button
                type="button"
                onClick={() => {
                  setDrawerMaterialId(row.original.id);
                  setDrawerTab('basic');
                }}
                className="tabular-nums text-xs font-medium text-[#1664FF] hover:text-[#0958D9] hover:underline"
              >
                {code}
              </button>
              <button
                type="button"
                title="复制物料编码"
                onClick={() => handleCopyCode(code)}
                className="inline-flex size-4 items-center justify-center rounded-md text-[#6B7785] hover:bg-[#EEF4FF] hover:text-[#1664FF]"
              >
                {copiedCode === code ? (
                  <Check className="size-3 text-[#389E0D]" />
                ) : (
                  <Copy className="size-2.5" />
                )}
              </button>
            </div>
          );
        },
      },
      {
        accessorKey: 'name',
        header: '基础物料名称',
        size: 230,
        minSize: 210,
        cell: ({ row }) => (
          <div className="truncate font-medium text-[#1D2129]" title={row.original.name}>
            {row.original.name}
          </div>
        ),
      },
      {
        accessorKey: 'barcode',
        header: '条形码 / 款号',
        size: 155,
        minSize: 148,
        meta: { mono: true, headerLabel: '条形码' } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-xs text-[#4E5969]">
            {row.original.barcode}
            {row.original.spuCode ? ` · ${row.original.spuCode}` : ''}
          </span>
        ),
      },
      {
        id: 'typeAndGift',
        header: '物料类型 / 赠品',
        size: 130,
        minSize: 124,
        cell: ({ row }) => {
          const m = row.original;
          const meta = MATERIAL_TYPE_META[m.materialType];
          const gType = m.giftType ?? 'NON_GIFT';
          return (
            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <StatusPill tone={meta.tone} size="sm">
                {meta.label}
              </StatusPill>
              {gType !== 'NON_GIFT' && (
                <StatusPill tone="warning" size="sm">
                  {GIFT_TYPE_LABELS[gType]}
                </StatusPill>
              )}
            </div>
          );
        },
      },
      {
        id: 'brandCat',
        header: '品牌 / 分类',
        size: 165,
        minSize: 155,
        cell: ({ row }) => (
          <span className="truncate text-xs text-[#4E5969]">
            {brandMap.get(row.original.brandId)?.name ?? row.original.brandId} /{' '}
            {categoryMap.get(row.original.categoryId)?.name ?? row.original.categoryId}
          </span>
        ),
      },
      {
        id: 'controls',
        header: '管控属性',
        size: 165,
        minSize: 155,
        enableSorting: false,
        meta: {
          headerLabel: '管控属性',
          csvFormatter: (r) =>
            [
              r.isCtrlStore === false ? '不管控库存' : '管库存',
              r.snManaged ? 'SN唯一码' : '',
              r.batchManaged ? `保质期(${r.shelfLifeDays ?? 365}天)` : '',
            ]
              .filter(Boolean)
              .join('/'),
        } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="inline-flex items-center gap-1 whitespace-nowrap">
              {m.snManaged && (
                <StatusPill tone="special" size="sm">
                  SN唯一码
                </StatusPill>
              )}
              {m.batchManaged && (
                <StatusPill tone="warning" size="sm">
                  效期{m.shelfLifeDays ?? 365}d
                </StatusPill>
              )}
              {!m.snManaged && !m.batchManaged && (
                <span className="text-xs text-[#6B7785]">
                  {m.isCtrlStore === false ? '虚拟免库存' : '常规批次'}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'costPriceCents',
        header: '成本价',
        size: 96,
        minSize: 90,
        meta: {
          numeric: true,
          headerLabel: '成本价',
          csvFormatter: (r) => formatCents(r.costPriceCents, { withSymbol: false }),
        } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => formatCents(row.original.costPriceCents),
      },
      {
        accessorKey: 'standardPriceCents',
        header: '零售价',
        size: 96,
        minSize: 90,
        meta: {
          numeric: true,
          headerLabel: '标准零售价',
          csvFormatter: (r) => formatCents(r.standardPriceCents, { withSymbol: false }),
        } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => formatCents(row.original.standardPriceCents),
      },
      {
        id: 'availableQty',
        header: '全仓可用',
        size: 96,
        minSize: 90,
        meta: { numeric: true, headerLabel: '全仓可用库存' } satisfies ProColumnMeta<BaseMaterial>,
        accessorFn: (row) =>
          row.isCtrlStore === false || row.materialType === 'VIRTUAL_CARD'
            ? 9999
            : (stockByMaterial.get(row.code)?.available ?? 0),
        cell: ({ row, getValue }) => {
          const val = getValue<number>();
          return row.original.isCtrlStore === false ||
            row.original.materialType === 'VIRTUAL_CARD' ? (
            <span className="text-xs text-[#6B7785]">不限</span>
          ) : (
            <span>{formatNumber(val)}</span>
          );
        },
      },
      {
        id: 'specPack',
        header: '毛重 / 箱规',
        size: 135,
        minSize: 128,
        meta: { numeric: true, headerLabel: '毛重与箱规' } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-[#4E5969]">
            {row.original.weightGrams}g · {row.original.unitsPerCarton}
            {row.original.unitName}/箱
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '销售状态',
        size: 105,
        minSize: 100,
        cell: ({ row }) => {
          const lc =
            row.original.saleLifecycle ??
            (row.original.status === 'ACTIVE' ? 'ON_SALE' : 'STOP_SALE');
          return (
            <StatusPill
              tone={lc === 'ON_SALE' ? 'success' : lc === 'STOP_SALE' ? 'warning' : 'neutral'}
              size="sm"
            >
              {SALE_LIFECYCLE_LABELS[lc]}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 158,
        minSize: 155,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<BaseMaterial>,
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-2 whitespace-nowrap" data-stop-row-click="true">
            <button
              type="button"
              onClick={() => {
                setDrawerMaterialId(row.original.id);
                setDrawerTab('basic');
              }}
              className="text-xs text-[#1664FF] hover:underline"
            >
              详情
            </button>
            <button
              type="button"
              onClick={() => openMaterialForm(row.original)}
              className="text-xs text-[#1664FF] hover:underline"
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => handleGenerateOneToOneSalesSku(row.original)}
              className="text-xs text-[#1664FF] hover:underline"
            >
              生销售品
            </button>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [brandMap, categoryMap, stockByMaterial, copiedCode],
  );

  const inspectedMaterial = useMemo(
    () => baseMaterials.find((m) => m.id === drawerMaterialId) ?? null,
    [baseMaterials, drawerMaterialId],
  );

  const inspectedLinkedSales = useMemo(
    () => (inspectedMaterial ? linkedSalesByMaterial.get(inspectedMaterial.code) ?? [] : []),
    [inspectedMaterial, linkedSalesByMaterial],
  );

  const inspectedSnCount = useMemo(
    () =>
      inspectedMaterial
        ? snItems.filter(
            (sn) => sn.baseMaterialCode === inspectedMaterial.code && sn.status === 'IN_STOCK',
          ).length
        : 0,
    [inspectedMaterial, snItems],
  );

  const inspectedBatches = useMemo(
    () =>
      inspectedMaterial
        ? batches.filter((b) => b.baseMaterialCode === inspectedMaterial.code && b.qty > 0)
        : [],
    [inspectedMaterial, batches],
  );

  const inspectedAuditLogs = useMemo(
    () =>
      inspectedMaterial
        ? auditLogs
            .filter(
              (l) =>
                l.summary.includes(inspectedMaterial.code) ||
                l.summary.includes(inspectedMaterial.name),
            )
            .slice(0, 10)
        : [],
    [inspectedMaterial, auditLogs],
  );

  // ==================== 全宽5分区生产级物料建档/编辑页 ====================
  if (viewMode === 'form') {
    const costCents = yuanTextToCents(form.costPriceYuan);
    const stdCents = yuanTextToCents(form.standardPriceYuan);
    const palletTotalUnits =
      Math.max(1, Number(form.unitsPerCarton) || 1) *
      Math.max(1, Number(form.cartonsPerPallet) || 1);

    return (
      <div className="space-y-3">
        <EnterpriseFormHeader
          title={form.id ? `编辑基础物料档案 · ${form.code}` : '新建基础物料档案'}
          subtitle="底层物理库存与采购核算主档（与销售商品SKU解耦）"
          onBack={() => setViewMode('list')}
          anchors={[
            { id: 'mat-sec-basic', label: '1. 基本信息与业务开关' },
            { id: 'mat-sec-attr', label: '2. 类目属性与组套BOM' },
            { id: 'mat-sec-price', label: '3. 价格成本与箱规体积' },
            { id: 'mat-sec-batch', label: '4. 保质期与效期批次' },
            { id: 'mat-sec-tax', label: '5. 发票税务与仓库分配' },
          ]}
        />

        {/* 分区1：基本信息与管控开关 */}
        <EnterpriseFormSection
          id="mat-sec-basic"
          title="基本信息与核心管控标识"
          description="定义物料编码、款号、分类归属及全渠道/唯一码管控规则"
        >
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="物料类型" required>
              <Select
                value={form.materialType}
                onValueChange={(v) => {
                  const nextType = v as MaterialCategory;
                  setForm((p) => ({
                    ...p,
                    materialType: nextType,
                    giftType: nextType === 'GIFT' ? 'NORMAL_GIFT' : p.giftType,
                    isCtrlStore:
                      nextType === 'VIRTUAL' || nextType === 'VIRTUAL_CARD'
                        ? false
                        : p.isCtrlStore,
                  }));
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MATERIAL_TYPE_META) as MaterialCategory[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {MATERIAL_TYPE_META[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="赠品属性">
              <Select
                value={form.giftType}
                onValueChange={(v) => setForm((p) => ({ ...p, giftType: v as MaterialGiftType }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NON_GIFT">非赠品（常规正价/配件）</SelectItem>
                  <SelectItem value="NORMAL_GIFT">普通赠品（同品随单赠送）</SelectItem>
                  <SelectItem value="PURCHASED_GIFT">外采赠品（独立营销物料）</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="物料编码" required hint="唯一物理SKU编码，保存后不可修改">
              <Input
                disabled={Boolean(form.id)}
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="如 QS-GAN-140W"
              />
            </EnterpriseField>

            <EnterpriseField label="物料条码 (EAN-13/69码)" required>
              <Input
                value={form.barcode}
                onChange={(e) => setForm((p) => ({ ...p, barcode: e.target.value }))}
                placeholder="13位标准商品条码"
              />
            </EnterpriseField>

            <EnterpriseField label="物料名称" required span={2}>
              <Input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="如 强盛140W氮化镓三口极速快充头"
              />
            </EnterpriseField>

            <EnterpriseField label="物料规格描述" span={2}>
              <Input
                value={form.specifications}
                onChange={(e) => setForm((p) => ({ ...p, specifications: e.target.value }))}
                placeholder="如 140W 2C1A 折叠插脚 国标3C认证"
              />
            </EnterpriseField>

            <EnterpriseField label="所属款号 (SPU)">
              <Input
                value={form.spuCode}
                onChange={(e) => setForm((p) => ({ ...p, spuCode: e.target.value }))}
                placeholder="如 SPU-QS-GAN140"
              />
            </EnterpriseField>

            <EnterpriseField label="外部ERP物料号">
              <Input
                value={form.erpExternalCode}
                onChange={(e) => setForm((p) => ({ ...p, erpExternalCode: e.target.value }))}
                placeholder="对接SAP/金蝶/用友编码"
              />
            </EnterpriseField>

            <EnterpriseField label="所属品牌" required>
              <Select
                value={form.brandId}
                onValueChange={(v) => setForm((p) => ({ ...p, brandId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {brands.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="所属物料类目" required hint="切换类目将自动加载对应动态扩展属性">
              <Select
                value={form.categoryId}
                onValueChange={(v) => setForm((p) => ({ ...p, categoryId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.level === 2 ? '└─ ' : ''}
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="销售组织 (BBU)">
              <Input
                value={form.bbuOrgName}
                onChange={(e) => setForm((p) => ({ ...p, bbuOrgName: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="主档来源">
              <Select
                value={form.sourceSystem}
                onValueChange={(v) =>
                  setForm((p) => ({
                    ...p,
                    sourceSystem: v as NonNullable<BaseMaterial['sourceSystem']>,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOCAL">OMS本地建档</SelectItem>
                  <SelectItem value="ERP_SYNC">ERP主档下发</SelectItem>
                  <SelectItem value="PIM_SYNC">商品中台同步</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="销售生命周期" required>
              <Select
                value={form.saleLifecycle}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, saleLifecycle: v as MaterialSaleLifecycle }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ON_SALE">在售（允许下单与库存同步）</SelectItem>
                  <SelectItem value="STOP_SALE">停售（暂停新增铺货与同步）</SelectItem>
                  <SelectItem value="DELISTED">退市（彻底归档禁采禁售）</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="特殊扫码采集配置">
              <Select
                value={form.specialScanMode}
                onValueChange={(v) =>
                  setForm((p) => ({
                    ...p,
                    specialScanMode: v as NonNullable<BaseMaterial['specialScanMode']>,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">标准逐件条码/SN扫描</SelectItem>
                  <SelectItem value="RANGE_SCAN">号段起止区间批量扫描</SelectItem>
                  <SelectItem value="COMPLEX_BARCODE">GS1复合二维码解析</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>
          </div>

          {/* 4个核心业务开关矩阵 */}
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#F0F2F5] pt-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2">
              <div>
                <div className="text-xs font-medium text-[#1D2129]">管控实物库存</div>
                <div className="text-[11px] text-[#6B7785]">虚拟卡券可关闭免校验库存</div>
              </div>
              <Switch
                size="sm"
                checked={form.isCtrlStore}
                onCheckedChange={(c) => setForm((p) => ({ ...p, isCtrlStore: c }))}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2">
              <div>
                <div className="text-xs font-medium text-[#1D2129]">全渠道销售共享</div>
                <div className="text-[11px] text-[#6B7785]">参与公域与私域统一库存池</div>
              </div>
              <Switch
                size="sm"
                checked={form.omnichannelEnabled}
                onCheckedChange={(c) => setForm((p) => ({ ...p, omnichannelEnabled: c }))}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2">
              <div>
                <div className="text-xs font-medium text-[#1D2129]">门店O2O可售</div>
                <div className="text-[11px] text-[#6B7785]">允许派发至线下体验店自提/同城</div>
              </div>
              <Switch
                size="sm"
                checked={form.o2oSalesEnabled}
                onCheckedChange={(c) => setForm((p) => ({ ...p, o2oSalesEnabled: c }))}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2">
              <div className="min-w-0 pr-2">
                <div className="flex items-center gap-1 text-xs font-medium text-[#1D2129]">
                  <span>唯一码 (SN) 追踪</span>
                  {editingStockOnHand > 0 && (
                    <Lock className="size-3 text-[#FA8C16]" aria-label="在库锁定" />
                  )}
                </div>
                <div className="truncate text-[11px] text-[#6B7785]">
                  {editingStockOnHand > 0
                    ? `在库${editingStockOnHand}件，已锁定防错账`
                    : '出库必扫序列号、退货防调包'}
                </div>
              </div>
              <Switch
                size="sm"
                disabled={editingStockOnHand > 0}
                checked={form.snManaged}
                onCheckedChange={(c) => setForm((p) => ({ ...p, snManaged: c }))}
              />
            </div>
          </div>
        </EnterpriseFormSection>

        {/* 分区2：动态类目属性与半成品组套BOM */}
        <EnterpriseFormSection
          id="mat-sec-attr"
          title="类目扩展属性与子物料关联"
          description={`当前类目「${categoryMap.get(form.categoryId)?.name ?? ''}」绑定了 ${currentCategoryAttributes.length} 项行业规格属性`}
        >
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="外观主色系">
              <Input
                value={form.colorName}
                onChange={(e) => setForm((p) => ({ ...p, colorName: e.target.value }))}
                placeholder="如 钛空灰 / 曜石黑 / 冰川银"
              />
            </EnterpriseField>

            {currentCategoryAttributes.map((attr) => {
              const curVal = form.attributeValues[attr.id] ?? '';
              return (
                <EnterpriseField
                  key={attr.id}
                  label={`${attr.name} (${attr.code})`}
                  required={attr.required}
                >
                  {attr.inputType === 'SINGLE_SELECT' && attr.options.length > 0 ? (
                    <Select
                      value={curVal || '__UNSET__'}
                      onValueChange={(v) =>
                        setForm((p) => ({
                          ...p,
                          attributeValues: {
                            ...p.attributeValues,
                            [attr.id]: v === '__UNSET__' ? '' : v,
                          },
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={`选择${attr.name}`} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__UNSET__">请选择</SelectItem>
                        {attr.options.map((opt) => (
                          <SelectItem key={opt} value={opt}>
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : attr.inputType === 'MULTI_SELECT' && attr.options.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#DCE1EA] bg-white px-2.5 py-1.5">
                      {attr.options.map((opt) => {
                        const selectedList = curVal ? curVal.split(',').filter(Boolean) : [];
                        const checked = selectedList.includes(opt);
                        return (
                          <label
                            key={opt}
                            className="inline-flex cursor-pointer items-center gap-1 text-xs text-[#333333]"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => {
                                const next = checked
                                  ? selectedList.filter((i) => i !== opt)
                                  : [...selectedList, opt];
                                setForm((p) => ({
                                  ...p,
                                  attributeValues: {
                                    ...p.attributeValues,
                                    [attr.id]: next.join(','),
                                  },
                                }));
                              }}
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      type={attr.inputType === 'NUMBER' ? 'number' : 'text'}
                      value={curVal}
                      placeholder={`请输入${attr.name}`}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          attributeValues: {
                            ...p.attributeValues,
                            [attr.id]: e.target.value,
                          },
                        }))
                      }
                    />
                  )}
                </EnterpriseField>
              );
            })}
          </div>

          {/* 半成品/礼盒关联子物料BOM表 */}
          {(form.materialType === 'SEMI_FINISHED' || form.materialType === 'GIFT_BOX') && (
            <div className="mt-4 border-t border-[#F0F2F5] pt-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1D2129]">
                  半成品 / 礼盒加工子物料配比清单 (BOM)
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const candidate =
                      baseMaterials.find((m) => m.code !== form.code)?.code ?? 'QS-CBL-240W';
                    setForm((p) => ({
                      ...p,
                      semiFinishedComponents: [
                        ...p.semiFinishedComponents,
                        { childMaterialCode: candidate, ratioQty: 1 },
                      ],
                    }));
                  }}
                >
                  <Plus className="size-3" />
                  添加子物料行
                </Button>
              </div>
              {form.semiFinishedComponents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E8ECF2] py-4 text-center text-xs text-[#6B7785]">
                  暂无关联子物料，点击右上方「添加子物料行」配置组装配比
                </div>
              ) : (
                <table className="w-full border-collapse border border-[#E8ECF2] text-left text-xs">
                  <thead>
                    <tr className="bg-[#F5F7FA] text-[#333333]">
                      <th className="h-8 border-b border-[#E8ECF2] px-3">子物料</th>
                      <th className="h-8 w-36 border-b border-[#E8ECF2] px-3">配比数量</th>
                      <th className="h-8 w-20 border-b border-[#E8ECF2] px-3 text-left">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1F6]">
                    {form.semiFinishedComponents.map((comp, idx) => (
                      <tr key={`${comp.childMaterialCode}-${idx}`}>
                        <td className="px-3 py-1.5">
                          <Select
                            value={comp.childMaterialCode}
                            onValueChange={(v) =>
                              setForm((p) => ({
                                ...p,
                                semiFinishedComponents: p.semiFinishedComponents.map((r, i) =>
                                  i === idx ? { ...r, childMaterialCode: v } : r,
                                ),
                              }))
                            }
                          >
                            <SelectTrigger size="sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {baseMaterials
                                .filter((m) => m.code !== form.code)
                                .map((m) => (
                                  <SelectItem key={m.code} value={m.code}>
                                    {m.code} · {m.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-3 py-1.5">
                          <Input
                            inputSize="sm"
                            type="number"
                            min={1}
                            value={String(comp.ratioQty)}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                semiFinishedComponents: p.semiFinishedComponents.map((r, i) =>
                                  i === idx
                                    ? { ...r, ratioQty: Math.max(1, Number(e.target.value) || 1) }
                                    : r,
                                ),
                              }))
                            }
                          />
                        </td>
                        <td className="px-3 py-1.5 text-left">
                          <button
                            type="button"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                semiFinishedComponents: p.semiFinishedComponents.filter(
                                  (_, i) => i !== idx,
                                ),
                              }))
                            }
                            className="inline-flex items-center text-[#CF1322] hover:underline"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </EnterpriseFormSection>

        {/* 分区3：价格成本与物理箱规 */}
        <EnterpriseFormSection
          id="mat-sec-price"
          title="价格成本与物理箱规参数"
          description="供业财毛利核算、智能调拨排车体积托数计算及WMS收发货称重校验使用"
        >
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="加权成本价 (元)" required>
              <Input
                type="number"
                step="0.01"
                value={form.costPriceYuan}
                onChange={(e) => setForm((p) => ({ ...p, costPriceYuan: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="核定采购价 (元)">
              <Input
                type="number"
                step="0.01"
                value={form.purchasingPriceYuan}
                onChange={(e) => setForm((p) => ({ ...p, purchasingPriceYuan: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="标准零售价 (元)" required>
              <Input
                type="number"
                step="0.01"
                value={form.standardPriceYuan}
                onChange={(e) => setForm((p) => ({ ...p, standardPriceYuan: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="组装/委外加工费 (元)">
              <Input
                type="number"
                step="0.01"
                value={form.processingFeeYuan}
                onChange={(e) => setForm((p) => ({ ...p, processingFeeYuan: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="结算币种">
              <Select
                value={form.currency}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, currency: v as 'CNY' | 'USD' | 'HKD' }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CNY">CNY (人民币)</SelectItem>
                  <SelectItem value="USD">USD (美元)</SelectItem>
                  <SelectItem value="HKD">HKD (港币)</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="基础计量单位" required>
              <Select
                value={form.unitName}
                onValueChange={(v) => setForm((p) => ({ ...p, unitName: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {packagingUnits.map((u) => (
                    <SelectItem key={u.id} value={u.name}>
                      {u.name} ({u.code})
                    </SelectItem>
                  ))}
                  {!packagingUnits.some((u) => u.name === '张') && (
                    <SelectItem value="张">张 (CARD)</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="单品毛重 (g)" hint="含彩盒包装称重">
              <Input
                type="number"
                value={form.weightGrams}
                onChange={(e) => setForm((p) => ({ ...p, weightGrams: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="单品净重 (g)" hint="裸机/裸件净重">
              <Input
                type="number"
                value={form.netWeightGrams}
                onChange={(e) => setForm((p) => ({ ...p, netWeightGrams: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="外盒长 (mm)">
              <Input
                type="number"
                value={form.lengthMm}
                onChange={(e) => updateDimension('lengthMm', e.target.value)}
              />
            </EnterpriseField>

            <EnterpriseField label="外盒宽 (mm)">
              <Input
                type="number"
                value={form.widthMm}
                onChange={(e) => updateDimension('widthMm', e.target.value)}
              />
            </EnterpriseField>

            <EnterpriseField label="外盒高 (mm)">
              <Input
                type="number"
                value={form.heightMm}
                onChange={(e) => updateDimension('heightMm', e.target.value)}
              />
            </EnterpriseField>

            <EnterpriseField label="单品体积 (cm³)" hint="长×宽×高自动折算">
              <Input
                type="number"
                value={form.volumeCm3}
                onChange={(e) => setForm((p) => ({ ...p, volumeCm3: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="标准装箱数 (件/箱)">
              <Input
                type="number"
                value={form.unitsPerCarton}
                onChange={(e) => setForm((p) => ({ ...p, unitsPerCarton: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="标准打托数 (箱/托)">
              <Input
                type="number"
                value={form.cartonsPerPallet}
                onChange={(e) => setForm((p) => ({ ...p, cartonsPerPallet: e.target.value }))}
              />
            </EnterpriseField>
          </div>
        </EnterpriseFormSection>

        {/* 分区4：保质期与效期批次管控 */}
        <EnterpriseFormSection
          id="mat-sec-batch"
          title="保质期与FEFO效期批次管控"
          description="适用于含锂电池、化学耗材等需按到期日先到期先出（FEFO）的物料"
          extra={
            <div className="flex items-center gap-2 text-xs">
              {editingStockOnHand > 0 && (
                <span className="inline-flex items-center gap-1 text-[#D46B08]">
                  <Lock className="size-3" />
                  在库实物 {editingStockOnHand} 件，禁止变更批次开关
                </span>
              )}
              <span className="text-[#4E5969]">启用保质期批次管理</span>
              <Switch
                size="sm"
                disabled={editingStockOnHand > 0}
                checked={form.batchManaged}
                onCheckedChange={(c) => setForm((p) => ({ ...p, batchManaged: c }))}
              />
            </div>
          }
        >
          {!form.batchManaged ? (
            <p className="text-xs text-[#6B7785]">
              当前未启用保质期效期批次管理；如需管控生产日期、到期日与五级效期防线，请开启右上角开关。
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
              <EnterpriseField label="总保质期天数 (天)" required>
                <Input
                  type="number"
                  value={form.shelfLifeDays}
                  onChange={(e) => setForm((p) => ({ ...p, shelfLifeDays: e.target.value }))}
                />
              </EnterpriseField>
              <EnterpriseField label="临期预警天数 (天)" hint="剩余天数≤此值标黄预警">
                <Input
                  type="number"
                  value={form.warningThresholdDays}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, warningThresholdDays: e.target.value }))
                  }
                />
              </EnterpriseField>
              <EnterpriseField label="退出可售库存天数 (天)" hint="自动冻结停止线上售卖">
                <Input
                  type="number"
                  value={form.quitStockDays}
                  onChange={(e) => setForm((p) => ({ ...p, quitStockDays: e.target.value }))}
                />
              </EnterpriseField>
              <EnterpriseField label="采购禁收天数 (天)" hint="入库剩余效期低于此值拒收">
                <Input
                  type="number"
                  value={form.rejectInboundDays}
                  onChange={(e) => setForm((p) => ({ ...p, rejectInboundDays: e.target.value }))}
                />
              </EnterpriseField>
              <EnterpriseField label="仓库禁售出库天数 (天)" hint="WMS拣货复核硬拦截线">
                <Input
                  type="number"
                  value={form.forbidOutboundDays}
                  onChange={(e) => setForm((p) => ({ ...p, forbidOutboundDays: e.target.value }))}
                />
              </EnterpriseField>
            </div>
          )}
        </EnterpriseFormSection>

        {/* 分区5：发票税务与仓储分配 */}
        <EnterpriseFormSection
          id="mat-sec-tax"
          title="发票税务编码与下发实体仓分配"
          description="对接数电发票开具系统与下游WMS商品主档下发"
        >
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            <EnterpriseField label="销项增值税率" required>
              <Select
                value={form.taxRateBP}
                onValueChange={(v) => setForm((p) => ({ ...p, taxRateBP: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1300">13.00%（实物硬件标准税率）</SelectItem>
                  <SelectItem value="900">9.00%</SelectItem>
                  <SelectItem value="600">6.00%（现代技术服务/虚拟延保）</SelectItem>
                  <SelectItem value="0">0.00%（免税）</SelectItem>
                </SelectContent>
              </Select>
            </EnterpriseField>

            <EnterpriseField label="开票货物或应税劳务名称" required>
              <Input
                value={form.taxItemName}
                onChange={(e) => setForm((p) => ({ ...p, taxItemName: e.target.value }))}
                placeholder="如 *电子元件*氮化镓电源适配器"
              />
            </EnterpriseField>

            <EnterpriseField label="19位税收分类编码" required>
              <Input
                value={form.taxCategoryCode}
                onChange={(e) => setForm((p) => ({ ...p, taxCategoryCode: e.target.value }))}
              />
            </EnterpriseField>

            <EnterpriseField label="停传线上库存镜像">
              <div className="flex h-[30px] items-center justify-between rounded-lg border border-[#DCE1EA] px-2.5 text-xs">
                <span className="text-[#4E5969]">
                  {form.stopInventorySync ? '已开启停传（线上置零）' : '正常向平台同步库存'}
                </span>
                <Switch
                  size="sm"
                  checked={form.stopInventorySync}
                  onCheckedChange={(c) => setForm((p) => ({ ...p, stopInventorySync: c }))}
                />
              </div>
            </EnterpriseField>
          </div>

          <div className="mt-4 border-t border-[#F0F2F5] pt-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#333333]">
                授权下发实体仓库 ({form.allocatedWarehouseIds.length}/{physicalWarehouses.length})
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      allocatedWarehouseIds: physicalWarehouses.map((w) => w.id),
                    }))
                  }
                  className="text-[#1664FF] hover:underline"
                >
                  全选全部仓库
                </button>
                <span className="text-[#E5E8EF]">|</span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      allocatedWarehouseIds: physicalWarehouses
                        .filter((w) => w.type !== 'STORE_WAREHOUSE')
                        .map((w) => w.id),
                    }))
                  }
                  className="text-[#1664FF] hover:underline"
                >
                  仅选电商大仓
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {physicalWarehouses.map((wh) => {
                const checked = form.allocatedWarehouseIds.includes(wh.id);
                return (
                  <label
                    key={wh.id}
                    className={[
                      'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                      checked
                        ? 'border-[#1664FF] bg-[#F5F9FF] text-[#1D2129]'
                        : 'border-[#E8ECF2] bg-white text-[#4E5969] hover:bg-[#FAFBFD]',
                    ].join(' ')}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() =>
                        setForm((p) => ({
                          ...p,
                          allocatedWarehouseIds: checked
                            ? p.allocatedWarehouseIds.filter((id) => id !== wh.id)
                            : [...p.allocatedWarehouseIds, wh.id],
                        }))
                      }
                    />
                    <span className="truncate font-medium">{wh.name}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-[#6B7785]">{wh.code}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </EnterpriseFormSection>

        <EnterpriseFormFooter
          summary={
            <span>
              参考毛利率：
              <strong className="font-semibold text-[#1D2129]">
                {formatMarginPercent(stdCents, costCents)}
              </strong>{' '}
              · 整托标准件数：
              <strong className="font-semibold text-[#1D2129]">
                {formatNumber(palletTotalUnits)} {form.unitName}/托
              </strong>
            </span>
          }
        >
          <Button variant="secondary" size="md" onClick={() => setViewMode('list')}>
            取消返回
          </Button>
          <Button variant="primary" size="md" onClick={handleSaveMaterial}>
            保存基础物料档案
          </Button>
        </EnterpriseFormFooter>
      </div>
    );
  }

  // ==================== 五段式物料主档列表视图 ====================
  return (
    <div className="space-y-3">
      <PageHeader title="基础物料管理" />

      <ProTable
        tableId="product-base-materials"
        data={filteredData}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={activeTab}
        onStatusTabChange={setActiveTab}
        searchPlaceholder="物料编码/名称/条码/款号/ERP号（支持空格批量粘贴）"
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
          <Button size="sm" variant="primary" onClick={() => openMaterialForm()}>
            <Plus className="size-3.5" />
            <span>新增基础物料</span>
          </Button>
        }
        pinnedLeft={['code']}
        pinnedRight={['actions']}
        enableRowSelection
        bulkActions={bulkActions}
        csvFileName="强盛科技_基础物料主档"
        onRowClick={(row) => {
          setDrawerMaterialId(row.id);
          setDrawerTab('basic');
        }}
      />

      {/* 全宽工作区基础物料详情页 */}
      <DetailDrawer
        open={Boolean(inspectedMaterial)}
        onOpenChange={(open) => !open && setDrawerMaterialId(null)}
        title={inspectedMaterial?.name ?? '基础物料详情'}
        docNo={inspectedMaterial?.code}
        status={
          inspectedMaterial && (
            <StatusPill
              tone={
                (inspectedMaterial.saleLifecycle ?? 'ON_SALE') === 'ON_SALE' &&
                inspectedMaterial.status === 'ACTIVE'
                  ? 'success'
                  : 'warning'
              }
            >
              {
                SALE_LIFECYCLE_LABELS[
                  inspectedMaterial.saleLifecycle ??
                    (inspectedMaterial.status === 'ACTIVE' ? 'ON_SALE' : 'STOP_SALE')
                ]
              }
            </StatusPill>
          )
        }
        headerActions={
          inspectedMaterial && (
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="outline"
                onClick={() => handleGenerateOneToOneSalesSku(inspectedMaterial)}
              >
                <Sparkles className="size-3" />
                1:1生成销售商品
              </Button>
              <Button
                size="xs"
                variant="primary"
                onClick={() => openMaterialForm(inspectedMaterial)}
              >
                <Pencil className="size-3" />
                编辑档案
              </Button>
            </div>
          )
        }
      >
        {inspectedMaterial && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="basic">基本信息与扩展属性</TabsTrigger>
              <TabsTrigger value="price">价格税务与物理箱规</TabsTrigger>
              <TabsTrigger value="ctrl">唯一码与效期批次</TabsTrigger>
              <TabsTrigger value="sales" badge={inspectedLinkedSales.length}>
                关联销售商品与日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="space-y-3">
              <DrawerSection title="基础识别与业务开关">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    { label: '物料编码', value: inspectedMaterial.code, mono: true },
                    { label: '条形码 (EAN-13)', value: inspectedMaterial.barcode, mono: true },
                    { label: '所属款号 (SPU)', value: inspectedMaterial.spuCode ?? '-', mono: true },
                    {
                      label: '外部ERP物料编码',
                      value: inspectedMaterial.erpExternalCode ?? '-',
                      mono: true,
                    },
                    { label: '规格描述', value: inspectedMaterial.specifications ?? '-' },
                    { label: '外观颜色', value: inspectedMaterial.colorName ?? '-' },
                    {
                      label: '所属品牌',
                      value:
                        brandMap.get(inspectedMaterial.brandId)?.name ?? inspectedMaterial.brandId,
                    },
                    {
                      label: '所属分类',
                      value:
                        categoryMap.get(inspectedMaterial.categoryId)?.name ??
                        inspectedMaterial.categoryId,
                    },
                    {
                      label: '物料类型 / 赠品属性',
                      value: `${MATERIAL_TYPE_META[inspectedMaterial.materialType].label} / ${
                        GIFT_TYPE_LABELS[inspectedMaterial.giftType ?? 'NON_GIFT']
                      }`,
                    },
                    {
                      label: '销售组织 (BBU)',
                      value: inspectedMaterial.bbuOrgName ?? '强盛中国区数码零售事业部',
                    },
                    {
                      label: '数据来源',
                      value: SOURCE_SYSTEM_LABELS[inspectedMaterial.sourceSystem ?? 'LOCAL'],
                    },
                    {
                      label: '特殊扫码规则',
                      value: SCAN_MODE_LABELS[inspectedMaterial.specialScanMode ?? 'NONE'],
                    },
                    {
                      label: '库存与渠道开关',
                      value: [
                        inspectedMaterial.isCtrlStore === false ? '免库存管控' : '管控实物库存',
                        inspectedMaterial.omnichannelEnabled !== false ? '全渠道共享' : '单渠道',
                        inspectedMaterial.o2oSalesEnabled !== false ? '支持门店O2O' : '禁O2O',
                      ].join(' · '),
                    },
                    {
                      label: '最后更新时间',
                      value: formatDateTime(inspectedMaterial.updatedAt),
                      mono: true,
                    },
                  ]}
                />
              </DrawerSection>

              <DrawerSection title="类目扩展规格属性值">
                {Object.keys(inspectedMaterial.attributeValues ?? {}).length === 0 ? (
                  <p className="text-xs text-[#6B7785]">尚未维护类目扩展属性</p>
                ) : (
                  <DrawerKvGrid
                    cols={3}
                    items={Object.entries(inspectedMaterial.attributeValues ?? {}).map(
                      ([attrId, val]) => ({
                        label: attributeMap.get(attrId)?.name ?? attrId,
                        value: val || '-',
                      }),
                    )}
                  />
                )}
              </DrawerSection>
            </TabsContent>

            <TabsContent value="price" className="space-y-3">
              <DrawerSection title="价格成本与开票税务">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    {
                      label: '加权成本价',
                      value: formatCents(inspectedMaterial.costPriceCents),
                      mono: true,
                    },
                    {
                      label: '核定采购价',
                      value: formatCents(
                        inspectedMaterial.purchasingPriceCents ?? inspectedMaterial.costPriceCents,
                      ),
                      mono: true,
                    },
                    {
                      label: '标准零售价',
                      value: formatCents(inspectedMaterial.standardPriceCents),
                      mono: true,
                    },
                    {
                      label: '参考毛利率',
                      value: formatMarginPercent(
                        inspectedMaterial.standardPriceCents,
                        inspectedMaterial.costPriceCents,
                      ),
                      mono: true,
                    },
                    {
                      label: '委外加工费 / 币种',
                      value: `${formatCents(inspectedMaterial.processingFeeCents ?? 0)} (${
                        inspectedMaterial.currency ?? 'CNY'
                      })`,
                      mono: true,
                    },
                    {
                      label: '销项税率',
                      value: formatBasisPoints(inspectedMaterial.taxRateBP),
                      mono: true,
                    },
                    {
                      label: '开票货物或劳务名称',
                      value: inspectedMaterial.taxItemName ?? `*电子元件*${inspectedMaterial.name}`,
                    },
                    {
                      label: '19位税收分类编码',
                      value: inspectedMaterial.taxCategoryCode,
                      mono: true,
                    },
                  ]}
                />
              </DrawerSection>

              <DrawerSection title="物理尺寸、箱规托盘与已分配仓库">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    {
                      label: '毛重 / 净重',
                      value: `毛重 ${inspectedMaterial.weightGrams}g (${formatWeightGrams(
                        inspectedMaterial.weightGrams,
                      )}) / 净重 ${inspectedMaterial.netWeightGrams ?? '-'}g`,
                      mono: true,
                    },
                    {
                      label: '长×宽×高 / 体积',
                      value:
                        inspectedMaterial.lengthMm &&
                        inspectedMaterial.widthMm &&
                        inspectedMaterial.heightMm
                          ? `${inspectedMaterial.lengthMm}×${inspectedMaterial.widthMm}×${
                              inspectedMaterial.heightMm
                            } mm (${inspectedMaterial.volumeCm3 ?? '-'} cm³)`
                          : '无物理尺寸',
                      mono: true,
                    },
                    {
                      label: '装箱数 / 整托件数',
                      value: `${inspectedMaterial.unitsPerCarton}${inspectedMaterial.unitName}/箱 · ${
                        inspectedMaterial.cartonsPerPallet
                      }箱/托（共 ${
                        inspectedMaterial.unitsPerCarton * inspectedMaterial.cartonsPerPallet
                      } ${inspectedMaterial.unitName}/托）`,
                      mono: true,
                    },
                    {
                      label: `已授权下发仓库 (${inspectedMaterial.allocatedWarehouseIds.length})`,
                      value: inspectedMaterial.allocatedWarehouseIds
                        .map(
                          (id) =>
                            physicalWarehouses.find((w) => w.id === id)?.name ?? id,
                        )
                        .join('、'),
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="ctrl" className="space-y-3">
              <DrawerSection title="SN唯一码与五级保质期防线">
                <DrawerKvGrid
                  cols={3}
                  items={[
                    {
                      label: 'SN唯一码追踪',
                      value: inspectedMaterial.snManaged
                        ? `已开启（当前在库有效SN ${formatNumber(inspectedSnCount)} 枚）`
                        : '未开启',
                    },
                    {
                      label: 'FEFO保质期批次管控',
                      value: inspectedMaterial.batchManaged
                        ? `已开启（在库批次 ${inspectedBatches.length} 组）`
                        : '未开启',
                    },
                    {
                      label: '总保质期 / 临期预警线',
                      value: inspectedMaterial.batchManaged
                        ? `${inspectedMaterial.shelfLifeDays ?? '-'} 天 / 剩余 ≤ ${
                            inspectedMaterial.warningThresholdDays ?? '-'
                          } 天预警`
                        : '-',
                    },
                    {
                      label: '退出可售库存天数',
                      value: inspectedMaterial.batchManaged
                        ? `${inspectedMaterial.quitStockDays ?? 30} 天`
                        : '-',
                    },
                    {
                      label: '采购入库禁收天数',
                      value: inspectedMaterial.batchManaged
                        ? `${inspectedMaterial.rejectInboundDays ?? 240} 天`
                        : '-',
                    },
                    {
                      label: '仓库出库禁售天数',
                      value: inspectedMaterial.batchManaged
                        ? `${inspectedMaterial.forbidOutboundDays ?? 15} 天`
                        : '-',
                    },
                  ]}
                />
              </DrawerSection>

              {inspectedBatches.length > 0 && (
                <DrawerSection title={`在库效期批次台账 (${inspectedBatches.length})`}>
                  <table className="w-full border-collapse border border-[#E8ECF2] text-left text-xs">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-[#333333]">
                        <th className="h-8 border-b border-[#E8ECF2] px-3">批次号</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">实体仓</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">到期日</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">效期状态</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3 text-right">在库件数</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1F6]">
                      {inspectedBatches.map((b) => (
                        <tr key={b.id}>
                          <td className="px-3 py-1.5 tabular-nums font-medium">{b.batchNo}</td>
                          <td className="px-3 py-1.5">{b.physicalWarehouseId}</td>
                          <td className="px-3 py-1.5 tabular-nums">{b.expiryDate}</td>
                          <td className="px-3 py-1.5">
                            <StatusPill tone={b.nearExpiryAlert ? 'danger' : 'success'} size="sm">
                              {b.nearExpiryAlert ? '临期预警' : '正常效期'}
                            </StatusPill>
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums font-medium">
                            {formatNumber(b.qty)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DrawerSection>
              )}
            </TabsContent>

            <TabsContent value="sales" className="space-y-3">
              <DrawerSection title={`关联销售商品SKU (${inspectedLinkedSales.length})`}>
                {inspectedLinkedSales.length === 0 ? (
                  <p className="text-xs text-[#6B7785]">尚未生成或绑定任何销售商品</p>
                ) : (
                  <table className="w-full border-collapse border border-[#E8ECF2] text-left text-xs">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-[#333333]">
                        <th className="h-8 border-b border-[#E8ECF2] px-3">销售SKU编码</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">销售商品名称</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">商品形态</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3 text-right">标准零售价</th>
                        <th className="h-8 border-b border-[#E8ECF2] px-3">渠道覆盖</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF1F6]">
                      {inspectedLinkedSales.map((sp) => (
                        <tr key={sp.id}>
                          <td className="px-3 py-1.5 tabular-nums font-medium text-[#1664FF]">
                            {sp.skuCode}
                          </td>
                          <td className="px-3 py-1.5">{sp.name}</td>
                          <td className="px-3 py-1.5">
                            <StatusPill tone={SALES_TYPE_META[sp.salesType].tone} size="sm">
                              {SALES_TYPE_META[sp.salesType].label}
                            </StatusPill>
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums font-medium">
                            {formatCents(sp.retailPriceCents)}
                          </td>
                          <td className="px-3 py-1.5 text-[#666666]">
                            {sp.assignedShopIds.length}店铺 / {sp.assignedStoreIds.length}门店
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </DrawerSection>

              <DrawerSection title="最近主档变更日志">
                {inspectedAuditLogs.length === 0 ? (
                  <p className="text-xs text-[#6B7785]">暂无操作审计记录</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {inspectedAuditLogs.map((log) => (
                      <div key={log.id} className="flex items-center justify-between gap-2">
                        <span>
                          <strong className="font-medium text-[#333333]">{log.operator}</strong>：
                          {log.summary}
                        </span>
                        <span className="shrink-0 tabular-nums text-[#6B7785]">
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
