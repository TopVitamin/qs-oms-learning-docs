import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Lock,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type ProColumnMeta } from '@/components/oms/ProTable';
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
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { StockDocument } from '@/types';
import {
  POOL_STATUS_META,
  STOCK_DOC_STATUS_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface LocalDraftReservation {
  id: string;
  draftNo: string;
  mode: 'ACTIVITY_POOL' | 'MANUAL_FREEZE';
  logicalWarehouseId: string;
  baseMaterialCode: string;
  qty: number;
  shopId?: string;
  campaignName: string;
  expireAt: string;
  createdAt: string;
}

interface UnifiedReservationRow {
  rowId: string;
  kind: 'DRAFT' | 'ACTIVITY_POOL' | 'MANUAL_DOC';
  docNo: string;
  docId: string;
  title: string;
  shopName: string;
  logicalWarehouseId: string;
  logicalWarehouseName: string;
  baseMaterialCode: string;
  materialName: string;
  lockedQty: number;
  consumedQty: number;
  remainingQty: number;
  expireAt: string;
  status: 'DRAFT' | 'ACTIVE' | 'RELEASED';
  statusLabel: string;
  statusTone: 'warning' | 'special' | 'success' | 'neutral' | 'info';
  createdAt: string;
  draftRef?: LocalDraftReservation;
}

export default function ReservationsPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('manual-promo');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');

  // 本地待审草稿队列（支持「先建草稿 → 再点审核生效」实增 frozenQty 扣 availableQty）
  const [drafts, setDrafts] = useState<LocalDraftReservation[]>([]);

  // 新建预占弹窗状态
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'ACTIVITY_POOL' | 'MANUAL_FREEZE'>('ACTIVITY_POOL');
  const [targetLwId, setTargetLwId] = useState('LW-EC-SH-GOOD');
  const [targetMatCode, setTargetMatCode] = useState('QS-GAN-140W');
  const [targetShopId, setTargetShopId] = useState('SHOP-TM-01');
  const [lockQtyInput, setLockQtyInput] = useState('10');
  const [campaignNameInput, setCampaignNameInput] = useState('年货节直播专享锁库预占');
  const [expireDateInput, setExpireDateInput] = useState('2026-12-28');

  // 新建批次扣留弹窗
  const [detainOpen, setDetainOpen] = useState(false);
  const [detainBatchId, setDetainBatchId] = useState('BAT-002');
  const [detainQtyInput, setDetainQtyInput] = useState('2');
  const [detainReasonInput, setDetainReasonInput] = useState('3C安全抽检临时质量扣留');

  // 预占对比抽屉
  const [inspectRow, setInspectRow] = useState<UnifiedReservationRow | null>(null);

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

  // 可供预占的非残次逻辑仓列表
  const sellableLogicalWarehouses = useMemo(
    () => omsState.master.logicalWarehouses.filter((w) => w.logicalType !== 'DEFECTIVE'),
    [omsState.master.logicalWarehouses],
  );

  // 当前所选仓+料的可用库存上限
  const selectedCurrentInv = useMemo(
    () =>
      omsState.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === targetLwId && li.baseMaterialCode === targetMatCode,
      ),
    [omsState.inventory.logicalInventories, targetLwId, targetMatCode],
  );

  // 聚合 Tab1 预占单 + 活动锁库池 + 待审草稿
  const unifiedRows = useMemo<UnifiedReservationRow[]>(() => {
    const draftRows: UnifiedReservationRow[] = drafts.map((d) => ({
      rowId: `draft-${d.id}`,
      kind: 'DRAFT',
      docNo: d.draftNo,
      docId: d.id,
      title: d.campaignName,
      shopName: d.shopId ? (shopMap.get(d.shopId)?.name ?? d.shopId) : '仓内人工预占',
      logicalWarehouseId: d.logicalWarehouseId,
      logicalWarehouseName: lwMap.get(d.logicalWarehouseId)?.name ?? d.logicalWarehouseId,
      baseMaterialCode: d.baseMaterialCode,
      materialName: matMap.get(d.baseMaterialCode)?.name ?? d.baseMaterialCode,
      lockedQty: d.qty,
      consumedQty: 0,
      remainingQty: d.qty,
      expireAt: d.expireAt,
      status: 'DRAFT',
      statusLabel: '待审核生效',
      statusTone: 'warning',
      createdAt: d.createdAt,
      draftRef: d,
    }));

    const poolRows: UnifiedReservationRow[] = omsState.inventory.activityPools.map((p) => {
      const m = POOL_STATUS_META[p.status];
      return {
        rowId: `pool-${p.id}`,
        kind: 'ACTIVITY_POOL',
        docNo: p.id,
        docId: p.id,
        title: p.campaignName,
        shopName: shopMap.get(p.shopId)?.name ?? p.shopId,
        logicalWarehouseId: p.logicalWarehouseId,
        logicalWarehouseName: lwMap.get(p.logicalWarehouseId)?.name ?? p.logicalWarehouseId,
        baseMaterialCode: p.baseMaterialCode,
        materialName: matMap.get(p.baseMaterialCode)?.name ?? p.baseMaterialCode,
        lockedQty: p.lockedQty,
        consumedQty: p.consumedQty,
        remainingQty: Math.max(0, p.lockedQty - p.consumedQty),
        expireAt: p.endAt,
        status: p.status === 'ACTIVE' ? 'ACTIVE' : 'RELEASED',
        statusLabel: m.label,
        statusTone: m.tone === 'danger' ? 'warning' : m.tone,
        createdAt: p.startAt,
      };
    });

    const manualDocRows: UnifiedReservationRow[] = omsState.inventory.stockDocuments
      .filter((d) => d.docType === 'MANUAL_RESERVE')
      .map((d) => {
        const line = d.lines[0];
        const m = STOCK_DOC_STATUS_META[d.status];
        const isActive = d.status === 'APPROVED' || d.status === 'COMPLETED';
        const qty = line?.qty ?? 0;
        return {
          rowId: `doc-${d.id}`,
          kind: 'MANUAL_DOC',
          docNo: d.docNo,
          docId: d.id,
          title: d.reasonText ?? '人工库存预占冻结',
          shopName: '人工/大客户专享预占',
          logicalWarehouseId: d.fromLogicalWarehouseId ?? '',
          logicalWarehouseName:
            (d.fromLogicalWarehouseId && lwMap.get(d.fromLogicalWarehouseId)?.name) ||
            d.physicalWarehouseId,
          baseMaterialCode: line?.baseMaterialCode ?? '-',
          materialName:
            (line && matMap.get(line.baseMaterialCode)?.name) || line?.baseMaterialCode || '-',
          lockedQty: qty,
          consumedQty: 0,
          remainingQty: isActive ? qty : 0,
          expireAt: d.expireAt ?? '-',
          status: isActive ? 'ACTIVE' : 'RELEASED',
          statusLabel: isActive ? '冻结生效中' : m.label,
          statusTone: isActive ? 'info' : 'neutral',
          createdAt: d.createdAt,
        };
      });

    return [...draftRows, ...poolRows, ...manualDocRows];
  }, [drafts, omsState.inventory.activityPools, omsState.inventory.stockDocuments, shopMap, lwMap, matMap]);

  const filteredUnified = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedRows.filter((row) => {
      if (statusTab === 'DRAFT' && row.status !== 'DRAFT') return false;
      if (statusTab === 'ACTIVE' && row.status !== 'ACTIVE') return false;
      if (statusTab === 'ACTIVITY_POOL' && row.kind !== 'ACTIVITY_POOL') return false;
      if (statusTab === 'RELEASED' && row.status !== 'RELEASED') return false;
      if (q) {
        const hay = `${row.docNo} ${row.title} ${row.shopName} ${row.logicalWarehouseName} ${row.baseMaterialCode} ${row.materialName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedRows, statusTab, search]);

  // Tab2 批次库存扣留单
  const batchDetainDocs = useMemo(
    () => omsState.inventory.stockDocuments.filter((d) => d.docType === 'BATCH_DETAIN'),
    [omsState.inventory.stockDocuments],
  );

  const kpiStats = useMemo(() => {
    const totalFrozen = omsState.inventory.logicalInventories.reduce((s, li) => s + li.frozenQty, 0);
    const activePools = omsState.inventory.activityPools.filter((p) => p.status === 'ACTIVE').length;
    const activeManualDocs = omsState.inventory.stockDocuments.filter(
      (d) => d.docType === 'MANUAL_RESERVE' && (d.status === 'APPROVED' || d.status === 'COMPLETED'),
    ).length;
    const activeDetains = batchDetainDocs.filter(
      (d) => d.status === 'APPROVED' || d.status === 'COMPLETED',
    ).length;
    return { totalFrozen, activePools, activeManualDocs, activeDetains };
  }, [omsState.inventory, batchDetainDocs]);

  const handleSaveAsDraft = () => {
    const qty = Number(lockQtyInput);
    if (!Number.isInteger(qty) || qty <= 0) return;
    const seq = String(drafts.length + 1).padStart(3, '0');
    const newDraft: LocalDraftReservation = {
      id: `drf-${Date.now()}`,
      draftNo: `RES-DRAFT-${seq}`,
      mode: createMode,
      logicalWarehouseId: targetLwId,
      baseMaterialCode: targetMatCode,
      qty,
      shopId: createMode === 'ACTIVITY_POOL' ? targetShopId : undefined,
      campaignName: campaignNameInput.trim() || '人工库存预占单',
      expireAt: `${expireDateInput}T23:59:59+08:00`,
      createdAt: new Date().toISOString(),
    };
    setDrafts((prev) => [newDraft, ...prev]);
    setCreateOpen(false);
  };

  const handleCreateAndApproveNow = () => {
    const qty = Number(lockQtyInput);
    if (!Number.isInteger(qty) || qty <= 0) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_MANUAL_FREEZE',
        logicalWarehouseId: targetLwId,
        baseMaterialCode: targetMatCode,
        qty,
        campaignName: campaignNameInput.trim() || '人工库存预占冻结',
        shopId: createMode === 'ACTIVITY_POOL' ? targetShopId : undefined,
        expireAt: `${expireDateInput}T23:59:59+08:00`,
        operator: '库存运营主管',
      },
      '预占单已审核生效（冻结库存实增、可用库存实时扣减）',
    );
    if (res.ok) {
      setCreateOpen(false);
    }
  };

  const handleApproveDraft = (draft: LocalDraftReservation) => {
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_MANUAL_FREEZE',
        logicalWarehouseId: draft.logicalWarehouseId,
        baseMaterialCode: draft.baseMaterialCode,
        qty: draft.qty,
        campaignName: draft.campaignName,
        shopId: draft.shopId,
        expireAt: draft.expireAt,
        operator: '库存运营主管',
      },
      `草稿 ${draft.draftNo} 已审核生效（冻结 +${draft.qty}，可用 -${draft.qty}）`,
    );
    if (res.ok) {
      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
    }
  };

  const handleReleaseRow = (row: UnifiedReservationRow) => {
    if (row.kind === 'ACTIVITY_POOL') {
      dispatchAndNotify(
        {
          type: 'INVENTORY_RELEASE_FREEZE',
          poolId: row.docId,
          operator: '库存运营主管',
        },
        `已提前释放活动锁库池 ${row.docNo}`,
      );
    } else if (row.kind === 'MANUAL_DOC') {
      dispatchAndNotify(
        {
          type: 'INVENTORY_RELEASE_FREEZE',
          stockDocId: row.docId,
          operator: '库存运营主管',
        },
        `已提前释放人工预占单 ${row.docNo}`,
      );
    }
  };

  const selectedDetainBatch = useMemo(
    () => omsState.inventory.batches.find((b) => b.id === detainBatchId),
    [omsState.inventory.batches, detainBatchId],
  );

  const handleCreateBatchDetain = () => {
    if (!selectedDetainBatch) return;
    const qty = Number(detainQtyInput);
    if (!Number.isInteger(qty) || qty <= 0) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_MANUAL_FREEZE',
        logicalWarehouseId: selectedDetainBatch.logicalWarehouseId,
        baseMaterialCode: selectedDetainBatch.baseMaterialCode,
        qty,
        batchId: selectedDetainBatch.id,
        batchNo: selectedDetainBatch.batchNo,
        campaignName: `[批次扣留 ${selectedDetainBatch.batchNo}] ${detainReasonInput}`,
        operator: '仓库质检主管',
      },
      `批次 ${selectedDetainBatch.batchNo} 已扣留冻结 ${qty} 件`,
    );
    if (res.ok) {
      setDetainOpen(false);
    }
  };

  // ==================== 列定义 ====================

  const reservationColumns = useMemo<ColumnDef<UnifiedReservationRow>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '预占单/活动池号',
        size: 168,
        meta: { mono: true, headerLabel: '单号' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) =>
          row.original.kind === 'MANUAL_DOC' ? (
            <DocLink
              docNo={row.original.docNo}
              docType="STOCK_DOC"
              docId={row.original.docId}
              onOpen={(ref) => openDocDrawer(ref)}
            />
          ) : (
            <span className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.docNo}
            </span>
          ),
      },
      {
        id: 'title',
        accessorKey: 'title',
        header: '预占用途 / 活动名称',
        size: 230,
        meta: { headerLabel: '预占用途' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{row.original.title}</div>
            <div className="truncate text-[11px] text-slate-400">{row.original.shopName}</div>
          </div>
        ),
      },
      {
        id: 'logicalWarehouseName',
        accessorKey: 'logicalWarehouseName',
        header: '锁定逻辑仓',
        size: 185,
        meta: { headerLabel: '锁定逻辑仓' } satisfies ProColumnMeta<UnifiedReservationRow>,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 180,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<UnifiedReservationRow>,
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
        id: 'lockedQty',
        accessorKey: 'lockedQty',
        header: '锁定件数',
        size: 88,
        meta: { numeric: true, headerLabel: '锁定件数' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1D2129]">
            {formatNumber(row.original.lockedQty)}
          </span>
        ),
      },
      {
        id: 'remainingQty',
        accessorKey: 'remainingQty',
        header: '剩余生效锁',
        size: 96,
        meta: { numeric: true, headerLabel: '剩余生效锁' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1664FF]">
            {formatNumber(row.original.remainingQty)}
          </span>
        ),
      },
      {
        id: 'expireAt',
        accessorKey: 'expireAt',
        header: '到期自动释放',
        size: 145,
        meta: { mono: true, headerLabel: '到期时间' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => formatDateTime(row.original.expireAt),
      },
      {
        id: 'status',
        accessorKey: 'statusLabel',
        header: '状态',
        size: 112,
        meta: { headerLabel: '状态' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => (
          <StatusPill tone={row.original.statusTone} dot size="sm">
            {row.original.statusLabel}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 162,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<UnifiedReservationRow>,
        cell: ({ row }) => {
          if (row.original.kind === 'DRAFT' && row.original.draftRef) {
            return (
              <TableActions
                maxVisible={2}
                items={[
                  {
                    key: 'approve',
                    label: '审核生效',
                    tone: 'primary',
                    onClick: () => handleApproveDraft(row.original.draftRef!),
                  },
                  {
                    key: 'remove',
                    label: '撤删',
                    tone: 'danger',
                    onClick: () =>
                      setDrafts((prev) => prev.filter((d) => d.id !== row.original.docId)),
                  },
                ]}
              />
            );
          }
          if (row.original.status === 'ACTIVE') {
            return (
              <TableActions
                maxVisible={1}
                items={[
                  {
                    key: 'release',
                    label: '提前释放',
                    tone: 'primary',
                    onClick: () => handleReleaseRow(row.original),
                  },
                ]}
              />
            );
          }
          return <span className="text-xs text-[#86909C]">已完结</span>;
        },
      },
    ],
    [dispatchAndNotify],
  );

  const batchDetainColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '扣留单号',
        size: 170,
        meta: { mono: true, headerLabel: '扣留单号' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.docNo}
            docType="STOCK_DOC"
            docId={row.original.id}
            onOpen={(ref) => openDocDrawer(ref)}
          />
        ),
      },
      {
        id: 'warehouse',
        accessorKey: 'fromLogicalWarehouseId',
        header: '扣留逻辑仓',
        size: 185,
        meta: { headerLabel: '扣留逻辑仓' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) =>
          (row.original.fromLogicalWarehouseId &&
            lwMap.get(row.original.fromLogicalWarehouseId)?.name) ||
          row.original.physicalWarehouseId,
      },
      {
        id: 'batchAndMaterial',
        header: '物料与锁定批次',
        size: 225,
        meta: {
          headerLabel: '物料与批次',
          csvFormatter: (r) =>
            r.lines.map((l) => `${l.baseMaterialCode}(${l.batchNo ?? '-'})×${l.qty}`).join('; '),
        } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs">
            {row.original.lines.map((l, idx) => (
              <div key={idx} className="flex items-center gap-1.5 font-mono">
                <span className="font-semibold text-[#1664FF]">{l.baseMaterialCode}</span>
                {l.batchNo && (
                  <StatusPill tone="warning" size="sm">
                    {l.batchNo}
                  </StatusPill>
                )}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'qty',
        header: '扣留件数',
        size: 92,
        meta: { numeric: true, headerLabel: '扣留件数' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <span className="font-semibold text-rose-600">
            {formatNumber(row.original.lines.reduce((s, l) => s + l.qty, 0))}
          </span>
        ),
      },
      {
        id: 'reasonText',
        accessorKey: 'reasonText',
        header: '质量扣留原因',
        size: 240,
        meta: { headerLabel: '扣留原因' } satisfies ProColumnMeta<StockDocument>,
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '扣留状态',
        size: 112,
        meta: { headerLabel: '状态' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => {
          const m = STOCK_DOC_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {row.original.status === 'APPROVED' ? '扣留生效中' : m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 132,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) =>
          row.original.status === 'APPROVED' || row.original.status === 'COMPLETED' ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'release-detain',
                  label: '质检放行',
                  tone: 'primary',
                  onClick: () =>
                    dispatchAndNotify(
                      {
                        type: 'INVENTORY_RELEASE_FREEZE',
                        stockDocId: row.original.id,
                        operator: '仓库质检主管',
                      },
                      `批次扣留单 ${row.original.docNo} 已放行解扣`,
                    ),
                },
              ]}
            />
          ) : (
            <span className="text-xs text-[#86909C]">已放行</span>
          ),
      },
    ],
    [lwMap, dispatchAndNotify],
  );

  // 详情抽屉实时对比库存
  const inspectLiveInv = useMemo(() => {
    if (!inspectRow) return null;
    return omsState.inventory.logicalInventories.find(
      (li) =>
        li.logicalWarehouseId === inspectRow.logicalWarehouseId &&
        li.baseMaterialCode === inspectRow.baseMaterialCode,
    );
  }, [inspectRow, omsState.inventory.logicalInventories]);

  const maxLockable = selectedCurrentInv?.availableQty ?? 0;
  const parsedLockQty = Number(lockQtyInput);
  const lockQtyInvalid =
    !Number.isInteger(parsedLockQty) || parsedLockQty <= 0 || parsedLockQty > maxLockable;

  return (
    <div className="space-y-4">
      <PageHeader
        title="活动锁库与人工库存预占"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDetainOpen(true)}>
              <ShieldAlert className="size-3.5 text-[#1664FF]" />
              新建批次扣留
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-3.5" />
              新建预占/活动锁库单
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="manual-promo" icon={<Lock />} badge={unifiedRows.length}>
            人工/大促活动预占单
          </TabsTrigger>
          <TabsTrigger
            value="batch-detain"
            icon={<ShieldAlert />}
            badge={batchDetainDocs.length}
            badgeTone={kpiStats.activeDetains > 0 ? 'warning' : 'neutral'}
          >
            批次库存扣留单
          </TabsTrigger>
        </TabsList>

        <TabsContent value="manual-promo">
          <ProTable
            tableId="inventory-reservations"
            data={filteredUnified}
            columns={reservationColumns}
            getRowId={(r) => r.rowId}
            pinnedRight={['actions']}
            searchPlaceholder="搜索预占单号、活动名称、店铺或物料编码..."
            searchValue={search}
            onSearchChange={setSearch}
            statusTabs={[
              { key: 'ALL', label: '全部预占单', count: unifiedRows.length },
              {
                key: 'DRAFT',
                label: '待审核生效',
                count: unifiedRows.filter((r) => r.status === 'DRAFT').length,
                tone: 'warning',
              },
              {
                key: 'ACTIVE',
                label: '锁库生效中',
                count: unifiedRows.filter((r) => r.status === 'ACTIVE').length,
                tone: 'special',
              },
              {
                key: 'ACTIVITY_POOL',
                label: '大促活动池',
                count: unifiedRows.filter((r) => r.kind === 'ACTIVITY_POOL').length,
                tone: 'info',
              },
              {
                key: 'RELEASED',
                label: '已释放/完结',
                count: unifiedRows.filter((r) => r.status === 'RELEASED').length,
                tone: 'neutral',
              },
            ]}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            enableCsvExport
            csvFileName="活动锁库与人工库存预占"
            onRowClick={(r) => setInspectRow(r)}
          />
        </TabsContent>

        <TabsContent value="batch-detain">
          <ProTable
            tableId="inventory-batch-detain"
            data={batchDetainDocs}
            columns={batchDetainColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索扣留单号、批次号或原因..."
            enableCsvExport
            csvFileName="批次库存扣留单"
          />
        </TabsContent>
      </Tabs>

      {/* 新建人工/大促活动预占单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建活动锁库 / 人工库存预占单</DialogTitle>
            <DialogDescription>
              审核生效后立即增加目标逻辑仓 frozenQty 并等额扣减 availableQty，同时自动刷新店铺库存镜像。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCreateMode('ACTIVITY_POOL')}
                className={cn(
                  'rounded-lg border p-2.5 text-left text-xs transition-colors',
                  createMode === 'ACTIVITY_POOL'
                    ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1D2129]'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600',
                )}
              >
                <div className="font-semibold">大促/直播活动专享锁库</div>
                <div className="mt-0.5 text-[11px] opacity-75">绑定指定店铺，独立专享库存池</div>
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('MANUAL_FREEZE')}
                className={cn(
                  'rounded-lg border p-2.5 text-left text-xs transition-colors',
                  createMode === 'MANUAL_FREEZE'
                    ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1D2129]'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600',
                )}
              >
                <div className="font-semibold">人工备货/政企大客户冻结</div>
                <div className="mt-0.5 text-[11px] opacity-75">仓内直接冻结，不对外渠道发布</div>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">目标逻辑仓</label>
                <Select value={targetLwId} onValueChange={setTargetLwId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sellableLogicalWarehouses.map((lw) => (
                      <SelectItem key={lw.id} value={lw.id}>
                        {lw.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">基础物料</label>
                <Select value={targetMatCode} onValueChange={setTargetMatCode}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {omsState.product.baseMaterials
                      .filter((m) => m.materialType !== 'VIRTUAL_CARD')
                      .map((m) => (
                        <SelectItem key={m.code} value={m.code}>
                          {m.code} · {m.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {createMode === 'ACTIVITY_POOL' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">专享归属店铺</label>
                <Select value={targetShopId} onValueChange={setTargetShopId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {omsState.master.shops.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}（{s.id}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-slate-500">当前逻辑仓实时可用 / 已冻结</span>
              <span className="font-mono tabular-nums">
                <strong className="text-emerald-700">{formatNumber(maxLockable)}</strong> /{' '}
                <span className="text-amber-700">
                  {formatNumber(selectedCurrentInv?.frozenQty ?? 0)}
                </span>{' '}
                件
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  本次锁库数量（最大 {formatNumber(maxLockable)}）
                </label>
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, maxLockable)}
                  step={1}
                  mono
                  error={lockQtyInvalid}
                  value={lockQtyInput}
                  onChange={(e) => setLockQtyInput(e.target.value)}
                  className="text-right tabular-nums"
                  rightSlot={<span className="text-xs text-slate-400">件</span>}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">自动释放到期日</label>
                <Input
                  type="date"
                  mono
                  value={expireDateInput}
                  onChange={(e) => setExpireDateInput(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                预占原因 / 活动名称
              </label>
              <Input
                value={campaignNameInput}
                onChange={(e) => setCampaignNameInput(e.target.value)}
                placeholder="填写大促活动或人工锁库说明"
              />
            </div>

            {!lockQtyInvalid && selectedCurrentInv && (
              <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs font-mono tabular-nums text-[#1D2129]">
                生效后预演：冻结 {selectedCurrentInv.frozenQty} →{' '}
                <strong>{selectedCurrentInv.frozenQty + parsedLockQty}</strong> ｜ 可用{' '}
                {selectedCurrentInv.availableQty} →{' '}
                <strong>{selectedCurrentInv.availableQty - parsedLockQty}</strong>（实物{' '}
                {selectedCurrentInv.onHandQty} 不变）
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={lockQtyInvalid}
              onClick={handleSaveAsDraft}
            >
              保存待审草稿
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={lockQtyInvalid}
              onClick={handleCreateAndApproveNow}
            >
              <CheckCircle2 className="size-3.5" />
              新建并审核生效
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建批次扣留弹窗 */}
      <Dialog open={detainOpen} onOpenChange={setDetainOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>新建批次质量扣留冻结</DialogTitle>
            <DialogDescription>
              针对锂电类 FEFO 批次执行质量抽检扣留，立即增加对应逻辑仓冻结库存并暂停该批次可售。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">选择在库效期批次</label>
              <Select value={detainBatchId} onValueChange={setDetainBatchId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {omsState.inventory.batches
                    .filter((b) => b.qty > 0)
                    .map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.batchNo} · {b.baseMaterialCode}（余 {b.qty} 件）
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">扣留数量</label>
              <Input
                type="number"
                min={1}
                max={Math.max(1, selectedDetainBatch?.qty ?? 1)}
                step={1}
                mono
                value={detainQtyInput}
                onChange={(e) => setDetainQtyInput(e.target.value)}
                className="text-right tabular-nums"
                rightSlot={<span className="text-xs text-slate-400">件</span>}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">扣留原因</label>
              <Input
                value={detainReasonInput}
                onChange={(e) => setDetainReasonInput(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDetainOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateBatchDetain}>
              确认扣留冻结
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 预占与实时可用对比抽屉 */}
      <DetailDrawer
        open={Boolean(inspectRow)}
        onOpenChange={(o) => !o && setInspectRow(null)}
        size="md"
        title={inspectRow ? inspectRow.title : '预占详情'}
        docNo={inspectRow?.docNo}
        subtitle={inspectRow ? `${inspectRow.logicalWarehouseName} · ${inspectRow.baseMaterialCode}` : undefined}
        status={
          inspectRow && (
            <StatusPill tone={inspectRow.statusTone} dot>
              {inspectRow.statusLabel}
            </StatusPill>
          )
        }
      >
        {inspectRow && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">单据锁定总量</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-[#1D2129]">
                  {formatNumber(inspectRow.lockedQty)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">已核销消耗</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-[#4E5969]">
                  {formatNumber(inspectRow.consumedQty)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="text-[11px] text-slate-400">剩余生效锁</div>
                <div className="mt-1 text-right font-mono text-lg font-semibold tabular-nums text-[#1664FF]">
                  {formatNumber(inspectRow.remainingQty)}
                </div>
              </div>
            </div>

            {inspectLiveInv && (
              <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800">
                  目标逻辑仓实时六口径对照（{inspectRow.logicalWarehouseName}）
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                  <div className="rounded-md bg-slate-50 p-2">
                    <div className="text-[11.5px] text-slate-400">实物</div>
                    <div className="mt-0.5 text-right font-mono font-semibold tabular-nums">
                      {formatNumber(inspectLiveInv.onHandQty)}
                    </div>
                  </div>
                  <div className="rounded-md bg-emerald-50/70 p-2">
                    <div className="text-[11.5px] text-emerald-700">实时可用</div>
                    <div className="mt-0.5 text-right font-mono font-semibold tabular-nums text-emerald-700">
                      {formatNumber(inspectLiveInv.availableQty)}
                    </div>
                  </div>
                  <div className="rounded-md bg-sky-50/70 p-2">
                    <div className="text-[11.5px] text-sky-700">订单预占</div>
                    <div className="mt-0.5 text-right font-mono font-semibold tabular-nums text-sky-700">
                      {formatNumber(inspectLiveInv.reservedQty)}
                    </div>
                  </div>
                  <div className="rounded-md bg-amber-50/70 p-2">
                    <div className="text-[11.5px] text-amber-700">总冻结</div>
                    <div className="mt-0.5 text-right font-mono font-semibold tabular-nums text-amber-700">
                      {formatNumber(inspectLiveInv.frozenQty)}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
