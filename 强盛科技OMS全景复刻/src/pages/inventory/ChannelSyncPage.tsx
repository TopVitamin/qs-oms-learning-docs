import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Radio,
  RefreshCw,
  Send,
  Sliders,
  Store,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type FilterFieldConfig, type ProColumnMeta } from '@/components/oms/ProTable';
import {
  Button,
  Card,
  CardContent,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  Input,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { getActiveInventorySyncAction } from '@/engine/inventoryEngine';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber, formatRatioPercent } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { ActivityStockPool, DocumentRef, ShopInventoryMirror } from '@/types';
import {
  ChannelRatioEditDialog,
  MIRROR_STATUS_META,
  PLATFORM_LABEL,
  POOL_STATUS_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

const SHARED_ONLINE_SHOP_IDS = [
  'SHOP-TM-01',
  'SHOP-JD-01',
  'SHOP-DY-01',
  'SHOP-WX-01',
  'SHOP-B2B-01',
] as const;

interface EnrichedMirror extends ShopInventoryMirror {
  shopName: string;
  platform: string;
  channelType: string;
  salesProductName: string;
  salesType: string;
  manualOverrideQty?: number;
}

interface SyncLogRow {
  id: string;
  logNo: string;
  shopId: string;
  shopName: string;
  platform: string;
  skuCode: string;
  actionLabel: string;
  publishedQty: number;
  status: 'SUCCESS' | 'FAILED' | 'RETRYING';
  durationMs: number;
  message: string;
  createdAt: string;
  apiLogId?: string;
  mirrorId?: string;
  refDoc?: DocumentRef;
}

export default function ChannelSyncPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('mirrors');
  const [mirrorTab, setMirrorTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});
  const [ratioDialogOpen, setRatioDialogOpen] = useState(false);

  // 公式透视抽屉
  const [inspectMirror, setInspectMirror] = useState<EnrichedMirror | null>(null);

  // 手动发布指定库存弹窗
  const [publishTarget, setPublishTarget] = useState<EnrichedMirror | null>(null);
  const [publishQtyInput, setPublishQtyInput] = useState('');
  const [publishNote, setPublishNote] = useState('大促临时人工指定渠道发布库存');
  const [manualPublishedMap, setManualPublishedMap] = useState<Record<string, number>>({});
  const [manualSyncLogs, setManualSyncLogs] = useState<SyncLogRow[]>([]);

  const syncConfig = useMemo(() => getActiveInventorySyncAction(omsState), [omsState]);

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );
  const spMap = useMemo(
    () => new Map(omsState.product.salesProducts.map((sp) => [sp.skuCode, sp])),
    [omsState.product.salesProducts],
  );
  const lwMap = useMemo(
    () => new Map(omsState.master.logicalWarehouses.map((lw) => [lw.id, lw])),
    [omsState.master.logicalWarehouses],
  );
  const matMap = useMemo(
    () => new Map(omsState.product.baseMaterials.map((m) => [m.code, m])),
    [omsState.product.baseMaterials],
  );

  const enrichedMirrors = useMemo<EnrichedMirror[]>(
    () =>
      omsState.inventory.shopMirrors.map((m) => {
        const shop = shopMap.get(m.shopId);
        const sp = spMap.get(m.salesProductSkuCode);
        return {
          ...m,
          shopName: shop?.name ?? m.shopId,
          platform: shop?.platform ?? 'TMALL',
          channelType: shop?.channelType ?? 'PUBLIC',
          salesProductName: sp?.name ?? m.salesProductSkuCode,
          salesType: sp?.salesType ?? 'SINGLE',
          manualOverrideQty: manualPublishedMap[m.id],
        };
      }),
    [omsState.inventory.shopMirrors, shopMap, spMap, manualPublishedMap],
  );

  const filteredMirrors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shopFilter = String(filters.shopId ?? '');
    const skuFilter = String(filters.salesProductSkuCode ?? '');
    return enrichedMirrors.filter((m) => {
      if (mirrorTab === 'FAILED' && m.syncStatus !== 'FAILED') return false;
      if (mirrorTab === 'HIGH' && m.ladderFactor < 1) return false;
      if (mirrorTab === 'MID' && (m.ladderFactor >= 1 || m.ladderFactor <= 0)) return false;
      if (mirrorTab === 'LOW_ZERO' && m.ladderFactor > 0) return false;
      if (shopFilter && m.shopId !== shopFilter) return false;
      if (skuFilter && m.salesProductSkuCode !== skuFilter) return false;
      if (q) {
        const hay = `${m.shopName} ${m.shopId} ${m.salesProductSkuCode} ${m.salesProductName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedMirrors, mirrorTab, search, filters]);

  const editableSharedShops = useMemo(
    () =>
      SHARED_ONLINE_SHOP_IDS.map((shopId) => {
        const shop = shopMap.get(shopId);
        const ratio = syncConfig.channelRatios[shopId] ?? shop?.channelRatio ?? 0;
        return {
          id: shopId,
          name: shop?.name ?? shopId,
          platform: shop?.platform ?? 'TMALL',
          ratioPercent: Math.round(ratio * 10000) / 100,
        };
      }),
    [shopMap, syncConfig],
  );

  // 合成同步报文日志（真实 API 日志 + 镜像实时同步状态 + 手工发布日志）
  const syncLogs = useMemo<SyncLogRow[]>(() => {
    const apiRows: SyncLogRow[] = omsState.ops.apiLogs
      .filter(
        (l) =>
          l.interfaceName === 'INVENTORY_SYNC' ||
          l.channelGroup === 'PLATFORM',
      )
      .map((l) => ({
        id: `api-${l.id}`,
        logNo: l.logNo,
        shopId: l.refDocNo,
        shopName: l.channelGroup === 'PLATFORM' ? '电商平台开放网关' : 'OMS接口网关',
        platform: l.channelGroup,
        skuCode: l.refDocNo,
        actionLabel:
          l.interfaceName === 'INVENTORY_SYNC' ? '平台库存同步接口' : l.interfaceName,
        publishedQty: 0,
        status: l.status,
        durationMs: l.durationMs,
        message: l.errorMessage ?? l.payloadSummary,
        createdAt: l.createdAt,
        apiLogId: l.id,
        refDoc: l.refDoc,
      }));

    const mirrorRows: SyncLogRow[] = enrichedMirrors.map((m, idx) => ({
      id: `mir-${m.id}`,
      logNo: `SYNC-${m.id.replace('MIR-', '')}`,
      shopId: m.shopId,
      shopName: m.shopName,
      platform: PLATFORM_LABEL[m.platform] ?? m.platform,
      skuCode: m.salesProductSkuCode,
      actionLabel: '渠道库存镜像推送',
      publishedQty: m.manualOverrideQty ?? m.publishedQty,
      status: m.syncStatus === 'FAILED' ? 'FAILED' : 'SUCCESS',
      durationMs: 42 + ((idx * 17) % 85),
      message:
        m.failReason ??
        `推送成功：池${m.basePoolAvailableQty} × 比例${formatRatioPercent(m.channelRatio, 0)} × λ=${m.ladderFactor} = ${m.publishedQty}`,
      createdAt: m.lastSyncedAt,
      mirrorId: m.id,
    }));

    return [...manualSyncLogs, ...mirrorRows, ...apiRows];
  }, [omsState.ops.apiLogs, enrichedMirrors, manualSyncLogs]);

  const handleOpenManualPublish = (row: EnrichedMirror) => {
    setPublishTarget(row);
    setPublishQtyInput(String(row.manualOverrideQty ?? row.publishedQty));
    setPublishNote('人工校验渠道水位后指定推送库存');
  };

  const handleConfirmManualPublish = () => {
    if (!publishTarget) return;
    const targetQty = Number(publishQtyInput);
    if (!Number.isInteger(targetQty) || targetQty < 0) return;

    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_RECALC_SHOP_MIRRORS',
        shopId: publishTarget.shopId,
        operator: '渠道库存运营',
      },
      `已向 ${publishTarget.shopName} 手动发布 ${publishTarget.salesProductSkuCode} 库存 ${targetQty} 件`,
    );
    if (res.ok) {
      setManualPublishedMap((prev) => ({ ...prev, [publishTarget.id]: targetQty }));
      setManualSyncLogs((prev) => [
        {
          id: `manual-${Date.now()}`,
          logNo: `MAN-${String(Date.now()).slice(-6)}`,
          shopId: publishTarget.shopId,
          shopName: publishTarget.shopName,
          platform: PLATFORM_LABEL[publishTarget.platform] ?? publishTarget.platform,
          skuCode: publishTarget.salesProductSkuCode,
          actionLabel: '手动发布指定库存',
          publishedQty: targetQty,
          status: 'SUCCESS',
          durationMs: 38,
          message: `${publishNote}（指定推送 ${targetQty} 件，平台返回 200 OK）`,
          createdAt: new Date().toISOString(),
          mirrorId: publishTarget.id,
        },
        ...prev,
      ]);
      setPublishTarget(null);
    }
  };

  // 公式穿透抽屉详情计算
  const formulaBreakdown = useMemo(() => {
    if (!inspectMirror) return null;
    const shop = shopMap.get(inspectMirror.shopId);
    const sp = spMap.get(inspectMirror.salesProductSkuCode);
    if (!shop || !sp) return null;

    const boundGoodLws = shop.boundLogicalWarehouseIds
      .map((id) => lwMap.get(id))
      .filter((lw): lw is NonNullable<typeof lw> => Boolean(lw && lw.logicalType === 'GOOD_SUPPLY'));

    const componentPools = sp.components.map((comp) => {
      const mat = matMap.get(comp.baseMaterialCode);
      const warehouseRows = boundGoodLws.map((lw) => {
        const inv = omsState.inventory.logicalInventories.find(
          (li) =>
            li.logicalWarehouseId === lw.id &&
            li.baseMaterialCode === comp.baseMaterialCode,
        );
        const avail = inv?.availableQty ?? 0;
        const safety = inv?.safetyStockQty ?? 0;
        const net = Math.max(0, avail - safety);
        return {
          lwId: lw.id,
          lwName: lw.name,
          avail,
          safety,
          net,
        };
      });
      const sumNet = warehouseRows.reduce((s, r) => s + r.net, 0);
      return {
        baseMaterialCode: comp.baseMaterialCode,
        materialName: mat?.name ?? comp.baseMaterialCode,
        qtyPerSet: comp.qty,
        sumNet,
        setsPossible: Math.floor(sumNet / Math.max(1, comp.qty)),
        warehouseRows,
      };
    });

    const activePools = omsState.inventory.activityPools.filter(
      (p) =>
        p.status === 'ACTIVE' &&
        p.shopId === shop.id &&
        sp.components.some((c) => c.baseMaterialCode === p.baseMaterialCode),
    );

    return { shop, sp, componentPools, activePools };
  }, [inspectMirror, shopMap, spMap, lwMap, matMap, omsState.inventory]);

  // ==================== 列定义 ====================

  const mirrorColumns = useMemo<ColumnDef<EnrichedMirror>[]>(
    () => [
      {
        id: 'shop',
        accessorKey: 'shopName',
        header: '销售店铺 / 渠道',
        size: 195,
        meta: { headerLabel: '销售店铺' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{row.original.shopName}</div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="font-mono text-[11px] text-slate-400">{row.original.shopId}</span>
              <StatusPill tone="neutral" size="sm">
                {PLATFORM_LABEL[row.original.platform] ?? row.original.platform}
              </StatusPill>
            </div>
          </div>
        ),
      },
      {
        id: 'salesSku',
        accessorKey: 'salesProductSkuCode',
        header: '销售 SKU',
        size: 205,
        meta: { headerLabel: '销售SKU' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-[#1664FF]">
                {row.original.salesProductSkuCode}
              </span>
              {row.original.salesType === 'BUNDLE' && (
                <StatusPill tone="special" size="sm">
                  组合礼盒
                </StatusPill>
              )}
              {row.original.salesType === 'VIRTUAL' && (
                <StatusPill tone="info" size="sm">
                  虚拟卡券
                </StatusPill>
              )}
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {row.original.salesProductName}
            </div>
          </div>
        ),
      },
      {
        id: 'basePoolAvailableQty',
        accessorKey: 'basePoolAvailableQty',
        header: '共享池 P',
        size: 92,
        meta: { numeric: true, headerLabel: '共享池P' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => formatNumber(row.original.basePoolAvailableQty),
      },
      {
        id: 'channelRatio',
        accessorKey: 'channelRatio',
        header: '渠道比例',
        size: 88,
        meta: { numeric: true, headerLabel: '渠道比例' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <span className="font-mono text-[#1664FF]">
            {formatRatioPercent(row.original.channelRatio, 0)}
          </span>
        ),
      },
      {
        id: 'ladderFactor',
        accessorKey: 'ladderFactor',
        header: '阶梯系数 λ',
        size: 112,
        meta: { numeric: true, headerLabel: '阶梯系数λ' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => {
          const lf = row.original.ladderFactor;
          const tone = lf >= 1 ? 'success' : lf > 0 ? 'warning' : 'danger';
          const label = lf >= 1 ? 'λ=1.0 高' : lf > 0 ? `λ=${lf} 中` : 'λ=0 保护';
          return (
            <StatusPill tone={tone} size="sm">
              {label}
            </StatusPill>
          );
        },
      },
      {
        id: 'activityLockedQty',
        accessorKey: 'activityLockedQty',
        header: '活动锁库',
        size: 86,
        meta: { numeric: true, headerLabel: '活动锁库' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <span className={row.original.activityLockedQty > 0 ? 'text-[#1664FF] font-semibold' : 'text-[#86909C]'}>
            {formatNumber(row.original.activityLockedQty)}
          </span>
        ),
      },
      {
        id: 'shopSafetyStockQty',
        accessorKey: 'shopSafetyStockQty',
        header: '店安全线',
        size: 86,
        meta: { numeric: true, headerLabel: '店铺安全库存' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => formatNumber(row.original.shopSafetyStockQty),
      },
      {
        id: 'publishedQty',
        accessorKey: 'publishedQty',
        header: '已发平台可售',
        size: 112,
        meta: { numeric: true, headerLabel: '已发平台可售' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => {
          const override = row.original.manualOverrideQty;
          const effective = override ?? row.original.publishedQty;
          return (
            <div className="text-right">
              <span className="font-mono text-sm font-semibold tabular-nums text-[#1D2129]">
                {formatNumber(effective)}
              </span>
              {override !== undefined && (
                <div className="text-[11.5px] text-[#1664FF]">人工指定</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'syncStatus',
        accessorKey: 'syncStatus',
        header: '同步状态',
        size: 108,
        meta: { headerLabel: '同步状态' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => {
          const m = MIRROR_STATUS_META[row.original.syncStatus];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 168,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'publish',
                label: '发布',
                tone: 'primary',
                onClick: () => handleOpenManualPublish(row.original),
              },
              {
                key: 'formula',
                label: '公式',
                onClick: () => setInspectMirror(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const controlColumns = useMemo<ColumnDef<EnrichedMirror>[]>(
    () => [
      {
        id: 'shopName',
        accessorKey: 'shopName',
        header: '店铺',
        size: 185,
        meta: { headerLabel: '店铺' } satisfies ProColumnMeta<EnrichedMirror>,
      },
      {
        id: 'salesProductSkuCode',
        accessorKey: 'salesProductSkuCode',
        header: '销售 SKU',
        size: 155,
        meta: { mono: true, headerLabel: '销售SKU' } satisfies ProColumnMeta<EnrichedMirror>,
      },
      {
        id: 'salesProductName',
        accessorKey: 'salesProductName',
        header: '商品名称',
        size: 220,
        meta: { headerLabel: '商品名称' } satisfies ProColumnMeta<EnrichedMirror>,
      },
      {
        id: 'autoSyncEnabled',
        accessorKey: 'autoSyncEnabled',
        header: '自动同步开关',
        size: 120,
        meta: { align: 'center', headerLabel: '自动同步开关' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <div className="flex items-center justify-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.autoSyncEnabled}
              onCheckedChange={(checked) =>
                dispatchAndNotify(
                  {
                    type: 'INVENTORY_TOGGLE_SHOP_SYNC',
                    mirrorId: row.original.id,
                    enabled: Boolean(checked),
                    operator: '渠道库存运营',
                  },
                  checked ? '已开启库存自动同步' : '已暂停库存自动同步',
                )
              }
            />
            <span className="text-[11px] text-slate-500">
              {row.original.autoSyncEnabled ? '开启' : '暂停'}
            </span>
          </div>
        ),
      },
      {
        id: 'shopSafetyStockQty',
        accessorKey: 'shopSafetyStockQty',
        header: '店铺安全库存',
        size: 108,
        meta: { numeric: true, headerLabel: '店铺安全库存' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => formatNumber(row.original.shopSafetyStockQty),
      },
      {
        id: 'publishedQty',
        accessorKey: 'publishedQty',
        header: '当前已发布量',
        size: 108,
        meta: { numeric: true, headerLabel: '当前已发布量' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1D2129]">
            {formatNumber(row.original.manualOverrideQty ?? row.original.publishedQty)}
          </span>
        ),
      },
      {
        id: 'lastSyncedAt',
        accessorKey: 'lastSyncedAt',
        header: '最近同步时间',
        size: 148,
        meta: { mono: true, headerLabel: '最近同步时间' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => formatDateTime(row.original.lastSyncedAt),
      },
      {
        id: 'actions',
        header: '操作',
        size: 150,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EnrichedMirror>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'manual-publish',
                label: '手动发布指定数',
                tone: 'secondary',
                onClick: () => handleOpenManualPublish(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [dispatchAndNotify],
  );

  const poolColumns = useMemo<ColumnDef<ActivityStockPool>[]>(
    () => [
      {
        id: 'id',
        accessorKey: 'id',
        header: '锁库池编号',
        size: 112,
        meta: { mono: true, headerLabel: '锁库池编号' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'campaignName',
        accessorKey: 'campaignName',
        header: '活动/专享锁库名称',
        size: 240,
        meta: { headerLabel: '活动名称' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '绑定店铺',
        size: 170,
        meta: { headerLabel: '绑定店铺' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => shopMap.get(row.original.shopId)?.name ?? row.original.shopId,
      },
      {
        id: 'logicalWarehouseId',
        accessorKey: 'logicalWarehouseId',
        header: '锁定逻辑仓',
        size: 175,
        meta: { headerLabel: '锁定逻辑仓' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => lwMap.get(row.original.logicalWarehouseId)?.name ?? row.original.logicalWarehouseId,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 128,
        meta: { mono: true, headerLabel: '基础物料' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'lockedQty',
        accessorKey: 'lockedQty',
        header: '锁定总量',
        size: 88,
        meta: { numeric: true, headerLabel: '锁定总量' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => formatNumber(row.original.lockedQty),
      },
      {
        id: 'consumedQty',
        accessorKey: 'consumedQty',
        header: '已消耗',
        size: 82,
        meta: { numeric: true, headerLabel: '已消耗' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => formatNumber(row.original.consumedQty),
      },
      {
        id: 'remaining',
        header: '剩余专享',
        size: 92,
        meta: { numeric: true, headerLabel: '剩余专享' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1664FF]">
            {formatNumber(Math.max(0, row.original.lockedQty - row.original.consumedQty))}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '状态',
        size: 112,
        meta: { headerLabel: '状态' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => {
          const m = POOL_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 116,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) =>
          row.original.status === 'ACTIVE' ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'release',
                  label: '释放余量',
                  tone: 'secondary',
                  onClick: () =>
                    dispatchAndNotify(
                      {
                        type: 'INVENTORY_RELEASE_FREEZE',
                        poolId: row.original.id,
                        operator: '渠道库存运营',
                      },
                      '活动专享锁库余量已释放',
                    ),
                },
              ]}
            />
          ) : (
            <span className="text-xs text-[#86909C]">已结束</span>
          ),
      },
    ],
    [shopMap, lwMap, dispatchAndNotify],
  );

  const logColumns = useMemo<ColumnDef<SyncLogRow>[]>(
    () => [
      {
        id: 'logNo',
        accessorKey: 'logNo',
        header: '报文号',
        size: 140,
        meta: { mono: true, headerLabel: '报文号' } satisfies ProColumnMeta<SyncLogRow>,
      },
      {
        id: 'shopName',
        accessorKey: 'shopName',
        header: '目标渠道/平台',
        size: 180,
        meta: { headerLabel: '目标渠道' } satisfies ProColumnMeta<SyncLogRow>,
      },
      {
        id: 'skuCode',
        accessorKey: 'skuCode',
        header: 'SKU / 单号',
        size: 165,
        meta: { mono: true, headerLabel: 'SKU' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) =>
          row.original.refDoc ? (
            <DocLink
              docNo={row.original.refDoc.docNo}
              docRef={row.original.refDoc}
              size="xs"
              onOpen={(ref) => openDocDrawer(ref)}
            />
          ) : (
            <span className="font-mono text-xs text-slate-800">{row.original.skuCode}</span>
          ),
      },
      {
        id: 'actionLabel',
        accessorKey: 'actionLabel',
        header: '动作类型',
        size: 135,
        meta: { headerLabel: '动作类型' } satisfies ProColumnMeta<SyncLogRow>,
      },
      {
        id: 'publishedQty',
        accessorKey: 'publishedQty',
        header: '回写库存数',
        size: 98,
        meta: { numeric: true, headerLabel: '回写库存数' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) =>
          row.original.publishedQty > 0 ? formatNumber(row.original.publishedQty) : '-',
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '回执状态',
        size: 100,
        meta: { headerLabel: '回执状态' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.status === 'FAILED' ? 'danger' : 'success'}
            dot
            size="sm"
          >
            {row.original.status === 'FAILED' ? '推送失败' : '同步成功'}
          </StatusPill>
        ),
      },
      {
        id: 'durationMs',
        accessorKey: 'durationMs',
        header: '耗时(ms)',
        size: 86,
        meta: { numeric: true, headerLabel: '耗时(ms)' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) => `${row.original.durationMs} ms`,
      },
      {
        id: 'message',
        accessorKey: 'message',
        header: '报文摘要 / 错误详情',
        size: 260,
        meta: { headerLabel: '报文摘要' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) => (
          <span
            className={cn(
              'text-xs',
              row.original.status === 'FAILED' ? 'text-rose-600 font-medium' : 'text-slate-600',
            )}
          >
            {row.original.message}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 108,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<SyncLogRow>,
        cell: ({ row }) =>
          row.original.status === 'FAILED' ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'retry',
                  label: '重推',
                  tone: 'primary',
                  onClick: () => {
                    if (row.original.apiLogId) {
                      dispatchAndNotify(
                        {
                          type: 'INTEGRATION_RETRY_API_LOG',
                          logId: row.original.apiLogId,
                          operator: '渠道库存运营',
                        },
                        '同步报文已重试成功',
                      );
                    } else {
                      dispatchAndNotify(
                        {
                          type: 'INVENTORY_RECALC_SHOP_MIRRORS',
                          shopId: row.original.shopId,
                          operator: '渠道库存运营',
                        },
                        '失败镜像已重算并重推成功',
                      );
                    }
                  },
                },
              ]}
            />
          ) : (
            <span className="inline-flex items-center gap-1 text-xs text-[#4E5969]">
              <CheckCircle2 className="size-3.5 text-[#1664FF]" />
              正常
            </span>
          ),
      },
    ],
    [dispatchAndNotify],
  );

  const mirrorFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: omsState.master.shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'salesProductSkuCode',
        label: '销售SKU',
        type: 'select',
        options: omsState.product.salesProducts.map((sp) => ({
          label: `${sp.skuCode} · ${sp.name}`,
          value: sp.skuCode,
        })),
      },
    ],
    [omsState.master.shops, omsState.product.salesProducts],
  );

  const failedMirrorCount = enrichedMirrors.filter((m) => m.syncStatus === 'FAILED').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="渠道库存与平台同步监控"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRatioDialogOpen(true)}>
              <Sliders className="size-3.5 text-[#1664FF]" />
              调整渠道比例 (100%)
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setManualPublishedMap({});
                dispatchAndNotify(
                  { type: 'INVENTORY_RECALC_SHOP_MIRRORS', operator: '渠道库存运营' },
                  '全店库存镜像已实时重算并同步',
                );
              }}
            >
              <RefreshCw className="size-3.5" />
              全店一键重算镜像
            </Button>
          </>
        }
      />

      {/* 阶梯防超卖公式透视条 */}
      <Card padding="sm" className="border-[#E5E8EF] bg-[#F7F9FC]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900">
              <Calculator className="size-3.5 text-[#1664FF]" />
              <span>当前生效阶梯防超卖公式（策略 STR-INV-001）</span>
              <StatusPill tone="success" size="sm">
                高水位 ≥{syncConfig.highWatermarkQty} · λ={syncConfig.highLadderFactor.toFixed(1)}
              </StatusPill>
              <StatusPill tone="warning" size="sm">
                中水位 {syncConfig.midWatermarkQty}~{syncConfig.highWatermarkQty - 1} · λ={syncConfig.midLadderFactor.toFixed(1)}
              </StatusPill>
              <StatusPill tone="danger" size="sm">
                低水位 &lt;{syncConfig.midWatermarkQty} ·{' '}
                {syncConfig.lowMode === 'PRIMARY_SHOP_ONLY' ? '仅保天猫主店' : `固定限额 ${syncConfig.fixedQuotaQty}`}
              </StatusPill>
            </div>
            <div className="font-mono text-xs text-slate-600">
              publishedQty = max(0, ⌊ P(共享可用 − 仓安全线) × channelRatio × λ(P) ⌋ − 店铺安全库存) + 活动专享锁库
            </div>
          </div>
          {failedMirrorCount > 0 && (
            <StatusPill tone="danger" dot icon={<AlertTriangle />}>
              {failedMirrorCount} 条平台回写限流待重试
            </StatusPill>
          )}
        </div>
      </Card>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="mirrors" icon={<Radio />} badge={enrichedMirrors.length}>
            渠道可售明细与λ公式
          </TabsTrigger>
          <TabsTrigger value="control" icon={<Store />} badge={omsState.master.shops.length}>
            店铺与单品同步管控
          </TabsTrigger>
          <TabsTrigger value="pools" badge={omsState.inventory.activityPools.length}>
            渠道与活动锁库单
          </TabsTrigger>
          <TabsTrigger
            value="logs"
            badge={failedMirrorCount > 0 ? failedMirrorCount : syncLogs.length}
            badgeTone={failedMirrorCount > 0 ? 'danger' : 'neutral'}
          >
            平台同步报文日志
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mirrors">
          <ProTable
            tableId="inventory-channel-mirrors"
            data={filteredMirrors}
            columns={mirrorColumns}
            getRowId={(r) => r.id}
            pinnedLeft={['shop', 'salesSku']}
            pinnedRight={['actions']}
            searchPlaceholder="搜索店铺名称、平台或销售 SKU..."
            searchValue={search}
            onSearchChange={setSearch}
            filterFields={mirrorFilterFields}
            filterValues={filters}
            onFilterChange={setFilters}
            onResetFilters={() => {
              setSearch('');
              setFilters({});
              setMirrorTab('ALL');
            }}
            statusTabs={[
              { key: 'ALL', label: '全部镜像', count: enrichedMirrors.length },
              {
                key: 'FAILED',
                label: '同步失败',
                count: failedMirrorCount,
                tone: 'danger',
              },
              {
                key: 'HIGH',
                label: '高水位 (λ=1.0)',
                count: enrichedMirrors.filter((m) => m.ladderFactor >= 1).length,
                tone: 'success',
              },
              {
                key: 'MID',
                label: '中水位防超卖 (λ=0.5)',
                count: enrichedMirrors.filter((m) => m.ladderFactor > 0 && m.ladderFactor < 1).length,
                tone: 'warning',
              },
              {
                key: 'LOW_ZERO',
                label: '低水位熔断 (λ=0)',
                count: enrichedMirrors.filter((m) => m.ladderFactor === 0).length,
                tone: 'danger',
              },
            ]}
            activeStatusTab={mirrorTab}
            onStatusTabChange={setMirrorTab}
            enableCsvExport
            csvFileName="渠道库存与阶梯镜像明细"
            onRowClick={(r) => setInspectMirror(r)}
          />
        </TabsContent>

        <TabsContent value="control" className="space-y-4">
          {/* 店铺级快速同步卡片栅格 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {omsState.master.shops.map((shop) => {
              const shopMirrors = enrichedMirrors.filter((m) => m.shopId === shop.id);
              const enabledCount = shopMirrors.filter((m) => m.autoSyncEnabled).length;
              const ratio =
                shop.channelType === 'O2O'
                  ? 1
                  : (syncConfig.channelRatios[shop.id] ?? shop.channelRatio);
              return (
                <Card key={shop.id} padding="sm" hoverable>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-slate-900">
                        {shop.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-slate-400">{shop.id}</span>
                        <StatusPill tone="special" size="sm">
                          比例 {formatRatioPercent(ratio, 0)}
                        </StatusPill>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
                    <span className="tabular-nums">
                      自动同步：<strong className="text-slate-800">{enabledCount}</strong>/{shopMirrors.length} SKU
                    </span>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        dispatchAndNotify(
                          {
                            type: 'INVENTORY_RECALC_SHOP_MIRRORS',
                            shopId: shop.id,
                            operator: '渠道库存运营',
                          },
                          `已重算并推送 ${shop.name} 全部库存镜像`,
                        )
                      }
                    >
                      <RefreshCw className="size-3" />
                      重算本店
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          <ProTable
            tableId="inventory-channel-control"
            data={enrichedMirrors}
            columns={controlColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索店铺或单品 SKU 切换同步开关..."
            enableCsvExport
            csvFileName="店铺单品库存同步开关"
          />
        </TabsContent>

        <TabsContent value="pools">
          <ProTable
            tableId="inventory-channel-pools"
            data={omsState.inventory.activityPools}
            columns={poolColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索活动池名称、店铺或物料编码..."
            enableCsvExport
            csvFileName="渠道活动锁库池"
          />
        </TabsContent>

        <TabsContent value="logs">
          <ProTable
            tableId="inventory-channel-sync-logs"
            data={syncLogs}
            columns={logColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索报文号、店铺、SKU 或错误信息..."
            enableCsvExport
            csvFileName="渠道库存同步报文日志"
          />
        </TabsContent>
      </Tabs>

      {/* 渠道比例编辑弹窗 */}
      <ChannelRatioEditDialog
        open={ratioDialogOpen}
        onOpenChange={setRatioDialogOpen}
        shops={editableSharedShops}
        onSave={(bpMap) =>
          dispatchAndNotify(
            {
              type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
              ratios: bpMap,
              operator: '渠道库存运营',
            },
            '全渠道共享池比例已保存（100.00%校验通过）',
          )
        }
      />

      {/* 手动发布指定库存弹窗 */}
      <Dialog open={Boolean(publishTarget)} onOpenChange={(o) => !o && setPublishTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>手动发布指定渠道库存</DialogTitle>
            <DialogDescription>
              向目标电商平台立即推送指定可售库存并记录同步报文回执（全店一键重算时恢复策略自动公式值）。
            </DialogDescription>
          </DialogHeader>
          {publishTarget && (
            <DialogBody className="space-y-3">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">目标店铺</span>
                  <span className="font-medium text-slate-900">{publishTarget.shopName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">销售 SKU</span>
                  <span className="font-mono font-semibold text-[#1664FF]">
                    {publishTarget.salesProductSkuCode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">公式计算可售 / 基础池</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatNumber(publishTarget.publishedQty)} / {formatNumber(publishTarget.basePoolAvailableQty)} 件
                  </span>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  本次指定发布库存数（非负整数）
                </label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  mono
                  value={publishQtyInput}
                  onChange={(e) => setPublishQtyInput(e.target.value)}
                  className="text-right tabular-nums"
                  rightSlot={<span className="text-xs text-slate-400">件</span>}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">推送说明</label>
                <Input value={publishNote} onChange={(e) => setPublishNote(e.target.value)} />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPublishTarget(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!Number.isInteger(Number(publishQtyInput)) || Number(publishQtyInput) < 0}
              onClick={handleConfirmManualPublish}
            >
              <Send className="size-3.5" />
              立即推送平台
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 渠道可售公式穿透抽屉 */}
      <DetailDrawer
        open={Boolean(inspectMirror)}
        onOpenChange={(o) => !o && setInspectMirror(null)}
        size="lg"
        title={inspectMirror ? `渠道可售公式穿透 · ${inspectMirror.shopName}` : '公式穿透'}
        docNo={inspectMirror?.salesProductSkuCode}
        subtitle={inspectMirror?.salesProductName}
        status={
          inspectMirror && (
            <StatusPill tone={MIRROR_STATUS_META[inspectMirror.syncStatus].tone} dot>
              {MIRROR_STATUS_META[inspectMirror.syncStatus].label}
            </StatusPill>
          )
        }
      >
        {inspectMirror && formulaBreakdown && (
          <div className="space-y-4">
            <Card padding="sm" className="border-[#BFD5FF] bg-[#EEF4FF]">
              <div className="text-xs font-semibold text-[#1D2129] mb-2">
                实时阶梯防超卖计算过程
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                <div className="rounded-lg bg-white p-2 border border-[#BFD5FF]">
                  <div className="text-[11.5px] text-slate-400">基础共享池 P</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-right text-[#1D2129]">
                    {formatNumber(inspectMirror.basePoolAvailableQty)}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2 border border-[#BFD5FF]">
                  <div className="text-[11.5px] text-slate-400">渠道比例 ratio</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-right text-[#1664FF]">
                    {formatRatioPercent(inspectMirror.channelRatio, 0)}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2 border border-[#BFD5FF]">
                  <div className="text-[11.5px] text-slate-400">阶梯系数 λ</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-right text-[#4E5969]">
                    {inspectMirror.ladderFactor.toFixed(1)}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-2 border border-[#BFD5FF]">
                  <div className="text-[11.5px] text-slate-400">活动锁 / 店安全</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-right text-[#4E5969]">
                    +{inspectMirror.activityLockedQty} / -{inspectMirror.shopSafetyStockQty}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-600 p-2 text-white">
                  <div className="text-[11.5px] text-emerald-100">最终发布镜像</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-right">
                    {formatNumber(inspectMirror.publishedQty)}
                  </div>
                </div>
              </div>
            </Card>

            {/* 子件与绑定逻辑仓可用来源 */}
            <div className="space-y-3">
              {formulaBreakdown.componentPools.map((comp) => (
                <Card key={comp.baseMaterialCode}>
                  <CardContent className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="font-mono font-semibold text-[#1664FF]">
                          {comp.baseMaterialCode}
                        </span>
                        <span className="ml-2 text-slate-600">{comp.materialName}</span>
                        <span className="ml-2 text-slate-400">（每套需 ×{comp.qtyPerSet}）</span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-emerald-700">
                        净可发布池 {formatNumber(comp.sumNet)} → 可成套 {formatNumber(comp.setsPossible)}
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200/70">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/70 bg-slate-50/80 text-[11px] text-slate-500">
                            <th className="px-2.5 py-1.5 text-left">绑定供货逻辑仓</th>
                            <th className="px-2.5 py-1.5 text-right">逻辑仓可用</th>
                            <th className="px-2.5 py-1.5 text-right">仓安全水位</th>
                            <th className="px-2.5 py-1.5 text-right">贡献净可用</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {comp.warehouseRows.map((wr) => (
                            <tr key={wr.lwId}>
                              <td className="px-2.5 py-1.5 text-slate-800">{wr.lwName}</td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                                {formatNumber(wr.avail)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-500">
                                -{formatNumber(wr.safety)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-[#1664FF]">
                                {formatNumber(wr.net)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {formulaBreakdown.activePools.length > 0 && (
              <Card padding="sm">
                <div className="text-xs font-semibold text-slate-800 mb-2">
                  叠加的活动专享锁库池（{formulaBreakdown.activePools.length}）
                </div>
                <div className="space-y-1.5">
                  {formulaBreakdown.activePools.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-lg bg-[#EEF4FF] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#1D2129]">{p.campaignName}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#1664FF]">
                        剩余 +{formatNumber(Math.max(0, p.lockedQty - p.consumedQty))} 件
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {inspectMirror.failReason && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 flex items-center justify-between gap-2">
                <span>上次失败原因：{inspectMirror.failReason}</span>
                <Button
                  size="xs"
                  variant="danger"
                  onClick={() =>
                    dispatchAndNotify(
                      {
                        type: 'INVENTORY_RECALC_SHOP_MIRRORS',
                        shopId: inspectMirror.shopId,
                        operator: '渠道库存运营',
                      },
                      '失败镜像已重推成功',
                    )
                  }
                >
                  立即重推
                </Button>
              </div>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
