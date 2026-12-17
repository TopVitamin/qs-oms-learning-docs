import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Pencil,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  TableTextCell,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Card,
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
  formatBasisPoints,
  formatCents,
  formatDateTime,
  formatNumber,
  parseSafeYuanToCents,
} from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { BundleComponent, SalesProduct } from '@/types';
import {
  calcDefaultShareBPByStdPrice,
  centsToYuanText,
  computeBundleTrialApportionment,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  notifyActionResult,
  PLATFORM_META,
  yuanTextToCents,
} from './productUtils';

interface BundleEditorState {
  id: string;
  skuCode: string;
  name: string;
  retailPriceYuan: string;
  minLimitPriceYuan: string;
  trialDealYuan: string;
  components: Array<{
    baseMaterialCode: string;
    qty: number;
    shareRatioBP: number;
  }>;
  assignedShopIds: string[];
  assignedStoreIds: string[];
  ignoreComponentPriceSync: boolean;
  status: 'ON_SHELF' | 'OFF_SHELF';
}

export function BundlesPage() {
  const fullStore = useOmsStore();
  const omsState = useMemo(() => extractOmsState(fullStore), [fullStore]);
  const salesProducts = fullStore.product.salesProducts;
  const baseMaterials = fullStore.product.baseMaterials;
  const logicalInventories = fullStore.inventory.logicalInventories;
  const shops = fullStore.master.shops;
  const storeOutlets = fullStore.master.storeOutlets;
  const auditLogs = fullStore.ops.auditLogs;
  const dispatch = fullStore.dispatch;
  const pushToast = useUiStore((s) => s.pushToast);

  const bundles = useMemo(
    () => salesProducts.filter((p) => p.salesType === 'BUNDLE'),
    [salesProducts],
  );
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const storeMap = useMemo(() => new Map(storeOutlets.map((st) => [st.id, st])), [storeOutlets]);

  const goodAvailByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of logicalInventories) {
      if (inv.logicalType === 'GOOD_SUPPLY') {
        map.set(inv.baseMaterialCode, (map.get(inv.baseMaterialCode) ?? 0) + inv.availableQty);
      }
    }
    return map;
  }, [logicalInventories]);

  const [statusTab, setStatusTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [drawerBundleId, setDrawerBundleId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('bom');

  // BOM 编辑器弹窗
  const [editorOpen, setEditorOpen] = useState(false);
  const [editor, setEditor] = useState<BundleEditorState>({
    id: '',
    skuCode: '',
    name: '',
    retailPriceYuan: '499.00',
    minLimitPriceYuan: '459.00',
    trialDealYuan: '499.00',
    components: [],
    assignedShopIds: shops.slice(0, 5).map((s) => s.id),
    assignedStoreIds: storeOutlets.map((st) => st.id),
    ignoreComponentPriceSync: true,
    status: 'ON_SHELF',
  });

  // 明星示范套装：SP-BUNDLE-TRAVEL
  const spotlightBundle = useMemo(
    () => bundles.find((b) => b.skuCode === 'SP-BUNDLE-TRAVEL') ?? bundles[0] ?? null,
    [bundles],
  );

  const spotlightTrial = useMemo(() => {
    if (!spotlightBundle) return null;
    return computeBundleTrialApportionment(
      spotlightBundle.components,
      baseMaterials,
      spotlightBundle.retailPriceCents,
    );
  }, [spotlightBundle, baseMaterials]);

  const spotlightBottleneckCode = useMemo(() => {
    if (!spotlightBundle) return null;
    let minSets = Number.POSITIVE_INFINITY;
    let bottleneck: string | null = null;
    for (const comp of spotlightBundle.components) {
      const avail = goodAvailByMaterial.get(comp.baseMaterialCode) ?? 0;
      const sets = Math.floor(avail / Math.max(1, comp.qty));
      if (sets < minSets) {
        minSets = sets;
        bottleneck = comp.baseMaterialCode;
      }
    }
    return bottleneck;
  }, [spotlightBundle, goodAvailByMaterial]);

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部组合套装', count: bundles.length },
      {
        key: 'ON_SHELF',
        label: '在售套装',
        count: bundles.filter((b) => b.status === 'ON_SHELF').length,
        tone: 'success',
      },
      {
        key: 'OFF_SHELF',
        label: '已下架',
        count: bundles.filter((b) => b.status === 'OFF_SHELF').length,
        tone: 'neutral',
      },
    ],
    [bundles],
  );

  const filteredBundles = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    return bundles.filter((b) => {
      if (statusTab !== 'ALL' && b.status !== statusTab) return false;
      if (!q) return true;
      return (
        b.skuCode.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.components.some((c) => c.baseMaterialCode.toLowerCase().includes(q))
      );
    });
  }, [bundles, statusTab, searchValue]);

  const openBundleEditor = (source?: SalesProduct, isCopy = false) => {
    if (source) {
      const defaultBps = calcDefaultShareBPByStdPrice(source.components, baseMaterials);
      setEditor({
        id: isCopy ? '' : source.id,
        skuCode: isCopy ? `${source.skuCode}-COPY` : source.skuCode,
        name: isCopy ? `${source.name}（复制方案）` : source.name,
        retailPriceYuan: centsToYuanText(source.retailPriceCents),
        minLimitPriceYuan: centsToYuanText(source.minLimitPriceCents ?? source.retailPriceCents),
        trialDealYuan: centsToYuanText(source.retailPriceCents),
        components: source.components.map((c, i) => ({
          baseMaterialCode: c.baseMaterialCode,
          qty: c.qty,
          shareRatioBP: c.shareRatioBP ?? defaultBps[i] ?? 0,
        })),
        assignedShopIds: [...source.assignedShopIds],
        assignedStoreIds: [...source.assignedStoreIds],
        ignoreComponentPriceSync: source.ignoreComponentPriceSync,
        status: source.status,
      });
    } else {
      const initialComps: BundleComponent[] = [
        { baseMaterialCode: 'QS-GAN-140W', qty: 1 },
        { baseMaterialCode: 'QS-CBL-240W', qty: 2 },
        { baseMaterialCode: 'QS-GIFT-BAG', qty: 1 },
      ];
      const bps = calcDefaultShareBPByStdPrice(initialComps, baseMaterials);
      setEditor({
        id: '',
        skuCode: `SP-BUNDLE-PRO${bundles.length + 1}`,
        name: '强盛桌面极速充电礼盒',
        retailPriceYuan: '499.00',
        minLimitPriceYuan: '459.00',
        trialDealYuan: '499.00',
        components: initialComps.map((c, i) => ({
          baseMaterialCode: c.baseMaterialCode,
          qty: c.qty,
          shareRatioBP: bps[i] ?? 0,
        })),
        assignedShopIds: shops.slice(0, 5).map((s) => s.id),
        assignedStoreIds: storeOutlets.map((st) => st.id),
        ignoreComponentPriceSync: true,
        status: 'ON_SHELF',
      });
    }
    setEditorOpen(true);
  };

  // 编辑器实时分摊试算与 10000bp 校验
  const editorTrial = useMemo(() => {
    const dealCents = yuanTextToCents(editor.trialDealYuan);
    return computeBundleTrialApportionment(editor.components, baseMaterials, dealCents);
  }, [editor.components, editor.trialDealYuan, baseMaterials]);

  const editorDiffBP = editorTrial.sumShareBP - 10000;
  const editorHasDuplicateCode = useMemo(() => {
    const codes = editor.components.map((c) => c.baseMaterialCode);
    return new Set(codes).size !== codes.length;
  }, [editor.components]);

  const editorHasInvalidQty = editor.components.some((c) => !Number.isInteger(c.qty) || c.qty <= 0);
  const canSaveBundle =
    editor.skuCode.trim().length > 0 &&
    editor.name.trim().length > 0 &&
    editor.components.length > 0 &&
    !editorHasDuplicateCode &&
    !editorHasInvalidQty &&
    editorTrial.isRatioValid;

  const handleAutoNormalizeBP = () => {
    if (editor.components.length === 0) return;
    const bps = calcDefaultShareBPByStdPrice(editor.components, baseMaterials);
    setEditor((prev) => ({
      ...prev,
      components: prev.components.map((c, idx) => ({
        ...c,
        shareRatioBP: bps[idx] ?? 0,
      })),
    }));
    pushToast({
      tone: 'info',
      title: '已按标准价占比自动归一至 100.00%',
      description: '采用最大余数法自动分配万分比基点（合计严格 = 10000bp）。',
    });
  };

  const handleAddBomComponent = () => {
    const unused = baseMaterials.find(
      (m) =>
        m.materialType !== 'VIRTUAL_CARD' &&
        !editor.components.some((c) => c.baseMaterialCode === m.code),
    );
    const targetMat = unused ?? baseMaterials[0];
    if (!targetMat) return;
    const nextList = [
      ...editor.components,
      { baseMaterialCode: targetMat.code, qty: 1, shareRatioBP: 0 },
    ];
    const bps = calcDefaultShareBPByStdPrice(nextList, baseMaterials);
    setEditor((prev) => ({
      ...prev,
      components: nextList.map((c, idx) => ({ ...c, shareRatioBP: bps[idx] ?? 0 })),
    }));
  };

  const handleSaveBundle = () => {
    if (!editorTrial.isRatioValid) {
      pushToast({
        tone: 'error',
        title: '分摊比例校验未通过（已阻断保存）',
        description: `当前分摊比例合计为 ${formatBasisPoints(editorTrial.sumShareBP)}（${
          editorTrial.sumShareBP
        }bp），必须严格等于 100.00%（10000bp）。`,
      });
      return;
    }
    if (editorHasDuplicateCode) {
      pushToast({
        tone: 'error',
        title: 'BOM 存在重复物料',
        description: '同一组合套装内每个基础物料仅可配置一行，请合并数量。',
      });
      return;
    }

    const skuCode = editor.skuCode.trim().toUpperCase();
    if (!editor.id && salesProducts.some((p) => p.skuCode === skuCode)) {
      pushToast({
        tone: 'error',
        title: '组合编码重复',
        description: `销售SKU ${skuCode} 已存在，请更换编码。`,
      });
      return;
    }

    const components: BundleComponent[] = editor.components.map((c) => {
      const mat = materialMap.get(c.baseMaterialCode);
      return {
        baseMaterialCode: c.baseMaterialCode,
        qty: c.qty,
        shareWeight: (mat?.standardPriceCents ?? 0) * c.qty,
        shareRatioBP: c.shareRatioBP,
      };
    });

    const parsedRetail = parseSafeYuanToCents(editor.retailPriceYuan);
    if (!parsedRetail.ok) {
      pushToast({
        tone: 'warning',
        title: '套装售价无效',
        description: parsedRetail.error ?? '请输入合法的非负套装售价',
      });
      return;
    }
    const parsedMinLimit =
      editor.minLimitPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(editor.minLimitPriceYuan);
    if (!parsedMinLimit.ok) {
      pushToast({
        tone: 'warning',
        title: '套装最低限价无效',
        description: parsedMinLimit.error ?? '请输入合法的非负最低限价',
      });
      return;
    }
    if (parsedMinLimit.cents > parsedRetail.cents) {
      pushToast({
        tone: 'warning',
        title: '价格逻辑提醒',
        description: '套装最低限价不能高于套装零售价，请调整后保存',
      });
      return;
    }

    const existingBundle = editor.id
      ? omsState.product.salesProducts.find((p) => p.id === editor.id)
      : undefined;

    const product: SalesProduct = {
      ...(existingBundle ?? {}),
      id: editor.id,
      skuCode,
      name: editor.name.trim(),
      salesType: 'BUNDLE',
      retailPriceCents: parsedRetail.cents,
      minLimitPriceCents: parsedMinLimit.cents,
      components,
      assignedShopIds: editor.assignedShopIds,
      assignedStoreIds: editor.assignedStoreIds,
      ignoreComponentPriceSync: editor.ignoreComponentPriceSync,
      status: editor.status,
      updatedAt: new Date().toISOString(),
    };

    const res = dispatch({ type: 'PRODUCT_UPSERT_SALES_SKU', product, operator: '组合套装运营' });
    notifyActionResult(res, editor.id ? '组合套装 BOM 已更新' : '组合套装已创建');
    if (res.ok) setEditorOpen(false);
  };

  const columns = useMemo<ColumnDef<SalesProduct>[]>(
    () => [
      {
        accessorKey: 'skuCode',
        header: '组合编码',
        size: 170,
        meta: { mono: true, headerLabel: '组合编码' } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => {
              setDrawerBundleId(row.original.id);
              setDrawerTab('bom');
            }}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.skuCode}
          </button>
        ),
      },
      {
        accessorKey: 'name',
        header: '组合套装名称',
        size: 250,
        cell: ({ row }) => (
          <TableTextCell primary={row.original.name} strong />
        ),
      },
      {
        id: 'componentCount',
        header: '子品数',
        size: 85,
        meta: { numeric: true, headerLabel: '子品数' } satisfies ProColumnMeta<SalesProduct>,
        accessorFn: (r) => r.components.length,
        cell: ({ getValue }) => <TableMoneyCell value={`${getValue<number>()} 种`} />,
      },
      {
        id: 'bomSummary',
        header: '子品 BOM 构成摘要',
        size: 300,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.components.map((c) => (
              <span
                key={c.baseMaterialCode}
                className="inline-flex items-center gap-1 rounded bg-[#F2F4F8] px-1.5 py-0.5 text-[11.5px] tabular-nums text-[#1D2129]"
              >
                <span>{c.baseMaterialCode}</span>
                <span className="font-medium text-[#4E5969]">×{c.qty}</span>
              </span>
            ))}
          </div>
        ),
      },
      {
        id: 'stdTotal',
        header: '子件标准总价',
        size: 120,
        meta: { numeric: true, headerLabel: '子件标准总价' } satisfies ProColumnMeta<SalesProduct>,
        accessorFn: (row) =>
          row.components.reduce(
            (s, c) => s + (materialMap.get(c.baseMaterialCode)?.standardPriceCents ?? 0) * c.qty,
            0,
          ),
        cell: ({ getValue }) => (
          <TableMoneyCell cents={getValue<number>()} tone="muted" strikethrough />
        ),
      },
      {
        accessorKey: 'retailPriceCents',
        header: '组合零售价',
        size: 115,
        meta: { numeric: true, headerLabel: '组合零售价' } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => <TableMoneyCell cents={row.original.retailPriceCents} />,
      },
      {
        id: 'ratioCheck',
        header: '分摊比例校验',
        size: 145,
        enableSorting: false,
        cell: ({ row }) => {
          const trial = computeBundleTrialApportionment(
            row.original.components,
            baseMaterials,
            row.original.retailPriceCents,
          );
          return trial.isRatioValid ? (
            <StatusPill tone="success" size="sm" icon={<CheckCircle2 />}>
              100.00% (10000bp)
            </StatusPill>
          ) : (
            <StatusPill tone="danger" size="sm" icon={<AlertTriangle />}>
              异常 {formatBasisPoints(trial.sumShareBP)}
            </StatusPill>
          );
        },
      },
      {
        id: 'barrelSets',
        header: '木桶可售套数',
        size: 115,
        meta: { numeric: true, headerLabel: '木桶可售套数' } satisfies ProColumnMeta<SalesProduct>,
        accessorFn: (row) => computeBundleAvailableQty(omsState, row),
        cell: ({ getValue }) => (
          <TableMoneyCell value={`${formatNumber(getValue<number>())} 套`} tone="link" />
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 95,
        cell: ({ row }) => (
          <StatusPill tone={row.original.status === 'ON_SHELF' ? 'success' : 'neutral'} dot>
            {row.original.status === 'ON_SHELF' ? '在售' : '下架'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 150,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<SalesProduct>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'edit',
                label: '编辑BOM',
                tone: 'primary',
                onClick: () => openBundleEditor(row.original, false),
              },
              {
                key: 'copy',
                label: '复制',
                tone: 'secondary',
                onClick: () => openBundleEditor(row.original, true),
              },
            ]}
          />
        ),
      },
    ],
    [materialMap, baseMaterials, omsState],
  );

  const inspectedBundle = useMemo(
    () => bundles.find((b) => b.id === drawerBundleId) ?? null,
    [bundles, drawerBundleId],
  );
  const inspectedTrial = useMemo(
    () =>
      inspectedBundle
        ? computeBundleTrialApportionment(
            inspectedBundle.components,
            baseMaterials,
            inspectedBundle.retailPriceCents,
          )
        : null,
    [inspectedBundle, baseMaterials],
  );
  const inspectedLogs = useMemo(
    () =>
      inspectedBundle
        ? auditLogs
            .filter(
              (l) =>
                l.summary.includes(inspectedBundle.skuCode) ||
                l.summary.includes(inspectedBundle.name),
            )
            .slice(0, 10)
        : [],
    [inspectedBundle, auditLogs],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="组合套装管理"
        actions={
          <Button size="sm" onClick={() => openBundleEditor()}>
            <Plus />
            新建组合套装
          </Button>
        }
      />

      {/* 明星案例透视卡：SP-BUNDLE-TRAVEL 商旅礼盒 BOM 与 ¥499 整数分摊实时示范 */}
      {spotlightBundle && spotlightTrial && (
        <Card className="overflow-hidden border-[#BFD5FF] bg-gradient-to-br from-white via-white to-[#EEF4FF]/40">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE8FF] bg-[#EEF4FF] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone="special" icon={<Sparkles />}>
                核心教学样板套装
              </StatusPill>
              <span className="font-mono text-sm font-semibold text-[#1664FF]">
                {spotlightBundle.skuCode}
              </span>
              <span className="text-sm font-semibold text-slate-900">{spotlightBundle.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <StatusPill tone="success" icon={<CheckCircle2 />} size="sm">
                分摊校验 100.00% ({spotlightTrial.sumShareBP}bp)
              </StatusPill>
              <Button
                size="xs"
                variant="primary"
                onClick={() => openBundleEditor(spotlightBundle, false)}
              >
                <Calculator />
                打开 BOM 编辑器与分摊试算
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12">
            {/* 左：BOM 子件分解与木桶可售 */}
            <div className="space-y-2 lg:col-span-7">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  BOM 子件构成与木桶可售计算（min ⌊可用 / 子件数⌋）
                </span>
                <span className="font-mono text-slate-500">
                  标准总价 {formatCents(spotlightTrial.sumStandardCents)} → 礼盒实付{' '}
                  <strong className="text-[#1664FF]">
                    {formatCents(spotlightBundle.retailPriceCents)}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {spotlightTrial.rows.map((row) => {
                  const avail = goodAvailByMaterial.get(row.baseMaterialCode) ?? 0;
                  const maxSets = Math.floor(avail / row.qty);
                  const isBottleneck = row.baseMaterialCode === spotlightBottleneckCode;
                  return (
                    <div
                      key={row.baseMaterialCode}
                      className={[
                        'rounded-lg border bg-white p-2.5 text-xs',
                        isBottleneck
                          ? 'border-amber-300 ring-1 ring-amber-200/80'
                          : 'border-slate-200/80',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-semibold text-[#1664FF]">
                          {row.baseMaterialCode}
                        </span>
                        <span className="rounded bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1664FF]">
                          ×{row.qty}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-slate-700" title={row.materialName}>
                        {row.materialName}
                      </div>
                      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[11px]">
                        <span className="text-slate-500">
                          可用 <strong className="font-mono text-slate-800">{formatNumber(avail)}</strong>
                        </span>
                        <span
                          className={
                            isBottleneck
                              ? 'font-mono font-semibold text-amber-700'
                              : 'font-mono text-slate-600'
                          }
                        >
                          可组 {formatNumber(maxSets)} 套{isBottleneck ? ' (瓶颈)' : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 右：¥499 整数分摊试算闭环 */}
            <div className="rounded-xl border border-slate-200/80 bg-white p-3 lg:col-span-5">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">
                  成交价占比整数分摊（末行尾差兜底）
                </span>
                <span className="font-mono text-[11px] text-emerald-700">
                  零浮点漂移
                </span>
              </div>
              <div className="space-y-1.5 text-xs">
                {spotlightTrial.rows.map((r) => (
                  <div
                    key={r.baseMaterialCode}
                    className="flex items-center justify-between rounded bg-slate-50/80 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-slate-700">
                        {r.baseMaterialCode}×{r.qty}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        ({formatBasisPoints(r.shareRatioBP)})
                      </span>
                      {r.isTailRow && (
                        <StatusPill tone="warning" size="sm">
                          尾差兜底
                        </StatusPill>
                      )}
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <span className="font-semibold text-slate-900">
                        {formatCents(r.apportionedCents)}
                      </span>
                      <span className="ml-1.5 text-[11px] text-slate-400">
                        ({r.apportionedCents}分)
                      </span>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
                  <span>
                    合计验证（{spotlightTrial.rows.map((r) => r.apportionedCents).join(' + ')}）
                  </span>
                  <span>
                    {formatCents(spotlightTrial.sumApportionedCents)} ({spotlightTrial.sumApportionedCents}分)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 组合套装列表 */}
      <ProTable
        tableId="product-bundles-list"
        data={filteredBundles}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={statusTab}
        onStatusTabChange={setStatusTab}
        searchPlaceholder="搜索组合套装编码 (SP-BUNDLE-*)、名称或子物料编码..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        onResetFilters={() => {
          setStatusTab('ALL');
          setSearchValue('');
        }}
        pinnedLeft={['skuCode']}
        pinnedRight={['actions']}
        csvFileName="强盛科技_组合套装BOM台账"
        onRowClick={(row) => {
          setDrawerBundleId(row.id);
          setDrawerTab('bom');
        }}
      />

      {/* 套装 BOM 与分摊比例编辑器弹窗 */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              {editor.id ? `编辑组合套装 BOM · ${editor.skuCode}` : '新建组合套装与 BOM 分摊配置'}
            </DialogTitle>
            <DialogDescription>
              所有子件分摊比例合计必须严格等于 100.00%（10000bp），否则系统将红框阻断保存；下方同步提供任意成交价的整数分摊实时试算
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            {/* 基本信息 */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <FormField label="组合编码" required>
                <Input
                  mono
                  disabled={Boolean(editor.id)}
                  value={editor.skuCode}
                  onChange={(e) => setEditor((p) => ({ ...p, skuCode: e.target.value }))}
                  placeholder="SP-BUNDLE-TRAVEL"
                />
              </FormField>
              <div className="sm:col-span-2">
                <FormField label="组合套装名称" required>
                  <Input
                    value={editor.name}
                    onChange={(e) => setEditor((p) => ({ ...p, name: e.target.value }))}
                  />
                </FormField>
              </div>
              <FormField label="状态">
                <Select
                  value={editor.status}
                  onValueChange={(v) =>
                    setEditor((p) => ({ ...p, status: v as 'ON_SHELF' | 'OFF_SHELF' }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ON_SHELF">在售上架</SelectItem>
                    <SelectItem value="OFF_SHELF">暂存下架</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="组合零售价 (元)" required>
                <Input
                  type="number"
                  step="0.01"
                  mono
                  value={editor.retailPriceYuan}
                  onChange={(e) =>
                    setEditor((p) => ({
                      ...p,
                      retailPriceYuan: e.target.value,
                      trialDealYuan: e.target.value,
                    }))
                  }
                />
              </FormField>
              <FormField label="最低限价保护 (元)">
                <Input
                  type="number"
                  step="0.01"
                  mono
                  value={editor.minLimitPriceYuan}
                  onChange={(e) => setEditor((p) => ({ ...p, minLimitPriceYuan: e.target.value }))}
                />
              </FormField>
              <div className="sm:col-span-2 flex items-end">
                <div className="flex w-full items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <span className="text-xs text-slate-700">独立定价（忽略子件改价同步）</span>
                  <Switch
                    size="sm"
                    checked={editor.ignoreComponentPriceSync}
                    onCheckedChange={(checked) =>
                      setEditor((p) => ({ ...p, ignoreComponentPriceSync: checked }))
                    }
                  />
                </div>
              </div>
            </div>

            {/* 实时 100.00% / 10000bp 分摊比例校验横幅 */}
            <div
              className={[
                'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition-colors',
                editorTrial.isRatioValid
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : 'border-rose-400 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20',
              ].join(' ')}
            >
              <div className="flex items-center gap-2">
                {editorTrial.isRatioValid ? (
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="size-4 shrink-0 text-rose-600" />
                )}
                <div>
                  <span className="font-semibold">
                    分摊比例合计校验：{formatBasisPoints(editorTrial.sumShareBP)}（
                    {editorTrial.sumShareBP} bp / 目标 10000 bp）
                  </span>
                  {!editorTrial.isRatioValid && (
                    <span className="ml-2 font-medium text-rose-700">
                      {editorDiffBP > 0
                        ? `超出 +${(editorDiffBP / 100).toFixed(2)}% (+${editorDiffBP}bp)，已阻断保存！`
                        : `尚缺 ${((10000 - editorTrial.sumShareBP) / 100).toFixed(2)}% (${
                            10000 - editorTrial.sumShareBP
                          }bp)，已阻断保存！`}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="secondary" onClick={handleAutoNormalizeBP}>
                  <Scale />
                  按标准价自动归一 (10000bp)
                </Button>
                <Button size="xs" variant="secondary" onClick={handleAddBomComponent}>
                  <Plus />
                  添加子物料
                </Button>
              </div>
            </div>

            {editorHasDuplicateCode && (
              <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                检测到 BOM 列表中存在重复的基础物料编码，请删除重复行或改为调整单行数量。
              </div>
            )}

            {/* BOM 子件配置表 */}
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                    <th className="px-3 py-2">基础物料 (QS-*)</th>
                    <th className="px-3 py-2 text-right">标准单价</th>
                    <th className="px-3 py-2 text-right w-24">子件数量</th>
                    <th className="px-3 py-2 text-right w-32">分摊基点 (bp)</th>
                    <th className="px-3 py-2 text-right w-28">分摊占比 (%)</th>
                    <th className="px-3 py-2 text-right">实时试算分摊</th>
                    <th className="px-3 py-2 text-center w-12">删</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {editor.components.map((comp, idx) => {
                    const mat = materialMap.get(comp.baseMaterialCode);
                    const trialRow = editorTrial.rows[idx];
                    return (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2">
                          <Select
                            value={comp.baseMaterialCode}
                            onValueChange={(code) =>
                              setEditor((p) => ({
                                ...p,
                                components: p.components.map((row, i) =>
                                  i === idx ? { ...row, baseMaterialCode: code } : row,
                                ),
                              }))
                            }
                          >
                            <SelectTrigger size="sm" className="min-w-[210px]">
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
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {formatCents(mat?.standardPriceCents ?? 0)}
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            inputSize="sm"
                            type="number"
                            min={1}
                            mono
                            className="text-right"
                            error={!Number.isInteger(comp.qty) || comp.qty <= 0}
                            value={String(comp.qty)}
                            onChange={(e) => {
                              const nextQty = Math.max(0, Math.floor(Number(e.target.value) || 0));
                              setEditor((p) => ({
                                ...p,
                                components: p.components.map((row, i) =>
                                  i === idx ? { ...row, qty: nextQty } : row,
                                ),
                              }));
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            inputSize="sm"
                            type="number"
                            min={0}
                            max={10000}
                            mono
                            className="text-right"
                            error={!editorTrial.isRatioValid}
                            value={String(comp.shareRatioBP)}
                            onChange={(e) => {
                              const bp = Math.max(0, Math.round(Number(e.target.value) || 0));
                              setEditor((p) => ({
                                ...p,
                                components: p.components.map((row, i) =>
                                  i === idx ? { ...row, shareRatioBP: bp } : row,
                                ),
                              }));
                            }}
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                          {formatBasisPoints(comp.shareRatioBP)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {trialRow && (
                            <div>
                              <span className="font-semibold text-[#1664FF]">
                                {formatCents(trialRow.apportionedCents)}
                              </span>
                              <div className="text-[11.5px] text-slate-400">
                                {trialRow.apportionedCents}分
                                {trialRow.isTailRow ? ' · 尾差兜底' : ''}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={editor.components.length <= 1}
                            onClick={() =>
                              setEditor((p) => ({
                                ...p,
                                components: p.components.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 className="size-3.5 text-slate-400 hover:text-rose-600" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/90 font-mono text-xs font-semibold tabular-nums">
                    <td className="px-3 py-2 text-slate-700">合计</td>
                    <td className="px-3 py-2 text-right text-slate-600">
                      标准总价 {formatCents(editorTrial.sumStandardCents)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      {editor.components.reduce((s, c) => s + c.qty, 0)} 件
                    </td>
                    <td
                      className={`px-3 py-2 text-right ${
                        editorTrial.isRatioValid ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {editorTrial.sumShareBP} bp
                    </td>
                    <td
                      className={`px-3 py-2 text-right ${
                        editorTrial.isRatioValid ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {formatBasisPoints(editorTrial.sumShareBP)}
                    </td>
                    <td className="px-3 py-2 text-right text-[#1664FF]">
                      {formatCents(editorTrial.sumApportionedCents)} ({editorTrial.sumApportionedCents}分)
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* 模拟实付试算输入框 */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE8FF] bg-[#EEF4FF] px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-[#1D2129]">
                <Calculator className="size-4 text-[#1664FF]" />
                <span className="font-semibold">成交实付分摊试算金额 (元)：</span>
                <div className="w-32">
                  <Input
                    inputSize="sm"
                    type="number"
                    step="0.01"
                    mono
                    value={editor.trialDealYuan}
                    onChange={(e) => setEditor((p) => ({ ...p, trialDealYuan: e.target.value }))}
                  />
                </div>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setEditor((p) => ({ ...p, trialDealYuan: '499.00' }))}
                >
                  试算 ¥499
                </Button>
              </div>
              <div className="font-mono text-xs text-[#1664FF] tabular-nums">
                分摊闭环：{editorTrial.rows.map((r) => r.apportionedCents).join(' + ')} ={' '}
                <strong>{editorTrial.sumApportionedCents}</strong> 分
              </div>
            </div>

            {/* 分配渠道范围 */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-700">
                可售线上店铺范围 ({editor.assignedShopIds.length}/{shops.length})
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {shops.map((shop) => {
                  const checked = editor.assignedShopIds.includes(shop.id);
                  return (
                    <label
                      key={shop.id}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200/80 px-2 py-1.5 text-xs hover:bg-slate-50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          setEditor((p) => ({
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
          </DialogBody>

          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setEditorOpen(false)}>
              取消
            </Button>
            <Button size="sm" disabled={!canSaveBundle} onClick={handleSaveBundle}>
              {editorTrial.isRatioValid ? '保存组合套装' : '比例非100%禁止保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 组合套装详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedBundle)}
        onOpenChange={(open) => !open && setDrawerBundleId(null)}
        size="md"
        title={inspectedBundle?.name ?? '组合套装详情'}
        docNo={inspectedBundle?.skuCode}
        status={
          inspectedBundle && (
            <StatusPill tone={inspectedBundle.status === 'ON_SHELF' ? 'success' : 'neutral'} dot>
              {inspectedBundle.status === 'ON_SHELF' ? '在售' : '下架'}
            </StatusPill>
          )
        }
        headerActions={
          inspectedBundle && (
            <Button
              size="xs"
              variant="primary"
              onClick={() => {
                setDrawerBundleId(null);
                openBundleEditor(inspectedBundle, false);
              }}
            >
              <Pencil />
              编辑 BOM 与分摊
            </Button>
          )
        }
      >
        {inspectedBundle && inspectedTrial && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="bom">BOM与价格分摊</TabsTrigger>
              <TabsTrigger value="basic">基础信息</TabsTrigger>
              <TabsTrigger
                value="channels"
                badge={inspectedBundle.assignedShopIds.length + inspectedBundle.assignedStoreIds.length}
              >
                渠道范围
              </TabsTrigger>
              <TabsTrigger value="logs" badge={inspectedLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="bom" className="space-y-3.5">
              <DrawerSection
                title="BOM 子件与整数分摊明细"
                extra={
                  <StatusPill tone={inspectedTrial.isRatioValid ? 'success' : 'danger'} size="sm">
                    合计 {formatBasisPoints(inspectedTrial.sumShareBP)}
                  </StatusPill>
                }
              >
                <div className="space-y-2">
                  {inspectedTrial.rows.map((r) => (
                    <div
                      key={r.baseMaterialCode}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-[#1664FF]">
                            {r.baseMaterialCode}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">
                            ×{r.qty}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatBasisPoints(r.shareRatioBP)} ({r.shareRatioBP}bp)
                          </span>
                          {r.isTailRow && (
                            <StatusPill tone="warning" size="sm">
                              末行尾差兜底
                            </StatusPill>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-slate-600">{r.materialName}</div>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatCents(r.apportionedCents)}
                        </div>
                        <div className="text-[11.5px] text-slate-400">{r.apportionedCents}分</div>
                      </div>
                    </div>
                  ))}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="basic">
              <DrawerSection title="组合套装核心参数">
                <DrawerKvGrid
                  items={[
                    { label: '组合编码', value: inspectedBundle.skuCode, mono: true },
                    { label: '组合名称', value: inspectedBundle.name },
                    {
                      label: '标准子件总价',
                      value: formatCents(inspectedTrial.sumStandardCents),
                      mono: true,
                    },
                    {
                      label: '组合零售价',
                      value: formatCents(inspectedBundle.retailPriceCents),
                      mono: true,
                    },
                    {
                      label: '最低限价保护',
                      value: formatCents(inspectedBundle.minLimitPriceCents ?? 0),
                      mono: true,
                    },
                    {
                      label: '木桶可售套数',
                      value: `${formatNumber(computeBundleAvailableQty(omsState, inspectedBundle))} 套`,
                      mono: true,
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="channels" className="space-y-3">
              <DrawerSection title={`线上销售店铺 (${inspectedBundle.assignedShopIds.length})`}>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedBundle.assignedShopIds.map((id) => {
                    const shop = shopMap.get(id);
                    return (
                      <StatusPill key={id} tone={shop ? PLATFORM_META[shop.platform].tone : 'neutral'}>
                        {shop?.name ?? id}
                      </StatusPill>
                    );
                  })}
                </div>
              </DrawerSection>
              <DrawerSection title={`线下体验门店 (${inspectedBundle.assignedStoreIds.length})`}>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedBundle.assignedStoreIds.map((id) => (
                    <StatusPill key={id} tone="info">
                      {storeMap.get(id)?.name ?? id}
                    </StatusPill>
                  ))}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <DrawerSection title="变更日志">
                {inspectedLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无该套装操作记录</p>
                ) : (
                  <div className="space-y-2">
                    {inspectedLogs.map((l) => (
                      <div key={l.id} className="flex items-start justify-between gap-2 text-xs">
                        <span className="text-slate-700">{l.summary}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatDateTime(l.createdAt)}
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
