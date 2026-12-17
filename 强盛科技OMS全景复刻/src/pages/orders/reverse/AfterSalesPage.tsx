import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Gift,
  Layers,
  PackageCheck,
  Plus,
  ScanBarcode,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type FilterFieldConfig,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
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
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { formatCents, formatDateTime } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AfterSalesOrder, AfterSalesType, SalesOrder } from '@/types';
import {
  AFTERSALES_STATUS_META,
  AFTERSALES_TYPE_META,
  commitReverseMetadataPatch,
  useReverseDispatch,
} from './shared';

type TopTabKey = 'ALL' | 'BEFORE_SHIP_REFUND' | 'AFTER_SHIP_RETURN' | 'COMPENSATE_RESHIP';

interface CreateDraftLine {
  lineId: string;
  baseMaterialCode: string;
  materialName: string;
  maxQty: number;
  selected: boolean;
  qty: number;
  isGift: boolean;
  isFromBundle: boolean;
  bundleParentSkuCode?: string;
  apportionedAmountCents: number;
  unitStandardPriceCents: number;
  expectedSn?: string;
}

export function AfterSalesPage() {
  const navigate = useNavigate();
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const returnQcRecords = useOmsStore((s) => s.orders.returnQcRecords);
  const recallOrders = useOmsStore((s) => s.orders.recallOrders);
  const shops = useOmsStore((s) => s.master.shops);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const reasonDicts = useOmsStore((s) => s.master.reasonDicts);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const { runAction, pushToast } = useReverseDispatch();

  const [topTab, setTopTab] = useState<TopTabKey>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 新建售后/补寄/直赔弹窗状态
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [asType, setAsType] = useState<AfterSalesType>('REFUND_ONLY');
  const [reasonCode, setReasonCode] = useState('AS_NO_REASON_7D');
  const [reasonText, setReasonText] = useState('七天无理由退货退款');
  const [refundYuanInput, setRefundYuanInput] = useState('');
  const [draftLines, setDraftLines] = useState<CreateDraftLine[]>([]);
  const [createErrorBanner, setCreateErrorBanner] = useState<string | null>(null);

  // 审核同意弹窗
  const [approveTarget, setApproveTarget] = useState<AfterSalesOrder | null>(null);
  const [approveWarehouseId, setApproveWarehouseId] = useState('WH-EC-SH');
  const [approveComment, setApproveComment] = useState('审核通过，按引擎发货态自动分流执行');

  // 审核驳回弹窗
  const [rejectTarget, setRejectTarget] = useState<AfterSalesOrder | null>(null);
  const [rejectComment, setRejectComment] = useState('核实不符合售后条件，驳回申请');

  // 登记退货运单弹窗
  const [waybillTarget, setWaybillTarget] = useState<AfterSalesOrder | null>(null);
  const [returnWaybillNo, setReturnWaybillNo] = useState('');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const fulfillmentMap = useMemo(() => new Map(fulfillments.map((f) => [f.id, f])), [fulfillments]);
  const qcMap = useMemo(() => new Map(returnQcRecords.map((q) => [q.id, q])), [returnQcRecords]);
  const recallMap = useMemo(() => new Map(recallOrders.map((r) => [r.id, r])), [recallOrders]);
  const warehouseMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const centralWarehouses = useMemo(
    () => physicalWarehouses.filter((w) => w.type !== 'STORE_WAREHOUSE'),
    [physicalWarehouses],
  );
  const afterSalesReasons = useMemo(
    () => reasonDicts.filter((r) => r.category === 'AFTERSALES' && r.enabled),
    [reasonDicts],
  );

  // 可用于发起售后的原销售单（排除已取消）
  const eligibleOrders = useMemo(
    () => salesOrders.filter((o) => o.status !== 'CANCELLED'),
    [salesOrders],
  );

  const selectedOrder: SalesOrder | undefined = useMemo(
    () => salesOrders.find((o) => o.id === selectedOrderId),
    [salesOrders, selectedOrderId],
  );

  const selectedOrderActiveFo = useMemo(() => {
    if (!selectedOrder) return undefined;
    return fulfillments.find(
      (f) =>
        f.orderId === selectedOrder.id &&
        f.status !== 'CANCELLED' &&
        f.status !== 'REROUTED_CLOSED',
    );
  }, [selectedOrder, fulfillments]);

  // 历史补寄累计额（用于实时展示补寄额度守卫）
  const cumulativeReshipCents = useMemo(() => {
    if (!selectedOrder) return 0;
    return afterSales
      .filter(
        (a) =>
          a.orderId === selectedOrder.id &&
          a.type === 'RESHIP' &&
          a.status !== 'AUDIT_REJECTED' &&
          a.status !== 'CLOSED',
      )
      .reduce((sum, a) => sum + a.appliedRefundCents, 0);
  }, [afterSales, selectedOrder]);

  // 根据所选订单初始化商品行（完整带出赠品与组合礼盒分摊价）
  const syncOrderLinesForCreate = (orderId: string, nextType?: AfterSalesType) => {
    setSelectedOrderId(orderId);
    setCreateErrorBanner(null);
    const ord = salesOrders.find((o) => o.id === orderId);
    if (!ord) {
      setDraftLines([]);
      setRefundYuanInput('0.00');
      return;
    }
    const lines: CreateDraftLine[] = ord.items.map((it) => ({
      lineId: it.lineId,
      baseMaterialCode: it.baseMaterialCode,
      materialName: it.materialName,
      maxQty: it.qty,
      selected: !it.isGift,
      qty: it.qty,
      isGift: it.isGift,
      isFromBundle: it.isFromBundle,
      bundleParentSkuCode: it.bundleParentSkuCode,
      apportionedAmountCents: it.apportionedAmountCents,
      unitStandardPriceCents: it.unitStandardPriceCents,
      expectedSn: it.assignedSns[0],
    }));
    setDraftLines(lines);

    const effType = nextType ?? asType;
    if (effType === 'EXCHANGE') {
      setRefundYuanInput('0.00');
    } else if (effType === 'COMPENSATE') {
      setRefundYuanInput('30.00');
    } else {
      const calcCents = lines
        .filter((l) => l.selected)
        .reduce((s, l) => s + l.apportionedAmountCents, 0);
      setRefundYuanInput((calcCents / 100).toFixed(2));
    }
  };

  const openCreateDialog = () => {
    const firstOrder =
      eligibleOrders.find((o) => o.items.some((i) => i.isFromBundle || i.isGift)) ??
      eligibleOrders[0];
    setAsType('REFUND_ONLY');
    const defaultReason = afterSalesReasons[0];
    setReasonCode(defaultReason?.code ?? 'AS_NO_REASON_7D');
    setReasonText(defaultReason?.label ?? '七天无理由退货退款');
    setCreateErrorBanner(null);
    if (firstOrder) {
      syncOrderLinesForCreate(firstOrder.id, 'REFUND_ONLY');
    }
    setCreateOpen(true);
  };

  const recomputeRefundFromLines = (lines: CreateDraftLine[], type: AfterSalesType) => {
    if (type === 'EXCHANGE') {
      setRefundYuanInput('0.00');
      return;
    }
    if (type === 'COMPENSATE') {
      return;
    }
    const sumCents = lines
      .filter((l) => l.selected)
      .reduce((acc, l) => {
        if (l.isGift) return acc;
        if (type === 'RESHIP') {
          return acc + l.unitStandardPriceCents * l.qty;
        }
        const ratio = l.maxQty > 0 ? l.qty / l.maxQty : 1;
        return acc + Math.round(l.apportionedAmountCents * ratio);
      }, 0);
    // 多次部分退货时严格按原订单剩余可退余额封顶，避免四舍五入累计超退 1 分
    let cappedCents = sumCents;
    if (selectedOrder && ['REFUND_ONLY', 'RETURN_REFUND'].includes(type)) {
      const refundedSoFar = afterSales
        .filter(
          (a) =>
            a.orderId === selectedOrder.id &&
            ['REFUND_ONLY', 'RETURN_REFUND', 'COMPENSATE'].includes(a.type) &&
            !['AUDIT_REJECTED', 'CLOSED', 'QC_SN_MISMATCH', 'RETURN_TO_SENDER'].includes(a.status),
        )
        .reduce((s, a) => s + a.refundAmountCents, 0);
      const remainingCents = Math.max(0, selectedOrder.paidAmountCents - refundedSoFar);
      cappedCents = Math.min(sumCents, remainingCents);
    }
    setRefundYuanInput((cappedCents / 100).toFixed(2));
  };

  const handleToggleDraftLine = (lineId: string, checked: boolean) => {
    const next = draftLines.map((l) => (l.lineId === lineId ? { ...l, selected: checked } : l));
    setDraftLines(next);
    recomputeRefundFromLines(next, asType);
  };

  const handleChangeDraftQty = (lineId: string, rawQty: number) => {
    const next = draftLines.map((l) => {
      if (l.lineId !== lineId) return l;
      const safeQty = Math.max(1, Math.min(asType === 'RESHIP' ? 99 : l.maxQty, rawQty || 1));
      return { ...l, qty: safeQty };
    });
    setDraftLines(next);
    recomputeRefundFromLines(next, asType);
  };

  const handleTypeChange = (nextType: AfterSalesType) => {
    setAsType(nextType);
    setCreateErrorBanner(null);
    recomputeRefundFromLines(draftLines, nextType);
  };

  const currentRefundCents = Math.max(0, Math.round((Number(refundYuanInput) || 0) * 100));
  const reshipWouldExceed =
    asType === 'RESHIP' &&
    selectedOrder !== undefined &&
    cumulativeReshipCents + currentRefundCents > selectedOrder.paidAmountCents;

  const handleSubmitCreate = () => {
    if (!selectedOrder) {
      setCreateErrorBanner('请先选择关联原销售订单');
      return;
    }
    const picked = draftLines.filter((l) => l.selected);
    if (picked.length === 0) {
      setCreateErrorBanner('请至少勾选 1 行售后商品明细');
      return;
    }
    const res = runAction(
      {
        type: 'AFTERSALES_CREATE',
        payload: {
          orderId: selectedOrder.id,
          afterSalesType: asType,
          reasonCode,
          reasonText: reasonText.trim() || '售后申请',
          refundAmountCents: currentRefundCents,
          items: picked.map((l) => ({
            lineId: l.lineId,
            baseMaterialCode: l.baseMaterialCode,
            qty: l.qty,
            expectedSn: l.expectedSn,
          })),
        },
        operator: '吴彦彬',
      },
      {
        successTitle: '售后申请单已创建',
        errorTitle: '售后创建被引擎规则拦截',
      },
    );
    if (!res.ok) {
      setCreateErrorBanner(res.message);
      return;
    }
    setCreateOpen(false);
  };

  // 4大业务Tab切片统计
  const tabCounts = useMemo(() => {
    const isBeforeShip = (a: AfterSalesOrder) =>
      a.type === 'REFUND_ONLY' && a.phase === 'BEFORE_SHIP';
    const isAfterShip = (a: AfterSalesOrder) =>
      a.type === 'RETURN_REFUND' ||
      a.type === 'EXCHANGE' ||
      (a.type === 'REFUND_ONLY' && a.phase !== 'BEFORE_SHIP');
    const isCompReship = (a: AfterSalesOrder) =>
      a.type === 'COMPENSATE' || a.type === 'RESHIP';

    return {
      ALL: afterSales.length,
      BEFORE_SHIP_REFUND: afterSales.filter(isBeforeShip).length,
      AFTER_SHIP_RETURN: afterSales.filter(isAfterShip).length,
      COMPENSATE_RESHIP: afterSales.filter(isCompReship).length,
    };
  }, [afterSales]);

  // 按顶部4Tab切片
  const topTabRows = useMemo(() => {
    if (topTab === 'BEFORE_SHIP_REFUND') {
      return afterSales.filter((a) => a.type === 'REFUND_ONLY' && a.phase === 'BEFORE_SHIP');
    }
    if (topTab === 'AFTER_SHIP_RETURN') {
      return afterSales.filter(
        (a) =>
          a.type === 'RETURN_REFUND' ||
          a.type === 'EXCHANGE' ||
          (a.type === 'REFUND_ONLY' && a.phase !== 'BEFORE_SHIP'),
      );
    }
    if (topTab === 'COMPENSATE_RESHIP') {
      return afterSales.filter((a) => a.type === 'COMPENSATE' || a.type === 'RESHIP');
    }
    return afterSales;
  }, [afterSales, topTab]);

  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const count = (pred: (a: AfterSalesOrder) => boolean) => topTabRows.filter(pred).length;
    return [
      { key: 'ALL', label: '全部状态', count: topTabRows.length, tone: 'neutral' },
      {
        key: 'PENDING_AUDIT',
        label: '待审核',
        count: count((a) =>
          ['SUBMITTED', 'PENDING_MANUAL_AUDIT', 'QC_PASSED_DEFECTIVE'].includes(a.status),
        ),
        tone: 'warning',
      },
      {
        key: 'INTERCEPT_RECALL',
        label: '拦截/追回中',
        count: count((a) =>
          ['INTERCEPTING', 'RECALL_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(a.status),
        ),
        tone: 'danger',
      },
      {
        key: 'RETURN_QC',
        label: '退换待检/SN拦截',
        count: count((a) =>
          ['WAITING_BUYER_RETURN', 'RETURN_IN_TRANSIT', 'PENDING_QC', 'QC_SN_MISMATCH'].includes(
            a.status,
          ),
        ),
        tone: 'info',
      },
      {
        key: 'COMPLETED',
        label: '已完成/已生单',
        count: count((a) =>
          ['COMPLETED', 'EXCHANGE_ORDER_CREATED', 'RESHIP_FULFILLING', 'QC_PASSED_GOOD'].includes(
            a.status,
          ),
        ),
        tone: 'success',
      },
      {
        key: 'CLOSED',
        label: '已驳回/关闭',
        count: count((a) =>
          ['AUDIT_REJECTED', 'RETURN_TO_SENDER', 'CLOSED'].includes(a.status),
        ),
        tone: 'neutral',
      },
    ];
  }, [topTabRows]);

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'type',
        label: '售后类型',
        type: 'select',
        options: Object.entries(AFTERSALES_TYPE_META).map(([value, m]) => ({
          label: m.label,
          value,
        })),
      },
      {
        key: 'shopId',
        label: '来源店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'phase',
        label: '发起节点',
        type: 'select',
        options: [
          { label: '发货前申请', value: 'BEFORE_SHIP' },
          { label: '发货后申请', value: 'AFTER_SHIP' },
        ],
      },
    ],
    [shops],
  );

  const filteredData = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const typeF = filterValues.type as string | undefined;
    const shopF = filterValues.shopId as string | undefined;
    const phaseF = filterValues.phase as string | undefined;

    return topTabRows.filter((row) => {
      if (statusFilter === 'PENDING_AUDIT') {
        if (!['SUBMITTED', 'PENDING_MANUAL_AUDIT', 'QC_PASSED_DEFECTIVE'].includes(row.status)) {
          return false;
        }
      } else if (statusFilter === 'INTERCEPT_RECALL') {
        if (!['INTERCEPTING', 'RECALL_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(row.status)) {
          return false;
        }
      } else if (statusFilter === 'RETURN_QC') {
        if (
          !['WAITING_BUYER_RETURN', 'RETURN_IN_TRANSIT', 'PENDING_QC', 'QC_SN_MISMATCH'].includes(
            row.status,
          )
        ) {
          return false;
        }
      } else if (statusFilter === 'COMPLETED') {
        if (
          !['COMPLETED', 'EXCHANGE_ORDER_CREATED', 'RESHIP_FULFILLING', 'QC_PASSED_GOOD'].includes(
            row.status,
          )
        ) {
          return false;
        }
      } else if (statusFilter === 'CLOSED') {
        if (!['AUDIT_REJECTED', 'RETURN_TO_SENDER', 'CLOSED'].includes(row.status)) {
          return false;
        }
      }

      if (typeF && row.type !== typeF) return false;
      if (shopF && row.shopId !== shopF) return false;
      if (phaseF && row.phase !== phaseF) return false;

      if (q) {
        const hay = [
          row.afterSalesNo,
          row.rmaNo ?? '',
          row.orderNo,
          row.reasonText,
          row.returnWaybillNo ?? '',
          ...row.items.map(
            (i) =>
              `${i.baseMaterialCode} ${i.materialName ?? ''} ${i.expectedSn ?? ''} ${i.returnedSn ?? ''}`,
          ),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [topTabRows, statusFilter, searchValue, filterValues]);

  // 预测审核通过后的引擎自动分流路径（用于审核弹窗清晰提示）
  const getApproveBranchPreview = (asOrder: AfterSalesOrder): { label: string; desc: string; tone: 'info' | 'warning' | 'danger' | 'success' } => {
    if (asOrder.status === 'QC_PASSED_DEFECTIVE') {
      return {
        label: '残次品折损人工确认退款',
        desc: '将直接生成 AP_REFUND 应退单、完成退款结算并触发数电红冲检查。',
        tone: 'warning',
      };
    }
    const fo =
      (asOrder.targetFulfillmentId ? fulfillmentMap.get(asOrder.targetFulfillmentId) : undefined) ??
      fulfillments.find(
        (f) => f.orderId === asOrder.orderId && f.status !== 'CANCELLED' && f.status !== 'REROUTED_CLOSED',
      );
    if (asOrder.type === 'REFUND_ONLY') {
      if (!fo || fo.status === 'CREATED') {
        return {
          label: '未推仓秒撤关单',
          desc: '引擎将秒撤未下发发货单、全额释放逻辑仓预占库存并完成原路退款。',
          tone: 'success',
        };
      }
      if (fo.status === 'SHIPPED' || fo.status === 'INTERCEPT_FAILED_SHIPPED') {
        return {
          label: '已出库阻断退款 → 自动建包裹追回单 (RC-*)',
          desc: `原发货单 ${fo.fulfillmentNo} 已交承运商出库，引擎将阻断自动退款并创建快递追回单防资损。`,
          tone: 'danger',
        };
      }
      return {
        label: '已推WMS → 下发WMS拦截撤单',
        desc: `原发货单 ${fo.fulfillmentNo} 当前在仓作业(${fo.status})，将下发WMS拦截撤销、释放预占并退款。`,
        tone: 'warning',
      };
    }
    if (asOrder.type === 'RETURN_REFUND' || asOrder.type === 'EXCHANGE') {
      return {
        label: '退换货分配退货收货仓',
        desc: '引擎将生成 RMA 退换单号并分配指定退货收货仓，流转至待买家寄回与逐单SN质检。',
        tone: 'info',
      };
    }
    if (asOrder.type === 'RESHIP') {
      return {
        label: '自动生成 ¥0.00 补寄销售单',
        desc: '审核通过后自动走寻仓引擎生成补寄销售单与新履约发货单。',
        tone: 'info',
      };
    }
    return {
      label: '直赔生效下发财务应退',
      desc: '直接生成 AP_REFUND 应退单与退款结算记录，不影响原单库存。',
      tone: 'success',
    };
  };

  const handleOpenApprove = (row: AfterSalesOrder) => {
    setApproveTarget(row);
    const defaultWh =
      row.returnWarehouseId ??
      shopMap.get(row.shopId)?.defaultPhysicalWarehouseId ??
      'WH-EC-SH';
    setApproveWarehouseId(
      centralWarehouses.some((w) => w.id === defaultWh) ? defaultWh : 'WH-EC-SH',
    );
    setApproveComment('审核通过，执行引擎自动分流');
  };

  const handleConfirmApprove = () => {
    if (!approveTarget) return;
    const res = runAction(
      {
        type: 'AFTERSALES_APPROVE',
        afterSalesId: approveTarget.id,
        returnWarehouseId:
          approveTarget.type === 'RETURN_REFUND' || approveTarget.type === 'EXCHANGE'
            ? approveWarehouseId
            : undefined,
        comment: approveComment.trim() || '审核同意',
        operator: '吴彦彬',
      },
      { successTitle: '售后审核已通过' },
    );
    if (res.ok) {
      setApproveTarget(null);
    }
  };

  const handleConfirmReject = () => {
    if (!rejectTarget) return;
    const res = runAction(
      {
        type: 'AFTERSALES_REJECT',
        afterSalesId: rejectTarget.id,
        comment: rejectComment.trim() || '人工驳回',
        operator: '吴彦彬',
      },
      { successTitle: '售后申请已驳回' },
    );
    if (res.ok) {
      setRejectTarget(null);
    }
  };

  const handleCancelAfterSales = (row: AfterSalesOrder) => {
    const outcome = commitReverseMetadataPatch(
      (draft) => {
        const target = draft.orders.afterSales.find((a) => a.id === row.id);
        if (!target) return { ok: false, message: '未找到售后申请单' };
        if (['COMPLETED', 'CLOSED'].includes(target.status)) {
          return { ok: false, message: `售后单 ${target.afterSalesNo} 已终结，无需取消` };
        }
        target.status = 'CLOSED';
        target.auditComment = '客服/买家主动撤销售后申请';
        target.updatedAt = new Date().toISOString();
        return {
          ok: true,
          message: `售后单 ${target.afterSalesNo} 已取消关闭`,
          auditSummary: `取消关闭售后申请单 ${target.afterSalesNo}（原订单 ${target.orderNo}）`,
          refDoc: {
            docType: 'AFTER_SALES',
            docId: target.id,
            docNo: target.afterSalesNo,
            label: '售后申请单',
            statusText: 'CLOSED',
          },
        };
      },
      '吴彦彬',
    );
    pushToast({
      tone: outcome.ok ? 'success' : 'error',
      title: outcome.ok ? '售后单已取消' : '无法取消',
      description: outcome.message,
    });
  };

  const handleConfirmWaybill = () => {
    if (!waybillTarget) return;
    const wb = returnWaybillNo.trim() || `SF16${Date.now().toString().slice(-10)}`;
    const res = runAction(
      {
        type: 'AFTERSALES_SUBMIT_RETURN_WAYBILL',
        afterSalesId: waybillTarget.id,
        returnWaybillNo: wb,
        operator: '郑子墨',
      },
      { successTitle: '退货运单已登记收货' },
    );
    if (res.ok) {
      setWaybillTarget(null);
    }
  };

  const columns = useMemo<ColumnDef<AfterSalesOrder>[]>(
    () => [
      {
        id: 'afterSalesNo',
        accessorKey: 'afterSalesNo',
        header: '售后单号 / RMA',
        size: 196,
        meta: {
          mono: true,
          headerLabel: '售后单号',
          csvFormatter: (r: AfterSalesOrder) => `${r.afterSalesNo}${r.rmaNo ? ` (${r.rmaNo})` : ''}`,
        },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink
                docNo={item.afterSalesNo}
                docType="AFTER_SALES"
                docId={item.id}
                label="售后申请单"
              />
              {item.rmaNo && (
                <div className="font-mono text-[11px] tabular-nums text-slate-400">
                  {item.rmaNo}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联原单',
        size: 168,
        meta: { mono: true, headerLabel: '关联原单' },
        cell: ({ row }) => {
          const item = row.original;
          const ord = orderMap.get(item.orderId);
          return (
            <div className="space-y-0.5">
              <DocLink
                docNo={item.orderNo}
                docType="SALES_ORDER"
                docId={item.orderId}
                label="原销售订单"
              />
              {ord && (
                <div className="text-[11px] text-slate-400 truncate max-w-[150px]">
                  {shopMap.get(item.shopId)?.name ?? item.shopId}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'type',
        accessorKey: 'type',
        header: '类型 / 阶段',
        size: 132,
        meta: {
          headerLabel: '售后类型',
          csvFormatter: (r: AfterSalesOrder) =>
            `${AFTERSALES_TYPE_META[r.type].label} (${r.phase === 'BEFORE_SHIP' ? '发货前' : '发货后'})`,
        },
        cell: ({ row }) => {
          const item = row.original;
          const meta = AFTERSALES_TYPE_META[item.type];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusPill tone={meta.tone} size="sm">
                {meta.label}
              </StatusPill>
              <span className="text-[11px] text-slate-400">
                {item.phase === 'BEFORE_SHIP' ? '发货前申请' : '发货后申请'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '售后商品与原发SN',
        size: 230,
        enableSorting: false,
        meta: {
          headerLabel: '售后商品',
          csvFormatter: (r: AfterSalesOrder) =>
            r.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('; '),
        },
        cell: ({ row }) => {
          const item = row.original;
          const ord = orderMap.get(item.orderId);
          const hasBundle = ord?.items.some((l) => l.isFromBundle);
          const hasGift = ord?.items.some((l) => l.isGift);
          return (
            <div className="space-y-1">
              {item.items.slice(0, 2).map((li, idx) => (
                <div key={`${li.lineId}-${idx}`} className="text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-medium text-slate-800">
                      {li.baseMaterialCode}
                    </span>
                    <span className="tabular-nums text-slate-500">×{li.qty}</span>
                  </div>
                  {li.expectedSn && (
                    <div className="font-mono text-[11.5px] tabular-nums text-slate-400 truncate max-w-[205px]">
                      SN: {li.expectedSn}
                    </div>
                  )}
                </div>
              ))}
              {item.items.length > 2 && (
                <span className="text-[11px] text-slate-400">
                  等共 {item.items.length} 行商品
                </span>
              )}
              {(hasBundle || hasGift) && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {hasBundle && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[11.5px] text-[#1664FF]">
                      <Layers className="size-2.5" />
                      含礼盒分摊
                    </span>
                  )}
                  {hasGift && (
                    <span className="inline-flex items-center gap-0.5 rounded border border-[#E5E8EF] bg-[#F7F9FC] px-1.5 py-0.5 text-[11.5px] text-[#4E5969]">
                      <Gift className="size-2.5" />
                      原单含赠品
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'reasonText',
        accessorKey: 'reasonText',
        header: '售后原因与说明',
        size: 210,
        meta: { headerLabel: '售后原因' },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="line-clamp-2 text-xs text-slate-700">{row.original.reasonText}</div>
            {row.original.auditComment && (
              <div className="line-clamp-1 text-[11px] text-slate-400">
                {row.original.auditComment}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'appliedRefundCents',
        accessorKey: 'appliedRefundCents',
        header: '申退 / 实退额',
        size: 132,
        meta: {
          numeric: true,
          headerLabel: '退款金额',
          csvFormatter: (r: AfterSalesOrder) => (r.refundAmountCents / 100).toFixed(2),
        },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-right tabular-nums">
              <div
                className={
                  item.refundAmountCents > 0
                    ? 'font-semibold text-rose-600'
                    : 'font-medium text-slate-500'
                }
              >
                {item.refundAmountCents > 0
                  ? `-${formatCents(item.refundAmountCents)}`
                  : formatCents(0)}
              </div>
              {item.appliedRefundCents !== item.refundAmountCents && (
                <div className="text-[11.5px] text-slate-400">
                  申请 {formatCents(item.appliedRefundCents)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '售后状态',
        size: 148,
        meta: {
          headerLabel: '售后状态',
          csvFormatter: (r: AfterSalesOrder) => AFTERSALES_STATUS_META[r.status]?.label ?? r.status,
        },
        cell: ({ row }) => {
          const meta = AFTERSALES_STATUS_META[row.original.status] ?? {
            label: row.original.status,
            tone: 'neutral' as const,
          };
          return (
            <StatusPill
              tone={meta.tone}
              dot
              pulse={
                row.original.status === 'QC_SN_MISMATCH' ||
                row.original.status === 'RECALL_IN_TRANSIT'
              }
            >
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'linkedDocs',
        header: '下游关联单',
        size: 168,
        enableSorting: false,
        meta: { headerLabel: '关联单据', csvExport: false },
        cell: ({ row }) => {
          const item = row.original;
          const qc = item.qcRecordId ? qcMap.get(item.qcRecordId) : undefined;
          const recall = item.recallOrderId ? recallMap.get(item.recallOrderId) : undefined;
          const exOrd = item.exchangeOrderId ? orderMap.get(item.exchangeOrderId) : undefined;
          const reOrd = item.reshipOrderId ? orderMap.get(item.reshipOrderId) : undefined;
          if (!qc && !recall && !exOrd && !reOrd) {
            return (
              <span className="text-xs text-slate-400">
                {item.returnWarehouseId
                  ? `退入 ${warehouseMap.get(item.returnWarehouseId)?.code ?? item.returnWarehouseId}`
                  : '-'}
              </span>
            );
          }
          return (
            <div className="flex flex-col gap-1">
              {qc && (
                <DocLink docNo={qc.qcNo} docType="RETURN_QC" docId={qc.id} size="xs" />
              )}
              {recall && (
                <DocLink docNo={recall.recallNo} docType="RECALL" docId={recall.id} size="xs" />
              )}
              {exOrd && (
                <DocLink
                  docNo={exOrd.orderNo}
                  docType="SALES_ORDER"
                  docId={exOrd.id}
                  size="xs"
                />
              )}
              {reOrd && (
                <DocLink
                  docNo={reOrd.orderNo}
                  docType="SALES_ORDER"
                  docId={reOrd.id}
                  size="xs"
                />
              )}
            </div>
          );
        },
      },
      {
        id: 'updatedAt',
        accessorKey: 'updatedAt',
        header: '更新时间',
        size: 142,
        meta: { mono: true, headerLabel: '更新时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.updatedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 215,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const item = row.original;
          const canApprove =
            item.status === 'SUBMITTED' ||
            item.status === 'PENDING_MANUAL_AUDIT' ||
            item.status === 'QC_PASSED_DEFECTIVE' ||
            item.status === 'QC_PASSED_GOOD';
          const canReject =
            item.status === 'SUBMITTED' || item.status === 'PENDING_MANUAL_AUDIT';
          const canCancel = !['COMPLETED', 'CLOSED', 'AUDIT_REJECTED', 'RETURN_TO_SENDER'].includes(
            item.status,
          );

          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'approve',
                  label:
                    item.status === 'QC_PASSED_DEFECTIVE' || item.status === 'QC_PASSED_GOOD'
                      ? '核定退款'
                      : '审核同意',
                  tone: 'primary',
                  hidden: !canApprove,
                  onClick: () => handleOpenApprove(item),
                },
                {
                  key: 'waybill',
                  label: '登记运单',
                  tone: 'primary',
                  hidden: item.status !== 'WAITING_BUYER_RETURN',
                  onClick: () => {
                    setWaybillTarget(item);
                    setReturnWaybillNo(`SF16${Date.now().toString().slice(-10)}`);
                  },
                },
                {
                  key: 'go-qc',
                  label: '去质检',
                  tone: 'primary',
                  hidden: !['PENDING_QC', 'RETURN_IN_TRANSIT', 'RECALLED_PENDING_QC'].includes(
                    item.status,
                  ),
                  onClick: () => navigate('/orders/returns-qc'),
                },
                {
                  key: 'recall',
                  label: '查追回',
                  hidden: item.status !== 'RECALL_IN_TRANSIT',
                  onClick: () => navigate('/orders/intercept-tracking'),
                },
                {
                  key: 'rts',
                  label: '原样寄回',
                  tone: 'danger',
                  hidden: item.status !== 'QC_SN_MISMATCH',
                  onClick: () =>
                    runAction(
                      {
                        type: 'AFTERSALES_RETURN_TO_SENDER',
                        afterSalesId: item.id,
                        operator: '郑子墨',
                      },
                      { successTitle: '已生成原样寄回单' },
                    ),
                },
                {
                  key: 'reject',
                  label: '驳回',
                  tone: 'danger',
                  hidden: !canReject,
                  onClick: () => {
                    setRejectTarget(item);
                    setRejectComment('核实不符合售后条件，驳回申请');
                  },
                },
                {
                  key: 'cancel',
                  label: '取消',
                  tone: 'danger',
                  hidden: !canCancel || canReject,
                  onClick: () => handleCancelAfterSales(item),
                },
              ]}
            />
          );
        },
      },
    ],
    [orderMap, shopMap, qcMap, recallMap, warehouseMap, navigate, runAction],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="售后申请与退款管理"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => navigate('/orders/returns-qc')}>
              <ScanBarcode className="size-3.5" />
              逐单扫码质检台
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateDialog}>
              <Plus className="size-3.5" />
              新建售后 / 补寄 / 直赔
            </Button>
          </>
        }
      />

      {/* 4业务维度 Tab */}
      <Tabs
        value={topTab}
        onValueChange={(val) => {
          setTopTab(val as TopTabKey);
          setStatusFilter('ALL');
        }}
      >
        <TabsList variant="underline">
          <TabsTrigger value="ALL" badge={tabCounts.ALL}>
            全部售后申请单 (AS-*)
          </TabsTrigger>
          <TabsTrigger value="BEFORE_SHIP_REFUND" badge={tabCounts.BEFORE_SHIP_REFUND} badgeTone="warning">
            发货前仅退
          </TabsTrigger>
          <TabsTrigger value="AFTER_SHIP_RETURN" badge={tabCounts.AFTER_SHIP_RETURN} badgeTone="info">
            发货后退换
          </TabsTrigger>
          <TabsTrigger value="COMPENSATE_RESHIP" badge={tabCounts.COMPENSATE_RESHIP} badgeTone="special">
            额外直赔与补寄
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* ProTable 台账 */}
      <ProTable
        tableId="orders-aftersales-list"
        data={filteredData}
        columns={columns}
        getRowId={(r) => r.id}
        statusTabs={statusTabs}
        activeStatusTab={statusFilter}
        onStatusTabChange={setStatusFilter}
        searchPlaceholder="搜索售后单号、RMA、原销售单号、退货运单、SKU或SN码..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
          setStatusFilter('ALL');
        }}
        pinnedLeft={['afterSalesNo']}
        pinnedRight={['actions']}
        csvFileName="qiangsheng_aftersales"
        onRowClick={(row) =>
          pushDrawer({
            docType: 'AFTER_SALES',
            docId: row.id,
            docNo: row.afterSalesNo,
            label: '售后申请单',
          })
        }
      />

      {/* 新建售后 / 补寄 / 直赔弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>新建售后申请 / 补寄 / 直赔单</DialogTitle>
            <DialogDescription>
              自动带出原单赠品与组合礼盒整数分摊价；补寄金额超原单实付额时引擎强制拦截。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {createErrorBanner && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <XCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">引擎校验拦截</div>
                  <div className="mt-0.5">{createErrorBanner}</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">选择原销售订单</label>
                <Select
                  value={selectedOrderId}
                  onValueChange={(val) => syncOrderLinesForCreate(val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="请选择原销售订单" />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleOrders.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        <span className="font-mono text-xs tabular-nums">{o.orderNo}</span>
                        <span className="ml-2 text-xs text-slate-500">
                          {formatCents(o.paidAmountCents)} · {o.status}
                          {o.items.some((i) => i.isFromBundle) ? ' · 含礼盒' : ''}
                          {o.items.some((i) => i.isGift) ? ' · 含赠品' : ''}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">售后业务类型</label>
                <Select value={asType} onValueChange={(v) => handleTypeChange(v as AfterSalesType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="REFUND_ONLY">仅退款（自动分流秒撤/WMS拦截/快递追回）</SelectItem>
                    <SelectItem value="RETURN_REFUND">退货退款（分配退货仓 + SN质检防调包）</SelectItem>
                    <SelectItem value="EXCHANGE">换货（良品入库自动生成换出销售单）</SelectItem>
                    <SelectItem value="RESHIP">售后补寄（强校验累计补寄额 ≤ 原单实付额）</SelectItem>
                    <SelectItem value="COMPENSATE">额外直赔（生成财务应退结算单）</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* 原单实付概况与发货态提示 */}
            {selectedOrder && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-500">
                    店铺：<strong className="text-slate-800">{shopMap.get(selectedOrder.shopId)?.name}</strong>
                  </span>
                  <span className="text-slate-500">
                    原单状态：<strong className="font-mono text-slate-800">{selectedOrder.status}</strong>
                  </span>
                  <span className="text-slate-500">
                    履约态：
                    <strong className="font-mono text-slate-800">
                      {selectedOrderActiveFo
                        ? `${selectedOrderActiveFo.fulfillmentNo} (${selectedOrderActiveFo.status})`
                        : '未生成发货单'}
                    </strong>
                  </span>
                </div>
                <div className="font-semibold tabular-nums text-[#1664FF]">
                  原单实付：{formatCents(selectedOrder.paidAmountCents)}
                </div>
              </div>
            )}

            {/* 补寄金额守卫实时提示 */}
            {asType === 'RESHIP' && selectedOrder && (
              <div
                className={
                  reshipWouldExceed
                    ? 'flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50/80 px-3.5 py-2.5 text-xs text-rose-800'
                    : 'flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900'
                }
              >
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-0.5">
                  <div className="font-semibold">
                    {reshipWouldExceed
                      ? '补寄金额超原单实付额！提交时将触发引擎 RESHIP_AMOUNT_EXCEEDED 强拦截'
                      : '补寄金额额度守卫（实时核算）'}
                  </div>
                  <div className="tabular-nums">
                    历史已补寄：{formatCents(cumulativeReshipCents)} + 本次补寄：
                    {formatCents(currentRefundCents)} ={' '}
                    <strong>{formatCents(cumulativeReshipCents + currentRefundCents)}</strong> /
                    上限（原单实付）<strong>{formatCents(selectedOrder.paidAmountCents)}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* 原单商品明细（自动带出赠品与组合礼盒分摊价） */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  原单商品与赠品明细（组合礼盒已按标准价占比整数分摊）
                </label>
                <span className="text-[11px] text-slate-400">
                  勾选涉及售后的商品行并调整件数
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                      <th className="w-9 px-2.5 py-2 text-center">选</th>
                      <th className="px-2.5 py-2">物料编码 / 名称</th>
                      <th className="px-2.5 py-2">商品属性</th>
                      <th className="px-2.5 py-2 text-right">分摊净价</th>
                      <th className="px-2.5 py-2 text-right">售后件数</th>
                      <th className="px-2.5 py-2">原发货SN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftLines.map((line) => (
                      <tr key={line.lineId} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-2 text-center">
                          <Checkbox
                            checked={line.selected}
                            onCheckedChange={(c) => handleToggleDraftLine(line.lineId, Boolean(c))}
                          />
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-medium text-slate-800">
                            {line.baseMaterialCode}
                          </div>
                          <div className="text-[11px] text-slate-500">{line.materialName}</div>
                        </td>
                        <td className="px-2.5 py-2">
                          {line.isGift ? (
                            <StatusPill tone="warning" size="sm">
                              GWP赠品
                            </StatusPill>
                          ) : line.isFromBundle ? (
                            <StatusPill tone="special" size="sm">
                              礼盒 {line.bundleParentSkuCode}
                            </StatusPill>
                          ) : (
                            <StatusPill tone="neutral" size="sm">
                              常规主品
                            </StatusPill>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-medium tabular-nums text-slate-800">
                          {formatCents(line.apportionedAmountCents)}
                        </td>
                        <td className="px-2.5 py-2 text-right">
                          <Input
                            type="number"
                            min={1}
                            max={asType === 'RESHIP' ? 99 : line.maxQty}
                            inputSize="sm"
                            value={line.qty}
                            onChange={(e) =>
                              handleChangeDraftQty(line.lineId, Number(e.target.value))
                            }
                            className="ml-auto w-16 text-right tabular-nums"
                          />
                        </td>
                        <td className="px-2.5 py-2 font-mono text-[11px] tabular-nums text-slate-500">
                          {line.expectedSn ?? '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">售后原因字典</label>
                <Select
                  value={reasonCode}
                  onValueChange={(code) => {
                    setReasonCode(code);
                    const found = afterSalesReasons.find((r) => r.code === code);
                    if (found) setReasonText(found.label);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {afterSalesReasons.map((r) => (
                      <SelectItem key={r.id} value={r.code}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  {asType === 'RESHIP' ? '补寄货值 / 核算金额 (元)' : '申请退款 / 直赔金额 (元)'}
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={refundYuanInput}
                  onChange={(e) => {
                    setRefundYuanInput(e.target.value);
                    setCreateErrorBanner(null);
                  }}
                  className="tabular-nums font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">原因详细说明</label>
                <Input
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  placeholder="填写详细售后诉求说明"
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant={reshipWouldExceed ? 'danger' : 'primary'}
              size="sm"
              onClick={handleSubmitCreate}
            >
              {reshipWouldExceed ? '尝试提交（触发引擎超额拦截）' : '确认创建售后单'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 审核同意弹窗（展示发货态自动分流预览） */}
      <Dialog open={Boolean(approveTarget)} onOpenChange={(o) => !o && setApproveTarget(null)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>审核同意售后单 · {approveTarget?.afterSalesNo}</DialogTitle>
            <DialogDescription>
              引擎将依据原单发货态与履约进度自动触发秒撤释库、WMS拦截、快递追回或分配退货仓。
            </DialogDescription>
          </DialogHeader>
          {approveTarget && (
            <DialogBody className="space-y-3.5">
              {(() => {
                const branch = getApproveBranchPreview(approveTarget);
                const bg =
                  branch.tone === 'danger'
                    ? 'border-rose-200 bg-rose-50/75 text-rose-900'
                    : branch.tone === 'warning'
                      ? 'border-amber-200 bg-amber-50/75 text-amber-900'
                      : branch.tone === 'success'
                        ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
                        : 'border-sky-200 bg-sky-50/75 text-sky-900';
                return (
                  <div className={`rounded-lg border px-3.5 py-2.5 text-xs ${bg}`}>
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Truck className="size-3.5" />
                      <span>引擎自动分流路径：{branch.label}</span>
                    </div>
                    <p className="mt-1 opacity-90">{branch.desc}</p>
                  </div>
                );
              })()}

              {(approveTarget.type === 'RETURN_REFUND' || approveTarget.type === 'EXCHANGE') &&
                approveTarget.status !== 'QC_PASSED_DEFECTIVE' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">
                      分配退货收货仓（支持原发仓或指定中心仓）
                    </label>
                    <Select value={approveWarehouseId} onValueChange={setApproveWarehouseId}>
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
                  </div>
                )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">客服审核意见</label>
                <Textarea
                  rows={2}
                  value={approveComment}
                  onChange={(e) => setApproveComment(e.target.value)}
                />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setApproveTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmApprove}>
              <PackageCheck className="size-3.5" />
              确认同意并执行引擎分流
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 审核驳回弹窗 */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>驳回售后申请 · {rejectTarget?.afterSalesNo}</DialogTitle>
            <DialogDescription>驳回后该售后单将置为 AUDIT_REJECTED 关闭态。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label className="text-xs font-medium text-slate-700">驳回原因说明</label>
            <Textarea
              rows={3}
              value={rejectComment}
              onChange={(e) => setRejectComment(e.target.value)}
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmReject}>
              确认驳回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 登记买家退货运单收货弹窗 */}
      <Dialog open={Boolean(waybillTarget)} onOpenChange={(o) => !o && setWaybillTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>登记退货运单并扫码收货</DialogTitle>
            <DialogDescription>
              为售后单 {waybillTarget?.afterSalesNo} 登记退货运单号后，单据将进入 PENDING_QC 待逐单质检池。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label className="text-xs font-medium text-slate-700">退货快递运单号</label>
            <Input
              value={returnWaybillNo}
              onChange={(e) => setReturnWaybillNo(e.target.value)}
              className="font-mono tabular-nums"
              placeholder="输入或扫码录入退货运单号"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setWaybillTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmWaybill}>
              确认收货入待质检池
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
