import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertCircle,
  ArrowRight,
  Barcode,
  CheckCircle2,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  TableTextCell,
  type BulkActionItem,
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
  Textarea,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { BarcodeChangeOrder, MaterialWarehouseSyncRecord } from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  FormField,
  notifyActionResult,
  SYNC_STATUS_META,
  updateProductSlice,
} from './productUtils';

const BARCODE_ORDER_STATUS_META = {
  DRAFT: { label: '草稿', tone: 'neutral' as const },
  PENDING_SYNC: { label: '待同步WMS', tone: 'warning' as const },
  COMPLETED: { label: '已生效完成', tone: 'success' as const },
};

interface BarcodeLineDraft {
  baseMaterialCode: string;
  oldBarcode: string;
  newBarcode: string;
}

export function MaterialSyncPage() {
  const materialSyncLogs = useOmsStore((s) => s.product.materialSyncLogs);
  const barcodeChangeOrders = useOmsStore((s) => s.product.barcodeChangeOrders);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const apiLogs = useOmsStore((s) => s.ops.apiLogs);
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'wms-sync' | 'barcode'>('wms-sync');

  // ==================== Tab 1: 仓储物料同步 ====================
  const [syncStatusTab, setSyncStatusTab] = useState('ALL');
  const [syncSearch, setSyncSearch] = useState('');
  const [syncFilters, setSyncFilters] = useState<Record<string, unknown>>({});
  const [selectedSyncId, setSelectedSyncId] = useState<string | null>(null);
  const [newSyncDialogOpen, setNewSyncDialogOpen] = useState(false);
  const [newSyncMatCode, setNewSyncMatCode] = useState(baseMaterials[0]?.code ?? 'QS-GAN-140W');
  const [newSyncWhId, setNewSyncWhId] = useState(physicalWarehouses[0]?.id ?? 'WH-EC-SH');

  const warehouseMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );

  const syncTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部记录', count: materialSyncLogs.length },
      {
        key: 'FAILED',
        label: '同步失败',
        count: materialSyncLogs.filter((r) => r.syncStatus === 'FAILED').length,
        tone: 'danger',
      },
      {
        key: 'PENDING',
        label: '待同步WMS',
        count: materialSyncLogs.filter((r) => r.syncStatus === 'PENDING').length,
        tone: 'info',
      },
      {
        key: 'SYNCED',
        label: '已同步',
        count: materialSyncLogs.filter((r) => r.syncStatus === 'SYNCED').length,
        tone: 'success',
      },
    ],
    [materialSyncLogs],
  );

  const syncFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'physicalWarehouseId',
        label: '目标实体仓',
        type: 'select',
        options: physicalWarehouses.map((w) => ({ label: w.name, value: w.id })),
      },
    ],
    [physicalWarehouses],
  );

  const filteredSyncLogs = useMemo(() => {
    const q = syncSearch.trim().toLowerCase();
    return materialSyncLogs.filter((rec) => {
      if (syncStatusTab !== 'ALL' && rec.syncStatus !== syncStatusTab) return false;
      if (
        syncFilters.physicalWarehouseId &&
        rec.physicalWarehouseId !== syncFilters.physicalWarehouseId
      ) {
        return false;
      }
      if (!q) return true;
      return (
        rec.baseMaterialCode.toLowerCase().includes(q) ||
        rec.materialName.toLowerCase().includes(q) ||
        rec.wmsSkuCode.toLowerCase().includes(q) ||
        (rec.failReason?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [materialSyncLogs, syncStatusTab, syncFilters, syncSearch]);

  const handleRetrySingleSync = (rec: MaterialWarehouseSyncRecord) => {
    const res = dispatch({
      type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
      syncRecordId: rec.id,
      operator: '仓储同步专员',
    });
    notifyActionResult(res, 'WMS 物料档案推送成功');
  };

  const handleCreateSyncTask = () => {
    const mat = materialMap.get(newSyncMatCode);
    const wh = warehouseMap.get(newSyncWhId);
    if (!mat || !wh) return;
    const whPrefix = wh.code.replace(/^WH-/, '').split('-')[0] || 'WMS';
    const wmsSkuCode = `WMS-${whPrefix}-${mat.code.replace(/^QS-/, '').replace(/-/g, '')}`;
    const newRec: MaterialWarehouseSyncRecord = {
      id: `MSYNC-${Date.now()}`,
      baseMaterialCode: mat.code,
      materialName: mat.name,
      physicalWarehouseId: wh.id,
      wmsSkuCode,
      syncStatus: 'PENDING',
      lastSyncedAt: new Date().toISOString(),
    };
    updateProductSlice(
      (prev) => ({
        ...prev,
        materialSyncLogs: [newRec, ...prev.materialSyncLogs],
      }),
      {
        action: 'MATERIAL_SYNC_TASK_CREATED',
        summary: `新增物料 ${mat.code} → ${wh.name} 待同步WMS任务`,
      },
    );
    const res = dispatch({
      type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
      syncRecordId: newRec.id,
      operator: '商品运营',
    });
    notifyActionResult(res, '已创建并推送至 WMS');
    setNewSyncDialogOpen(false);
  };

  const syncBulkActions = useMemo<BulkActionItem<MaterialWarehouseSyncRecord>[]>(
    () => [
      {
        key: 'batch-push-wms',
        label: '批量重试推送至 WMS',
        icon: <Send />,
        variant: 'primary',
        onClick: (rows, clear) => {
          let okCount = 0;
          for (const rec of rows) {
            const res = dispatch({
              type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
              syncRecordId: rec.id,
              operator: '批量推送WMS',
            });
            if (res.ok) okCount += 1;
          }
          pushToast({
            tone: 'success',
            title: `批量推送完成 (${okCount}/${rows.length})`,
            description: `已将选中的 ${okCount} 条物料仓储同步记录重新推送至目标 WMS 并写入接口报文日志。`,
          });
          clear();
        },
      },
    ],
    [dispatch, pushToast],
  );

  const syncColumns = useMemo<ColumnDef<MaterialWarehouseSyncRecord>[]>(
    () => [
      {
        accessorKey: 'baseMaterialCode',
        header: '基础物料编码',
        size: 150,
        meta: { mono: true, headerLabel: '基础物料编码' } satisfies ProColumnMeta<MaterialWarehouseSyncRecord>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelectedSyncId(row.original.id)}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.baseMaterialCode}
          </button>
        ),
      },
      {
        accessorKey: 'materialName',
        header: '物料名称',
        size: 220,
        cell: ({ row }) => (
          <span className="font-medium text-slate-900">{row.original.materialName}</span>
        ),
      },
      {
        accessorKey: 'physicalWarehouseId',
        header: '目标实体仓',
        size: 170,
        cell: ({ row }) => {
          const wh = warehouseMap.get(row.original.physicalWarehouseId);
          return (
            <div>
              <div className="text-xs font-medium text-slate-800">
                {wh?.name ?? row.original.physicalWarehouseId}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                {row.original.physicalWarehouseId}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'wmsSkuCode',
        header: 'WMS 侧货品编码',
        size: 165,
        meta: { mono: true, headerLabel: 'WMS货品编码' } satisfies ProColumnMeta<MaterialWarehouseSyncRecord>,
      },
      {
        accessorKey: 'syncStatus',
        header: '同步状态',
        size: 115,
        cell: ({ row }) => {
          const meta = SYNC_STATUS_META[row.original.syncStatus];
          return (
            <StatusPill
              tone={meta.tone}
              dot
              pulse={row.original.syncStatus === 'FAILED'}
            >
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'failReason',
        header: '失败原因 / 诊断提示',
        size: 260,
        cell: ({ row }) =>
          row.original.failReason ? (
            <div className="flex items-start gap-1.5 text-xs text-rose-600">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span className="line-clamp-2">{row.original.failReason}</span>
            </div>
          ) : (
            <span className="text-xs text-slate-400">-</span>
          ),
      },
      {
        accessorKey: 'lastSyncedAt',
        header: '最近同步时间',
        size: 150,
        meta: { mono: true, headerLabel: '最近同步时间' } satisfies ProColumnMeta<MaterialWarehouseSyncRecord>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.lastSyncedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 165,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<MaterialWarehouseSyncRecord>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'retry',
                label: row.original.syncStatus === 'FAILED' ? '重试推送' : '重新同步',
                tone: row.original.syncStatus === 'FAILED' ? 'danger' : 'primary',
                onClick: () => handleRetrySingleSync(row.original),
              },
              {
                key: 'payload',
                label: '报文',
                tone: 'secondary',
                onClick: () => setSelectedSyncId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [warehouseMap],
  );

  // ==================== Tab 2: 条码变更单 ====================
  const [bcoStatusTab, setBcoStatusTab] = useState('ALL');
  const [bcoSearch, setBcoSearch] = useState('');
  const [selectedBcoId, setSelectedBcoId] = useState<string | null>(null);
  const [bcoDialogOpen, setBcoDialogOpen] = useState(false);
  const [bcoReason, setBcoReason] = useState('');
  const [bcoImmediateSync, setBcoImmediateSync] = useState(true);
  const [bcoLines, setBcoLines] = useState<BarcodeLineDraft[]>(() => {
    const first = baseMaterials[0];
    return first
      ? [{ baseMaterialCode: first.code, oldBarcode: first.barcode, newBarcode: '' }]
      : [];
  });
  const [printPreviewOrder, setPrintPreviewOrder] = useState<BarcodeChangeOrder | null>(null);

  const bcoTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部变更单', count: barcodeChangeOrders.length },
      {
        key: 'PENDING_SYNC',
        label: '待同步WMS',
        count: barcodeChangeOrders.filter((b) => b.status === 'PENDING_SYNC').length,
        tone: 'warning',
      },
      {
        key: 'DRAFT',
        label: '草稿',
        count: barcodeChangeOrders.filter((b) => b.status === 'DRAFT').length,
      },
      {
        key: 'COMPLETED',
        label: '已生效完成',
        count: barcodeChangeOrders.filter((b) => b.status === 'COMPLETED').length,
        tone: 'success',
      },
    ],
    [barcodeChangeOrders],
  );

  const filteredBcos = useMemo(() => {
    const q = bcoSearch.trim().toLowerCase();
    return barcodeChangeOrders.filter((o) => {
      if (bcoStatusTab !== 'ALL' && o.status !== bcoStatusTab) return false;
      if (!q) return true;
      return (
        o.changeNo.toLowerCase().includes(q) ||
        o.reason.toLowerCase().includes(q) ||
        o.lines.some(
          (l) =>
            l.baseMaterialCode.toLowerCase().includes(q) ||
            l.oldBarcode.includes(q) ||
            l.newBarcode.includes(q),
        )
      );
    });
  }, [barcodeChangeOrders, bcoStatusTab, bcoSearch]);

  const openNewBcoDialog = () => {
    const first = baseMaterials[0];
    setBcoReason('');
    setBcoImmediateSync(true);
    setBcoLines(
      first
        ? [
            {
              baseMaterialCode: first.code,
              oldBarcode: first.barcode,
              newBarcode: `${first.barcode.slice(0, 10)}${String(Math.floor(100 + Math.random() * 899))}`,
            },
          ]
        : [],
    );
    setBcoDialogOpen(true);
  };

  const handleSaveBarcodeOrder = () => {
    if (!bcoReason.trim()) {
      pushToast({ tone: 'warning', title: '请填写变更原因', description: '条码变更单必须注明包装升级或国标调整原因' });
      return;
    }
    const validLines = bcoLines.filter(
      (l) => l.baseMaterialCode && l.newBarcode.trim() && l.newBarcode.trim() !== l.oldBarcode,
    );
    if (validLines.length === 0) {
      pushToast({
        tone: 'warning',
        title: '变更明细无效',
        description: '请至少配置 1 条有效新条码（且新条码不可与原条码相同）',
      });
      return;
    }

    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
      now.getDate(),
    ).padStart(2, '0')}`;
    const changeNo = `BC-${stamp}-${String(barcodeChangeOrders.length + 1).padStart(4, '0')}`;
    const nextOrder: BarcodeChangeOrder = {
      id: `BCO-${Date.now()}`,
      changeNo,
      reason: bcoReason.trim(),
      lines: validLines.map((l) => ({
        baseMaterialCode: l.baseMaterialCode,
        oldBarcode: l.oldBarcode,
        newBarcode: l.newBarcode.trim(),
      })),
      status: bcoImmediateSync ? 'PENDING_SYNC' : 'DRAFT',
      operator: '商品运营',
      createdAt: now.toISOString(),
    };

    const touchedCodes = new Set(nextOrder.lines.map((l) => l.baseMaterialCode));

    updateProductSlice(
      (prev) => ({
        ...prev,
        barcodeChangeOrders: [nextOrder, ...prev.barcodeChangeOrders],
        materialSyncLogs: bcoImmediateSync
          ? prev.materialSyncLogs.map((rec) =>
              touchedCodes.has(rec.baseMaterialCode)
                ? { ...rec, syncStatus: 'PENDING', failReason: undefined }
                : rec,
            )
          : prev.materialSyncLogs,
      }),
      {
        action: 'BARCODE_CHANGE_ORDER_CREATED',
        summary: `新建条码变更单 ${changeNo}（涉及 ${nextOrder.lines.length} 个物料）`,
      },
    );

    if (bcoImmediateSync) {
      for (const line of nextOrder.lines) {
        const mat = materialMap.get(line.baseMaterialCode);
        if (mat) {
          dispatch({
            type: 'PRODUCT_UPSERT_MATERIAL',
            material: { ...mat, barcode: line.newBarcode },
            operator: `条码变更单(${changeNo})`,
          });
        }
      }
    }

    setBcoDialogOpen(false);
    pushToast({
      tone: 'success',
      title: `条码变更单 ${changeNo} 已创建`,
      description: bcoImmediateSync
        ? '已同步更新物料主档条码，并将关联仓同步记录置为「待同步WMS」。'
        : '已保存为草稿，审核生效后将推送各实体仓 WMS。',
    });
  };

  const handleCompleteBco = (order: BarcodeChangeOrder) => {
    for (const line of order.lines) {
      const mat = materialMap.get(line.baseMaterialCode);
      if (mat && mat.barcode !== line.newBarcode) {
        dispatch({
          type: 'PRODUCT_UPSERT_MATERIAL',
          material: { ...mat, barcode: line.newBarcode },
          operator: `条码变更生效(${order.changeNo})`,
        });
      }
      // 将对应仓的同步记录推送成功
      const relatedSyncs = materialSyncLogs.filter(
        (rec) => rec.baseMaterialCode === line.baseMaterialCode && rec.syncStatus !== 'SYNCED',
      );
      for (const rec of relatedSyncs) {
        dispatch({
          type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
          syncRecordId: rec.id,
          operator: `条码变更生效(${order.changeNo})`,
        });
      }
    }

    updateProductSlice(
      (prev) => ({
        ...prev,
        barcodeChangeOrders: prev.barcodeChangeOrders.map((b) =>
          b.id === order.id ? { ...b, status: 'COMPLETED' } : b,
        ),
      }),
      {
        action: 'BARCODE_CHANGE_COMPLETED',
        summary: `条码变更单 ${order.changeNo} 执行生效并完成全部仓 WMS 同步`,
      },
    );
    pushToast({
      tone: 'success',
      title: '条码变更单已生效完成',
      description: `${order.changeNo} 已更新基础物料条码并同步至 WMS。`,
    });
  };

  const bcoColumns = useMemo<ColumnDef<BarcodeChangeOrder>[]>(
    () => [
      {
        accessorKey: 'changeNo',
        header: '变更单号',
        size: 165,
        meta: { mono: true, headerLabel: '变更单号' } satisfies ProColumnMeta<BarcodeChangeOrder>,
        cell: ({ row }) => (
          <TableTextCell
            primary={row.original.changeNo}
            mono
            onClick={() => setSelectedBcoId(row.original.id)}
          />
        ),
      },
      {
        accessorKey: 'reason',
        header: '变更原因',
        size: 240,
        cell: ({ row }) => <TableTextCell primary={row.original.reason} />,
      },
      {
        id: 'compare',
        header: '条码变更前后对比',
        size: 320,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="space-y-1">
            {row.original.lines.map((line) => (
              <div
                key={`${line.baseMaterialCode}-${line.newBarcode}`}
                className="flex flex-wrap items-center gap-1.5 text-[12.5px] tabular-nums"
              >
                <span className="rounded bg-[#F2F4F8] px-1.5 py-0.5 text-[11.5px] font-medium text-[#1D2129]">
                  {line.baseMaterialCode}
                </span>
                <span className="text-[#86909C] line-through">
                  {line.oldBarcode}
                </span>
                <ArrowRight className="size-3 text-[#1664FF]" />
                <span className="font-medium text-[#1D2129]">
                  {line.newBarcode}
                </span>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'skuCount',
        header: '涉及SKU数',
        size: 95,
        meta: { numeric: true, headerLabel: '涉及SKU数' } satisfies ProColumnMeta<BarcodeChangeOrder>,
        accessorFn: (r) => r.lines.length,
        cell: ({ getValue }) => <TableMoneyCell value={getValue<number>()} />,
      },
      {
        accessorKey: 'status',
        header: '执行状态',
        size: 120,
        cell: ({ row }) => {
          const meta = BARCODE_ORDER_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'operator',
        header: '制单人',
        size: 95,
      },
      {
        accessorKey: 'createdAt',
        header: '创建时间',
        size: 150,
        meta: { mono: true, headerLabel: '创建时间' } satisfies ProColumnMeta<BarcodeChangeOrder>,
        cell: ({ row }) => (
          <TableTextCell primary={formatDateTime(row.original.createdAt)} tone="muted" mono />
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 165,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<BarcodeChangeOrder>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'complete',
                label: '生效同步',
                tone: 'primary',
                hidden: row.original.status === 'COMPLETED',
                onClick: () => handleCompleteBco(row.original),
              },
              {
                key: 'print',
                label: '打条码',
                tone: 'secondary',
                onClick: () => setPrintPreviewOrder(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [materialMap, materialSyncLogs],
  );

  const inspectedSync = useMemo(
    () => materialSyncLogs.find((r) => r.id === selectedSyncId) ?? null,
    [materialSyncLogs, selectedSyncId],
  );
  const inspectedBco = useMemo(
    () => barcodeChangeOrders.find((b) => b.id === selectedBcoId) ?? null,
    [barcodeChangeOrders, selectedBcoId],
  );

  const failedCount = materialSyncLogs.filter((r) => r.syncStatus === 'FAILED').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="物料仓储同步与条码变更"
        actions={
          mainTab === 'wms-sync' ? (
            <div className="flex items-center gap-2">
              {failedCount > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const failed = materialSyncLogs.filter((r) => r.syncStatus === 'FAILED');
                    for (const rec of failed) {
                      dispatch({
                        type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
                        syncRecordId: rec.id,
                        operator: '一键重试失败项',
                      });
                    }
                    pushToast({
                      tone: 'success',
                      title: `已重试 ${failed.length} 条失败记录`,
                      description: '全部失败物料档案已重新推送 WMS 成功。',
                    });
                  }}
                >
                  <RefreshCw />
                  一键重试全部失败 ({failedCount})
                </Button>
              )}
              <Button size="sm" onClick={() => setNewSyncDialogOpen(true)}>
                <Plus />
                推送物料至仓库
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={openNewBcoDialog}>
              <Plus />
              新建条码变更单
            </Button>
          )
        }
      />

      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as 'wms-sync' | 'barcode')}>
        <TabsList variant="underline">
          <TabsTrigger
            value="wms-sync"
            badge={failedCount > 0 ? `${failedCount} 失败` : materialSyncLogs.length}
            badgeTone={failedCount > 0 ? 'danger' : 'neutral'}
            icon={<RefreshCw />}
          >
            仓储物料同步
          </TabsTrigger>
          <TabsTrigger value="barcode" badge={barcodeChangeOrders.length} icon={<Barcode />}>
            条码变更单
          </TabsTrigger>
        </TabsList>

        <TabsContent value="wms-sync">
          <ProTable
            tableId="product-material-wms-sync"
            data={filteredSyncLogs}
            columns={syncColumns}
            getRowId={(r) => r.id}
            statusTabs={syncTabs}
            activeStatusTab={syncStatusTab}
            onStatusTabChange={setSyncStatusTab}
            searchPlaceholder="搜索基础物料编码、WMS编码或失败原因..."
            searchValue={syncSearch}
            onSearchChange={setSyncSearch}
            filterFields={syncFilterFields}
            filterValues={syncFilters}
            onFilterChange={setSyncFilters}
            onResetFilters={() => {
              setSyncStatusTab('ALL');
              setSyncSearch('');
              setSyncFilters({});
            }}
            pinnedRight={['actions']}
            enableRowSelection
            bulkActions={syncBulkActions}
            csvFileName="强盛科技_物料仓储同步日志"
            onRowClick={(row) => setSelectedSyncId(row.id)}
          />
        </TabsContent>

        <TabsContent value="barcode">
          <ProTable
            tableId="product-barcode-change-orders"
            data={filteredBcos}
            columns={bcoColumns}
            getRowId={(r) => r.id}
            statusTabs={bcoTabs}
            activeStatusTab={bcoStatusTab}
            onStatusTabChange={setBcoStatusTab}
            searchPlaceholder="搜索变更单号、物料编码、旧/新条码或原因..."
            searchValue={bcoSearch}
            onSearchChange={setBcoSearch}
            onResetFilters={() => {
              setBcoStatusTab('ALL');
              setBcoSearch('');
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_条码变更单"
            onRowClick={(row) => setSelectedBcoId(row.id)}
          />
        </TabsContent>
      </Tabs>

      {/* 新增推送物料至仓库弹窗 */}
      <Dialog open={newSyncDialogOpen} onOpenChange={setNewSyncDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>推送基础物料档案至 WMS</DialogTitle>
            <DialogDescription>选择物料与目标实体仓，实时发起档案同步报文</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <FormField label="基础物料" required>
              <Select value={newSyncMatCode} onValueChange={setNewSyncMatCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {baseMaterials.map((m) => (
                    <SelectItem key={m.id} value={m.code}>
                      {m.code} · {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="目标实体仓" required>
              <Select value={newSyncWhId} onValueChange={setNewSyncWhId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {physicalWarehouses.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}（{w.code}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setNewSyncDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleCreateSyncTask}>
              <Send />
              立即推送 WMS
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建条码变更单弹窗 */}
      <Dialog open={bcoDialogOpen} onOpenChange={setBcoDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>新建条码变更单</DialogTitle>
            <DialogDescription>
              维护包装换代或认证升级带来的 EAN-13 条码变更，提交后可联动主档与各实体仓待同步队列
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <FormField label="变更原因" required>
              <Textarea
                rows={2}
                value={bcoReason}
                onChange={(e) => setBcoReason(e.target.value)}
                placeholder="如：2026冬季礼盒包装换代升级新版3C防伪EAN-13条码"
              />
            </FormField>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">变更明细（前后对比）</span>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    const unused =
                      baseMaterials.find(
                        (m) => !bcoLines.some((l) => l.baseMaterialCode === m.code),
                      ) ?? baseMaterials[0];
                    if (!unused) return;
                    setBcoLines((prev) => [
                      ...prev,
                      {
                        baseMaterialCode: unused.code,
                        oldBarcode: unused.barcode,
                        newBarcode: `${unused.barcode.slice(0, 10)}${String(
                          Math.floor(100 + Math.random() * 899),
                        )}`,
                      },
                    ]);
                  }}
                >
                  <Plus />
                  添加物料行
                </Button>
              </div>

              <div className="space-y-2">
                {bcoLines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 sm:grid-cols-12 sm:items-end"
                  >
                    <div className="sm:col-span-4">
                      <FormField label="基础物料">
                        <Select
                          value={line.baseMaterialCode}
                          onValueChange={(code) => {
                            const mat = materialMap.get(code);
                            setBcoLines((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      baseMaterialCode: code,
                                      oldBarcode: mat?.barcode ?? '',
                                    }
                                  : row,
                              ),
                            );
                          }}
                        >
                          <SelectTrigger size="sm">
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
                      </FormField>
                    </div>
                    <div className="sm:col-span-3">
                      <FormField label="变更前旧条码">
                        <Input inputSize="sm" mono disabled value={line.oldBarcode} />
                      </FormField>
                    </div>
                    <div className="sm:col-span-4">
                      <FormField label="变更后新条码" required>
                        <Input
                          inputSize="sm"
                          mono
                          value={line.newBarcode}
                          onChange={(e) =>
                            setBcoLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, newBarcode: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="输入13位新EAN条码"
                        />
                      </FormField>
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={bcoLines.length <= 1}
                        onClick={() =>
                          setBcoLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="size-3.5 text-slate-400" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2.5">
              <div>
                <div className="text-xs font-medium text-[#1D2129]">
                  提交后立即更新物料主档并置为「待同步WMS」
                </div>
                <div className="text-[11px] text-[#1664FF]/80">
                  开启后将在仓储同步列表（Tab1）联动标出待推WMS任务
                </div>
              </div>
              <Switch checked={bcoImmediateSync} onCheckedChange={setBcoImmediateSync} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBcoDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleSaveBarcodeOrder}>
              提交条码变更单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 打印条码预览弹窗 */}
      <Dialog
        open={Boolean(printPreviewOrder)}
        onOpenChange={(open) => !open && setPrintPreviewOrder(null)}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>条码标签打印预览 · {printPreviewOrder?.changeNo}</DialogTitle>
            <DialogDescription>符合强盛仓储入库扫码规范的 60×40mm EAN-13 货品标签</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {printPreviewOrder?.lines.map((line) => {
              const mat = materialMap.get(line.baseMaterialCode);
              return (
                <div
                  key={line.newBarcode}
                  className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center shadow-xs"
                >
                  <div className="text-xs font-semibold text-slate-900">
                    {mat?.name ?? line.baseMaterialCode}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    SKU: {line.baseMaterialCode} · 原码: {line.oldBarcode}
                  </div>
                  <div className="mx-auto my-3 flex h-12 max-w-[240px] items-stretch justify-center gap-[2px] bg-white px-2">
                    {line.newBarcode.split('').map((ch, idx) => {
                      const code = ch.charCodeAt(0);
                      const width = code % 3 === 0 ? 'w-[3px]' : code % 2 === 0 ? 'w-[2px]' : 'w-[1px]';
                      return (
                        <div key={idx} className="flex items-stretch gap-[2px]">
                          <span className={`${width} bg-slate-900`} />
                          <span className="w-[1.5px] bg-slate-700" />
                        </div>
                      );
                    })}
                  </div>
                  <div className="font-mono text-sm font-semibold tracking-[0.22em] text-slate-900">
                    {line.newBarcode}
                  </div>
                </div>
              );
            })}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPrintPreviewOrder(null)}>
              关闭
            </Button>
            <Button
              size="sm"
              onClick={() => {
                pushToast({
                  tone: 'success',
                  title: '条码打印指令已下发',
                  description: `已向本地模拟条码打印机发送 ${printPreviewOrder?.lines.length ?? 0} 张新条码标签。`,
                });
                setPrintPreviewOrder(null);
              }}
            >
              <Printer />
              确认模拟打印
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 仓储同步详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedSync)}
        onOpenChange={(open) => !open && setSelectedSyncId(null)}
        size="md"
        title={`物料仓储同步 · ${inspectedSync?.baseMaterialCode ?? ''}`}
        docNo={inspectedSync?.wmsSkuCode}
        status={
          inspectedSync && (
            <StatusPill tone={SYNC_STATUS_META[inspectedSync.syncStatus].tone} dot>
              {SYNC_STATUS_META[inspectedSync.syncStatus].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedSync && (
            <Button size="xs" onClick={() => handleRetrySingleSync(inspectedSync)}>
              <RefreshCw />
              重新推送 WMS
            </Button>
          )
        }
      >
        {inspectedSync && (
          <div className="space-y-4">
            {inspectedSync.failReason && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">WMS 同步失败原因</div>
                  <div className="mt-0.5">{inspectedSync.failReason}</div>
                </div>
              </div>
            )}
            <DrawerSection title="同步档案概况">
              <DrawerKvGrid
                items={[
                  { label: '基础物料编码', value: inspectedSync.baseMaterialCode, mono: true },
                  { label: '物料名称', value: inspectedSync.materialName },
                  {
                    label: '目标实体仓',
                    value:
                      warehouseMap.get(inspectedSync.physicalWarehouseId)?.name ??
                      inspectedSync.physicalWarehouseId,
                  },
                  { label: 'WMS 货品编码', value: inspectedSync.wmsSkuCode, mono: true },
                  {
                    label: '当前条码',
                    value: materialMap.get(inspectedSync.baseMaterialCode)?.barcode ?? '-',
                    mono: true,
                  },
                  {
                    label: '最近同步时间',
                    value: formatDateTime(inspectedSync.lastSyncedAt),
                    mono: true,
                  },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="模拟推送报文快照 (JSON)">
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                {JSON.stringify(
                  {
                    interface: 'WMS_SKU_MASTER_SYNC',
                    warehouseId: inspectedSync.physicalWarehouseId,
                    skuCode: inspectedSync.baseMaterialCode,
                    wmsSkuCode: inspectedSync.wmsSkuCode,
                    barcode: materialMap.get(inspectedSync.baseMaterialCode)?.barcode,
                    snManaged: materialMap.get(inspectedSync.baseMaterialCode)?.snManaged,
                    batchManaged: materialMap.get(inspectedSync.baseMaterialCode)?.batchManaged,
                    warningThresholdDays:
                      materialMap.get(inspectedSync.baseMaterialCode)?.warningThresholdDays ?? null,
                    syncStatus: inspectedSync.syncStatus,
                    lastSyncedAt: inspectedSync.lastSyncedAt,
                  },
                  null,
                  2,
                )}
              </pre>
            </DrawerSection>
            <DrawerSection title="近期 WMS 接口报文流水">
              <div className="space-y-2">
                {apiLogs
                  .filter((l) => l.refDocNo === inspectedSync.baseMaterialCode)
                  .slice(0, 5)
                  .map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <span className="text-slate-700">{log.payloadSummary}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
                {apiLogs.filter((l) => l.refDocNo === inspectedSync.baseMaterialCode).length === 0 && (
                  <p className="text-xs text-slate-400">点击「重新推送 WMS」后将实时写入接口流水</p>
                )}
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>

      {/* 条码变更单详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedBco)}
        onOpenChange={(open) => !open && setSelectedBcoId(null)}
        size="md"
        title="条码变更单详情"
        docNo={inspectedBco?.changeNo}
        status={
          inspectedBco && (
            <StatusPill tone={BARCODE_ORDER_STATUS_META[inspectedBco.status].tone} dot>
              {BARCODE_ORDER_STATUS_META[inspectedBco.status].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedBco &&
          inspectedBco.status !== 'COMPLETED' && (
            <Button size="xs" onClick={() => handleCompleteBco(inspectedBco)}>
              <CheckCircle2 />
              执行生效并同步WMS
            </Button>
          )
        }
      >
        {inspectedBco && (
          <div className="space-y-4">
            <DrawerSection title="变更单基础信息">
              <DrawerKvGrid
                items={[
                  { label: '变更单号', value: inspectedBco.changeNo, mono: true },
                  { label: '制单操作员', value: inspectedBco.operator },
                  { label: '创建时间', value: formatDateTime(inspectedBco.createdAt), mono: true },
                  { label: '变更原因', value: inspectedBco.reason },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="变更前后条码逐行对比">
              <div className="space-y-2">
                {inspectedBco.lines.map((line) => {
                  const mat = materialMap.get(line.baseMaterialCode);
                  return (
                    <div
                      key={`${line.baseMaterialCode}-${line.newBarcode}`}
                      className="rounded-lg border border-slate-200/80 p-3 text-xs"
                    >
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-[#1664FF]">{line.baseMaterialCode}</span> ·{' '}
                        {mat?.name ?? ''}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <div className="rounded bg-slate-50 px-2.5 py-1.5">
                          <div className="text-[11.5px] text-slate-400">变更前旧条码</div>
                          <div className="font-mono tabular-nums text-slate-500 line-through">
                            {line.oldBarcode}
                          </div>
                        </div>
                        <div className="rounded bg-emerald-50/70 px-2.5 py-1.5">
                          <div className="text-[11.5px] text-emerald-600">变更后新条码</div>
                          <div className="font-mono font-semibold tabular-nums text-emerald-700">
                            {line.newBarcode}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
