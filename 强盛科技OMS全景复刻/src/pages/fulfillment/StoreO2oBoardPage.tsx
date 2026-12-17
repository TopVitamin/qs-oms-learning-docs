import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertOctagon,
  ArrowRight,
  Clock,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Timer,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions } from '@/components/oms';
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
import { SimulatorTimerRegistry } from '@/engine';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  FulfillmentOrder,
  StoreRejectReasonCode,
  StoreRejectRecord,
} from '@/types';
import {
  DELIVERY_MODE_LABELS,
  FULFILLMENT_STATUS_META,
  STORE_REJECT_REASON_META,
  useFulfillmentDispatch,
} from './shared';

interface RerouteHighlightBanner {
  oldFoNo: string;
  oldFoId: string;
  newFoNo: string;
  newFoId: string;
  orderNo: string;
  orderId: string;
  storeName: string;
  targetWarehouseName: string;
  reasonLabel: string;
}

/** 格式化 MM:SS 倒计时 */
function formatCountdownMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function StoreO2oBoardPage() {
  const navigate = useNavigate();
  const storeOutlets = useOmsStore((s) => s.master.storeOutlets);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const storeRejectRecords = useOmsStore((s) => s.orders.storeRejectRecords);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const ledgers = useOmsStore((s) => s.inventory.ledgers);
  const channelConfigs = useOmsStore((s) => s.ops.channelConfigs);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const resetEpoch = useUiStore((s) => s.resetEpoch);
  const { runAction } = useFulfillmentDispatch();

  const [selectedStoreWhId, setSelectedStoreWhId] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'STORE_ORDERS' | 'REROUTE_AUDIT'>('STORE_ORDERS');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchValue, setSearchValue] = useState('');

  // 秒级 SLA 倒计时 tick（注册到 SimulatorTimerRegistry，监听 resetEpoch 在一键重置后自动重建）
  const [elapsedTick, setElapsedTick] = useState(0);
  const autoReroutedIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    setElapsedTick(0);
    autoReroutedIdsRef.current.clear();
    const timerKey = SimulatorTimerRegistry.registerInterval(
      () => setElapsedTick((t) => t + 1),
      1000,
      'store-o2o-sla-tick',
    );
    return () => {
      SimulatorTimerRegistry.clear(timerKey);
    };
  }, [resetEpoch]);

  // 报缺拒单弹窗
  const [rejectTarget, setRejectTarget] = useState<FulfillmentOrder | null>(null);
  const [rejectReason, setRejectReason] = useState<StoreRejectReasonCode>('OUT_OF_STOCK');

  // 到店自提核销码弹窗
  const [pickupTarget, setPickupTarget] = useState<FulfillmentOrder | null>(null);
  const [pickupCodeInput, setPickupCodeInput] = useState('');

  // 最近一次原子熔断重派结果横幅
  const [latestBanner, setLatestBanner] = useState<RerouteHighlightBanner | null>(null);

  const pwMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const outletByWhMap = useMemo(
    () => new Map(storeOutlets.map((st) => [st.physicalWarehouseId, st])),
    [storeOutlets],
  );
  const foByIdMap = useMemo(
    () => new Map(fulfillments.map((f) => [f.id, f])),
    [fulfillments],
  );
  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);

  // 读取门店有效 SLA 阈值（实时响应 #32 渠道策略配置变更）
  const getStoreSlaMinutes = (storeId: string, defaultSla: number) => {
    const cfg = channelConfigs.find((c) => c.targetType === 'STORE' && c.targetId === storeId);
    return cfg?.storeAcceptSlaMinutes ?? defaultSla ?? settings.defaultStoreAcceptSlaMinutes ?? 15;
  };

  // 全量门店 O2O 履约单
  const allStoreFulfillments = useMemo(
    () => fulfillments.filter((f) => f.fulfillmentNodeType === 'STORE_O2O'),
    [fulfillments],
  );

  // 为每张 STORE_PENDING_ACCEPT 履约单计算剩余倒计时秒数（真实时间窗口内精确计算，种子历史时间则映射为演示倒计时）
  const getRemainingSlaSeconds = (fo: FulfillmentOrder): number => {
    const outlet = outletByWhMap.get(fo.physicalWarehouseId);
    const slaSec = getStoreSlaMinutes(outlet?.id ?? '', outlet?.acceptSlaMinutes ?? 15) * 60;
    if (fo.storeAcceptDeadlineAt) {
      const diffSec = Math.floor((new Date(fo.storeAcceptDeadlineAt).getTime() - Date.now()) / 1000);
      // 真实运行时新派发的门店单：到期后精确归零触发熔断，不再回退重启演示倒计时
      if (diffSec > 0 && diffSec <= slaSec + 300) {
        return diffSec;
      }
      if (diffSec <= 0 && diffSec >= -3600) {
        return 0;
      }
    }
    // 种子演示单据：按单号生成差异化的真实感倒计时（如 11:42 / 07:18 / 04:55）并随秒针递减
    const hash = fo.fulfillmentNo
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const baseRemaining = Math.max(180, Math.min(slaSec - 60, ((hash % 9) + 3) * 60 + (hash % 55)));
    return Math.max(0, baseRemaining - elapsedTick);
  };

  // SLA 到期且开启「超时自动熔断重派」开关时，自动触发重派大仓
  useEffect(() => {
    for (const fo of allStoreFulfillments) {
      if (fo.status !== 'STORE_PENDING_ACCEPT') continue;
      if (autoReroutedIdsRef.current.has(fo.id)) continue;
      const outlet = outletByWhMap.get(fo.physicalWarehouseId);
      const storeCfg = channelConfigs.find(
        (c) => c.targetType === 'STORE' && c.targetId === outlet?.id,
      );
      const autoRerouteEnabled = storeCfg?.storeTimeoutAutoReroute ?? true;
      if (!autoRerouteEnabled) continue;
      if (getRemainingSlaSeconds(fo) <= 0) {
        autoReroutedIdsRef.current.add(fo.id);
        runAction(
          {
            type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
            fulfillmentId: fo.id,
            reason: 'ACCEPT_TIMEOUT',
            operator: '15分钟SLA自动熔断守卫',
          },
          { successTitle: `门店单 ${fo.fulfillmentNo} 超时自动熔断重派大仓` },
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsedTick, allStoreFulfillments, channelConfigs]);

  // 3 家体验店汇总卡片数据
  const storeCards = useMemo(() => {
    return storeOutlets.map((outlet) => {
      const storeFos = allStoreFulfillments.filter(
        (f) => f.physicalWarehouseId === outlet.physicalWarehouseId,
      );
      const pendingAccept = storeFos.filter((f) => f.status === 'STORE_PENDING_ACCEPT').length;
      const acceptedOrPickup = storeFos.filter((f) =>
        ['STORE_ACCEPTED', 'STORE_READY_PICKUP'].includes(f.status),
      ).length;
      const shipped = storeFos.filter((f) => f.status === 'SHIPPED').length;
      const rerouted = storeRejectRecords.filter(
        (r) => r.storeWarehouseId === outlet.physicalWarehouseId,
      ).length;
      const activeLoad = pendingAccept + acceptedOrPickup;
      const slaMin = getStoreSlaMinutes(outlet.id, outlet.acceptSlaMinutes);
      const fallbackWh = pwMap.get(outlet.fallbackCentralWarehouseId);
      const loadPct = Math.min(100, Math.round((activeLoad / Math.max(1, outlet.maxConcurrentOrders)) * 100));

      return {
        outlet,
        pendingAccept,
        acceptedOrPickup,
        shipped,
        rerouted,
        activeLoad,
        loadPct,
        slaMin,
        fallbackWhName: fallbackWh?.name ?? outlet.fallbackCentralWarehouseId,
      };
    });
  }, [storeOutlets, allStoreFulfillments, storeRejectRecords, channelConfigs, pwMap]);

  const totalPendingAccept = useMemo(
    () => allStoreFulfillments.filter((f) => f.status === 'STORE_PENDING_ACCEPT').length,
    [allStoreFulfillments],
  );

  // 当前过滤后的门店履约单
  const storeFilteredFos = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    return allStoreFulfillments.filter((f) => {
      if (selectedStoreWhId !== 'ALL' && f.physicalWarehouseId !== selectedStoreWhId) {
        return false;
      }
      if (statusFilter !== 'ALL' && f.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = [
          f.fulfillmentNo,
          f.orderNo,
          f.pickupVerifyCode ?? '',
          ...f.items.map((i) => `${i.baseMaterialCode} ${i.materialName ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allStoreFulfillments, selectedStoreWhId, statusFilter, searchValue]);

  const filteredRejectRecords = useMemo(() => {
    if (selectedStoreWhId === 'ALL') return storeRejectRecords;
    return storeRejectRecords.filter((r) => r.storeWarehouseId === selectedStoreWhId);
  }, [storeRejectRecords, selectedStoreWhId]);

  // 触发原子拒单 / 15分钟超时熔断重派大仓
  const executeReroute = (fo: FulfillmentOrder, reason: StoreRejectReasonCode) => {
    const res = runAction<{ rejectRecord: StoreRejectRecord; newFulfillment?: FulfillmentOrder }>(
      {
        type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
        fulfillmentId: fo.id,
        reason,
        operator: reason === 'ACCEPT_TIMEOUT' ? '15分钟SLA熔断守卫' : '门店店长',
      },
      {
        successTitle:
          reason === 'ACCEPT_TIMEOUT'
            ? '已触发15分钟超时熔断重派中心大仓'
            : '门店报缺拒单已原子重派中心大仓',
      },
    );
    if (res.ok && res.data?.rejectRecord) {
      const rec = res.data.rejectRecord;
      setLatestBanner({
        oldFoNo: rec.fulfillmentNo,
        oldFoId: rec.fulfillmentId,
        newFoNo: rec.newFulfillmentNo,
        newFoId: rec.newFulfillmentId,
        orderNo: rec.orderNo,
        orderId: rec.orderId,
        storeName: rec.storeName,
        targetWarehouseName: rec.reroutedToWarehouseName,
        reasonLabel: rec.reasonLabel,
      });
    }
  };

  const handleConfirmRejectModal = () => {
    if (!rejectTarget) return;
    executeReroute(rejectTarget, rejectReason);
    setRejectTarget(null);
  };

  const handleConfirmPickupVerify = () => {
    if (!pickupTarget) return;
    const res = runAction(
      {
        type: 'FULFILLMENT_STORE_SHIP',
        fulfillmentId: pickupTarget.id,
        pickupVerifyCode: pickupCodeInput.trim(),
        operator: outletByWhMap.get(pickupTarget.physicalWarehouseId)?.managerName ?? '门店店长',
      },
      {
        successTitle: '自提核销成功 · 订单已完成',
        errorTitle: '自提核销码校验失败',
      },
    );
    if (res.ok) {
      setPickupTarget(null);
      setPickupCodeInput('');
    }
  };

  // Tab1 表格列
  const storeOrderColumns = useMemo<ColumnDef<FulfillmentOrder>[]>(
    () => [
      {
        id: 'fulfillmentNo',
        accessorKey: 'fulfillmentNo',
        header: '门店履约单 / 原订单',
        size: 185,
        meta: { mono: true, headerLabel: '门店履约单' },
        cell: ({ row }) => {
          const f = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={f.fulfillmentNo} docType="FULFILLMENT" docId={f.id} />
              <div>
                <DocLink docNo={f.orderNo} docType="SALES_ORDER" docId={f.orderId} size="xs" />
              </div>
            </div>
          );
        },
      },
      {
        id: 'store',
        header: '承接体验店',
        size: 168,
        meta: {
          headerLabel: '体验店',
          csvFormatter: (f: FulfillmentOrder) => outletByWhMap.get(f.physicalWarehouseId)?.name ?? f.physicalWarehouseId,
        },
        cell: ({ row }) => {
          const outlet = outletByWhMap.get(row.original.physicalWarehouseId);
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {outlet?.name.replace('强盛智联体验店·', '') ?? row.original.physicalWarehouseId}
              </div>
              <div className="text-[11px] text-slate-400">
                店长 {outlet?.managerName ?? '-'} · {outlet?.terminalCode ?? '-'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'deliveryMode',
        header: '履约模式 / 核销码',
        size: 145,
        meta: { headerLabel: '履约模式' },
        cell: ({ row }) => {
          const f = row.original;
          const isPickup = f.deliveryMode === 'STORE_PICKUP';
          return (
            <div className="space-y-1">
              <StatusPill tone={isPickup ? 'special' : 'info'} size="sm">
                {f.deliveryMode ? DELIVERY_MODE_LABELS[f.deliveryMode] : '同城闪送'}
              </StatusPill>
              {f.pickupVerifyCode && (
                <div className="font-mono text-[11px] font-semibold tabular-nums text-[#1664FF]">
                  核销码: {f.pickupVerifyCode}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'itemsAndStock',
        header: '商品明细与门店实时库存',
        size: 260,
        enableSorting: false,
        meta: { headerLabel: '商品与店仓可用' },
        cell: ({ row }) => {
          const f = row.original;
          return (
            <div className="space-y-1">
              {f.items.map((it) => {
                const inv = logicalInventories.find(
                  (li) =>
                    li.logicalWarehouseId === f.logicalWarehouseId &&
                    li.baseMaterialCode === it.baseMaterialCode,
                );
                return (
                  <div key={it.lineId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium text-slate-800 truncate max-w-[132px]">
                      {it.baseMaterialCode} ×{it.qty}
                    </span>
                    {inv && (
                      <span className="whitespace-nowrap font-mono text-[11.5px] tabular-nums text-slate-500">
                        可用{inv.availableQty} / 预占{inv.reservedQty}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        },
      },
      {
        id: 'slaCountdown',
        header: '15分钟SLA倒计时',
        size: 138,
        enableSorting: false,
        meta: { headerLabel: 'SLA倒计时', csvExport: false },
        cell: ({ row }) => {
          const f = row.original;
          if (f.status === 'STORE_PENDING_ACCEPT') {
            const rem = getRemainingSlaSeconds(f);
            const urgent = rem < 300;
            return (
              <div
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs font-bold tabular-nums ring-1 ring-inset ${
                  urgent
                    ? 'bg-[#FFF1F0] text-[#CB2634] ring-[#FFCCC7] animate-pulse'
                    : 'bg-[#F7F9FC] text-[#1D2129] ring-[#E5E8EF]'
                }`}
              >
                <Timer className="size-3.5" />
                {formatCountdownMMSS(rem)}
              </div>
            );
          }
          if (f.status === 'REROUTED_CLOSED') {
            const targetFo = f.reroutedToFulfillmentId
              ? foByIdMap.get(f.reroutedToFulfillmentId)
              : undefined;
            return targetFo ? (
              <div className="text-[11px]">
                <span className="text-slate-400">已改派大仓：</span>
                <DocLink
                  docNo={targetFo.fulfillmentNo}
                  docType="FULFILLMENT"
                  docId={targetFo.id}
                  size="xs"
                />
              </div>
            ) : (
              <span className="text-xs text-slate-400">已熔断关闭</span>
            );
          }
          return (
            <span className="text-xs text-[#4E5969]">
              {f.status === 'SHIPPED' ? 'SLA达标交付' : 'SLA内已接单'}
            </span>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '门店状态',
        size: 132,
        meta: { headerLabel: '状态' },
        cell: ({ row }) => {
          const m = FULFILLMENT_STATUS_META[row.original.status];
          return (
            <StatusPill
              tone={m.tone}
              dot
              pulse={row.original.status === 'STORE_PENDING_ACCEPT'}
            >
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '门店原子操作',
        size: 315,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const f = row.original;
          const outlet = outletByWhMap.get(f.physicalWarehouseId);
          if (f.status === 'SHIPPED') {
            return (
              <span className="text-[11.5px] font-medium text-[#4E5969]">
                已交付 {formatDateTime(f.shippedAt)}
              </span>
            );
          }
          const isPendingAccept = f.status === 'STORE_PENDING_ACCEPT';
          const isSlaExpired = isPendingAccept && getRemainingSlaSeconds(f) <= 0;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'accept',
                  label: isSlaExpired ? '已超SLA' : '门店接单',
                  tone: 'primary',
                  hidden: !isPendingAccept,
                  disabled: isSlaExpired,
                  disabledReason: 'SLA 接单倒计时已到期，禁止接单，请执行超时熔断重派',
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_STORE_ACCEPT',
                        fulfillmentId: f.id,
                        operator: outlet?.managerName ?? '门店店长',
                      },
                      { successTitle: '门店已接单备货' },
                    ),
                },
                {
                  key: 'reject',
                  label: '报缺拒单重派',
                  tone: 'danger',
                  hidden: !isPendingAccept,
                  onClick: () => {
                    setRejectTarget(f);
                    setRejectReason('OUT_OF_STOCK');
                  },
                },
                {
                  key: 'timeout-reroute',
                  label: '模拟超时熔断',
                  hidden: !isPendingAccept,
                  onClick: () => executeReroute(f, 'ACCEPT_TIMEOUT'),
                },
                {
                  key: 'store-ship',
                  label: '门店发货',
                  tone: 'primary',
                  hidden: f.status !== 'STORE_ACCEPTED',
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_STORE_SHIP',
                        fulfillmentId: f.id,
                        operator: outlet?.managerName ?? '门店店长',
                      },
                      { successTitle: '门店打包发货完成' },
                    ),
                },
                {
                  key: 'ready-pickup',
                  label: '备货待自提',
                  hidden: f.status !== 'STORE_ACCEPTED',
                  onClick: () =>
                    runAction(
                      {
                        type: 'FULFILLMENT_STORE_READY_PICKUP',
                        fulfillmentId: f.id,
                        operator: outlet?.managerName ?? '门店店长',
                      },
                      { successTitle: '自提备货就绪并生成核销码' },
                    ),
                },
                {
                  key: 'pickup-verify',
                  label: '核销自提',
                  tone: 'primary',
                  hidden: f.status !== 'STORE_READY_PICKUP',
                  onClick: () => {
                    setPickupTarget(f);
                    setPickupCodeInput(f.pickupVerifyCode ?? '');
                  },
                },
                {
                  key: 'inspect-reroute',
                  label: '查重派大仓单',
                  hidden: !(f.status === 'REROUTED_CLOSED' && f.reroutedToFulfillmentId),
                  onClick: () => {
                    const nextFo = foByIdMap.get(f.reroutedToFulfillmentId!);
                    if (nextFo) {
                      pushDrawer({
                        docType: 'FULFILLMENT',
                        docId: nextFo.id,
                        docNo: nextFo.fulfillmentNo,
                        label: '重派中心仓履约单',
                      });
                    }
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [outletByWhMap, logicalInventories, elapsedTick, foByIdMap, runAction, pushDrawer],
  );

  // Tab2 熔断审计列
  const auditColumns = useMemo<ColumnDef<StoreRejectRecord>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联主销售单',
        size: 168,
        meta: { mono: true, headerLabel: '销售单号' },
        cell: ({ row }) => {
          const ord = orderMap.get(row.original.orderId);
          return (
            <div className="space-y-0.5">
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
              />
              {ord && (
                <div className="text-[11px] text-slate-400">主单状态：{ord.status}（零掉单）</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'oldStoreFo',
        header: '原门店单 (REROUTED_CLOSED)',
        size: 210,
        meta: {
          mono: true,
          headerLabel: '原门店单',
          csvFormatter: (r: StoreRejectRecord) => `${r.fulfillmentNo} (${r.storeName})`,
        },
        cell: ({ row }) => (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <DocLink
                docNo={row.original.fulfillmentNo}
                docType="FULFILLMENT"
                docId={row.original.fulfillmentId}
              />
              <StatusPill tone="neutral" size="sm">
                REROUTED_CLOSED
              </StatusPill>
            </div>
            <div className="text-[11px] text-slate-500">{row.original.storeName}</div>
          </div>
        ),
      },
      {
        id: 'reasonCode',
        accessorKey: 'reasonCode',
        header: '熔断 / 拒单原因',
        size: 185,
        meta: { headerLabel: '拒单原因' },
        cell: ({ row }) => {
          const meta = STORE_REJECT_REASON_META[row.original.reasonCode];
          return (
            <div className="space-y-0.5">
              <StatusPill tone={meta.tone} dot size="sm">
                {meta.label}
              </StatusPill>
              <div className="text-[11px] text-slate-500">{row.original.reasonLabel}</div>
            </div>
          );
        },
      },
      {
        id: 'newWarehouseFo',
        header: '新中心大仓发货单',
        size: 215,
        meta: {
          mono: true,
          headerLabel: '重派新大仓单',
          csvFormatter: (r: StoreRejectRecord) => `${r.newFulfillmentNo} (${r.reroutedToWarehouseName})`,
        },
        cell: ({ row }) => {
          const newFo = foByIdMap.get(row.original.newFulfillmentId);
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                {row.original.newFulfillmentId ? (
                  <DocLink
                    docNo={row.original.newFulfillmentNo}
                    docType="FULFILLMENT"
                    docId={row.original.newFulfillmentId}
                  />
                ) : (
                  <span className="font-mono text-xs text-rose-600">无可用大仓</span>
                )}
                {newFo && (
                  <StatusPill tone={FULFILLMENT_STATUS_META[newFo.status].tone} size="sm">
                    {FULFILLMENT_STATUS_META[newFo.status].label}
                  </StatusPill>
                )}
              </div>
              <div className="text-[11px] font-medium text-[#1664FF]">
                {row.original.reroutedToWarehouseName}
              </div>
            </div>
          );
        },
      },
      {
        id: 'reserveVerify',
        header: '门店预占释放与大仓锁库验证',
        size: 235,
        enableSorting: false,
        meta: { headerLabel: '库存预占释放验证', csvExport: false },
        cell: ({ row }) => {
          const rec = row.original;
          const releaseLedgers = ledgers.filter(
            (l) =>
              l.eventType === 'RESERVE_RELEASE' &&
              (l.refDoc.docId === rec.fulfillmentId || l.refDoc.docNo === rec.fulfillmentNo),
          );
          const reserveLedgers = ledgers.filter(
            (l) =>
              l.eventType === 'ORDER_RESERVE' &&
              (l.refDoc.docId === rec.newFulfillmentId || l.refDoc.docNo === rec.newFulfillmentNo),
          );
          const releasedSum = releaseLedgers.reduce((s, l) => s + Math.abs(l.deltaReserved), 0);
          const reservedSum = reserveLedgers.reduce((s, l) => s + Math.abs(l.deltaReserved), 0);

          return (
            <div className="space-y-1 text-[11px]">
              <div className="inline-flex items-center gap-1 text-[#1664FF] font-medium">
                <ShieldCheck className="size-3.5" />
                <span>
                  店仓预占已释放{releasedSum > 0 ? ` (-${releasedSum}件)` : '（历史闭环验证）'}
                </span>
              </div>
              <div className="text-slate-500 tabular-nums">
                大仓已重新锁库{reservedSum > 0 ? ` (+${reservedSum}件)` : ' · 本单已拉黑原门店仓'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'rejectedAt',
        accessorKey: 'rejectedAt',
        header: '熔断改派时间',
        size: 145,
        meta: { mono: true, headerLabel: '改派时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.rejectedAt)}
          </span>
        ),
      },
    ],
    [orderMap, foByIdMap, ledgers],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="门店O2O发货与熔断重派看板"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/strategy/channel-pricing')}
            >
              配置门店SLA阈值
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                runAction(
                  { type: 'SIMULATE_PLATFORM_ORDER', preset: 'NORMAL', operator: '门店O2O看板' },
                  { successTitle: '已模拟同城O2O新单路由' },
                )
              }
            >
              <RefreshCw className="size-3.5" />
              模拟推单至体验店
            </Button>
          </>
        }
      />

      {/* 顶部 3 家强盛智联体验店切换卡 */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {storeCards.map((sc) => {
          const isSelected = selectedStoreWhId === sc.outlet.physicalWarehouseId;
          return (
            <button
              key={sc.outlet.id}
              type="button"
              onClick={() =>
                setSelectedStoreWhId((prev) =>
                  prev === sc.outlet.physicalWarehouseId ? 'ALL' : sc.outlet.physicalWarehouseId,
                )
              }
              className={`rounded-xl border bg-white p-4 text-left shadow-[var(--shadow-card)] transition-all ${
                isSelected
                  ? 'border-[#1664FF] ring-2 ring-[#1664FF]/25'
                  : 'border-slate-200/80 hover:border-slate-300 hover:shadow-md'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${
                        isSelected
                          ? 'bg-[#1664FF] text-white'
                          : 'bg-[#EEF4FF] text-[#1664FF]'
                      }`}
                    >
                      <Store className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {sc.outlet.name}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        店长 {sc.outlet.managerName} · {sc.outlet.businessHours} ·{' '}
                        <span className="font-mono">{sc.outlet.terminalCode}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <StatusPill tone={sc.outlet.o2oEnabled ? 'success' : 'neutral'} dot size="sm">
                  {sc.outlet.o2oEnabled ? 'O2O接单中' : '已暂停'}
                </StatusPill>
              </div>

              {/* 接单负荷进度条 + 15分钟SLA阈值提示 */}
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">
                    实时接单负荷：
                    <strong className="font-mono tabular-nums text-slate-800">
                      {sc.activeLoad} / {sc.outlet.maxConcurrentOrders} 单
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium tabular-nums text-amber-700 ring-1 ring-amber-200/80">
                    <Clock className="size-3" />
                    SLA熔断 {sc.slaMin} 分钟
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      sc.loadPct > 80 ? 'bg-[#CB2634]' : 'bg-[#1664FF]'
                    }`}
                    style={{ width: `${Math.max(6, sc.loadPct)}%` }}
                  />
                </div>
              </div>

              {/* 门店四项实时计数器 + 兜底大仓 */}
              <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-2.5 text-center">
                <div className="rounded-md bg-amber-50/70 py-1">
                  <div className="font-mono text-sm font-bold tabular-nums text-amber-700">
                    {sc.pendingAccept}
                  </div>
                  <div className="text-[11.5px] text-amber-700/80">待接单</div>
                </div>
                <div className="rounded-md bg-sky-50/70 py-1">
                  <div className="font-mono text-sm font-bold tabular-nums text-sky-700">
                    {sc.acceptedOrPickup}
                  </div>
                  <div className="text-[11.5px] text-sky-700/80">备货/自提</div>
                </div>
                <div className="rounded-md bg-emerald-50/70 py-1">
                  <div className="font-mono text-sm font-bold tabular-nums text-emerald-700">
                    {sc.shipped}
                  </div>
                  <div className="text-[11.5px] text-emerald-700/80">已交付</div>
                </div>
                <div className="rounded-md bg-rose-50/70 py-1">
                  <div className="font-mono text-sm font-bold tabular-nums text-rose-700">
                    {sc.rerouted}
                  </div>
                  <div className="text-[11.5px] text-rose-700/80">熔断改派</div>
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>兜底中心仓：{sc.fallbackWhName}</span>
                {isSelected && (
                  <span className="font-medium text-[#1664FF]">已选中（再次点击查全店）</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* 15分钟 SLA 实时倒计时状态栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E8EF] bg-[#F7F9FC] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D2129]">
            <Timer className="size-4 text-[#1664FF]" />
            <span>15分钟 SLA 熔断实时监护中</span>
          </span>
          <StatusPill tone={totalPendingAccept > 0 ? 'warning' : 'success'} dot pulse={totalPendingAccept > 0}>
            当前全网待接单 {formatNumber(totalPendingAccept)} 笔
          </StatusPill>
          <span className="text-slate-600">
            原子熔断规则：门店缺货拒单或超时未接 → <strong>立即释放门店预占</strong> →{' '}
            <strong>拉黑本单门店仓</strong> → <strong>强制重派区域中心大仓下发WMS</strong>
          </span>
        </div>
        {selectedStoreWhId !== 'ALL' && (
          <Button size="xs" variant="secondary" onClick={() => setSelectedStoreWhId('ALL')}>
            显示全部3家体验店
          </Button>
        )}
      </div>

      {/* 最近一次熔断改派原子对比横幅 */}
      {latestBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="size-4 text-[#1664FF] shrink-0" />
            <span className="font-semibold text-[#1D2129]">原子熔断重派闭环已执行：</span>
            <span className="text-slate-700">{latestBanner.storeName}（{latestBanner.reasonLabel}）</span>
            <DocLink
              docNo={latestBanner.oldFoNo}
              docType="FULFILLMENT"
              docId={latestBanner.oldFoId}
            />
            <StatusPill tone="neutral" size="sm">
              REROUTED_CLOSED
            </StatusPill>
            <ArrowRight className="size-3.5 text-[#1664FF]" />
            <span className="font-semibold text-[#1664FF]">{latestBanner.targetWarehouseName}</span>
            {latestBanner.newFoId && (
              <DocLink
                docNo={latestBanner.newFoNo}
                docType="FULFILLMENT"
                docId={latestBanner.newFoId}
              />
            )}
          </div>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setActiveTab('REROUTE_AUDIT')}
          >
            查看审计与预占释放验证
          </Button>
        </div>
      )}

      {/* 双 Tab：门店履约作业池 vs 熔断重派审计记录 */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'STORE_ORDERS' | 'REROUTE_AUDIT')}
      >
        <TabsList variant="underline">
          <TabsTrigger
            value="STORE_ORDERS"
            badge={storeFilteredFos.length}
            badgeTone={totalPendingAccept > 0 ? 'warning' : 'neutral'}
            icon={<Store />}
          >
            待接单 / 待自提 / 已发货门店单
          </TabsTrigger>
          <TabsTrigger
            value="REROUTE_AUDIT"
            badge={filteredRejectRecords.length}
            badgeTone="danger"
            icon={<AlertOctagon />}
          >
            门店拒单与超时熔断重派审计记录
          </TabsTrigger>
        </TabsList>

        {/* Tab1: 门店单列表 */}
        <TabsContent value="STORE_ORDERS" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: `全部 (${allStoreFulfillments.filter((f) => selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId).length})` },
                {
                  key: 'STORE_PENDING_ACCEPT',
                  label: `待门店接单 (${allStoreFulfillments.filter((f) => f.status === 'STORE_PENDING_ACCEPT' && (selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId)).length})`,
                },
                {
                  key: 'STORE_ACCEPTED',
                  label: `已接单备货 (${allStoreFulfillments.filter((f) => f.status === 'STORE_ACCEPTED' && (selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId)).length})`,
                },
                {
                  key: 'STORE_READY_PICKUP',
                  label: `待到店自提 (${allStoreFulfillments.filter((f) => f.status === 'STORE_READY_PICKUP' && (selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId)).length})`,
                },
                {
                  key: 'SHIPPED',
                  label: `已发货/已核销 (${allStoreFulfillments.filter((f) => f.status === 'SHIPPED' && (selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId)).length})`,
                },
                {
                  key: 'REROUTED_CLOSED',
                  label: `已熔断改派 (${allStoreFulfillments.filter((f) => f.status === 'REROUTED_CLOSED' && (selectedStoreWhId === 'ALL' || f.physicalWarehouseId === selectedStoreWhId)).length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setStatusFilter(chip.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  statusFilter === chip.key
                    ? 'bg-[#1664FF] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <ProTable
            tableId="fulfillment-store-o2o-orders"
            data={storeFilteredFos}
            columns={storeOrderColumns}
            getRowId={(f) => f.id}
            searchPlaceholder="搜索门店履约单号、销售单号、自提核销码或物料编码..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            pinnedLeft={['fulfillmentNo']}
            pinnedRight={['actions']}
            csvFileName="qiangsheng_store_o2o_orders"
            onRowClick={(f) =>
              pushDrawer({
                docType: 'FULFILLMENT',
                docId: f.id,
                docNo: f.fulfillmentNo,
                label: '门店O2O履约单',
              })
            }
          />
        </TabsContent>

        {/* Tab2: 门店拒单与超时熔断重派审计记录 */}
        <TabsContent value="REROUTE_AUDIT" className="space-y-4">
          {/* 可视化改派拓扑对比卡 */}
          {filteredRejectRecords.length > 0 && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {filteredRejectRecords.slice(0, 4).map((rec) => {
                const newFo = foByIdMap.get(rec.newFulfillmentId);
                return (
                  <Card key={rec.id} padding="md" className="border-slate-200/90">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <StatusPill
                        tone={STORE_REJECT_REASON_META[rec.reasonCode].tone}
                        dot
                        size="sm"
                      >
                        {STORE_REJECT_REASON_META[rec.reasonCode].label}
                      </StatusPill>
                      <span className="font-mono text-[11px] tabular-nums text-slate-400">
                        {formatDateTime(rec.rejectedAt)}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50/80 p-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] text-slate-400">原门店单 · 已熔断闭环</div>
                        <div className="mt-0.5 font-medium text-slate-800 truncate">
                          {rec.storeName.replace('强盛智联体验店·', '')}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <DocLink
                            docNo={rec.fulfillmentNo}
                            docType="FULFILLMENT"
                            docId={rec.fulfillmentId}
                            size="xs"
                          />
                          <StatusPill tone="neutral" size="sm">
                            REROUTED_CLOSED
                          </StatusPill>
                        </div>
                      </div>
                      <ArrowRight className="size-4 shrink-0 text-[#1664FF]" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] text-[#1664FF]">自动重派中心大仓</div>
                        <div className="mt-0.5 font-semibold text-[#1D2129] truncate">
                          {rec.reroutedToWarehouseName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          {rec.newFulfillmentId ? (
                            <DocLink
                              docNo={rec.newFulfillmentNo}
                              docType="FULFILLMENT"
                              docId={rec.newFulfillmentId}
                              size="xs"
                            />
                          ) : (
                            <span className="text-rose-600">转缺货池</span>
                          )}
                          {newFo && (
                            <StatusPill tone={FULFILLMENT_STATUS_META[newFo.status].tone} size="sm">
                              {FULFILLMENT_STATUS_META[newFo.status].label}
                            </StatusPill>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        关联主单：
                        <DocLink
                          docNo={rec.orderNo}
                          docType="SALES_ORDER"
                          docId={rec.orderId}
                          size="xs"
                        />
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ShieldCheck className="size-3.5" />
                        店仓预占释放 · 主单不掉单
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          <Card>
            <CardHeader
              bordered
              title={`熔断重派全量审计台账 (${filteredRejectRecords.length})`}
              description="每条熔断记录均可穿透联查原门店单、重派新中心仓发货单及门店逻辑仓 RESERVE_RELEASE 释放校验"
            />
            <CardContent className="p-0">
              {filteredRejectRecords.length === 0 ? (
                <EmptyState
                  compact
                  title="当前门店暂无熔断重派记录"
                  description="可在「门店履约作业池」点击「报缺拒单重派」或「模拟超时熔断」实时体验原子重派"
                />
              ) : (
                <ProTable
                  tableId="fulfillment-store-reroute-audit"
                  data={filteredRejectRecords}
                  columns={auditColumns}
                  getRowId={(r) => r.id}
                  csvFileName="qiangsheng_store_reroute_audit"
                  className="border-0 shadow-none rounded-none"
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 门店报缺拒单重派大仓弹窗 */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>门店报缺拒单 · 原子重派中心大仓</DialogTitle>
            <DialogDescription>
              原门店单 {rejectTarget?.fulfillmentNo} 将释放门店预占、置为 REROUTED_CLOSED，并自动重派区域中心大仓。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">门店拒单原因</label>
              <Select
                value={rejectReason}
                onValueChange={(v) => setRejectReason(v as StoreRejectReasonCode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OUT_OF_STOCK">门店实物缺货拒单（自动触发店仓报缺）</SelectItem>
                  <SelectItem value="DAMAGED_DISPLAY">门店仅剩柜台展机无法发新品</SelectItem>
                  <SelectItem value="CAPACITY_FULL">门店高峰期客流产能满载拒单</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {rejectTarget && (
              <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs text-[#1D2129]">
                自动兜底大仓：
                <strong>
                  {pwMap.get(
                    outletByWhMap.get(rejectTarget.physicalWarehouseId)
                      ?.fallbackCentralWarehouseId ?? 'WH-EC-SH',
                  )?.name ?? '区域中心仓'}
                </strong>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmRejectModal}>
              确认拒单并重派中心大仓
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 到店自提核销码弹窗 */}
      <Dialog open={Boolean(pickupTarget)} onOpenChange={(o) => !o && setPickupTarget(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>到店自提核销交付 · {pickupTarget?.fulfillmentNo}</DialogTitle>
            <DialogDescription>
              请核对买家出示的 6 位提货核销码；核销通过后将实扣店仓实物与预占、绑定SN并自动完结主订单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {pickupTarget?.pickupVerifyCode && (
              <div className="rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs text-[#1D2129] flex items-center justify-between">
                <span>买家端演示提货码：</span>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {pickupTarget.pickupVerifyCode}
                </span>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">输入自提核销码</label>
              <Input
                value={pickupCodeInput}
                onChange={(e) => setPickupCodeInput(e.target.value)}
                placeholder="输入提货核销码（输错可验证引擎拦截）"
                className="font-mono text-sm font-semibold tabular-nums"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPickupTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmPickupVerify}>
              <PackageCheck className="size-3.5" />
              核销并交付完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
