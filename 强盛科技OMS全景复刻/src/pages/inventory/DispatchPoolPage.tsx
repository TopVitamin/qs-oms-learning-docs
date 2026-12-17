import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ExternalLink,
  RefreshCw,
  Share2,
  Sliders,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type ProColumnMeta } from '@/components/oms/ProTable';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailDrawer,
  DocLink,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { getActiveInventorySyncAction } from '@/engine/inventoryEngine';
import { formatDateTime, formatNumber, formatRatioPercent } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { ActivityStockPool, DispatchStockPool, InventoryLedger } from '@/types';
import {
  ChannelRatioEditDialog,
  DeltaBadge,
  INVENTORY_EVENT_META,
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

interface EnrichedDispatchPool extends DispatchStockPool {
  materialName: string;
  liveDispatchableQty: number;
  remainingQty: number;
  utilizationPercent: number;
  sourceWarehouseNames: string[];
}

export default function DispatchPoolPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('pools');
  const [ratioDialogOpen, setRatioDialogOpen] = useState(false);
  const [lastRecalcAt, setLastRecalcAt] = useState<string | null>(null);
  const [inspectPool, setInspectPool] = useState<EnrichedDispatchPool | null>(null);

  const syncConfig = useMemo(() => getActiveInventorySyncAction(omsState), [omsState]);

  const lwMap = useMemo(
    () => new Map(omsState.master.logicalWarehouses.map((w) => [w.id, w])),
    [omsState.master.logicalWarehouses],
  );
  const matMap = useMemo(
    () => new Map(omsState.product.baseMaterials.map((m) => [m.code, m])),
    [omsState.product.baseMaterials],
  );
  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  // 实时计算调度库存池最新可调度量
  const enrichedPools = useMemo<EnrichedDispatchPool[]>(
    () =>
      omsState.inventory.dispatchPools.map((pool) => {
        const liveDispatchableQty = pool.sourceLogicalWarehouseIds.reduce((sum, lwId) => {
          const inv = omsState.inventory.logicalInventories.find(
            (li) =>
              li.logicalWarehouseId === lwId &&
              li.baseMaterialCode === pool.baseMaterialCode,
          );
          return sum + (inv?.availableQty ?? 0);
        }, 0);
        const effectiveDispatchable = liveDispatchableQty > 0 ? liveDispatchableQty : pool.dispatchableQty;
        const allocated = Math.min(pool.allocatedQty, effectiveDispatchable);
        const remainingQty = Math.max(0, effectiveDispatchable - allocated);
        const utilizationPercent =
          effectiveDispatchable > 0
            ? Math.round((allocated / effectiveDispatchable) * 1000) / 10
            : 0;
        return {
          ...pool,
          materialName: matMap.get(pool.baseMaterialCode)?.name ?? pool.baseMaterialCode,
          liveDispatchableQty: effectiveDispatchable,
          remainingQty,
          utilizationPercent,
          sourceWarehouseNames: pool.sourceLogicalWarehouseIds.map(
            (id) => lwMap.get(id)?.name ?? id,
          ),
        };
      }),
    [omsState.inventory.dispatchPools, omsState.inventory.logicalInventories, matMap, lwMap],
  );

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

  const dispatchLedgers = useMemo(() => {
    const poolMats = new Set(omsState.inventory.dispatchPools.map((p) => p.baseMaterialCode));
    return omsState.inventory.ledgers.filter(
      (l) =>
        poolMats.has(l.baseMaterialCode) ||
        ['MANUAL_FREEZE', 'FREEZE_RELEASE', 'ORDER_RESERVE', 'RESERVE_RELEASE'].includes(
          l.eventType,
        ),
    );
  }, [omsState.inventory.dispatchPools, omsState.inventory.ledgers]);

  const handleRecalcDispatch = () => {
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_RECALC_SHOP_MIRRORS',
        operator: '调度计划员',
      },
      '调度库存池与全渠道配额分配已实时重算完成',
    );
    if (res.ok) {
      setLastRecalcAt(new Date().toISOString());
    }
  };

  // ==================== 列定义 ====================

  const poolColumns = useMemo<ColumnDef<EnrichedDispatchPool>[]>(
    () => [
      {
        id: 'poolCode',
        accessorKey: 'poolCode',
        header: '调度池编码 / 名称',
        size: 215,
        meta: { headerLabel: '调度池' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.poolCode}
            </div>
            <div className="text-xs font-medium text-slate-900">{row.original.poolName}</div>
          </div>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 190,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-800">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'sources',
        header: '供货逻辑仓构成',
        size: 220,
        meta: {
          headerLabel: '供货逻辑仓',
          csvFormatter: (r) => r.sourceWarehouseNames.join(' + '),
        } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.sourceWarehouseNames.map((name) => (
              <StatusPill key={name} tone="neutral" size="sm">
                {name}
              </StatusPill>
            ))}
          </div>
        ),
      },
      {
        id: 'liveDispatchableQty',
        accessorKey: 'liveDispatchableQty',
        header: '实时可调度量',
        size: 108,
        meta: { numeric: true, headerLabel: '实时可调度量' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1D2129]">
            {formatNumber(row.original.liveDispatchableQty)}
          </span>
        ),
      },
      {
        id: 'allocatedQty',
        accessorKey: 'allocatedQty',
        header: '已分配配额',
        size: 98,
        meta: { numeric: true, headerLabel: '已分配配额' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">
            {formatNumber(row.original.allocatedQty)}
          </span>
        ),
      },
      {
        id: 'remainingQty',
        accessorKey: 'remainingQty',
        header: '余量',
        size: 82,
        meta: { numeric: true, headerLabel: '余量' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => formatNumber(row.original.remainingQty),
      },
      {
        id: 'utilization',
        accessorKey: 'utilizationPercent',
        header: '配额使用率',
        size: 130,
        meta: { numeric: true, headerLabel: '配额使用率' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-2">
            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#1664FF]"
                style={{ width: `${Math.min(100, row.original.utilizationPercent)}%` }}
              />
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-700">
              {row.original.utilizationPercent.toFixed(1)}%
            </span>
          </div>
        ),
      },
      {
        id: 'strategyCode',
        accessorKey: 'strategyCode',
        header: '命中策略',
        size: 120,
        meta: { mono: true, headerLabel: '命中策略' } satisfies ProColumnMeta<EnrichedDispatchPool>,
        cell: ({ row }) => {
          const rule = omsState.strategies.find((r) => r.code === row.original.strategyCode);
          return rule ? (
            <DocLink
              docNo={rule.code}
              docType="STRATEGY_RULE"
              docId={rule.id}
              size="xs"
              onOpen={(ref) => openDocDrawer(ref)}
            />
          ) : (
            <span className="font-mono text-xs text-slate-600">{row.original.strategyCode}</span>
          );
        },
      },
    ],
    [omsState.strategies],
  );

  const lockColumns = useMemo<ColumnDef<ActivityStockPool>[]>(
    () => [
      {
        id: 'id',
        accessorKey: 'id',
        header: '锁库单号',
        size: 110,
        meta: { mono: true, headerLabel: '锁库单号' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'campaignName',
        accessorKey: 'campaignName',
        header: '配额锁库用途',
        size: 240,
        meta: { headerLabel: '配额锁库用途' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '归属渠道',
        size: 170,
        meta: { headerLabel: '归属渠道' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => shopMap.get(row.original.shopId)?.name ?? row.original.shopId,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 126,
        meta: { mono: true, headerLabel: '基础物料' } satisfies ProColumnMeta<ActivityStockPool>,
      },
      {
        id: 'lockedQty',
        accessorKey: 'lockedQty',
        header: '配额总量',
        size: 88,
        meta: { numeric: true, headerLabel: '配额总量' } satisfies ProColumnMeta<ActivityStockPool>,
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
        id: 'endAt',
        accessorKey: 'endAt',
        header: '到期自动释放',
        size: 145,
        meta: { mono: true, headerLabel: '到期时间' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) => formatDateTime(row.original.endAt),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '状态',
        size: 110,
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
        size: 112,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<ActivityStockPool>,
        cell: ({ row }) =>
          row.original.status === 'ACTIVE' ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'release',
                  label: '释放锁库',
                  tone: 'secondary',
                  onClick: () =>
                    dispatchAndNotify(
                      {
                        type: 'INVENTORY_RELEASE_FREEZE',
                        poolId: row.original.id,
                        operator: '调度计划员',
                      },
                      '配额锁库余量已释放',
                    ),
                },
              ]}
            />
          ) : (
            <span className="text-xs text-[#86909C]">已释放</span>
          ),
      },
    ],
    [shopMap, dispatchAndNotify],
  );

  const ledgerColumns = useMemo<ColumnDef<InventoryLedger>[]>(
    () => [
      {
        id: 'ledgerNo',
        accessorKey: 'ledgerNo',
        header: '调度流水号',
        size: 155,
        meta: { mono: true, headerLabel: '调度流水号' } satisfies ProColumnMeta<InventoryLedger>,
      },
      {
        id: 'eventType',
        accessorKey: 'eventType',
        header: '调度异动类型',
        size: 132,
        meta: { headerLabel: '异动类型' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => {
          const m = INVENTORY_EVENT_META[row.original.eventType];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'logicalWarehouseId',
        accessorKey: 'logicalWarehouseId',
        header: '逻辑仓',
        size: 185,
        meta: { headerLabel: '逻辑仓' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => lwMap.get(row.original.logicalWarehouseId)?.name ?? row.original.logicalWarehouseId,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 128,
        meta: { mono: true, headerLabel: '基础物料' } satisfies ProColumnMeta<InventoryLedger>,
      },
      {
        id: 'deltaReserved',
        accessorKey: 'deltaReserved',
        header: '预占Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '预占Δ' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaReserved} />,
      },
      {
        id: 'deltaFrozen',
        accessorKey: 'deltaFrozen',
        header: '冻结Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '冻结Δ' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaFrozen} />,
      },
      {
        id: 'afterAvailable',
        accessorKey: 'afterAvailable',
        header: '结余可调度',
        size: 96,
        meta: { numeric: true, headerLabel: '结余可调度' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <span className="tabular-nums text-[#1D2129]">{formatNumber(row.original.afterAvailable)}</span>,
      },
      {
        id: 'refDoc',
        header: '关联单据',
        size: 158,
        meta: { headerLabel: '关联单据', csvFormatter: (r) => r.refDoc.docNo } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.refDoc.docNo}
            docRef={row.original.refDoc}
            size="xs"
            onOpen={(ref) => openDocDrawer(ref)}
          />
        ),
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '时间',
        size: 145,
        meta: { mono: true, headerLabel: '时间' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
    ],
    [lwMap],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="调度库存与配额分配"
        meta={
          lastRecalcAt ? (
            <span className="font-mono text-[#1664FF]">
              最近一键调度重算：{formatDateTime(lastRecalcAt, true)}
            </span>
          ) : undefined
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRatioDialogOpen(true)}>
              <Sliders className="size-3.5 text-[#1664FF]" />
              调整配额比例
            </Button>
            <Button variant="primary" size="sm" onClick={handleRecalcDispatch}>
              <RefreshCw className="size-3.5" />
              一键触发调度重算
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="pools" icon={<Share2 />} badge={enrichedPools.length}>
            调度库存池
          </TabsTrigger>
          <TabsTrigger value="strategy" icon={<Sliders />} badge={editableSharedShops.length}>
            分配策略管理
          </TabsTrigger>
          <TabsTrigger value="locks" badge={omsState.inventory.activityPools.length}>
            配额锁库单
          </TabsTrigger>
          <TabsTrigger value="ledgers" badge={dispatchLedgers.length}>
            调度流水
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pools">
          <ProTable
            tableId="inventory-dispatch-pools"
            data={enrichedPools}
            columns={poolColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索调度池编码、名称或物料 SKU..."
            enableCsvExport
            csvFileName="调度库存池"
            onRowClick={(row) => setInspectPool(row)}
          />
        </TabsContent>

        <TabsContent value="strategy" className="space-y-4">
          <Card>
            <CardHeader
              bordered
              title="全渠道共享池配额比例矩阵（100.00% 强制守恒）"
              description="当前规则来源：STR-INV-001（五层一盘货阶梯防超卖与全渠道比例同步策略）"
              extra={
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => navigate('/strategy/inventory-allocation')}
                  >
                    <ExternalLink className="size-3" />
                    打开策略编排器 (#31)
                  </Button>
                  <Button size="xs" variant="primary" onClick={() => setRatioDialogOpen(true)}>
                    <Sliders className="size-3" />
                    编辑比例
                  </Button>
                </>
              }
            />
            <CardContent className="pt-3.5">
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                      <th className="px-3.5 py-2 text-left">渠道店铺</th>
                      <th className="px-3.5 py-2 text-left">平台</th>
                      <th className="px-3.5 py-2 text-left">分配占比可视化</th>
                      <th className="px-3.5 py-2 text-right">分配比例</th>
                      <th className="px-3.5 py-2 text-right">万分比基点</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editableSharedShops.map((shop) => (
                      <tr key={shop.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-medium text-slate-900">
                          {shop.name}
                          <span className="ml-2 font-mono text-[11px] text-slate-400">
                            {shop.id}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <StatusPill tone="neutral" size="sm">
                            {PLATFORM_LABEL[shop.platform] ?? shop.platform}
                          </StatusPill>
                        </td>
                        <td className="px-3.5 py-2.5 w-64">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#1664FF]"
                              style={{ width: `${shop.ratioPercent}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#1664FF]">
                          {shop.ratioPercent.toFixed(2)}%
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {Math.round(shop.ratioPercent * 100)} bp
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="locks">
          <ProTable
            tableId="inventory-dispatch-locks"
            data={omsState.inventory.activityPools}
            columns={lockColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索配额锁库单、活动名或物料..."
            enableCsvExport
            csvFileName="配额锁库单"
          />
        </TabsContent>

        <TabsContent value="ledgers">
          <ProTable
            tableId="inventory-dispatch-ledgers"
            data={dispatchLedgers}
            columns={ledgerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索调度流水号、逻辑仓或关联单号..."
            enableCsvExport
            csvFileName="调度库存流水"
          />
        </TabsContent>
      </Tabs>

      <ChannelRatioEditDialog
        open={ratioDialogOpen}
        onOpenChange={setRatioDialogOpen}
        shops={editableSharedShops}
        onSave={(bpMap) =>
          dispatchAndNotify(
            {
              type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
              ratios: bpMap,
              operator: '调度计划员',
            },
            '全渠道分配配额比例已更新并触发镜像重算',
          )
        }
      />

      {/* 调度池构成抽屉 */}
      <DetailDrawer
        open={Boolean(inspectPool)}
        onOpenChange={(o) => !o && setInspectPool(null)}
        size="md"
        title={inspectPool ? inspectPool.poolName : '调度库存池详情'}
        docNo={inspectPool?.poolCode}
        subtitle={inspectPool ? `主物料：${inspectPool.baseMaterialCode} · ${inspectPool.materialName}` : undefined}
      >
        {inspectPool && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">实时可调度量</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-emerald-700">
                  {formatNumber(inspectPool.liveDispatchableQty)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">已分配配额</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-sky-700">
                  {formatNumber(inspectPool.allocatedQty)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">剩余可调余量</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatNumber(inspectPool.remainingQty)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
                供货逻辑仓实时库存明细
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/70 bg-slate-50/50 text-[11px] text-slate-500">
                    <th className="px-3 py-2 text-left">逻辑仓</th>
                    <th className="px-3 py-2 text-right">实物</th>
                    <th className="px-3 py-2 text-right">可用</th>
                    <th className="px-3 py-2 text-right">预占</th>
                    <th className="px-3 py-2 text-right">冻结</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectPool.sourceLogicalWarehouseIds.map((lwId) => {
                    const inv = omsState.inventory.logicalInventories.find(
                      (li) =>
                        li.logicalWarehouseId === lwId &&
                        li.baseMaterialCode === inspectPool.baseMaterialCode,
                    );
                    return (
                      <tr key={lwId}>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {lwMap.get(lwId)?.name ?? lwId}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(inv?.onHandQty ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#1D2129]">
                          {formatNumber(inv?.availableQty ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                          {formatNumber(inv?.reservedQty ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                          {formatNumber(inv?.frozenQty ?? 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
                渠道按比例预计可分预览
              </div>
              <div className="divide-y divide-slate-100">
                {editableSharedShops.map((shop) => {
                  const estQty = Math.floor((inspectPool.liveDispatchableQty * shop.ratioPercent) / 100);
                  return (
                    <div key={shop.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                      <span className="text-slate-700">{shop.name}</span>
                      <span className="font-mono tabular-nums text-slate-900">
                        <span className="mr-2 text-slate-400">{formatRatioPercent(shop.ratioPercent / 100, 0)}</span>
                        <strong>{formatNumber(estQty)} 件</strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
