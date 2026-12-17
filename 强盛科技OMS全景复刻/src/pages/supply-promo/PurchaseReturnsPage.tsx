import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowUpFromLine,
  CheckCircle2,
  FileMinus2,
  PackageMinus,
  Plus,
  Receipt,
  Send,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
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
  Textarea,
} from '@/components/ui';
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { PurchaseReturnOrder } from '@/types';
import {
  AuditLogList,
  buildDateDocNo,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  mutateSupplyPromoStore,
  PURCHASE_RETURN_STATUS_META,
  useSupplyPromoDispatch,
} from './supplyPromoUtils';

interface ReturnOutboundRow {
  id: string;
  outboundNo: string;
  returnId: string;
  returnNo: string;
  poId: string;
  poNo: string;
  supplierName: string;
  fromWarehouseId: string;
  fromLogicalWarehouseId: string;
  plannedQty: number;
  shippedQty: number;
  diffQty: number;
  wmsStatus: 'WAITING_DISPATCH' | 'PICKING_WMS' | 'SHIPPED_WMS' | 'CANCELLED';
  totalAmountCents: number;
  createdAt: string;
  sourceReturn: PurchaseReturnOrder;
}

const OUTBOUND_STATUS_META: Record<
  ReturnOutboundRow['wmsStatus'],
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' }
> = {
  WAITING_DISPATCH: { label: '待下发WMS', tone: 'info' },
  PICKING_WMS: { label: 'WMS退厂拣货中', tone: 'warning' },
  SHIPPED_WMS: { label: 'WMS已出库回传', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

export default function PurchaseReturnsPage() {
  const purchaseReturns = useOmsStore((s) => s.supplyPromo.purchaseReturns);
  const purchaseOrders = useOmsStore((s) => s.supplyPromo.purchaseOrders);
  const purchaseSettlements = useOmsStore((s) => s.finance.purchaseSettlements);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);

  const dispatchAction = useSupplyPromoDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'orders' | 'outbound'>('orders');
  const [statusTab, setStatusTab] = useState('ALL');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, unknown>>({});

  const [outSearch, setOutSearch] = useState('');
  const [outStatusTab, setOutStatusTab] = useState('ALL');

  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('overview');

  // 新建采退单弹窗状态
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [fromWhId, setFromWhId] = useState('WH-EC-SH');
  const [fromLwId, setFromLwId] = useState('LW-EC-SH-DEFECT');
  const [materialCode, setMaterialCode] = useState('QS-PB-20K');
  const [returnQty, setReturnQty] = useState(1);
  const [unitCostCents, setUnitCostCents] = useState(13800);
  const [batchNo, setBatchNo] = useState('');
  const [reason, setReason] = useState('来料外观质检不良，申请原厂退货并生成采退应收冲减应付');

  const whNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );
  const lwNameMap = useMemo(
    () => new Map(logicalWarehouses.map((lw) => [lw.id, lw.name])),
    [logicalWarehouses],
  );
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );

  // 当前所选实体仓下的逻辑仓列表
  const candidateLogicalWarehouses = useMemo(
    () => logicalWarehouses.filter((lw) => lw.physicalWarehouseId === fromWhId),
    [logicalWarehouses, fromWhId],
  );

  // 实时查询所选逻辑仓 + 物料的可用数，辅助防止超退
  const selectedStockAvail = useMemo(() => {
    const row = logicalInventories.find(
      (i) => i.logicalWarehouseId === fromLwId && i.baseMaterialCode === materialCode,
    );
    return row?.availableQty ?? 0;
  }, [logicalInventories, fromLwId, materialCode]);

  // Tab2 派生采退出库单列表
  const outboundRows = useMemo<ReturnOutboundRow[]>(() => {
    return purchaseReturns
      .filter((r) => r.status !== 'DRAFT')
      .map((r) => {
        const plannedQty = r.lines.reduce((s, l) => s + l.returnQty, 0);
        const shippedQty = r.lines.reduce((s, l) => s + l.shippedQty, 0);
        const wmsStatus: ReturnOutboundRow['wmsStatus'] =
          r.status === 'COMPLETED'
            ? 'SHIPPED_WMS'
            : r.status === 'DISPATCHED_WMS'
              ? 'PICKING_WMS'
              : r.status === 'CANCELLED'
                ? 'CANCELLED'
                : 'WAITING_DISPATCH';
        return {
          id: `out-${r.id}`,
          outboundNo: r.returnNo.replace(/^PR-/, 'PROUT-'),
          returnId: r.id,
          returnNo: r.returnNo,
          poId: r.poId,
          poNo: r.poNo,
          supplierName: r.supplierName,
          fromWarehouseId: r.fromWarehouseId,
          fromLogicalWarehouseId: r.fromLogicalWarehouseId,
          plannedQty,
          shippedQty,
          diffQty: shippedQty - plannedQty,
          wmsStatus,
          totalAmountCents: r.totalAmountCents,
          createdAt: r.createdAt,
          sourceReturn: r,
        };
      });
  }, [purchaseReturns]);

  // KPI 指标
  const kpi = useMemo(() => {
    const pendingCount = purchaseReturns.filter((r) =>
      ['DRAFT', 'APPROVED', 'DISPATCHED_WMS'].includes(r.status),
    ).length;
    const totalReturnedQty = purchaseReturns
      .filter((r) => r.status === 'COMPLETED')
      .reduce((s, r) => s + r.lines.reduce((ls, l) => ls + l.shippedQty, 0), 0);
    const totalAmountCents = purchaseReturns
      .filter((r) => r.status !== 'CANCELLED')
      .reduce((s, r) => s + r.totalAmountCents, 0);
    const receivableBillsCount = purchaseSettlements.filter(
      (s) => s.billType === 'PURCHASE_RETURN_RECEIVABLE',
    ).length;
    return {
      totalCount: purchaseReturns.length,
      pendingCount,
      totalReturnedQty,
      totalAmountCents,
      receivableBillsCount,
    };
  }, [purchaseReturns, purchaseSettlements]);

  // 业务操作：新建采退单
  const selectedPoObj = useMemo(
    () => purchaseOrders.find((p) => p.id === selectedPoId) ?? purchaseOrders[0],
    [purchaseOrders, selectedPoId],
  );

  const candidatePoMaterials = useMemo(() => {
    if (!selectedPoObj) return [];
    return selectedPoObj.lines.map((line) => {
      const mat = materialMap.get(line.baseMaterialCode);
      const alreadyReturned = purchaseReturns
        .filter((r) => r.poId === selectedPoObj.id && r.status !== 'CANCELLED')
        .reduce(
          (sum, r) =>
            sum +
            r.lines
              .filter((rl) => rl.baseMaterialCode === line.baseMaterialCode)
              .reduce((ls, rl) => ls + rl.returnQty, 0),
          0,
        );
      return {
        code: line.baseMaterialCode,
        name: mat?.name ?? line.materialName,
        poOrderQty: line.orderQty,
        poReceivedQty: line.receivedQty,
        unitCostCents: line.unitCostCents,
        remainingReturnableQty: Math.max(0, line.receivedQty - alreadyReturned),
      };
    });
  }, [selectedPoObj, materialMap, purchaseReturns]);

  const selectedPoMatInfo = candidatePoMaterials.find((m) => m.code === materialCode);
  const maxAllowedReturnQty = Math.min(
    selectedStockAvail,
    selectedPoMatInfo?.remainingReturnableQty ?? 0,
  );

  const openCreateModal = () => {
    const defaultPo = purchaseOrders[0];
    setSelectedPoId(defaultPo?.id ?? '');
    setFromWhId(defaultPo?.targetWarehouseId ?? 'WH-EC-SH');
    setFromLwId(
      logicalWarehouses.find(
        (lw) =>
          lw.physicalWarehouseId === (defaultPo?.targetWarehouseId ?? 'WH-EC-SH') &&
          lw.logicalType === 'DEFECTIVE',
      )?.id ?? 'LW-EC-SH-DEFECT',
    );
    const firstLine = defaultPo?.lines[0];
    setMaterialCode(firstLine?.baseMaterialCode ?? 'QS-GAN-140W');
    setUnitCostCents(firstLine?.unitCostCents ?? materialMap.get('QS-GAN-140W')?.costPriceCents ?? 18500);
    setReturnQty(1);
    setBatchNo('');
    setReason('来料抽检异常/外观划伤，退回原厂返修并冲减应付账款');
    setCreateOpen(true);
  };

  const handleCreateReturn = () => {
    if (!Number.isInteger(returnQty) || returnQty <= 0) {
      pushToast({ tone: 'error', title: '数量校验失败', description: '退货数量必须为正整数' });
      return;
    }
    if (!Number.isFinite(unitCostCents) || unitCostCents < 0) {
      pushToast({ tone: 'error', title: '单价校验失败', description: '退货结算单价不可为负数' });
      return;
    }
    if (!selectedPoObj || !selectedPoMatInfo) {
      pushToast({
        tone: 'error',
        title: '物料与原PO不匹配',
        description: '仅允许对所选原采购单中包含的物料发起退货',
      });
      return;
    }
    if (returnQty > selectedPoMatInfo.remainingReturnableQty) {
      pushToast({
        tone: 'error',
        title: '超出原采购单可退余额',
        description: `原 PO ${selectedPoObj.poNo} 物料 ${materialCode} 剩余可退仅 ${selectedPoMatInfo.remainingReturnableQty} 件。`,
      });
      return;
    }
    if (returnQty > selectedStockAvail) {
      pushToast({
        tone: 'error',
        title: '逻辑仓可用库存不足',
        description: `当前所选逻辑仓 ${fromLwId} 物料 ${materialCode} 可用仅 ${selectedStockAvail} 件，无法创建 ${returnQty} 件采退单。`,
      });
      return;
    }
    const po = selectedPoObj;
    const returnNo = buildDateDocNo(
      'PR',
      purchaseReturns.map((r) => r.returnNo),
    );
    const now = new Date().toISOString();
    const newId = `pret-${Date.now()}`;
    const totalAmountCents = Math.round(returnQty * unitCostCents);

    const newRecord: PurchaseReturnOrder = {
      id: newId,
      returnNo,
      poId: po?.id ?? 'po-01',
      poNo: po?.poNo ?? 'PO-20261210-0001',
      supplierName: po?.supplierName ?? '深圳硅能微电子科技有限公司',
      fromWarehouseId: fromWhId,
      fromLogicalWarehouseId: fromLwId,
      reason: reason.trim() || '来料退厂处理',
      lines: [
        {
          baseMaterialCode: materialCode,
          returnQty,
          shippedQty: 0,
          unitCostCents,
          batchNo: batchNo.trim() || undefined,
        },
      ],
      totalAmountCents,
      status: 'DRAFT',
      createdAt: now,
    };

    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          purchaseReturns: [newRecord, ...prev.supplyPromo.purchaseReturns],
        },
      }),
      {
        action: 'PURCHASE_RETURN_CREATE',
        summary: `新建采购退货单 ${returnNo}（${materialCode}×${returnQty}，金额 ${formatCents(totalAmountCents)}）`,
        operator: '赵海峰',
      },
    );

    pushToast({
      tone: 'success',
      title: '采购退货单已创建',
      description: `采退单 ${returnNo} 已保存为草稿，请审核并推送WMS执行退厂出库。`,
    });
    setCreateOpen(false);
    setSelectedReturnId(newId);
  };

  // 审核采退单 / 推WMS / 撤销
  const handleUpdateReturnStatus = (
    pr: PurchaseReturnOrder,
    nextStatus: 'APPROVED' | 'DISPATCHED_WMS' | 'CANCELLED',
  ) => {
    const actionLabelMap = {
      APPROVED: '审核通过',
      DISPATCHED_WMS: '下发WMS退厂出库指令',
      CANCELLED: '撤销采退单',
    };
    const now = new Date().toISOString();
    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          purchaseReturns: prev.supplyPromo.purchaseReturns.map((r) =>
            r.id === pr.id ? { ...r, status: nextStatus } : r,
          ),
        },
        ops:
          nextStatus === 'DISPATCHED_WMS'
            ? {
                ...prev.ops,
                apiLogs: [
                  {
                    id: `log-pr-${Date.now()}`,
                    logNo: `API-${now.slice(0, 10).replace(/-/g, '')}-${String(
                      prev.ops.apiLogs.length + 1,
                    ).padStart(4, '0')}`,
                    channelGroup: 'WMS',
                    direction: 'OUTBOUND',
                    interfaceName: 'WMS_DISPATCH',
                    refDocNo: pr.returnNo,
                    status: 'SUCCESS',
                    retryCount: 0,
                    durationMs: 136,
                    payloadSummary: `推送采退出库单 ${pr.returnNo} 至 ${pr.fromWarehouseId}（${pr.lines
                      .map((l) => `${l.baseMaterialCode}×${l.returnQty}`)
                      .join(', ')}）`,
                    createdAt: now,
                  },
                  ...prev.ops.apiLogs,
                ],
              }
            : prev.ops,
      }),
      {
        action: `PURCHASE_RETURN_${nextStatus}`,
        summary: `采退单 ${pr.returnNo} ${actionLabelMap[nextStatus]}`,
        operator: '赵海峰',
      },
    );

    pushToast({
      tone: nextStatus === 'CANCELLED' ? 'info' : 'success',
      title: `采退单已${actionLabelMap[nextStatus]}`,
      description: `单号 ${pr.returnNo} 状态已流转至 ${PURCHASE_RETURN_STATUS_META[nextStatus].label}`,
    });
  };

  // 一键模拟 WMS 采退出库回传（调核心引擎扣库存 + 自动生成财务采退应收结算单）
  const handleSimulateOutbound = (pr: PurchaseReturnOrder) => {
    const res = dispatchAction(
      { type: 'PURCHASE_RETURN_COMPLETE', returnId: pr.id, operator: 'WMS采退出库回传' },
      { successTitle: 'WMS采退出库回传成功' },
    );
    if (!res.ok) return;

    // 联动在财务中心生成「采退应收退款单 (PURCHASE_RETURN_RECEIVABLE)」
    const now = new Date().toISOString();
    const exists = useOmsStore
      .getState()
      .finance.purchaseSettlements.some(
        (s) => s.relatedPoNo === pr.returnNo && s.billType === 'PURCHASE_RETURN_RECEIVABLE',
      );
    if (!exists) {
      mutateSupplyPromoStore(
        (prev) => ({
          finance: {
            ...prev.finance,
            purchaseSettlements: [
              {
                id: `PSB-RET-${Date.now()}`,
                settlementNo: `PRR-${now.slice(0, 10).replace(/-/g, '')}-${String(
                  prev.finance.purchaseSettlements.length + 1,
                ).padStart(4, '0')}`,
                billType: 'PURCHASE_RETURN_RECEIVABLE',
                supplierName: pr.supplierName,
                relatedPoNo: pr.returnNo,
                paymentType: 'CREDIT',
                totalAmountCents: pr.totalAmountCents,
                settledAmountCents: 0,
                unsettledAmountCents: pr.totalAmountCents,
                status: 'UNSETTLED',
                createdAt: now,
              },
              ...prev.finance.purchaseSettlements,
            ],
          },
        }),
        {
          action: 'PURCHASE_RETURN_RECEIVABLE_GENERATED',
          summary: `采退单 ${pr.returnNo} 出库回传，自动生成采退应收单（${formatCents(pr.totalAmountCents)}）`,
          operator: '业财协同引擎',
        },
      );
      pushToast({
        tone: 'info',
        title: '已同步生成采退应收结算单',
        description: `采退单 ${pr.returnNo} 对应应收退款 ${formatCents(pr.totalAmountCents)} 已入账财务「采购结算」台账。`,
      });
    }
  };

  // Tab1 状态 Tabs & 过滤
  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (s: PurchaseReturnOrder['status']) =>
      purchaseReturns.filter((r) => r.status === s).length;
    return [
      { key: 'ALL', label: '全部采退单', count: purchaseReturns.length },
      { key: 'DRAFT', label: '草稿待审', count: cnt('DRAFT'), tone: 'neutral' },
      { key: 'APPROVED', label: '已审待推仓', count: cnt('APPROVED'), tone: 'info' },
      { key: 'DISPATCHED_WMS', label: '已推WMS', count: cnt('DISPATCHED_WMS'), tone: 'warning' },
      { key: 'COMPLETED', label: '已退厂出库', count: cnt('COMPLETED'), tone: 'success' },
      { key: 'CANCELLED', label: '已撤销', count: cnt('CANCELLED'), tone: 'neutral' },
    ];
  }, [purchaseReturns]);

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'warehouseId',
        label: '退货实体仓',
        type: 'select',
        options: physicalWarehouses
          .filter((w) => w.type !== 'STORE_WAREHOUSE')
          .map((w) => ({ label: w.name, value: w.id })),
      },
    ],
    [physicalWarehouses],
  );

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const wh = filters.warehouseId as string | undefined;
    return purchaseReturns.filter((r) => {
      if (statusTab !== 'ALL' && r.status !== statusTab) return false;
      if (wh && wh !== 'ALL' && r.fromWarehouseId !== wh) return false;
      if (!q) return true;
      return (
        r.returnNo.toLowerCase().includes(q) ||
        r.poNo.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.lines.some((l) => l.baseMaterialCode.toLowerCase().includes(q))
      );
    });
  }, [purchaseReturns, statusTab, filters, search]);

  const filteredOutbounds = useMemo(() => {
    const q = outSearch.trim().toLowerCase();
    return outboundRows.filter((o) => {
      if (outStatusTab !== 'ALL' && o.wmsStatus !== outStatusTab) return false;
      if (!q) return true;
      return (
        o.outboundNo.toLowerCase().includes(q) ||
        o.returnNo.toLowerCase().includes(q) ||
        o.supplierName.toLowerCase().includes(q)
      );
    });
  }, [outboundRows, outStatusTab, outSearch]);

  // ==================== Tab1 列定义 ====================
  const returnColumns = useMemo<ColumnDef<PurchaseReturnOrder, unknown>[]>(
    () => [
      {
        id: 'returnNo',
        accessorKey: 'returnNo',
        header: '采退单号',
        size: 165,
        meta: { mono: true, headerLabel: '采退单号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
            {row.original.returnNo}
          </span>
        ),
      },
      {
        id: 'poNo',
        accessorKey: 'poNo',
        header: '关联原采购单',
        size: 160,
        meta: { mono: true, headerLabel: '关联原PO' },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.poNo}
            docType="PURCHASE_ORDER"
            docId={row.original.poId}
            label="原采购单"
          />
        ),
      },
      {
        id: 'supplierName',
        accessorKey: 'supplierName',
        header: '供应商与退货仓',
        size: 225,
        meta: { headerLabel: '供应商与退货仓' },
        cell: ({ row }) => {
          const r = row.original;
          const isDefect = r.fromLogicalWarehouseId.includes('DEFECT');
          return (
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-800">{r.supplierName}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                <span>{whNameMap.get(r.fromWarehouseId) ?? r.fromWarehouseId}</span>
                <StatusPill tone={isDefect ? 'danger' : 'info'} size="sm">
                  {isDefect ? '残次仓退厂' : '正品仓退厂'}
                </StatusPill>
              </div>
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '退货物料与原因',
        size: 260,
        meta: { headerLabel: '退货物料与原因' },
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs">
            <div className="flex flex-wrap gap-1.5 font-mono text-slate-800">
              {row.original.lines.map((l) => (
                <span key={l.baseMaterialCode} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                  {l.baseMaterialCode} × {l.returnQty}
                </span>
              ))}
            </div>
            <div className="truncate text-[11px] text-slate-500" title={row.original.reason}>
              {row.original.reason}
            </div>
          </div>
        ),
      },
      {
        id: 'qty',
        header: '实退 / 拟退',
        size: 110,
        meta: { numeric: true, headerLabel: '实退/拟退数' },
        cell: ({ row }) => {
          const plan = row.original.lines.reduce((s, l) => s + l.returnQty, 0);
          const shipped = row.original.lines.reduce((s, l) => s + l.shippedQty, 0);
          return (
            <span className="font-mono text-xs tabular-nums">
              <strong className="text-[#1D2129]">{formatNumber(shipped)}</strong>
              <span className="text-slate-400"> / {formatNumber(plan)}</span>
            </span>
          );
        },
      },
      {
        id: 'totalAmountCents',
        accessorKey: 'totalAmountCents',
        header: '采退应收额',
        size: 120,
        meta: { numeric: true, headerLabel: '采退金额' },
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-rose-600">
            -{formatCents(row.original.totalAmountCents)}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '状态',
        size: 125,
        meta: { headerLabel: '单据状态' },
        cell: ({ row }) => {
          const meta = PURCHASE_RETURN_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} dot size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '协同操作',
        size: 220,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const pr = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'approve',
                  label: '审核',
                  tone: 'primary',
                  hidden: pr.status !== 'DRAFT',
                  onClick: () => handleUpdateReturnStatus(pr, 'APPROVED'),
                },
                {
                  key: 'outbound',
                  label: pr.status === 'DISPATCHED_WMS' ? '模拟WMS出库' : '模拟出库',
                  tone: 'primary',
                  hidden: !(pr.status === 'APPROVED' || pr.status === 'DISPATCHED_WMS'),
                  onClick: () => handleSimulateOutbound(pr),
                },
                {
                  key: 'dispatch-wms',
                  label: '推WMS',
                  hidden: pr.status !== 'APPROVED',
                  onClick: () => handleUpdateReturnStatus(pr, 'DISPATCHED_WMS'),
                },
                {
                  key: 'cancel',
                  label: '撤销',
                  tone: 'danger',
                  hidden: pr.status !== 'DRAFT',
                  onClick: () => handleUpdateReturnStatus(pr, 'CANCELLED'),
                },
                {
                  key: 'detail',
                  label: '详情',
                  onClick: () => setSelectedReturnId(pr.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [whNameMap],
  );

  // ==================== Tab2 采退出库单列定义 ====================
  const outboundColumns = useMemo<ColumnDef<ReturnOutboundRow, unknown>[]>(
    () => [
      {
        id: 'outboundNo',
        accessorKey: 'outboundNo',
        header: '采退出库单号',
        size: 175,
        meta: { mono: true, headerLabel: '出库单号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
            {row.original.outboundNo}
          </span>
        ),
      },
      {
        id: 'returnNo',
        accessorKey: 'returnNo',
        header: '来源采退单',
        size: 160,
        meta: { mono: true, headerLabel: '来源采退单' },
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelectedReturnId(row.original.returnId)}
            className="font-mono text-xs font-medium text-[#1664FF] hover:underline"
          >
            {row.original.returnNo}
          </button>
        ),
      },
      {
        id: 'warehouse',
        header: '出库实/逻辑仓',
        size: 210,
        meta: { headerLabel: '出库仓' },
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-800">
              {whNameMap.get(row.original.fromWarehouseId) ?? row.original.fromWarehouseId}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              {lwNameMap.get(row.original.fromLogicalWarehouseId) ?? row.original.fromLogicalWarehouseId}
            </div>
          </div>
        ),
      },
      {
        id: 'supplierName',
        accessorKey: 'supplierName',
        header: '收退供应商',
        size: 185,
        meta: { headerLabel: '供应商' },
      },
      {
        id: 'qtyCompare',
        header: '应退 / 实出 / 差异',
        size: 155,
        meta: { numeric: true, headerLabel: '应退/实出/差异' },
        cell: ({ row }) => (
          <div className="font-mono text-xs tabular-nums">
            <span>{row.original.plannedQty}</span>
            <span className="mx-1 text-slate-300">/</span>
            <strong className="text-[#1D2129]">{row.original.shippedQty}</strong>
            <span className="mx-1 text-[#C9CDD4]">/</span>
            <span className={row.original.diffQty === 0 ? 'text-[#86909C]' : 'text-[#CB2634]'}>
              {row.original.diffQty === 0 ? '0' : row.original.diffQty}
            </span>
          </div>
        ),
      },
      {
        id: 'wmsStatus',
        accessorKey: 'wmsStatus',
        header: 'WMS状态',
        size: 135,
        meta: { headerLabel: 'WMS状态' },
        cell: ({ row }) => {
          const m = OUTBOUND_STATUS_META[row.original.wmsStatus];
          return (
            <StatusPill tone={m.tone} dot size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '仓储作业',
        size: 165,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const pr = row.original.sourceReturn;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'outbound',
                  label: '回传出库',
                  tone: 'primary',
                  hidden: !(pr.status === 'APPROVED' || pr.status === 'DISPATCHED_WMS'),
                  onClick: () => handleSimulateOutbound(pr),
                },
                {
                  key: 'detail',
                  label: '明细',
                  onClick: () => setSelectedReturnId(pr.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [lwNameMap, whNameMap],
  );

  const selectedReturn = useMemo(
    () => purchaseReturns.find((r) => r.id === selectedReturnId) ?? null,
    [purchaseReturns, selectedReturnId],
  );
  const selectedReturnSettlements = useMemo(
    () =>
      selectedReturn
        ? purchaseSettlements.filter(
            (s) =>
              s.billType === 'PURCHASE_RETURN_RECEIVABLE' &&
              (s.relatedPoNo === selectedReturn.returnNo || s.relatedPoNo === selectedReturn.poNo),
          )
        : [],
    [purchaseSettlements, selectedReturn],
  );
  const selectedReturnLogs = useMemo(
    () =>
      selectedReturn
        ? auditLogs.filter((l) => l.summary.includes(selectedReturn.returnNo))
        : [],
    [auditLogs, selectedReturn],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="采购退货管理"
        actions={
          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Plus />
            新建采购退货单
          </Button>
        }
      />

      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as typeof mainTab)}>
          <TabsList variant="underline">
            <TabsTrigger value="orders" icon={<FileMinus2 />} badge={purchaseReturns.length}>
              采购退货订单
            </TabsTrigger>
            <TabsTrigger
              value="outbound"
              icon={<PackageMinus />}
              badge={outboundRows.length}
              badgeTone={kpi.pendingCount > 0 ? 'warning' : 'neutral'}
            >
              采购退货出库单
            </TabsTrigger>
          </TabsList>

          <TabsContent value="orders">
            <ProTable
              tableId="supply-promo-purchase-returns"
              data={filteredReturns}
              columns={returnColumns}
              getRowId={(r) => r.id}
              statusTabs={statusTabs}
              activeStatusTab={statusTab}
              onStatusTabChange={setStatusTab}
              searchPlaceholder="搜索采退单号、原PO号、供应商或物料编码..."
              searchValue={search}
              onSearchChange={setSearch}
              filterFields={filterFields}
              filterValues={filters}
              onFilterChange={setFilters}
              onResetFilters={() => {
                setFilters({});
                setSearch('');
                setStatusTab('ALL');
              }}
              pinnedLeft={['returnNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_采购退货单"
              onRowClick={(r) => {
                setSelectedReturnId(r.id);
                setDrawerTab('overview');
              }}
            />
          </TabsContent>

          <TabsContent value="outbound">
            <ProTable
              tableId="supply-promo-purchase-return-outbounds"
              data={filteredOutbounds}
              columns={outboundColumns}
              getRowId={(r) => r.id}
              statusTabs={[
                { key: 'ALL', label: '全部出库单', count: outboundRows.length },
                {
                  key: 'WAITING_DISPATCH',
                  label: '待下发WMS',
                  count: outboundRows.filter((o) => o.wmsStatus === 'WAITING_DISPATCH').length,
                  tone: 'info',
                },
                {
                  key: 'PICKING_WMS',
                  label: 'WMS拣货中',
                  count: outboundRows.filter((o) => o.wmsStatus === 'PICKING_WMS').length,
                  tone: 'warning',
                },
                {
                  key: 'SHIPPED_WMS',
                  label: '已出库回传',
                  count: outboundRows.filter((o) => o.wmsStatus === 'SHIPPED_WMS').length,
                  tone: 'success',
                },
              ]}
              activeStatusTab={outStatusTab}
              onStatusTabChange={setOutStatusTab}
              searchPlaceholder="搜索出库单号、采退单号或供应商..."
              searchValue={outSearch}
              onSearchChange={setOutSearch}
              pinnedLeft={['outboundNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_采购退货出库单"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 采退单详情抽屉 */}
      <DetailDrawer
        open={Boolean(selectedReturn)}
        onOpenChange={(open) => {
          if (!open) setSelectedReturnId(null);
        }}
        size="lg"
        title="采购退货单详情"
        docNo={selectedReturn?.returnNo}
        status={
          selectedReturn ? (
            <StatusPill tone={PURCHASE_RETURN_STATUS_META[selectedReturn.status].tone} dot size="sm">
              {PURCHASE_RETURN_STATUS_META[selectedReturn.status].label}
            </StatusPill>
          ) : undefined
        }
        subtitle={
          selectedReturn
            ? `${selectedReturn.supplierName} · 退货仓 ${whNameMap.get(selectedReturn.fromWarehouseId) ?? selectedReturn.fromWarehouseId}`
            : undefined
        }
      >
        {selectedReturn && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <span className="mr-1 text-xs font-medium text-slate-500">采退流转：</span>
              {selectedReturn.status === 'DRAFT' && (
                <>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() => handleUpdateReturnStatus(selectedReturn, 'APPROVED')}
                  >
                    <CheckCircle2 />
                    审核通过
                  </Button>
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={() => handleUpdateReturnStatus(selectedReturn, 'CANCELLED')}
                  >
                    <XCircle />
                    撤销采退
                  </Button>
                </>
              )}
              {selectedReturn.status === 'APPROVED' && (
                <>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => handleUpdateReturnStatus(selectedReturn, 'DISPATCHED_WMS')}
                  >
                    <Send />
                    推送WMS出库单
                  </Button>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() => handleSimulateOutbound(selectedReturn)}
                  >
                    <ArrowUpFromLine />
                    一键模拟WMS采退出库回传
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => handleUpdateReturnStatus(selectedReturn, 'CANCELLED')}
                  >
                    撤销
                  </Button>
                </>
              )}
              {selectedReturn.status === 'DISPATCHED_WMS' && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => handleSimulateOutbound(selectedReturn)}
                >
                  <ArrowUpFromLine />
                  模拟WMS采退出库回传（扣库存+生应收单）
                </Button>
              )}
              {selectedReturn.status === 'COMPLETED' && (
                <StatusPill tone="success" dot size="sm">
                  已出库实扣逻辑仓库存并联动财务采退应收
                </StatusPill>
              )}
            </div>

            <Tabs value={drawerTab} onValueChange={setDrawerTab}>
              <TabsList variant="underline">
                <TabsTrigger value="overview">退货基础信息</TabsTrigger>
                <TabsTrigger value="lines" badge={selectedReturn.lines.length}>
                  SKU与批次明细
                </TabsTrigger>
                <TabsTrigger value="settlement" badge={selectedReturnSettlements.length}>
                  关联采退应收单
                </TabsTrigger>
                <TabsTrigger value="logs" badge={selectedReturnLogs.length}>
                  操作日志
                </TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-3.5">
                <DrawerSection title="采退单基础与仓库档案">
                  <DrawerKvGrid
                    cols={3}
                    items={[
                      { label: '采退单号', value: selectedReturn.returnNo, mono: true },
                      {
                        label: '关联原采购单',
                        value: (
                          <DocLink
                            docNo={selectedReturn.poNo}
                            docType="PURCHASE_ORDER"
                            docId={selectedReturn.poId}
                          />
                        ),
                      },
                      {
                        label: '采退总额',
                        value: (
                          <span className="font-semibold text-rose-600">
                            -{formatCents(selectedReturn.totalAmountCents)}
                          </span>
                        ),
                        mono: true,
                      },
                      { label: '供应商', value: selectedReturn.supplierName },
                      {
                        label: '退货实体仓',
                        value: whNameMap.get(selectedReturn.fromWarehouseId) ?? selectedReturn.fromWarehouseId,
                      },
                      {
                        label: '扣减逻辑仓',
                        value: `${lwNameMap.get(selectedReturn.fromLogicalWarehouseId) ?? selectedReturn.fromLogicalWarehouseId} (${selectedReturn.fromLogicalWarehouseId})`,
                      },
                      { label: '创建时间', value: formatDateTime(selectedReturn.createdAt), mono: true },
                      { label: '退货原因说明', value: selectedReturn.reason },
                    ]}
                  />
                </DrawerSection>
              </TabsContent>

              <TabsContent value="lines">
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-3 py-2">基础物料</th>
                        <th className="px-3 py-2">批次号</th>
                        <th className="px-3 py-2 text-right">拟退数</th>
                        <th className="px-3 py-2 text-right">实出数</th>
                        <th className="px-3 py-2 text-right">退货单价</th>
                        <th className="px-3 py-2 text-right">小计</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedReturn.lines.map((line) => (
                        <tr key={line.baseMaterialCode}>
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-semibold text-slate-900">
                              {line.baseMaterialCode}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {materialMap.get(line.baseMaterialCode)?.name}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">
                            {line.batchNo ?? '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(line.returnQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#1D2129]">
                            {formatNumber(line.shippedQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatCents(line.unitCostCents)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-600">
                            -{formatCents(line.returnQty * line.unitCostCents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>

              <TabsContent value="settlement">
                <DrawerSection title="财务采退应收退款单">
                  {selectedReturnSettlements.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      完成 WMS 采退出库回传后，系统将自动生成财务「采退应收退款单 (PURCHASE_RETURN_RECEIVABLE)」。
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selectedReturnSettlements.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <Receipt className="size-3.5 text-[#1664FF]" />
                            <span className="font-mono font-semibold text-slate-800">{s.settlementNo}</span>
                            <StatusPill tone={s.status === 'SETTLED' ? 'success' : 'warning'} size="sm">
                              {s.status === 'SETTLED' ? '已退回结清' : '待供应商退款'}
                            </StatusPill>
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-emerald-700">
                            应收退款 {formatCents(s.totalAmountCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </DrawerSection>
              </TabsContent>

              <TabsContent value="logs">
                <AuditLogList logs={selectedReturnLogs} />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DetailDrawer>

      {/* 新建采退单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建采购退货单</DialogTitle>
            <DialogDescription>
              选择原采购单与退货逻辑仓（默认优先从残次品仓发起退厂），实时校验仓内可用数防止超扣。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FormField label="关联原采购订单 (PO)" required>
              <Select
                value={selectedPoId}
                onValueChange={(nextPoId) => {
                  setSelectedPoId(nextPoId);
                  const nextPo = purchaseOrders.find((p) => p.id === nextPoId);
                  const firstLine = nextPo?.lines[0];
                  if (firstLine) {
                    setMaterialCode(firstLine.baseMaterialCode);
                    setUnitCostCents(firstLine.unitCostCents);
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="请选择原采购单" />
                </SelectTrigger>
                <SelectContent>
                  {purchaseOrders.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.poNo} · {p.supplierName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="退货实体仓" required>
                <Select
                  value={fromWhId}
                  onValueChange={(wh) => {
                    setFromWhId(wh);
                    const defectLw = logicalWarehouses.find(
                      (lw) => lw.physicalWarehouseId === wh && lw.logicalType === 'DEFECTIVE',
                    );
                    const firstLw = logicalWarehouses.find((lw) => lw.physicalWarehouseId === wh);
                    setFromLwId(defectLw?.id ?? firstLw?.id ?? '');
                  }}
                >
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

              <FormField label="退货扣减逻辑仓" required>
                <Select value={fromLwId} onValueChange={setFromLwId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {candidateLogicalWarehouses.map((lw) => (
                      <SelectItem key={lw.id} value={lw.id}>
                        {lw.name} ({lw.logicalType})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label="退货基础物料（仅限所选原PO明细）"
                required
                hint={`所选逻辑仓可用 ${selectedStockAvail} 件 · 原PO剩余可退 ${selectedPoMatInfo?.remainingReturnableQty ?? 0} 件`}
              >
                <Select
                  value={materialCode}
                  onValueChange={(code) => {
                    setMaterialCode(code);
                    const matched = candidatePoMaterials.find((m) => m.code === code);
                    setUnitCostCents(matched?.unitCostCents ?? materialMap.get(code)?.costPriceCents ?? 10000);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {candidatePoMaterials.map((m) => (
                      <SelectItem key={m.code} value={m.code}>
                        {m.code} · {m.name}（可退 {m.remainingReturnableQty}/{m.poOrderQty}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField
                label="退货数量"
                required
                error={
                  returnQty > maxAllowedReturnQty
                    ? `不可大于可退与逻辑仓可用较小值 (${maxAllowedReturnQty})`
                    : undefined
                }
              >
                <Input
                  type="number"
                  step={1}
                  min={1}
                  max={Math.max(1, maxAllowedReturnQty)}
                  mono
                  value={returnQty}
                  onChange={(e) => setReturnQty(Math.max(1, Math.floor(Number(e.target.value) || 0)))}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="退货结算单价 (元)">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  mono
                  value={(unitCostCents / 100).toFixed(2)}
                  onChange={(e) =>
                    setUnitCostCents(Math.max(0, Math.round((Number(e.target.value) || 0) * 100)))
                  }
                />
              </FormField>
              <FormField label="退货批次号（可选）">
                <Input
                  mono
                  placeholder="例 LOT-PB20K-260130"
                  value={batchNo}
                  onChange={(e) => setBatchNo(e.target.value)}
                />
              </FormField>
            </div>

            <FormField label="退货原因说明" required>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="请说明来料抽检异常或退厂返修原因..."
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={returnQty > maxAllowedReturnQty || returnQty <= 0 || unitCostCents < 0}
              onClick={handleCreateReturn}
            >
              创建采退单 ({formatCents(returnQty * unitCostCents)})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
