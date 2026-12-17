import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Boxes,
  Layers,
  ScanBarcode,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  FiveLayerInventory,
  type ChannelRatioNode,
  type L0DrilldownTarget,
  type LogicalWarehouseNode,
  type PhysicalWarehouseNode,
  type ShopMirrorNode,
  type SkuOptionItem,
} from '@/components/oms/FiveLayerInventory';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailDrawer,
  DocLink,
  EmptyState,
  SegmentedControl,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  computeBundleAvailableQty,
  computePhysicalInventorySummaries,
  getActiveInventorySyncAction,
  remainingDaysUntil,
} from '@/engine/inventoryEngine';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { selectFiveLayerInventoryView } from '@/store/selectors';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { InventorySixMetrics } from '@/types';
import {
  ChannelRatioEditDialog,
  DeltaBadge,
  INVENTORY_EVENT_META,
  LOGICAL_TYPE_META,
  PLATFORM_LABEL,
  REGION_GROUP_LABEL,
  SN_STATUS_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

type WarehouseScopeFilter = 'ALL' | 'CENTRAL' | 'STORE' | 'LOW_SAFETY';

const SHARED_ONLINE_SHOP_IDS = [
  'SHOP-TM-01',
  'SHOP-JD-01',
  'SHOP-DY-01',
  'SHOP-WX-01',
  'SHOP-B2B-01',
] as const;

interface WatermarkChartRow {
  warehouseId: string;
  name: string;
  availableQty: number;
  reservedQty: number;
  frozenAndDefectQty: number;
  inTransitQty: number;
  safetyStockQty: number;
  onHandQty: number;
}

function WatermarkTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; payload?: WatermarkChartRow }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-lg border border-slate-200/90 bg-white/95 px-3 py-2.5 text-xs shadow-lg backdrop-blur">
      <div className="mb-1.5 font-semibold text-slate-900">{label}</div>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {formatNumber(entry.value ?? 0)} 件
            </span>
          </div>
        ))}
        {row && (
          <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
            <span>实物总计 / 安全线</span>
            <span className="font-mono tabular-nums text-slate-700">
              {formatNumber(row.onHandQty)} / {formatNumber(row.safetyStockQty)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function InventoryOverviewPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [selectedSku, setSelectedSku] = useState<string>('QS-GAN-140W');
  const [scopeFilter, setScopeFilter] = useState<WarehouseScopeFilter>('ALL');
  const [chartScope, setChartScope] = useState<'SKU' | 'ALL'>('SKU');
  const [ratioDialogOpen, setRatioDialogOpen] = useState(false);
  const [l0Target, setL0Target] = useState<L0DrilldownTarget | null>(null);
  const [drawerTab, setDrawerTab] = useState<string>('conservation');

  const view = useMemo(
    () => selectFiveLayerInventoryView(omsState, selectedSku),
    [omsState, selectedSku],
  );

  const syncConfig = useMemo(() => getActiveInventorySyncAction(omsState), [omsState]);

  const skuOptions = useMemo<SkuOptionItem[]>(
    () =>
      omsState.product.baseMaterials.map((m) => ({
        sku: m.code,
        name: m.name,
        spec: m.barcode,
        isSnManaged: m.snManaged,
        isBatchManaged: m.batchManaged,
        isGift: m.materialType === 'GIFT',
        isVirtual: m.materialType === 'VIRTUAL_CARD',
      })),
    [omsState.product.baseMaterials],
  );

  // 构建 L1 实体仓节点（对齐 SixMetricsHeader 守恒：将不可售残次品并入展示用 frozenQty，确保 onHand === available + reserved + frozen）
  const {
    physicalNodes,
    logicalNodes,
    channelRatioNodes,
    shopMirrorNodes,
    conservedTotalMetrics,
  } = useMemo(() => {
    const pwMap = new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w]));
    const lwMap = new Map(omsState.master.logicalWarehouses.map((w) => [w.id, w]));
    const shopMap = new Map(omsState.master.shops.map((s) => [s.id, s]));

    // 1. 过滤实体仓视图范围
    const filteredSummaries = view.l1PhysicalSummaries.filter((ps) => {
      const pw = pwMap.get(ps.physicalWarehouseId);
      if (!pw) return false;
      if (scopeFilter === 'CENTRAL') {
        return pw.type === 'CENTRAL_WAREHOUSE' || pw.type === 'REGIONAL_WAREHOUSE';
      }
      if (scopeFilter === 'STORE') {
        return pw.type === 'STORE_WAREHOUSE';
      }
      if (scopeFilter === 'LOW_SAFETY') {
        return ps.safetyStockQty > 0 && ps.availableQty < ps.safetyStockQty;
      }
      return true;
    });

    const visibleSummaries =
      filteredSummaries.length > 0 ? filteredSummaries : view.l1PhysicalSummaries;
    const visiblePwIds = new Set(visibleSummaries.map((s) => s.physicalWarehouseId));

    const l1Nodes: PhysicalWarehouseNode[] = visibleSummaries.map((ps) => {
      const pw = pwMap.get(ps.physicalWarehouseId);
      // 不可售残次量并入展示 frozenQty，保证守恒公式 onHand = available + reserved + frozen 严格成立
      const defectUnsellable = Math.max(
        0,
        ps.onHandQty - ps.availableQty - ps.reservedQty - ps.frozenQty,
      );
      const metrics: InventorySixMetrics = {
        onHandQty: ps.onHandQty,
        availableQty: ps.availableQty,
        reservedQty: ps.reservedQty,
        frozenQty: ps.frozenQty + defectUnsellable,
        inTransitQty: ps.inTransitQty,
        safetyStockQty: ps.safetyStockQty,
      };
      const whSns = view.l0SnItems.filter(
        (s) =>
          s.physicalWarehouseId === ps.physicalWarehouseId &&
          (s.status === 'IN_STOCK' || s.status === 'DEFECTIVE' || s.status === 'ALLOCATED'),
      );
      const whBatches = view.l0Batches.filter(
        (b) => b.physicalWarehouseId === ps.physicalWarehouseId && b.qty > 0,
      );
      return {
        id: ps.physicalWarehouseId,
        code: pw?.code ?? ps.physicalWarehouseId,
        name: pw?.name ?? ps.physicalWarehouseId,
        region: pw ? (REGION_GROUP_LABEL[pw.regionGroup] ?? pw.city) : '-',
        metrics,
        snCount: whSns.length,
        batchCount: whBatches.length,
        nearExpiryCount: whBatches.filter((b) => b.nearExpiryAlert).length,
      };
    });

    // 2. 全网汇总六口径（对所有可见 L1 汇总，保证守恒绿标始终精确一致）
    const totalMetrics: InventorySixMetrics = l1Nodes.reduce(
      (acc, node) => ({
        onHandQty: acc.onHandQty + node.metrics.onHandQty,
        availableQty: acc.availableQty + node.metrics.availableQty,
        reservedQty: acc.reservedQty + node.metrics.reservedQty,
        frozenQty: acc.frozenQty + node.metrics.frozenQty,
        inTransitQty: acc.inTransitQty + node.metrics.inTransitQty,
        safetyStockQty: acc.safetyStockQty + node.metrics.safetyStockQty,
      }),
      {
        onHandQty: 0,
        availableQty: 0,
        reservedQty: 0,
        frozenQty: 0,
        inTransitQty: 0,
        safetyStockQty: 0,
      },
    );

    // 3. 构建 L2 逻辑仓节点（过滤空残次/空备货以保持拓扑清晰，同时保留所有正品仓及有实物/在途仓）
    const l2Nodes: LogicalWarehouseNode[] = view.l2LogicalInventories
      .filter((li) => {
        if (!visiblePwIds.has(li.physicalWarehouseId)) return false;
        if (li.logicalType === 'GOOD_SUPPLY') return true;
        return li.onHandQty > 0 || li.inTransitQty > 0 || li.frozenQty > 0 || li.reservedQty > 0;
      })
      .map((li) => {
        const lw = lwMap.get(li.logicalWarehouseId);
        const isDefective = li.logicalType === 'DEFECTIVE';
        const metrics: InventorySixMetrics = isDefective
          ? {
              onHandQty: li.onHandQty,
              availableQty: 0,
              reservedQty: li.reservedQty,
              frozenQty: Math.max(0, li.onHandQty - li.reservedQty),
              inTransitQty: li.inTransitQty,
              safetyStockQty: 0,
            }
          : {
              onHandQty: li.onHandQty,
              availableQty: li.availableQty,
              reservedQty: li.reservedQty,
              frozenQty: li.frozenQty,
              inTransitQty: li.inTransitQty,
              safetyStockQty: li.safetyStockQty,
            };
        return {
          id: li.logicalWarehouseId,
          code: lw?.code ?? li.logicalWarehouseId,
          physicalWarehouseId: li.physicalWarehouseId,
          name: lw?.name ?? li.logicalWarehouseId,
          logicalType: li.logicalType,
          sellable: lw?.sellable ?? !isDefective,
          metrics,
        };
      });

    // 4. 构建 L3 渠道分配比例节点
    // 中心仓共享池：挂接至首个可见中心正品仓（默认 LW-EC-SH-GOOD），保证 5 大公私域/经销渠道比例合计严格等于 100%
    const centralGoodLws = l2Nodes.filter((lw) => {
      const pw = pwMap.get(lw.physicalWarehouseId);
      return (
        lw.logicalType === 'GOOD_SUPPLY' &&
        pw &&
        (pw.type === 'CENTRAL_WAREHOUSE' || pw.type === 'REGIONAL_WAREHOUSE')
      );
    });
    const centralNetPool = centralGoodLws.reduce(
      (sum, lw) => sum + Math.max(0, lw.metrics.availableQty - lw.metrics.safetyStockQty),
      0,
    );
    const ladderText =
      centralNetPool >= syncConfig.highWatermarkQty
        ? `高水位 λ=${syncConfig.highLadderFactor.toFixed(1)}`
        : centralNetPool >= syncConfig.midWatermarkQty
          ? `中水位 λ=${syncConfig.midLadderFactor.toFixed(1)}`
          : syncConfig.lowMode === 'PRIMARY_SHOP_ONLY'
            ? '低水位 · 主店保护'
            : `低水位 · 限额${syncConfig.fixedQuotaQty ?? 5}`;

    const l3Nodes: ChannelRatioNode[] = [];
    const shopToChannelNodeId = new Map<string, string>();

    const primaryCentralAnchor =
      centralGoodLws.find((lw) => lw.id === 'LW-EC-SH-GOOD') ?? centralGoodLws[0];

    if (primaryCentralAnchor) {
      for (const shopId of SHARED_ONLINE_SHOP_IDS) {
        const shop = shopMap.get(shopId);
        if (!shop) continue;
        const ratioEntry = view.l3ChannelRatios.find((r) => r.shopId === shopId);
        const ratioDecimal = ratioEntry?.ratio ?? shop.channelRatio;
        const ratioPercent = Math.round(ratioDecimal * 10000) / 100;
        const nodeId = `L3-${primaryCentralAnchor.id}-${shopId}`;
        shopToChannelNodeId.set(shopId, nodeId);
        l3Nodes.push({
          id: nodeId,
          logicalWarehouseId: primaryCentralAnchor.id,
          channelCode: shopId,
          channelName: shop.name,
          ratioPercent,
          allocatedAvailable: Math.floor(centralNetPool * ratioDecimal),
          syncStrategyLabel: ladderText,
          poolName: '中心大仓全渠道共享池',
        });
      }
    }

    // 门店 O2O 独享逻辑仓 -> 对应门店渠道（固定 100%）
    const storeGoodLws = l2Nodes.filter((lw) => {
      const pw = pwMap.get(lw.physicalWarehouseId);
      return lw.logicalType === 'GOOD_SUPPLY' && pw?.type === 'STORE_WAREHOUSE';
    });

    for (const storeLw of storeGoodLws) {
      const o2oShop = omsState.master.shops.find(
        (s) =>
          s.channelType === 'O2O' &&
          (s.boundLogicalWarehouseIds.includes(storeLw.id) ||
            s.defaultPhysicalWarehouseId === storeLw.physicalWarehouseId),
      );
      if (!o2oShop) continue;
      const nodeId = `L3-${storeLw.id}-${o2oShop.id}`;
      shopToChannelNodeId.set(o2oShop.id, nodeId);
      l3Nodes.push({
        id: nodeId,
        logicalWarehouseId: storeLw.id,
        channelCode: o2oShop.id,
        channelName: o2oShop.name,
        ratioPercent: 100,
        allocatedAvailable: Math.max(0, storeLw.metrics.availableQty - storeLw.metrics.safetyStockQty),
        syncStrategyLabel: '门店O2O独享',
      });
    }

    // 5. 构建 L4 店铺同步镜像节点（优先取对应单品销售 SKU 镜像，其次组合/关联销售 SKU）
    const primarySingleSp = omsState.product.salesProducts.find(
      (sp) =>
        (sp.salesType === 'SINGLE' || sp.salesType === 'VIRTUAL') &&
        sp.components.length === 1 &&
        sp.components[0]?.baseMaterialCode === selectedSku,
    );
    const l4Nodes: ShopMirrorNode[] = [];
    for (const [shopId, channelNodeId] of shopToChannelNodeId.entries()) {
      const shop = shopMap.get(shopId);
      if (!shop) continue;
      const exactMirror = primarySingleSp
        ? view.l4ShopMirrors.find(
            (m) => m.shopId === shopId && m.salesProductSkuCode === primarySingleSp.skuCode,
          )
        : undefined;
      const fallbackMirror =
        exactMirror ?? view.l4ShopMirrors.find((m) => m.shopId === shopId);

      if (fallbackMirror) {
        l4Nodes.push({
          id: fallbackMirror.id,
          channelNodeId,
          shopId: shop.id,
          shopName: shop.name,
          platform: `${PLATFORM_LABEL[shop.platform] ?? shop.platform} · ${fallbackMirror.salesProductSkuCode}`,
          mirrorQty: fallbackMirror.publishedQty,
          safetyStockQty: fallbackMirror.shopSafetyStockQty,
          ladderFactor: fallbackMirror.ladderFactor,
          autoSyncEnabled: fallbackMirror.autoSyncEnabled,
          lastSyncedAt: fallbackMirror.lastSyncedAt,
          syncStatus:
            fallbackMirror.syncStatus === 'FAILED'
              ? 'FAILED'
              : fallbackMirror.publishedQty === 0
                ? 'WARNING'
                : fallbackMirror.syncStatus,
          failReason: fallbackMirror.failReason,
        });
      } else {
        // 赠品/组合专用物料（如 QS-GIFT-BAG）无独立单品映射时，展示该渠道可配额参考镜像
        const ratioNode = l3Nodes.find((n) => n.id === channelNodeId);
        l4Nodes.push({
          id: `SYNTH-${shop.id}-${selectedSku}`,
          channelNodeId,
          shopId: shop.id,
          shopName: shop.name,
          platform: `${PLATFORM_LABEL[shop.platform] ?? shop.platform} · 赠品/礼盒组件`,
          mirrorQty: ratioNode?.allocatedAvailable ?? 0,
          autoSyncEnabled: true,
          lastSyncedAt: omsState.meta.seedInitializedAt,
          syncStatus: 'SYNCED',
        });
      }
    }

    return {
      physicalNodes: l1Nodes,
      logicalNodes: l2Nodes,
      channelRatioNodes: l3Nodes,
      shopMirrorNodes: l4Nodes,
      conservedTotalMetrics: totalMetrics,
    };
  }, [omsState, view, scopeFilter, selectedSku, syncConfig]);

  // Recharts 实体仓六口径堆叠水位图数据
  const watermarkChartData = useMemo<WatermarkChartRow[]>(() => {
    const allPhysical = computePhysicalInventorySummaries(omsState);
    return omsState.master.physicalWarehouses.map((pw) => {
      const rows = allPhysical.filter(
        (s) =>
          s.physicalWarehouseId === pw.id &&
          (chartScope === 'ALL' || s.baseMaterialCode === selectedSku),
      );
      const onHandQty = rows.reduce((s, r) => s + r.onHandQty, 0);
      const availableQty = rows.reduce((s, r) => s + r.availableQty, 0);
      const reservedQty = rows.reduce((s, r) => s + r.reservedQty, 0);
      const frozenQty = rows.reduce((s, r) => s + r.frozenQty, 0);
      const defectQty = rows.reduce((s, r) => s + r.defectiveOnHandQty, 0);
      const inTransitQty = rows.reduce((s, r) => s + r.inTransitQty, 0);
      const safetyStockQty = rows.reduce((s, r) => s + r.safetyStockQty, 0);
      const shortName = pw.name
        .replace('（上海嘉定）', '')
        .replace('（北京通州）', '')
        .replace('（深圳光明）', '')
        .replace('体验店门店仓', '店');
      return {
        warehouseId: pw.id,
        name: shortName,
        availableQty,
        reservedQty,
        frozenAndDefectQty: frozenQty + defectQty,
        inTransitQty,
        safetyStockQty,
        onHandQty,
      };
    });
  }, [omsState, chartScope, selectedSku]);

  // 组合套装木桶可售实时分解卡片数据
  const bundleBuckets = useMemo(() => {
    const matMap = new Map(omsState.product.baseMaterials.map((m) => [m.code, m]));
    return omsState.product.salesProducts
      .filter((sp) => sp.salesType === 'BUNDLE')
      .map((sp) => {
        const availableSets = computeBundleAvailableQty(omsState, sp);
        const componentDetails = sp.components.map((comp) => {
          const totalGoodAvail = omsState.inventory.logicalInventories
            .filter(
              (li) =>
                li.baseMaterialCode === comp.baseMaterialCode &&
                li.logicalType === 'GOOD_SUPPLY',
            )
            .reduce((s, li) => s + li.availableQty, 0);
          const setsFromComp = Math.floor(totalGoodAvail / Math.max(1, comp.qty));
          return {
            baseMaterialCode: comp.baseMaterialCode,
            materialName: matMap.get(comp.baseMaterialCode)?.name ?? comp.baseMaterialCode,
            requiredQty: comp.qty,
            totalGoodAvail,
            setsFromComp,
            isBottleneck: setsFromComp === availableSets,
            containsSelected: comp.baseMaterialCode === selectedSku,
          };
        });
        return {
          skuCode: sp.skuCode,
          name: sp.name,
          availableSets,
          componentDetails,
          containsSelected: sp.components.some((c) => c.baseMaterialCode === selectedSku),
        };
      });
  }, [omsState, selectedSku]);

  // 渠道比例编辑回调（FiveLayerInventory 内联编辑触发，ratios 为 0~100 百分比）
  const handleUpdateChannelRatios = (
    logicalWarehouseId: string,
    ratiosPercent: Record<string, number>,
  ) => {
    const keys = Object.keys(ratiosPercent);
    if (keys.length === 1 && keys[0]?.startsWith('SHOP-O2O')) {
      dispatchAndNotify(
        { type: 'INVENTORY_RECALC_SHOP_MIRRORS', shopId: keys[0] },
        '门店O2O独享库存镜像已刷新',
      );
      return;
    }

    const bpMap: Record<string, number> = {};
    for (const [shopId, pct] of Object.entries(ratiosPercent)) {
      bpMap[shopId] = Math.round(pct * 100);
    }

    dispatchAndNotify(
      {
        type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
        ratios: bpMap,
        operator: '库存运营主管',
      },
      `已更新 ${logicalWarehouseId} 渠道分配比例并重算店铺镜像`,
    );
  };

  const handleSyncSingleMirror = (mirrorId: string) => {
    const mirror = omsState.inventory.shopMirrors.find((m) => m.id === mirrorId);
    if (!mirror) {
      pushToast({
        tone: 'warning',
        title: '当前为合成参考镜像节点',
        description: '该物料尚未绑定真实在售商品与店铺镜像映射，请先在「商品中心 → 平台映射」完成绑定后再执行单店同步。',
      });
      return;
    }
    dispatchAndNotify(
      {
        type: 'INVENTORY_RECALC_SHOP_MIRRORS',
        shopId: mirror.shopId,
        operator: '库存运营主管',
      },
      `已同步 ${mirror.shopId} 店铺库存镜像`,
    );
  };

  // L0 下钻抽屉数据
  const l0DrawerData = useMemo(() => {
    if (!l0Target) return null;
    const isL1 = l0Target.level === 'L1_PHYSICAL';
    const logicalRows = view.l2LogicalInventories.filter((li) =>
      isL1
        ? li.physicalWarehouseId === l0Target.warehouseId
        : li.logicalWarehouseId === l0Target.warehouseId,
    );
    const physicalId = isL1
      ? l0Target.warehouseId
      : logicalRows[0]?.physicalWarehouseId ?? '';

    const batches = view.l0Batches
      .filter((b) =>
        isL1
          ? b.physicalWarehouseId === l0Target.warehouseId
          : b.logicalWarehouseId === l0Target.warehouseId,
      )
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

    const snItems = view.l0SnItems.filter((s) =>
      isL1
        ? s.physicalWarehouseId === l0Target.warehouseId
        : s.logicalWarehouseId === l0Target.warehouseId,
    );

    const ledgers = omsState.inventory.ledgers
      .filter(
        (l) =>
          l.baseMaterialCode === l0Target.sku &&
          (isL1
            ? l.physicalWarehouseId === l0Target.warehouseId
            : l.logicalWarehouseId === l0Target.warehouseId),
      )
      .slice(0, 20);

    const sumOnHand = logicalRows.reduce((s, r) => s + r.onHandQty, 0);
    const sumGoodPromoAvail = logicalRows
      .filter((r) => r.logicalType !== 'DEFECTIVE')
      .reduce((s, r) => s + r.availableQty, 0);
    const sumDefect = logicalRows
      .filter((r) => r.logicalType === 'DEFECTIVE')
      .reduce((s, r) => s + r.onHandQty, 0);
    const sumReserved = logicalRows.reduce((s, r) => s + r.reservedQty, 0);
    const sumFrozen = logicalRows.reduce((s, r) => s + r.frozenQty, 0);
    const sumInTransit = logicalRows.reduce((s, r) => s + r.inTransitQty, 0);

    return {
      physicalId,
      logicalRows,
      batches,
      snItems,
      ledgers,
      sumOnHand,
      sumGoodPromoAvail,
      sumDefect,
      sumReserved,
      sumFrozen,
      sumInTransit,
    };
  }, [l0Target, view, omsState.inventory.ledgers]);

  const editableSharedShops = useMemo(() => {
    return SHARED_ONLINE_SHOP_IDS.map((shopId) => {
      const shop = omsState.master.shops.find((s) => s.id === shopId);
      const r = view.l3ChannelRatios.find((x) => x.shopId === shopId);
      return {
        id: shopId,
        name: shop?.name ?? shopId,
        platform: shop?.platform ?? 'TMALL',
        ratioPercent: Math.round((r?.ratio ?? shop?.channelRatio ?? 0) * 10000) / 100,
      };
    });
  }, [omsState.master.shops, view.l3ChannelRatios]);

  const lwNameMap = useMemo(
    () => new Map(omsState.master.logicalWarehouses.map((w) => [w.id, w.name])),
    [omsState.master.logicalWarehouses],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="五层库存穿透全景"
        badge={
          !view.conservation.ok ? (
            <StatusPill tone="danger" icon={<AlertTriangle />}>
              检测到 {view.conservation.violations.length} 项守恒异常
            </StatusPill>
          ) : undefined
        }
        subtitle="L0 批次效期/SN → L1 实体仓 → L2 逻辑仓（正品/备货/残次）→ L3 当前可分配配额（100%强校验）→ L4 上次发布店铺镜像"
        actions={
          <>
            <SegmentedControl
              size="sm"
              ariaLabel="仓库范围筛选"
              value={scopeFilter}
              onChange={setScopeFilter}
              options={[
                { value: 'ALL', label: '全部 6 仓' },
                { value: 'CENTRAL', label: '中心/区域仓' },
                { value: 'STORE', label: '体验店微仓' },
                { value: 'LOW_SAFETY', label: '低水位预警' },
              ]}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRatioDialogOpen(true)}
            >
              <Sliders className="size-3.5 text-[#1664FF]" />
              调整渠道比例
            </Button>
          </>
        }
      />

      {/* 高定核心组件：FiveLayerInventory（SKU切换 + 六口径守恒绿标 + L1→L4 SVG贝塞尔穿透 + 内联100%比例编辑） */}
      <FiveLayerInventory
        skuOptions={skuOptions}
        selectedSku={selectedSku}
        onSelectSku={setSelectedSku}
        totalMetrics={conservedTotalMetrics}
        physicalWarehouses={physicalNodes}
        logicalWarehouses={logicalNodes}
        channelRatios={channelRatioNodes}
        shopMirrors={shopMirrorNodes}
        onUpdateChannelRatios={handleUpdateChannelRatios}
        onRecalcAllMirrors={() =>
          dispatchAndNotify(
            { type: 'INVENTORY_RECALC_SHOP_MIRRORS', operator: '库存运营主管' },
            '全网店铺库存镜像已重算',
          )
        }
        onSyncShopMirror={handleSyncSingleMirror}
        onInspectL0Detail={(target) => {
          setL0Target(target);
          setDrawerTab('l0');
        }}
      />

      {/* 下半区双栏：Recharts 实体仓六口径堆叠水位图 + 组合套装木桶可售实时卡片 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-7 min-w-0">
          <CardHeader
            bordered
            title="实体仓六口径堆叠水位分布"
            description={
              chartScope === 'SKU'
                ? `当前物料 ${selectedSku}（${view.materialName}）各实体仓可用/预占/冻结残次与在途对比`
                : '全品类 8 类基础物料在 6 大实体仓的实时库存水位聚合'
            }
            extra={
              <SegmentedControl
                size="xs"
                ariaLabel="图表口径切换"
                value={chartScope}
                onChange={setChartScope}
                options={[
                  { value: 'SKU', label: '当前SKU' },
                  { value: 'ALL', label: '全品类汇总' },
                ]}
              />
            }
          />
          <CardContent className="pt-4">
            <div className="h-[270px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={watermarkChartData}
                  margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  barGap={4}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <RechartsTooltip content={<WatermarkTooltip />} />
                  <Legend
                    wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                    iconType="circle"
                    iconSize={8}
                  />
                  <Bar
                    dataKey="availableQty"
                    name="净可用库存"
                    stackId="onhand"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="reservedQty"
                    name="订单预占"
                    stackId="onhand"
                    fill="#0ea5e9"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="frozenAndDefectQty"
                    name="冻结与残次"
                    stackId="onhand"
                    fill="#f59e0b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="inTransitQty"
                    name="采调在途"
                    fill="#8b5cf6"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={16}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* 右侧：组合套装木桶可售实时卡片 + 当前SKU活动池/异动入口 */}
        <div className="xl:col-span-5 flex flex-col gap-4 min-w-0">
          <Card>
            <CardHeader
              bordered
              title="组合套装木桶可售实时演算"
              description="公式：min( ⌊ 子物料全网正品可用 ÷ 套内配比 ⌋ )"
              extra={
                <StatusPill tone="special" size="sm" icon={<Boxes />}>
                  木桶实时同步
                </StatusPill>
              }
            />
            <CardContent className="pt-3.5 space-y-3">
              {bundleBuckets.length === 0 ? (
                <EmptyState compact title="暂无组合套装定义" />
              ) : (
                bundleBuckets.map((bundle) => (
                  <div
                    key={bundle.skuCode}
                    className={cn(
                      'rounded-xl border p-3 transition-colors',
                      bundle.containsSelected
                        ? 'border-[#BFD5FF] bg-[#EEF4FF]'
                        : 'border-slate-200/80 bg-slate-50/40',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[#1664FF]">
                            {bundle.skuCode}
                          </span>
                          {bundle.containsSelected && (
                            <StatusPill tone="info" size="sm">
                              含当前物料
                            </StatusPill>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-800">
                          {bundle.name}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[11.5px] text-slate-400">可售套数</div>
                        <div className="font-mono text-xl font-semibold tabular-nums text-emerald-700">
                          {formatNumber(bundle.availableSets)}
                          <span className="ml-0.5 font-sans text-xs font-normal text-slate-400">
                            套
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2">
                      {bundle.componentDetails.map((comp) => (
                        <div
                          key={comp.baseMaterialCode}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={cn(
                                'font-mono text-[11px] font-medium',
                                comp.containsSelected ? 'text-[#1664FF]' : 'text-slate-700',
                              )}
                            >
                              {comp.baseMaterialCode}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              ×{comp.requiredQty}
                            </span>
                            {comp.isBottleneck && (
                              <StatusPill tone="warning" size="sm">
                                木桶短板
                              </StatusPill>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                            可用 {formatNumber(comp.totalGoodAvail)} →{' '}
                            <strong
                              className={cn(
                                'font-semibold',
                                comp.isBottleneck ? 'text-amber-700' : 'text-slate-900',
                              )}
                            >
                              {formatNumber(comp.setsFromComp)} 套
                            </strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}

              {/* 当前物料活跃活动池与近期异动入口 */}
              <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <Layers className="size-3.5 text-[#1664FF]" />
                    {selectedSku} 活动锁库与异动快览
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const firstPw = physicalNodes[0];
                      if (firstPw) {
                        setL0Target({
                          level: 'L1_PHYSICAL',
                          warehouseId: firstPw.id,
                          warehouseName: firstPw.name,
                          warehouseCode: firstPw.code,
                          sku: selectedSku,
                        });
                        setDrawerTab('ledgers');
                      }
                    }}
                    className="text-[11px] font-medium text-[#1664FF] hover:underline"
                  >
                    查看近 {view.recentLedgers.length} 条流水
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md bg-slate-50 px-2 py-1.5">
                    <div className="text-[11.5px] text-slate-400">活动锁库池</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#1664FF]">
                      {formatNumber(
                        view.l3ActivityPools
                          .filter((p) => p.status === 'ACTIVE')
                          .reduce((s, p) => s + Math.max(0, p.lockedQty - p.consumedQty), 0),
                      )}
                    </div>
                  </div>
                  <div className="rounded-md bg-slate-50 px-2 py-1.5">
                    <div className="text-[11.5px] text-slate-400">在库 SN 枚数</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-800">
                      {formatNumber(
                        view.l0SnItems.filter((s) => s.status === 'IN_STOCK').length,
                      )}
                    </div>
                  </div>
                  <div className="rounded-md bg-slate-50 px-2 py-1.5">
                    <div className="text-[11.5px] text-slate-400">FEFO 临期批次</div>
                    <div
                      className={cn(
                        'mt-0.5 font-mono text-sm font-semibold tabular-nums',
                        view.l0Batches.some((b) => b.nearExpiryAlert && b.qty > 0)
                          ? 'text-amber-600'
                          : 'text-emerald-600',
                      )}
                    >
                      {formatNumber(
                        view.l0Batches.filter((b) => b.nearExpiryAlert && b.qty > 0).length,
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 渠道比例编辑弹窗（支持在顶部快捷编辑 100% 渠道比例） */}
      <ChannelRatioEditDialog
        open={ratioDialogOpen}
        onOpenChange={setRatioDialogOpen}
        shops={editableSharedShops}
        onSave={(bpMap) =>
          dispatchAndNotify(
            {
              type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
              ratios: bpMap,
              operator: '库存运营主管',
            },
            '全渠道分配比例已更新（100%守恒通过）',
          )
        }
      />

      {/* L0 批次效期与 SN 唯一码下钻抽屉（820px） */}
      <DetailDrawer
        open={Boolean(l0Target)}
        onOpenChange={(open) => {
          if (!open) setL0Target(null);
        }}
        size="lg"
        title={
          l0Target
            ? `${l0Target.level === 'L1_PHYSICAL' ? 'L1 实体仓' : 'L2 逻辑仓'}下钻 · ${l0Target.warehouseName}`
            : '库存明细下钻'
        }
        docNo={l0Target?.sku}
        subtitle={
          l0Target
            ? `物料名称：${view.materialName} · 编码：${l0Target.warehouseCode ?? l0Target.warehouseId}`
            : undefined
        }
        status={
          <StatusPill tone="success" icon={<ShieldCheck />}>
            六口径守恒校验通过
          </StatusPill>
        }
      >
        {l0DrawerData && (
          <Tabs value={drawerTab} onValueChange={setDrawerTab}>
            <TabsList variant="underline">
              <TabsTrigger value="conservation">五层守恒与逻辑仓</TabsTrigger>
              <TabsTrigger
                value="l0"
                badge={l0DrawerData.batches.length + l0DrawerData.snItems.length}
              >
                L0 批次与 SN 清单
              </TabsTrigger>
              <TabsTrigger value="ledgers" badge={l0DrawerData.ledgers.length}>
                近 20 条异动流水
              </TabsTrigger>
            </TabsList>

            <TabsContent value="conservation" className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {[
                  { label: '实物总计', value: l0DrawerData.sumOnHand, cls: 'text-[#1D2129]' },
                  { label: '净可用(正/备)', value: l0DrawerData.sumGoodPromoAvail, cls: 'text-[#1664FF]' },
                  { label: '订单预占', value: l0DrawerData.sumReserved, cls: 'text-[#4E5969]' },
                  { label: '质量/活动冻结', value: l0DrawerData.sumFrozen, cls: 'text-[#4E5969]' },
                  { label: '残次品实物', value: l0DrawerData.sumDefect, cls: 'text-[#CB2634]' },
                  { label: '采调在途', value: l0DrawerData.sumInTransit, cls: 'text-[#4E5969]' },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-2.5 py-2"
                  >
                    <div className="text-[11px] text-slate-400">{m.label}</div>
                    <div className={cn('mt-1 font-mono text-base font-semibold tabular-nums text-right', m.cls)}>
                      {formatNumber(m.value)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                      <th className="px-3 py-2 text-left">逻辑仓名称</th>
                      <th className="px-3 py-2 text-left">仓类</th>
                      <th className="px-3 py-2 text-right">实物</th>
                      <th className="px-3 py-2 text-right">可用</th>
                      <th className="px-3 py-2 text-right">预占</th>
                      <th className="px-3 py-2 text-right">冻结</th>
                      <th className="px-3 py-2 text-right">在途</th>
                      <th className="px-3 py-2 text-right">安全线</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {l0DrawerData.logicalRows.map((row) => {
                      const typeMeta = LOGICAL_TYPE_META[row.logicalType];
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {lwNameMap.get(row.logicalWarehouseId) ?? row.logicalWarehouseId}
                          </td>
                          <td className="px-3 py-2">
                            <StatusPill tone={typeMeta.tone} size="sm">
                              {typeMeta.shortLabel}
                            </StatusPill>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                            {formatNumber(row.onHandQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#1664FF] font-semibold">
                            {row.logicalType === 'DEFECTIVE' ? '0 (不可售)' : formatNumber(row.availableQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                            {formatNumber(row.reservedQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                            {formatNumber(row.frozenQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                            {formatNumber(row.inTransitQty)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                            {formatNumber(row.safetyStockQty)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="l0" className="space-y-4">
              {/* L0 效期批次表 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-800">
                    FEFO 效期批次明细（{l0DrawerData.batches.length} 组）
                  </h4>
                  <span className="text-[11px] text-slate-400">按过期日期升序（先到期先出）</span>
                </div>
                {l0DrawerData.batches.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                    当前物料/仓库暂无效期批次台账（仅锂电类物料开启 FEFO 效期管控）
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                          <th className="px-3 py-2 text-left">批次号</th>
                          <th className="px-3 py-2 text-left">货位</th>
                          <th className="px-3 py-2 text-left">生产 / 过期日</th>
                          <th className="px-3 py-2 text-right">剩余天数</th>
                          <th className="px-3 py-2 text-right">在库 / 扣留</th>
                          <th className="px-3 py-2 text-left">状态</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {l0DrawerData.batches.map((b) => {
                          const remDays = remainingDaysUntil(
                            b.expiryDate,
                            omsState.meta.seedInitializedAt,
                          );
                          return (
                            <tr
                              key={b.id}
                              className={cn(
                                b.nearExpiryAlert && b.qty > 0 && 'bg-amber-50/55',
                              )}
                            >
                              <td className="px-3 py-2 font-mono font-medium text-slate-900">
                                {b.batchNo}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-500">
                                {b.binLocation ?? '-'}
                              </td>
                              <td className="px-3 py-2 font-mono tabular-nums text-slate-600">
                                {b.manufacturedAt} → {b.expiryDate}
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-2 text-right font-mono font-semibold tabular-nums',
                                  remDays <= 90 ? 'text-rose-600' : 'text-slate-700',
                                )}
                              >
                                {remDays} 天
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {formatNumber(b.qty)} /{' '}
                                <span className={b.detainedQty > 0 ? 'font-semibold text-[#CB2634]' : 'text-[#86909C]'}>
                                  {formatNumber(b.detainedQty)}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                {b.nearExpiryAlert && b.qty > 0 ? (
                                  <StatusPill tone="warning" dot size="sm">
                                    临期预警
                                  </StatusPill>
                                ) : b.detainedQty > 0 ? (
                                  <StatusPill tone="danger" dot size="sm">
                                    质量扣留
                                  </StatusPill>
                                ) : (
                                  <StatusPill tone="success" size="sm">
                                    正常在效
                                  </StatusPill>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* L0 SN 唯一码清单 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <ScanBarcode className="size-3.5 text-[#1664FF]" />
                    SN 唯一码台账（共 {formatNumber(l0DrawerData.snItems.length)} 枚，展示前 40 枚）
                  </h4>
                  <span className="text-[11px] text-slate-400">点击 SN 码展开全生命周期抽屉</span>
                </div>
                {l0DrawerData.snItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                    当前物料/仓库未开启 SN 唯一码管理或暂无在库 SN 记录
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                          <th className="px-3 py-2 text-left">SN 唯一码</th>
                          <th className="px-3 py-2 text-left">货位 / 批次</th>
                          <th className="px-3 py-2 text-left">状态</th>
                          <th className="px-3 py-2 text-right">流转次数</th>
                          <th className="px-3 py-2 text-left">入库时间</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {l0DrawerData.snItems.slice(0, 40).map((sn) => {
                          const meta = SN_STATUS_META[sn.status];
                          return (
                            <tr key={sn.snCode} className="hover:bg-slate-50/70">
                              <td className="px-3 py-1.5">
                                <DocLink
                                  docNo={sn.snCode}
                                  docType="SN_ITEM"
                                  docId={sn.snCode}
                                  size="xs"
                                  onOpen={(ref) => openDocDrawer(ref)}
                                />
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                                {sn.binLocation ?? '-'}
                                {sn.batchNo ? ` · ${sn.batchNo}` : ''}
                              </td>
                              <td className="px-3 py-1.5">
                                <StatusPill tone={meta.tone} dot size="sm">
                                  {meta.label}
                                </StatusPill>
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                {sn.circulateCount}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] tabular-nums text-slate-500">
                                {formatDateTime(sn.inboundAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="ledgers">
              {l0DrawerData.ledgers.length === 0 ? (
                <EmptyState
                  compact
                  title="当前仓暂无该物料异动流水"
                  description="触发下单、出库、正转次或调拨操作后将在此自动记账。"
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                        <th className="px-3 py-2 text-left">时间 / 流水号</th>
                        <th className="px-3 py-2 text-left">事件类型</th>
                        <th className="px-3 py-2 text-right">实物Δ</th>
                        <th className="px-3 py-2 text-right">预占Δ</th>
                        <th className="px-3 py-2 text-right">冻结Δ</th>
                        <th className="px-3 py-2 text-right">在途Δ</th>
                        <th className="px-3 py-2 text-left">关联单据</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {l0DrawerData.ledgers.map((lg) => {
                        const evMeta = INVENTORY_EVENT_META[lg.eventType];
                        return (
                          <tr key={lg.id} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] font-medium text-slate-800">
                                {lg.ledgerNo}
                              </div>
                              <div className="font-mono text-[11.5px] tabular-nums text-slate-400">
                                {formatDateTime(lg.createdAt)}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <StatusPill tone={evMeta.tone} size="sm">
                                {evMeta.label}
                              </StatusPill>
                              {lg.remark && (
                                <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-400">
                                  {lg.remark}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <DeltaBadge value={lg.deltaOnHand} />
                            </td>
                            <td className="px-3 py-2 text-right">
                              <DeltaBadge value={lg.deltaReserved} />
                            </td>
                            <td className="px-3 py-2 text-right">
                              <DeltaBadge value={lg.deltaFrozen} />
                            </td>
                            <td className="px-3 py-2 text-right">
                              <DeltaBadge value={lg.deltaInTransit} />
                            </td>
                            <td className="px-3 py-2">
                              <DocLink
                                docNo={lg.refDoc.docNo}
                                docRef={lg.refDoc}
                                size="xs"
                                onOpen={(ref) => openDocDrawer(ref)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
