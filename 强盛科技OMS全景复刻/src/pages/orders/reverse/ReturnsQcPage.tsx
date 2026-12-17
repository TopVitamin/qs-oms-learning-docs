import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  Repeat,
  ScanBarcode,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  EmptyState,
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
import { formatCents, formatDateTime } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AfterSalesOrder, ReturnQcRecord, SalesOrder } from '@/types';
import {
  AFTERSALES_STATUS_META,
  AFTERSALES_TYPE_META,
  commitReverseMetadataPatch,
  QC_GRADE_META,
  useReverseDispatch,
} from './shared';

interface QcLineForm {
  baseMaterialCode: string;
  materialName: string;
  expectedQty: number;
  goodQty: number;
  defectiveQty: number;
  expectedSn: string;
  scannedSn: string;
  snManaged: boolean;
}

export function ReturnsQcPage() {
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const returnQcRecords = useOmsStore((s) => s.orders.returnQcRecords);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const shops = useOmsStore((s) => s.master.shops);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const { runAction, pushToast } = useReverseDispatch();

  const [activeTab, setActiveTab] = useState<'RMA_LIST' | 'QC_BENCH' | 'RETURN_EXCHANGE'>(
    'QC_BENCH',
  );
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 质检台状态
  const [scanQuery, setScanQuery] = useState('');
  const [selectedQcAsId, setSelectedQcAsId] = useState<string>('');
  const [qcLines, setQcLines] = useState<QcLineForm[]>([]);
  const [inspectorName, setInspectorName] = useState('郑子墨');
  const [qcRemark, setQcRemark] = useState('');
  const [lastExecutedQc, setLastExecutedQc] = useState<ReturnQcRecord | null>(null);

  // 修改退货仓弹窗
  const [changeWhTarget, setChangeWhTarget] = useState<AfterSalesOrder | null>(null);
  const [nextWhId, setNextWhId] = useState('WH-EC-SH');

  // 登记退货运单弹窗
  const [waybillTarget, setWaybillTarget] = useState<AfterSalesOrder | null>(null);
  const [waybillInput, setWaybillInput] = useState('');

  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const warehouseMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const centralWarehouses = useMemo(
    () => physicalWarehouses.filter((w) => w.type !== 'STORE_WAREHOUSE'),
    [physicalWarehouses],
  );

  // 所有退换货与追回待检单
  const rmaOrders = useMemo(
    () =>
      afterSales.filter(
        (a) =>
          a.type === 'RETURN_REFUND' ||
          a.type === 'EXCHANGE' ||
          a.status === 'RECALLED_PENDING_QC',
      ),
    [afterSales],
  );

  // 可执行质检的单据列表
  const pendingQcOrders = useMemo(
    () =>
      afterSales.filter((a) =>
        ['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(a.status),
      ),
    [afterSales],
  );

  // 原样寄回与SN防调包拦截单
  const snMismatchOrReturned = useMemo(
    () =>
      afterSales.filter(
        (a) => a.status === 'QC_SN_MISMATCH' || a.status === 'RETURN_TO_SENDER',
      ),
    [afterSales],
  );

  // 换出/补寄联查
  const exchangeAndReshipRows = useMemo(() => {
    const linkedOrders = salesOrders.filter(
      (o) => o.orderType === 'EXCHANGE' || o.orderType === 'RESHIP',
    );
    const fromAs = afterSales.filter(
      (a) => Boolean(a.exchangeOrderId) || Boolean(a.reshipOrderId) || a.type === 'EXCHANGE',
    );
    return { linkedOrders, fromAs };
  }, [salesOrders, afterSales]);

  // 自动选中第一笔待检单（例如种子中的 AS-20261216-0003）
  useEffect(() => {
    if (selectedQcAsId && afterSales.some((a) => a.id === selectedQcAsId)) {
      return;
    }
    if (pendingQcOrders[0]) {
      setSelectedQcAsId(pendingQcOrders[0].id);
    } else if (rmaOrders[0]) {
      setSelectedQcAsId(rmaOrders[0].id);
    }
  }, [pendingQcOrders, rmaOrders, afterSales, selectedQcAsId]);

  const currentAsOrder = useMemo(
    () => afterSales.find((a) => a.id === selectedQcAsId),
    [afterSales, selectedQcAsId],
  );

  const currentOrigOrder: SalesOrder | undefined = useMemo(
    () => (currentAsOrder ? orderMap.get(currentAsOrder.orderId) : undefined),
    [currentAsOrder, orderMap],
  );

  // 按物料维度提取原订单与关联发货单绑定的合法 SN 集合（禁止同单跨 SKU 互换 SN）
  const originalBoundSnsByMaterial = useMemo(() => {
    const map = new Map<string, Set<string>>();
    if (!currentAsOrder) return map;
    const add = (code: string, sn: string) => {
      if (!map.has(code)) map.set(code, new Set());
      map.get(code)!.add(sn);
    };
    const ord = orderMap.get(currentAsOrder.orderId);
    if (ord) {
      for (const l of ord.items) {
        for (const sn of l.assignedSns) add(l.baseMaterialCode, sn);
      }
    }
    for (const fo of fulfillments) {
      if (fo.orderId === currentAsOrder.orderId) {
        for (const fi of fo.items) {
          for (const sn of fi.assignedSns) add(fi.baseMaterialCode, sn);
        }
      }
    }
    return map;
  }, [currentAsOrder, orderMap, fulfillments]);

  // 提取原订单与所有关联发货单绑定的合法 SN 集合（仅用于顶部汇总展示）
  const originalBoundSns = useMemo(() => {
    const set = new Set<string>();
    for (const s of originalBoundSnsByMaterial.values()) {
      for (const sn of s) set.add(sn);
    }
    return Array.from(set);
  }, [originalBoundSnsByMaterial]);

  // 当切换待检单时重置表单行
  useEffect(() => {
    if (!currentAsOrder) {
      setQcLines([]);
      return;
    }
    setQcLines(
      currentAsOrder.items.map((it) => {
        const mat = materialMap.get(it.baseMaterialCode);
        return {
          baseMaterialCode: it.baseMaterialCode,
          materialName: it.materialName ?? mat?.name ?? it.baseMaterialCode,
          expectedQty: it.qty,
          goodQty: it.qty,
          defectiveQty: 0,
          expectedSn: it.expectedSn ?? '',
          scannedSn: it.returnedSn ?? '',
          snManaged: Boolean(mat?.snManaged),
        };
      }),
    );
    setQcRemark('');
    const existingQc = currentAsOrder.qcRecordId
      ? returnQcRecords.find((q) => q.id === currentAsOrder.qcRecordId) ?? null
      : null;
    setLastExecutedQc(existingQc);
  }, [currentAsOrder?.id, currentAsOrder?.status]);

  const canExecuteCurrentQc = Boolean(
    currentAsOrder &&
      ['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(currentAsOrder.status),
  );

  // 通过扫码检索退货运单号 / RMA / AS / 原订单号
  const handleScanLookup = () => {
    const q = scanQuery.trim().toLowerCase();
    if (!q) return;
    const hit = afterSales.find(
      (a) =>
        (a.returnWaybillNo && a.returnWaybillNo.toLowerCase() === q) ||
        (a.rmaNo && a.rmaNo.toLowerCase() === q) ||
        a.afterSalesNo.toLowerCase() === q ||
        a.orderNo.toLowerCase() === q ||
        (a.returnWaybillNo && a.returnWaybillNo.toLowerCase().includes(q)),
    );
    if (!hit) {
      pushToast({
        tone: 'warning',
        title: '未匹配到退换货单',
        description: `未找到包含「${scanQuery.trim()}」的退货运单或售后单，请从左侧待检队列选择`,
      });
      return;
    }
    setSelectedQcAsId(hit.id);
    pushToast({
      tone: 'info',
      title: '已加载待检单据',
      description: `已定位 ${hit.rmaNo ?? hit.afterSalesNo}（运单 ${hit.returnWaybillNo ?? '未回填'}）`,
    });
  };

  // 三大核心质检场景快捷填充
  const applyPresetScenario = (mode: 'GOOD_MATCH' | 'DEFECTIVE_MATCH' | 'SN_MISMATCH') => {
    setQcLines((prev) =>
      prev.map((line, idx) => {
        const validSn = line.expectedSn || originalBoundSns[idx] || originalBoundSns[0] || '';
        if (mode === 'GOOD_MATCH') {
          return {
            ...line,
            goodQty: line.expectedQty,
            defectiveQty: 0,
            scannedSn: line.snManaged ? validSn : '',
          };
        }
        if (mode === 'DEFECTIVE_MATCH') {
          return {
            ...line,
            goodQty: 0,
            defectiveQty: line.expectedQty,
            scannedSn: line.snManaged ? validSn : '',
          };
        }
        return {
          ...line,
          goodQty: line.expectedQty,
          defectiveQty: 0,
          scannedSn: line.snManaged
            ? `SN-${line.baseMaterialCode.replace(/[^A-Z0-9]/g, '').slice(0, 8)}-FAKE-99881`
            : 'SN-TAMPERED-99881',
        };
      }),
    );
    setQcRemark(
      mode === 'GOOD_MATCH'
        ? '包装塑封完整，机身激光SN码与原出库记录完全一致，判定良品回正品仓'
        : mode === 'DEFECTIVE_MATCH'
          ? 'SN码核验一致，但外彩盒严重压损且机身有使用划痕，判定残次品入残次仓'
          : '实扫机身SN码与原出库绑定SN不符，疑似买家恶意调包旧机，阻断退款留证',
    );
  };

  const handleExecuteQc = () => {
    if (!currentAsOrder) return;
    if (!canExecuteCurrentQc) {
      pushToast({
        tone: 'error',
        title: '当前单据不可质检',
        description: `单据 ${currentAsOrder.afterSalesNo} 当前状态(${currentAsOrder.status})非待质检态`,
      });
      return;
    }

    const res = runAction<ReturnQcRecord>(
      {
        type: 'AFTERSALES_EXECUTE_QC',
        afterSalesId: currentAsOrder.id,
        inspector: inspectorName.trim() || '郑子墨',
        items: qcLines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          goodQty: Math.max(0, Number(l.goodQty) || 0),
          defectiveQty: Math.max(0, Number(l.defectiveQty) || 0),
          scannedSn: l.scannedSn.trim() || undefined,
        })),
        remark: qcRemark.trim() || undefined,
      },
      {
        successTitle: '逐单质检结论已落盘',
        errorTitle: '质检提交失败',
      },
    );

    if (res.ok && res.data) {
      setLastExecutedQc(res.data);
    }
  };

  const handleConfirmChangeWh = () => {
    if (!changeWhTarget) return;
    const targetWh = warehouseMap.get(nextWhId);
    const out = commitReverseMetadataPatch(
      (draft) => {
        const target = draft.orders.afterSales.find((a) => a.id === changeWhTarget.id);
        if (!target) return { ok: false, message: '未找到退换货单' };
        target.returnWarehouseId = nextWhId;
        target.updatedAt = new Date().toISOString();
        return {
          ok: true,
          message: `已将 ${target.rmaNo ?? target.afterSalesNo} 退货收货仓修改为 ${targetWh?.name ?? nextWhId}`,
          auditSummary: `修改退换货单 ${target.afterSalesNo} 退货仓为 ${nextWhId}`,
          refDoc: {
            docType: 'AFTER_SALES',
            docId: target.id,
            docNo: target.afterSalesNo,
            label: '售后申请单',
          },
        };
      },
      '郑子墨',
    );
    pushToast({
      tone: out.ok ? 'success' : 'error',
      title: out.ok ? '退货仓已更新' : '更新失败',
      description: out.message,
    });
    if (out.ok) setChangeWhTarget(null);
  };

  const handleSubmitReturnWaybill = () => {
    if (!waybillTarget) return;
    const wb = waybillInput.trim() || `SF16${Date.now().toString().slice(-10)}`;
    const res = runAction(
      {
        type: 'AFTERSALES_SUBMIT_RETURN_WAYBILL',
        afterSalesId: waybillTarget.id,
        returnWaybillNo: wb,
        operator: '郑子墨',
      },
      { successTitle: '已扫码收货进入待质检' },
    );
    if (res.ok) {
      const targetId = waybillTarget.id;
      setWaybillTarget(null);
      setSelectedQcAsId(targetId);
      setActiveTab('QC_BENCH');
    }
  };

  // KPI 实时统计
  const kpi = useMemo(() => {
    const waitingReturn = rmaOrders.filter((a) => a.status === 'WAITING_BUYER_RETURN').length;
    const snBlocked = afterSales.filter((a) => a.status === 'QC_SN_MISMATCH').length;
    const goodCount = returnQcRecords.filter((q) => q.result === 'GOOD').length;
    const defectCount = returnQcRecords.filter((q) => q.result === 'DEFECTIVE').length;
    return {
      pendingQc: pendingQcOrders.length,
      waitingReturn,
      snBlocked,
      goodCount,
      defectCount,
    };
  }, [rmaOrders, pendingQcOrders, afterSales, returnQcRecords]);

  // Tab1 筛选
  const rmaFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'returnWarehouseId',
        label: '退货收货仓',
        type: 'select',
        options: centralWarehouses.map((w) => ({ label: w.name, value: w.id })),
      },
      {
        key: 'type',
        label: '单据类型',
        type: 'select',
        options: [
          { label: '退货退款', value: 'RETURN_REFUND' },
          { label: '换货', value: 'EXCHANGE' },
        ],
      },
    ],
    [centralWarehouses],
  );

  const filteredRma = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const wh = filterValues.returnWarehouseId as string | undefined;
    const tp = filterValues.type as string | undefined;
    return rmaOrders.filter((r) => {
      if (wh && r.returnWarehouseId !== wh) return false;
      if (tp && r.type !== tp) return false;
      if (q) {
        const hay = [
          r.rmaNo ?? '',
          r.afterSalesNo,
          r.orderNo,
          r.returnWaybillNo ?? '',
          ...r.items.map((i) => `${i.baseMaterialCode} ${i.expectedSn ?? ''} ${i.returnedSn ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rmaOrders, searchValue, filterValues]);

  const rmaColumns = useMemo<ColumnDef<AfterSalesOrder>[]>(
    () => [
      {
        id: 'rmaNo',
        header: 'RMA单号 / 售后单',
        size: 190,
        meta: {
          mono: true,
          headerLabel: 'RMA单号',
          csvFormatter: (r: AfterSalesOrder) => r.rmaNo ?? r.afterSalesNo,
        },
        cell: ({ row }) => {
          const r = row.original;
          const qc = r.qcRecordId ? returnQcRecords.find((q) => q.id === r.qcRecordId) : undefined;
          return (
            <div className="space-y-0.5">
              {qc ? (
                <DocLink docNo={qc.qcNo} docType="RETURN_QC" docId={qc.id} />
              ) : (
                <span className="font-mono text-xs font-medium tabular-nums text-slate-800">
                  {r.rmaNo ?? '待分配RMA'}
                </span>
              )}
              <div>
                <DocLink
                  docNo={r.afterSalesNo}
                  docType="AFTER_SALES"
                  docId={r.id}
                  size="xs"
                />
              </div>
            </div>
          );
        },
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '原销售订单',
        size: 165,
        meta: { mono: true, headerLabel: '原订单号' },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.orderNo}
              docType="SALES_ORDER"
              docId={row.original.orderId}
            />
            <div className="text-[11px] text-slate-400">
              {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
            </div>
          </div>
        ),
      },
      {
        id: 'type',
        accessorKey: 'type',
        header: '类型',
        size: 96,
        meta: { headerLabel: '退换类型' },
        cell: ({ row }) => {
          const m = AFTERSALES_TYPE_META[row.original.type];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'returnWarehouseId',
        accessorKey: 'returnWarehouseId',
        header: '退货收货仓',
        size: 155,
        meta: { headerLabel: '退货仓' },
        cell: ({ row }) => {
          const wh = row.original.returnWarehouseId
            ? warehouseMap.get(row.original.returnWarehouseId)
            : undefined;
          return (
            <div className="text-xs">
              <div className="font-medium text-slate-800">
                {wh?.name ?? row.original.returnWarehouseId ?? '未指定'}
              </div>
              {wh && <div className="font-mono text-[11.5px] text-slate-400">{wh.code}</div>}
            </div>
          );
        },
      },
      {
        id: 'returnWaybillNo',
        accessorKey: 'returnWaybillNo',
        header: '退货运单号',
        size: 158,
        meta: { mono: true, headerLabel: '退货运单号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {row.original.returnWaybillNo ?? '待买家回填'}
          </span>
        ),
      },
      {
        id: 'items',
        header: '退回商品与SN核验',
        size: 240,
        enableSorting: false,
        meta: { headerLabel: '退回商品' },
        cell: ({ row }) => (
          <div className="space-y-1">
            {row.original.items.map((it, idx) => (
              <div key={`${it.lineId}-${idx}`} className="text-xs">
                <span className="font-mono font-medium text-slate-800">{it.baseMaterialCode}</span>
                <span className="ml-1.5 tabular-nums text-slate-500">×{it.qty}</span>
                {it.expectedSn && (
                  <div className="font-mono text-[11.5px] tabular-nums text-slate-400">
                    原发: {it.expectedSn}
                  </div>
                )}
                {it.returnedSn && (
                  <div
                    className={`font-mono text-[11.5px] tabular-nums ${
                      it.qcGrade === 'SN_MISMATCH' ? 'font-semibold text-[#CB2634]' : 'text-[#1664FF]'
                    }`}
                  >
                    实扫: {it.returnedSn}
                  </div>
                )}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '质检与流转态',
        size: 150,
        meta: { headerLabel: '质检状态' },
        cell: ({ row }) => {
          const m = AFTERSALES_STATUS_META[row.original.status];
          return (
            <StatusPill
              tone={m.tone}
              dot
              pulse={row.original.status === 'QC_SN_MISMATCH' || row.original.status === 'PENDING_QC'}
            >
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'refundAmountCents',
        accessorKey: 'refundAmountCents',
        header: '涉及金额',
        size: 112,
        meta: { numeric: true, headerLabel: '退款额' },
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-rose-600">
            {row.original.refundAmountCents > 0
              ? `-${formatCents(row.original.refundAmountCents)}`
              : formatCents(0)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 210,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const r = row.original;
          const canQc = ['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(r.status);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'qc',
                  label: '扫码质检',
                  tone: 'primary',
                  hidden: !canQc,
                  onClick: () => {
                    setSelectedQcAsId(r.id);
                    setActiveTab('QC_BENCH');
                  },
                },
                {
                  key: 'receive',
                  label: '收货入检',
                  tone: 'primary',
                  hidden: r.status !== 'WAITING_BUYER_RETURN',
                  onClick: () => {
                    setWaybillTarget(r);
                    setWaybillInput(`SF16${Date.now().toString().slice(-10)}`);
                  },
                },
                {
                  key: 'rts',
                  label: '原样寄回',
                  tone: 'danger',
                  hidden: r.status !== 'QC_SN_MISMATCH',
                  onClick: () =>
                    runAction(
                      {
                        type: 'AFTERSALES_RETURN_TO_SENDER',
                        afterSalesId: r.id,
                        operator: '郑子墨',
                      },
                      { successTitle: '已生成原样寄回单' },
                    ),
                },
                {
                  key: 'approve-defect',
                  label: '核定退款',
                  tone: 'primary',
                  hidden: r.status !== 'QC_PASSED_DEFECTIVE',
                  onClick: () =>
                    runAction(
                      {
                        type: 'AFTERSALES_APPROVE',
                        afterSalesId: r.id,
                        comment: '残次折损核定通过并退款',
                        operator: '吴彦彬',
                      },
                      { successTitle: '残次品退款已完成' },
                    ),
                },
                {
                  key: 'change-wh',
                  label: '改退货仓',
                  hidden: ['COMPLETED', 'CLOSED', 'RETURN_TO_SENDER'].includes(r.status),
                  onClick: () => {
                    setChangeWhTarget(r);
                    setNextWhId(r.returnWarehouseId ?? 'WH-EC-SH');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [returnQcRecords, shopMap, warehouseMap, runAction],
  );

  return (
    <div className="space-y-4">
      <PageHeader title="退换货单与逐单质检" />

      {/* 3 Tab 工作台 */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'RMA_LIST' | 'QC_BENCH' | 'RETURN_EXCHANGE')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="RMA_LIST" badge={rmaOrders.length}>
            退换货单台账 (RMA-*)
          </TabsTrigger>
          <TabsTrigger
            value="QC_BENCH"
            badge={pendingQcOrders.length}
            badgeTone={pendingQcOrders.length > 0 ? 'warning' : 'success'}
            icon={<ScanBarcode />}
          >
            逐单扫码质检台
          </TabsTrigger>
          <TabsTrigger
            value="RETURN_EXCHANGE"
            badge={snMismatchOrReturned.length + exchangeAndReshipRows.linkedOrders.length}
            badgeTone={kpi.snBlocked > 0 ? 'danger' : 'special'}
            icon={<Repeat />}
          >
            原样寄回与换出单联查
          </TabsTrigger>
        </TabsList>

        {/* Tab1: 退换货单台账 */}
        <TabsContent value="RMA_LIST">
          <ProTable
            tableId="orders-returns-rma-list"
            data={filteredRma}
            columns={rmaColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索 RMA单号、售后单号、原单号、退货运单号或SN码..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            filterFields={rmaFilterFields}
            filterValues={filterValues}
            onFilterChange={setFilterValues}
            onResetFilters={() => {
              setSearchValue('');
              setFilterValues({});
            }}
            pinnedLeft={['rmaNo']}
            pinnedRight={['actions']}
            csvFileName="qiangsheng_rma_returns"
            onRowClick={(r) =>
              pushDrawer({
                docType: 'AFTER_SALES',
                docId: r.id,
                docNo: r.afterSalesNo,
                label: '退换货售后单',
              })
            }
          />
        </TabsContent>

        {/* Tab2: 逐单扫码质检台（核心高亮点工作台） */}
        <TabsContent value="QC_BENCH" className="space-y-4">
          {/* 扫码枪输入条 */}
          <Card padding="sm">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
                <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#1664FF]">
                  <ScanBarcode className="size-4" />
                </span>
                <span>退货运单 / RMA 扫码定位</span>
              </div>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={scanQuery}
                  onChange={(e) => setScanQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleScanLookup();
                  }}
                  placeholder="扫描或输入退货运单号（如 JDL889900112233）、RMA单号或AS单号按回车..."
                  className="font-mono tabular-nums"
                />
                <Button variant="primary" size="sm" onClick={handleScanLookup}>
                  扫码加载
                </Button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧待质检队列 */}
            <div className="lg:col-span-4 space-y-3">
              <Card>
                <CardHeader
                  bordered
                  title={`待检与退换队列 (${pendingQcOrders.length} 待检)`}
                  description="点选任意待检单进入右侧扫码核验"
                />
                <CardContent className="p-2.5 space-y-2 max-h-[540px] overflow-y-auto">
                  {rmaOrders.length === 0 ? (
                    <EmptyState compact title="暂无退换货单" description="可先在售后申请页创建退货单" />
                  ) : (
                    rmaOrders.map((item) => {
                      const active = item.id === selectedQcAsId;
                      const isPending = ['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(
                        item.status,
                      );
                      const stMeta = AFTERSALES_STATUS_META[item.status];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedQcAsId(item.id)}
                          className={`w-full rounded-lg border p-3 text-left transition-all ${
                            active
                              ? 'border-[#1664FF] bg-[#EEF4FF] ring-2 ring-[#1664FF]/25'
                              : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {item.rmaNo ?? item.afterSalesNo}
                            </span>
                            <StatusPill tone={stMeta.tone} dot pulse={isPending} size="sm">
                              {stMeta.label}
                            </StatusPill>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">
                              运单: {item.returnWaybillNo ?? '待回填'}
                            </span>
                            <span className="font-semibold tabular-nums text-rose-600">
                              {item.refundAmountCents > 0
                                ? formatCents(item.refundAmountCents)
                                : '换货'}
                            </span>
                          </div>
                          <div className="mt-1.5 text-[11px] text-slate-600 truncate">
                            {item.items
                              .map((i) => `${i.baseMaterialCode}×${i.qty}`)
                              .join('、')}
                          </div>
                        </button>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>

            {/* 右侧扫码质检主工作区 */}
            <div className="lg:col-span-8 space-y-4">
              {!currentAsOrder ? (
                <Card padding="lg">
                  <EmptyState
                    title="请选择待质检退换货单"
                    description="从左侧队列点选单据，或扫描退货运单号加载原发货SN对照信息"
                  />
                </Card>
              ) : (
                <>
                  {/* 原发货单与绑定 SN 防调包对照区 */}
                  <Card>
                    <CardHeader
                      bordered
                      title={
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular-nums">
                            {currentAsOrder.rmaNo ?? currentAsOrder.afterSalesNo}
                          </span>
                          <StatusPill
                            tone={AFTERSALES_STATUS_META[currentAsOrder.status].tone}
                            dot
                          >
                            {AFTERSALES_STATUS_META[currentAsOrder.status].label}
                          </StatusPill>
                        </div>
                      }
                      description={`原因：${currentAsOrder.reasonText}`}
                      extra={
                        <div className="flex items-center gap-2">
                          <DocLink
                            docNo={currentAsOrder.afterSalesNo}
                            docType="AFTER_SALES"
                            docId={currentAsOrder.id}
                          />
                          <DocLink
                            docNo={currentAsOrder.orderNo}
                            docType="SALES_ORDER"
                            docId={currentAsOrder.orderId}
                          />
                        </div>
                      }
                    />
                    <CardContent className="pt-3.5 space-y-3">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                          <div className="text-[11px] text-slate-400">退货收货仓</div>
                          <div className="mt-0.5 font-medium text-slate-800">
                            {warehouseMap.get(currentAsOrder.returnWarehouseId ?? '')?.name ??
                              currentAsOrder.returnWarehouseId ??
                              '华东中心仓'}
                          </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                          <div className="text-[11px] text-slate-400">退货运单号</div>
                          <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-800">
                            {currentAsOrder.returnWaybillNo ?? '未回填'}
                          </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                          <div className="text-[11px] text-slate-400">售后类型</div>
                          <div className="mt-0.5 font-medium text-slate-800">
                            {AFTERSALES_TYPE_META[currentAsOrder.type].label}
                          </div>
                        </div>
                        <div className="rounded-lg bg-rose-50/60 px-3 py-2">
                          <div className="text-[11px] text-rose-500">待退金额</div>
                          <div className="mt-0.5 font-semibold tabular-nums text-rose-700">
                            {formatCents(currentAsOrder.refundAmountCents)}
                          </div>
                        </div>
                      </div>

                      {/* 原发货单绑定的合法 SN 集合 */}
                      <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D2129]">
                            <ShieldCheck className="size-4 text-[#1664FF]" />
                            <span>原出库履约单绑定 SN 唯一码白名单（点击可一键模拟扫码填入）</span>
                          </div>
                          {currentOrigOrder && (
                            <span className="text-[11px] text-[#1664FF]">
                              关联订单实付 {formatCents(currentOrigOrder.paidAmountCents)}
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {originalBoundSns.length === 0 ? (
                            <span className="text-xs text-slate-500">
                              该原单暂无 SN 管控商品（非 SN 配件无需唯一码校验）
                            </span>
                          ) : (
                            originalBoundSns.map((sn) => (
                              <button
                                key={sn}
                                type="button"
                                onClick={() => {
                                  if (!canExecuteCurrentQc) return;
                                  setQcLines((prev) =>
                                    prev.map((l, idx) =>
                                      idx === 0 || l.expectedSn === sn
                                        ? { ...l, scannedSn: sn }
                                        : l,
                                    ),
                                  );
                                }}
                                title="点击模拟扫码枪录入此原发SN"
                                className="inline-flex items-center gap-1 rounded-md border border-[#BFD5FF] bg-white px-2 py-1 font-mono text-xs font-medium tabular-nums text-[#1664FF] transition-colors hover:bg-[#1664FF] hover:text-white"
                              >
                                <ScanBarcode className="size-3" />
                                {sn}
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      {/* 若尚未收货，允许在此直接收货入待检 */}
                      {currentAsOrder.status === 'WAITING_BUYER_RETURN' && (
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900">
                          <span>该退换单尚未登记退货运单收货，请先扫码收货后即可执行逐单质检。</span>
                          <Button
                            size="xs"
                            variant="primary"
                            onClick={() => {
                              setWaybillTarget(currentAsOrder);
                              setWaybillInput(`SF16${Date.now().toString().slice(-10)}`);
                            }}
                          >
                            登记运单并收货
                          </Button>
                        </div>
                      )}

                      {/* 逐单质检录入表单 */}
                      {canExecuteCurrentQc && (
                        <div className="space-y-3 pt-1">
                          {/* 三场景一键教学演练快捷条 */}
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                            <span className="text-[11px] font-semibold text-slate-500">
                              一键演练预设：
                            </span>
                            <Button
                              size="xs"
                              variant="secondary"
                              className="border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              onClick={() => applyPresetScenario('GOOD_MATCH')}
                            >
                              ① SN一致+良品（AG自动退）
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              className="border-amber-200 text-amber-700 hover:bg-amber-50"
                              onClick={() => applyPresetScenario('DEFECTIVE_MATCH')}
                            >
                              ② SN一致+外损（入残次仓）
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              className="border-rose-200 text-rose-700 hover:bg-rose-50"
                              onClick={() => applyPresetScenario('SN_MISMATCH')}
                            >
                              ③ SN不符调包（阻断退款）
                            </Button>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                            <table className="w-full border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200/80 bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                                  <th className="px-3 py-2">商品物料</th>
                                  <th className="px-3 py-2 text-right">应收</th>
                                  <th className="px-3 py-2 text-right">良品数</th>
                                  <th className="px-3 py-2 text-right">次品数</th>
                                  <th className="px-3 py-2">实扫退回 SN 唯一码与校验</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {qcLines.map((line, idx) => {
                                  const trimmedSn = line.scannedSn.trim();
                                  const matAllowedSns = originalBoundSnsByMaterial.get(line.baseMaterialCode);
                                  const scannedTokens = trimmedSn
                                    ? trimmedSn.split(/[,，;\n\s]+/).map((s) => s.trim()).filter(Boolean)
                                    : [];
                                  const totalRecv = line.goodQty + line.defectiveQty;
                                  const isMatch =
                                    !line.snManaged ||
                                    (scannedTokens.length === totalRecv &&
                                      new Set(scannedTokens).size === totalRecv &&
                                      scannedTokens.every(
                                        (sn) =>
                                          sn === line.expectedSn || Boolean(matAllowedSns?.has(sn)),
                                      ));
                                  return (
                                    <tr key={`${line.baseMaterialCode}-${idx}`}>
                                      <td className="px-3 py-2.5">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-mono font-semibold text-slate-900">
                                            {line.baseMaterialCode}
                                          </span>
                                          {line.snManaged && (
                                            <StatusPill tone="special" size="sm">
                                              SN强控
                                            </StatusPill>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-500">
                                          {line.materialName}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono font-medium tabular-nums">
                                        {line.expectedQty}
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <Input
                                          type="number"
                                          step={1}
                                          min={0}
                                          max={line.expectedQty}
                                          inputSize="sm"
                                          value={line.goodQty}
                                          onChange={(e) => {
                                            const g = Math.max(
                                              0,
                                              Math.min(
                                                line.expectedQty,
                                                Math.floor(Number(e.target.value) || 0),
                                              ),
                                            );
                                            setQcLines((prev) =>
                                              prev.map((item, i) =>
                                                i === idx
                                                  ? {
                                                      ...item,
                                                      goodQty: g,
                                                      defectiveQty: Math.max(0, item.expectedQty - g),
                                                    }
                                                  : item,
                                              ),
                                            );
                                          }}
                                          className="ml-auto w-16 text-right tabular-nums"
                                        />
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <Input
                                          type="number"
                                          step={1}
                                          min={0}
                                          max={line.expectedQty}
                                          inputSize="sm"
                                          value={line.defectiveQty}
                                          onChange={(e) => {
                                            const d = Math.max(
                                              0,
                                              Math.min(
                                                line.expectedQty,
                                                Math.floor(Number(e.target.value) || 0),
                                              ),
                                            );
                                            setQcLines((prev) =>
                                              prev.map((item, i) =>
                                                i === idx
                                                  ? {
                                                      ...item,
                                                      defectiveQty: d,
                                                      goodQty: Math.max(0, item.expectedQty - d),
                                                    }
                                                  : item,
                                              ),
                                            );
                                          }}
                                          className="ml-auto w-16 text-right tabular-nums"
                                        />
                                      </td>
                                      <td className="px-3 py-2.5 min-w-[260px]">
                                        <Input
                                          inputSize="sm"
                                          value={line.scannedSn}
                                          error={line.snManaged && Boolean(trimmedSn) && !isMatch}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setQcLines((prev) =>
                                              prev.map((item, i) =>
                                                i === idx ? { ...item, scannedSn: val } : item,
                                              ),
                                            );
                                          }}
                                          placeholder={
                                            line.snManaged
                                              ? `请扫描SN（应为 ${line.expectedSn || originalBoundSns[0] || '原出库SN'}）`
                                              : '非SN管控物料，无需扫码'
                                          }
                                          className="font-mono text-xs tabular-nums"
                                        />
                                        {line.snManaged && (
                                          <div className="mt-1 flex items-center gap-1 text-[11px]">
                                            {!trimmedSn ? (
                                              <span className="text-[#86909C]">
                                                待扫描：提交空SN将触发 SN_MISMATCH 防调包拦截
                                              </span>
                                            ) : isMatch ? (
                                              <span className="inline-flex items-center gap-1 font-medium text-[#1664FF]">
                                                <CheckCircle2 className="size-3" />
                                                实时比对一致：匹配原发货SN白名单
                                              </span>
                                            ) : (
                                              <span className="inline-flex items-center gap-1 font-semibold text-[#CB2634]">
                                                <AlertOctagon className="size-3" />
                                                防调包预警：与原出库SN不符！提交将置 QC_SN_MISMATCH 阻断退款
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="space-y-1">
                              <label className="text-xs font-medium text-slate-700">质检员</label>
                              <Input
                                inputSize="sm"
                                value={inspectorName}
                                onChange={(e) => setInspectorName(e.target.value)}
                              />
                            </div>
                            <div className="sm:col-span-2 space-y-1">
                              <label className="text-xs font-medium text-slate-700">
                                质检外观与留证备注
                              </label>
                              <Input
                                inputSize="sm"
                                value={qcRemark}
                                onChange={(e) => setQcRemark(e.target.value)}
                                placeholder="记录包装成色、划痕、配件完整度或异常留证"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button variant="primary" size="md" onClick={handleExecuteQc}>
                              <PackageCheck className="size-4" />
                              提交逐单质检结论并执行库存/退款联动
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* 质检结果实时反馈卡 */}
                      {lastExecutedQc && (
                        <div
                          className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                            lastExecutedQc.result === 'SN_MISMATCH'
                              ? 'border-rose-300 bg-rose-50/80 text-rose-900'
                              : lastExecutedQc.result === 'DEFECTIVE'
                                ? 'border-amber-300 bg-amber-50/80 text-amber-900'
                                : 'border-emerald-300 bg-emerald-50/80 text-emerald-900'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 font-semibold text-sm">
                              {lastExecutedQc.result === 'SN_MISMATCH' ? (
                                <AlertOctagon className="size-4 text-rose-600" />
                              ) : lastExecutedQc.result === 'DEFECTIVE' ? (
                                <AlertTriangle className="size-4 text-amber-600" />
                              ) : (
                                <CheckCircle2 className="size-4 text-emerald-600" />
                              )}
                              <span>
                                质检单结论：{QC_GRADE_META[lastExecutedQc.result].label}
                              </span>
                              <DocLink
                                docNo={lastExecutedQc.qcNo}
                                docType="RETURN_QC"
                                docId={lastExecutedQc.id}
                              />
                            </div>
                            <span className="font-mono text-[11px] tabular-nums opacity-75">
                              {formatDateTime(lastExecutedQc.inspectedAt)} · 质检员 {lastExecutedQc.inspector}
                            </span>
                          </div>

                          <p className="leading-5">
                            {lastExecutedQc.result === 'SN_MISMATCH'
                              ? '系统已立即置售后单为 QC_SN_MISMATCH 并锁死异常SN（VOID），自动退款通道已强制阻断，支持下方一键生成原样寄回单。'
                              : lastExecutedQc.result === 'DEFECTIVE'
                                ? 'SN核验一致但外损次品已入残次品逻辑仓（DEFECTIVE，绝不增加线上可售镜像），已挂起等待客服人工核定折损退款额。'
                                : 'SN核验一致且良品已回补正品逻辑仓（GOOD_SUPPLY），SN已恢复 IN_STOCK 可售状态，并自动触发 AG 退款或换出销售单闭环。'}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {currentAsOrder.status === 'QC_SN_MISMATCH' && (
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() =>
                                  runAction(
                                    {
                                      type: 'AFTERSALES_RETURN_TO_SENDER',
                                      afterSalesId: currentAsOrder.id,
                                      operator: inspectorName || '郑子墨',
                                    },
                                    { successTitle: '已生成原样寄回单并驳回退款' },
                                  )
                                }
                              >
                                <Undo2 className="size-3.5" />
                                一键生成原样寄回单并阻断退款
                              </Button>
                            )}
                            {currentAsOrder.status === 'QC_PASSED_DEFECTIVE' && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() =>
                                  runAction(
                                    {
                                      type: 'AFTERSALES_APPROVE',
                                      afterSalesId: currentAsOrder.id,
                                      comment: '残次品折损核定通过并放行退款',
                                      operator: '吴彦彬',
                                    },
                                    { successTitle: '已核定残次退款闭环' },
                                  )
                                }
                              >
                                人工核定折损并放行退款
                              </Button>
                            )}
                            {currentAsOrder.exchangeOrderId && (
                              <div className="inline-flex items-center gap-1.5 rounded-md bg-white/80 px-2.5 py-1">
                                <span>已生成换出销售单：</span>
                                <DocLink
                                  docNo={
                                    orderMap.get(currentAsOrder.exchangeOrderId)?.orderNo ??
                                    currentAsOrder.exchangeOrderId
                                  }
                                  docType="SALES_ORDER"
                                  docId={currentAsOrder.exchangeOrderId}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* 历史质检留痕记录表 */}
                  <Card>
                    <CardHeader
                      bordered
                      title={`近期逐单质检记录 (${returnQcRecords.length})`}
                      description="点击质检单号可随时在右侧抽屉查看 SN 与品相核验详情"
                    />
                    <CardContent className="p-0 overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                            <th className="whitespace-nowrap px-3 py-2">质检单号</th>
                            <th className="whitespace-nowrap px-3 py-2">关联售后 / 原单</th>
                            <th className="whitespace-nowrap px-3 py-2">SN防调包比对</th>
                            <th className="whitespace-nowrap px-3 py-2 text-right">良品 / 次品</th>
                            <th className="whitespace-nowrap px-3 py-2">质检结论</th>
                            <th className="whitespace-nowrap px-3 py-2">质检时间</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {returnQcRecords.map((qc) => {
                            const g = QC_GRADE_META[qc.result];
                            const totalGood = qc.items.reduce((s, i) => s + i.goodQty, 0);
                            const totalDef = qc.items.reduce((s, i) => s + i.defectiveQty, 0);
                            return (
                              <tr key={qc.id} className="hover:bg-slate-50/70">
                                <td className="px-3.5 py-2.5">
                                  <DocLink docNo={qc.qcNo} docType="RETURN_QC" docId={qc.id} />
                                </td>
                                <td className="px-3.5 py-2.5 space-y-0.5">
                                  <div>
                                    <DocLink
                                      docNo={qc.afterSalesNo}
                                      docType="AFTER_SALES"
                                      docId={qc.afterSalesId}
                                      size="xs"
                                    />
                                  </div>
                                  <div>
                                    <DocLink
                                      docNo={qc.orderNo}
                                      docType="SALES_ORDER"
                                      docId={qc.orderId}
                                      size="xs"
                                    />
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-[11px] tabular-nums">
                                  {qc.items.map((it, idx) => (
                                    <div key={idx}>
                                      <span className="text-slate-500">原:{it.expectedSn ?? '-'}</span>
                                      <span className="mx-1 text-slate-300">→</span>
                                      <span
                                        className={
                                          it.grade === 'SN_MISMATCH'
                                            ? 'font-semibold text-[#CB2634]'
                                            : 'text-[#1D2129]'
                                        }
                                      >
                                        扫:{it.scannedSn ?? '-'}
                                      </span>
                                    </div>
                                  ))}
                                </td>
                                <td className="px-3.5 py-2.5 text-right tabular-nums">
                                  <span className="font-medium text-[#1D2129]">{totalGood}</span>
                                  <span className="mx-1 text-[#C9CDD4]">/</span>
                                  <span className="font-medium text-[#4E5969]">{totalDef}</span>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <StatusPill tone={g.tone} dot size="sm">
                                    {g.label}
                                  </StatusPill>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-[11px] tabular-nums text-slate-500">
                                  {formatDateTime(qc.inspectedAt)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </CardContent>
                  </Card>
                </>
              )}
            </div>
          </div>
        </TabsContent>

        {/* Tab3: 原样寄回单与换出销售单联查 */}
        <TabsContent value="RETURN_EXCHANGE" className="space-y-4">
          {/* 上半区：SN防调包拦截与原样寄回单 */}
          <Card>
            <CardHeader
              bordered
              title={`SN防调包拦截与原样寄回单 (${snMismatchOrReturned.length})`}
              description="退回商品机身SN与原发货唯一码不匹配时，强制阻断退款并支持一键生成原样寄回单"
            />
            <CardContent className="p-0 overflow-x-auto">
              {snMismatchOrReturned.length === 0 ? (
                <EmptyState
                  compact
                  title="暂无 SN 不匹配原样寄回单"
                  description="在「逐单扫码质检台」演练场景③（输入错误SN）即可触发 SN 防调包拦截"
                />
              ) : (
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">售后单 / 质检单</th>
                      <th className="px-4 py-2.5">原销售订单</th>
                      <th className="px-4 py-2.5">SN防调包比对证据</th>
                      <th className="px-4 py-2.5 text-right">阻断退款额</th>
                      <th className="px-4 py-2.5">状态</th>
                      <th className="px-4 py-2.5 text-left">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snMismatchOrReturned.map((asItem) => {
                      const qc = asItem.qcRecordId
                        ? returnQcRecords.find((q) => q.id === asItem.qcRecordId)
                        : undefined;
                      const stMeta = AFTERSALES_STATUS_META[asItem.status];
                      return (
                        <tr key={asItem.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 space-y-1">
                            <div>
                              <DocLink
                                docNo={asItem.afterSalesNo}
                                docType="AFTER_SALES"
                                docId={asItem.id}
                              />
                            </div>
                            {qc && (
                              <div>
                                <DocLink docNo={qc.qcNo} docType="RETURN_QC" docId={qc.id} size="xs" />
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <DocLink
                              docNo={asItem.orderNo}
                              docType="SALES_ORDER"
                              docId={asItem.orderId}
                            />
                          </td>
                          <td className="px-4 py-3 space-y-1">
                            {asItem.items.map((it, idx) => (
                              <div key={idx} className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                                <span className="font-semibold text-slate-800">
                                  {it.baseMaterialCode}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                                  原发 {it.expectedSn ?? '-'}
                                </span>
                                <ArrowRight className="size-3 text-rose-500" />
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-200">
                                  实扫 {it.returnedSn ?? '缺失'}
                                </span>
                              </div>
                            ))}
                            {asItem.auditComment && (
                              <div className="text-[11px] text-slate-500">{asItem.auditComment}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-rose-600">
                            {formatCents(asItem.refundAmountCents)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill tone={stMeta.tone} dot pulse={asItem.status === 'QC_SN_MISMATCH'}>
                              {stMeta.label}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-3 text-left">
                            {asItem.status === 'QC_SN_MISMATCH' ? (
                              <TableActions
                                maxVisible={1}
                                items={[
                                  {
                                    key: 'rts',
                                    label: '生成原样寄回单',
                                    tone: 'danger',
                                    onClick: () =>
                                      runAction(
                                        {
                                          type: 'AFTERSALES_RETURN_TO_SENDER',
                                          afterSalesId: asItem.id,
                                          operator: '郑子墨',
                                        },
                                        { successTitle: '原样寄回单已生成' },
                                      ),
                                  },
                                ]}
                              />
                            ) : (
                              <span className="text-[11px] text-slate-400">已原样退寄并驳回</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          {/* 下半区：换出销售单与补寄单联查 */}
          <Card>
            <CardHeader
              bordered
              title={`换出销售单与补寄子单联查 (${exchangeAndReshipRows.fromAs.length})`}
              description="换货质检良品入正品仓后自动生成换出销售单；补寄审核通过后自动生成补寄子单"
            />
            <CardContent className="p-0 overflow-x-auto">
              {exchangeAndReshipRows.fromAs.length === 0 ? (
                <EmptyState
                  compact
                  title="暂无换出 / 补寄联查记录"
                  description="审核换货单并完成良品质检后，将自动创建换出销售单并在此联查"
                />
              ) : (
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">来源售后单</th>
                      <th className="px-4 py-2.5">原销售订单</th>
                      <th className="px-4 py-2.5">类型与商品</th>
                      <th className="px-4 py-2.5">关联换出 / 补寄新单</th>
                      <th className="px-4 py-2.5">当前进展</th>
                      <th className="px-4 py-2.5">更新时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {exchangeAndReshipRows.fromAs.map((asItem) => {
                      const newOrdId = asItem.exchangeOrderId ?? asItem.reshipOrderId;
                      const newOrd = newOrdId ? orderMap.get(newOrdId) : undefined;
                      const newFo = newOrd
                        ? fulfillments.find((f) => f.orderId === newOrd.id)
                        : undefined;
                      const stMeta = AFTERSALES_STATUS_META[asItem.status];
                      return (
                        <tr key={asItem.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <DocLink
                              docNo={asItem.afterSalesNo}
                              docType="AFTER_SALES"
                              docId={asItem.id}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <DocLink
                              docNo={asItem.orderNo}
                              docType="SALES_ORDER"
                              docId={asItem.orderId}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <StatusPill tone={AFTERSALES_TYPE_META[asItem.type].tone} size="sm">
                                {AFTERSALES_TYPE_META[asItem.type].label}
                              </StatusPill>
                              <span className="font-mono text-slate-700">
                                {asItem.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('、')}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {newOrd ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <DocLink
                                  docNo={newOrd.orderNo}
                                  docType="SALES_ORDER"
                                  docId={newOrd.id}
                                />
                                <StatusPill tone="special" size="sm">
                                  {newOrd.status}
                                </StatusPill>
                                {newFo && (
                                  <DocLink
                                    docNo={newFo.fulfillmentNo}
                                    docType="FULFILLMENT"
                                    docId={newFo.id}
                                    size="xs"
                                  />
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">待退回质检良品后自动生成</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill tone={stMeta.tone} dot size="sm">
                              {stMeta.label}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500">
                            {formatDateTime(asItem.updatedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 修改退货仓弹窗 */}
      <Dialog open={Boolean(changeWhTarget)} onOpenChange={(o) => !o && setChangeWhTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>调整退货收货仓 · {changeWhTarget?.afterSalesNo}</DialogTitle>
            <DialogDescription>
              修改后，退货逐单质检入库将回补至所选中心仓的正品/残次逻辑仓。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label className="text-xs font-medium text-slate-700">目标退货中心仓</label>
            <Select value={nextWhId} onValueChange={setNextWhId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {centralWarehouses.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setChangeWhTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmChangeWh}>
              保存退货仓
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 登记退货运单收货弹窗 */}
      <Dialog open={Boolean(waybillTarget)} onOpenChange={(o) => !o && setWaybillTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>退货仓扫码收货 · {waybillTarget?.afterSalesNo}</DialogTitle>
            <DialogDescription>
              登记退货运单号后将自动切换至逐单扫码质检台执行 SN 防调包核验。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label className="text-xs font-medium text-slate-700">退货运单号</label>
            <Input
              value={waybillInput}
              onChange={(e) => setWaybillInput(e.target.value)}
              className="font-mono tabular-nums"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setWaybillTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSubmitReturnWaybill}>
              确认收货并进入质检台
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
