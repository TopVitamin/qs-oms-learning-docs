import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Clock,
  PauseCircle,
  Play,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  formatCents,
  formatDateTime,
  formatNumber,
  maskAddress,
  maskName,
  maskPhone,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { SalesOrder } from '@/types';
import {
  commitOrderMetadataPatch,
  formatRemainingDuration,
  ORDER_STATUS_META,
  OrderItemsSummary,
  OrderTagBadges,
  useOrderDispatch,
} from './shared';

export function HoldReauditPoolPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const journeyEvents = useOmsStore((s) => s.orders.journeyEvents);
  const shops = useOmsStore((s) => s.master.shops);
  const tags = useOmsStore((s) => s.master.tags);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  const [mainTab, setMainTab] = useState<'HOLD' | 'REAUDIT'>('HOLD');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tab1 Hold 筛选
  const [holdSearch, setHoldSearch] = useState('');
  const [holdFilters, setHoldFilters] = useState<Record<string, unknown>>({});

  // Tab2 复审筛选
  const [reauditSearch, setReauditSearch] = useState('');
  const [reauditStatusTab, setReauditStatusTab] = useState<string>('PENDING');

  // 延期 Hold 弹窗
  const [extendTarget, setExtendTarget] = useState<SalesOrder | null>(null);
  const [extendMinutes, setExtendMinutes] = useState<string>('120');
  const [extendNote, setExtendNote] = useState<string>('客服核实中，人工延长Hold暂存时间');

  // 判定刷单关闭二次确认弹窗
  const [scalperCancelTarget, setScalperCancelTarget] = useState<SalesOrder | null>(null);

  // 风控命中证据与原现值对比弹窗
  const [evidenceTarget, setEvidenceTarget] = useState<SalesOrder | null>(null);

  // 每30秒刷新自动释放倒计时
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((w) => [w.id, w])),
    [logicalWarehouses],
  );

  // Hold 池订单
  const holdOrders = useMemo(
    () => salesOrders.filter((o) => o.status === 'HOLD'),
    [salesOrders],
  );

  // 复审待核池与历史刷单关闭单
  const reauditPendingOrders = useMemo(
    () => salesOrders.filter((o) => o.status === 'REAUDIT'),
    [salesOrders],
  );
  const scalperClosedOrders = useMemo(
    () =>
      salesOrders.filter(
        (o) =>
          o.status === 'CANCELLED' &&
          (o.tags.includes('TAG_SCALPER_CONFIRMED') || o.tags.includes('TAG_SCALPER_SUSPECT')),
      ),
    [salesOrders],
  );

  // 过滤 Hold 列表
  const filteredHoldOrders = useMemo(() => {
    const q = holdSearch.trim().toLowerCase();
    const shopId = holdFilters.shopId as string | undefined;
    const holdReason = holdFilters.holdReasonCode as string | undefined;
    return holdOrders.filter((o) => {
      if (shopId && o.shopId !== shopId) return false;
      if (holdReason && o.holdReasonCode !== holdReason) return false;
      if (q) {
        const hay = [
          o.orderNo,
          o.platformOrderNo,
          o.buyerName,
          o.buyerRemark,
          o.sellerRemark,
          o.holdReasonLabel ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [holdOrders, holdSearch, holdFilters]);

  // 过滤复审列表
  const filteredReauditOrders = useMemo(() => {
    const base =
      reauditStatusTab === 'CLOSED_SCALPER'
        ? scalperClosedOrders
        : reauditStatusTab === 'ALL'
          ? [...reauditPendingOrders, ...scalperClosedOrders]
          : reauditPendingOrders;

    const q = reauditSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((o) =>
      [
        o.orderNo,
        o.platformOrderNo,
        o.buyerName,
        o.receiverAddress,
        o.reauditReason ?? '',
        ...o.items.map((i) => `${i.baseMaterialCode} ${i.materialName}`),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [reauditPendingOrders, scalperClosedOrders, reauditStatusTab, reauditSearch]);

  const holdFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'holdReasonCode',
        label: 'Hold原因',
        type: 'select',
        options: [
          { label: '大额或特殊备注核实', value: 'HOLD_HIGH_AMOUNT_OR_REMARK' },
          { label: '预售定金待尾款', value: 'HOLD_PRESALE_BALANCE' },
          { label: '付款15分钟缓冲', value: 'HOLD_PAY_BUFFER' },
          { label: '人工挂起', value: 'MANUAL_HOLD' },
        ],
      },
    ],
    [shops],
  );

  // 延期 Hold 执行
  const handleConfirmExtendHold = () => {
    if (!extendTarget) return;
    const mins = Math.max(15, parseInt(extendMinutes, 10) || 60);
    const baseTime =
      extendTarget.holdReleaseAt && new Date(extendTarget.holdReleaseAt).getTime() > Date.now()
        ? new Date(extendTarget.holdReleaseAt).getTime()
        : Date.now();
    const nextReleaseIso = new Date(baseTime + mins * 60_000).toISOString();

    const res = commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === extendTarget.id);
      if (!target) return { ok: false, message: '未找到订单' };
      target.holdReleaseAt = nextReleaseIso;
      if (extendNote.trim()) {
        target.sellerRemark = target.sellerRemark
          ? `${target.sellerRemark}；[延期+${mins}m] ${extendNote.trim()}`
          : `[延期+${mins}m] ${extendNote.trim()}`;
      }
      draft.orders.journeyEvents.push({
        id: `jev-ext-${Date.now()}`,
        orderId: target.id,
        stage: 'STRATEGY_HIT',
        title: `人工延期 Hold 暂存（+${mins} 分钟）`,
        detail: `新的预计自动释放时间：${formatDateTime(nextReleaseIso)}；备注：${extendNote.trim() || '无'}`,
        status: 'WARNING',
        linkedDocs: [
          {
            docType: 'SALES_ORDER',
            docId: target.id,
            docNo: target.orderNo,
            label: '销售订单',
          },
        ],
        operator: '审单专员',
        timestamp: new Date().toISOString(),
      });
      return {
        ok: true,
        message: `订单 ${target.orderNo} 自动释放时间已顺延至 ${formatDateTime(nextReleaseIso)}`,
        auditSummary: `延期 Hold 订单 ${target.orderNo} +${mins} 分钟`,
        orderId: target.id,
        orderNo: target.orderNo,
      };
    }, '审单专员');

    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? 'Hold 暂存已延期' : '延期失败',
      description: res.message,
    });
    if (res.ok) setExtendTarget(null);
  };

  // ==================== Tab 1：Hold 暂存池列定义 ====================

  const holdColumns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '订单号 / 店铺',
        size: 195,
        meta: { headerLabel: '订单号', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
              <div className="truncate text-[11px] text-slate-500">
                {shopMap.get(ord.shopId)?.name ?? ord.shopId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'holdReason',
        header: 'Hold 挂起原因',
        size: 230,
        meta: { headerLabel: 'Hold原因' },
        cell: ({ row }) => {
          const ord = row.original;
          const isPresale = ord.orderType === 'PRESALE_DEPOSIT';
          return (
            <div className="space-y-1">
              <StatusPill tone={isPresale ? 'special' : 'warning'} dot size="sm">
                {ord.holdReasonLabel ?? ord.holdReasonCode ?? '人工Hold暂存'}
              </StatusPill>
              {ord.holdReasonCode && (
                <div className="font-mono text-[11.5px] text-slate-400">{ord.holdReasonCode}</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'countdown',
        accessorFn: (o) => o.holdReleaseAt ?? '',
        header: '自动释放倒计时',
        size: 168,
        meta: { headerLabel: '自动释放倒计时', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          const rem = formatRemainingDuration(ord.holdReleaseAt, nowMs);
          return (
            <div className="space-y-0.5">
              <StatusPill tone={rem.tone} icon={<Clock />} size="sm">
                {rem.label}
              </StatusPill>
              {ord.holdReleaseAt && (
                <div className="font-mono text-[11.5px] tabular-nums text-slate-400">
                  释放点：{formatDateTime(ord.holdReleaseAt)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'remarks',
        header: '买家留言 / 卖家备注',
        size: 245,
        meta: { headerLabel: '买家留言与备注' },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="max-w-[235px] space-y-1 text-xs">
              {ord.buyerRemark ? (
                <div className="rounded border border-[#E5E8EF] bg-[#F7F9FC] px-2 py-1 text-[11px] text-[#1D2129]">
                  <span className="font-semibold">买家：</span>
                  {ord.buyerRemark}
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">无买家留言</span>
              )}
              {ord.sellerRemark && (
                <div className="truncate text-[11px] text-slate-500" title={ord.sellerRemark}>
                  备注：{ord.sellerRemark}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '商品明细 / 预占仓',
        size: 225,
        meta: { headerLabel: '商品与预占仓' },
        cell: ({ row }) => {
          const ord = row.original;
          const lwId = ord.items[0]?.assignedLogicalWarehouseId;
          const lw = lwId ? lwMap.get(lwId) : undefined;
          return (
            <div className="space-y-1">
              <OrderItemsSummary order={ord} />
              {lw && (
                <div className="font-mono text-[11.5px] text-slate-400">
                  暂锁预占：{lw.name} ({lw.code})
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '实付额',
        size: 112,
        meta: { headerLabel: '实付额', numeric: true, align: 'right' },
        cell: ({ row }) => <TableMoneyCell cents={row.original.paidAmountCents} />,
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        size: 155,
        meta: { headerLabel: '操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'release',
                  label: '提前释放',
                  tone: 'primary',
                  onClick: () =>
                    runAction(
                      { type: 'ORDER_RELEASE_HOLD', orderId: ord.id, operator: 'Hold池运营' },
                      { successTitle: '已提前释放 Hold 并重推履约' },
                    ),
                },
                {
                  key: 'extend',
                  label: '延期',
                  onClick: () => {
                    setExtendTarget(ord);
                    setExtendMinutes('120');
                    setExtendNote('等待核实确认，顺延释放窗口');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, lwMap, nowMs, runAction],
  );

  const holdBulkActions = useMemo<BulkActionItem<SalesOrder>[]>(
    () => [
      {
        key: 'bulk-release-hold',
        label: '批量提前释放Hold',
        icon: <Play />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_RELEASE_HOLD', orderId: r.id, operator: 'Hold池运营' },
            })),
            '批量提前释放Hold',
          );
          clear();
        },
      },
      {
        key: 'bulk-cancel-hold',
        label: '批量取消订单',
        icon: <XCircle />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_CANCEL', orderId: r.id, reason: 'Hold暂存期人工取消' },
            })),
            '批量取消Hold订单',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // ==================== Tab 2：复审待核池列定义 ====================

  const reauditTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'PENDING', label: '待人工复审', count: reauditPendingOrders.length, tone: 'danger' },
      { key: 'CLOSED_SCALPER', label: '已判刷单关闭', count: scalperClosedOrders.length, tone: 'neutral' },
      {
        key: 'ALL',
        label: '全部风控记录',
        count: reauditPendingOrders.length + scalperClosedOrders.length,
        tone: 'info',
      },
    ],
    [reauditPendingOrders.length, scalperClosedOrders.length],
  );

  const reauditColumns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '风控订单 / 状态',
        size: 195,
        meta: { headerLabel: '订单号', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          const isScalper = ord.tags.includes('TAG_SCALPER_SUSPECT');
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
                {isScalper && (
                  <StatusPill tone="danger" size="sm" pulse={ord.status === 'REAUDIT'} dot>
                    疑似黄牛
                  </StatusPill>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <StatusPill tone={ORDER_STATUS_META[ord.status].tone} size="sm">
                  {ORDER_STATUS_META[ord.status].label}
                </StatusPill>
                <span className="truncate">{shopMap.get(ord.shopId)?.name}</span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'evidence',
        header: '风控命中证据与策略规则',
        size: 280,
        meta: { headerLabel: '命中证据' },
        cell: ({ row }) => {
          const ord = row.original;
          const hitEvent = journeyEvents.find(
            (e) => e.orderId === ord.id && e.hitRuleCode && e.stage === 'STRATEGY_HIT',
          );
          return (
            <div className="max-w-[270px] space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {hitEvent?.hitRuleCode && (
                  <DocLink
                    docNo={hitEvent.hitRuleCode}
                    docType="STRATEGY_RULE"
                    docId={hitEvent.hitRuleId ?? hitEvent.hitRuleCode}
                    size="xs"
                  />
                )}
                <OrderTagBadges tagCodes={ord.tags} tagDefs={tags} maxVisible={2} />
              </div>
              <p className="line-clamp-2 text-[11px] leading-4 text-rose-700">
                {ord.reauditReason ?? hitEvent?.detail ?? '触发价格/商品异动或风控规则拦截'}
              </p>
            </div>
          );
        },
      },
      {
        id: 'comparison',
        header: '原现值对比（标准价 / 件数 / 实付）',
        size: 240,
        meta: { headerLabel: '原现值对比' },
        cell: ({ row }) => {
          const ord = row.original;
          const maxLineQty = Math.max(...ord.items.map((i) => i.qty), 0);
          const discountRatio =
            ord.goodsTotalCents > 0
              ? ((ord.goodsTotalCents - ord.paidAmountCents) / ord.goodsTotalCents) * 100
              : 0;
          return (
            <div className="space-y-1 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">单品最大件数：</span>
                <span
                  className={
                    maxLineQty >= 10
                      ? 'font-mono font-semibold text-rose-600'
                      : 'font-mono text-slate-800'
                  }
                >
                  {formatNumber(maxLineQty)} 件 {maxLineQty >= 10 ? '(≥10件红线)' : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">标准价 → 实付：</span>
                <span className="font-mono text-slate-800">
                  {formatCents(ord.goodsTotalCents)} →{' '}
                  <strong className="text-[#1664FF]">{formatCents(ord.paidAmountCents)}</strong>
                </span>
              </div>
              {discountRatio > 0 && (
                <div className="text-[11.5px] text-[#CB2634]">
                  价差偏离：-{discountRatio.toFixed(1)}%
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'buyerAndStock',
        header: '买家与暂锁预占库存',
        size: 215,
        meta: { headerLabel: '买家与暂锁库存' },
        cell: ({ row }) => {
          const ord = row.original;
          const totalQty = ord.items.reduce((s, i) => s + i.qty, 0);
          const lwId = ord.items[0]?.assignedLogicalWarehouseId;
          const lw = lwId ? lwMap.get(lwId) : undefined;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {maskName(ord.buyerName, settings.maskCustomerName)}{' '}
                <span className="font-mono text-[11px] text-slate-500">
                  {settings.maskCustomerPhone
                    ? maskPhone(ord.buyerPhoneMasked, true)
                    : ord.buyerPhonePlain ?? ord.buyerPhoneMasked}
                </span>
              </div>
              <div className="truncate text-[11px] text-slate-500 max-w-[205px]">
                {maskAddress(ord.receiverAddress, settings.maskCustomerName || settings.maskCustomerPhone)}
              </div>
              <div className="text-[11px] tabular-nums text-[#4E5969]">
                {ord.status === 'REAUDIT'
                  ? `已暂锁 ${lw?.name ?? '大仓'} ${formatNumber(totalQty)} 件`
                  : '预占库存已全额释放'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '风控裁决',
        enableSorting: false,
        size: 180,
        meta: { headerLabel: '操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'approve',
                  label: '复核放行',
                  tone: 'primary',
                  hidden: ord.status !== 'REAUDIT',
                  onClick: () =>
                    runAction(
                      {
                        type: 'ORDER_REAUDIT_APPROVE',
                        orderId: ord.id,
                        operator: '风控复审专员',
                      },
                      { successTitle: '复审放行通过，已寻仓生履约单' },
                    ),
                },
                {
                  key: 'scalper',
                  label: '判刷单',
                  tone: 'danger',
                  hidden: ord.status !== 'REAUDIT',
                  onClick: () => setScalperCancelTarget(ord),
                },
                {
                  key: 'evidence',
                  label: '证据',
                  onClick: () => setEvidenceTarget(ord),
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, lwMap, tags, journeyEvents, runAction],
  );

  const reauditBulkActions = useMemo<BulkActionItem<SalesOrder>[]>(
    () => [
      {
        key: 'bulk-reaudit-approve',
        label: '批量复核放行',
        icon: <CheckCircle2 />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_REAUDIT_APPROVE', orderId: r.id, operator: '风控主管' },
            })),
            '批量人工复核放行',
          );
          clear();
        },
      },
      {
        key: 'bulk-reaudit-scalper',
        label: '批量判定刷单关闭并释库',
        icon: <ShieldAlert />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_REAUDIT_CANCEL_SCALPER', orderId: r.id, operator: '风控主管' },
            })),
            '批量判定刷单关闭',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // 同买家/同址历史关联订单（用于风控证据弹窗）
  const sameBuyerHistory = useMemo(() => {
    if (!evidenceTarget) return [];
    return salesOrders.filter(
      (o) =>
        o.buyerId === evidenceTarget.buyerId ||
        o.receiverAddress === evidenceTarget.receiverAddress,
    );
  }, [evidenceTarget, salesOrders]);

  return (
    <div className="space-y-4">
      <PageHeader title="Hold单与复审待核池" />

      {/* 双 Tab 工作区 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as 'HOLD' | 'REAUDIT')}>
          <TabsList variant="underline">
            <TabsTrigger
              value="HOLD"
              icon={<PauseCircle />}
              badge={holdOrders.length}
              badgeTone="warning"
            >
              Hold 暂存池
            </TabsTrigger>
            <TabsTrigger
              value="REAUDIT"
              icon={<ShieldAlert />}
              badge={reauditPendingOrders.length}
              badgeTone={reauditPendingOrders.length > 0 ? 'danger' : 'neutral'}
            >
              复审待核池（疑似黄牛 / 异动）
            </TabsTrigger>
          </TabsList>

          <TabsContent value="HOLD" className="mt-4">
            <ProTable
              tableId="orders-hold-pool"
              data={filteredHoldOrders}
              columns={holdColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索订单号、买家留言、备注或Hold原因..."
              searchValue={holdSearch}
              onSearchChange={setHoldSearch}
              filterFields={holdFilterFields}
              filterValues={holdFilters}
              onFilterChange={setHoldFilters}
              onResetFilters={() => {
                setHoldSearch('');
                setHoldFilters({});
              }}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={holdBulkActions}
              enableCsvExport
              csvFileName="强盛科技_Hold暂存池"
              onRowClick={(ord) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: ord.id,
                  docNo: ord.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="当前 Hold 暂存池已清空"
              emptyDescription="在「零售主订单」手工建单并填写买家备注或实付≥¥3,000，即可触发 Hold 规则进入本池。"
            />
          </TabsContent>

          <TabsContent value="REAUDIT" className="mt-4">
            <ProTable
              tableId="orders-reaudit-pool"
              data={filteredReauditOrders}
              columns={reauditColumns}
              getRowId={(r) => r.id}
              statusTabs={reauditTabs}
              activeStatusTab={reauditStatusTab}
              onStatusTabChange={setReauditStatusTab}
              searchPlaceholder="搜索风控单号、买家姓名、地址或SKU..."
              searchValue={reauditSearch}
              onSearchChange={setReauditSearch}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={reauditBulkActions}
              enableCsvExport
              csvFileName="强盛科技_复审待核风控池"
              onRowClick={(ord) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: ord.id,
                  docNo: ord.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="当前无待复审风控单"
              emptyDescription="可在顶栏「业务演练模拟器」运行剧本①-D（疑似黄牛风控拦截单）即时演练复审裁决与释库闭环。"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 弹窗1：延期 Hold */}
      <Dialog
        open={Boolean(extendTarget)}
        onOpenChange={(open) => {
          if (!open) setExtendTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>延期 Hold 自动释放时间</DialogTitle>
            <DialogDescription>
              订单 <span className="font-mono">{extendTarget?.orderNo}</span>，当前预计释放：
              {formatDateTime(extendTarget?.holdReleaseAt)}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">顺延时长</label>
              <Select value={extendMinutes} onValueChange={setExtendMinutes}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">顺延 30 分钟</SelectItem>
                  <SelectItem value="120">顺延 2 小时</SelectItem>
                  <SelectItem value="360">顺延 6 小时</SelectItem>
                  <SelectItem value="1440">顺延 24 小时</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">延期原因说明</label>
              <Input
                inputSize="sm"
                value={extendNote}
                onChange={(e) => setExtendNote(e.target.value)}
                placeholder="填写核实中/等客户确认等原因"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setExtendTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmExtendHold}>
              确认延期
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗2：判定刷单关闭并释放预占库存 */}
      <Dialog
        open={Boolean(scalperCancelTarget)}
        onOpenChange={(open) => {
          if (!open) setScalperCancelTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>确认判定为黄牛刷单并关闭订单？</DialogTitle>
            <DialogDescription>
              单号 <span className="font-mono font-semibold">{scalperCancelTarget?.orderNo}</span> 将置为{' '}
              <span className="font-mono text-rose-600">CANCELLED</span>，自动追加{' '}
              <span className="font-mono">TAG_SCALPER_CONFIRMED</span> 标签，并原子释放全部暂锁预占库存恢复店铺可售镜像。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="rounded-lg border border-rose-200/80 bg-rose-50/60 p-3 text-xs text-rose-900">
              <div className="font-semibold">风控命中原因：</div>
              <div className="mt-1">{scalperCancelTarget?.reauditReason}</div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200/80">
              <table className="w-full min-w-[420px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="px-3 py-1.5 text-left">将释放预占物料</th>
                    <th className="px-3 py-1.5 text-left">当前锁库逻辑仓</th>
                    <th className="px-3 py-1.5 text-right">释放件数</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scalperCancelTarget?.items.map((item) => (
                    <tr key={item.lineId}>
                      <td className="px-3 py-1.5">
                        <span className="font-mono font-medium">{item.baseMaterialCode}</span>{' '}
                        <span className="text-slate-500">{item.materialName}</span>
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                        {item.assignedLogicalWarehouseId ?? '未锁仓'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums text-[#1D2129]">
                        +{formatNumber(item.qty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setScalperCancelTarget(null)}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!scalperCancelTarget) return;
                const res = runAction(
                  {
                    type: 'ORDER_REAUDIT_CANCEL_SCALPER',
                    orderId: scalperCancelTarget.id,
                    operator: '风控复审主管',
                  },
                  { successTitle: '已判定刷单关闭并释放预占库存' },
                );
                if (res.ok) setScalperCancelTarget(null);
              }}
            >
              <ShieldAlert />
              确认判定刷单关闭并释库
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗3：风控证据与原现值对比 */}
      <Dialog
        open={Boolean(evidenceTarget)}
        onOpenChange={(open) => {
          if (!open) setEvidenceTarget(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              风控复审证据与原现值核对 ·{' '}
              <span className="font-mono text-[#1664FF]">{evidenceTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              展示策略引擎命中的原始阈值与订单实际值对比，以及该买家/同址关联订单记录。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="rounded-lg border border-rose-200/80 bg-rose-50/50 p-3 text-xs text-rose-900">
              <div className="font-semibold">策略命中摘要</div>
              <div className="mt-1">
                {evidenceTarget?.reauditReason ?? '命中黄牛防刷或价格异动风控规则'}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">原商品标准总额</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                  {formatCents(evidenceTarget?.goodsTotalCents)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">当前买家实付额</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[#1664FF]">
                  {formatCents(evidenceTarget?.paidAmountCents)}
                </div>
              </div>
              <div className="rounded-lg border border-rose-200/70 bg-rose-50/40 p-3">
                <div className="text-[11px] text-rose-600">单品购买件数 vs 限购红线</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-rose-700">
                  {formatNumber(
                    Math.max(...(evidenceTarget?.items.map((i) => i.qty) ?? [0])),
                  )}{' '}
                  件 / 阈值 10 件
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-700">
                同买家 / 同收货地址关联记录（{sameBuyerHistory.length} 笔）
              </div>
              <div className="space-y-1.5">
                {sameBuyerHistory.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
                      <StatusPill tone={ORDER_STATUS_META[ord.status].tone} size="sm">
                        {ORDER_STATUS_META[ord.status].label}
                      </StatusPill>
                      <span className="text-slate-500">{formatDateTime(ord.createdAt)}</span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatCents(ord.paidAmountCents)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEvidenceTarget(null)}>
              关闭
            </Button>
            {evidenceTarget?.status === 'REAUDIT' && (
              <>
                <Button
                  variant="danger"
                  onClick={() => {
                    const target = evidenceTarget;
                    setEvidenceTarget(null);
                    setScalperCancelTarget(target);
                  }}
                >
                  判定刷单关闭
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (!evidenceTarget) return;
                    const res = runAction(
                      {
                        type: 'ORDER_REAUDIT_APPROVE',
                        orderId: evidenceTarget.id,
                        operator: '风控复审专员',
                      },
                      { successTitle: '复审放行通过' },
                    );
                    if (res.ok) setEvidenceTarget(null);
                  }}
                >
                  人工复核放行
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
