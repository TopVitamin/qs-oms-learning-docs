import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  Radar,
  RefreshCw,
  ShieldAlert,
  Wrench,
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
import {
  formatCents,
  formatDateTime,
  formatWeightGrams,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  LogisticsPackage,
  RecallOrder,
} from '@/types';
import {
  commitReverseMetadataPatch,
  PACKAGE_STATUS_META,
  RECALL_INITIATOR_LABELS,
  RECALL_STATUS_META,
  useReverseDispatch,
} from './shared';

/** 统一拦截与追回记录视图行（涵盖 RecallOrder 及已推仓WMS截停成功的仅退款记录） */
interface InterceptRow {
  id: string;
  docType: 'RECALL' | 'AFTER_SALES';
  docId: string;
  docNo: string;
  afterSalesId: string;
  afterSalesNo: string;
  orderId: string;
  orderNo: string;
  fulfillmentId: string;
  fulfillmentNo: string;
  waybillNo: string;
  carrierCode: string;
  initiatorLabel: string;
  status: RecallOrder['status'];
  latestDetail: string;
  requestedAt: string;
  recall?: RecallOrder;
}

export function InterceptTrackingPage() {
  const recallOrders = useOmsStore((s) => s.orders.recallOrders);
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const packages = useOmsStore((s) => s.orders.packages);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const carriers = useOmsStore((s) => s.master.carriers);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const { runAction, pushToast } = useReverseDispatch();

  const [activeTab, setActiveTab] = useState<'INTERCEPT' | 'PACKAGES' | 'TRACES'>('INTERCEPT');
  const [interceptSearch, setInterceptSearch] = useState('');
  const [interceptFilters, setInterceptFilters] = useState<Record<string, unknown>>({});

  const [pkgSearch, setPkgSearch] = useState('');
  const [pkgFilters, setPkgFilters] = useState<Record<string, unknown>>({});

  // Tab3 轨迹与超时预警选中项
  const [traceFilter, setTraceFilter] = useState<'ALL' | 'ALERT' | 'RECALL' | 'SIGNED'>('ALL');
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');

  // 发起WMS拦截/追回演练弹窗
  const [triggerOpen, setTriggerOpen] = useState(false);
  const [triggerMode, setTriggerMode] = useState<'WMS_INTERCEPT_SUCCESS' | 'SHIPPED_RECALL'>(
    'WMS_INTERCEPT_SUCCESS',
  );
  const [triggerOrderNo, setTriggerOrderNo] = useState<string>('AUTO');

  // 处理问题件弹窗
  const [issuePkgTarget, setIssuePkgTarget] = useState<LogisticsPackage | null>(null);
  const [issueActionType, setIssueActionType] = useState<'RESOLVE_ALERT' | 'MARK_EXCEPTION'>(
    'RESOLVE_ALERT',
  );
  const [issueNote, setIssueNote] = useState('已联系承运商网点核实并催派，解除超时预警');

  const carrierMap = useMemo(() => new Map(carriers.map((c) => [c.code, c])), [carriers]);
  const foMap = useMemo(() => new Map(fulfillments.map((f) => [f.id, f])), [fulfillments]);
  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const whMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );

  // 可触发WMS拦截（未出库在仓）与可触发快递追回（已出库）的候选发货单
  const wmsInterceptCandidates = useMemo(
    () =>
      fulfillments.filter(
        (f) =>
          f.fulfillmentNodeType === 'WAREHOUSE' &&
          ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED'].includes(f.status),
      ),
    [fulfillments],
  );
  const shippedRecallCandidates = useMemo(
    () =>
      fulfillments.filter(
        (f) => f.fulfillmentNodeType === 'WAREHOUSE' && f.status === 'SHIPPED',
      ),
    [fulfillments],
  );

  // 合并展示全部拦截与追回记录（含 RecallOrder + WMS截停成功的 REFUND_ONLY 售后记录）
  const unifiedInterceptRows = useMemo<InterceptRow[]>(() => {
    const recallAsIds = new Set(recallOrders.map((r) => r.afterSalesId));
    const rows: InterceptRow[] = recallOrders.map((rc) => ({
      id: rc.id,
      docType: 'RECALL',
      docId: rc.id,
      docNo: rc.recallNo,
      afterSalesId: rc.afterSalesId,
      afterSalesNo: rc.afterSalesNo,
      orderId: rc.orderId,
      orderNo: rc.orderNo,
      fulfillmentId: rc.fulfillmentId,
      fulfillmentNo: rc.fulfillmentNo,
      waybillNo: rc.waybillNo,
      carrierCode: rc.carrierCode,
      initiatorLabel: RECALL_INITIATOR_LABELS[rc.initiator],
      status: rc.status,
      latestDetail: rc.timeline[rc.timeline.length - 1]?.detail ?? '追回处理中',
      requestedAt: rc.requestedAt,
      recall: rc,
    }));

    // 补充通过 WMS 截停撤单成功（无 RecallOrder）的仅退款单，清晰呈现「WMS截停成功」态
    for (const asItem of afterSales) {
      if (asItem.type !== 'REFUND_ONLY' || recallAsIds.has(asItem.id)) continue;
      const fo = asItem.targetFulfillmentId ? foMap.get(asItem.targetFulfillmentId) : undefined;
      if (asItem.status === 'INTERCEPTING') {
        rows.push({
          id: `as-int-${asItem.id}`,
          docType: 'AFTER_SALES',
          docId: asItem.id,
          docNo: asItem.afterSalesNo,
          afterSalesId: asItem.id,
          afterSalesNo: asItem.afterSalesNo,
          orderId: asItem.orderId,
          orderNo: asItem.orderNo,
          fulfillmentId: fo?.id ?? '',
          fulfillmentNo: fo?.fulfillmentNo ?? '-',
          waybillNo: fo?.waybillNo ?? '-',
          carrierCode: fo?.carrierCode ?? '-',
          initiatorLabel: '买家仅退款触发',
          status: 'INTERCEPTING',
          latestDetail: asItem.reasonText,
          requestedAt: asItem.createdAt,
        });
      } else if (asItem.status === 'COMPLETED' && fo?.status === 'CANCELLED') {
        rows.push({
          id: `as-ok-${asItem.id}`,
          docType: 'AFTER_SALES',
          docId: asItem.id,
          docNo: asItem.afterSalesNo,
          afterSalesId: asItem.id,
          afterSalesNo: asItem.afterSalesNo,
          orderId: asItem.orderId,
          orderNo: asItem.orderNo,
          fulfillmentId: fo.id,
          fulfillmentNo: fo.fulfillmentNo,
          waybillNo: fo.waybillNo ?? '未揽收',
          carrierCode: fo.carrierCode,
          initiatorLabel: '买家仅退款触发',
          status: 'INTERCEPT_SUCCESS',
          latestDetail: 'WMS拦截撤单成功，已全额释放逻辑仓预占并原路退款',
          requestedAt: asItem.createdAt,
        });
      }
    }

    return rows.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  }, [recallOrders, afterSales, foMap]);

  // 自动选中第一条有预警或第一条包裹
  useEffect(() => {
    if (selectedPkgId && packages.some((p) => p.id === selectedPkgId)) return;
    const alertPkg =
      packages.find((p) => p.hasTimeoutAlert || p.status === 'RECALL_RETURNING' || p.status === 'EXCEPTION') ??
      packages[0];
    if (alertPkg) setSelectedPkgId(alertPkg.id);
  }, [packages, selectedPkgId]);

  const kpi = useMemo(() => {
    const activeIntercepts = unifiedInterceptRows.filter((r) =>
      ['INTERCEPTING', 'RECALL_IN_TRANSIT', 'RECALLED_AT_WAREHOUSE'].includes(r.status),
    ).length;
    const completedIntercepts = unifiedInterceptRows.filter((r) =>
      ['INTERCEPT_SUCCESS', 'QC_RESTOCKED'].includes(r.status),
    ).length;
    const inTransitPkgs = packages.filter((p) =>
      ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'RECALL_RETURNING'].includes(p.status),
    ).length;
    const alertPkgs = packages.filter(
      (p) => p.hasTimeoutAlert || p.status === 'EXCEPTION' || p.status === 'RECALL_RETURNING',
    ).length;
    return { activeIntercepts, completedIntercepts, inTransitPkgs, alertPkgs };
  }, [unifiedInterceptRows, packages]);

  const handleRunTrigger = () => {
    const res = runAction(
      {
        type: 'SIMULATE_REFUND_INTERCEPT',
        orderNo: triggerOrderNo === 'AUTO' ? undefined : triggerOrderNo,
        mode: triggerMode,
        operator: '逆向拦截专员',
      },
      {
        successTitle:
          triggerMode === 'WMS_INTERCEPT_SUCCESS'
            ? 'WMS拦截撤单成功'
            : '已出库拦截失败 → 已建追回单',
      },
    );
    if (res.ok) {
      setTriggerOpen(false);
    }
  };

  // Tab3 刷新物流轨迹（仿真追加一条最新物流节点）
  const handleRefreshTraces = (pkg: LogisticsPackage) => {
    const ord = orderMap.get(pkg.orderId);
    const out = commitReverseMetadataPatch(
      (draft) => {
        const target = draft.orders.packages.find((p) => p.id === pkg.id);
        if (!target) return { ok: false, message: '未找到物流包裹' };
        const ts = new Date().toISOString();
        const nextDesc =
          target.status === 'RECALL_RETURNING'
            ? `快递退回干线已到达华南/华东枢纽分拨中心，预计今日送达强盛原发货仓`
            : target.status === 'SIGNED'
              ? `承运商确认电子签收底单已归档，无异常签收争议`
              : `最新扫描：快件已到达 ${ord?.receiverCity ?? '目的城市'} 派送营业部，正在安排快递员派送`;
        target.traces.push({
          time: ts,
          location:
            target.status === 'RECALL_RETURNING'
              ? '强盛干线退回枢纽'
              : `${ord?.receiverProvince ?? ''}${ord?.receiverCity ?? '派送网点'}`,
          description: nextDesc,
        });
        target.lastUpdateAt = ts;
        if (target.status === 'IN_TRANSIT') {
          target.status = 'OUT_FOR_DELIVERY';
        }
        return {
          ok: true,
          message: `已同步承运商 ${target.carrierCode} 最新轨迹（运单 ${target.waybillNo}）`,
          auditSummary: `刷新物流包裹 ${target.waybillNo} 轨迹节点`,
          refDoc: {
            docType: 'PACKAGE',
            docId: target.id,
            docNo: target.waybillNo,
            label: '物流包裹',
          },
        };
      },
      '物流监控专员',
    );
    pushToast({
      tone: out.ok ? 'success' : 'error',
      title: out.ok ? '物流轨迹已刷新' : '刷新失败',
      description: out.message,
    });
  };

  // Tab3 处理问题件 / 解除超时预警
  const handleConfirmIssueAction = () => {
    if (!issuePkgTarget) return;
    const out = commitReverseMetadataPatch(
      (draft) => {
        const target = draft.orders.packages.find((p) => p.id === issuePkgTarget.id);
        if (!target) return { ok: false, message: '未找到包裹' };
        const ts = new Date().toISOString();
        if (issueActionType === 'RESOLVE_ALERT') {
          target.hasTimeoutAlert = false;
          if (target.status === 'EXCEPTION') {
            target.status = 'IN_TRANSIT';
          }
          target.traces.push({
            time: ts,
            location: 'OMS物流异常处理台',
            description: `【问题件已跟进处理】${issueNote.trim() || '已联系承运商核实催派'}`,
          });
        } else {
          target.hasTimeoutAlert = true;
          target.status = 'EXCEPTION';
          target.traces.push({
            time: ts,
            location: 'OMS物流异常处理台',
            description: `【登记物流异常问题件】${issueNote.trim() || '超时停滞待核查'}`,
          });
        }
        target.lastUpdateAt = ts;
        return {
          ok: true,
          message:
            issueActionType === 'RESOLVE_ALERT'
              ? `包裹 ${target.waybillNo} 超时/异常预警已处理解除`
              : `包裹 ${target.waybillNo} 已标记为物流异常问题件`,
          auditSummary: `处理物流包裹 ${target.waybillNo}：${issueNote.trim()}`,
          refDoc: {
            docType: 'PACKAGE',
            docId: target.id,
            docNo: target.waybillNo,
            label: '物流包裹',
          },
        };
      },
      '物流监控专员',
    );
    pushToast({
      tone: out.ok ? 'success' : 'error',
      title: out.ok ? '问题件处理已留痕' : '处理失败',
      description: out.message,
    });
    if (out.ok) setIssuePkgTarget(null);
  };

  // Tab1 拦截与追回筛选与列定义
  const interceptFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'status',
        label: '拦截状态',
        type: 'select',
        options: Object.entries(RECALL_STATUS_META).map(([value, m]) => ({
          label: m.label,
          value,
        })),
      },
      {
        key: 'carrierCode',
        label: '承运商',
        type: 'select',
        options: carriers.map((c) => ({ label: c.name, value: c.code })),
      },
    ],
    [carriers],
  );

  const filteredInterceptRows = useMemo(() => {
    const q = interceptSearch.trim().toLowerCase();
    const st = interceptFilters.status as string | undefined;
    const car = interceptFilters.carrierCode as string | undefined;
    return unifiedInterceptRows.filter((r) => {
      if (st && r.status !== st) return false;
      if (car && r.carrierCode !== car) return false;
      if (q) {
        const hay = `${r.docNo} ${r.afterSalesNo} ${r.orderNo} ${r.fulfillmentNo} ${r.waybillNo} ${r.latestDetail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedInterceptRows, interceptSearch, interceptFilters]);

  const interceptColumns = useMemo<ColumnDef<InterceptRow>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '追回 / 拦截单号',
        size: 184,
        meta: { mono: true, headerLabel: '拦截追回单号' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={r.docNo} docType={r.docType} docId={r.docId} />
              {r.docType === 'RECALL' && (
                <div>
                  <DocLink
                    docNo={r.afterSalesNo}
                    docType="AFTER_SALES"
                    docId={r.afterSalesId}
                    size="xs"
                  />
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'orderNo',
        header: '关联订单 / 履约单',
        size: 178,
        meta: {
          mono: true,
          headerLabel: '关联单据',
          csvFormatter: (r: InterceptRow) => `${r.orderNo} / ${r.fulfillmentNo}`,
        },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5">
              <div>
                <DocLink docNo={r.orderNo} docType="SALES_ORDER" docId={r.orderId} />
              </div>
              {r.fulfillmentId && (
                <div>
                  <DocLink
                    docNo={r.fulfillmentNo}
                    docType="FULFILLMENT"
                    docId={r.fulfillmentId}
                    size="xs"
                  />
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'waybillNo',
        header: '承运商与运单号',
        size: 170,
        meta: { mono: true, headerLabel: '运单号', csvFormatter: (r: InterceptRow) => r.waybillNo },
        cell: ({ row }) => {
          const r = row.original;
          const pkg = packages.find((p) => p.waybillNo === r.waybillNo);
          return (
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-700">
                {carrierMap.get(r.carrierCode)?.name ?? r.carrierCode}
              </div>
              {pkg ? (
                <DocLink docNo={pkg.waybillNo} docType="PACKAGE" docId={pkg.id} size="xs" />
              ) : (
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {r.waybillNo}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'initiatorLabel',
        accessorKey: 'initiatorLabel',
        header: '拦截发起方',
        size: 132,
        meta: { headerLabel: '发起方' },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '拦截与追回状态',
        size: 158,
        meta: {
          headerLabel: '拦截状态',
          csvFormatter: (r: InterceptRow) => RECALL_STATUS_META[r.status]?.label ?? r.status,
        },
        cell: ({ row }) => {
          const m = RECALL_STATUS_META[row.original.status];
          return (
            <StatusPill
              tone={m.tone}
              dot
              pulse={
                row.original.status === 'RECALL_IN_TRANSIT' ||
                row.original.status === 'INTERCEPTING'
              }
            >
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'latestDetail',
        accessorKey: 'latestDetail',
        header: '最新拦截指令与回执',
        size: 250,
        meta: { headerLabel: '最新回执' },
        cell: ({ row }) => (
          <div className="line-clamp-2 text-xs text-slate-600">{row.original.latestDetail}</div>
        ),
      },
      {
        id: 'requestedAt',
        accessorKey: 'requestedAt',
        header: '发起时间',
        size: 142,
        meta: { mono: true, headerLabel: '发起时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.requestedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '闭环操作',
        size: 196,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const r = row.original;
          const canRestock =
            Boolean(r.recall) &&
            ['INTERCEPTING', 'RECALL_IN_TRANSIT', 'RECALLED_AT_WAREHOUSE'].includes(r.status);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'restock',
                  label: '截回入库质检',
                  tone: 'primary',
                  hidden: !(canRestock && r.recall),
                  onClick: () =>
                    r.recall &&
                    runAction(
                      {
                        type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK',
                        recallId: r.recall.id,
                        operator: '中心仓退货组',
                      },
                      { successTitle: '追回包裹已截回入库并放行退款' },
                    ),
                },
                {
                  key: 'timeline',
                  label: '时间轴',
                  onClick: () =>
                    pushDrawer({
                      docType: r.docType,
                      docId: r.docId,
                      docNo: r.docNo,
                      label: r.docType === 'RECALL' ? '包裹追回单' : '售后拦截单',
                    }),
                },
              ]}
            />
          );
        },
      },
    ],
    [packages, carrierMap, runAction, pushDrawer],
  );

  // Tab2 包裹明细表
  const pkgFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'carrierCode',
        label: '承运商',
        type: 'select',
        options: carriers.map((c) => ({ label: c.name, value: c.code })),
      },
      {
        key: 'status',
        label: '包裹状态',
        type: 'select',
        options: Object.entries(PACKAGE_STATUS_META).map(([value, m]) => ({
          label: m.label,
          value,
        })),
      },
    ],
    [carriers],
  );

  const filteredPackages = useMemo(() => {
    const q = pkgSearch.trim().toLowerCase();
    const car = pkgFilters.carrierCode as string | undefined;
    const st = pkgFilters.status as string | undefined;
    return packages.filter((p) => {
      if (car && p.carrierCode !== car) return false;
      if (st && p.status !== st) return false;
      if (q) {
        const fo = foMap.get(p.fulfillmentId);
        const sns = fo ? fo.items.flatMap((i) => i.assignedSns).join(' ') : '';
        const hay = `${p.waybillNo} ${p.orderNo} ${p.fulfillmentNo} ${p.carrierCode} ${sns}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [packages, pkgSearch, pkgFilters, foMap]);

  const packageColumns = useMemo<ColumnDef<LogisticsPackage>[]>(
    () => [
      {
        id: 'waybillNo',
        accessorKey: 'waybillNo',
        header: '运单号',
        size: 168,
        meta: { mono: true, headerLabel: '运单号' },
        cell: ({ row }) => (
          <DocLink docNo={row.original.waybillNo} docType="PACKAGE" docId={row.original.id} />
        ),
      },
      {
        id: 'carrierCode',
        accessorKey: 'carrierCode',
        header: '承运商 / 发货仓',
        size: 168,
        meta: { headerLabel: '承运商' },
        cell: ({ row }) => {
          const fo = foMap.get(row.original.fulfillmentId);
          const wh = fo ? whMap.get(fo.physicalWarehouseId) : undefined;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {carrierMap.get(row.original.carrierCode)?.name ?? row.original.carrierCode}
              </div>
              <div className="text-[11px] text-slate-400">
                {wh?.name ?? fo?.physicalWarehouseId ?? '-'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'docs',
        header: '关联订单 / 发货单',
        size: 175,
        meta: {
          mono: true,
          headerLabel: '关联单号',
          csvFormatter: (p: LogisticsPackage) => `${p.orderNo} / ${p.fulfillmentNo}`,
        },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div>
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
              />
            </div>
            <div>
              <DocLink
                docNo={row.original.fulfillmentNo}
                docType="FULFILLMENT"
                docId={row.original.fulfillmentId}
                size="xs"
              />
            </div>
          </div>
        ),
      },
      {
        id: 'snList',
        header: '包裹内商品与 SN 唯一码清单',
        size: 245,
        enableSorting: false,
        meta: {
          headerLabel: 'SN清单',
          csvFormatter: (p: LogisticsPackage) => {
            const fo = foMap.get(p.fulfillmentId);
            if (!fo) return '-';
            return fo.items
              .map((i) => `${i.baseMaterialCode}×${i.qty}(${i.assignedSns.join(',') || '无SN'})`)
              .join('; ');
          },
        },
        cell: ({ row }) => {
          const fo = foMap.get(row.original.fulfillmentId);
          if (!fo) return <span className="text-xs text-slate-400">-</span>;
          const allSns = fo.items.flatMap((i) => i.assignedSns);
          return (
            <div className="space-y-1">
              <div className="text-xs text-slate-700">
                {fo.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('、')}
              </div>
              {allSns.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {allSns.map((sn) => (
                    <DocLink key={sn} docNo={sn} docType="SN_ITEM" docId={sn} size="xs" />
                  ))}
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">非SN配件包裹</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'weightAndFreight',
        header: '实重 / 预估运费',
        size: 132,
        meta: {
          numeric: true,
          headerLabel: '重量与运费',
          csvFormatter: (p: LogisticsPackage) =>
            `${formatWeightGrams(p.actualWeightGrams ?? 0)} / ${formatCents(p.estimatedFreightCents)}`,
        },
        cell: ({ row }) => (
          <div className="text-right tabular-nums text-xs">
            <div className="font-medium text-slate-800">
              {formatWeightGrams(row.original.actualWeightGrams ?? 0)}
            </div>
            <div className="text-[11px] text-slate-400">
              {formatCents(row.original.estimatedFreightCents)}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '物流状态',
        size: 140,
        meta: { headerLabel: '包裹状态' },
        cell: ({ row }) => {
          const p = row.original;
          const m = PACKAGE_STATUS_META[p.status];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusPill tone={m.tone} dot pulse={p.status === 'RECALL_RETURNING' || p.status === 'EXCEPTION'}>
                {m.label}
              </StatusPill>
              {p.hasTimeoutAlert && (
                <StatusPill tone="danger" size="sm">
                  超时无更新预警
                </StatusPill>
              )}
            </div>
          );
        },
      },
      {
        id: 'lastUpdateAt',
        accessorKey: 'lastUpdateAt',
        header: '最新节点时间',
        size: 142,
        meta: { mono: true, headerLabel: '最新更新时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.lastUpdateAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 155,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const p = row.original;
          const ord = orderMap.get(p.orderId);
          const showConfirm =
            p.status !== 'SIGNED' &&
            p.status !== 'RECALLED' &&
            p.status !== 'RECALL_RETURNING' &&
            ord?.status === 'SHIPPED';
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'confirm',
                  label: '确认签收',
                  tone: 'primary',
                  hidden: !showConfirm,
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_CONFIRM_RECEIPT',
                        orderId: p.orderId,
                        operator: '签收同步服务',
                      },
                      { successTitle: '包裹已确认签收' },
                    ),
                },
                {
                  key: 'trace',
                  label: '查轨迹',
                  onClick: () => {
                    setSelectedPkgId(p.id);
                    setActiveTab('TRACES');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [foMap, whMap, carrierMap, orderMap, runAction],
  );

  // Tab3 筛选后的包裹列表
  const tracePackages = useMemo(() => {
    if (traceFilter === 'ALERT') {
      return packages.filter((p) => p.hasTimeoutAlert || p.status === 'EXCEPTION');
    }
    if (traceFilter === 'RECALL') {
      return packages.filter((p) => p.status === 'RECALL_RETURNING' || p.status === 'RECALLED');
    }
    if (traceFilter === 'SIGNED') {
      return packages.filter((p) => p.status === 'SIGNED');
    }
    return packages;
  }, [packages, traceFilter]);

  const activeTracePkg = useMemo(
    () => packages.find((p) => p.id === selectedPkgId) ?? tracePackages[0],
    [packages, selectedPkgId, tracePackages],
  );

  const activeTraceRecall = useMemo(
    () =>
      activeTracePkg
        ? recallOrders.find((r) => r.fulfillmentId === activeTracePkg.fulfillmentId)
        : undefined,
    [activeTracePkg, recallOrders],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="仅退款拦截与物流轨迹"
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setTriggerMode('WMS_INTERCEPT_SUCCESS');
              setTriggerOrderNo('AUTO');
              setTriggerOpen(true);
            }}
          >
            <Radar className="size-3.5" />
            发起WMS拦截 / 追回演练
          </Button>
        }
      />

      {/* 3 Tab */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'INTERCEPT' | 'PACKAGES' | 'TRACES')}
      >
        <TabsList variant="underline">
          <TabsTrigger
            value="INTERCEPT"
            badge={unifiedInterceptRows.length}
            badgeTone={kpi.activeIntercepts > 0 ? 'danger' : 'neutral'}
            icon={<Radar />}
          >
            仅退款拦截与包裹追回 (RC-*)
          </TabsTrigger>
          <TabsTrigger value="PACKAGES" badge={packages.length} icon={<Package />}>
            物流包裹明细（含SN清单）
          </TabsTrigger>
          <TabsTrigger
            value="TRACES"
            badge={kpi.alertPkgs}
            badgeTone={kpi.alertPkgs > 0 ? 'warning' : 'neutral'}
            icon={<Clock />}
          >
            物流轨迹与超时预警
          </TabsTrigger>
        </TabsList>

        {/* Tab1: 仅退款拦截与包裹追回 */}
        <TabsContent value="INTERCEPT" className="space-y-3.5">
          {/* 快捷一键触发WMS拦截/快递追回操作条 */}
          <Card padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 shrink-0">
                  <ShieldAlert className="size-4" />
                </span>
                <div>
                  <div className="font-semibold text-slate-800">
                    实时双分支拦截演练入口（当前可WMS拦截 {wmsInterceptCandidates.length} 单 / 可快递追回 {shippedRecallCandidates.length} 单）
                  </div>
                  <div className="text-slate-500">
                    在仓未出库单触发 WMS 拦截秒撤释放预占；已称重出库单自动阻断退款并生成包裹追回单 (RC-*)
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    runAction(
                      {
                        type: 'SIMULATE_REFUND_INTERCEPT',
                        mode: 'WMS_INTERCEPT_SUCCESS',
                        operator: '拦截控制台',
                      },
                      { successTitle: '一键WMS拦截撤单成功' },
                    )
                  }
                >
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  一键触发WMS拦截撤单
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    runAction(
                      {
                        type: 'SIMULATE_REFUND_INTERCEPT',
                        mode: 'SHIPPED_RECALL',
                        operator: '拦截控制台',
                      },
                      { successTitle: '已出库阻断退款 → 自动建追回单' },
                    )
                  }
                >
                  <Radar className="size-3.5" />
                  一键演练已出库转快递追回
                </Button>
              </div>
            </div>
          </Card>

          <ProTable
            tableId="orders-intercept-recalls"
            data={filteredInterceptRows}
            columns={interceptColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索追回单号(RC-*)、售后单号、订单号、运单号..."
            searchValue={interceptSearch}
            onSearchChange={setInterceptSearch}
            filterFields={interceptFilterFields}
            filterValues={interceptFilters}
            onFilterChange={setInterceptFilters}
            onResetFilters={() => {
              setInterceptSearch('');
              setInterceptFilters({});
            }}
            pinnedLeft={['docNo']}
            pinnedRight={['actions']}
            csvFileName="qiangsheng_intercept_recalls"
            onRowClick={(r) =>
              pushDrawer({
                docType: r.docType,
                docId: r.docId,
                docNo: r.docNo,
                label: r.docType === 'RECALL' ? '包裹追回单' : '售后拦截单',
              })
            }
          />
        </TabsContent>

        {/* Tab2: 物流包裹明细含SN清单 */}
        <TabsContent value="PACKAGES">
          <ProTable
            tableId="orders-logistics-packages"
            data={filteredPackages}
            columns={packageColumns}
            getRowId={(p) => p.id}
            searchPlaceholder="搜索运单号、订单号、发货单号或包裹内SN唯一码..."
            searchValue={pkgSearch}
            onSearchChange={setPkgSearch}
            filterFields={pkgFilterFields}
            filterValues={pkgFilters}
            onFilterChange={setPkgFilters}
            onResetFilters={() => {
              setPkgSearch('');
              setPkgFilters({});
            }}
            pinnedLeft={['waybillNo']}
            pinnedRight={['actions']}
            csvFileName="qiangsheng_logistics_packages"
            onRowClick={(p) =>
              pushDrawer({
                docType: 'PACKAGE',
                docId: p.id,
                docNo: p.waybillNo,
                label: '物流包裹详情',
              })
            }
          />
        </TabsContent>

        {/* Tab3: 物流轨迹与超时无更新预警 */}
        <TabsContent value="TRACES" className="space-y-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: `全部包裹 (${packages.length})` },
                {
                  key: 'ALERT',
                  label: `超时无更新 / 异常件 (${packages.filter((p) => p.hasTimeoutAlert || p.status === 'EXCEPTION').length})`,
                },
                {
                  key: 'RECALL',
                  label: `拦截退回中 (${packages.filter((p) => p.status === 'RECALL_RETURNING' || p.status === 'RECALLED').length})`,
                },
                {
                  key: 'SIGNED',
                  label: `已签收 (${packages.filter((p) => p.status === 'SIGNED').length})`,
                },
              ] as const
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setTraceFilter(pill.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  traceFilter === pill.key
                    ? 'bg-[#1664FF] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧包裹列表 */}
            <div className="lg:col-span-5 space-y-2 max-h-[580px] overflow-y-auto pr-1">
              {tracePackages.length === 0 ? (
                <Card padding="md">
                  <EmptyState compact title="当前筛选下无物流包裹" />
                </Card>
              ) : (
                tracePackages.map((p) => {
                  const selected = activeTracePkg?.id === p.id;
                  const meta = PACKAGE_STATUS_META[p.status];
                  const latest = p.traces[p.traces.length - 1];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPkgId(p.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                        selected
                          ? 'border-[#1664FF] bg-[#EEF4FF] ring-2 ring-[#1664FF]/25'
                          : 'border-slate-200/80 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                          {p.waybillNo}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {p.hasTimeoutAlert && (
                            <StatusPill tone="danger" size="sm">
                              超时预警
                            </StatusPill>
                          )}
                          <StatusPill tone={meta.tone} dot size="sm">
                            {meta.label}
                          </StatusPill>
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {carrierMap.get(p.carrierCode)?.name ?? p.carrierCode} · {p.orderNo}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatDateTime(p.lastUpdateAt)}
                        </span>
                      </div>
                      {latest && (
                        <div className="mt-1.5 line-clamp-1 text-xs text-slate-600">
                          {latest.location}：{latest.description}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* 右侧完整物流轨迹时间轴与问题件操作 */}
            <div className="lg:col-span-7">
              {!activeTracePkg ? (
                <Card padding="lg">
                  <EmptyState title="请选择包裹查看实时轨迹" />
                </Card>
              ) : (
                <Card>
                  <CardHeader
                    bordered
                    title={
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums">{activeTracePkg.waybillNo}</span>
                        <StatusPill tone={PACKAGE_STATUS_META[activeTracePkg.status].tone} dot>
                          {PACKAGE_STATUS_META[activeTracePkg.status].label}
                        </StatusPill>
                        {activeTracePkg.hasTimeoutAlert && (
                          <StatusPill tone="danger" dot pulse>
                            24h超时无更新预警
                          </StatusPill>
                        )}
                      </div>
                    }
                    description={`${carrierMap.get(activeTracePkg.carrierCode)?.name ?? activeTracePkg.carrierCode} · 实重 ${formatWeightGrams(activeTracePkg.actualWeightGrams ?? 0)} · 预估运费 ${formatCents(activeTracePkg.estimatedFreightCents)}`}
                    extra={
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => handleRefreshTraces(activeTracePkg)}
                        >
                          <RefreshCw />
                          刷新轨迹
                        </Button>
                        <Button
                          size="xs"
                          variant={activeTracePkg.hasTimeoutAlert ? 'primary' : 'secondary'}
                          onClick={() => {
                            setIssuePkgTarget(activeTracePkg);
                            setIssueActionType(
                              activeTracePkg.hasTimeoutAlert || activeTracePkg.status === 'EXCEPTION'
                                ? 'RESOLVE_ALERT'
                                : 'MARK_EXCEPTION',
                            );
                            setIssueNote(
                              activeTracePkg.hasTimeoutAlert
                                ? '已联系快递网点核实中转状态，加急推进并解除预警'
                                : '监控发现物流滞留超时，登记异常问题件跟进',
                            );
                          }}
                        >
                          <Wrench />
                          {activeTracePkg.hasTimeoutAlert ? '处理问题件' : '登记异常件'}
                        </Button>
                      </div>
                    }
                  />
                  <CardContent className="pt-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs">
                      <span className="text-slate-500">
                        关联销售单：
                        <DocLink
                          docNo={activeTracePkg.orderNo}
                          docType="SALES_ORDER"
                          docId={activeTracePkg.orderId}
                        />
                      </span>
                      <span className="text-slate-500">
                        关联发货单：
                        <DocLink
                          docNo={activeTracePkg.fulfillmentNo}
                          docType="FULFILLMENT"
                          docId={activeTracePkg.fulfillmentId}
                        />
                      </span>
                      {activeTraceRecall && (
                        <span className="text-slate-500">
                          关联追回单：
                          <DocLink
                            docNo={activeTraceRecall.recallNo}
                            docType="RECALL"
                            docId={activeTraceRecall.id}
                          />
                        </span>
                      )}
                    </div>

                    {activeTraceRecall && activeTraceRecall.status === 'RECALL_IN_TRANSIT' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/75 px-3.5 py-2.5 text-xs text-rose-900">
                        <span>
                          该包裹正处于仅退款快递拦截退回途中（{activeTraceRecall.recallNo}），可模拟退回中心仓无损入库闭环。
                        </span>
                        <Button
                          size="xs"
                          variant="danger"
                          onClick={() =>
                            runAction(
                              {
                                type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK',
                                recallId: activeTraceRecall.id,
                                operator: '中心仓退货组',
                              },
                              { successTitle: '追回包裹已截回入库质检' },
                            )
                          }
                        >
                          模拟快递截回入库质检
                        </Button>
                      </div>
                    )}

                    {/* 倒序渲染完整物流轨迹节点 */}
                    <div className="space-y-4 border-l-2 border-[#BFD5FF] pl-4 ml-1">
                      {[...activeTracePkg.traces].reverse().map((tr, idx) => (
                        <div key={`${tr.time}-${idx}`} className="relative">
                          <span
                            className={`absolute -left-[21px] top-1 size-2.5 rounded-full ring-2 ring-white ${
                              idx === 0 ? 'bg-[#1664FF]' : 'bg-slate-300'
                            }`}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                              <MapPin className="size-3 text-[#1664FF]" />
                              {tr.location}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-400">
                              {formatDateTime(tr.time)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-5 text-slate-600">
                            {tr.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* 发起 WMS 拦截 / 快递追回演练弹窗 */}
      <Dialog open={triggerOpen} onOpenChange={setTriggerOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>发起仅退款WMS拦截 / 快递追回演练</DialogTitle>
            <DialogDescription>
              直接驱动引擎执行真实拦截分支：未出库单WMS截停释库退款，已出库单阻断退款并建包裹追回单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">拦截分支模式</label>
              <Select
                value={triggerMode}
                onValueChange={(v) => {
                  setTriggerMode(v as 'WMS_INTERCEPT_SUCCESS' | 'SHIPPED_RECALL');
                  setTriggerOrderNo('AUTO');
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WMS_INTERCEPT_SUCCESS">
                    模式A：已推仓未出库 → WMS截停成功撤单释库并退款
                  </SelectItem>
                  <SelectItem value="SHIPPED_RECALL">
                    模式B：已称重交快递 → 阻断自动退款并建包裹追回单 (RC-*)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">选择目标订单（留空则自动选取或建单）</label>
              <Select value={triggerOrderNo} onValueChange={setTriggerOrderNo}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AUTO">自动选取符合条件的单据（池空自动预生成）</SelectItem>
                  {(triggerMode === 'WMS_INTERCEPT_SUCCESS'
                    ? wmsInterceptCandidates
                    : shippedRecallCandidates
                  ).map((fo) => (
                    <SelectItem key={fo.id} value={fo.orderNo}>
                      {fo.orderNo} · {fo.fulfillmentNo} ({fo.status})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setTriggerOpen(false)}>
              取消
            </Button>
            <Button
              variant={triggerMode === 'SHIPPED_RECALL' ? 'danger' : 'primary'}
              size="sm"
              onClick={handleRunTrigger}
            >
              立即执行拦截分支
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 处理物流问题件弹窗 */}
      <Dialog open={Boolean(issuePkgTarget)} onOpenChange={(o) => !o && setIssuePkgTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>物流问题件处理 · {issuePkgTarget?.waybillNo}</DialogTitle>
            <DialogDescription>记录承运商核查结果或问题件升级处理留痕。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">处理方式</label>
              <Select
                value={issueActionType}
                onValueChange={(v) => setIssueActionType(v as 'RESOLVE_ALERT' | 'MARK_EXCEPTION')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RESOLVE_ALERT">已跟进解决（解除超时/异常预警）</SelectItem>
                  <SelectItem value="MARK_EXCEPTION">升级标记为物流异常问题件</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">处理备注</label>
              <Textarea
                rows={3}
                value={issueNote}
                onChange={(e) => setIssueNote(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setIssuePkgTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmIssueAction}>
              保存处理记录
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
