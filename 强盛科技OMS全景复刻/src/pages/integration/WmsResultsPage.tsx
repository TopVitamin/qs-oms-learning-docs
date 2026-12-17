import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowDownUp,
  PackageCheck,
  Play,
  Plus,
  RotateCcw,
  ScanBarcode,
  Truck,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type BulkActionItem, type StatusTabItem } from '@/components/oms';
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
import type { DocumentRef, WmsResultCategory, WmsResultRecord } from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  FormField,
  JsonHighlightBlock,
  mutateIntegrationStore,
  useIntegrationDispatch,
  WMS_CATEGORY_META,
  WMS_CONVERT_STATUS_META,
} from './integrationUtils';

const ALL_CATEGORIES: WmsResultCategory[] = [
  'SHIPMENT_OUTBOUND',
  'RETURN_INBOUND',
  'PURCHASE_OR_TRANSFER',
  'STOCKTAKE_RESULT',
];

export default function WmsResultsPage() {
  const wmsResultQueue = useOmsStore((s) => s.ops.wmsResultQueue);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const purchaseOrders = useOmsStore((s) => s.supplyPromo.purchaseOrders);
  const transferOrders = useOmsStore((s) => s.allocation.transferOrders);
  const snItems = useOmsStore((s) => s.inventory.snItems);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);

  const dispatchAction = useIntegrationDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeCategory, setActiveCategory] = useState<WmsResultCategory>('SHIPMENT_OUTBOUND');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');

  // 详情抽屉
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [manualSnInput, setManualSnInput] = useState('');

  // 手工补录结果单弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [draftCategory, setDraftCategory] = useState<WmsResultCategory>('SHIPMENT_OUTBOUND');
  const [draftWarehouseId, setDraftWarehouseId] = useState('WH-EC-SH');
  const [draftSourceDocNo, setDraftSourceDocNo] = useState('');
  const [draftWaybillNo, setDraftWaybillNo] = useState('');
  const [draftCarrierCode, setDraftCarrierCode] = useState('SF');
  const [draftExpectedQty, setDraftExpectedQty] = useState(1);
  const [draftActualQty, setDraftActualQty] = useState(1);
  const [draftBatchNo, setDraftBatchNo] = useState('');
  const [draftStocktakeSku, setDraftStocktakeSku] = useState('QS-GAN-140W');

  const whNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );

  // 根据 sourceDocNo + sourceDocType 精确解析 docId 供 DocLink 压栈
  const resolveDocId = (rec: WmsResultRecord): string => {
    if (rec.sourceDocType === 'FULFILLMENT') {
      return fulfillments.find((f) => f.fulfillmentNo === rec.sourceDocNo)?.id ?? rec.sourceDocNo;
    }
    if (rec.sourceDocType === 'AFTER_SALES') {
      return (
        afterSales.find((a) => a.afterSalesNo === rec.sourceDocNo || a.rmaNo === rec.sourceDocNo)
          ?.id ?? rec.sourceDocNo
      );
    }
    if (rec.sourceDocType === 'PURCHASE_ORDER') {
      return purchaseOrders.find((p) => p.poNo === rec.sourceDocNo)?.id ?? rec.sourceDocNo;
    }
    if (rec.sourceDocType === 'TRANSFER_ORDER') {
      return transferOrders.find((t) => t.transferNo === rec.sourceDocNo)?.id ?? rec.sourceDocNo;
    }
    return rec.sourceDocNo;
  };

  // 各类别计数
  const categoryCountMap = useMemo(() => {
    const counts: Record<WmsResultCategory, { total: number; actionable: number }> = {
      SHIPMENT_OUTBOUND: { total: 0, actionable: 0 },
      RETURN_INBOUND: { total: 0, actionable: 0 },
      PURCHASE_OR_TRANSFER: { total: 0, actionable: 0 },
      STOCKTAKE_RESULT: { total: 0, actionable: 0 },
    };
    for (const w of wmsResultQueue) {
      counts[w.category].total += 1;
      if (w.convertStatus === 'PENDING' || w.convertStatus === 'FAILED') {
        counts[w.category].actionable += 1;
      }
    }
    return counts;
  }, [wmsResultQueue]);

  // 当前 Tab 数据与状态 Tabs
  const categoryRows = useMemo(
    () => wmsResultQueue.filter((w) => w.category === activeCategory),
    [wmsResultQueue, activeCategory],
  );

  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (s: WmsResultRecord['convertStatus']) =>
      categoryRows.filter((w) => w.convertStatus === s).length;
    return [
      { key: 'ALL', label: '全部结果单', count: categoryRows.length },
      { key: 'PENDING', label: '待审核转换', count: cnt('PENDING'), tone: 'warning' },
      { key: 'FAILED', label: '转换异常', count: cnt('FAILED'), tone: 'danger' },
      { key: 'CONVERTED', label: '已转换入账', count: cnt('CONVERTED'), tone: 'success' },
      { key: 'CANCELLED', label: '已作废', count: cnt('CANCELLED'), tone: 'neutral' },
    ];
  }, [categoryRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryRows.filter((w) => {
      if (statusTab !== 'ALL' && w.convertStatus !== statusTab) return false;
      if (!q) return true;
      return (
        w.resultNo.toLowerCase().includes(q) ||
        w.sourceDocNo.toLowerCase().includes(q) ||
        (w.waybillNo ?? '').toLowerCase().includes(q) ||
        (w.errorMessage ?? '').toLowerCase().includes(q)
      );
    });
  }, [categoryRows, statusTab, search]);

  // 取消无效单（始终基于最新 Store 队列校验，防止已转换入账单被陈旧闭包覆盖为作废）
  const handleCancelResult = (ids: string[]) => {
    const latestQueue = useOmsStore.getState().ops.wmsResultQueue;
    const validIds = new Set(
      latestQueue
        .filter(
          (w) =>
            ids.includes(w.id) &&
            (w.convertStatus === 'PENDING' || w.convertStatus === 'FAILED'),
        )
        .map((w) => w.id),
    );
    if (validIds.size === 0) {
      pushToast({ tone: 'warning', title: '无可取消单据', description: '已转换入账或已作废的WMS结果单不可再次取消' });
      return;
    }
    mutateIntegrationStore(
      (prev) => ({
        ops: {
          ...prev.ops,
          wmsResultQueue: prev.ops.wmsResultQueue.map((w) =>
            validIds.has(w.id) &&
            (w.convertStatus === 'PENDING' || w.convertStatus === 'FAILED')
              ? { ...w, convertStatus: 'CANCELLED', errorMessage: undefined }
              : w,
          ),
        },
      }),
      {
        action: 'INTEGRATION_CANCEL_WMS_RESULT',
        summary: `取消作废 ${validIds.size} 条无效 WMS 出入库结果单`,
      },
    );
    pushToast({
      tone: 'info',
      title: `已作废 ${validIds.size} 条 WMS 结果单`,
      description: '已标记为已取消作废，不会再驱动库存扣减。',
    });
  };

  // 批量操作栏（批量审核转换 + 批量取消无效单）
  const bulkActions = useMemo<BulkActionItem<WmsResultRecord>[]>(
    () => [
      {
        key: 'bulk-convert',
        label: '批量审核转换入账',
        icon: <Play className="size-3.5" />,
        variant: 'primary',
        disabled: (rows) =>
          !rows.some((r) => r.convertStatus === 'PENDING' || r.convertStatus === 'FAILED'),
        disabledReason: '所选记录中无待转换或失败可重试的结果单',
        onClick: (rows, clearSelection) => {
          let okCount = 0;
          let failCount = 0;
          for (const row of rows) {
            if (row.convertStatus !== 'PENDING' && row.convertStatus !== 'FAILED') continue;
            const res = dispatchAction(
              {
                type: 'INTEGRATION_CONVERT_WMS_RESULT',
                resultId: row.id,
                operator: 'WMS队列批量审核',
              },
              { silent: true },
            );
            if (res.ok) okCount += 1;
            else failCount += 1;
          }
          clearSelection();
          pushToast({
            tone: failCount > 0 ? 'warning' : 'success',
            title: `批量转换完成：成功 ${okCount} 笔${failCount > 0 ? `，失败 ${failCount} 笔` : ''}`,
            description:
              failCount > 0
                ? '部分结果单因缺少SN或业务状态受限未能入账，请点开详情补录后重试。'
                : '全部选中WMS结果单已驱动OMS发货/入库与库存实扣入账。',
          });
        },
      },
      {
        key: 'bulk-cancel',
        label: '取消无效单',
        icon: <XCircle className="size-3.5" />,
        variant: 'danger',
        disabled: (rows) => rows.every((r) => r.convertStatus === 'CONVERTED' || r.convertStatus === 'CANCELLED'),
        onClick: (rows, clearSelection) => {
          handleCancelResult(rows.map((r) => r.id));
          clearSelection();
        },
      },
    ],
    [dispatchAction, pushToast],
  );

  // 打开手工补录弹窗（自动预选合适单据）
  const openCreateModal = () => {
    setDraftCategory(activeCategory);
    if (activeCategory === 'SHIPMENT_OUTBOUND') {
      const candFo = fulfillments.find(
        (f) => f.fulfillmentNodeType === 'WAREHOUSE' && f.status !== 'SHIPPED' && f.status !== 'CANCELLED',
      );
      setDraftWarehouseId(candFo?.physicalWarehouseId ?? 'WH-EC-SH');
      setDraftSourceDocNo(candFo?.fulfillmentNo ?? 'FO-20261216-0002');
      setDraftWaybillNo(`SF1498${Date.now().toString().slice(-6)}`);
      setDraftCarrierCode(candFo?.carrierCode ?? 'SF');
      const qty = candFo ? candFo.items.reduce((s, it) => s + it.qty, 0) : 1;
      setDraftExpectedQty(qty);
      setDraftActualQty(qty);
    } else if (activeCategory === 'PURCHASE_OR_TRANSFER') {
      const candPo = purchaseOrders.find((p) => p.status === 'IN_TRANSIT' || p.status === 'APPROVED');
      const candTr = transferOrders.find((t) => t.status === 'OUTBOUND_IN_TRANSIT');
      if (candPo) {
        setDraftWarehouseId(candPo.targetWarehouseId);
        setDraftSourceDocNo(candPo.poNo);
        const qty = candPo.lines.reduce((s, l) => s + l.orderQty, 0);
        setDraftExpectedQty(qty);
        setDraftActualQty(qty);
      } else if (candTr) {
        setDraftWarehouseId(candTr.toWarehouseId);
        setDraftSourceDocNo(candTr.transferNo);
        const qty = candTr.lines.reduce((s, l) => s + l.plannedQty, 0);
        setDraftExpectedQty(qty);
        setDraftActualQty(qty);
      } else {
        setDraftWarehouseId('WH-EC-SH');
        setDraftSourceDocNo('PO-20261215-0001');
        setDraftExpectedQty(40);
        setDraftActualQty(40);
      }
      setDraftWaybillNo('');
    } else if (activeCategory === 'RETURN_INBOUND') {
      const candAs = afterSales.find((a) => a.status === 'WAITING_BUYER_RETURN') ?? afterSales[0];
      setDraftWarehouseId(candAs?.returnWarehouseId ?? 'WH-EC-SH');
      setDraftSourceDocNo(candAs?.afterSalesNo ?? 'AS-20261216-0001');
      setDraftWaybillNo(`SF1499${Date.now().toString().slice(-6)}`);
      setDraftExpectedQty(1);
      setDraftActualQty(1);
    } else {
      setDraftWarehouseId('WH-EC-SH');
      setDraftSourceDocNo(`WR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-0009`);
      setDraftWaybillNo('');
      setDraftExpectedQty(100);
      setDraftActualQty(100);
    }
    setDraftBatchNo('');
    setCreateOpen(true);
  };

  const handleConfirmCreateResult = () => {
    if (!draftSourceDocNo.trim()) {
      pushToast({ tone: 'error', title: '来源单号不能为空', description: '请填写或选择来源业务单号' });
      return;
    }
    if (draftCategory === 'STOCKTAKE_RESULT' && !draftStocktakeSku.trim()) {
      pushToast({ tone: 'error', title: '请选择盘点物料', description: '盘点结果单必须指定具体物料编码(SKU)' });
      return;
    }
    const now = new Date().toISOString();
    const docTypeMap: Record<WmsResultCategory, DocumentRef['docType']> = {
      SHIPMENT_OUTBOUND: 'FULFILLMENT',
      RETURN_INBOUND: 'AFTER_SALES',
      PURCHASE_OR_TRANSFER: draftSourceDocNo.startsWith('TR-') ? 'TRANSFER_ORDER' : 'PURCHASE_ORDER',
      STOCKTAKE_RESULT: 'STOCK_DOC',
    };
    const resultNo = `WRES-${now.slice(0, 10).replace(/-/g, '')}-${String(
      wmsResultQueue.length + 1,
    ).padStart(4, '0')}`;
    const rawPayload = {
      resultNo,
      category: draftCategory,
      warehouseId: draftWarehouseId,
      sourceDocNo: draftSourceDocNo.trim(),
      sku: draftCategory === 'STOCKTAKE_RESULT' ? draftStocktakeSku.trim() : undefined,
      waybillNo: draftWaybillNo.trim() || undefined,
      carrierCode: draftCategory === 'SHIPMENT_OUTBOUND' ? draftCarrierCode : undefined,
      expectedQty: draftExpectedQty,
      actualQty: draftActualQty,
      batchNo: draftBatchNo.trim() || undefined,
      reportedAt: now,
    };
    const nextRec: WmsResultRecord = {
      id: `wmsq-${Date.now()}`,
      resultNo,
      category: draftCategory,
      warehouseId: draftWarehouseId,
      sourceDocNo: draftSourceDocNo.trim(),
      sourceDocType: docTypeMap[draftCategory],
      waybillNo: draftWaybillNo.trim() || undefined,
      carrierCode: draftCategory === 'SHIPMENT_OUTBOUND' ? draftCarrierCode : undefined,
      expectedQty: Math.max(0, draftExpectedQty),
      actualQty: Math.max(0, draftActualQty),
      batchNo: draftBatchNo.trim() || undefined,
      convertStatus: 'PENDING',
      rawJson: JSON.stringify(rawPayload),
      receivedAt: now,
    };

    mutateIntegrationStore(
      (prev) => ({
        ops: {
          ...prev.ops,
          wmsResultQueue: [nextRec, ...prev.ops.wmsResultQueue],
        },
      }),
      {
        action: 'INTEGRATION_MANUAL_CREATE_WMS_RESULT',
        summary: `手工补录 WMS 结果单 ${resultNo}（关联 ${nextRec.sourceDocNo}）`,
      },
    );

    setActiveCategory(draftCategory);
    setStatusTab('ALL');
    setCreateOpen(false);
    setSelectedId(nextRec.id);
    pushToast({
      tone: 'success',
      title: `已补录 WMS 结果单 ${resultNo}`,
      description: '可立即点击「审核转换」驱动OMS状态流转与库存实扣。',
    });
  };

  // 为缺失SN的发货结果单补录 SN 并立即转换
  const handleFixSnAndConvert = (rec: WmsResultRecord, snList: string[]) => {
    if (snList.length === 0) {
      pushToast({ tone: 'error', title: '请输入或选择至少 1 个有效 SN 码' });
      return;
    }
    let nextJson = rec.rawJson;
    try {
      const parsed = JSON.parse(rec.rawJson) as Record<string, unknown>;
      parsed.snCodes = snList;
      nextJson = JSON.stringify(parsed);
    } catch {
      // 保留原 rawJson
    }

    mutateIntegrationStore(
      (prev) => ({
        ops: {
          ...prev.ops,
          wmsResultQueue: prev.ops.wmsResultQueue.map((w) =>
            w.id === rec.id
              ? { ...w, snCodes: snList, rawJson: nextJson, errorMessage: undefined, convertStatus: 'PENDING' }
              : w,
          ),
        },
      }),
      {
        action: 'INTEGRATION_PATCH_WMS_RESULT_SN',
        summary: `为 WMS 结果单 ${rec.resultNo} 补录在库 SN 码 [${snList.join(', ')}]`,
      },
    );

    dispatchAction(
      {
        type: 'INTEGRATION_CONVERT_WMS_RESULT',
        resultId: rec.id,
        operator: '补录SN后转换',
      },
      { successTitle: '补录 SN 并审核转换成功' },
    );
    setManualSnInput('');
  };

  // ==================== 表格列定义 ====================
  const columns = useMemo<ColumnDef<WmsResultRecord, unknown>[]>(
    () => [
      {
        id: 'resultNo',
        accessorKey: 'resultNo',
        header: 'WMS结果单号',
        size: 175,
        meta: { mono: true, headerLabel: 'WMS结果单号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
            {row.original.resultNo}
          </span>
        ),
      },
      {
        id: 'sourceDocNo',
        accessorKey: 'sourceDocNo',
        header: '关联业务单据',
        size: 180,
        meta: { mono: true, headerLabel: '来源业务单号' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink
                docNo={r.sourceDocNo}
                docType={r.sourceDocType}
                docId={resolveDocId(r)}
              />
              <div className="text-[11px] text-slate-400">
                {whNameMap.get(r.warehouseId) ?? r.warehouseId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'waybill',
        header: '承运商 / 运单 / 批次SN',
        size: 245,
        meta: { headerLabel: '物流与SN批次' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5 text-xs">
              {r.waybillNo ? (
                <div className="font-mono tabular-nums text-slate-800">
                  <span className="text-slate-400">{r.carrierCode ?? '快递'} · </span>
                  {r.waybillNo}
                </div>
              ) : (
                <div className="text-slate-400">无外部快递运单</div>
              )}
              <div className="flex flex-wrap items-center gap-1">
                {r.batchNo && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11.5px] text-slate-600">
                    批次 {r.batchNo}
                  </span>
                )}
                {r.snCodes && r.snCodes.length > 0 ? (
                  <DocLink
                    docNo={r.snCodes[0]}
                    docType="SN_ITEM"
                    docId={r.snCodes[0]}
                    size="xs"
                  />
                ) : r.category === 'SHIPMENT_OUTBOUND' && r.convertStatus === 'FAILED' ? (
                  <StatusPill tone="danger" size="sm">
                    缺失 SN 唯一码
                  </StatusPill>
                ) : null}
                {r.snCodes && r.snCodes.length > 1 && (
                  <span className="text-[11.5px] text-[#1664FF]">+{r.snCodes.length - 1}个SN</span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'qtyCompare',
        header: '计划 / 实操数量',
        size: 135,
        meta: { numeric: true, headerLabel: '计划/实操数' },
        cell: ({ row }) => {
          const r = row.original;
          const diff = r.actualQty - r.expectedQty;
          return (
            <div className="text-right font-mono text-xs tabular-nums">
              <span className="text-slate-500">{formatNumber(r.expectedQty)}</span>
              <span className="mx-1 text-slate-300">→</span>
              <strong className={diff === 0 ? 'text-[#1D2129]' : 'text-[#CB2634]'}>
                {formatNumber(r.actualQty)}
              </strong>
              {diff !== 0 && (
                <div className="text-[11.5px] text-rose-600">
                  差异 {diff > 0 ? `+${diff}` : diff}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'convertStatus',
        accessorKey: 'convertStatus',
        header: '转换状态与诊断',
        size: 225,
        meta: { headerLabel: '转换状态' },
        cell: ({ row }) => {
          const r = row.original;
          const meta = WMS_CONVERT_STATUS_META[r.convertStatus];
          return (
            <div className="space-y-0.5">
              <StatusPill tone={meta.tone} dot size="sm">
                {meta.label}
              </StatusPill>
              {r.errorMessage && (
                <div className="truncate text-[11px] text-rose-600" title={r.errorMessage}>
                  {r.errorMessage}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'receivedAt',
        accessorKey: 'receivedAt',
        header: '回传接收时间',
        size: 145,
        meta: { mono: true, headerLabel: '接收时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.receivedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '队列操作',
        size: 235,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const r = row.original;
          const canAction = r.convertStatus === 'PENDING' || r.convertStatus === 'FAILED';
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'convert',
                  label: '审核转换',
                  tone: 'primary',
                  hidden: !canAction,
                  onClick: () =>
                    dispatchAction(
                      {
                        type: 'INTEGRATION_CONVERT_WMS_RESULT',
                        resultId: r.id,
                        operator: 'WMS队列审核',
                      },
                      { successTitle: 'WMS结果单审核转换成功' },
                    ),
                },
                {
                  key: 'cancel',
                  label: '作废',
                  tone: 'danger',
                  hidden: !canAction,
                  onClick: () => handleCancelResult([r.id]),
                },
                {
                  key: 'detail',
                  label: '详情',
                  onClick: () => setSelectedId(r.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [dispatchAction, fulfillments, afterSales, purchaseOrders, transferOrders, whNameMap],
  );

  // 选中记录与候选在库 SN（供缺失 SN 时一键补录）
  const selectedRec = useMemo(
    () => wmsResultQueue.find((w) => w.id === selectedId) ?? null,
    [wmsResultQueue, selectedId],
  );
  const suggestedInStockSns = useMemo(() => {
    if (!selectedRec || selectedRec.category !== 'SHIPMENT_OUTBOUND') return [];
    const fo = fulfillments.find((f) => f.fulfillmentNo === selectedRec.sourceDocNo);
    const matCodes = fo ? new Set(fo.items.map((it) => it.baseMaterialCode)) : null;
    return snItems
      .filter(
        (s) =>
          s.status === 'IN_STOCK' &&
          s.physicalWarehouseId === selectedRec.warehouseId &&
          (!matCodes || matCodes.has(s.baseMaterialCode)),
      )
      .slice(0, 5);
  }, [fulfillments, selectedRec, snItems]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="下游仓储出入库结果队列"
        actions={
          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Plus />
            手工补录WMS结果单
          </Button>
        }
      />

      {/* 4 Tab 队列工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs
          value={activeCategory}
          onValueChange={(v) => {
            setActiveCategory(v as WmsResultCategory);
            setStatusTab('ALL');
          }}
        >
          <TabsList variant="underline">
            <TabsTrigger
              value="SHIPMENT_OUTBOUND"
              icon={<Truck />}
              badge={categoryCountMap.SHIPMENT_OUTBOUND.total}
              badgeTone={categoryCountMap.SHIPMENT_OUTBOUND.actionable > 0 ? 'danger' : 'neutral'}
            >
              发货结果单
            </TabsTrigger>
            <TabsTrigger
              value="RETURN_INBOUND"
              icon={<RotateCcw />}
              badge={categoryCountMap.RETURN_INBOUND.total}
              badgeTone={categoryCountMap.RETURN_INBOUND.actionable > 0 ? 'warning' : 'neutral'}
            >
              退货结果单
            </TabsTrigger>
            <TabsTrigger
              value="PURCHASE_OR_TRANSFER"
              icon={<PackageCheck />}
              badge={categoryCountMap.PURCHASE_OR_TRANSFER.total}
              badgeTone={categoryCountMap.PURCHASE_OR_TRANSFER.actionable > 0 ? 'warning' : 'neutral'}
            >
              采购与调拨出入库结果单
            </TabsTrigger>
            <TabsTrigger
              value="STOCKTAKE_RESULT"
              icon={<ArrowDownUp />}
              badge={categoryCountMap.STOCKTAKE_RESULT.total}
              badgeTone={categoryCountMap.STOCKTAKE_RESULT.actionable > 0 ? 'warning' : 'neutral'}
            >
              盘点与状态变更结果单
            </TabsTrigger>
          </TabsList>

          {ALL_CATEGORIES.map((cat) => (
            <TabsContent key={cat} value={cat} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-slate-50/75 px-3.5 py-2 text-xs text-slate-600">
                <span>
                  <strong className="text-slate-800">{WMS_CATEGORY_META[cat].label}：</strong>
                  {WMS_CATEGORY_META[cat].desc}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  勾选多行可唤起底部批量审核与作废栏
                </span>
              </div>

              <ProTable
                tableId={`integration-wms-results-${cat.toLowerCase()}`}
                data={filteredRows}
                columns={columns}
                getRowId={(r) => r.id}
                enableRowSelection
                bulkActions={bulkActions}
                statusTabs={statusTabs}
                activeStatusTab={statusTab}
                onStatusTabChange={setStatusTab}
                searchPlaceholder="搜索结果单号、关联业务单号、运单号或异常原因..."
                searchValue={search}
                onSearchChange={setSearch}
                pinnedLeft={['resultNo']}
                pinnedRight={['actions']}
                csvFileName={`强盛科技_WMS_${WMS_CATEGORY_META[cat].shortLabel}`}
                onRowClick={(r) => {
                  setSelectedId(r.id);
                  setManualSnInput('');
                }}
              />
            </TabsContent>
          ))}
        </Tabs>
      </div>

      {/* WMS 结果单详情与 SN 补录 / JSON 抽屉 */}
      <DetailDrawer
        open={Boolean(selectedRec)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        size="lg"
        title="WMS出入库结果单详情"
        docNo={selectedRec?.resultNo}
        status={
          selectedRec ? (
            <StatusPill tone={WMS_CONVERT_STATUS_META[selectedRec.convertStatus].tone} dot size="sm">
              {WMS_CONVERT_STATUS_META[selectedRec.convertStatus].label}
            </StatusPill>
          ) : undefined
        }
        subtitle={
          selectedRec
            ? `${WMS_CATEGORY_META[selectedRec.category].label} · ${whNameMap.get(selectedRec.warehouseId) ?? selectedRec.warehouseId}`
            : undefined
        }
      >
        {selectedRec && (
          <div className="space-y-4">
            {/* 快捷处置栏 */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <span className="mr-1 text-xs font-medium text-slate-500">结果入账：</span>
              {(selectedRec.convertStatus === 'PENDING' || selectedRec.convertStatus === 'FAILED') && (
                <>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'INTEGRATION_CONVERT_WMS_RESULT',
                          resultId: selectedRec.id,
                          operator: 'WMS结果抽屉审核',
                        },
                        { successTitle: 'WMS结果单转换入账成功' },
                      )
                    }
                  >
                    <Play />
                    审核转换并驱动OMS入账
                  </Button>
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={() => handleCancelResult([selectedRec.id])}
                  >
                    <XCircle />
                    取消无效单
                  </Button>
                </>
              )}
              {selectedRec.convertStatus === 'CONVERTED' && (
                <StatusPill tone="success" dot size="sm">
                  已成功驱动 OMS 状态流转与五层实仓入账
                </StatusPill>
              )}
            </div>

            {/* 异常诊断与快捷 SN 补录修复卡片 */}
            {selectedRec.errorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/75 p-3.5 text-xs space-y-2.5">
                <div className="flex items-start gap-2 text-rose-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-semibold">WMS 转换异常诊断</div>
                    <div className="mt-0.5 leading-5">{selectedRec.errorMessage}</div>
                  </div>
                </div>

                {selectedRec.category === 'SHIPMENT_OUTBOUND' && (
                  <div className="rounded-lg border border-rose-200/80 bg-white p-3 space-y-2">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800">
                      <ScanBarcode className="size-3.5 text-[#1664FF]" />
                      <span>补录本仓有效在库 SN 唯一码并重试转换</span>
                    </div>
                    {suggestedInStockSns.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">推荐可用在库SN：</span>
                        {suggestedInStockSns.map((sn) => (
                          <button
                            key={sn.snCode}
                            type="button"
                            onClick={() => setManualSnInput(sn.snCode)}
                            className="rounded border border-[#BFD5FF] bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[11px] text-[#1664FF] hover:bg-[#E8F0FF]"
                          >
                            {sn.snCode}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <Input
                        inputSize="sm"
                        mono
                        placeholder="输入或点击上方推荐在库SN（多个用英文逗号分隔）"
                        value={manualSnInput}
                        onChange={(e) => setManualSnInput(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          handleFixSnAndConvert(
                            selectedRec,
                            manualSnInput
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          )
                        }
                      >
                        补录并转换
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <DrawerSection title="实绩核对与单据关联">
              <DrawerKvGrid
                cols={3}
                items={[
                  { label: 'WMS结果单号', value: selectedRec.resultNo, mono: true },
                  {
                    label: '关联OMS业务单',
                    value: (
                      <DocLink
                        docNo={selectedRec.sourceDocNo}
                        docType={selectedRec.sourceDocType}
                        docId={resolveDocId(selectedRec)}
                      />
                    ),
                  },
                  {
                    label: '作业实体仓',
                    value: whNameMap.get(selectedRec.warehouseId) ?? selectedRec.warehouseId,
                  },
                  { label: '应发 / 应收数', value: formatNumber(selectedRec.expectedQty), mono: true },
                  { label: '实发 / 实收数', value: formatNumber(selectedRec.actualQty), mono: true },
                  {
                    label: '差异数',
                    value: (
                      <span
                        className={
                          selectedRec.actualQty === selectedRec.expectedQty
                            ? 'text-emerald-700 font-semibold'
                            : 'text-rose-600 font-semibold'
                        }
                      >
                        {selectedRec.actualQty - selectedRec.expectedQty}
                      </span>
                    ),
                    mono: true,
                  },
                  { label: '承运商', value: selectedRec.carrierCode ?? '-' },
                  { label: '回传运单号', value: selectedRec.waybillNo ?? '-', mono: true },
                  { label: '批次号', value: selectedRec.batchNo ?? '-', mono: true },
                  { label: '接收时间', value: formatDateTime(selectedRec.receivedAt, true), mono: true },
                ]}
              />
              {selectedRec.snCodes && selectedRec.snCodes.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                  <span className="text-[11px] text-slate-400">回传 SN 清单：</span>
                  {selectedRec.snCodes.map((sn) => (
                    <DocLink key={sn} docNo={sn} docType="SN_ITEM" docId={sn} size="xs" />
                  ))}
                </div>
              )}
            </DrawerSection>

            <JsonHighlightBlock
              title="原始 WMS 回调 JSON 报文"
              badge={
                <StatusPill tone={WMS_CATEGORY_META[selectedRec.category].tone} size="sm">
                  {selectedRec.category}
                </StatusPill>
              }
              data={selectedRec.rawJson}
            />
          </div>
        )}
      </DetailDrawer>

      {/* 手工补录 WMS 结果单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>手工补录 WMS 出入库结果单</DialogTitle>
            <DialogDescription>
              当外仓回传链路延迟或演练验证时，可补录待审核 WMS 结果单，随后执行「审核转换」真实触发 OMS 状态流转与库存实扣。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="结果单业务分类" required>
                <Select
                  value={draftCategory}
                  onValueChange={(v) => setDraftCategory(v as WmsResultCategory)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {WMS_CATEGORY_META[c].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="回传实体仓" required>
                <Select value={draftWarehouseId} onValueChange={setDraftWarehouseId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {physicalWarehouses
                      .filter((w) => w.type !== 'STORE_WAREHOUSE')
                      .map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <FormField
              label="来源 OMS 业务单号"
              required
              hint="例如发货单 FO-20261216-0002、采购单 PO-20261215-0001 或调拨单 TR-20261216-0001"
            >
              <Input
                mono
                value={draftSourceDocNo}
                onChange={(e) => setDraftSourceDocNo(e.target.value)}
              />
            </FormField>

            {draftCategory === 'SHIPMENT_OUTBOUND' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="承运商编码">
                  <Select value={draftCarrierCode} onValueChange={setDraftCarrierCode}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SF">SF · 顺丰速运</SelectItem>
                      <SelectItem value="JD_LOGISTICS">JD_LOGISTICS · 京东物流</SelectItem>
                      <SelectItem value="ZTO">ZTO · 中通快递</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="回传运单号">
                  <Input
                    mono
                    value={draftWaybillNo}
                    onChange={(e) => setDraftWaybillNo(e.target.value)}
                  />
                </FormField>
              </div>
            )}

            {draftCategory === 'STOCKTAKE_RESULT' && (
              <FormField label="盘点基础物料 (SKU)" required>
                <Select value={draftStocktakeSku} onValueChange={setDraftStocktakeSku}>
                  <SelectTrigger>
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
            )}

            <div className="grid grid-cols-3 gap-3">
              <FormField label="应发/应收数" required>
                <Input
                  type="number"
                  min={1}
                  mono
                  value={draftExpectedQty}
                  onChange={(e) => setDraftExpectedQty(Math.max(1, Number(e.target.value) || 0))}
                />
              </FormField>
              <FormField label="实发/实收数" required>
                <Input
                  type="number"
                  min={0}
                  mono
                  value={draftActualQty}
                  onChange={(e) => setDraftActualQty(Math.max(0, Number(e.target.value) || 0))}
                />
              </FormField>
              <FormField label="批次号(可选)">
                <Input
                  mono
                  placeholder="LOT-..."
                  value={draftBatchNo}
                  onChange={(e) => setDraftBatchNo(e.target.value)}
                />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmCreateResult}>
              确认补录至待转换队列
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
