import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  ScanBarcode,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type FilterFieldConfig, type ProColumnMeta } from '@/components/oms/ProTable';
import {
  Button,
  Card,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { remainingDaysUntil } from '@/engine/inventoryEngine';
import { cn } from '@/lib/cn';
import { formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type {
  BatchInventoryItem,
  BatchLedgerEvent,
  SnInventoryItem,
  SnLedgerEvent,
} from '@/types';
import {
  DeltaBadge,
  INVENTORY_EVENT_META,
  SN_STATUS_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface EnrichedBatchItem extends BatchInventoryItem {
  warehouseName: string;
  logicalName: string;
  materialName: string;
  remainingDays: number;
  sellableBatchQty: number;
}

interface EnrichedSnItem extends SnInventoryItem {
  warehouseName: string;
  logicalName: string;
  materialName: string;
  orderNo?: string;
  fulfillmentNo?: string;
  afterSalesNo?: string;
}

export default function BatchSnPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('batches');
  const [batchStatusTab, setBatchStatusTab] = useState('ALL');
  const [batchSearch, setBatchSearch] = useState('');

  const [snStatusTab, setSnStatusTab] = useState('ALL');
  const [snSearch, setSnSearch] = useState('');
  const [snFilters, setSnFilters] = useState<Record<string, unknown>>({});

  // 临期一键转残弹窗
  const [defectBatch, setDefectBatch] = useState<EnrichedBatchItem | null>(null);
  const [defectQtyInput, setDefectQtyInput] = useState('');
  const [defectReasonInput, setDefectReasonInput] = useState('');

  // SN 全生命周期时间轴抽屉
  const [inspectSnCode, setInspectSnCode] = useState<string | null>(null);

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
  const orderMap = useMemo(
    () => new Map(omsState.orders.salesOrders.map((o) => [o.id, o])),
    [omsState.orders.salesOrders],
  );
  const foMap = useMemo(
    () => new Map(omsState.orders.fulfillments.map((f) => [f.id, f])),
    [omsState.orders.fulfillments],
  );
  const asMap = useMemo(
    () => new Map(omsState.orders.afterSales.map((a) => [a.id, a])),
    [omsState.orders.afterSales],
  );

  // 1. FEFO 效期批次台账（按 expiryDate 升序排列）
  const enrichedBatches = useMemo<EnrichedBatchItem[]>(
    () =>
      [...omsState.inventory.batches]
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
        .map((b) => {
          const remDays = remainingDaysUntil(b.expiryDate, omsState.meta.seedInitializedAt);
          return {
            ...b,
            warehouseName: pwMap.get(b.physicalWarehouseId)?.name ?? b.physicalWarehouseId,
            logicalName: lwMap.get(b.logicalWarehouseId)?.name ?? b.logicalWarehouseId,
            materialName: matMap.get(b.baseMaterialCode)?.name ?? b.baseMaterialCode,
            remainingDays: remDays,
            sellableBatchQty: Math.max(0, b.qty - b.allocatedQty - b.detainedQty),
          };
        }),
    [omsState.inventory.batches, omsState.meta.seedInitializedAt, pwMap, lwMap, matMap],
  );

  const nearExpiryBatches = useMemo(
    () =>
      enrichedBatches.filter(
        (b) => (b.nearExpiryAlert || b.remainingDays <= 90) && b.qty > 0,
      ),
    [enrichedBatches],
  );

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return enrichedBatches.filter((b) => {
      if (batchStatusTab === 'NEAR_EXPIRY' && !(b.nearExpiryAlert || b.remainingDays <= 90)) {
        return false;
      }
      if (batchStatusTab === 'NEAR_EXPIRY' && b.qty <= 0) return false;
      if (batchStatusTab === 'DETAINED' && b.detainedQty <= 0) return false;
      if (batchStatusTab === 'NORMAL' && (b.nearExpiryAlert || b.remainingDays <= 90 || b.qty <= 0)) {
        return false;
      }
      if (batchStatusTab === 'EMPTY' && b.qty > 0) return false;
      if (q) {
        const hay = `${b.batchNo} ${b.baseMaterialCode} ${b.materialName} ${b.warehouseName} ${b.binLocation ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedBatches, batchStatusTab, batchSearch]);

  // 2. SN 唯一码全量台账（初始 778 枚）
  const enrichedSns = useMemo<EnrichedSnItem[]>(
    () =>
      omsState.inventory.snItems.map((sn) => ({
        ...sn,
        warehouseName: pwMap.get(sn.physicalWarehouseId)?.name ?? sn.physicalWarehouseId,
        logicalName: lwMap.get(sn.logicalWarehouseId)?.name ?? sn.logicalWarehouseId,
        materialName: matMap.get(sn.baseMaterialCode)?.name ?? sn.baseMaterialCode,
        orderNo: sn.boundOrderId ? orderMap.get(sn.boundOrderId)?.orderNo : undefined,
        fulfillmentNo: sn.boundFulfillmentId ? foMap.get(sn.boundFulfillmentId)?.fulfillmentNo : undefined,
        afterSalesNo: sn.boundAfterSalesId ? asMap.get(sn.boundAfterSalesId)?.afterSalesNo : undefined,
      })),
    [omsState.inventory.snItems, pwMap, lwMap, matMap, orderMap, foMap, asMap],
  );

  const filteredSns = useMemo(() => {
    const q = snSearch.trim().toLowerCase();
    const whFilter = String(snFilters.physicalWarehouseId ?? '');
    const matFilter = String(snFilters.baseMaterialCode ?? '');
    return enrichedSns.filter((sn) => {
      if (snStatusTab !== 'ALL' && sn.status !== snStatusTab) return false;
      if (whFilter && sn.physicalWarehouseId !== whFilter) return false;
      if (matFilter && sn.baseMaterialCode !== matFilter) return false;
      if (q) {
        const hay = `${sn.snCode} ${sn.baseMaterialCode} ${sn.materialName} ${sn.warehouseName} ${sn.batchNo ?? ''} ${sn.orderNo ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedSns, snStatusTab, snSearch, snFilters]);

  const openNearExpiryDefectDialog = (batch: EnrichedBatchItem) => {
    setDefectBatch(batch);
    setDefectQtyInput(String(Math.max(1, batch.sellableBatchQty)));
    setDefectReasonInput(
      `FEFO 临期预警（批次 ${batch.batchNo} 仅余 ${batch.remainingDays} 天 ≤ 90天）一键正转次报残`,
    );
  };

  const handleConfirmBatchToDefect = () => {
    if (!defectBatch) return;
    const qty = Number(defectQtyInput);
    if (!Number.isInteger(qty) || qty <= 0) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_GOOD_TO_DEFECTIVE',
        physicalWarehouseId: defectBatch.physicalWarehouseId,
        baseMaterialCode: defectBatch.baseMaterialCode,
        qty,
        batchNo: defectBatch.batchNo,
        reason: defectReasonInput.trim() || `临期批次 ${defectBatch.batchNo} 一键转残`,
        operator: '质量效期专员',
      },
      `临期批次 ${defectBatch.batchNo} 已一键转残 ${qty} 件（生成正转次单，实体仓总量净变动 = 0）`,
    );
    if (res.ok) {
      setDefectBatch(null);
    }
  };

  // ==================== 列定义 ====================

  const batchColumns = useMemo<ColumnDef<EnrichedBatchItem>[]>(
    () => [
      {
        id: 'batchNo',
        accessorKey: 'batchNo',
        header: '批次号 (FEFO)',
        size: 168,
        meta: { mono: true, headerLabel: '批次号' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => {
          const isNear = (row.original.nearExpiryAlert || row.original.remainingDays <= 90) && row.original.qty > 0;
          return (
            <div className="flex items-center gap-1.5">
              {isNear && <AlertTriangle className="size-3.5 shrink-0 text-[#CB2634]" />}
              <span
                className={cn(
                  'font-mono text-xs font-semibold',
                  isNear ? 'text-[#CB2634]' : 'text-[#1D2129]',
                )}
              >
                {row.original.batchNo}
              </span>
            </div>
          );
        },
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '锂电管控物料',
        size: 195,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'warehouse',
        accessorKey: 'warehouseName',
        header: '实体仓 / 逻辑仓 / 货位',
        size: 215,
        meta: { headerLabel: '仓库与货位' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-900">{row.original.warehouseName}</div>
            <div className="font-mono text-[11px] text-slate-400">
              {row.original.logicalName} · {row.original.binLocation ?? '-'}
            </div>
          </div>
        ),
      },
      {
        id: 'dates',
        accessorKey: 'expiryDate',
        header: '生产日 → 过期日',
        size: 180,
        meta: { mono: true, headerLabel: '效期区间' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {row.original.manufacturedAt} → <strong>{row.original.expiryDate}</strong>
          </span>
        ),
      },
      {
        id: 'remainingDays',
        accessorKey: 'remainingDays',
        header: '剩余效期',
        size: 102,
        meta: { numeric: true, headerLabel: '剩余天数' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => {
          const days = row.original.remainingDays;
          return (
            <span
              className={cn(
                'font-mono text-xs font-semibold tabular-nums',
                days <= 90 ? 'text-[#CB2634]' : days <= 180 ? 'text-[#4E5969]' : 'text-[#1D2129]',
              )}
            >
              {formatNumber(days)} 天
            </span>
          );
        },
      },
      {
        id: 'qty',
        accessorKey: 'qty',
        header: '批次在库',
        size: 86,
        meta: { numeric: true, headerLabel: '批次在库' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => formatNumber(row.original.qty),
      },
      {
        id: 'allocatedQty',
        accessorKey: 'allocatedQty',
        header: '已分配',
        size: 74,
        meta: { numeric: true, headerLabel: '已分配' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[#4E5969]">{formatNumber(row.original.allocatedQty)}</span>
        ),
      },
      {
        id: 'detainedQty',
        accessorKey: 'detainedQty',
        header: '质量扣留',
        size: 82,
        meta: { numeric: true, headerLabel: '质量扣留' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => (
          <span className={row.original.detainedQty > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'}>
            {formatNumber(row.original.detainedQty)}
          </span>
        ),
      },
      {
        id: 'alertStatus',
        header: '效期状态',
        size: 118,
        enableSorting: false,
        meta: {
          headerLabel: '效期状态',
          csvFormatter: (r) =>
            r.qty <= 0 ? '已清空' : r.nearExpiryAlert || r.remainingDays <= 90 ? '临期预警(<=90天)' : '正常在效',
        } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => {
          if (row.original.qty <= 0) {
            return (
              <StatusPill tone="neutral" size="sm">
                已出清
              </StatusPill>
            );
          }
          if (row.original.nearExpiryAlert || row.original.remainingDays <= 90) {
            return (
              <StatusPill tone="warning" dot pulse size="sm">
                临期预警 ≤90天
              </StatusPill>
            );
          }
          if (row.original.detainedQty > 0) {
            return (
              <StatusPill tone="danger" dot size="sm">
                质检扣留中
              </StatusPill>
            );
          }
          return (
            <StatusPill tone="success" dot size="sm">
              正常在效
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 142,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EnrichedBatchItem>,
        cell: ({ row }) => {
          const b = row.original;
          const isNear = (b.nearExpiryAlert || b.remainingDays <= 90) && b.sellableBatchQty > 0;
          if (b.sellableBatchQty <= 0) {
            return <span className="text-xs text-slate-400">无可转余量</span>;
          }
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'defect',
                  label: isNear ? '临期一键转残' : '批次转残',
                  tone: isNear ? 'danger' : 'secondary',
                  onClick: () => openNearExpiryDefectDialog(b),
                },
              ]}
            />
          );
        },
      },
    ],
    [],
  );

  const batchLedgerColumns = useMemo<ColumnDef<BatchLedgerEvent>[]>(
    () => [
      {
        id: 'batchNo',
        accessorKey: 'batchNo',
        header: '批次号',
        size: 165,
        meta: { mono: true, headerLabel: '批次号' } satisfies ProColumnMeta<BatchLedgerEvent>,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 132,
        meta: { mono: true, headerLabel: '基础物料' } satisfies ProColumnMeta<BatchLedgerEvent>,
      },
      {
        id: 'warehouseId',
        accessorKey: 'warehouseId',
        header: '所在实体仓',
        size: 175,
        meta: { headerLabel: '实体仓' } satisfies ProColumnMeta<BatchLedgerEvent>,
        cell: ({ row }) => pwMap.get(row.original.warehouseId)?.name ?? row.original.warehouseId,
      },
      {
        id: 'eventType',
        accessorKey: 'eventType',
        header: '批次事件',
        size: 132,
        meta: { headerLabel: '批次事件' } satisfies ProColumnMeta<BatchLedgerEvent>,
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
        id: 'deltaQty',
        accessorKey: 'deltaQty',
        header: '数量变动',
        size: 92,
        meta: { numeric: true, headerLabel: '数量变动' } satisfies ProColumnMeta<BatchLedgerEvent>,
        cell: ({ row }) => <DeltaBadge value={row.original.deltaQty} />,
      },
      {
        id: 'afterQty',
        accessorKey: 'afterQty',
        header: '变动后余量',
        size: 98,
        meta: { numeric: true, headerLabel: '变动后余量' } satisfies ProColumnMeta<BatchLedgerEvent>,
        cell: ({ row }) => formatNumber(row.original.afterQty),
      },
      {
        id: 'refDoc',
        header: '关联单号',
        size: 165,
        meta: { headerLabel: '关联单号', csvFormatter: (r) => r.refDoc.docNo } satisfies ProColumnMeta<BatchLedgerEvent>,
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
        id: 'operator',
        accessorKey: 'operator',
        header: '操作人 / 时间',
        size: 155,
        meta: { headerLabel: '操作人/时间' } satisfies ProColumnMeta<BatchLedgerEvent>,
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

  const snColumns = useMemo<ColumnDef<EnrichedSnItem>[]>(
    () => [
      {
        id: 'snCode',
        accessorKey: 'snCode',
        header: 'SN 唯一码',
        size: 205,
        meta: { mono: true, headerLabel: 'SN唯一码' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setInspectSnCode(row.original.snCode);
            }}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:text-[#0E52DB] hover:underline text-left"
          >
            {row.original.snCode}
          </button>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '高值 3C 物料',
        size: 190,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-medium text-slate-900">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'warehouseName',
        accessorKey: 'warehouseName',
        header: '实体仓 / 逻辑仓',
        size: 205,
        meta: { headerLabel: '所在仓库' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-900">{row.original.warehouseName}</div>
            <div className="truncate text-[11px] text-slate-400">{row.original.logicalName}</div>
          </div>
        ),
      },
      {
        id: 'binAndBatch',
        header: 'L0 货位 / 批次',
        size: 168,
        meta: { mono: true, headerLabel: '货位/批次' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => (
          <div className="font-mono text-[11px] text-slate-600">
            <div>{row.original.binLocation ?? '-'}</div>
            {row.original.batchNo && (
              <div className="text-[#4E5969]">{row.original.batchNo}</div>
            )}
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '生命周期状态',
        size: 126,
        meta: { headerLabel: '生命周期状态' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => {
          const m = SN_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'boundDocs',
        header: '绑定单据（销售/发货/售后）',
        size: 195,
        meta: { headerLabel: '绑定单据' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => {
          const sn = row.original;
          if (!sn.orderNo && !sn.fulfillmentNo && !sn.afterSalesNo) {
            return <span className="text-xs text-slate-400">未出库绑定</span>;
          }
          return (
            <div className="flex flex-wrap items-center gap-1" data-stop-row-click="true">
              {sn.orderNo && sn.boundOrderId && (
                <DocLink
                  docNo={sn.orderNo}
                  docType="SALES_ORDER"
                  docId={sn.boundOrderId}
                  size="xs"
                  onOpen={(ref) => openDocDrawer(ref)}
                />
              )}
              {sn.afterSalesNo && sn.boundAfterSalesId && (
                <DocLink
                  docNo={sn.afterSalesNo}
                  docType="AFTER_SALES"
                  docId={sn.boundAfterSalesId}
                  size="xs"
                  onOpen={(ref) => openDocDrawer(ref)}
                />
              )}
            </div>
          );
        },
      },
      {
        id: 'circulateCount',
        accessorKey: 'circulateCount',
        header: '流转次数',
        size: 84,
        meta: { numeric: true, headerLabel: '流转次数' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => `${formatNumber(row.original.circulateCount)} 次`,
      },
      {
        id: 'inboundAt',
        accessorKey: 'inboundAt',
        header: '入库 / 出库时间',
        size: 150,
        meta: { mono: true, headerLabel: '入出库时间' } satisfies ProColumnMeta<EnrichedSnItem>,
        cell: ({ row }) => (
          <div className="font-mono text-[11px] tabular-nums">
            <div className="text-slate-600">入 {formatDateTime(row.original.inboundAt)}</div>
            {row.original.outboundAt && (
              <div className="text-[#1664FF]">出 {formatDateTime(row.original.outboundAt)}</div>
            )}
          </div>
        ),
      },
    ],
    [],
  );

  const snLedgerColumns = useMemo<ColumnDef<SnLedgerEvent>[]>(
    () => [
      {
        id: 'snCode',
        accessorKey: 'snCode',
        header: 'SN 唯一码',
        size: 205,
        meta: { mono: true, headerLabel: 'SN唯一码' } satisfies ProColumnMeta<SnLedgerEvent>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setInspectSnCode(row.original.snCode);
            }}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline text-left"
          >
            {row.original.snCode}
          </button>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 128,
        meta: { mono: true, headerLabel: '基础物料' } satisfies ProColumnMeta<SnLedgerEvent>,
      },
      {
        id: 'transition',
        header: '状态跃迁',
        size: 220,
        meta: {
          headerLabel: '状态跃迁',
          csvFormatter: (r) => `${r.fromStatus} -> ${r.toStatus}`,
        } satisfies ProColumnMeta<SnLedgerEvent>,
        cell: ({ row }) => {
          const toMeta = SN_STATUS_META[row.original.toStatus];
          const fromLabel =
            row.original.fromStatus === 'NEW'
              ? '新建入账'
              : (SN_STATUS_META[row.original.fromStatus]?.label ?? row.original.fromStatus);
          return (
            <div className="flex items-center gap-1.5">
              <StatusPill tone="neutral" size="sm">
                {fromLabel}
              </StatusPill>
              <span className="text-slate-300">→</span>
              <StatusPill tone={toMeta.tone} dot size="sm">
                {toMeta.label}
              </StatusPill>
            </div>
          );
        },
      },
      {
        id: 'warehouseId',
        accessorKey: 'warehouseId',
        header: '发生仓库',
        size: 170,
        meta: { headerLabel: '发生仓库' } satisfies ProColumnMeta<SnLedgerEvent>,
        cell: ({ row }) => pwMap.get(row.original.warehouseId)?.name ?? row.original.warehouseId,
      },
      {
        id: 'refDoc',
        header: '关联业务单',
        size: 162,
        meta: { headerLabel: '关联业务单', csvFormatter: (r) => r.refDoc.docNo } satisfies ProColumnMeta<SnLedgerEvent>,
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
        id: 'note',
        accessorKey: 'note',
        header: '全链路溯源说明',
        size: 265,
        meta: { headerLabel: '溯源说明' } satisfies ProColumnMeta<SnLedgerEvent>,
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '时间',
        size: 145,
        meta: { mono: true, headerLabel: '时间' } satisfies ProColumnMeta<SnLedgerEvent>,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
    ],
    [pwMap],
  );

  const snFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'physicalWarehouseId',
        label: '所在实体仓',
        type: 'select',
        options: omsState.master.physicalWarehouses.map((w) => ({
          label: w.name,
          value: w.id,
        })),
      },
      {
        key: 'baseMaterialCode',
        label: 'SN 管控物料',
        type: 'select',
        options: omsState.product.baseMaterials
          .filter((m) => m.snManaged)
          .map((m) => ({
            label: `${m.code} · ${m.name}`,
            value: m.code,
          })),
      },
    ],
    [omsState.master.physicalWarehouses, omsState.product.baseMaterials],
  );

  // SN 全生命周期时间轴抽屉数据
  const inspectSnData = useMemo(() => {
    if (!inspectSnCode) return null;
    const item = enrichedSns.find((s) => s.snCode === inspectSnCode);
    const events = omsState.inventory.snLedgers
      .filter((e) => e.snCode === inspectSnCode)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    if (!item && events.length === 0) return null;

    const status = item?.status ?? events[events.length - 1]?.toStatus ?? 'IN_STOCK';
    const hasShipped =
      status === 'SHIPPED' ||
      status === 'RETURNED_QC' ||
      Boolean(item?.outboundAt) ||
      events.some((e) => e.toStatus === 'SHIPPED');
    const hasReturnQc =
      status === 'RETURNED_QC' ||
      status === 'VOID' ||
      Boolean(item?.boundAfterSalesId) ||
      events.some((e) => e.toStatus === 'RETURNED_QC' || e.toStatus === 'VOID');

    const stages = [
      {
        key: 'INBOUND',
        title: '采购/初期入库赋码',
        done: true,
        time: item?.inboundAt,
        desc: `落位 ${item?.warehouseName ?? '-'}（${item?.binLocation ?? '标准货位'}）`,
      },
      {
        key: 'IN_STOCK',
        title: '在库管控与批次锁定',
        done: true,
        time: item?.inboundAt,
        desc: item?.batchNo ? `归属 FEFO 批次 ${item.batchNo}` : '高值 3C 一物一码台账登记',
      },
      {
        key: 'OUTBOUND',
        title: '销售扫描出库绑定',
        done: hasShipped,
        time: item?.outboundAt,
        desc: item?.fulfillmentNo
          ? `绑定发货单 ${item.fulfillmentNo}（订单 ${item.orderNo ?? '-'}）`
          : '尚未发生销售出库',
      },
      {
        key: 'AFTERSALES_QC',
        title: '退货质检与防调包核验',
        done: hasReturnQc,
        warning: status === 'VOID' || status === 'DEFECTIVE',
        time: events.find((e) => ['RETURNED_QC', 'VOID', 'DEFECTIVE'].includes(e.toStatus))
          ?.createdAt,
        desc:
          status === 'VOID'
            ? '质检核验 SN 不匹配疑似调包，已永久锁死并阻断退款'
            : status === 'RETURNED_QC'
              ? '退货包裹已达仓待逐单扫码质检'
              : status === 'DEFECTIVE'
                ? '已转入残次逻辑仓隔离管控'
                : '暂无逆向退货记录',
      },
    ];

    return { item, events, stages };
  }, [inspectSnCode, enrichedSns, omsState.inventory.snLedgers]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="效期批次与SN唯一码管理"
        badge={
          nearExpiryBatches.length > 0 ? (
            <StatusPill tone="warning" dot pulse>
              {nearExpiryBatches.length} 组临期批次 ≤90天
            </StatusPill>
          ) : (
            <StatusPill tone="success" dot>
              全仓效期健康
            </StatusPill>
          )
        }
      />

      {/* 醒面临期预警条（LOT-PB20K-260130 等） */}
      {nearExpiryBatches.length > 0 && (
        <Card padding="sm" className="border-amber-300/90 bg-amber-50/65">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-semibold">
                  FEFO 锂电临期高优预警（剩余效期 ≤ 90 天）
                </div>
                <div className="mt-0.5 text-amber-800">
                  {nearExpiryBatches.map((b) => (
                    <span key={b.id} className="mr-3 inline-flex items-center gap-1">
                      <span className="font-mono font-semibold">{b.batchNo}</span>
                      <span>
                        （{b.warehouseName} · {b.baseMaterialCode} · 余{' '}
                        <strong className="text-rose-700">{b.remainingDays} 天</strong> · 在库{' '}
                        {b.qty} 件）
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {nearExpiryBatches[0] && nearExpiryBatches[0].sellableBatchQty > 0 && (
              <Button
                size="xs"
                variant="danger"
                onClick={() => openNearExpiryDefectDialog(nearExpiryBatches[0])}
              >
                <ArrowLeftRight className="size-3" />
                {nearExpiryBatches[0].batchNo} 临期一键转残
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* 4 Tab 主工作区 */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger
            value="batches"
            icon={<CalendarClock />}
            badge={nearExpiryBatches.length > 0 ? `${nearExpiryBatches.length} 临期` : enrichedBatches.length}
            badgeTone={nearExpiryBatches.length > 0 ? 'warning' : 'neutral'}
          >
            FEFO效期批次
          </TabsTrigger>
          <TabsTrigger value="batch-ledgers" badge={omsState.inventory.batchLedgers.length}>
            批次流水
          </TabsTrigger>
          <TabsTrigger value="sn-items" icon={<ScanBarcode />} badge={enrichedSns.length}>
            SN唯一码台账
          </TabsTrigger>
          <TabsTrigger value="sn-ledgers" icon={<Clock />} badge={omsState.inventory.snLedgers.length}>
            SN全生命周期流水
          </TabsTrigger>
        </TabsList>

        <TabsContent value="batches">
          <ProTable
            tableId="inventory-fefo-batches"
            data={filteredBatches}
            columns={batchColumns}
            getRowId={(r) => r.id}
            pinnedLeft={['batchNo']}
            pinnedRight={['actions']}
            searchPlaceholder="搜索批次号 (如 LOT-PB20K-260130)、物料或仓库..."
            searchValue={batchSearch}
            onSearchChange={setBatchSearch}
            statusTabs={[
              { key: 'ALL', label: '全部批次', count: enrichedBatches.length },
              {
                key: 'NEAR_EXPIRY',
                label: '临期预警 (≤90天)',
                count: nearExpiryBatches.length,
                tone: 'warning',
              },
              {
                key: 'DETAINED',
                label: '质检扣留中',
                count: enrichedBatches.filter((b) => b.detainedQty > 0).length,
                tone: 'danger',
              },
              {
                key: 'NORMAL',
                label: '正常在效期',
                count: enrichedBatches.filter(
                  (b) => !b.nearExpiryAlert && b.remainingDays > 90 && b.qty > 0,
                ).length,
                tone: 'success',
              },
              {
                key: 'EMPTY',
                label: '已出清',
                count: enrichedBatches.filter((b) => b.qty <= 0).length,
                tone: 'neutral',
              },
            ]}
            activeStatusTab={batchStatusTab}
            onStatusTabChange={setBatchStatusTab}
            enableCsvExport
            csvFileName="FEFO效期批次台账"
          />
        </TabsContent>

        <TabsContent value="batch-ledgers">
          <ProTable
            tableId="inventory-batch-ledgers"
            data={omsState.inventory.batchLedgers}
            columns={batchLedgerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索批次号、物料或关联单号..."
            enableCsvExport
            csvFileName="效期批次变动流水"
          />
        </TabsContent>

        <TabsContent value="sn-items">
          <ProTable
            tableId="inventory-sn-items"
            data={filteredSns}
            columns={snColumns}
            getRowId={(r) => r.snCode}
            pinnedLeft={['snCode']}
            searchPlaceholder="按 SN 唯一码、物料编码、批次或绑定订单号精准检索..."
            searchValue={snSearch}
            onSearchChange={setSnSearch}
            filterFields={snFilterFields}
            filterValues={snFilters}
            onFilterChange={setSnFilters}
            onResetFilters={() => {
              setSnSearch('');
              setSnFilters({});
              setSnStatusTab('ALL');
            }}
            statusTabs={[
              { key: 'ALL', label: '全部 SN', count: enrichedSns.length },
              {
                key: 'IN_STOCK',
                label: '在库可用',
                count: enrichedSns.filter((s) => s.status === 'IN_STOCK').length,
                tone: 'success',
              },
              {
                key: 'SHIPPED',
                label: '已销售出库',
                count: enrichedSns.filter((s) => s.status === 'SHIPPED').length,
                tone: 'info',
              },
              {
                key: 'RETURNED_QC',
                label: '退货待质检',
                count: enrichedSns.filter((s) => s.status === 'RETURNED_QC').length,
                tone: 'warning',
              },
              {
                key: 'DEFECTIVE',
                label: '残次在库',
                count: enrichedSns.filter((s) => s.status === 'DEFECTIVE').length,
                tone: 'danger',
              },
              {
                key: 'VOID',
                label: '异常锁死(VOID)',
                count: enrichedSns.filter((s) => s.status === 'VOID').length,
                tone: 'danger',
              },
            ]}
            activeStatusTab={snStatusTab}
            onStatusTabChange={setSnStatusTab}
            enableCsvExport
            csvFileName="SN唯一码全量台账"
            onRowClick={(row) => setInspectSnCode(row.snCode)}
          />
        </TabsContent>

        <TabsContent value="sn-ledgers">
          <ProTable
            tableId="inventory-sn-ledgers"
            data={omsState.inventory.snLedgers}
            columns={snLedgerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索 SN 唯一码、物料编码或溯源说明..."
            enableCsvExport
            csvFileName="SN全生命周期流水"
            onRowClick={(row) => setInspectSnCode(row.snCode)}
          />
        </TabsContent>
      </Tabs>

      {/* 临期一键转残确认弹窗 */}
      <Dialog open={Boolean(defectBatch)} onOpenChange={(o) => !o && setDefectBatch(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>临期批次一键转残（自动生成正转次单）</DialogTitle>
            <DialogDescription>
              将临期批次库存从正品仓转入同实体仓残次品仓，同步扣减批次在库量并保持实体仓总量净变动为 0。
            </DialogDescription>
          </DialogHeader>
          {defectBatch && (
            <DialogBody className="space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">批次号</span>
                  <span className="font-mono font-semibold text-amber-900">
                    {defectBatch.batchNo}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">仓库 / 物料</span>
                  <span className="font-medium text-slate-900">
                    {defectBatch.warehouseName} · {defectBatch.baseMaterialCode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">到期日 / 剩余天数</span>
                  <span className="font-mono font-semibold tabular-nums text-rose-600">
                    {defectBatch.expiryDate}（余 {defectBatch.remainingDays} 天）
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">当前可转残数</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatNumber(defectBatch.sellableBatchQty)} 件
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  本次转残件数（1 ~ {defectBatch.sellableBatchQty}）
                </label>
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, defectBatch.sellableBatchQty)}
                  step={1}
                  mono
                  value={defectQtyInput}
                  onChange={(e) => setDefectQtyInput(e.target.value)}
                  className="text-right tabular-nums"
                  rightSlot={<span className="text-xs text-slate-400">件</span>}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">转残原因</label>
                <Input
                  value={defectReasonInput}
                  onChange={(e) => setDefectReasonInput(e.target.value)}
                />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDefectBatch(null)}>
              取消
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={
                !defectBatch ||
                !Number.isInteger(Number(defectQtyInput)) ||
                Number(defectQtyInput) <= 0 ||
                Number(defectQtyInput) > defectBatch.sellableBatchQty
              }
              onClick={handleConfirmBatchToDefect}
            >
              <CheckCircle2 className="size-3.5" />
              确认生成正转次单并过账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SN 全生命周期溯源时间轴抽屉（采入 → 销售出 → 退货质检） */}
      <DetailDrawer
        open={Boolean(inspectSnCode)}
        onOpenChange={(o) => !o && setInspectSnCode(null)}
        size="lg"
        title="SN 唯一码全生命周期溯源"
        docNo={inspectSnCode ?? undefined}
        subtitle={
          inspectSnData?.item
            ? `${inspectSnData.item.baseMaterialCode} · ${inspectSnData.item.materialName}`
            : undefined
        }
        status={
          inspectSnData?.item && (
            <StatusPill tone={SN_STATUS_META[inspectSnData.item.status].tone} dot>
              {SN_STATUS_META[inspectSnData.item.status].label}
            </StatusPill>
          )
        }
      >
        {inspectSnData && (
          <div className="space-y-4">
            {/* 四阶段生命周期横向轨道 */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <div className="mb-3 text-xs font-semibold text-slate-700">
                全链路追踪时间轴（采入 → 在库 → 销售出库 → 退货质检）
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                {inspectSnData.stages.map((st, idx) => (
                  <div
                    key={st.key}
                    className={cn(
                      'rounded-lg border p-2.5 text-xs',
                      st.warning
                        ? 'border-rose-300 bg-rose-50/70'
                        : st.done
                          ? 'border-emerald-200 bg-white'
                          : 'border-slate-200/70 bg-slate-50/50 opacity-65',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11.5px] font-semibold text-slate-400">
                        STEP 0{idx + 1}
                      </span>
                      {st.warning ? (
                        <AlertTriangle className="size-3.5 text-rose-500" />
                      ) : st.done ? (
                        <CheckCircle2 className="size-3.5 text-emerald-500" />
                      ) : (
                        <Clock className="size-3.5 text-slate-300" />
                      )}
                    </div>
                    <div className="mt-1 font-semibold text-slate-900">{st.title}</div>
                    <div className="mt-1 text-[11px] leading-4 text-slate-500">{st.desc}</div>
                    {st.time && (
                      <div className="mt-1.5 font-mono text-[11.5px] tabular-nums text-slate-400">
                        {formatDateTime(st.time)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* SN 档案卡与单据直达 */}
            {inspectSnData.item && (
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="mb-2.5 text-xs font-semibold text-slate-700">
                  L0 唯一码当前档案与关联单据
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 text-xs">
                  <div>
                    <dt className="text-[11px] text-slate-400">所在实体仓</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {inspectSnData.item.warehouseName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">所在逻辑仓</dt>
                    <dd className="mt-0.5 text-slate-800">{inspectSnData.item.logicalName}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">L0 货位 / 批次</dt>
                    <dd className="mt-0.5 font-mono text-slate-800">
                      {inspectSnData.item.binLocation ?? '-'} / {inspectSnData.item.batchNo ?? '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">关联销售订单</dt>
                    <dd className="mt-0.5">
                      {inspectSnData.item.orderNo && inspectSnData.item.boundOrderId ? (
                        <DocLink
                          docNo={inspectSnData.item.orderNo}
                          docType="SALES_ORDER"
                          docId={inspectSnData.item.boundOrderId}
                          onOpen={(ref) => openDocDrawer(ref)}
                        />
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">关联履约发货单</dt>
                    <dd className="mt-0.5">
                      {inspectSnData.item.fulfillmentNo && inspectSnData.item.boundFulfillmentId ? (
                        <DocLink
                          docNo={inspectSnData.item.fulfillmentNo}
                          docType="FULFILLMENT"
                          docId={inspectSnData.item.boundFulfillmentId}
                          onOpen={(ref) => openDocDrawer(ref)}
                        />
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">关联售后质检单</dt>
                    <dd className="mt-0.5">
                      {inspectSnData.item.afterSalesNo && inspectSnData.item.boundAfterSalesId ? (
                        <DocLink
                          docNo={inspectSnData.item.afterSalesNo}
                          docType="AFTER_SALES"
                          docId={inspectSnData.item.boundAfterSalesId}
                          onOpen={(ref) => openDocDrawer(ref)}
                        />
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {/* 不可变 SN 异动流水明细 */}
            <div className="rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Truck className="size-3.5 text-[#1664FF]" />
                  不可变 SN 流转事件时间轴（{inspectSnData.events.length} 条）
                </span>
              </div>
              <div className="p-3.5">
                {inspectSnData.events.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                    该唯一码自期初/采购入库后一直处于静态在库状态，尚无出库或逆向质检流转事件。
                  </div>
                ) : (
                  <div className="space-y-3 border-l-2 border-[#BFD5FF] pl-3.5">
                    {inspectSnData.events.map((ev) => {
                      const toMeta = SN_STATUS_META[ev.toStatus];
                      return (
                        <div key={ev.id} className="relative text-xs">
                          <span className="absolute -left-[19px] top-1 size-2 rounded-full bg-[#1664FF] ring-2 ring-white" />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-slate-500">
                                {ev.fromStatus}
                              </span>
                              <span className="text-slate-300">→</span>
                              <StatusPill tone={toMeta.tone} dot size="sm">
                                {toMeta.label}
                              </StatusPill>
                              <DocLink
                                docNo={ev.refDoc.docNo}
                                docRef={ev.refDoc}
                                size="xs"
                                onOpen={(ref) => openDocDrawer(ref)}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-slate-400">
                              {formatDateTime(ev.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1 text-slate-600">{ev.note}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            操作人：{ev.operator} · 仓库：{pwMap.get(ev.warehouseId)?.name ?? ev.warehouseId}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
