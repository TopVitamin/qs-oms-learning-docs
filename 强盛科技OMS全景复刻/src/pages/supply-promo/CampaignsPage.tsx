import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  ShoppingBag,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type StatusTabItem } from '@/components/oms';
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
  Input,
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
import { formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { PromotionCampaign } from '@/types';
import {
  AuditLogList,
  CAMPAIGN_STATUS_META,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  MeterBar,
  mutateSupplyPromoStore,
  useSupplyPromoDispatch,
} from './supplyPromoUtils';

interface CampaignConsumptionRow {
  id: string;
  campaignId: string;
  campaignCode: string;
  campaignName: string;
  orderId: string;
  orderNo: string;
  shopName: string;
  baseMaterialCode: string;
  materialName: string;
  qty: number;
  consumedAt: string;
}

export default function CampaignsPage() {
  const campaigns = useOmsStore((s) => s.supplyPromo.campaigns);
  const activityPools = useOmsStore((s) => s.inventory.activityPools);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const shops = useOmsStore((s) => s.master.shops);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);

  const dispatchAction = useSupplyPromoDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'campaigns' | 'consumption'>('campaigns');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');

  // Tab2 消耗明细筛选
  const [consSearch, setConsSearch] = useState('');
  const [consCampaignFilter, setConsCampaignFilter] = useState('ALL');

  // 详情抽屉
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('overview');

  // 新增活动弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newShopId, setNewShopId] = useState('SHOP-TM-01');
  const [newStartAt, setNewStartAt] = useState('2026-12-18');
  const [newEndAt, setNewEndAt] = useState('2026-12-31');

  // 追加活动锁库弹窗
  const [lockCampaignId, setLockCampaignId] = useState<string | null>(null);
  const [lockLwId, setLockLwId] = useState('LW-EC-SH-PROMO');
  const [lockMaterialCode, setLockMaterialCode] = useState('QS-GAN-140W');
  const [lockShopId, setLockShopId] = useState('SHOP-TM-01');
  const [lockQty, setLockQty] = useState(5);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((lw) => [lw.id, lw])),
    [logicalWarehouses],
  );
  const orderMap = useMemo(
    () => new Map(salesOrders.map((o) => [o.id, o])),
    [salesOrders],
  );

  // 实时计算每个活动的锁库/已耗/剩余冻结（结合关联 activityPools 实时状态）
  const campaignStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { locked: number; consumed: number; activeRemain: number; poolCount: number; pct: number }
    >();
    for (const c of campaigns) {
      const pools = activityPools.filter(
        (p) => c.relatedPoolIds.includes(p.id) || p.campaignId === c.id,
      );
      const locked =
        pools.length > 0
          ? pools.reduce((s, p) => s + p.lockedQty, 0)
          : c.totalLockedQty;
      const consumed =
        pools.length > 0
          ? pools.reduce((s, p) => s + p.consumedQty, 0)
          : c.consumedQty;
      const activeRemain = pools
        .filter((p) => p.status === 'ACTIVE')
        .reduce((s, p) => s + Math.max(0, p.lockedQty - p.consumedQty), 0);
      const pct = locked > 0 ? Math.min(100, Math.round((consumed / locked) * 100)) : 0;
      map.set(c.id, { locked, consumed, activeRemain, poolCount: pools.length, pct });
    }
    return map;
  }, [campaigns, activityPools]);

  // Tab2 活动消耗明细聚合
  const consumptionRows = useMemo<CampaignConsumptionRow[]>(() => {
    const rows: CampaignConsumptionRow[] = [];
    for (const c of campaigns) {
      c.consumptionRecords.forEach((rec, idx) => {
        const ord = orderMap.get(rec.orderId);
        const shop = ord ? shopMap.get(ord.shopId) : shopMap.get(c.shopIds[0] ?? '');
        rows.push({
          id: `${c.id}-${rec.orderId}-${idx}`,
          campaignId: c.id,
          campaignCode: c.code,
          campaignName: c.name,
          orderId: rec.orderId,
          orderNo: rec.orderNo,
          shopName: shop?.name ?? '-',
          baseMaterialCode: rec.baseMaterialCode,
          materialName: materialMap.get(rec.baseMaterialCode)?.name ?? rec.baseMaterialCode,
          qty: rec.qty,
          consumedAt: rec.consumedAt,
        });
      });
    }
    return rows.sort((a, b) => b.consumedAt.localeCompare(a.consumedAt));
  }, [campaigns, materialMap, orderMap, shopMap]);

  // 可供活动锁库的非残次逻辑仓
  const lockableLogicalWarehouses = useMemo(
    () => logicalWarehouses.filter((lw) => lw.logicalType !== 'DEFECTIVE'),
    [logicalWarehouses],
  );

  // 当前锁库弹窗所选逻辑仓的实时可用数
  const lockSelectedAvail = useMemo(() => {
    const inv = logicalInventories.find(
      (i) => i.logicalWarehouseId === lockLwId && i.baseMaterialCode === lockMaterialCode,
    );
    return inv?.availableQty ?? 0;
  }, [logicalInventories, lockLwId, lockMaterialCode]);

  // 新建活动备案
  const openCreateCampaign = () => {
    setNewCode(`PROMO-202612-${String(campaigns.length + 1).padStart(2, '0')}`);
    setNewName('强盛年终数码礼遇专场');
    setNewShopId('SHOP-TM-01');
    setNewStartAt('2026-12-18');
    setNewEndAt('2026-12-31');
    setCreateOpen(true);
  };

  const handleCreateCampaign = () => {
    if (!newCode.trim() || !newName.trim()) {
      pushToast({ tone: 'error', title: '信息未填完整', description: '请填写活动编码与活动名称' });
      return;
    }
    const newId = `CMP-${String(campaigns.length + 1).padStart(2, '0')}-${Date.now().toString().slice(-3)}`;
    const nextCamp: PromotionCampaign = {
      id: newId,
      code: newCode.trim(),
      name: newName.trim(),
      shopIds: [newShopId],
      startAt: `${newStartAt}T00:00:00+08:00`,
      endAt: `${newEndAt}T23:59:59+08:00`,
      totalLockedQty: 0,
      consumedQty: 0,
      relatedPoolIds: [],
      status: 'ACTIVE',
      consumptionRecords: [],
    };
    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          campaigns: [nextCamp, ...prev.supplyPromo.campaigns],
        },
      }),
      {
        action: 'CAMPAIGN_CREATED',
        summary: `新增促销活动备案「${nextCamp.name}」（${nextCamp.code}）`,
        operator: '大促运营',
      },
    );
    pushToast({
      tone: 'success',
      title: '促销活动已备案上线',
      description: `活动「${nextCamp.name}」已创建，点击「追加锁库」即可为其冻结专属活动库存。`,
    });
    setCreateOpen(false);
    setSelectedCampaignId(newId);
  };

  // 打开追加活动锁库弹窗
  const openAddLockModal = (camp: PromotionCampaign) => {
    setLockCampaignId(camp.id);
    setLockShopId(camp.shopIds[0] ?? 'SHOP-TM-01');
    setLockLwId('LW-EC-SH-PROMO');
    setLockMaterialCode('QS-GAN-140W');
    setLockQty(5);
  };

  // 执行追加锁库：调用核心库存引擎 INVENTORY_MANUAL_FREEZE（严格守恒冻结）并挂载到活动
  const handleConfirmAddLock = () => {
    if (!lockCampaignId) return;
    const camp = campaigns.find((c) => c.id === lockCampaignId);
    if (!camp) return;
    if (lockQty <= 0 || lockQty > lockSelectedAvail) {
      pushToast({
        tone: 'error',
        title: '锁库数量超限',
        description: `所选逻辑仓 ${lockLwId} 物料 ${lockMaterialCode} 当前可用仅 ${lockSelectedAvail} 件`,
      });
      return;
    }

    const beforePoolIds = new Set(useOmsStore.getState().inventory.activityPools.map((p) => p.id));
    const res = dispatchAction(
      {
        type: 'INVENTORY_MANUAL_FREEZE',
        logicalWarehouseId: lockLwId,
        baseMaterialCode: lockMaterialCode,
        qty: lockQty,
        campaignName: `${camp.name}·追加锁库`,
        shopId: lockShopId,
        expireAt: camp.endAt,
        operator: '大促运营',
      },
      { successTitle: '活动库存追加锁定成功' },
    );

    if (res.ok) {
      const afterPools = useOmsStore.getState().inventory.activityPools;
      const createdPool = afterPools.find((p) => !beforePoolIds.has(p.id));
      if (createdPool) {
        mutateSupplyPromoStore(
          (prev) => ({
            inventory: {
              ...prev.inventory,
              activityPools: prev.inventory.activityPools.map((p) =>
                p.id === createdPool.id ? { ...p, campaignId: camp.id } : p,
              ),
            },
            supplyPromo: {
              ...prev.supplyPromo,
              campaigns: prev.supplyPromo.campaigns.map((c) =>
                c.id !== camp.id
                  ? c
                  : {
                      ...c,
                      status: c.status === 'PAUSED' ? 'ACTIVE' : c.status,
                      totalLockedQty: c.totalLockedQty + lockQty,
                      relatedPoolIds: Array.from(new Set([...c.relatedPoolIds, createdPool.id])),
                    },
              ),
            },
          }),
          {
            action: 'CAMPAIGN_APPEND_LOCK_POOL',
            summary: `活动「${camp.name}」追加冻结 ${lockMaterialCode}×${lockQty} 件（关联池 ${createdPool.id}）`,
            operator: '大促运营',
          },
        );
      }
      setLockCampaignId(null);
    }
  };

  // 一键暂停或关闭活动并自动释放所有未耗冻结库存
  const handlePauseOrEndCampaign = (camp: PromotionCampaign, mode: 'PAUSE' | 'END') => {
    const res = dispatchAction(
      { type: 'CAMPAIGN_PAUSE_AND_RELEASE', campaignId: camp.id, operator: '大促运营' },
      { successTitle: mode === 'END' ? '活动已关闭并释放剩余冻结库' : '活动已暂停并释放剩余冻结库' },
    );
    if (res.ok && mode === 'END') {
      mutateSupplyPromoStore(
        (prev) => ({
          supplyPromo: {
            ...prev.supplyPromo,
            campaigns: prev.supplyPromo.campaigns.map((c) =>
              c.id === camp.id ? { ...c, status: 'ENDED' } : c,
            ),
          },
        }),
        {
          action: 'CAMPAIGN_ENDED',
          summary: `关闭大促活动「${camp.name}」，剩余冻结库存已全部回流正品可用池`,
          operator: '大促运营',
        },
      );
    }
  };

  // 恢复已暂停活动
  const handleResumeCampaign = (camp: PromotionCampaign) => {
    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          campaigns: prev.supplyPromo.campaigns.map((c) =>
            c.id === camp.id ? { ...c, status: 'ACTIVE' } : c,
          ),
        },
      }),
      {
        action: 'CAMPAIGN_RESUMED',
        summary: `重新激活促销活动「${camp.name}」，如需专属锁库请追加锁库`,
        operator: '大促运营',
      },
    );
    pushToast({
      tone: 'success',
      title: '活动已恢复为进行中',
      description: `活动「${camp.name}」已重新开启，可点击「追加锁库」重新锁定专享库存。`,
    });
  };

  // 过滤列表
  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (s: PromotionCampaign['status']) => campaigns.filter((c) => c.status === s).length;
    return [
      { key: 'ALL', label: '全部活动', count: campaigns.length },
      { key: 'ACTIVE', label: '进行中', count: cnt('ACTIVE'), tone: 'success' },
      { key: 'PAUSED', label: '已暂停(已释库)', count: cnt('PAUSED'), tone: 'warning' },
      { key: 'SCHEDULED', label: '待开始', count: cnt('SCHEDULED'), tone: 'info' },
      { key: 'ENDED', label: '已结束', count: cnt('ENDED'), tone: 'neutral' },
    ];
  }, [campaigns]);

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusTab !== 'ALL' && c.status !== statusTab) return false;
      if (!q) return true;
      return c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
    });
  }, [campaigns, statusTab, search]);

  const filteredConsumptions = useMemo(() => {
    const q = consSearch.trim().toLowerCase();
    return consumptionRows.filter((r) => {
      if (consCampaignFilter !== 'ALL' && r.campaignId !== consCampaignFilter) return false;
      if (!q) return true;
      return (
        r.orderNo.toLowerCase().includes(q) ||
        r.campaignName.toLowerCase().includes(q) ||
        r.baseMaterialCode.toLowerCase().includes(q)
      );
    });
  }, [consumptionRows, consCampaignFilter, consSearch]);

  // ==================== Tab1 列定义 ====================
  const campaignColumns = useMemo<ColumnDef<PromotionCampaign, unknown>[]>(
    () => [
      {
        id: 'code',
        accessorKey: 'code',
        header: '活动编码 / 名称',
        size: 265,
        meta: { headerLabel: '活动编码与名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.code}
            </div>
            <div className="mt-0.5 text-[13px] font-medium text-slate-900">
              {row.original.name}
            </div>
          </div>
        ),
      },
      {
        id: 'shops',
        header: '参与店铺',
        size: 190,
        meta: { headerLabel: '参与店铺' },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.shopIds.map((sid) => (
              <StatusPill key={sid} tone="info" size="sm">
                {shopMap.get(sid)?.name.replace('强盛', '') ?? sid}
              </StatusPill>
            ))}
          </div>
        ),
      },
      {
        id: 'period',
        header: '活动生效周期',
        size: 175,
        meta: { mono: true, headerLabel: '生效周期' },
        cell: ({ row }) => (
          <div className="font-mono text-[11px] leading-4 tabular-nums text-slate-600">
            <div>起 {formatDateTime(row.original.startAt)}</div>
            <div className="text-slate-400">止 {formatDateTime(row.original.endAt)}</div>
          </div>
        ),
      },
      {
        id: 'progress',
        header: '活动锁库消耗进度',
        size: 215,
        meta: { headerLabel: '锁库消耗进度' },
        cell: ({ row }) => {
          const st = campaignStatsMap.get(row.original.id) ?? {
            locked: row.original.totalLockedQty,
            consumed: row.original.consumedQty,
            activeRemain: 0,
            poolCount: 0,
            pct: 0,
          };
          const barTone = st.pct >= 85 ? 'danger' : st.pct >= 60 ? 'warning' : 'special';
          return (
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                <span>
                  已耗 <strong className="text-slate-900">{formatNumber(st.consumed)}</strong> / 锁{' '}
                  {formatNumber(st.locked)}
                </span>
                <span className="font-semibold text-[#1664FF]">{st.pct}%</span>
              </div>
              <MeterBar percent={st.pct} tone={barTone} />
              <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span>关联池 {st.poolCount} 个</span>
                <span>当前冻结余量 {formatNumber(st.activeRemain)} 件</span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '状态',
        size: 135,
        meta: { headerLabel: '状态' },
        cell: ({ row }) => {
          const m = CAMPAIGN_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '锁库操控',
        size: 245,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const c = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'resume',
                  label: '重启',
                  tone: 'primary',
                  hidden: c.status !== 'PAUSED',
                  onClick: () => handleResumeCampaign(c),
                },
                {
                  key: 'pause',
                  label: '暂停并释库',
                  tone: 'danger',
                  hidden: c.status !== 'ACTIVE',
                  onClick: () => handlePauseOrEndCampaign(c, 'PAUSE'),
                },
                {
                  key: 'add-lock',
                  label: '追加锁库',
                  hidden: c.status === 'ENDED',
                  onClick: () => openAddLockModal(c),
                },
                {
                  key: 'detail',
                  label: '详情',
                  onClick: () => setSelectedCampaignId(c.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [campaignStatsMap, shopMap],
  );

  // ==================== Tab2 消耗明细列定义 ====================
  const consumptionColumns = useMemo<ColumnDef<CampaignConsumptionRow, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联销售订单',
        size: 175,
        meta: { mono: true, headerLabel: '销售订单号' },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
            label="销售订单"
          />
        ),
      },
      {
        id: 'campaignName',
        accessorKey: 'campaignName',
        header: '所属大促活动',
        size: 230,
        meta: { headerLabel: '所属活动' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-800">{row.original.campaignName}</div>
            <div className="font-mono text-[11px] text-slate-400">{row.original.campaignCode}</div>
          </div>
        ),
      },
      {
        id: 'shopName',
        accessorKey: 'shopName',
        header: '成交店铺',
        size: 165,
        meta: { headerLabel: '成交店铺' },
      },
      {
        id: 'material',
        accessorKey: 'baseMaterialCode',
        header: '消耗活动物料',
        size: 225,
        meta: { headerLabel: '消耗物料' },
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'qty',
        accessorKey: 'qty',
        header: '消耗锁库件数',
        size: 120,
        meta: { numeric: true, headerLabel: '消耗件数' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
            -{formatNumber(row.original.qty)} 件
          </span>
        ),
      },
      {
        id: 'consumedAt',
        accessorKey: 'consumedAt',
        header: '核销消耗时间',
        size: 155,
        meta: { mono: true, headerLabel: '消耗时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.consumedAt, true)}
          </span>
        ),
      },
    ],
    [],
  );

  // 选中活动详情
  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) ?? null,
    [campaigns, selectedCampaignId],
  );
  const selectedPools = useMemo(
    () =>
      selectedCampaign
        ? activityPools.filter(
            (p) =>
              selectedCampaign.relatedPoolIds.includes(p.id) || p.campaignId === selectedCampaign.id,
          )
        : [],
    [activityPools, selectedCampaign],
  );
  const selectedLogs = useMemo(
    () =>
      selectedCampaign
        ? auditLogs.filter(
            (l) =>
              l.summary.includes(selectedCampaign.name) ||
              l.summary.includes(selectedCampaign.code),
          )
        : [],
    [auditLogs, selectedCampaign],
  );

  const lockingCampaign = useMemo(
    () => campaigns.find((c) => c.id === lockCampaignId) ?? null,
    [campaigns, lockCampaignId],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="促销活动与活动库存台账"
        actions={
          <Button variant="primary" size="sm" onClick={openCreateCampaign}>
            <Plus />
            新增促销活动备案
          </Button>
        }
      />

      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as typeof mainTab)}>
          <TabsList variant="underline">
            <TabsTrigger value="campaigns" icon={<Sparkles />} badge={campaigns.length}>
              大促活动总览
            </TabsTrigger>
            <TabsTrigger value="consumption" icon={<ShoppingBag />} badge={consumptionRows.length}>
              活动销售消耗明细
            </TabsTrigger>
          </TabsList>

          <TabsContent value="campaigns">
            <ProTable
              tableId="supply-promo-campaigns"
              data={filteredCampaigns}
              columns={campaignColumns}
              getRowId={(r) => r.id}
              statusTabs={statusTabs}
              activeStatusTab={statusTab}
              onStatusTabChange={setStatusTab}
              searchPlaceholder="搜索活动编码、名称..."
              searchValue={search}
              onSearchChange={setSearch}
              pinnedLeft={['code']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_大促活动与锁库总览"
              onRowClick={(c) => {
                setSelectedCampaignId(c.id);
                setDrawerTab('overview');
              }}
            />
          </TabsContent>

          <TabsContent value="consumption" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-600">
              <span>所有关联订单消耗流水支持一键点击单号压栈联查 7 节点全链路 OrderJourney。</span>
              <div className="w-60 shrink-0">
                <Select value={consCampaignFilter} onValueChange={setConsCampaignFilter}>
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="按活动筛选" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">不限大促活动</SelectItem>
                    {campaigns.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <ProTable
              tableId="supply-promo-campaign-consumption"
              data={filteredConsumptions}
              columns={consumptionColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索订单号、活动名或消耗物料编码..."
              searchValue={consSearch}
              onSearchChange={setConsSearch}
              csvFileName="强盛科技_活动销售消耗明细"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 活动详情抽屉 */}
      <DetailDrawer
        open={Boolean(selectedCampaign)}
        onOpenChange={(open) => {
          if (!open) setSelectedCampaignId(null);
        }}
        size="lg"
        title={selectedCampaign?.name ?? '促销活动详情'}
        docNo={selectedCampaign?.code}
        status={
          selectedCampaign ? (
            <StatusPill tone={CAMPAIGN_STATUS_META[selectedCampaign.status].tone} dot size="sm">
              {CAMPAIGN_STATUS_META[selectedCampaign.status].label}
            </StatusPill>
          ) : undefined
        }
      >
        {selectedCampaign && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <span className="mr-1 text-xs font-medium text-slate-500">活动库存操控：</span>
              {selectedCampaign.status !== 'ENDED' && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => openAddLockModal(selectedCampaign)}
                >
                  <Lock />
                  追加冻结活动锁库
                </Button>
              )}
              {selectedCampaign.status === 'ACTIVE' && (
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => handlePauseOrEndCampaign(selectedCampaign, 'PAUSE')}
                  >
                    <PauseCircle />
                    一键暂停并释放未耗锁库
                  </Button>
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={() => handlePauseOrEndCampaign(selectedCampaign, 'END')}
                  >
                    提前关闭活动并释库
                  </Button>
                </>
              )}
              {selectedCampaign.status === 'PAUSED' && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => handleResumeCampaign(selectedCampaign)}
                >
                  <PlayCircle />
                  重新激活活动
                </Button>
              )}
            </div>

            <Tabs value={drawerTab} onValueChange={setDrawerTab}>
              <TabsList variant="underline">
                <TabsTrigger value="overview">活动进度与概况</TabsTrigger>
                <TabsTrigger value="pools" badge={selectedPools.length}>
                  关联活动锁库池
                </TabsTrigger>
                <TabsTrigger value="orders" badge={selectedCampaign.consumptionRecords.length}>
                  消耗订单明细
                </TabsTrigger>
                <TabsTrigger value="logs" badge={selectedLogs.length}>
                  操作日志
                </TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-3.5">
                {(() => {
                  const st = campaignStatsMap.get(selectedCampaign.id) ?? {
                    locked: selectedCampaign.totalLockedQty,
                    consumed: selectedCampaign.consumedQty,
                    activeRemain: 0,
                    poolCount: 0,
                    pct: 0,
                  };
                  return (
                    <DrawerSection title="活动库存实时进度">
                      <div className="grid grid-cols-3 gap-3 mb-3">
                        <div className="rounded-lg bg-slate-50 p-3">
                          <div className="text-[11px] text-slate-400">总锁定件数</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {formatNumber(st.locked)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-emerald-50/60 p-3">
                          <div className="text-[11px] text-emerald-600">已核销消耗</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700">
                            {formatNumber(st.consumed)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#EEF4FF] p-3">
                          <div className="text-[11px] text-[#1664FF]">当前冻结余量</div>
                          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1664FF]">
                            {formatNumber(st.activeRemain)}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">活动库存核销进度</span>
                          <span className="font-mono font-semibold tabular-nums text-[#1664FF]">
                            {st.pct}%
                          </span>
                        </div>
                        <MeterBar percent={st.pct} tone="special" className="h-2" />
                      </div>
                    </DrawerSection>
                  );
                })()}

                <DrawerSection title="活动基础配置">
                  <DrawerKvGrid
                    cols={2}
                    items={[
                      { label: '活动编码', value: selectedCampaign.code, mono: true },
                      { label: '活动名称', value: selectedCampaign.name },
                      { label: '开始时间', value: formatDateTime(selectedCampaign.startAt), mono: true },
                      { label: '结束时间', value: formatDateTime(selectedCampaign.endAt), mono: true },
                      {
                        label: '参与渠道店铺',
                        value: selectedCampaign.shopIds
                          .map((sid) => shopMap.get(sid)?.name ?? sid)
                          .join('、'),
                      },
                      { label: '关联锁库池数', value: `${selectedPools.length} 个`, mono: true },
                    ]}
                  />
                </DrawerSection>
              </TabsContent>

              <TabsContent value="pools" className="space-y-2.5">
                {selectedPools.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    暂未关联活动锁库池，点击上方「追加冻结活动锁库」即可创建。
                  </p>
                ) : (
                  selectedPools.map((pool) => {
                    const remain = Math.max(0, pool.lockedQty - pool.consumedQty);
                    const pct =
                      pool.lockedQty > 0 ? Math.round((pool.consumedQty / pool.lockedQty) * 100) : 0;
                    return (
                      <div
                        key={pool.id}
                        className="rounded-xl border border-slate-200/80 p-3.5 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-900">{pool.id}</span>
                            <span className="font-medium text-slate-700">{pool.campaignName}</span>
                            <StatusPill
                              tone={pool.status === 'ACTIVE' ? 'success' : 'neutral'}
                              dot
                              size="sm"
                            >
                              {pool.status === 'ACTIVE' ? '冻结生效中' : '已释放'}
                            </StatusPill>
                          </div>
                          {pool.status === 'ACTIVE' && (
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() =>
                                dispatchAction(
                                  {
                                    type: 'INVENTORY_RELEASE_FREEZE',
                                    poolId: pool.id,
                                    operator: '大促运营',
                                  },
                                  { successTitle: '单池剩余冻结已释放' },
                                )
                              }
                            >
                              <Unlock />
                              释放剩余 {remain} 件
                            </Button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-4 text-[11px] text-slate-500">
                          <span>
                            物料：<strong className="font-mono text-slate-800">{pool.baseMaterialCode}</strong>
                          </span>
                          <span>
                            逻辑仓：<strong className="font-mono">{pool.logicalWarehouseId}</strong> (
                            {lwMap.get(pool.logicalWarehouseId)?.name ?? '-'})
                          </span>
                          <span>
                            归属店铺：{shopMap.get(pool.shopId)?.name ?? pool.shopId}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between font-mono text-[11px] tabular-nums">
                            <span>
                              已耗 {pool.consumedQty} / 锁定 {pool.lockedQty} 件
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <MeterBar percent={pct} tone={pool.status === 'ACTIVE' ? 'info' : 'success'} />
                        </div>
                      </div>
                    );
                  })
                )}
              </TabsContent>

              <TabsContent value="orders" className="space-y-2">
                {selectedCampaign.consumptionRecords.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">暂无活动销售消耗记录。</p>
                ) : (
                  selectedCampaign.consumptionRecords.map((rec, idx) => (
                    <div
                      key={`${rec.orderId}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <DocLink
                          docNo={rec.orderNo}
                          docType="SALES_ORDER"
                          docId={rec.orderId}
                        />
                        <span className="font-mono text-slate-700">{rec.baseMaterialCode}</span>
                        <span className="text-slate-500">
                          {materialMap.get(rec.baseMaterialCode)?.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="font-semibold text-[#1664FF]">-{rec.qty} 件</span>
                        <span className="text-[11px] text-slate-400">
                          {formatDateTime(rec.consumedAt)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </TabsContent>

              <TabsContent value="logs">
                <AuditLogList logs={selectedLogs} />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DetailDrawer>

      {/* 新增活动弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>新增大促活动备案</DialogTitle>
            <DialogDescription>
              创建大促活动主档后，可随时按 SKU 与逻辑仓追加锁定活动专属库存池。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <FormField label="活动编码" required>
              <Input mono value={newCode} onChange={(e) => setNewCode(e.target.value)} />
            </FormField>
            <FormField label="活动名称" required>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} />
            </FormField>
            <FormField label="主参与店铺" required>
              <Select value={newShopId} onValueChange={setNewShopId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {shops.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="开始日期" required>
                <Input type="date" mono value={newStartAt} onChange={(e) => setNewStartAt(e.target.value)} />
              </FormField>
              <FormField label="结束日期" required>
                <Input type="date" mono value={newEndAt} onChange={(e) => setNewEndAt(e.target.value)} />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateCampaign}>
              确认备案上线
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 追加活动锁库弹窗 */}
      <Dialog
        open={Boolean(lockingCampaign)}
        onOpenChange={(open) => {
          if (!open) setLockCampaignId(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>追加活动冻结锁库 · {lockingCampaign?.name}</DialogTitle>
            <DialogDescription>
              将调用五层库存守恒引擎（INVENTORY_MANUAL_FREEZE）真实冻结逻辑仓可用库存、生成专享活动池并同步刷新店铺镜像。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FormField label="归属活动店铺" required>
              <Select value={lockShopId} onValueChange={setLockShopId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {shops.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="锁库来源逻辑仓" required hint="推荐优先从大促备货仓 (PROMO_RESERVE) 或正品供货仓锁定">
              <Select value={lockLwId} onValueChange={setLockLwId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {lockableLogicalWarehouses.map((lw) => (
                    <SelectItem key={lw.id} value={lw.id}>
                      {lw.name} ({lw.id})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label="锁库基础物料"
                required
                hint={`该逻辑仓实时可用：${formatNumber(lockSelectedAvail)} 件`}
              >
                <Select value={lockMaterialCode} onValueChange={setLockMaterialCode}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {baseMaterials
                      .filter((m) => m.materialType !== 'VIRTUAL_CARD')
                      .map((m) => (
                        <SelectItem key={m.code} value={m.code}>
                          {m.code} · {m.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField
                label="追加冻结数量"
                required
                error={
                  lockQty > lockSelectedAvail
                    ? `超出该逻辑仓当前可用库存 (${lockSelectedAvail})`
                    : undefined
                }
              >
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, lockSelectedAvail)}
                  mono
                  value={lockQty}
                  onChange={(e) => setLockQty(Math.max(1, Number(e.target.value) || 0))}
                />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setLockCampaignId(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={lockQty <= 0 || lockQty > lockSelectedAvail}
              onClick={handleConfirmAddLock}
            >
              <Lock />
              确认冻结 {lockQty} 件
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
