import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardList,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ProTable, TableActions, type ProColumnMeta } from '@/components/oms/ProTable';
import {
  Button,
  Card,
  Checkbox,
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
import type { LogicalInventory, StockDocument } from '@/types';
import {
  DeltaBadge,
  LOGICAL_TYPE_META,
  STOCK_DOC_STATUS_META,
  STOCK_DOC_TYPE_META,
  openDocDrawer,
  useInventoryDispatch,
} from './inventoryUtils';

interface CycleCountRow extends LogicalInventory {
  logicalName: string;
  physicalName: string;
  materialName: string;
  zoneLabel: string;
}

export default function AdjustmentsPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);
  const dispatchAndNotify = useInventoryDispatch();

  const [activeTab, setActiveTab] = useState('good-to-defect');
  const [postedDraftDocIds, setPostedDraftDocIds] = useState<Record<string, string>>({});

  // 新建正转次单弹窗
  const [defectOpen, setDefectOpen] = useState(false);
  const [defectPwId, setDefectPwId] = useState('WH-EC-SH');
  const [defectMatCode, setDefectMatCode] = useState('QS-GAN-140W');
  const [defectQtyInput, setDefectQtyInput] = useState('1');
  const [defectBatchNo, setDefectBatchNo] = useState<string>('NONE');
  const [selectedSnCodes, setSelectedSnCodes] = useState<string[]>([]);
  const [defectReason, setDefectReason] = useState('库内巡检发现外彩盒破损，执行正转次转移');

  // 新建盘盈亏/实物调整单弹窗
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustLwId, setAdjustLwId] = useState('LW-EC-SH-GOOD');
  const [adjustMatCode, setAdjustMatCode] = useState('QS-CBL-240W');
  const [countedQtyInput, setCountedQtyInput] = useState('358');
  const [adjustReason, setAdjustReason] = useState('月度循环盘点实盘差异核销调整');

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

  // 4 Tab 数据拆分
  const stocktakeDocs = useMemo(
    () => omsState.inventory.stockDocuments.filter((d) => d.docType === 'STOCKTAKE'),
    [omsState.inventory.stockDocuments],
  );
  const goodToDefectDocs = useMemo(
    () => omsState.inventory.stockDocuments.filter((d) => d.docType === 'GOOD_TO_DEFECTIVE'),
    [omsState.inventory.stockDocuments],
  );
  const otherInOutDocs = useMemo(
    () =>
      omsState.inventory.stockDocuments.filter((d) =>
        ['OTHER_IN', 'OTHER_OUT', 'PURCHASE_IN', 'TRANSFER_OUT', 'TRANSFER_IN'].includes(d.docType),
      ),
    [omsState.inventory.stockDocuments],
  );

  const cycleCountRows = useMemo<CycleCountRow[]>(
    () =>
      omsState.inventory.logicalInventories
        .filter((li) => li.onHandQty > 0)
        .map((li) => ({
          ...li,
          logicalName: lwMap.get(li.logicalWarehouseId)?.name ?? li.logicalWarehouseId,
          physicalName: pwMap.get(li.physicalWarehouseId)?.name ?? li.physicalWarehouseId,
          materialName: matMap.get(li.baseMaterialCode)?.name ?? li.baseMaterialCode,
          zoneLabel:
            li.logicalType === 'GOOD_SUPPLY'
              ? 'A区-正品上架区'
              : li.logicalType === 'PROMO_RESERVE'
                ? 'P区-大促隔离区'
                : 'D区-残次待检区',
        })),
    [omsState.inventory.logicalInventories, lwMap, pwMap, matMap],
  );

  // 正转次实时守恒预演数据
  const defectPreview = useMemo(() => {
    const goodInv = omsState.inventory.logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === defectPwId &&
        li.baseMaterialCode === defectMatCode &&
        li.logicalType === 'GOOD_SUPPLY',
    );
    const defectInv = omsState.inventory.logicalInventories.find(
      (li) =>
        li.physicalWarehouseId === defectPwId &&
        li.baseMaterialCode === defectMatCode &&
        li.logicalType === 'DEFECTIVE',
    );
    const mat = matMap.get(defectMatCode);
    const batches = omsState.inventory.batches.filter(
      (b) =>
        b.physicalWarehouseId === defectPwId &&
        b.baseMaterialCode === defectMatCode &&
        b.qty > 0,
    );
    const availableSns = omsState.inventory.snItems
      .filter(
        (s) =>
          s.physicalWarehouseId === defectPwId &&
          s.baseMaterialCode === defectMatCode &&
          s.status === 'IN_STOCK',
      )
      .slice(0, 12);
    return {
      goodInv,
      defectInv,
      goodAvail: goodInv?.availableQty ?? 0,
      goodOnHand: goodInv?.onHandQty ?? 0,
      defectOnHand: defectInv?.onHandQty ?? 0,
      isSnManaged: Boolean(mat?.snManaged),
      isBatchManaged: Boolean(mat?.batchManaged),
      batches,
      availableSns,
    };
  }, [omsState.inventory, defectPwId, defectMatCode, matMap]);

  // 实物调整当前账面数据
  const adjustCurrentInv = useMemo(
    () =>
      omsState.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === adjustLwId && li.baseMaterialCode === adjustMatCode,
      ),
    [omsState.inventory.logicalInventories, adjustLwId, adjustMatCode],
  );

  const parsedDefectQty = defectQtyInput.trim() === '' ? Number.NaN : Number(defectQtyInput);
  const defectInvalid =
    !Number.isInteger(parsedDefectQty) ||
    parsedDefectQty <= 0 ||
    parsedDefectQty > defectPreview.goodAvail;

  const parsedCounted = countedQtyInput.trim() === '' ? Number.NaN : Number(countedQtyInput);
  const minAllowedCounted =
    (adjustCurrentInv?.reservedQty ?? 0) + (adjustCurrentInv?.frozenQty ?? 0);
  const adjustInvalid =
    !Number.isInteger(parsedCounted) ||
    parsedCounted < 0 ||
    parsedCounted < minAllowedCounted;
  const adjustDelta = Number.isFinite(parsedCounted)
    ? parsedCounted - (adjustCurrentInv?.onHandQty ?? 0)
    : 0;

  const handleSubmitGoodToDefective = () => {
    if (defectInvalid) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_GOOD_TO_DEFECTIVE',
        physicalWarehouseId: defectPwId,
        baseMaterialCode: defectMatCode,
        qty: parsedDefectQty,
        batchNo: defectBatchNo !== 'NONE' ? defectBatchNo : undefined,
        snCodes:
          selectedSnCodes.length > 0 ? selectedSnCodes.slice(0, parsedDefectQty) : undefined,
        reason: defectReason.trim() || '仓内正转次报残',
        operator: '仓库主管',
      },
      '正转次单已审核过账（实体仓总量净变动 = 0）',
    );
    if (res.ok) {
      setDefectOpen(false);
      setSelectedSnCodes([]);
      setActiveTab('good-to-defect');
    }
  };

  const handleSubmitStocktakeAdjust = () => {
    if (adjustInvalid) return;
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_STOCKTAKE_ADJUST',
        logicalWarehouseId: adjustLwId,
        baseMaterialCode: adjustMatCode,
        countedQty: parsedCounted,
        reason: adjustReason.trim() || '实盘盘盈亏调整',
        operator: '仓库盘点员',
      },
      '实物调整单已审核过账，六口径库存实时更新',
    );
    if (res.ok) {
      setAdjustOpen(false);
      setActiveTab('stocktake');
    }
  };

  const handlePostDraftStocktake = (doc: StockDocument) => {
    const line = doc.lines[0];
    if (!line || !doc.fromLogicalWarehouseId) return;
    const inv = omsState.inventory.logicalInventories.find(
      (li) =>
        li.logicalWarehouseId === doc.fromLogicalWarehouseId &&
        li.baseMaterialCode === line.baseMaterialCode,
    );
    if (!inv) return;
    const targetCounted =
      line.countedQty !== undefined
        ? Math.max(inv.reservedQty + inv.frozenQty, line.countedQty)
        : Math.max(inv.reservedQty + inv.frozenQty, inv.onHandQty + line.qty);
    const res = dispatchAndNotify(
      {
        type: 'INVENTORY_STOCKTAKE_ADJUST',
        logicalWarehouseId: doc.fromLogicalWarehouseId,
        baseMaterialCode: line.baseMaterialCode,
        countedQty: targetCounted,
        draftStockDocId: doc.id,
        reason: `审核过账草稿单 ${doc.docNo}：${doc.reasonText ?? ''}`,
        operator: '仓库主管',
      },
      `调整单 ${doc.docNo} 已审核过账生效`,
    );
    if (res.ok && res.primaryDoc) {
      setPostedDraftDocIds((prev) => ({ ...prev, [doc.id]: res.primaryDoc!.docNo }));
    }
  };

  const openCycleCountAdjust = (row: CycleCountRow) => {
    setAdjustLwId(row.logicalWarehouseId);
    setAdjustMatCode(row.baseMaterialCode);
    setCountedQtyInput(String(row.onHandQty));
    setAdjustReason(`仓区 ${row.zoneLabel} 循环盘点实盘录入`);
    setAdjustOpen(true);
  };

  // ==================== 列定义 ====================

  const stocktakeColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '调整单号',
        size: 168,
        meta: { mono: true, headerLabel: '调整单号' } satisfies ProColumnMeta<StockDocument>,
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
        accessorKey: 'physicalWarehouseId',
        header: '实体仓 / 逻辑仓',
        size: 205,
        meta: { headerLabel: '仓库' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-900">
              {pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId}
            </div>
            <div className="text-[11px] text-slate-400">
              {(row.original.fromLogicalWarehouseId &&
                lwMap.get(row.original.fromLogicalWarehouseId)?.name) ||
                '-'}
            </div>
          </div>
        ),
      },
      {
        id: 'lines',
        header: '物料账面 vs 实盘明细',
        size: 260,
        meta: { headerLabel: '调整明细' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs font-mono tabular-nums">
            {row.original.lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="font-semibold text-[#1664FF]">{l.baseMaterialCode}</span>
                {l.systemQty !== undefined && l.countedQty !== undefined ? (
                  <span className="text-slate-500">
                    账 {l.systemQty} → 实 {l.countedQty}
                  </span>
                ) : null}
                <DeltaBadge value={l.qty} />
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'reasonText',
        accessorKey: 'reasonText',
        header: '调整原因',
        size: 210,
        meta: { headerLabel: '调整原因' } satisfies ProColumnMeta<StockDocument>,
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '过账状态',
        size: 112,
        meta: { headerLabel: '过账状态' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => {
          const isPostedOverride = Boolean(postedDraftDocIds[row.original.id]);
          const status = isPostedOverride ? 'COMPLETED' : row.original.status;
          const m = STOCK_DOC_STATUS_META[status];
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
        size: 155,
        meta: { headerLabel: '制单人/时间' } satisfies ProColumnMeta<StockDocument>,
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
        header: '操作',
        size: 126,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => {
          const isDraft =
            row.original.status === 'DRAFT' && !postedDraftDocIds[row.original.id];
          if (!isDraft) {
            return (
              <span className="inline-flex items-center gap-1 text-xs text-[#4E5969]">
                <CheckCircle2 className="size-3.5 text-[#1664FF]" />
                已过账
              </span>
            );
          }
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'post',
                  label: '审核过账',
                  tone: 'primary',
                  onClick: () => handlePostDraftStocktake(row.original),
                },
              ]}
            />
          );
        },
      },
    ],
    [pwMap, lwMap, postedDraftDocIds],
  );

  const defectColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '正转次单号',
        size: 168,
        meta: { mono: true, headerLabel: '正转次单号' } satisfies ProColumnMeta<StockDocument>,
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
        id: 'route',
        header: '同仓流向（正品 → 残次）',
        size: 240,
        meta: { headerLabel: '逻辑仓流向' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="text-xs">
            <div className="font-medium text-slate-900">
              {pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId}
            </div>
            <div className="text-[11px] text-[#4E5969]">
              <span className="text-[#1D2129]">正品仓</span> →{' '}
              <span className="text-[#CB2634]">残次仓</span>
            </div>
          </div>
        ),
      },
      {
        id: 'lines',
        header: '物料 / 批次 / SN',
        size: 230,
        meta: { headerLabel: '明细' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs">
            {row.original.lines.map((l, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1.5 font-mono">
                <span className="font-semibold text-[#1664FF]">{l.baseMaterialCode}</span>
                {l.batchNo && (
                  <StatusPill tone="warning" size="sm">
                    {l.batchNo}
                  </StatusPill>
                )}
                {l.snCodes && l.snCodes.length > 0 && (
                  <StatusPill tone="special" size="sm">
                    SN ×{l.snCodes.length}
                  </StatusPill>
                )}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'qty',
        header: '转残件数',
        size: 88,
        meta: { numeric: true, headerLabel: '转残件数' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-[#1D2129]">
            {formatNumber(row.original.lines.reduce((s, l) => s + l.qty, 0))}
          </span>
        ),
      },
      {
        id: 'conservation',
        header: '实体仓总量守恒',
        size: 138,
        meta: { headerLabel: '守恒核验', csvFormatter: () => '净变动 = 0' } satisfies ProColumnMeta<StockDocument>,
        cell: () => (
          <StatusPill tone="success" size="sm" icon={<ShieldCheck />}>
            实体净增 = 0
          </StatusPill>
        ),
      },
      {
        id: 'reasonText',
        accessorKey: 'reasonText',
        header: '报残原因',
        size: 220,
        meta: { headerLabel: '报残原因' } satisfies ProColumnMeta<StockDocument>,
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '过账时间',
        size: 145,
        meta: { mono: true, headerLabel: '过账时间' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
    ],
    [pwMap],
  );

  const cycleCountColumns = useMemo<ColumnDef<CycleCountRow>[]>(
    () => [
      {
        id: 'zoneLabel',
        accessorKey: 'zoneLabel',
        header: '盘点仓区',
        size: 132,
        meta: { headerLabel: '盘点仓区' } satisfies ProColumnMeta<CycleCountRow>,
        cell: ({ row }) => (
          <StatusPill tone={LOGICAL_TYPE_META[row.original.logicalType].tone} size="sm">
            {row.original.zoneLabel}
          </StatusPill>
        ),
      },
      {
        id: 'logicalName',
        accessorKey: 'logicalName',
        header: '逻辑仓',
        size: 195,
        meta: { headerLabel: '逻辑仓' } satisfies ProColumnMeta<CycleCountRow>,
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料',
        size: 195,
        meta: { headerLabel: '基础物料' } satisfies ProColumnMeta<CycleCountRow>,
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
        id: 'onHandQty',
        accessorKey: 'onHandQty',
        header: '系统账面实物',
        size: 108,
        meta: { numeric: true, headerLabel: '系统账面实物' } satisfies ProColumnMeta<CycleCountRow>,
        cell: ({ row }) => formatNumber(row.original.onHandQty),
      },
      {
        id: 'committed',
        header: '已预占+冻结底线',
        size: 122,
        meta: { numeric: true, headerLabel: '预占+冻结底线' } satisfies ProColumnMeta<CycleCountRow>,
        cell: ({ row }) => (
          <span className="text-slate-500">
            {formatNumber(row.original.reservedQty + row.original.frozenQty)}
          </span>
        ),
      },
      {
        id: 'availableQty',
        accessorKey: 'availableQty',
        header: '账面可用',
        size: 92,
        meta: { numeric: true, headerLabel: '账面可用' } satisfies ProColumnMeta<CycleCountRow>,
        cell: ({ row }) => (
          <span className="font-medium tabular-nums text-[#1D2129]">
            {formatNumber(row.original.availableQty)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 132,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<CycleCountRow>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'adjust',
                label: '实盘过账',
                tone: 'secondary',
                onClick: () => openCycleCountAdjust(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const otherDocColumns = useMemo<ColumnDef<StockDocument>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '单据号',
        size: 168,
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
        id: 'warehouse',
        accessorKey: 'physicalWarehouseId',
        header: '实体仓',
        size: 175,
        meta: { headerLabel: '实体仓' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) =>
          pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId,
      },
      {
        id: 'lines',
        header: '出入库明细',
        size: 215,
        meta: { headerLabel: '出入库明细' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs">
            {row.original.lines.map((l, i) => (
              <div key={i}>
                {l.baseMaterialCode} × <strong>{formatNumber(l.qty)}</strong>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'reasonText',
        accessorKey: 'reasonText',
        header: '说明',
        size: 220,
        meta: { headerLabel: '说明' } satisfies ProColumnMeta<StockDocument>,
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
        meta: { mono: true, headerLabel: '时间' } satisfies ProColumnMeta<StockDocument>,
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
    ],
    [pwMap],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="库存调整、正转次与盘点"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setAdjustOpen(true)}>
              <Plus className="size-3.5" />
              新建盘盈亏/实物调整单
            </Button>
            <Button variant="primary" size="sm" onClick={() => setDefectOpen(true)}>
              <ArrowLeftRight className="size-3.5" />
              新建正转次单
            </Button>
          </>
        }
      />

      {/* 正转次守恒提示条 */}
      <Card padding="sm" className="border-emerald-200/80 bg-emerald-50/45">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
            <span>
              <strong>守恒式 5（正转次总量恒定）</strong>：同实体仓内执行「正品供货仓 -q / 残次品仓 +q」，实体仓实物总计净变动严格为{' '}
              <strong className="font-mono">0</strong>，残次仓不计入线上可售，店铺同步镜像即时下调。
            </span>
          </div>
          <StatusPill tone="success" size="sm">
            实时写入不可变流水
          </StatusPill>
        </div>
      </Card>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="stocktake" icon={<SlidersHorizontal />} badge={stocktakeDocs.length}>
            实物调整单
          </TabsTrigger>
          <TabsTrigger value="good-to-defect" icon={<ArrowLeftRight />} badge={goodToDefectDocs.length}>
            逻辑调整与正转次单
          </TabsTrigger>
          <TabsTrigger value="cycle-count" icon={<ClipboardList />} badge={cycleCountRows.length}>
            盘点单与仓区预处理
          </TabsTrigger>
          <TabsTrigger value="other-inout" badge={otherInOutDocs.length}>
            其他出入库
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stocktake">
          <ProTable
            tableId="inventory-adjust-stocktake"
            data={stocktakeDocs}
            columns={stocktakeColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索调整单号、物料编码或原因..."
            enableCsvExport
            csvFileName="实物盘点调整单"
          />
        </TabsContent>

        <TabsContent value="good-to-defect">
          <ProTable
            tableId="inventory-adjust-defect"
            data={goodToDefectDocs}
            columns={defectColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索正转次单号、实体仓、批次或原因..."
            enableCsvExport
            csvFileName="逻辑调整与正转次单"
          />
        </TabsContent>

        <TabsContent value="cycle-count">
          <ProTable
            tableId="inventory-cycle-count"
            data={cycleCountRows}
            columns={cycleCountColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索仓区、逻辑仓或物料编码..."
            enableCsvExport
            csvFileName="仓区盘点预处理清单"
          />
        </TabsContent>

        <TabsContent value="other-inout">
          <ProTable
            tableId="inventory-other-inout"
            data={otherInOutDocs}
            columns={otherDocColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索出入库单号、物料或说明..."
            enableCsvExport
            csvFileName="其他出入库单"
          />
        </TabsContent>
      </Tabs>

      {/* 新建正转次单弹窗 */}
      <Dialog open={defectOpen} onOpenChange={setDefectOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建仓内正转次调整单（一键审核过账）</DialogTitle>
            <DialogDescription>
              将实体仓内良品库存转入同实体仓残次品仓，实体仓总实物量守恒不变（净增 = 0）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">实体仓</label>
                <Select
                  value={defectPwId}
                  onValueChange={(v) => {
                    setDefectPwId(v);
                    setDefectBatchNo('NONE');
                    setSelectedSnCodes([]);
                  }}
                >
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
                <label className="mb-1 block text-xs font-medium text-slate-700">基础物料</label>
                <Select
                  value={defectMatCode}
                  onValueChange={(v) => {
                    setDefectMatCode(v);
                    setDefectBatchNo('NONE');
                    setSelectedSnCodes([]);
                  }}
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
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  正转次数量（可用上限 {formatNumber(defectPreview.goodAvail)}）
                </label>
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, defectPreview.goodAvail)}
                  step={1}
                  mono
                  error={defectInvalid}
                  value={defectQtyInput}
                  onChange={(e) => setDefectQtyInput(e.target.value)}
                  className="text-right tabular-nums"
                  rightSlot={<span className="text-xs text-slate-400">件</span>}
                />
              </div>
              {defectPreview.isBatchManaged && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    关联 FEFO 效期批次（可选）
                  </label>
                  <Select value={defectBatchNo} onValueChange={setDefectBatchNo}>
                    <SelectTrigger size="sm">
                      <SelectValue placeholder="自动按FEFO扣减或指定批次" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">不指定（按仓内批次处理）</SelectItem>
                      {defectPreview.batches.map((b) => (
                        <SelectItem key={b.id} value={b.batchNo}>
                          {b.batchNo}（余 {b.qty} 件，到期 {b.expiryDate}）
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {defectPreview.isSnManaged && defectPreview.availableSns.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    指定转残 SN 唯一码（可选，已选 {selectedSnCodes.length} 枚）
                  </span>
                  <span className="text-[11px] text-slate-400">选中 SN 将同步置为 DEFECTIVE</span>
                </div>
                <div className="grid max-h-28 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-slate-200/80 bg-slate-50/50 p-2">
                  {defectPreview.availableSns.map((sn) => {
                    const checked = selectedSnCodes.includes(sn.snCode);
                    return (
                      <label
                        key={sn.snCode}
                        className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-white text-[11px] font-mono text-slate-700"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(c) => {
                            if (c) {
                              setSelectedSnCodes((prev) => [...prev, sn.snCode]);
                            } else {
                              setSelectedSnCodes((prev) => prev.filter((x) => x !== sn.snCode));
                            }
                          }}
                        />
                        <span className="truncate">{sn.snCode}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">报残原因</label>
              <Input value={defectReason} onChange={(e) => setDefectReason(e.target.value)} />
            </div>

            {/* 守恒实时预演框 */}
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold text-emerald-900">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-emerald-600" />
                  正转次六口径守恒预演
                </span>
                <StatusPill tone="success" size="sm">
                  实体仓总量净增 = 0
                </StatusPill>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-[11px]">
                <div>
                  <span className="text-slate-500">正品仓实物：</span>
                  <span>{defectPreview.goodOnHand}</span> →{' '}
                  <strong className="text-rose-600">
                    {Math.max(0, defectPreview.goodOnHand - (defectInvalid ? 0 : parsedDefectQty))}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">残次仓实物：</span>
                  <span>{defectPreview.defectOnHand}</span> →{' '}
                  <strong className="text-amber-700">
                    {defectPreview.defectOnHand + (defectInvalid ? 0 : parsedDefectQty)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">实体仓净变动：</span>
                  <strong className="text-emerald-700">0 件</strong>
                </div>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDefectOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={defectInvalid}
              onClick={handleSubmitGoodToDefective}
            >
              <CheckCircle2 className="size-3.5" />
              一键审核过账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建盘盈亏/实物调整单弹窗 */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建盘盈亏 / 实物库存调整单</DialogTitle>
            <DialogDescription>
              录入目标逻辑仓实盘数量，系统自动核算盘盈/盘亏差异并强校验不得低于当前已预占+冻结总量。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">目标逻辑仓</label>
                <Select value={adjustLwId} onValueChange={setAdjustLwId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {omsState.master.logicalWarehouses.map((lw) => (
                      <SelectItem key={lw.id} value={lw.id}>
                        {lw.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">基础物料</label>
                <Select value={adjustMatCode} onValueChange={setAdjustMatCode}>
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

            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/75 p-2.5 text-xs">
              <div>
                <div className="text-[11.5px] text-slate-400">当前系统账面实物</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                  {formatNumber(adjustCurrentInv?.onHandQty ?? 0)} 件
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-slate-400">已预占 + 已冻结底线</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-amber-700">
                  {formatNumber(minAllowedCounted)} 件
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-slate-400">预计盘盈亏差异</div>
                <div className="mt-0.5">
                  <DeltaBadge value={Number.isFinite(adjustDelta) ? adjustDelta : 0} />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                实盘实物数量（不可小于 {formatNumber(minAllowedCounted)}）
              </label>
              <Input
                type="number"
                min={minAllowedCounted}
                step={1}
                mono
                error={adjustInvalid}
                value={countedQtyInput}
                onChange={(e) => setCountedQtyInput(e.target.value)}
                className="text-right tabular-nums"
                rightSlot={<span className="text-xs text-slate-400">件</span>}
              />
              {parsedCounted < minAllowedCounted && (
                <p className="mt-1 text-[11px] text-rose-600">
                  实盘数不可低于当前已预占+冻结库存（{minAllowedCounted} 件），请先释放占用。
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">盘点差异原因</label>
              <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setAdjustOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={adjustInvalid}
              onClick={handleSubmitStocktakeAdjust}
            >
              <CheckCircle2 className="size-3.5" />
              审核并实时过账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
