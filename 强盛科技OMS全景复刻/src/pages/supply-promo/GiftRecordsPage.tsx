import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowRightLeft,
  ExternalLink,
  Gauge,
  Gift,
  PlusCircle,
  Power,
  Sliders,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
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
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  AnyStrategyAction,
  GiftGrantLedger,
  GwpPromotionAction,
  StrategyRule,
} from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  FormField,
  GWP_GRANT_MODE_META,
  MeterBar,
  useSupplyPromoDispatch,
} from './supplyPromoUtils';

interface GwpQuotaBoardItem {
  rule: StrategyRule<GwpPromotionAction>;
  action: GwpPromotionAction;
  quotaLimit: number;
  grantedCount: number;
  remainingQty: number;
  usedPercent: number;
  remainPercent: number;
  warnThresholdPercent: number;
  quotaStatus: 'HEALTHY' | 'LOW_WARNING' | 'EXHAUSTED' | 'DISABLED';
  ledgerCount: number;
  fallbackCount: number;
  primaryGiftAvail: number;
  fallbackGiftAvail: number;
}

const QUOTA_STATUS_META: Record<
  GwpQuotaBoardItem['quotaStatus'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  HEALTHY: { label: '名额充裕', tone: 'success' },
  LOW_WARNING: { label: '低于预警线', tone: 'warning' },
  EXHAUSTED: { label: '名额已耗尽', tone: 'danger' },
  DISABLED: { label: '规则已停用', tone: 'neutral' },
};

export default function GiftRecordsPage() {
  const navigate = useNavigate();
  const giftGrantLedgers = useOmsStore((s) => s.supplyPromo.giftGrantLedgers);
  const strategies = useOmsStore((s) => s.strategies);
  const alertRules = useOmsStore((s) => s.ops.alertRules);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const shops = useOmsStore((s) => s.master.shops);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);

  const dispatchAction = useSupplyPromoDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'ledger' | 'quota'>('ledger');
  const [ledgerTab, setLedgerTab] = useState('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerFilters, setLedgerFilters] = useState<Record<string, unknown>>({});

  // 流水详情抽屉
  const [selectedLedgerId, setSelectedLedgerId] = useState<string | null>(null);

  // 追加名额弹窗
  const [quotaModalRuleId, setQuotaModalRuleId] = useState<string | null>(null);
  const [addQuotaQty, setAddQuotaQty] = useState(50);

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const orderMap = useMemo(
    () => new Map(salesOrders.map((o) => [o.id, o])),
    [salesOrders],
  );

  // 动态获取全网正品逻辑仓某物料可用库存合计
  const goodAvailByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of logicalInventories) {
      if (inv.logicalType !== 'GOOD_SUPPLY') continue;
      map.set(inv.baseMaterialCode, (map.get(inv.baseMaterialCode) ?? 0) + inv.availableQty);
    }
    return map;
  }, [logicalInventories]);

  // 读取 ALR-011 GWP余量预警阈值（默认 20%）
  const gwpWarnPercent = useMemo(() => {
    const r = alertRules.find((a) => a.alertType === 'ALERT_GIFT_QUOTA_LOW');
    return r?.thresholdValue ?? 20;
  }, [alertRules]);

  // Tab2 名额预警看板数据源（实时从 state.strategies 中派生）
  const gwpBoardItems = useMemo<GwpQuotaBoardItem[]>(() => {
    const gwpRules = strategies
      .filter((r): r is StrategyRule<GwpPromotionAction> => r.category === 'GWP_PROMOTION')
      .sort((a, b) => a.priority - b.priority);

    return gwpRules.map((rule) => {
      const action = rule.action;
      const quotaLimit = Math.max(0, action.quotaLimit ?? 0);
      const grantedCount = Math.max(0, action.grantedCount ?? 0);
      const remainingQty = Math.max(0, quotaLimit - grantedCount);
      const usedPercent =
        quotaLimit > 0 ? Math.min(100, Math.round((grantedCount / quotaLimit) * 100)) : 100;
      const remainPercent =
        quotaLimit > 0 ? Math.max(0, Math.round((remainingQty / quotaLimit) * 100)) : 0;

      let quotaStatus: GwpQuotaBoardItem['quotaStatus'] = 'HEALTHY';
      if (!rule.enabled) {
        quotaStatus = 'DISABLED';
      } else if (remainingQty <= 0) {
        quotaStatus = 'EXHAUSTED';
      } else if (remainPercent <= gwpWarnPercent) {
        quotaStatus = 'LOW_WARNING';
      }

      const ruleLedgers = giftGrantLedgers.filter(
        (g) => g.ruleId === rule.id || g.ruleCode === rule.code,
      );
      const primaryCode = action.gifts?.[0]?.baseMaterialCode;
      const fallbackCode = action.gifts?.[0]?.fallbackMaterialCode;

      return {
        rule,
        action,
        quotaLimit,
        grantedCount,
        remainingQty,
        usedPercent,
        remainPercent,
        warnThresholdPercent: gwpWarnPercent,
        quotaStatus,
        ledgerCount: ruleLedgers.length,
        fallbackCount: ruleLedgers.filter((g) => g.usedFallbackGift).length,
        primaryGiftAvail: primaryCode ? goodAvailByMaterial.get(primaryCode) ?? 0 : 0,
        fallbackGiftAvail: fallbackCode ? goodAvailByMaterial.get(fallbackCode) ?? 0 : 0,
      };
    });
  }, [strategies, giftGrantLedgers, gwpWarnPercent, goodAvailByMaterial]);

  // 顶部 4 枚 KPI
  const kpi = useMemo(() => {
    const enabledRules = gwpBoardItems.filter((b) => b.rule.enabled).length;
    const totalGrantedQty = giftGrantLedgers.reduce((s, g) => s + g.qty, 0);
    const fallbackCount = giftGrantLedgers.filter((g) => g.usedFallbackGift).length;
    const warningRules = gwpBoardItems.filter(
      (b) => b.quotaStatus === 'LOW_WARNING' || b.quotaStatus === 'EXHAUSTED',
    ).length;
    return {
      enabledRules,
      totalRules: gwpBoardItems.length,
      ledgerCount: giftGrantLedgers.length,
      totalGrantedQty,
      fallbackCount,
      warningRules,
    };
  }, [gwpBoardItems, giftGrantLedgers]);

  // Tab1 流水筛选与状态 Tab
  const ledgerStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部发放流水', count: giftGrantLedgers.length },
      {
        key: 'PRIMARY',
        label: '主赠品正常发放',
        count: giftGrantLedgers.filter((g) => !g.usedFallbackGift).length,
        tone: 'success',
      },
      {
        key: 'FALLBACK',
        label: '主赠缺货降级备品',
        count: giftGrantLedgers.filter((g) => Boolean(g.usedFallbackGift)).length,
        tone: 'warning',
      },
    ],
    [giftGrantLedgers],
  );

  const ledgerFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'ruleCode',
        label: '命中赠品策略',
        type: 'select',
        options: gwpBoardItems.map((b) => ({
          label: `${b.rule.code} · ${b.rule.name}`,
          value: b.rule.code,
        })),
      },
      {
        key: 'shopId',
        label: '成交店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
    ],
    [gwpBoardItems, shops],
  );

  const filteredLedgers = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const ruleFilter = ledgerFilters.ruleCode as string | undefined;
    const shopFilter = ledgerFilters.shopId as string | undefined;
    return giftGrantLedgers.filter((g) => {
      if (ledgerTab === 'PRIMARY' && g.usedFallbackGift) return false;
      if (ledgerTab === 'FALLBACK' && !g.usedFallbackGift) return false;
      if (ruleFilter && ruleFilter !== 'ALL' && g.ruleCode !== ruleFilter) return false;
      if (shopFilter && shopFilter !== 'ALL' && g.shopId !== shopFilter) return false;
      if (!q) return true;
      return (
        g.orderNo.toLowerCase().includes(q) ||
        g.ruleCode.toLowerCase().includes(q) ||
        g.ruleName.toLowerCase().includes(q) ||
        g.giftMaterialCode.toLowerCase().includes(q) ||
        g.giftMaterialName.toLowerCase().includes(q)
      );
    });
  }, [giftGrantLedgers, ledgerTab, ledgerFilters, ledgerSearch]);

  // ==================== 实时回写 strategies：追加名额 & 启停规则 ====================
  const openAddQuotaModal = (ruleId: string) => {
    setQuotaModalRuleId(ruleId);
    setAddQuotaQty(50);
  };

  const handleConfirmAddQuota = () => {
    if (!quotaModalRuleId) return;
    const item = gwpBoardItems.find((b) => b.rule.id === quotaModalRuleId);
    if (!item) return;
    const delta = Math.round(addQuotaQty);
    if (!Number.isFinite(delta) || delta <= 0) {
      pushToast({ tone: 'error', title: '名额数量无效', description: '追加名额必须为正整数' });
      return;
    }

    const updatedRule: StrategyRule<AnyStrategyAction> = {
      ...item.rule,
      action: {
        ...item.action,
        quotaLimit: item.quotaLimit + delta,
      },
    };
    const res = dispatchAction(
      { type: 'STRATEGY_SAVE_RULE', rule: updatedRule, operator: '大促赠品运营' },
      { successTitle: `已实时追加 +${delta} 个赠品名额` },
    );
    if (res.ok) {
      setQuotaModalRuleId(null);
    }
  };

  const handleToggleGwpRule = (rule: StrategyRule<GwpPromotionAction>, nextEnabled: boolean) => {
    dispatchAction(
      {
        type: 'STRATEGY_TOGGLE',
        ruleId: rule.id,
        enabled: nextEnabled,
        operator: '大促赠品运营',
      },
      {
        successTitle: nextEnabled
          ? `赠品策略 ${rule.code} 已实时启用`
          : `赠品策略 ${rule.code} 已实时停用`,
      },
    );
  };

  // ==================== Tab1 流水列定义 ====================
  const ledgerColumns = useMemo<ColumnDef<GiftGrantLedger, unknown>[]>(
    () => [
      {
        id: 'rankIndex',
        accessorKey: 'rankIndex',
        header: '命中名次',
        size: 100,
        meta: { align: 'center', mono: true, headerLabel: '第N名' },
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#1664FF] ring-1 ring-inset ring-[#BFD5FF]">
            <Trophy className="size-3 text-[#1664FF]" />#{row.original.rankIndex}
          </span>
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联销售订单',
        size: 175,
        meta: { mono: true, headerLabel: '关联订单' },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
            label="销售订单"
          />
        ),
      },
      {
        id: 'rule',
        accessorKey: 'ruleCode',
        header: '命中 GWP 策略规则',
        size: 260,
        meta: { headerLabel: '命中策略规则' },
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <DocLink
                docNo={row.original.ruleCode}
                docType="STRATEGY_RULE"
                docId={row.original.ruleId}
                label={row.original.ruleName}
                size="xs"
              />
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-600" title={row.original.ruleName}>
              {row.original.ruleName}
            </div>
          </div>
        ),
      },
      {
        id: 'giftMaterial',
        accessorKey: 'giftMaterialCode',
        header: '实发赠品物料',
        size: 235,
        meta: { headerLabel: '赠品物料' },
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900">
              {row.original.giftMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {row.original.giftMaterialName}
            </div>
          </div>
        ),
      },
      {
        id: 'fallbackFlag',
        accessorKey: 'usedFallbackGift',
        header: '发放类型 / 备品降级',
        size: 165,
        meta: {
          headerLabel: '降级备品标记',
          csvFormatter: (r: GiftGrantLedger) => (r.usedFallbackGift ? '主赠缺货降级备品' : '主赠品直发'),
        },
        cell: ({ row }) =>
          row.original.usedFallbackGift ? (
            <StatusPill tone="warning" dot size="sm">
              <ArrowRightLeft className="size-3" />
              主赠缺货降级备品
            </StatusPill>
          ) : (
            <StatusPill tone="success" dot size="sm">
              主赠品正常发放
            </StatusPill>
          ),
      },
      {
        id: 'qty',
        accessorKey: 'qty',
        header: '赠品件数',
        size: 95,
        meta: { numeric: true, headerLabel: '赠品件数' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
            ×{formatNumber(row.original.qty)}
          </span>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '成交店铺',
        size: 155,
        meta: {
          headerLabel: '成交店铺',
          csvFormatter: (r: GiftGrantLedger) => shopMap.get(r.shopId)?.name ?? r.shopId,
        },
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">
            {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
          </span>
        ),
      },
      {
        id: 'grantedAt',
        accessorKey: 'grantedAt',
        header: '命中发放时间',
        size: 150,
        meta: { mono: true, headerLabel: '发放时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.grantedAt, true)}
          </span>
        ),
      },
    ],
    [shopMap],
  );

  // 选中的流水详情与对应规则/订单
  const selectedLedger = useMemo(
    () => giftGrantLedgers.find((g) => g.id === selectedLedgerId) ?? null,
    [giftGrantLedgers, selectedLedgerId],
  );
  const selectedLedgerRule = useMemo(
    () =>
      selectedLedger
        ? gwpBoardItems.find(
            (b) => b.rule.id === selectedLedger.ruleId || b.rule.code === selectedLedger.ruleCode,
          )
        : undefined,
    [gwpBoardItems, selectedLedger],
  );
  const selectedLedgerOrder = useMemo(
    () => (selectedLedger ? orderMap.get(selectedLedger.orderId) : undefined),
    [orderMap, selectedLedger],
  );

  const quotaTarget = useMemo(
    () => gwpBoardItems.find((b) => b.rule.id === quotaModalRuleId) ?? null,
    [gwpBoardItems, quotaModalRuleId],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="GWP赠品发放与名额台账"
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/strategy/gwp-gifts')}
          >
            <Sliders />
            前往 GWP 策略编排器
            <ExternalLink className="size-3" />
          </Button>
        }
      />

      {/* 2 Tab 主工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as typeof mainTab)}>
          <TabsList variant="underline">
            <TabsTrigger value="ledger" icon={<Gift />} badge={giftGrantLedgers.length}>
              赠品发放流水 (GiftGrantLedger)
            </TabsTrigger>
            <TabsTrigger
              value="quota"
              icon={<Gauge />}
              badge={gwpBoardItems.length}
              badgeTone={kpi.warningRules > 0 ? 'danger' : 'special'}
            >
              名额预警与热控看板
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: GiftGrantLedger 赠品发放流水 */}
          <TabsContent value="ledger">
            <ProTable
              tableId="supply-promo-gift-grant-ledgers"
              data={filteredLedgers}
              columns={ledgerColumns}
              getRowId={(r) => r.id}
              statusTabs={ledgerStatusTabs}
              activeStatusTab={ledgerTab}
              onStatusTabChange={setLedgerTab}
              searchPlaceholder="搜索关联订单号、GWP规则编码/名称、赠品物料..."
              searchValue={ledgerSearch}
              onSearchChange={setLedgerSearch}
              filterFields={ledgerFilterFields}
              filterValues={ledgerFilters}
              onFilterChange={setLedgerFilters}
              onResetFilters={() => {
                setLedgerFilters({});
                setLedgerSearch('');
                setLedgerTab('ALL');
              }}
              pinnedLeft={['rankIndex', 'orderNo']}
              csvFileName="强盛科技_GWP赠品发放流水台账"
              onRowClick={(r) => setSelectedLedgerId(r.id)}
              emptyTitle="暂无赠品发放流水"
              emptyDescription="可在顶栏「业务演练模拟器」执行「大促前M名加赠单」，实时观察此处新增发放流水与名次递进。"
            />
          </TabsContent>

          {/* Tab 2: 名额预警看板 */}
          <TabsContent value="quota" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2.5 text-xs text-[#1D2129]">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
                <span>
                  本看板直接双向绑定 <code className="font-mono font-semibold">useOmsStore.strategies</code> 中所有{' '}
                  <strong>GWP_PROMOTION</strong> 规则。点击「一键追加名额」或切换「启停开关」将立即热生效，下一次通过顶栏模拟器下单即刻生效！
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#1664FF]">
                当前余量预警线：≤ {gwpWarnPercent}%
              </span>
            </div>

            {/* 精密名额监控卡片网格 */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {gwpBoardItems.map((item) => {
                const modeMeta = GWP_GRANT_MODE_META[item.action.grantMode] ?? {
                  label: item.action.grantMode,
                  tone: 'info',
                };
                const statusMeta = QUOTA_STATUS_META[item.quotaStatus];
                const barTone =
                  item.quotaStatus === 'EXHAUSTED'
                    ? 'danger'
                    : item.quotaStatus === 'LOW_WARNING'
                      ? 'warning'
                      : item.quotaStatus === 'DISABLED'
                        ? 'info'
                        : 'special';
                const primaryGift = item.action.gifts?.[0];

                return (
                  <Card
                    key={item.rule.id}
                    padding="md"
                    className={
                      item.quotaStatus === 'LOW_WARNING' || item.quotaStatus === 'EXHAUSTED'
                        ? 'border-amber-300/90 ring-1 ring-amber-200/70'
                        : undefined
                    }
                  >
                    <div className="space-y-3.5">
                      {/* 顶部标题 + 状态 + 实时启停开关 */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <DocLink
                              docNo={item.rule.code}
                              docType="STRATEGY_RULE"
                              docId={item.rule.id}
                              label={item.rule.name}
                            />
                            <StatusPill tone={modeMeta.tone} size="sm">
                              {modeMeta.label}
                            </StatusPill>
                            <StatusPill
                              tone={statusMeta.tone}
                              dot
                              pulse={item.quotaStatus === 'EXHAUSTED' || item.quotaStatus === 'LOW_WARNING'}
                              size="sm"
                            >
                              {statusMeta.label}
                            </StatusPill>
                          </div>
                          <h3 className="mt-1.5 text-[14px] font-semibold text-slate-900">
                            {item.rule.name}
                          </h3>
                          <p className="mt-0.5 text-xs leading-5 text-slate-500">
                            {item.rule.description}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5">
                          <span className="text-[11px] font-medium text-slate-600">
                            {item.rule.enabled ? '启用中' : '已停用'}
                          </span>
                          <Switch
                            size="sm"
                            checked={item.rule.enabled}
                            onCheckedChange={(checked) => handleToggleGwpRule(item.rule, checked)}
                            aria-label={`切换策略 ${item.rule.code} 启停`}
                          />
                        </div>
                      </div>

                      {/* 三项核心名额数值 */}
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="rounded-lg bg-slate-50 px-3 py-2">
                          <div className="text-[11px] text-slate-400">总名额上限</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {formatNumber(item.quotaLimit)}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#EEF4FF] px-3 py-2">
                          <div className="text-[11px] text-[#1664FF]">已发放名额</div>
                          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#1664FF]">
                            {formatNumber(item.grantedCount)}
                          </div>
                        </div>
                        <div
                          className={
                            item.quotaStatus === 'EXHAUSTED'
                              ? 'rounded-lg bg-rose-50 px-3 py-2'
                              : item.quotaStatus === 'LOW_WARNING'
                                ? 'rounded-lg bg-amber-50 px-3 py-2'
                                : 'rounded-lg bg-emerald-50/60 px-3 py-2'
                          }
                        >
                          <div
                            className={
                              item.quotaStatus === 'EXHAUSTED'
                                ? 'text-[11px] text-rose-600'
                                : item.quotaStatus === 'LOW_WARNING'
                                  ? 'text-[11px] text-amber-700'
                                  : 'text-[11px] text-emerald-700'
                            }
                          >
                            剩余可用名额
                          </div>
                          <div
                            className={
                              item.quotaStatus === 'EXHAUSTED'
                                ? 'mt-0.5 font-mono text-lg font-semibold tabular-nums text-rose-700'
                                : item.quotaStatus === 'LOW_WARNING'
                                  ? 'mt-0.5 font-mono text-lg font-semibold tabular-nums text-amber-800'
                                  : 'mt-0.5 font-mono text-lg font-semibold tabular-nums text-emerald-700'
                            }
                          >
                            {formatNumber(item.remainingQty)}{' '}
                            <span className="text-xs font-normal">({item.remainPercent}%)</span>
                          </div>
                        </div>
                      </div>

                      {/* 名额消耗进度条与预警刻度线 */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500">
                            名额消耗进度 · v{item.rule.version} · 优先级 #{item.rule.priority}
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-slate-800">
                            已用 {item.usedPercent}%（剩余 {item.remainPercent}%）
                          </span>
                        </div>
                        <div className="relative">
                          <MeterBar percent={item.usedPercent} tone={barTone} className="h-2.5" />
                          {/* 预警红线刻度（100 - warnThresholdPercent） */}
                          <div
                            title={`预警触发线：剩余名额 ≤ ${item.warnThresholdPercent}%`}
                            className="absolute top-[-2px] bottom-[-2px] w-0.5 bg-rose-500/80"
                            style={{ left: `${100 - item.warnThresholdPercent}%` }}
                          />
                        </div>
                      </div>

                      {/* 赠品物料与备品库存水位 */}
                      {primaryGift && (
                        <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5 text-xs sm:grid-cols-2">
                          <div>
                            <div className="text-[11px] text-slate-400">主赠品物料 & 全网正品可用</div>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <span className="font-mono font-medium text-slate-800">
                                {primaryGift.baseMaterialCode} × {primaryGift.qty}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-emerald-700">
                                可用 {formatNumber(item.primaryGiftAvail)}
                              </span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">缺货自动降级备品 & 可用</div>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <span className="font-mono font-medium text-slate-700">
                                {primaryGift.fallbackMaterialCode ?? '未配置降级备品'}
                              </span>
                              {primaryGift.fallbackMaterialCode && (
                                <span className="font-mono tabular-nums text-slate-600">
                                  可用 {formatNumber(item.fallbackGiftAvail)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 底部热操作栏 */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center gap-3 text-[11px] text-slate-500">
                          <span>台账流水 {item.ledgerCount} 笔</span>
                          <span>·</span>
                          <span>备品降级 {item.fallbackCount} 次</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="xs"
                            variant="primary"
                            onClick={() => openAddQuotaModal(item.rule.id)}
                          >
                            <PlusCircle />
                            一键追加名额
                          </Button>
                          {item.rule.enabled ? (
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() => handleToggleGwpRule(item.rule, false)}
                            >
                              <Power />
                              停用规则
                            </Button>
                          ) : (
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() => handleToggleGwpRule(item.rule, true)}
                            >
                              <Power />
                              重新启用
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* 汇总监控表 */}
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                    <th className="px-3.5 py-2.5">规则编码 / 名称</th>
                    <th className="px-3.5 py-2.5">发放模式</th>
                    <th className="px-3.5 py-2.5 text-right">总名额</th>
                    <th className="px-3.5 py-2.5 text-right">已发数</th>
                    <th className="px-3.5 py-2.5 text-right">剩余名额</th>
                    <th className="px-3.5 py-2.5">预警状态</th>
                    <th className="px-3.5 py-2.5 text-right">快捷管控</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gwpBoardItems.map((b) => (
                    <tr key={b.rule.id} className="hover:bg-slate-50/60">
                      <td className="px-3.5 py-2.5">
                        <div className="font-mono font-semibold text-[#1664FF]">{b.rule.code}</div>
                        <div className="text-slate-600">{b.rule.name}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <StatusPill tone={GWP_GRANT_MODE_META[b.action.grantMode].tone} size="sm">
                          {GWP_GRANT_MODE_META[b.action.grantMode].label}
                        </StatusPill>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                        {formatNumber(b.quotaLimit)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#1664FF]">
                        {formatNumber(b.grantedCount)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatNumber(b.remainingQty)} ({b.remainPercent}%)
                      </td>
                      <td className="px-3.5 py-2.5">
                        <StatusPill tone={QUOTA_STATUS_META[b.quotaStatus].tone} dot size="sm">
                          {QUOTA_STATUS_META[b.quotaStatus].label}
                        </StatusPill>
                      </td>
                      <td className="px-3.5 py-2.5 text-left">
                        <TableActions
                          maxVisible={2}
                          items={[
                            {
                              key: 'add-quota',
                              label: '追加名额',
                              tone: 'primary',
                              onClick: () => openAddQuotaModal(b.rule.id),
                            },
                            {
                              key: 'toggle',
                              label: b.rule.enabled ? '停用' : '启用',
                              onClick: () => handleToggleGwpRule(b.rule, !b.rule.enabled),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* 赠品发放流水回放抽屉 */}
      <DetailDrawer
        open={Boolean(selectedLedger)}
        onOpenChange={(open) => {
          if (!open) setSelectedLedgerId(null);
        }}
        size="md"
        title="GWP赠品命中回放"
        docNo={selectedLedger?.orderNo}
        status={
          selectedLedger ? (
            <StatusPill tone={selectedLedger.usedFallbackGift ? 'warning' : 'success'} dot size="sm">
              {selectedLedger.usedFallbackGift ? '主赠缺货降级备品' : '主赠品命中发放'}
            </StatusPill>
          ) : undefined
        }
      >
        {selectedLedger && (
          <div className="space-y-4">
            <DrawerSection title="赠品发放核心溯源">
              <DrawerKvGrid
                cols={2}
                items={[
                  {
                    label: '关联销售订单',
                    value: (
                      <DocLink
                        docNo={selectedLedger.orderNo}
                        docType="SALES_ORDER"
                        docId={selectedLedger.orderId}
                      />
                    ),
                  },
                  {
                    label: '命中策略规则',
                    value: (
                      <DocLink
                        docNo={selectedLedger.ruleCode}
                        docType="STRATEGY_RULE"
                        docId={selectedLedger.ruleId}
                        label={selectedLedger.ruleName}
                      />
                    ),
                  },
                  { label: '规则名称', value: selectedLedger.ruleName },
                  { label: '命中顺序名次', value: `第 ${selectedLedger.rankIndex} 名`, mono: true },
                  {
                    label: '实发赠品物料',
                    value: `${selectedLedger.giftMaterialCode} · ${selectedLedger.giftMaterialName}`,
                  },
                  { label: '发放数量', value: `${selectedLedger.qty} 件`, mono: true },
                  {
                    label: '成交店铺',
                    value: shopMap.get(selectedLedger.shopId)?.name ?? selectedLedger.shopId,
                  },
                  {
                    label: '发放时间',
                    value: formatDateTime(selectedLedger.grantedAt, true),
                    mono: true,
                  },
                ]}
              />
            </DrawerSection>

            {selectedLedger.usedFallbackGift && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>
                  该笔订单命中策略时，主赠品在目标逻辑仓可用库存不足，策略引擎自动启用备品降级方案发放{' '}
                  <strong className="font-mono">{selectedLedger.giftMaterialCode}</strong>，保障大促履约不阻塞。
                </span>
              </div>
            )}

            {selectedLedgerRule && (
              <DrawerSection
                title="对应规则当前名额快照"
                extra={
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => openAddQuotaModal(selectedLedgerRule.rule.id)}
                  >
                    <PlusCircle />
                    追加名额
                  </Button>
                }
              >
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span>
                      已发 {selectedLedgerRule.grantedCount} / 上限 {selectedLedgerRule.quotaLimit}
                    </span>
                    <span className="font-semibold text-[#1664FF]">
                      剩余 {selectedLedgerRule.remainingQty} 名额 ({selectedLedgerRule.remainPercent}%)
                    </span>
                  </div>
                  <MeterBar percent={selectedLedgerRule.usedPercent} tone="special" />
                </div>
              </DrawerSection>
            )}

            {selectedLedgerOrder && (
              <DrawerSection title={`原销售单明细 (${selectedLedgerOrder.items.length}行)`}>
                <div className="space-y-1.5 text-xs">
                  {selectedLedgerOrder.items.map((it) => (
                    <div
                      key={it.lineId}
                      className="flex items-center justify-between rounded-lg border border-slate-200/70 px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-slate-900">
                          {it.baseMaterialCode}
                        </span>
                        <span className="text-slate-500">
                          {materialMap.get(it.baseMaterialCode)?.name ?? it.materialName}
                        </span>
                        {it.isGift && (
                          <StatusPill tone="special" size="sm">
                            GWP赠品
                          </StatusPill>
                        )}
                      </div>
                      <span className="font-mono tabular-nums">×{it.qty}</span>
                    </div>
                  ))}
                </div>
              </DrawerSection>
            )}
          </div>
        )}
      </DetailDrawer>

      {/* 一键追加名额弹窗（实时回写 strategies） */}
      <Dialog
        open={Boolean(quotaTarget)}
        onOpenChange={(open) => {
          if (!open) setQuotaModalRuleId(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>一键追加 GWP 赠品名额</DialogTitle>
            <DialogDescription>
              保存后将直接调用 STRATEGY_SAVE_RULE 实时回写策略引擎，新上限即刻生效。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {quotaTarget && (
              <>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="font-mono font-semibold text-[#1664FF]">
                    {quotaTarget.rule.code}
                  </div>
                  <div className="font-medium text-slate-800">{quotaTarget.rule.name}</div>
                  <div className="font-mono tabular-nums text-slate-500">
                    当前名额：已发 {quotaTarget.grantedCount} / 上限 {quotaTarget.quotaLimit}（剩余{' '}
                    {quotaTarget.remainingQty}）
                  </div>
                </div>

                <FormField label="本次追加名额数" required>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    mono
                    value={addQuotaQty}
                    onChange={(e) => setAddQuotaQty(Math.max(1, Number(e.target.value) || 0))}
                  />
                </FormField>

                <div className="flex flex-wrap gap-1.5">
                  {[20, 50, 100, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAddQuotaQty(preset)}
                      className={
                        addQuotaQty === preset
                          ? 'rounded-md border border-[#1664FF] bg-[#EEF4FF] px-2.5 py-1 font-mono text-xs font-semibold text-[#1664FF]'
                          : 'rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-600 hover:border-slate-300'
                      }
                    >
                      +{preset}
                    </button>
                  ))}
                </div>

                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 font-mono tabular-nums">
                  追加后总名额上限：{formatNumber(quotaTarget.quotaLimit + addQuotaQty)}（新剩余名额：
                  {formatNumber(quotaTarget.remainingQty + addQuotaQty)}）
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setQuotaModalRuleId(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmAddQuota}>
              <PlusCircle />
              确认追加并热生效
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
