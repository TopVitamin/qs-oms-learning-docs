import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftRight,
  Container,
  Unlock,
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
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type {
  InventoryLedger,
  LogicalInventory,
  PhysicalStockoutAlert,
  StockDocument,
} from '@/types';
import {
  DeltaBadge,
  INVENTORY_EVENT_META,
  LOGICAL_TYPE_META,
  STOCKOUT_STATUS_META,
  STOCK_DOC_STATUS_META,
  STOCK_DOC_TYPE_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface EnrichedLogicalRow extends LogicalInventory {
  logicalName: string;
  logicalCode: string;
  physicalName: string;
  materialName: string;
  isLowSafety: boolean;
  isConserved: boolean;
}

export default function LogicStockPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('ledger-book');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});

  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerFilters, setLedgerFilters] = useState<Record<string, unknown>>({});
  const [stockoutTab, setStockoutTab] = useState('ALL');

  // 快捷正转次弹窗
  const [defectDialogOpen, setDefectDialogOpen] = useState(false);
  const [defectPwId, setDefectPwId] = useState('WH-EC-SH');
  const [defectMaterialCode, setDefectMaterialCode] = useState('QS-GAN-140W');
  const [defectQty, setDefectQty] = useState('1');
  const [defectReason, setDefectReason] = useState('库内质检包装破损，快捷正转次报残');

  // 逻辑仓详情抽屉
  const [inspectRow, setInspectRow] = useState<EnrichedLogicalRow | null>(null);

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

  // 15 个逻辑仓全量六口径账本
  const enrichedRows = useMemo<EnrichedLogicalRow[]>(
    () =>
      omsState.inventory.logicalInventories.map((li) => {
        const lw = lwMap.get(li.logicalWarehouseId);
        const pw = pwMap.get(li.physicalWarehouseId);
        const mat = matMap.get(li.baseMaterialCode);
        const expectedAvail = Math.max(0, li.onHandQty - li.reservedQty - li.frozenQty);
        return {
          ...li,
          logicalName: lw?.name ?? li.logicalWarehouseId,
          logicalCode: lw?.code ?? li.logicalWarehouseId,
          physicalName: pw?.name ?? li.physicalWarehouseId,
          materialName: mat?.name ?? li.baseMaterialCode,
          isLowSafety:
            li.logicalType === 'GOOD_SUPPLY' &&
            li.safetyStockQty > 0 &&
            li.availableQty < li.safetyStockQty,
          isConserved: li.availableQty === expectedAvail,
        };
      }),
    [omsState.inventory.logicalInventories, lwMap, pwMap, matMap],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pwFilter = String(filters.physicalWarehouseId ?? '');
    const lwFilter = String(filters.logicalWarehouseId ?? '');
    const matFilter = String(filters.baseMaterialCode ?? '');
    return enrichedRows.filter((row) => {
      if (statusTab === 'GOOD_SUPPLY' && row.logicalType !== 'GOOD_SUPPLY') return false;
      if (statusTab === 'PROMO_RESERVE' && row.logicalType !== 'PROMO_RESERVE') return false;
      if (statusTab === 'DEFECTIVE' && row.logicalType !== 'DEFECTIVE') return false;
      if (statusTab === 'LOW_SAFETY' && !row.isLowSafety) return false;
      if (pwFilter && row.physicalWarehouseId !== pwFilter) return false;
      if (lwFilter && row.logicalWarehouseId !== lwFilter) return false;
      if (matFilter && row.baseMaterialCode !== matFilter) return false;
      if (q) {
        const hay = `${row.logicalName} ${row.logicalCode} ${row.physicalName} ${row.baseMaterialCode} ${row.materialName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, statusTab, search, filters]);

  const kpiStats = useMemo(() => {
    const goodAvail = enrichedRows
      .filter((r) => r.logicalType === 'GOOD_SUPPLY')
      .reduce((s, r) => s + r.availableQty, 0);
    const promoOnHand = enrichedRows
      .filter((r) => r.logicalType === 'PROMO_RESERVE')
      .reduce((s, r) => s + r.onHandQty, 0);
    const defectOnHand = enrichedRows
      .filter((r) => r.logicalType === 'DEFECTIVE')
      .reduce((s, r) => s + r.onHandQty, 0);
    const activeStockouts = omsState.inventory.stockoutAlerts.filter(
      (a) => a.status === 'ACTIVE',
    ).length;
    return {
      logicalCount: omsState.master.logicalWarehouses.length,
      goodAvail,
      promoOnHand,
      defectOnHand,
      activeStockouts,
    };
  }, [enrichedRows, omsState.inventory.stockoutAlerts, omsState.master.logicalWarehouses.length]);

  const logicDocs = useMemo(
    () =>
      omsState.inventory.stockDocuments.filter(
        (d) => Boolean(d.fromLogicalWarehouseId) || Boolean(d.toLogicalWarehouseId),
      ),
    [omsState.inventory.stockDocuments],
  );

  const filteredLedgers = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const lwFilter = String(ledgerFilters.logicalWarehouseId ?? '');
    const evFilter = String(ledgerFilters.eventType ?? '');
    return omsState.inventory.ledgers.filter((l) => {
      if (lwFilter && l.logicalWarehouseId !== lwFilter) return false;
      if (evFilter && l.eventType !== evFilter) return false;
      if (q) {
        const hay = `${l.ledgerNo} ${l.logicalWarehouseId} ${l.baseMaterialCode} ${l.refDoc.docNo} ${l.remark ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [omsState.inventory.ledgers, ledgerSearch, ledgerFilters]);

  const filteredStockouts = useMemo(() => {
    return omsState.inventory.stockoutAlerts.filter((a) => {
      if (stockoutTab !== 'ALL' && a.status !== stockoutTab) return false;
      return true;
    });
  }, [omsState.inventory.stockoutAlerts, stockoutTab]);

  // 正转次弹窗当前可用上限
  const defectMaxAvailable = useMemo(() => {
    const row = omsState.inventory.logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === defectPwId &&
        li.baseMaterialCode === defectMaterialCode &&
        li.logicalType === 'GOOD_SUPPLY',
    );
    return row?.availableQty ?? 0;
  }, [omsState.inventory.logicalInventories, defectPwId, defectMaterialCode]);

  const openQuickDefectFromRow = (row: EnrichedLogicalRow) => {
    setDefectPwId(row.physicalWarehouseId);
    setDefectMaterialCode(row.baseMaterialCode);
    setDefectQty('1');
    setDefectReason(`逻辑仓 ${row.logicalName} 快捷正转次报残`);
    setDefectDialogOpen(true);
  };

  const handleSubmitQuickDefect = () => {
    const qty = Number(defectQty);
    if (!Number.isInteger(qty) || qty <= 0) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_GOOD_TO_DEFECTIVE',
        physicalWarehouseId: defectPwId,
        baseMaterialCode: defectMaterialCode,
        qty,
        reason: defectReason.trim() || '逻辑仓快捷正转次报残',
        operator: '逻辑仓主管',
      },
      '正转次单已过账（实体仓总量净变动 = 0）',
    );
    if (res.ok) {
      setDefectDialogOpen(false);
    }
  };

  const handleReleaseAllActiveStockouts = () => {
    const activeList = omsState.inventory.stockoutAlerts.filter((a) => a.status === 'ACTIVE');
    for (const item of activeList) {
      dispatchAndNotify(
        {
          type: 'INVENTORY_RELEASE_STOCKOUT_ALERT',
          alertId: item.id,
          operator: '库存监控专员',
        },
        `已释放 ${item.baseMaterialCode} 实物报缺记录`,
      );
    }
  };

  // ==================== 列定义 ====================

  const bookColumns = useMemo<ColumnDef<EnrichedLogicalRow>[]>(
    () => [
      {
        id: 'logicalName',
        accessorKey: 'logicalName',
        header: '逻辑仓',
        size: 200,
        meta: { headerLabel: '逻辑仓' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{row.original.logicalName}</div>
            <div className="font-mono text-[11px] text-slate-400">{row.original.logicalCode}</div>
          </div>
        ),
      },
      {
        id: 'logicalType',
        accessorKey: 'logicalType',
        header: '逻辑仓类型',
        size: 112,
        meta: { headerLabel: '逻辑仓类型' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => {
          const m = LOGICAL_TYPE_META[row.original.logicalType];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'material',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 190,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<EnrichedLogicalRow>,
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
        header: '实物',
        size: 82,
        meta: { numeric: true, headerLabel: '实物' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => formatNumber(row.original.onHandQty),
      },
      {
        id: 'availableQty',
        accessorKey: 'availableQty',
        header: '可用',
        size: 88,
        meta: { numeric: true, headerLabel: '可用' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) =>
          row.original.logicalType === 'DEFECTIVE' ? (
            <span className="text-[#86909C]">0 (不可售)</span>
          ) : (
            <span
              className={
                row.original.isLowSafety
                  ? 'font-semibold text-[#CB2634]'
                  : 'font-semibold text-[#1664FF]'
              }
            >
              {formatNumber(row.original.availableQty)}
            </span>
          ),
      },
      {
        id: 'reservedQty',
        accessorKey: 'reservedQty',
        header: '预占',
        size: 76,
        meta: { numeric: true, headerLabel: '预占' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.reservedQty)}</span>,
      },
      {
        id: 'frozenQty',
        accessorKey: 'frozenQty',
        header: '冻结',
        size: 76,
        meta: { numeric: true, headerLabel: '冻结' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.frozenQty)}</span>,
      },
      {
        id: 'inTransitQty',
        accessorKey: 'inTransitQty',
        header: '在途',
        size: 76,
        meta: { numeric: true, headerLabel: '在途' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.inTransitQty)}</span>,
      },
      {
        id: 'safetyStockQty',
        accessorKey: 'safetyStockQty',
        header: '安全线',
        size: 78,
        meta: { numeric: true, headerLabel: '安全线' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => <span className="text-slate-500">{formatNumber(row.original.safetyStockQty)}</span>,
      },
      {
        id: 'conservation',
        header: '守恒',
        size: 86,
        enableSorting: false,
        meta: { headerLabel: '守恒状态', csvFormatter: (r) => (r.isConserved ? '守恒通过' : '异常') } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) =>
          row.original.isConserved ? (
            <StatusPill tone="success" size="sm">
              守恒
            </StatusPill>
          ) : (
            <StatusPill tone="danger" size="sm">
              偏差
            </StatusPill>
          ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 138,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EnrichedLogicalRow>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'defect',
                label: '正转次',
                tone: 'primary',
                hidden: !(row.original.logicalType === 'GOOD_SUPPLY' && row.original.availableQty > 0),
                onClick: () => openQuickDefectFromRow(row.original),
              },
              {
                key: 'inspect',
                label: '明细',
                onClick: () => setInspectRow(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const docColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '单据号',
        size: 170,
        meta: { mono: true, headerLabel: '单据号' } satisfies ProColumnMeta<StockDocument>,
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
        id: 'route',
        header: '来源逻辑仓 → 目标逻辑仓',
        size: 260,
        meta: {
          headerLabel: '逻辑仓流向',
          csvFormatter: (r) => `${r.fromLogicalWarehouseId ?? '-'} -> ${r.toLogicalWarehouseId ?? '-'}`,
        } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="text-xs text-slate-700">
            <span>
              {row.original.fromLogicalWarehouseId
                ? (lwMap.get(row.original.fromLogicalWarehouseId)?.name ?? row.original.fromLogicalWarehouseId)
                : '外部/供应商'}
            </span>
            <span className="mx-1.5 text-slate-300">→</span>
            <span>
              {row.original.toLogicalWarehouseId
                ? (lwMap.get(row.original.toLogicalWarehouseId)?.name ?? row.original.toLogicalWarehouseId)
                : '出库/冻结'}
            </span>
          </div>
        ),
      },
      {
        id: 'lines',
        header: '明细件数',
        size: 175,
        meta: { headerLabel: '明细' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs">
            {row.original.lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <span>{l.baseMaterialCode}</span>
                <span className="font-semibold text-slate-900">×{formatNumber(l.qty)}</span>
              </div>
            ))}
          </div>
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
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '时间',
        size: 145,
        meta: { mono: true, headerLabel: '创建时间' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
    ],
    [lwMap],
  );

  const ledgerColumns = useMemo<ColumnDef<InventoryLedger>[]>(
    () => [
      {
        id: 'ledgerNo',
        accessorKey: 'ledgerNo',
        header: '流水号',
        size: 155,
        meta: { mono: true, headerLabel: '流水号' } satisfies ProColumnMeta<InventoryLedger>,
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
        id: 'eventType',
        accessorKey: 'eventType',
        header: '异动事件',
        size: 130,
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
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '物料编码',
        size: 125,
        meta: { mono: true, headerLabel: '物料编码' } satisfies ProColumnMeta<InventoryLedger>,
      },
      {
        id: 'deltaOnHand',
        accessorKey: 'deltaOnHand',
        header: '实物Δ',
        size: 74,
        meta: { numeric: true, headerLabel: '实物Δ' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaOnHand} />,
      },
      {
        id: 'deltaReserved',
        accessorKey: 'deltaReserved',
        header: '预占Δ',
        size: 74,
        meta: { numeric: true, headerLabel: '预占Δ' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaReserved} />,
      },
      {
        id: 'deltaFrozen',
        accessorKey: 'deltaFrozen',
        header: '冻结Δ',
        size: 74,
        meta: { numeric: true, headerLabel: '冻结Δ' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaFrozen} />,
      },
      {
        id: 'afterAvailable',
        accessorKey: 'afterAvailable',
        header: '变动后可用',
        size: 92,
        meta: { numeric: true, headerLabel: '变动后可用' } satisfies ProColumnMeta<InventoryLedger>,
        cell: ({ row }) => <span className="tabular-nums text-[#1D2129]">{formatNumber(row.original.afterAvailable)}</span>,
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

  const stockoutColumns = useMemo<ColumnDef<PhysicalStockoutAlert>[]>(
    () => [
      {
        id: 'logicalWarehouseId',
        accessorKey: 'logicalWarehouseId',
        header: '报缺逻辑仓',
        size: 185,
        meta: { headerLabel: '报缺逻辑仓' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">
              {lwMap.get(row.original.logicalWarehouseId)?.name ?? row.original.logicalWarehouseId}
            </div>
            <div className="text-[11px] text-slate-400">
              {pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId}
            </div>
          </div>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '缺货基础物料',
        size: 195,
        meta: { headerLabel: '缺货基础物料' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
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
        id: 'shortageQty',
        accessorKey: 'shortageQty',
        header: '报缺件数',
        size: 96,
        meta: { numeric: true, headerLabel: '报缺件数' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => (
          <span className="font-semibold text-rose-600">
            -{formatNumber(row.original.shortageQty)}
          </span>
        ),
      },
      {
        id: 'sourceDoc',
        header: '关联缺货订单/履约单',
        size: 180,
        meta: { headerLabel: '关联缺货单', csvFormatter: (r) => r.sourceDoc.docNo } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <DocLink
              docNo={row.original.sourceDoc.docNo}
              docRef={row.original.sourceDoc}
              onOpen={(ref) => openDocDrawer(ref)}
            />
            <span className="text-[11px] text-slate-400">{row.original.sourceDoc.label}</span>
          </div>
        ),
      },
      {
        id: 'expireAt',
        accessorKey: 'expireAt',
        header: '报缺失效时间',
        size: 148,
        meta: { mono: true, headerLabel: '失效时间' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => formatDateTime(row.original.expireAt),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '报缺状态',
        size: 112,
        meta: { headerLabel: '报缺状态' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => {
          const m = STOCKOUT_STATUS_META[row.original.status];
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
        size: 190,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PhysicalStockoutAlert>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'release',
                label: '释放报缺',
                tone: 'primary',
                hidden: row.original.status !== 'ACTIVE',
                onClick: () =>
                  dispatchAndNotify(
                    {
                      type: 'INVENTORY_RELEASE_STOCKOUT_ALERT',
                      alertId: row.original.id,
                      operator: '库存监控专员',
                    },
                    '已释放实物报缺记录',
                  ),
              },
              {
                key: 'doc',
                label: '查关联单',
                onClick: () => openDocDrawer(row.original.sourceDoc),
              },
            ]}
          />
        ),
      },
    ],
    [lwMap, pwMap, matMap, dispatchAndNotify],
  );

  const bookFilterFields = useMemo<FilterFieldConfig[]>(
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
        key: 'logicalWarehouseId',
        label: '逻辑仓',
        type: 'select',
        options: omsState.master.logicalWarehouses.map((w) => ({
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
    [
      omsState.master.physicalWarehouses,
      omsState.master.logicalWarehouses,
      omsState.product.baseMaterials,
    ],
  );

  const ledgerFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'logicalWarehouseId',
        label: '逻辑仓',
        type: 'select',
        options: omsState.master.logicalWarehouses.map((w) => ({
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
    [omsState.master.logicalWarehouses],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="逻辑仓库存与报缺监控"
        actions={
          <>
            {kpiStats.activeStockouts > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleReleaseAllActiveStockouts}
              >
                <Unlock className="size-3.5 text-[#1664FF]" />
                一键释放全部报缺 ({kpiStats.activeStockouts})
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => setDefectDialogOpen(true)}
            >
              <ArrowLeftRight className="size-3.5" />
              快捷发起正转次
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="ledger-book" icon={<Container />} badge={enrichedRows.length}>
            15个逻辑仓六口径账本
          </TabsTrigger>
          <TabsTrigger value="docs" badge={logicDocs.length}>
            逻辑出入库单
          </TabsTrigger>
          <TabsTrigger value="ledgers" badge={omsState.inventory.ledgers.length}>
            逻辑变动流水
          </TabsTrigger>
          <TabsTrigger
            value="stockouts"
            badge={kpiStats.activeStockouts > 0 ? kpiStats.activeStockouts : omsState.inventory.stockoutAlerts.length}
            badgeTone={kpiStats.activeStockouts > 0 ? 'danger' : 'neutral'}
          >
            实物报缺监控
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ledger-book">
          <ProTable
            tableId="inventory-logic-book"
            data={filteredRows}
            columns={bookColumns}
            getRowId={(r) => r.id}
            pinnedLeft={['logicalName', 'logicalType']}
            pinnedRight={['actions']}
            searchPlaceholder="检索逻辑仓名称、编码或物料 SKU..."
            searchValue={search}
            onSearchChange={setSearch}
            filterFields={bookFilterFields}
            filterValues={filters}
            onFilterChange={setFilters}
            onResetFilters={() => {
              setSearch('');
              setFilters({});
              setStatusTab('ALL');
            }}
            statusTabs={[
              { key: 'ALL', label: '全部账本', count: enrichedRows.length },
              {
                key: 'GOOD_SUPPLY',
                label: '正品供货仓',
                count: enrichedRows.filter((r) => r.logicalType === 'GOOD_SUPPLY').length,
                tone: 'success',
              },
              {
                key: 'PROMO_RESERVE',
                label: '大促备货仓',
                count: enrichedRows.filter((r) => r.logicalType === 'PROMO_RESERVE').length,
                tone: 'special',
              },
              {
                key: 'DEFECTIVE',
                label: '残次品仓',
                count: enrichedRows.filter((r) => r.logicalType === 'DEFECTIVE').length,
                tone: 'danger',
              },
              {
                key: 'LOW_SAFETY',
                label: '低于安全线',
                count: enrichedRows.filter((r) => r.isLowSafety).length,
                tone: 'warning',
              },
            ]}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            enableCsvExport
            csvFileName="逻辑仓六口径账本"
            onRowClick={(r) => setInspectRow(r)}
          />
        </TabsContent>

        <TabsContent value="docs">
          <ProTable
            tableId="inventory-logic-docs"
            data={logicDocs}
            columns={docColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索单号、逻辑仓或物料编码..."
            enableCsvExport
            csvFileName="逻辑仓出入库单"
          />
        </TabsContent>

        <TabsContent value="ledgers">
          <ProTable
            tableId="inventory-logic-ledgers"
            data={filteredLedgers}
            columns={ledgerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索流水号、逻辑仓、物料或关联单号..."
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
            csvFileName="逻辑仓变动流水"
          />
        </TabsContent>

        <TabsContent value="stockouts">
          <ProTable
            tableId="inventory-stockout-alerts"
            data={filteredStockouts}
            columns={stockoutColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索报缺仓库、物料编码或关联单号..."
            statusTabs={[
              { key: 'ALL', label: '全部报缺', count: omsState.inventory.stockoutAlerts.length },
              {
                key: 'ACTIVE',
                label: '报缺生效中',
                count: omsState.inventory.stockoutAlerts.filter((a) => a.status === 'ACTIVE').length,
                tone: 'danger',
              },
              {
                key: 'RELEASED',
                label: '已人工释放',
                count: omsState.inventory.stockoutAlerts.filter((a) => a.status === 'RELEASED').length,
                tone: 'neutral',
              },
              {
                key: 'RESOLVED',
                label: '已重派解决',
                count: omsState.inventory.stockoutAlerts.filter((a) => a.status === 'RESOLVED').length,
                tone: 'success',
              },
            ]}
            activeStatusTab={stockoutTab}
            onStatusTabChange={setStockoutTab}
            enableCsvExport
            csvFileName="逻辑仓实物报缺监控"
          />
        </TabsContent>
      </Tabs>

      {/* 快捷正转次弹窗 */}
      <Dialog open={defectDialogOpen} onOpenChange={setDefectDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>快捷发起仓内正转次（正品仓 → 残次仓）</DialogTitle>
            <DialogDescription>
              同实体仓内正品减扣、残次等量增加，实体仓实物总量净变动严格为 0，并即时下调店铺可售镜像。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">实体仓</label>
                <Select value={defectPwId} onValueChange={setDefectPwId}>
                  <SelectTrigger size="sm">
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
                <label className="mb-1.5 block text-xs font-medium text-slate-700">基础物料</label>
                <Select value={defectMaterialCode} onValueChange={setDefectMaterialCode}>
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

            <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-slate-600">当前实体仓正品逻辑仓可用库存</span>
              <span className="font-mono font-semibold tabular-nums text-emerald-700">
                {formatNumber(defectMaxAvailable)} 件
              </span>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                正转次数量（1 ~ {formatNumber(defectMaxAvailable)}）
              </label>
              <Input
                type="number"
                min={1}
                max={Math.max(1, defectMaxAvailable)}
                step={1}
                mono
                value={defectQty}
                onChange={(e) => setDefectQty(e.target.value)}
                error={Number(defectQty) <= 0 || Number(defectQty) > defectMaxAvailable}
                className="text-right tabular-nums"
                rightSlot={<span className="text-xs text-slate-400">件</span>}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">报残原因</label>
              <Input
                value={defectReason}
                onChange={(e) => setDefectReason(e.target.value)}
                placeholder="例如：外包装压损、临期转残、库内抽检异常..."
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDefectDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={
                !Number.isInteger(Number(defectQty)) ||
                Number(defectQty) <= 0 ||
                Number(defectQty) > defectMaxAvailable
              }
              onClick={handleSubmitQuickDefect}
            >
              审核并立即过账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 逻辑仓明细抽屉 */}
      <DetailDrawer
        open={Boolean(inspectRow)}
        onOpenChange={(o) => !o && setInspectRow(null)}
        size="md"
        title={inspectRow ? inspectRow.logicalName : '逻辑仓库存明细'}
        docNo={inspectRow?.baseMaterialCode}
        subtitle={inspectRow ? `${inspectRow.physicalName} · ${inspectRow.materialName}` : undefined}
        status={
          inspectRow && (
            <StatusPill tone={LOGICAL_TYPE_META[inspectRow.logicalType].tone} dot>
              {LOGICAL_TYPE_META[inspectRow.logicalType].label}
            </StatusPill>
          )
        }
      >
        {inspectRow && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { label: '实物库存', value: inspectRow.onHandQty, cls: 'text-[#1D2129]' },
                { label: '可用库存', value: inspectRow.availableQty, cls: 'text-[#1664FF]' },
                { label: '预占库存', value: inspectRow.reservedQty, cls: 'text-[#4E5969]' },
                { label: '冻结库存', value: inspectRow.frozenQty, cls: 'text-[#4E5969]' },
                { label: '在途库存', value: inspectRow.inTransitQty, cls: 'text-[#4E5969]' },
                { label: '安全水位', value: inspectRow.safetyStockQty, cls: 'text-[#4E5969]' },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2"
                >
                  <div className="text-[11px] text-slate-400">{m.label}</div>
                  <div className={cn('mt-1 font-mono text-base font-semibold tabular-nums text-right', m.cls)}>
                    {formatNumber(m.value)}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800 font-mono tabular-nums">
              六口径守恒验证：{formatNumber(inspectRow.onHandQty)} = {formatNumber(inspectRow.availableQty)}(可用) +{' '}
              {formatNumber(inspectRow.reservedQty)}(预占) + {formatNumber(inspectRow.frozenQty)}(冻结)
            </div>

            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
                关联异动流水
              </div>
              <div className="divide-y divide-slate-100">
                {omsState.inventory.ledgers
                  .filter(
                    (l) =>
                      l.logicalWarehouseId === inspectRow.logicalWarehouseId &&
                      l.baseMaterialCode === inspectRow.baseMaterialCode,
                  )
                  .slice(0, 12)
                  .map((l) => {
                    const ev = INVENTORY_EVENT_META[l.eventType];
                    return (
                      <div key={l.id} className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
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
                          <DeltaBadge value={l.deltaOnHand || l.deltaReserved || l.deltaFrozen || l.deltaInTransit} />
                          <div className="text-[11.5px] text-slate-400">{formatDateTime(l.createdAt)}</div>
                        </div>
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
