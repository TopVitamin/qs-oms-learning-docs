import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowRight,
  CheckCircle2,
  MoveHorizontal,
  PackageCheck,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type FilterFieldConfig, type ProColumnMeta } from '@/components/oms/ProTable';
import {
  Button,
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
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { TransferOrder } from '@/types';
import {
  TRANSFER_SOURCE_META,
  TRANSFER_STATUS_META,
  openDocById,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface DraftTransferLine {
  key: string;
  baseMaterialCode: string;
  qty: string;
  batchNo: string;
}

export default function TransfersPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('apply');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});

  // 新建调拨申请弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [fromWhId, setFromWhId] = useState('WH-EC-SH');
  const [toWhId, setToWhId] = useState('WH-ST-SH');
  const [draftLines, setDraftLines] = useState<DraftTransferLine[]>([
    { key: 'line-1', baseMaterialCode: 'QS-GAN-140W', qty: '5', batchNo: 'AUTO' },
  ]);

  const pwMap = useMemo(
    () => new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w])),
    [omsState.master.physicalWarehouses],
  );
  const matMap = useMemo(
    () => new Map(omsState.product.baseMaterials.map((m) => [m.code, m])),
    [omsState.product.baseMaterials],
  );

  const transferOrders = omsState.allocation.transferOrders;

  const filteredTransfers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sourceFilter = String(filters.source ?? '');
    const fromFilter = String(filters.fromWarehouseId ?? '');
    const toFilter = String(filters.toWarehouseId ?? '');

    return transferOrders.filter((tr) => {
      if (statusTab === 'PENDING_OUT' && !['CREATED', 'APPROVED'].includes(tr.status)) return false;
      if (statusTab === 'IN_TRANSIT' && tr.status !== 'OUTBOUND_IN_TRANSIT') return false;
      if (statusTab === 'COMPLETED' && tr.status !== 'INBOUND_COMPLETED') return false;
      if (statusTab === 'INTELLIGENT' && tr.source !== 'INTELLIGENT_DISPATCH') return false;
      if (sourceFilter && tr.source !== sourceFilter) return false;
      if (fromFilter && tr.fromWarehouseId !== fromFilter) return false;
      if (toFilter && tr.toWarehouseId !== toFilter) return false;
      if (q) {
        const lineText = tr.lines.map((l) => `${l.baseMaterialCode} ${l.batchNo ?? ''}`).join(' ');
        const hay = `${tr.transferNo} ${tr.dispatchNo ?? ''} ${pwMap.get(tr.fromWarehouseId)?.name ?? ''} ${pwMap.get(tr.toWarehouseId)?.name ?? ''} ${lineText} ${tr.operator}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transferOrders, statusTab, search, filters, pwMap]);

  const outboundOrders = useMemo(
    () =>
      transferOrders.filter((tr) =>
        ['CREATED', 'APPROVED', 'OUTBOUND_IN_TRANSIT', 'INBOUND_COMPLETED'].includes(tr.status),
      ),
    [transferOrders],
  );

  const inboundOrders = useMemo(
    () =>
      transferOrders.filter((tr) =>
        ['OUTBOUND_IN_TRANSIT', 'INBOUND_COMPLETED'].includes(tr.status),
      ),
    [transferOrders],
  );

  const kpiStats = useMemo(() => {
    const pendingOut = transferOrders.filter((t) =>
      ['CREATED', 'APPROVED'].includes(t.status),
    ).length;
    const inTransitOrders = transferOrders.filter((t) => t.status === 'OUTBOUND_IN_TRANSIT');
    const inTransitQty = inTransitOrders.reduce(
      (sum, t) => sum + t.lines.reduce((s, l) => s + (l.shippedQty - l.receivedQty), 0),
      0,
    );
    const completed = transferOrders.filter((t) => t.status === 'INBOUND_COMPLETED').length;
    const smartCount = transferOrders.filter((t) => t.source === 'INTELLIGENT_DISPATCH').length;
    return {
      total: transferOrders.length,
      pendingOut,
      inTransitCount: inTransitOrders.length,
      inTransitQty,
      completed,
      smartCount,
    };
  }, [transferOrders]);

  // 辅助查询调出仓正品可用
  const getSourceGoodAvailable = (pwId: string, matCode: string): number => {
    const row = omsState.inventory.logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === pwId &&
        li.baseMaterialCode === matCode &&
        li.logicalType === 'GOOD_SUPPLY',
    );
    return row?.availableQty ?? 0;
  };

  const getSourceBatches = (pwId: string, matCode: string) =>
    omsState.inventory.batches.filter(
      (b) => b.physicalWarehouseId === pwId && b.baseMaterialCode === matCode && b.qty > 0,
    );

  const sameWarehouseError = fromWhId === toWhId;

  const isCreateValid = useMemo(() => {
    if (sameWarehouseError || draftLines.length === 0) return false;
    return draftLines.every((l) => {
      const qty = Number(l.qty);
      const avail = getSourceGoodAvailable(fromWhId, l.baseMaterialCode);
      return Number.isInteger(qty) && qty > 0 && qty <= avail;
    });
  }, [sameWarehouseError, draftLines, fromWhId, omsState.inventory.logicalInventories]);

  const handleAddLine = () => {
    const used = new Set(draftLines.map((l) => l.baseMaterialCode));
    const nextMat =
      omsState.product.baseMaterials.find(
        (m) => m.materialType !== 'VIRTUAL_CARD' && !used.has(m.code),
      )?.code ?? 'QS-CBL-240W';
    setDraftLines((prev) => [
      ...prev,
      { key: `line-${Date.now()}`, baseMaterialCode: nextMat, qty: '2', batchNo: 'AUTO' },
    ]);
  };

  const handleCreateTransfer = () => {
    if (!isCreateValid) return;
    const res = dispatchAndNotify(
      {
        type: 'TRANSFER_CREATE',
        fromWarehouseId: fromWhId,
        toWarehouseId: toWhId,
        lines: draftLines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          qty: Number(l.qty),
          batchNo: l.batchNo !== 'AUTO' ? l.batchNo : undefined,
        })),
        operator: '调拨计划员',
      },
      '仓间调拨单已创建并自动审单锁定调出仓预占库存',
    );
    if (res.ok) {
      setCreateOpen(false);
      setDraftLines([{ key: 'line-1', baseMaterialCode: 'QS-GAN-140W', qty: '5', batchNo: 'AUTO' }]);
    }
  };

  // ==================== 列定义 ====================

  const applyColumns = useMemo<ColumnDef<TransferOrder>[]>(
    () => [
      {
        id: 'transferNo',
        accessorKey: 'transferNo',
        header: '调拨单号',
        size: 168,
        meta: { mono: true, headerLabel: '调拨单号' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.transferNo}
            docType="TRANSFER_ORDER"
            docId={row.original.id}
            onOpen={(ref) => openDocDrawer(ref)}
          />
        ),
      },
      {
        id: 'source',
        accessorKey: 'source',
        header: '调拨来源 / 排车关联',
        size: 175,
        meta: { headerLabel: '调拨来源' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => {
          const m = TRANSFER_SOURCE_META[row.original.source];
          return (
            <div className="space-y-1">
              <StatusPill tone={m.tone} size="sm">
                {m.label}
              </StatusPill>
              {row.original.dispatchNo && (
                <div>
                  <DocLink
                    docNo={row.original.dispatchNo}
                    docType="ALLOCATION_PLAN"
                    docId={row.original.vehiclePlanId ?? row.original.dispatchNo}
                    size="xs"
                    onOpen={(ref) => openDocDrawer(ref)}
                  />
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'route',
        header: '调出仓 → 调入仓',
        size: 265,
        meta: {
          headerLabel: '调拨路线',
          csvFormatter: (r) =>
            `${pwMap.get(r.fromWarehouseId)?.name ?? r.fromWarehouseId} -> ${pwMap.get(r.toWarehouseId)?.name ?? r.toWarehouseId}`,
        } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="truncate font-medium text-slate-800">
              {pwMap.get(row.original.fromWarehouseId)?.name ?? row.original.fromWarehouseId}
            </span>
            <ArrowRight className="size-3.5 shrink-0 text-[#1664FF]" />
            <span className="truncate font-medium text-[#1664FF]">
              {pwMap.get(row.original.toWarehouseId)?.name ?? row.original.toWarehouseId}
            </span>
          </div>
        ),
      },
      {
        id: 'linesSummary',
        header: '调拨物料与 FEFO 批次',
        size: 220,
        meta: {
          headerLabel: '调拨物料明细',
          csvFormatter: (r) =>
            r.lines.map((l) => `${l.baseMaterialCode}×${l.plannedQty}`).join('; '),
        } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs font-mono">
            {row.original.lines.map((l, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-800">{l.baseMaterialCode}</span>
                <span className="text-slate-500">×{formatNumber(l.plannedQty)}</span>
                {l.batchNo && (
                  <span className="rounded border border-[#E5E8EF] bg-[#F7F9FC] px-1 py-0 text-[11.5px] text-[#4E5969]">
                    {l.batchNo}
                  </span>
                )}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'plannedTotal',
        header: '计划数',
        size: 76,
        meta: { numeric: true, headerLabel: '计划数' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) =>
          formatNumber(row.original.lines.reduce((s, l) => s + l.plannedQty, 0)),
      },
      {
        id: 'shippedTotal',
        header: '实出数',
        size: 76,
        meta: { numeric: true, headerLabel: '实出数' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">
            {formatNumber(row.original.lines.reduce((s, l) => s + l.shippedQty, 0))}
          </span>
        ),
      },
      {
        id: 'receivedTotal',
        header: '实入数',
        size: 76,
        meta: { numeric: true, headerLabel: '实入数' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#1D2129]">
            {formatNumber(row.original.lines.reduce((s, l) => s + l.receivedQty, 0))}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '调拨状态',
        size: 118,
        meta: { headerLabel: '调拨状态' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => {
          const m = TRANSFER_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'operator',
        accessorKey: 'operator',
        header: '制单人 / 时间',
        size: 148,
        meta: { headerLabel: '制单人/时间' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs text-slate-800">{row.original.operator}</div>
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {formatDateTime(row.original.createdAt)}
            </div>
          </div>
        ),
      },
      {
        id: 'actions',
        header: 'WMS 作业回传模拟',
        size: 172,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => {
          const tr = row.original;
          if (tr.status === 'INBOUND_COMPLETED') {
            return (
              <span className="inline-flex items-center gap-1 text-xs text-[#4E5969]">
                <CheckCircle2 className="size-3.5 text-[#1664FF]" />
                已完成
              </span>
            );
          }
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'ship',
                  label: '模拟WMS出库',
                  tone: 'primary',
                  hidden: !['CREATED', 'APPROVED'].includes(tr.status),
                  onClick: () =>
                    dispatchAndNotify(
                      {
                        type: 'TRANSFER_SHIP_OUT',
                        transferId: tr.id,
                        operator: 'WMS调拨出库回传',
                      },
                      `调拨单 ${tr.transferNo} 已出库在途（调出仓扣减实物/预占，调入仓增加在途）`,
                    ),
                },
                {
                  key: 'receive',
                  label: '模拟WMS入库',
                  tone: 'primary',
                  hidden: tr.status !== 'OUTBOUND_IN_TRANSIT',
                  onClick: () =>
                    dispatchAndNotify(
                      {
                        type: 'TRANSFER_RECEIVE_IN',
                        transferId: tr.id,
                        operator: '调入仓WMS收货员',
                      },
                      `调拨单 ${tr.transferNo} 已确认入库（调入仓在途转实物可用，镜像同步上调）`,
                    ),
                },
              ]}
            />
          );
        },
      },
    ],
    [pwMap, dispatchAndNotify],
  );

  const outboundColumns = useMemo<ColumnDef<TransferOrder>[]>(
    () => [
      {
        id: 'outNo',
        header: '调拨出库单 / 申请单',
        size: 175,
        meta: { mono: true, headerLabel: '出库单号' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900">
              OUT-{row.original.transferNo}
            </div>
            <DocLink
              docNo={row.original.transferNo}
              docType="TRANSFER_ORDER"
              docId={row.original.id}
              size="xs"
              onOpen={(ref) => openDocDrawer(ref)}
            />
          </div>
        ),
      },
      {
        id: 'fromWarehouseId',
        accessorKey: 'fromWarehouseId',
        header: '发货实体仓',
        size: 185,
        meta: { headerLabel: '发货实体仓' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => pwMap.get(row.original.fromWarehouseId)?.name ?? row.original.fromWarehouseId,
      },
      {
        id: 'toWarehouseId',
        accessorKey: 'toWarehouseId',
        header: '目的实体仓',
        size: 185,
        meta: { headerLabel: '目的实体仓' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => pwMap.get(row.original.toWarehouseId)?.name ?? row.original.toWarehouseId,
      },
      {
        id: 'lines',
        header: '应发 / 实发与锁定批次',
        size: 240,
        meta: { headerLabel: '出库明细' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs tabular-nums">
            {row.original.lines.map((l, i) => (
              <div key={i}>
                {l.baseMaterialCode}：{l.shippedQty}/{l.plannedQty} 件
                {l.batchNo ? ` (${l.batchNo})` : ''}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '出库状态',
        size: 120,
        meta: { headerLabel: '出库状态' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => {
          const shipped = ['OUTBOUND_IN_TRANSIT', 'INBOUND_COMPLETED'].includes(row.original.status);
          return (
            <StatusPill tone={shipped ? 'success' : 'warning'} dot size="sm">
              {shipped ? 'WMS已回传出库' : '待WMS拣货出库'}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 145,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) =>
          ['CREATED', 'APPROVED'].includes(row.original.status) ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'ship',
                  label: '模拟WMS出库回传',
                  tone: 'primary',
                  onClick: () =>
                    dispatchAndNotify(
                      { type: 'TRANSFER_SHIP_OUT', transferId: row.original.id },
                      'WMS调拨出库回传成功',
                    ),
                },
              ]}
            />
          ) : (
            <span className="text-xs text-[#86909C]">已出库</span>
          ),
      },
    ],
    [pwMap, dispatchAndNotify],
  );

  const inboundColumns = useMemo<ColumnDef<TransferOrder>[]>(
    () => [
      {
        id: 'inNo',
        header: '调拨入库单 / 申请单',
        size: 175,
        meta: { mono: true, headerLabel: '入库单号' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900">
              IN-{row.original.transferNo}
            </div>
            <DocLink
              docNo={row.original.transferNo}
              docType="TRANSFER_ORDER"
              docId={row.original.id}
              size="xs"
              onOpen={(ref) => openDocDrawer(ref)}
            />
          </div>
        ),
      },
      {
        id: 'toWarehouseId',
        accessorKey: 'toWarehouseId',
        header: '收货目的仓',
        size: 185,
        meta: { headerLabel: '收货目的仓' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => pwMap.get(row.original.toWarehouseId)?.name ?? row.original.toWarehouseId,
      },
      {
        id: 'fromWarehouseId',
        accessorKey: 'fromWarehouseId',
        header: '来源调出仓',
        size: 185,
        meta: { headerLabel: '来源调出仓' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => pwMap.get(row.original.fromWarehouseId)?.name ?? row.original.fromWarehouseId,
      },
      {
        id: 'inTransitQty',
        header: '在途待收件数',
        size: 108,
        meta: { numeric: true, headerLabel: '在途待收件数' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => {
          const pending = row.original.lines.reduce(
            (s, l) => s + Math.max(0, l.shippedQty - l.receivedQty),
            0,
          );
          return (
            <span className={pending > 0 ? 'font-semibold tabular-nums text-[#1664FF]' : 'text-[#86909C]'}>
              {formatNumber(pending)}
            </span>
          );
        },
      },
      {
        id: 'receivedQty',
        header: '已收货上架',
        size: 98,
        meta: { numeric: true, headerLabel: '已收货上架' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1D2129]">
            {formatNumber(row.original.lines.reduce((s, l) => s + l.receivedQty, 0))}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '入库状态',
        size: 120,
        meta: { headerLabel: '入库状态' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.status === 'INBOUND_COMPLETED' ? 'success' : 'info'}
            dot
            size="sm"
          >
            {row.original.status === 'INBOUND_COMPLETED' ? '已上架入库' : '在途待收货'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 148,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<TransferOrder>,
        cell: ({ row }) =>
          row.original.status === 'OUTBOUND_IN_TRANSIT' ? (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'receive',
                  label: '模拟WMS入库回传',
                  tone: 'primary',
                  onClick: () =>
                    dispatchAndNotify(
                      { type: 'TRANSFER_RECEIVE_IN', transferId: row.original.id },
                      'WMS调拨入库回传成功，调入仓可用库存与镜像已上调',
                    ),
                },
              ]}
            />
          ) : (
            <span className="text-xs text-[#4E5969]">已完成入库</span>
          ),
      },
    ],
    [pwMap, dispatchAndNotify],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'source',
        label: '调拨来源',
        type: 'select',
        options: Object.entries(TRANSFER_SOURCE_META).map(([k, v]) => ({
          label: v.label,
          value: k,
        })),
      },
      {
        key: 'fromWarehouseId',
        label: '调出仓',
        type: 'select',
        options: omsState.master.physicalWarehouses.map((w) => ({
          label: w.name,
          value: w.id,
        })),
      },
      {
        key: 'toWarehouseId',
        label: '调入仓',
        type: 'select',
        options: omsState.master.physicalWarehouses.map((w) => ({
          label: w.name,
          value: w.id,
        })),
      },
    ],
    [omsState.master.physicalWarehouses],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="仓间调拨与库内转储"
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            新建仓间调拨单
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="apply" icon={<MoveHorizontal />} badge={transferOrders.length}>
            调拨申请单
          </TabsTrigger>
          <TabsTrigger value="outbound" icon={<Truck />} badge={outboundOrders.length}>
            调拨出库单
          </TabsTrigger>
          <TabsTrigger
            value="inbound"
            icon={<PackageCheck />}
            badge={kpiStats.inTransitCount > 0 ? kpiStats.inTransitCount : inboundOrders.length}
            badgeTone={kpiStats.inTransitCount > 0 ? 'info' : 'neutral'}
          >
            调拨入库单
          </TabsTrigger>
        </TabsList>

        <TabsContent value="apply">
          <ProTable
            tableId="inventory-transfers-apply"
            data={filteredTransfers}
            columns={applyColumns}
            getRowId={(r) => r.id}
            pinnedLeft={['transferNo']}
            pinnedRight={['actions']}
            searchPlaceholder="搜索调拨单号、排车单号、调出入仓或物料编码..."
            searchValue={search}
            onSearchChange={setSearch}
            filterFields={filterFields}
            filterValues={filters}
            onFilterChange={setFilters}
            onResetFilters={() => {
              setSearch('');
              setFilters({});
              setStatusTab('ALL');
            }}
            statusTabs={[
              { key: 'ALL', label: '全部调拨单', count: transferOrders.length },
              {
                key: 'PENDING_OUT',
                label: '待WMS出库',
                count: kpiStats.pendingOut,
                tone: 'warning',
              },
              {
                key: 'IN_TRANSIT',
                label: '调拨在途',
                count: kpiStats.inTransitCount,
                tone: 'info',
              },
              {
                key: 'COMPLETED',
                label: '已入库完成',
                count: kpiStats.completed,
                tone: 'success',
              },
              {
                key: 'INTELLIGENT',
                label: '智能排车来源',
                count: kpiStats.smartCount,
                tone: 'special',
              },
            ]}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            enableCsvExport
            csvFileName="仓间调拨申请单"
            onRowClick={(tr) =>
              openDocById('TRANSFER_ORDER', tr.id, tr.transferNo, '仓间调拨单')
            }
          />
        </TabsContent>

        <TabsContent value="outbound">
          <ProTable
            tableId="inventory-transfers-out"
            data={outboundOrders}
            columns={outboundColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索调拨出库单号、发货仓或物料..."
            enableCsvExport
            csvFileName="调拨出库单"
          />
        </TabsContent>

        <TabsContent value="inbound">
          <ProTable
            tableId="inventory-transfers-in"
            data={inboundOrders}
            columns={inboundColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索调拨入库单号、收货仓或物料..."
            enableCsvExport
            csvFileName="调拨入库单"
          />
        </TabsContent>
      </Tabs>

      {/* 新建仓间调拨单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>新建仓间调拨申请单（创建即审单锁定调出库存）</DialogTitle>
            <DialogDescription>
              创建成功后立即锁定调出仓正品 reservedQty，随后可一键模拟 WMS 调拨出库转在途及目的仓收货入库。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">调出实体仓</label>
                <Select value={fromWhId} onValueChange={setFromWhId}>
                  <SelectTrigger size="sm" error={sameWarehouseError}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {omsState.master.physicalWarehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">调入实体仓</label>
                <Select value={toWhId} onValueChange={setToWhId}>
                  <SelectTrigger size="sm" error={sameWarehouseError}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {omsState.master.physicalWarehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {sameWarehouseError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                调出仓与调入仓不能为同一实体仓，请重新选择目标仓库。
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  调拨物料明细（{draftLines.length} 行）
                </span>
                <Button size="xs" variant="secondary" onClick={handleAddLine}>
                  <Plus className="size-3" />
                  添加物料行
                </Button>
              </div>

              <div className="space-y-2">
                {draftLines.map((line, index) => {
                  const avail = getSourceGoodAvailable(fromWhId, line.baseMaterialCode);
                  const mat = matMap.get(line.baseMaterialCode);
                  const batches = getSourceBatches(fromWhId, line.baseMaterialCode);
                  const qtyNum = Number(line.qty);
                  const lineInvalid =
                    !Number.isInteger(qtyNum) || qtyNum <= 0 || qtyNum > avail;

                  return (
                    <div
                      key={line.key}
                      className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5"
                    >
                      <div className="col-span-12 sm:col-span-5">
                        <label className="mb-1 block text-[11px] text-slate-500">
                          基础物料（调出可用 {formatNumber(avail)} 件）
                        </label>
                        <Select
                          value={line.baseMaterialCode}
                          onValueChange={(val) =>
                            setDraftLines((prev) =>
                              prev.map((item, i) =>
                                i === index
                                  ? { ...item, baseMaterialCode: val, batchNo: 'AUTO' }
                                  : item,
                              ),
                            )
                          }
                        >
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

                      <div className="col-span-6 sm:col-span-3">
                        <label className="mb-1 block text-[11px] text-slate-500">FEFO 批次</label>
                        {mat?.batchManaged && batches.length > 0 ? (
                          <Select
                            value={line.batchNo}
                            onValueChange={(val) =>
                              setDraftLines((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, batchNo: val } : item,
                                ),
                              )
                            }
                          >
                            <SelectTrigger size="sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="AUTO">自动 FEFO 最早效期</SelectItem>
                              {batches.map((b) => (
                                <SelectItem key={b.id} value={b.batchNo}>
                                  {b.batchNo} ({b.qty})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <div className="flex h-8 items-center rounded-md border border-slate-200/80 bg-slate-100/70 px-2.5 text-xs text-slate-400">
                            非批次物料
                          </div>
                        )}
                      </div>

                      <div className="col-span-4 sm:col-span-3">
                        <label className="mb-1 block text-[11px] text-slate-500">计划调拨数</label>
                        <Input
                          type="number"
                          min={1}
                          max={Math.max(1, avail)}
                          step={1}
                          inputSize="sm"
                          mono
                          error={lineInvalid}
                          value={line.qty}
                          onChange={(e) =>
                            setDraftLines((prev) =>
                              prev.map((item, i) =>
                                i === index ? { ...item, qty: e.target.value } : item,
                              ),
                            )
                          }
                          className="text-right tabular-nums"
                          rightSlot={<span className="text-[11px] text-slate-400">件</span>}
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={draftLines.length <= 1}
                          onClick={() =>
                            setDraftLines((prev) => prev.filter((_, i) => i !== index))
                          }
                          aria-label="删除物料行"
                        >
                          <Trash2 className="size-3.5 text-slate-400 hover:text-rose-600" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!isCreateValid}
              onClick={handleCreateTransfer}
            >
              <CheckCircle2 className="size-3.5" />
              审核生效并锁定调出库存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
