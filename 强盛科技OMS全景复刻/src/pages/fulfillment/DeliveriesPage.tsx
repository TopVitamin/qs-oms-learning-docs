import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  GitMerge,
  Printer,
  RotateCcw,
  Send,
  Sparkles,
  Tag,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type BulkActionItem,
  type FilterFieldConfig,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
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
} from '@/components/ui';
import { formatDateTime, formatNumber, formatWeightGrams } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { FulfillmentOrder } from '@/types';
import {
  commitFulfillmentMetadataPatch,
  DELIVERY_MODE_LABELS,
  FULFILLMENT_STATUS_META,
  NODE_TYPE_META,
  ThermalWaybillPreview,
  useFulfillmentDispatch,
  WMS_SYNC_META,
} from './shared';

const VAS_PRESETS = [
  { code: 'VAS-GIFT-WRAP', label: 'VAS-GIFT-WRAP（商务礼品袋包装）' },
  { code: 'VAS-DEALER-NOPRICE', label: 'VAS-DEALER-NOPRICE（经销代发去价签）' },
  { code: 'VAS-INSURED-SEAL', label: 'VAS-INSURED-SEAL（高值保价防拆封条）' },
  { code: 'VAS-INVOICE-PAPER', label: 'VAS-INVOICE-PAPER（随箱附纸质质保卡）' },
];

export function DeliveriesPage() {
  const navigate = useNavigate();
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const packages = useOmsStore((s) => s.orders.packages);
  const waybillTemplates = useOmsStore((s) => s.orders.waybillTemplates);
  const shops = useOmsStore((s) => s.master.shops);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const { runAction, runBatch, pushToast } = useFulfillmentDispatch();

  const [activeStatusTab, setActiveStatusTab] = useState<string>('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 补打面单预览弹窗
  const [reprintTarget, setReprintTarget] = useState<FulfillmentOrder | null>(null);

  // 申请撤回确认弹窗
  const [cancelTarget, setCancelTarget] = useState<FulfillmentOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('运营手工申请WMS未出库撤回并释放预占');

  // 编辑VAS定制码弹窗
  const [vasTarget, setVasTarget] = useState<FulfillmentOrder | null>(null);
  const [vasCodeInput, setVasCodeInput] = useState('VAS-INSURED-SEAL');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const pwMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((w) => [w.id, w])),
    [logicalWarehouses],
  );
  const carrierMap = useMemo(() => new Map(carriers.map((c) => [c.code, c])), [carriers]);
  const pkgByFoMap = useMemo(
    () => new Map(packages.map((p) => [p.fulfillmentId, p])),
    [packages],
  );
  const foByIdMap = useMemo(
    () => new Map(fulfillments.map((f) => [f.id, f])),
    [fulfillments],
  );

  // 顶部 StatusTabs 实时计数
  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (pred: (f: FulfillmentOrder) => boolean) => fulfillments.filter(pred).length;
    return [
      { key: 'ALL', label: '全部履约单', count: fulfillments.length, tone: 'neutral' },
      { key: 'CREATED', label: '待下发WMS', count: cnt((f) => f.status === 'CREATED'), tone: 'info' },
      {
        key: 'DISPATCHED_WMS',
        label: '已下发WMS',
        count: cnt((f) => f.status === 'DISPATCHED_WMS'),
        tone: 'info',
      },
      {
        key: 'PICKING_PACKING',
        label: '拣货打包中',
        count: cnt((f) => f.status === 'PICKING_PACKING'),
        tone: 'info',
      },
      {
        key: 'LABEL_PRINTED',
        label: '已打单待称重',
        count: cnt((f) => f.status === 'LABEL_PRINTED'),
        tone: 'special',
      },
      {
        key: 'STORE_ACTIVE',
        label: '门店O2O履约中',
        count: cnt((f) =>
          ['STORE_PENDING_ACCEPT', 'STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(f.status),
        ),
        tone: 'warning',
      },
      { key: 'SHIPPED', label: '已出库发货', count: cnt((f) => f.status === 'SHIPPED'), tone: 'success' },
      {
        key: 'CLOSED_INTERCEPT',
        label: '撤回 / 熔断 / 拦截',
        count: cnt((f) =>
          ['CANCEL_REQUESTED', 'CANCELLED', 'INTERCEPT_FAILED_SHIPPED', 'REROUTED_CLOSED'].includes(
            f.status,
          ),
        ),
        tone: 'danger',
      },
    ];
  }, [fulfillments]);

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'fulfillmentNodeType',
        label: '履约三轨',
        type: 'select',
        options: [
          { label: '大仓WMS轨', value: 'WAREHOUSE' },
          { label: '门店O2O轨', value: 'STORE_O2O' },
          { label: '虚拟发码轨', value: 'VIRTUAL' },
        ],
      },
      {
        key: 'physicalWarehouseId',
        label: '实体仓/门店',
        type: 'select',
        options: physicalWarehouses.map((w) => ({ label: w.name, value: w.id })),
      },
      {
        key: 'carrierCode',
        label: '承运商',
        type: 'select',
        options: carriers.map((c) => ({ label: c.name, value: c.code })),
      },
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        advanced: true,
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'wmsSyncStatus',
        label: 'WMS同步态',
        type: 'select',
        advanced: true,
        options: Object.entries(WMS_SYNC_META).map(([value, m]) => ({
          label: m.label,
          value,
        })),
      },
    ],
    [physicalWarehouses, carriers, shops],
  );

  const filteredData = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const nodeType = filterValues.fulfillmentNodeType as string | undefined;
    const whId = filterValues.physicalWarehouseId as string | undefined;
    const car = filterValues.carrierCode as string | undefined;
    const shopId = filterValues.shopId as string | undefined;
    const wmsSync = filterValues.wmsSyncStatus as string | undefined;

    return fulfillments.filter((f) => {
      if (activeStatusTab === 'STORE_ACTIVE') {
        if (!['STORE_PENDING_ACCEPT', 'STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(f.status)) {
          return false;
        }
      } else if (activeStatusTab === 'CLOSED_INTERCEPT') {
        if (
          !['CANCEL_REQUESTED', 'CANCELLED', 'INTERCEPT_FAILED_SHIPPED', 'REROUTED_CLOSED'].includes(
            f.status,
          )
        ) {
          return false;
        }
      } else if (activeStatusTab !== 'ALL' && f.status !== activeStatusTab) {
        return false;
      }

      if (nodeType && f.fulfillmentNodeType !== nodeType) return false;
      if (whId && f.physicalWarehouseId !== whId) return false;
      if (car && f.carrierCode !== car) return false;
      if (shopId && f.shopId !== shopId) return false;
      if (wmsSync && (f.wmsSyncStatus ?? 'NOT_SENT') !== wmsSync) return false;

      if (q) {
        const hay = [
          f.fulfillmentNo,
          f.orderNo,
          f.waybillNo ?? '',
          f.virtualVoucherCode ?? '',
          f.vasCode ?? '',
          ...f.items.map((i) => `${i.baseMaterialCode} ${i.materialName ?? ''} ${i.assignedSns.join(' ')}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fulfillments, activeStatusTab, searchValue, filterValues]);

  // 同仓合发逻辑（勾选 ≥ 2 笔同实体仓同店铺未出库履约单）
  const handleSameWarehouseMerge = (rows: FulfillmentOrder[], clearSelection: () => void) => {
    if (rows.length < 2) {
      pushToast({
        tone: 'warning',
        title: '同仓合发至少需勾选 2 张履约单',
        description: '请勾选同实体仓、同店铺且尚未称重出库的履约发货单。',
      });
      return;
    }
    const firstWh = rows[0].physicalWarehouseId;
    const sameWh = rows.every((r) => r.physicalWarehouseId === firstWh);
    const allUnshipped = rows.every((r) =>
      ['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING'].includes(r.status),
    );
    if (!sameWh || !allUnshipped) {
      pushToast({
        tone: 'error',
        title: '同仓合发条件校验未通过',
        description: !sameWh
          ? '所选履约单分属不同实体仓，无法合包发货！'
          : '仅待下发/已下发WMS/拣货中未出库履约单支持同仓合发。',
      });
      return;
    }

    // 尝试调用订单合单引擎，或以同仓集包VAS合发批次标注实现合发闭环
    const orderIds = Array.from(new Set(rows.map((r) => r.orderId)));
    const mergeRes = runAction(
      { type: 'ORDER_MERGE', orderIds, operator: '大仓履约主管' },
      { silent: true },
    );
    if (mergeRes.ok) {
      pushToast({
        tone: 'success',
        title: '同仓合单发货成功',
        description: mergeRes.message,
        actionLabel: mergeRes.primaryDoc ? '查看合并单' : undefined,
        actionDoc: mergeRes.primaryDoc,
      });
      clearSelection();
      return;
    }

    // 若因不同收件人无法合并主订单，则执行同仓波次合发打标（共享波次合发码）
    const waveCode = `WAVE-${firstWh.slice(-2)}-${String(Date.now()).slice(-4)}`;
    const patchRes = commitFulfillmentMetadataPatch(
      (draft) => {
        for (const r of rows) {
          const target = draft.orders.fulfillments.find((f) => f.id === r.id);
          if (target) {
            target.vasCode = waveCode;
          }
        }
        return {
          ok: true,
          message: `已将 ${rows.length} 张 ${pwMap.get(firstWh)?.name ?? firstWh} 履约单编入同仓合发波次 ${waveCode}（主单收件人不同不强并订单）`,
          auditSummary: `同仓波次合发编组 ${waveCode}：${rows.map((r) => r.fulfillmentNo).join('、')}`,
        };
      },
      '大仓履约主管',
    );
    pushToast({
      tone: patchRes.ok ? 'success' : 'error',
      title: patchRes.ok ? '同仓波次合发已编组' : '合发失败',
      description: patchRes.message,
    });
    if (patchRes.ok) clearSelection();
  };

  const handleConfirmCancel = () => {
    if (!cancelTarget) return;
    const res = runAction(
      {
        type: 'FULFILLMENT_REQUEST_CANCEL',
        fulfillmentId: cancelTarget.id,
        reason: cancelReason.trim() || '手工申请WMS撤回',
        operator: '赵海峰',
      },
      { successTitle: '履约单撤回成功并释放预占' },
    );
    if (res.ok) setCancelTarget(null);
  };

  const handleSaveVas = () => {
    if (!vasTarget) return;
    const out = commitFulfillmentMetadataPatch(
      (draft) => {
        const target = draft.orders.fulfillments.find((f) => f.id === vasTarget.id);
        if (!target) return { ok: false, message: '未找到履约单' };
        target.vasCode = vasCodeInput.trim() || undefined;
        return {
          ok: true,
          message: `已更新 ${target.fulfillmentNo} 的 VAS 定制服务码为 ${target.vasCode ?? '无'}`,
          auditSummary: `更新履约单 ${target.fulfillmentNo} VAS 码为 ${target.vasCode ?? '无'}`,
          refDoc: {
            docType: 'FULFILLMENT',
            docId: target.id,
            docNo: target.fulfillmentNo,
            label: '履约发货单',
          },
        };
      },
      '大仓履约主管',
    );
    pushToast({
      tone: out.ok ? 'success' : 'error',
      title: out.ok ? 'VAS 定制码已更新' : '更新失败',
      description: out.message,
    });
    if (out.ok) setVasTarget(null);
  };

  const bulkActions = useMemo<BulkActionItem<FulfillmentOrder>[]>(
    () => [
      {
        key: 'batch-dispatch',
        label: '批量推送WMS',
        icon: <Send className="size-3.5" />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: r.id, operator: '大仓主管' },
            })),
            '批量推送WMS',
          );
          clear();
        },
      },
      {
        key: 'same-wh-merge',
        label: '同仓合发',
        icon: <GitMerge className="size-3.5" />,
        onClick: handleSameWarehouseMerge,
      },
      {
        key: 'batch-outbound',
        label: '批量模拟WMS回传出库(SN)',
        icon: <Truck className="size-3.5" />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: { type: 'FULFILLMENT_WMS_OUTBOUND', fulfillmentId: r.id, operator: 'WMS批量回传' },
            })),
            '批量WMS出库回传',
          );
          clear();
        },
      },
      {
        key: 'batch-cancel',
        label: '批量申请撤回',
        icon: <RotateCcw className="size-3.5" />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: {
                type: 'FULFILLMENT_REQUEST_CANCEL',
                fulfillmentId: r.id,
                reason: '批量申请未出库撤回释库',
                operator: '大仓主管',
              },
            })),
            '批量申请撤回',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  const columns = useMemo<ColumnDef<FulfillmentOrder>[]>(
    () => [
      {
        id: 'fulfillmentNo',
        accessorKey: 'fulfillmentNo',
        header: '发货单号 (FO-*)',
        size: 190,
        meta: { mono: true, headerLabel: '发货单号' },
        cell: ({ row }) => {
          const f = row.original;
          const fromFo = f.reroutedFromFulfillmentId
            ? foByIdMap.get(f.reroutedFromFulfillmentId)
            : undefined;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={f.fulfillmentNo} docType="FULFILLMENT" docId={f.id} />
              <div className="flex items-center gap-1.5">
                <DocLink docNo={f.orderNo} docType="SALES_ORDER" docId={f.orderId} size="xs" />
                {fromFo && (
                  <StatusPill tone="warning" size="sm">
                    门店改派
                  </StatusPill>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: 'fulfillmentNodeType',
        accessorKey: 'fulfillmentNodeType',
        header: '三轨类型 / 方式',
        size: 132,
        meta: {
          headerLabel: '三轨业务类型',
          csvFormatter: (f: FulfillmentOrder) => NODE_TYPE_META[f.fulfillmentNodeType].label,
        },
        cell: ({ row }) => {
          const f = row.original;
          const m = NODE_TYPE_META[f.fulfillmentNodeType];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusPill tone={m.tone} size="sm">
                {m.shortLabel}
              </StatusPill>
              <span className="text-[11px] text-slate-400">
                {f.deliveryMode ? DELIVERY_MODE_LABELS[f.deliveryMode] : '标准快递'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '来源店铺',
        size: 155,
        meta: {
          headerLabel: '来源店铺',
          csvFormatter: (f: FulfillmentOrder) => shopMap.get(f.shopId)?.name ?? f.shopId,
        },
        cell: ({ row }) => (
          <span className="text-xs text-slate-700 truncate block max-w-[142px]">
            {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
          </span>
        ),
      },
      {
        id: 'warehouse',
        header: '实体仓 / 逻辑仓',
        size: 175,
        meta: {
          headerLabel: '发货仓',
          csvFormatter: (f: FulfillmentOrder) =>
            `${pwMap.get(f.physicalWarehouseId)?.name ?? f.physicalWarehouseId} / ${f.logicalWarehouseId}`,
        },
        cell: ({ row }) => {
          const f = row.original;
          const pw = pwMap.get(f.physicalWarehouseId);
          const lw = lwMap.get(f.logicalWarehouseId);
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800 truncate max-w-[162px]">
                {pw?.name ?? f.physicalWarehouseId}
              </div>
              <div className="font-mono text-[11.5px] text-slate-400">
                {lw?.code ?? f.logicalWarehouseId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'carrierWaybill',
        header: '物流与运单号',
        size: 175,
        meta: {
          mono: true,
          headerLabel: '物流与运单号',
          csvFormatter: (f: FulfillmentOrder) => `${f.carrierCode} ${f.waybillNo ?? f.virtualVoucherCode ?? '-'}`,
        },
        cell: ({ row }) => {
          const f = row.original;
          const pkg = pkgByFoMap.get(f.id);
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-700">
                {f.carrierCode === 'VIRTUAL'
                  ? '强盛虚拟发码通道'
                  : carrierMap.get(f.carrierCode)?.name ?? f.carrierCode}
              </div>
              {pkg ? (
                <DocLink docNo={pkg.waybillNo} docType="PACKAGE" docId={pkg.id} size="xs" />
              ) : f.waybillNo ? (
                <span className="font-mono text-[11px] tabular-nums text-[#1664FF]">
                  {f.waybillNo}
                </span>
              ) : f.virtualVoucherCode ? (
                <span className="font-mono text-[11px] tabular-nums text-[#1664FF]">
                  码: {f.virtualVoucherCode}
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">待获取电子面单</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '应发SKU与绑定SN',
        size: 215,
        enableSorting: false,
        meta: {
          headerLabel: 'SKU与SN',
          csvFormatter: (f: FulfillmentOrder) =>
            f.items
              .map((i) => `${i.baseMaterialCode}×${i.qty}(${i.assignedSns.join(',')})`)
              .join('; '),
        },
        cell: ({ row }) => {
          const f = row.original;
          const totalQty = f.items.reduce((s, i) => s + i.qty, 0);
          const allSns = f.items.flatMap((i) => i.assignedSns);
          return (
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-slate-800 truncate max-w-[140px]">
                  {f.items[0]?.baseMaterialCode}
                  {f.items.length > 1 ? ` +${f.items.length - 1}` : ''}
                </span>
                <span className="font-semibold tabular-nums text-slate-700">
                  共 {formatNumber(totalQty)} 件
                </span>
              </div>
              {allSns.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {allSns.slice(0, 2).map((sn) => (
                    <DocLink key={sn} docNo={sn} docType="SN_ITEM" docId={sn} size="xs" />
                  ))}
                  {allSns.length > 2 && (
                    <span className="text-[11.5px] text-slate-400">+{allSns.length - 2} SN</span>
                  )}
                </div>
              ) : (
                <span className="text-[11.5px] text-slate-400">
                  预估重 {formatWeightGrams(f.estimatedWeightGrams ?? 0)}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'wmsSyncStatus',
        accessorKey: 'wmsSyncStatus',
        header: 'WMS同步态',
        size: 118,
        meta: { headerLabel: 'WMS同步态' },
        cell: ({ row }) => {
          const sync = row.original.wmsSyncStatus ?? 'NOT_SENT';
          const m = WMS_SYNC_META[sync];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '发货状态',
        size: 136,
        meta: {
          headerLabel: '发货状态',
          csvFormatter: (f: FulfillmentOrder) => FULFILLMENT_STATUS_META[f.status].label,
        },
        cell: ({ row }) => {
          const m = FULFILLMENT_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot>
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'vasCode',
        accessorKey: 'vasCode',
        header: 'VAS定制码',
        size: 130,
        meta: { mono: true, headerLabel: 'VAS定制码' },
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVasTarget(row.original);
              setVasCodeInput(row.original.vasCode ?? 'VAS-INSURED-SEAL');
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-600 hover:bg-[#EEF4FF] hover:text-[#0E52DB]"
            title="点击配置VAS定制服务码"
          >
            <Tag className="size-3 text-slate-400" />
            <span>{row.original.vasCode ?? '设置VAS'}</span>
          </button>
        ),
      },
      {
        id: 'shippedAt',
        header: '下发 / 出库时间',
        size: 145,
        meta: {
          mono: true,
          headerLabel: '时间',
          csvFormatter: (f: FulfillmentOrder) => formatDateTime(f.shippedAt ?? f.dispatchedAt ?? f.createdAt),
        },
        cell: ({ row }) => {
          const f = row.original;
          return (
            <div className="font-mono text-[11px] tabular-nums text-slate-500">
              {f.shippedAt ? (
                <div className="text-[#1D2129]">出 {formatDateTime(f.shippedAt)}</div>
              ) : (
                <div>建 {formatDateTime(f.createdAt)}</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '履约作业操作',
        size: 255,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const f = row.original;
          const canDispatch = f.status === 'CREATED';
          const canOutbound =
            f.fulfillmentNodeType === 'WAREHOUSE' &&
            ['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED'].includes(f.status);
          const canCancel = [
            'CREATED',
            'DISPATCHED_WMS',
            'PICKING_PACKING',
            'LABEL_PRINTED',
          ].includes(f.status);

          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'outbound',
                  label: '模拟WMS出库(SN)',
                  tone: 'primary',
                  hidden: !canOutbound,
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_WMS_OUTBOUND',
                        fulfillmentId: f.id,
                        operator: 'WMS回传服务',
                      },
                      { successTitle: 'WMS出库回传成功（已扣实仓并生AR单）' },
                    ),
                },
                {
                  key: 'dispatch',
                  label: '推WMS',
                  tone: 'primary',
                  hidden: !canDispatch,
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_DISPATCH_WMS',
                        fulfillmentId: f.id,
                        operator: '大仓主管',
                      },
                      { successTitle: '已推送WMS出库指令' },
                    ),
                },
                {
                  key: 'o2o',
                  label: '门店O2O看板',
                  tone: 'primary',
                  hidden: !(
                    f.fulfillmentNodeType === 'STORE_O2O' &&
                    ['STORE_PENDING_ACCEPT', 'STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(
                      f.status,
                    )
                  ),
                  onClick: () => navigate('/fulfillment/store-o2o'),
                },
                {
                  key: 'print',
                  label: '面单',
                  hidden: !(f.fulfillmentNodeType === 'WAREHOUSE' && f.status !== 'CANCELLED'),
                  onClick: () => {
                    if (!f.waybillNo && canCancel) {
                      runAction(
                        {
                          type: 'FULFILLMENT_PRINT_WAYBILL',
                          fulfillmentId: f.id,
                          operator: '打单员',
                        },
                        { successTitle: '已获取电子面单' },
                      );
                    }
                    setReprintTarget(f);
                  },
                },
                {
                  key: 'cancel',
                  label: '撤回',
                  tone: 'danger',
                  hidden: !canCancel,
                  onClick: () => {
                    setCancelTarget(f);
                    setCancelReason('未出库申请撤回并全额释放逻辑仓预占');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [foByIdMap, shopMap, pwMap, lwMap, pkgByFoMap, carrierMap, runAction, navigate],
  );

  // 最新补打面单对象（从实时 Store 重新读取以拿到刚生成的 waybillNo）
  const liveReprintFo = reprintTarget ? foByIdMap.get(reprintTarget.id) ?? reprintTarget : undefined;
  const liveReprintOrder = liveReprintFo ? orderMap.get(liveReprintFo.orderId) : undefined;
  const liveReprintTpl = liveReprintFo
    ? waybillTemplates.find(
        (t) => t.carrierCode === liveReprintFo.carrierCode && t.isDefault,
      ) ?? waybillTemplates[0]
    : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title="大仓履约发货单"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/fulfillment/waybill-verify')}
            >
              <Printer className="size-3.5" />
              打单与扫码校验台
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                runAction(
                  { type: 'SIMULATE_WMS_OUTBOUND', operator: '大仓作业台' },
                  { successTitle: '已一键模拟下一笔WMS出库回传' },
                )
              }
            >
              <Sparkles className="size-3.5" />
              一键模拟WMS回传出库
            </Button>
          </>
        }
      />

      {/* ProTable */}
      <ProTable
        tableId="fulfillment-deliveries-list"
        data={filteredData}
        columns={columns}
        getRowId={(f) => f.id}
        statusTabs={statusTabs}
        activeStatusTab={activeStatusTab}
        onStatusTabChange={setActiveStatusTab}
        searchPlaceholder="搜索发货单号(FO-*)、销售单号、运单号、SKU、SN码或VAS码..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
          setActiveStatusTab('ALL');
        }}
        enableRowSelection
        bulkActions={bulkActions}
        pinnedLeft={['fulfillmentNo']}
        pinnedRight={['actions']}
        csvFileName="qiangsheng_fulfillment_deliveries"
        onRowClick={(f) =>
          pushDrawer({
            docType: 'FULFILLMENT',
            docId: f.id,
            docNo: f.fulfillmentNo,
            label: '履约发货单',
          })
        }
      />

      {/* 补打 / 预览电子面单弹窗 */}
      <Dialog open={Boolean(reprintTarget)} onOpenChange={(o) => !o && setReprintTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>热敏电子面单补打预览</DialogTitle>
            <DialogDescription>
              发货单 {liveReprintFo?.fulfillmentNo} · 运单 {liveReprintFo?.waybillNo ?? '自动生成'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="bg-slate-50/70">
            {liveReprintFo && (
              <ThermalWaybillPreview
                template={liveReprintTpl}
                fulfillment={liveReprintFo}
                order={liveReprintOrder}
                warehouseName={pwMap.get(liveReprintFo.physicalWarehouseId)?.name}
                carrierName={carrierMap.get(liveReprintFo.carrierCode)?.name}
                privacyMode={settings.maskCustomerName || settings.maskCustomerPhone}
              />
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setReprintTarget(null)}>
              关闭
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                pushToast({
                  tone: 'success',
                  title: '热敏电子面单补打指令已下发',
                  description: `已向桌面热敏打印机推送面单 ${liveReprintFo?.waybillNo ?? liveReprintFo?.fulfillmentNo}`,
                });
                setReprintTarget(null);
              }}
            >
              <Printer className="size-3.5" />
              确认补打面单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 申请撤回弹窗 */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>申请撤回发货单 · {cancelTarget?.fulfillmentNo}</DialogTitle>
            <DialogDescription>
              撤回成功后，逻辑仓 {cancelTarget?.logicalWarehouseId} 预占库存将立即释放并写入 RESERVE_RELEASE 流水。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label className="text-xs font-medium text-slate-700">撤回原因</label>
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="输入申请WMS撤回原因"
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCancelTarget(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmCancel}>
              确认撤回并释放预占
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑 VAS 定制码弹窗 */}
      <Dialog open={Boolean(vasTarget)} onOpenChange={(o) => !o && setVasTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>配置 VAS 增值定制服务码</DialogTitle>
            <DialogDescription>
              为履约单 {vasTarget?.fulfillmentNo} 指定仓内增值包装/贴标/去价签要求。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">常用 VAS 服务预设</label>
              <Select value={vasCodeInput} onValueChange={setVasCodeInput}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VAS_PRESETS.map((v) => (
                    <SelectItem key={v.code} value={v.code}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">自定义 VAS 编码</label>
              <Input
                value={vasCodeInput}
                onChange={(e) => setVasCodeInput(e.target.value)}
                className="font-mono"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setVasTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveVas}>
              保存 VAS 编码
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
