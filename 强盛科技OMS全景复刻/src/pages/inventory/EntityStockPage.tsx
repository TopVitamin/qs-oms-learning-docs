import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Database,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type FilterFieldConfig, type ProColumnMeta } from '@/components/oms/ProTable';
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
import { computePhysicalInventorySummaries } from '@/engine/inventoryEngine';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type {
  InventoryLedger,
  PhysicalInventorySummary,
  StockDocument,
  WmsStockReconcileRecord,
} from '@/types';
import {
  DeltaBadge,
  INVENTORY_EVENT_META,
  LOGICAL_TYPE_META,
  RECONCILE_STATUS_META,
  STOCK_DOC_STATUS_META,
  STOCK_DOC_TYPE_META,
  WAREHOUSE_TYPE_LABEL,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface EnrichedPhysicalSummary extends PhysicalInventorySummary {
  rowId: string;
  warehouseName: string;
  warehouseCode: string;
  warehouseType: string;
  materialName: string;
  goodLogicalInventoryId?: string;
  isLowSafety: boolean;
}

export default function EntityStockPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('stock');
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilters, setStockFilters] = useState<Record<string, unknown>>({});
  const [stockStatusTab, setStockStatusTab] = useState('ALL');

  const [ledgerFilters, setLedgerFilters] = useState<Record<string, unknown>>({});
  const [ledgerSearch, setLedgerSearch] = useState('');

  const [reconcileTab, setReconcileTab] = useState('ALL');
  const [reconcileDialogOpen, setReconcileDialogOpen] = useState(false);
  const [reconcileWhId, setReconcileWhId] = useState<string>('WH-EC-SH');
  const [adjustedRecordMap, setAdjustedRecordMap] = useState<
    Record<string, { docId: string; docNo: string }>
  >({});

  // 安全库存编辑弹窗
  const [safetyTarget, setSafetyTarget] = useState<EnrichedPhysicalSummary | null>(null);
  const [safetyInput, setSafetyInput] = useState('');

  // 实体仓详情抽屉
  const [inspectRow, setInspectRow] = useState<EnrichedPhysicalSummary | null>(null);

  const pwMap = useMemo(
    () => new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w])),
    [omsState.master.physicalWarehouses],
  );
  const lwMap = useMemo(
    () => new Map(omsState.master.logicalWarehouses.map((w) => [w.id, w])),
    [omsState.master.logicalWarehouses],
  );
  const matMap = useMemo(
    () => new Map(omsState.product.baseMaterials.map((m) => [m.code, m])),
    [omsState.product.baseMaterials],
  );

  // 1. 实体仓聚合数据
  const enrichedSummaries = useMemo<EnrichedPhysicalSummary[]>(() => {
    const raw = computePhysicalInventorySummaries(omsState);
    return raw.map((item) => {
      const pw = pwMap.get(item.physicalWarehouseId);
      const mat = matMap.get(item.baseMaterialCode);
      const goodInv = omsState.inventory.logicalInventories.find(
        (li) =>
          li.physicalWarehouseId === item.physicalWarehouseId &&
          li.baseMaterialCode === item.baseMaterialCode &&
          li.logicalType === 'GOOD_SUPPLY',
      );
      return {
        ...item,
        rowId: `${item.physicalWarehouseId}::${item.baseMaterialCode}`,
        warehouseName: pw?.name ?? item.physicalWarehouseId,
        warehouseCode: pw?.code ?? item.physicalWarehouseId,
        warehouseType: pw?.type ?? 'CENTRAL_WAREHOUSE',
        materialName: mat?.name ?? item.baseMaterialCode,
        goodLogicalInventoryId: goodInv?.id,
        isLowSafety: item.safetyStockQty > 0 && item.availableQty < item.safetyStockQty,
      };
    });
  }, [omsState, pwMap, matMap]);

  const filteredSummaries = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    const whFilter = String(stockFilters.physicalWarehouseId ?? '');
    const matFilter = String(stockFilters.baseMaterialCode ?? '');
    return enrichedSummaries.filter((row) => {
      if (stockStatusTab === 'LOW_SAFETY' && !row.isLowSafety) return false;
      if (stockStatusTab === 'HAS_DEFECT' && row.defectiveOnHandQty <= 0) return false;
      if (stockStatusTab === 'HAS_TRANSIT' && row.inTransitQty <= 0) return false;
      if (whFilter && row.physicalWarehouseId !== whFilter) return false;
      if (matFilter && row.baseMaterialCode !== matFilter) return false;
      if (q) {
        const hay = `${row.warehouseName} ${row.warehouseCode} ${row.baseMaterialCode} ${row.materialName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedSummaries, stockSearch, stockFilters, stockStatusTab]);

  // 顶部 KPI 聚合
  const kpiStats = useMemo(() => {
    const totalOnHand = enrichedSummaries.reduce((s, r) => s + r.onHandQty, 0);
    const totalAvailable = enrichedSummaries.reduce((s, r) => s + r.availableQty, 0);
    const totalInTransit = enrichedSummaries.reduce((s, r) => s + r.inTransitQty, 0);
    const diffPending = omsState.inventory.wmsReconcileRecords.filter(
      (r) => r.status === 'DIFF_PENDING' && !adjustedRecordMap[r.id],
    ).length;
    const lowSafetyCount = enrichedSummaries.filter((r) => r.isLowSafety).length;
    return { totalOnHand, totalAvailable, totalInTransit, diffPending, lowSafetyCount };
  }, [enrichedSummaries, omsState.inventory.wmsReconcileRecords, adjustedRecordMap]);

  // 实体出入库单数据
  const entityStockDocs = useMemo(
    () =>
      omsState.inventory.stockDocuments.filter((d) =>
        ['PURCHASE_IN', 'TRANSFER_OUT', 'TRANSFER_IN', 'STOCKTAKE', 'GOOD_TO_DEFECTIVE', 'OTHER_IN', 'OTHER_OUT'].includes(
          d.docType,
        ),
      ),
    [omsState.inventory.stockDocuments],
  );

  // 实体变动流水筛选
  const filteredLedgers = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const whFilter = String(ledgerFilters.physicalWarehouseId ?? '');
    const eventFilter = String(ledgerFilters.eventType ?? '');
    return omsState.inventory.ledgers.filter((l) => {
      if (whFilter && l.physicalWarehouseId !== whFilter) return false;
      if (eventFilter && l.eventType !== eventFilter) return false;
      if (q) {
        const hay = `${l.ledgerNo} ${l.baseMaterialCode} ${l.refDoc.docNo} ${l.remark ?? ''} ${l.operator}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [omsState.inventory.ledgers, ledgerSearch, ledgerFilters]);

  // WMS 日终对账记录筛选
  const filteredReconcileRecords = useMemo(() => {
    return omsState.inventory.wmsReconcileRecords.filter((rec) => {
      const effectiveStatus = adjustedRecordMap[rec.id] ? 'ADJUSTED' : rec.status;
      if (reconcileTab !== 'ALL' && effectiveStatus !== reconcileTab) return false;
      return true;
    });
  }, [omsState.inventory.wmsReconcileRecords, reconcileTab, adjustedRecordMap]);

  const handleOpenSafetyDialog = (row: EnrichedPhysicalSummary) => {
    setSafetyTarget(row);
    setSafetyInput(String(row.safetyStockQty));
  };

  const handleSaveSafetyStock = () => {
    if (!safetyTarget?.goodLogicalInventoryId) return;
    const parsed = Number(safetyInput);
    if (!Number.isInteger(parsed) || parsed < 0) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_UPDATE_SAFETY_STOCK',
        logicalInventoryId: safetyTarget.goodLogicalInventoryId,
        safetyStockQty: parsed,
        operator: '仓储运营主管',
      },
      '安全库存阈值已更新',
    );
    if (res.ok) {
      setSafetyTarget(null);
    }
  };

  const handleRunWmsReconcile = () => {
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_WMS_RECONCILE',
        physicalWarehouseId: reconcileWhId,
        operator: '仓储对账专员',
      },
      'WMS日终库存对账已完成',
    );
    if (res.ok) {
      setReconcileDialogOpen(false);
      setActiveTab('reconcile');
    }
  };

  const handleGenerateAdjustFromDiff = (rec: WmsStockReconcileRecord) => {
    const goodInv = omsState.inventory.logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === rec.physicalWarehouseId &&
        li.baseMaterialCode === rec.baseMaterialCode &&
        li.logicalType === 'GOOD_SUPPLY',
    );
    if (!goodInv) return;
    const targetCounted = Math.max(
      goodInv.reservedQty + goodInv.frozenQty,
      goodInv.onHandQty + rec.diffQty,
    );
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_STOCKTAKE_ADJUST',
        logicalWarehouseId: goodInv.logicalWarehouseId,
        baseMaterialCode: rec.baseMaterialCode,
        countedQty: targetCounted,
        reconcileRecordId: rec.id,
        reason: `WMS日终对账单 ${rec.reconcileNo} 差异(${rec.diffQty})一键调整过账`,
        operator: '仓储对账专员',
      },
      `已按对账差异生成调整单并完成平账`,
    );
    if (res.ok && res.primaryDoc) {
      setAdjustedRecordMap((prev) => ({
        ...prev,
        [rec.id]: { docId: res.primaryDoc!.docId, docNo: res.primaryDoc!.docNo },
      }));
    }
  };

  // ==================== 列定义 ====================

  const stockColumns = useMemo<ColumnDef<EnrichedPhysicalSummary>[]>(
    () => [
      {
        id: 'warehouse',
        accessorKey: 'warehouseName',
        header: '实体仓',
        size: 190,
        meta: { headerLabel: '实体仓' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{row.original.warehouseName}</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="font-mono text-[11px] text-slate-400">
                {row.original.warehouseCode}
              </span>
              <span className="rounded bg-slate-100 px-1 py-0 text-[11.5px] text-slate-500">
                {WAREHOUSE_TYPE_LABEL[row.original.warehouseType] ?? row.original.warehouseType}
              </span>
            </div>
          </div>
        ),
      },
      {
        id: 'material',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 200,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'onHandQty',
        accessorKey: 'onHandQty',
        header: '实物总计',
        size: 96,
        meta: { numeric: true, headerLabel: '实物总计' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => formatNumber(row.original.onHandQty),
      },
      {
        id: 'goodOnHandQty',
        accessorKey: 'goodOnHandQty',
        header: '正品实物',
        size: 92,
        meta: { numeric: true, headerLabel: '正品实物' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="text-slate-700">{formatNumber(row.original.goodOnHandQty)}</span>
        ),
      },
      {
        id: 'promoOnHandQty',
        accessorKey: 'promoOnHandQty',
        header: '备货实物',
        size: 92,
        meta: { numeric: true, headerLabel: '备货实物' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.promoOnHandQty)}</span>
        ),
      },
      {
        id: 'defectiveOnHandQty',
        accessorKey: 'defectiveOnHandQty',
        header: '残次实物',
        size: 92,
        meta: { numeric: true, headerLabel: '残次实物' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className={row.original.defectiveOnHandQty > 0 ? 'text-[#CB2634] font-semibold' : 'text-[#86909C]'}>
            {formatNumber(row.original.defectiveOnHandQty)}
          </span>
        ),
      },
      {
        id: 'availableQty',
        accessorKey: 'availableQty',
        header: '净可用',
        size: 92,
        meta: { numeric: true, headerLabel: '净可用' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className={row.original.isLowSafety ? 'text-[#CB2634] font-semibold' : 'text-[#1664FF] font-semibold'}>
            {formatNumber(row.original.availableQty)}
          </span>
        ),
      },
      {
        id: 'reservedQty',
        accessorKey: 'reservedQty',
        header: '预占',
        size: 82,
        meta: { numeric: true, headerLabel: '预占' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.reservedQty)}</span>
        ),
      },
      {
        id: 'frozenQty',
        accessorKey: 'frozenQty',
        header: '冻结',
        size: 82,
        meta: { numeric: true, headerLabel: '冻结' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.frozenQty)}</span>
        ),
      },
      {
        id: 'inTransitQty',
        accessorKey: 'inTransitQty',
        header: '在途',
        size: 82,
        meta: { numeric: true, headerLabel: '在途' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.inTransitQty)}</span>
        ),
      },
      {
        id: 'safetyStockQty',
        accessorKey: 'safetyStockQty',
        header: '安全水位',
        size: 96,
        meta: { numeric: true, headerLabel: '安全水位' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <span className="text-[#86909C]">{formatNumber(row.original.safetyStockQty)}</span>
        ),
      },
      {
        id: 'status',
        header: '水位健康',
        size: 108,
        enableSorting: false,
        meta: { headerLabel: '水位健康', csvFormatter: (r) => (r.isLowSafety ? '低于安全库存' : '水位正常') } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) =>
          row.original.isLowSafety ? (
            <StatusPill tone="warning" dot size="sm">
              低水位预警
            </StatusPill>
          ) : (
            <StatusPill tone="success" dot size="sm">
              水位健康
            </StatusPill>
          ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 148,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EnrichedPhysicalSummary>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'inspect',
                label: '构成',
                tone: 'primary',
                onClick: () => setInspectRow(row.original),
              },
              {
                key: 'safety',
                label: '安全线',
                disabled: !row.original.goodLogicalInventoryId,
                onClick: () => handleOpenSafetyDialog(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const stockDocColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '出入库单号',
        size: 175,
        meta: { mono: true, headerLabel: '出入库单号' } satisfies ProColumnMeta<StockDocument>,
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
        id: 'docType',
        accessorKey: 'docType',
        header: '单据类型',
        size: 130,
        meta: { headerLabel: '单据类型' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => {
          const m = STOCK_DOC_TYPE_META[row.original.docType];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'warehouse',
        accessorKey: 'physicalWarehouseId',
        header: '实体仓',
        size: 170,
        meta: { headerLabel: '实体仓' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId,
      },
      {
        id: 'linesSummary',
        header: '物料与件数摘要',
        size: 240,
        meta: {
          headerLabel: '物料明细',
          csvFormatter: (r) => r.lines.map((l) => `${l.baseMaterialCode}×${l.qty}`).join('; '),
        } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs">
            {row.original.lines.map((l, idx) => (
              <div key={idx} className="flex items-center gap-2 font-mono">
                <span className="text-slate-800">{l.baseMaterialCode}</span>
                <DeltaBadge value={l.qty} />
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'refDoc',
        header: '关联上游单据',
        size: 165,
        meta: { headerLabel: '关联单据', csvFormatter: (r) => r.refDoc?.docNo ?? '-' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) =>
          row.original.refDoc ? (
            <DocLink
              docNo={row.original.refDoc.docNo}
              docRef={row.original.refDoc}
              size="xs"
              onOpen={(ref) => openDocDrawer(ref)}
            />
          ) : (
            <span className="text-slate-400">-</span>
          ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '状态',
        size: 100,
        meta: { headerLabel: '状态' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => {
          const m = STOCK_DOC_STATUS_META[row.original.status];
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
        header: '操作人 / 时间',
        size: 165,
        meta: { headerLabel: '操作人/时间' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs text-slate-800">{row.original.operator}</div>
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {formatDateTime(row.original.createdAt)}
            </div>
          </div>
        ),
      },
    ],
    [pwMap],
  );

  const ledgerColumns = useMemo<ColumnDef<InventoryLedger>[]>(
    () => [
      {
        id: 'ledgerNo',
        accessorKey: 'ledgerNo',
        header: '流水号 / 时间',
        size: 168,
        meta: { mono: true, headerLabel: '流水号' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-medium text-slate-800">{row.original.ledgerNo}</div>
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {formatDateTime(row.original.createdAt)}
            </div>
          </div>
        ),
      },
      {
        id: 'eventType',
        accessorKey: 'eventType',
        header: '异动事件',
        size: 132,
        meta: { headerLabel: '异动事件' } satisfies ProColumnMeta<InventoryLedger>,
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
        id: 'warehouse',
        accessorKey: 'physicalWarehouseId',
        header: '实体仓 / 逻辑仓',
        size: 190,
        meta: { headerLabel: '仓库' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-800">
              {pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId}
            </div>
            <div className="truncate font-mono text-[11px] text-slate-400">
              {lwMap.get(row.original.logicalWarehouseId)?.name ?? row.original.logicalWarehouseId}
            </div>
          </div>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '物料编码',
        size: 128,
        meta: { mono: true, headerLabel: '物料编码' } satisfies ProColumnMeta<InventoryLedger>,
      },
      {
        id: 'deltaOnHand',
        accessorKey: 'deltaOnHand',
        header: '实物Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '实物变动' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaOnHand} />,
      },
      {
        id: 'deltaReserved',
        accessorKey: 'deltaReserved',
        header: '预占Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '预占变动' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaReserved} />,
      },
      {
        id: 'deltaFrozen',
        accessorKey: 'deltaFrozen',
        header: '冻结Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '冻结变动' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaFrozen} />,
      },
      {
        id: 'deltaInTransit',
        accessorKey: 'deltaInTransit',
        header: '在途Δ',
        size: 76,
        meta: { numeric: true, headerLabel: '在途变动' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaInTransit} />,
      },
      {
        id: 'afterAvailable',
        accessorKey: 'afterAvailable',
        header: '结余可用',
        size: 88,
        meta: { numeric: true, headerLabel: '结余可用' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#1D2129]">{formatNumber(row.original.afterAvailable)}</span>
        ),
      },
      {
        id: 'refDoc',
        header: '关联单号',
        size: 158,
        meta: { headerLabel: '关联单号', csvFormatter: (r) => r.refDoc.docNo } satisfies ProColumnMeta<InventoryLedger>,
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
        id: 'remark',
        accessorKey: 'remark',
        header: '说明 / 操作人',
        size: 200,
        meta: { headerLabel: '说明' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-xs text-slate-700">{row.original.remark ?? '-'}</div>
            <div className="text-[11px] text-slate-400">{row.original.operator}</div>
          </div>
        ),
      },
    ],
    [pwMap, lwMap],
  );

  const reconcileColumns = useMemo<ColumnDef<WmsStockReconcileRecord>[]>(
    () => [
      {
        id: 'reconcileNo',
        accessorKey: 'reconcileNo',
        header: '对账单号',
        size: 158,
        meta: { mono: true, headerLabel: '对账单号' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
      },
      {
        id: 'reconcileDate',
        accessorKey: 'reconcileDate',
        header: '对账日期',
        size: 112,
        meta: { mono: true, headerLabel: '对账日期' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
      },
      {
        id: 'warehouse',
        accessorKey: 'physicalWarehouseId',
        header: '实体仓',
        size: 172,
        meta: { headerLabel: '实体仓' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) =>
          pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId,
      },
      {
        id: 'material',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 185,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {matMap.get(row.original.baseMaterialCode)?.name ?? '-'}
            </div>
          </div>
        ),
      },
      {
        id: 'omsOnHandQty',
        accessorKey: 'omsOnHandQty',
        header: 'OMS账面实物',
        size: 112,
        meta: { numeric: true, headerLabel: 'OMS账面实物' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => formatNumber(row.original.omsOnHandQty),
      },
      {
        id: 'wmsOnHandQty',
        accessorKey: 'wmsOnHandQty',
        header: 'WMS实盘实物',
        size: 112,
        meta: { numeric: true, headerLabel: 'WMS实盘实物' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => formatNumber(row.original.wmsOnHandQty),
      },
      {
        id: 'diffQty',
        accessorKey: 'diffQty',
        header: '账实差异',
        size: 96,
        meta: { numeric: true, headerLabel: '账实差异' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => <DeltaBadge value={row.original.diffQty} />,
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '对账状态',
        size: 118,
        meta: { headerLabel: '对账状态' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => {
          const effective = adjustedRecordMap[row.original.id] ? 'ADJUSTED' : row.original.status;
          const m = RECONCILE_STATUS_META[effective];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'adjustDoc',
        header: '关联调整单',
        size: 165,
        meta: { headerLabel: '关联调整单' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => {
          const generated = adjustedRecordMap[row.original.id];
          if (generated) {
            return (
              <DocLink
                docNo={generated.docNo}
                docType="STOCK_DOC"
                docId={generated.docId}
                size="xs"
                onOpen={(ref) => openDocDrawer(ref)}
              />
            );
          }
          if (row.original.adjustDocId) {
            const doc = omsState.inventory.stockDocuments.find(
              (d) => d.id === row.original.adjustDocId,
            );
            return (
              <DocLink
                docNo={doc?.docNo ?? row.original.adjustDocId}
                docType="STOCK_DOC"
                docId={row.original.adjustDocId}
                size="xs"
                onOpen={(ref) => openDocDrawer(ref)}
              />
            );
          }
          return <span className="text-slate-400">-</span>;
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 168,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<WmsStockReconcileRecord>,
        cell: ({ row }) => {
          const isPending =
            row.original.status === 'DIFF_PENDING' && !adjustedRecordMap[row.original.id];
          if (!isPending) {
            return (
              <span className="inline-flex items-center gap-1 text-xs text-[#4E5969]">
                <CheckCircle2 className="size-3.5 text-[#1664FF]" />
                已平账
              </span>
            );
          }
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'adjust',
                  label: '生成盘点调整单',
                  tone: 'primary',
                  onClick: () => handleGenerateAdjustFromDiff(row.original),
                },
              ]}
            />
          );
        },
      },
    ],
    [pwMap, matMap, adjustedRecordMap, omsState.inventory.stockDocuments],
  );

  const stockFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'physicalWarehouseId',
        label: '实体仓',
        type: 'select',
        options: omsState.master.physicalWarehouses.map((w) => ({
          label: w.name,
          value: w.id,
        })),
      },
      {
        key: 'baseMaterialCode',
        label: '基础物料',
        type: 'select',
        options: omsState.product.baseMaterials.map((m) => ({
          label: `${m.code} · ${m.name}`,
          value: m.code,
        })),
      },
    ],
    [omsState.master.physicalWarehouses, omsState.product.baseMaterials],
  );

  const ledgerFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'physicalWarehouseId',
        label: '实体仓',
        type: 'select',
        options: omsState.master.physicalWarehouses.map((w) => ({
          label: w.name,
          value: w.id,
        })),
      },
      {
        key: 'eventType',
        label: '异动事件',
        type: 'select',
        options: Object.entries(INVENTORY_EVENT_META).map(([k, v]) => ({
          label: v.label,
          value: k,
        })),
      },
    ],
    [omsState.master.physicalWarehouses],
  );

  // 实体仓抽屉明细
  const inspectDrawerDetails = useMemo(() => {
    if (!inspectRow) return null;
    const logicalRows = omsState.inventory.logicalInventories.filter(
      (li) =>
        li.physicalWarehouseId === inspectRow.physicalWarehouseId &&
        li.baseMaterialCode === inspectRow.baseMaterialCode,
    );
    const ledgers = omsState.inventory.ledgers
      .filter(
        (l) =>
          l.physicalWarehouseId === inspectRow.physicalWarehouseId &&
          l.baseMaterialCode === inspectRow.baseMaterialCode,
      )
      .slice(0, 15);
    const reconciles = omsState.inventory.wmsReconcileRecords.filter(
      (r) =>
        r.physicalWarehouseId === inspectRow.physicalWarehouseId &&
        r.baseMaterialCode === inspectRow.baseMaterialCode,
    );
    return { logicalRows, ledgers, reconciles };
  }, [inspectRow, omsState]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="实体仓库存与对账"
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => setReconcileDialogOpen(true)}
          >
            <ClipboardCheck className="size-3.5" />
            发起WMS日终库存对账
          </Button>
        }
      />

      {/* 4 Tab 主工作区 */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="stock" icon={<Database />} badge={enrichedSummaries.length}>
            实体仓库存六口径聚合
          </TabsTrigger>
          <TabsTrigger value="docs" badge={entityStockDocs.length}>
            实体出入库单
          </TabsTrigger>
          <TabsTrigger value="ledgers" badge={omsState.inventory.ledgers.length}>
            实体变动流水
          </TabsTrigger>
          <TabsTrigger
            value="reconcile"
            badge={kpiStats.diffPending > 0 ? kpiStats.diffPending : omsState.inventory.wmsReconcileRecords.length}
            badgeTone={kpiStats.diffPending > 0 ? 'danger' : 'neutral'}
          >
            WMS日终库存对账
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <ProTable
            tableId="inventory-entity-stock"
            data={filteredSummaries}
            columns={stockColumns}
            getRowId={(r) => r.rowId}
            pinnedLeft={['warehouse', 'material']}
            pinnedRight={['actions']}
            searchPlaceholder="检索实体仓名称、编码或物料 SKU..."
            searchValue={stockSearch}
            onSearchChange={setStockSearch}
            filterFields={stockFilterFields}
            filterValues={stockFilters}
            onFilterChange={setStockFilters}
            onResetFilters={() => {
              setStockSearch('');
              setStockFilters({});
              setStockStatusTab('ALL');
            }}
            statusTabs={[
              { key: 'ALL', label: '全部仓品', count: enrichedSummaries.length },
              {
                key: 'LOW_SAFETY',
                label: '低于安全库存',
                count: enrichedSummaries.filter((r) => r.isLowSafety).length,
                tone: 'warning',
              },
              {
                key: 'HAS_DEFECT',
                label: '含残次实物',
                count: enrichedSummaries.filter((r) => r.defectiveOnHandQty > 0).length,
                tone: 'danger',
              },
              {
                key: 'HAS_TRANSIT',
                label: '有在途到货',
                count: enrichedSummaries.filter((r) => r.inTransitQty > 0).length,
                tone: 'info',
              },
            ]}
            activeStatusTab={stockStatusTab}
            onStatusTabChange={setStockStatusTab}
            enableCsvExport
            csvFileName="实体仓库存六口径聚合"
            onRowClick={(row) => setInspectRow(row)}
          />
        </TabsContent>

        <TabsContent value="docs">
          <ProTable
            tableId="inventory-entity-docs"
            data={entityStockDocs}
            columns={stockDocColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索出入库单号、物料编码或原因..."
            enableCsvExport
            csvFileName="实体出入库单"
          />
        </TabsContent>

        <TabsContent value="ledgers">
          <ProTable
            tableId="inventory-entity-ledgers"
            data={filteredLedgers}
            columns={ledgerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索流水号、物料编码、关联单号或备注..."
            searchValue={ledgerSearch}
            onSearchChange={setLedgerSearch}
            filterFields={ledgerFilterFields}
            filterValues={ledgerFilters}
            onFilterChange={setLedgerFilters}
            onResetFilters={() => {
              setLedgerSearch('');
              setLedgerFilters({});
            }}
            enableCsvExport
            csvFileName="实体库存变动流水"
          />
        </TabsContent>

        <TabsContent value="reconcile">
          <ProTable
            tableId="inventory-wms-reconcile"
            data={filteredReconcileRecords}
            columns={reconcileColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索对账单号、实体仓或物料编码..."
            statusTabs={[
              { key: 'ALL', label: '全部对账记录', count: omsState.inventory.wmsReconcileRecords.length },
              {
                key: 'DIFF_PENDING',
                label: '差异待处理',
                count: kpiStats.diffPending,
                tone: 'danger',
              },
              {
                key: 'MATCHED',
                label: '账实一致',
                count: omsState.inventory.wmsReconcileRecords.filter((r) => r.status === 'MATCHED').length,
                tone: 'success',
              },
              {
                key: 'ADJUSTED',
                label: '已调账平账',
                count: omsState.inventory.wmsReconcileRecords.filter(
                  (r) => r.status === 'ADJUSTED' || Boolean(adjustedRecordMap[r.id]),
                ).length,
                tone: 'info',
              },
            ]}
            activeStatusTab={reconcileTab}
            onStatusTabChange={setReconcileTab}
            enableCsvExport
            csvFileName="WMS日终库存对账"
            toolbarExtra={
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setReconcileDialogOpen(true)}
              >
                <ClipboardCheck className="size-3 text-[#1664FF]" />
                模拟新跑WMS对账
              </Button>
            }
          />
        </TabsContent>
      </Tabs>

      {/* 发起 WMS 日终库存对账弹窗 */}
      <Dialog open={reconcileDialogOpen} onOpenChange={setReconcileDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>发起 WMS 日终库存对账</DialogTitle>
            <DialogDescription>
              拉取目标实体仓 WMS 日终实盘快照并与 OMS 六口径账面逐 SKU 比对，差异项将自动生成待审调整单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                选择对账实体仓
              </label>
              <Select value={reconcileWhId} onValueChange={setReconcileWhId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {omsState.master.physicalWarehouses.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}（{w.code}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 p-2.5 text-xs text-amber-800">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                <span>
                  沙箱演练提示：系统将模拟比对所选仓全部在库 SKU，并在首条高库存物料上注入 -1 实盘差异以演示自动生成差异调整单闭环。
                </span>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setReconcileDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleRunWmsReconcile}>
              立即执行对账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 修改安全库存阈值弹窗 */}
      <Dialog open={Boolean(safetyTarget)} onOpenChange={(o) => !o && setSafetyTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>调整安全库存警戒线</DialogTitle>
            <DialogDescription>
              修改正品供货逻辑仓的安全库存后，将立即重算全网店铺可售镜像（扣除安全水位防超卖）。
            </DialogDescription>
          </DialogHeader>
          {safetyTarget && (
            <DialogBody className="space-y-3">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">实体仓</span>
                  <span className="font-medium text-slate-900">{safetyTarget.warehouseName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">基础物料</span>
                  <span className="font-mono font-semibold text-[#1664FF]">
                    {safetyTarget.baseMaterialCode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">当前净可用 / 原安全线</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatNumber(safetyTarget.availableQty)} / {formatNumber(safetyTarget.safetyStockQty)} 件
                  </span>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  新安全库存数量（非负整数）
                </label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  mono
                  value={safetyInput}
                  onChange={(e) => setSafetyInput(e.target.value)}
                  className="text-right tabular-nums"
                  rightSlot={<span className="text-xs text-slate-400">件</span>}
                />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setSafetyTarget(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={
                !Number.isInteger(Number(safetyInput)) || Number(safetyInput) < 0
              }
              onClick={handleSaveSafetyStock}
            >
              保存并重算镜像
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 实体仓仓品构成与对账抽屉 */}
      <DetailDrawer
        open={Boolean(inspectRow)}
        onOpenChange={(o) => !o && setInspectRow(null)}
        size="lg"
        title={inspectRow ? `${inspectRow.warehouseName} · 库存构成` : '实体仓库存详情'}
        docNo={inspectRow?.baseMaterialCode}
        subtitle={inspectRow?.materialName}
        status={
          inspectRow?.isLowSafety ? (
            <StatusPill tone="warning" dot>
              低于安全库存
            </StatusPill>
          ) : (
            <StatusPill tone="success" dot>
              水位健康
            </StatusPill>
          )
        }
      >
        {inspectRow && inspectDrawerDetails && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {[
                { label: '实物总计', value: inspectRow.onHandQty, cls: 'text-[#1D2129]' },
                { label: '净可用', value: inspectRow.availableQty, cls: 'text-[#1664FF]' },
                { label: '预占', value: inspectRow.reservedQty, cls: 'text-[#4E5969]' },
                { label: '冻结', value: inspectRow.frozenQty, cls: 'text-[#4E5969]' },
                { label: '在途', value: inspectRow.inTransitQty, cls: 'text-[#4E5969]' },
                { label: '安全水位', value: inspectRow.safetyStockQty, cls: 'text-[#4E5969]' },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2"
                >
                  <div className="text-[11px] text-slate-400">{m.label}</div>
                  <div className={cn('mt-1 font-mono text-base font-semibold tabular-nums text-right', m.cls)}>
                    {formatNumber(m.value)}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
                下属逻辑仓分布（正品 + 备货 + 残次 = 实体仓实物守恒）
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/60 text-[11px] font-medium text-slate-500">
                    <th className="px-3 py-2 text-left">逻辑仓</th>
                    <th className="px-3 py-2 text-left">仓类</th>
                    <th className="px-3 py-2 text-right">实物</th>
                    <th className="px-3 py-2 text-right">可用</th>
                    <th className="px-3 py-2 text-right">预占</th>
                    <th className="px-3 py-2 text-right">冻结</th>
                    <th className="px-3 py-2 text-right">在途</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectDrawerDetails.logicalRows.map((li) => {
                    const meta = LOGICAL_TYPE_META[li.logicalType];
                    return (
                      <tr key={li.id}>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {lwMap.get(li.logicalWarehouseId)?.name ?? li.logicalWarehouseId}
                        </td>
                        <td className="px-3 py-2">
                          <StatusPill tone={meta.tone} size="sm">
                            {meta.shortLabel}
                          </StatusPill>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">
                          {formatNumber(li.onHandQty)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#1664FF] font-semibold">
                          {li.logicalType === 'DEFECTIVE' ? '0' : formatNumber(li.availableQty)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                          {formatNumber(li.reservedQty)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                          {formatNumber(li.frozenQty)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#4E5969]">
                          {formatNumber(li.inTransitQty)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
                近期仓内异动流水（{inspectDrawerDetails.ledgers.length} 条）
              </div>
              {inspectDrawerDetails.ledgers.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">暂无该仓品异动记录</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {inspectDrawerDetails.ledgers.map((l) => {
                    const ev = INVENTORY_EVENT_META[l.eventType];
                    return (
                      <div key={l.id} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <StatusPill tone={ev.tone} size="sm">
                              {ev.label}
                            </StatusPill>
                            <DocLink
                              docNo={l.refDoc.docNo}
                              docRef={l.refDoc}
                              size="xs"
                              onOpen={(ref) => openDocDrawer(ref)}
                            />
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-400">
                            {l.remark ?? l.ledgerNo}
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-[11px] text-slate-400">实物</span>
                            <DeltaBadge value={l.deltaOnHand} />
                            <span className="text-[11px] text-slate-400">预占</span>
                            <DeltaBadge value={l.deltaReserved} />
                          </div>
                          <div className="text-[11.5px] text-slate-400">{formatDateTime(l.createdAt)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
