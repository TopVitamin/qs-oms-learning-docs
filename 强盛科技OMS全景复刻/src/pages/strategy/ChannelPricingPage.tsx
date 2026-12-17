/**
 * #32 /strategy/channel-pricing 渠道履约策略与价格质检（配置表单页）
 * 3Tab结构化配置表单：
 * - Tab1: 8大线上/全渠道店铺正逆向开关（正向免审 / 逆向自动退 / 允许WMS拦截）
 * - Tab2: 3家线下强盛智联体验店O2O策略（接单超时熔断SLA默认15分、最大并发30单、拒单重派开关、自提核销开关）
 * - Tab3: 价格质检红线配置（最低限价护栏、最大价差偏离%、低于成本价强制阻断入复审）+ 实时价格红线试算器
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  BadgeDollarSign,
  CheckCircle2,
  Clock,
  ExternalLink,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  StoreIcon,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { TableActions } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { ChannelFulfillmentConfig } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

const PLATFORM_BADGE_MAP: Record<string, string> = {
  TMALL: '天猫',
  JD: '京东',
  DOUYIN: '抖音',
  WECHAT_MINI: '微信小程序',
  OFFLINE_STORE: '线下门店',
  B2B_DEALER: '经销商B2B',
};

export function ChannelPricingPage() {
  const navigate = useNavigate();
  const { omsState, dispatchWithToast } = useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'ONLINE_SHOPS' | 'STORE_O2O' | 'PRICE_GUARD'>(
    'ONLINE_SHOPS',
  );

  // 合并全部 8 店铺 + 3 线下门店完整配置模型（若某店铺尚无独立记录则提供标准缺省并可一键落库）
  const baselineConfigs = useMemo(() => {
    const map = new Map<string, ChannelFulfillmentConfig>();
    const byTarget = new Map<string, ChannelFulfillmentConfig>();
    for (const c of omsState.ops.channelConfigs) {
      byTarget.set(`${c.targetType}::${c.targetId}`, c);
    }

    for (const shop of omsState.master.shops) {
      const existing = byTarget.get(`SHOP::${shop.id}`);
      const cfg: ChannelFulfillmentConfig = existing ?? {
        id: `cc-shop-${shop.id}`,
        targetType: 'SHOP',
        targetId: shop.id,
        targetName: shop.name,
        forwardAutoAuditEnabled: true,
        reverseAutoRefundEnabled: shop.channelType !== 'DEALER',
        allowWmsIntercept: true,
        enforceMinPriceGuard: true,
        maxPriceDeviationPercent: shop.channelType === 'DEALER' ? 20 : 10,
        blockBelowCostPrice: true,
        updatedAt: '2026-12-15T10:00:00+08:00',
      };
      map.set(cfg.id, cfg);
    }

    for (const store of omsState.master.storeOutlets) {
      const existing = byTarget.get(`STORE::${store.id}`);
      const cfg: ChannelFulfillmentConfig = existing ?? {
        id: `cc-store-${store.id}`,
        targetType: 'STORE',
        targetId: store.id,
        targetName: store.name,
        forwardAutoAuditEnabled: true,
        reverseAutoRefundEnabled: false,
        allowWmsIntercept: false,
        storeAcceptSlaMinutes: store.acceptSlaMinutes,
        storeMaxConcurrentOrders: store.maxConcurrentOrders,
        storeTimeoutAutoReroute: true,
        storeAllowSelfPickup: store.pickupEnabled,
        enforceMinPriceGuard: true,
        maxPriceDeviationPercent: 5,
        blockBelowCostPrice: true,
        updatedAt: '2026-12-15T10:00:00+08:00',
      };
      map.set(cfg.id, cfg);
    }

    return map;
  }, [omsState.ops.channelConfigs, omsState.master.shops, omsState.master.storeOutlets]);

  const [draftMap, setDraftMap] = useState<Record<string, ChannelFulfillmentConfig>>(() =>
    Object.fromEntries(baselineConfigs.entries()),
  );
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    // 刷新配置基线时保留其他渠道尚未保存的脏草稿，避免保存单行误清其余渠道编辑内容
    setDraftMap((prev) => {
      const next: Record<string, ChannelFulfillmentConfig> = {};
      for (const [id, cfg] of baselineConfigs.entries()) {
        next[id] = dirtyIds.has(id) && prev[id] ? prev[id] : cfg;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baselineConfigs]);

  const updateDraft = (id: string, patch: Partial<ChannelFulfillmentConfig>) => {
    setDraftMap((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, ...patch } };
    });
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const saveSingleConfig = (id: string) => {
    const cfg = draftMap[id];
    if (!cfg) return;
    const res = dispatchWithToast(
      { type: 'CHANNEL_CONFIG_SAVE', config: cfg },
      `已保存「${cfg.targetName}」渠道履约配置`,
    );
    if (res.ok) {
      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const saveAllDirty = () => {
    const ids = Array.from(dirtyIds);
    if (ids.length === 0) return;
    const storeDispatch = useOmsStore.getState().dispatch;
    const pushToast = useUiStore.getState().pushToast;
    let saved = 0;
    let lastError = '';
    for (const id of ids) {
      const cfg = draftMap[id];
      if (!cfg) continue;
      const res = storeDispatch({ type: 'CHANNEL_CONFIG_SAVE', config: cfg });
      if (res.ok) {
        saved += 1;
      } else {
        lastError = res.message;
      }
    }
    if (saved > 0) {
      setDirtyIds(new Set());
      pushToast({
        tone: lastError ? 'warning' : 'success',
        title: `已批量保存 ${saved} 项渠道履约配置`,
        description: lastError
          ? `其中部分保存受阻：${lastError}`
          : '全部正逆向开关、门店O2O SLA 与价格红线已写入 Store 并热生效',
      });
    } else if (lastError) {
      pushToast({
        tone: 'error',
        title: '批量保存失败',
        description: lastError,
      });
    }
  };

  const resetUnsaved = () => {
    setDraftMap(Object.fromEntries(baselineConfigs.entries()));
    setDirtyIds(new Set());
  };

  const shopConfigRows = useMemo(
    () =>
      omsState.master.shops.map((shop) => {
        const found = Object.values(draftMap).find(
          (c) => c.targetType === 'SHOP' && c.targetId === shop.id,
        );
        return { shop, config: found! };
      }).filter((r) => Boolean(r.config)),
    [omsState.master.shops, draftMap],
  );

  const storeConfigRows = useMemo(() => {
    const pwMap = new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w.name]));
    return omsState.master.storeOutlets
      .map((outlet) => {
        const found = Object.values(draftMap).find(
          (c) => c.targetType === 'STORE' && c.targetId === outlet.id,
        );
        const activeO2oCount = omsState.orders.fulfillments.filter(
          (f) =>
            f.physicalWarehouseId === outlet.physicalWarehouseId &&
            f.fulfillmentNodeType === 'STORE_O2O' &&
            (f.status === 'STORE_PENDING_ACCEPT' || f.status === 'STORE_ACCEPTED'),
        ).length;
        return {
          outlet,
          config: found!,
          activeO2oCount,
          fallbackWhName:
            pwMap.get(outlet.fallbackCentralWarehouseId) ?? outlet.fallbackCentralWarehouseId,
        };
      })
      .filter((r) => Boolean(r.config));
  }, [omsState.master.storeOutlets, omsState.master.physicalWarehouses, omsState.orders.fulfillments, draftMap]);

  // Tab 3 价格质检红线试算器
  const [testChannelId, setTestChannelId] = useState<string>(
    omsState.master.shops[0]?.id ?? 'SHOP-TM-01',
  );
  const [testMaterialCode, setTestMaterialCode] = useState<string>('QS-GAN-140W');
  const [testDealPriceYuan, setTestDealPriceYuan] = useState<number>(369);

  const priceCheckPreview = useMemo(() => {
    const cfg = Object.values(draftMap).find((c) => c.targetId === testChannelId);
    const mat = omsState.product.baseMaterials.find((m) => m.code === testMaterialCode);
    if (!cfg || !mat) return null;
    const dealCents = Math.round((Number.isFinite(testDealPriceYuan) ? testDealPriceYuan : 0) * 100);
    const stdCents = mat.standardPriceCents;
    const costCents = mat.costPriceCents;
    const deviationPct =
      stdCents > 0 ? Number((((stdCents - dealCents) / stdCents) * 100).toFixed(2)) : 0;
    const belowCost = dealCents < costCents;
    const overDeviation = deviationPct > cfg.maxPriceDeviationPercent;
    const blockedByCost = cfg.enforceMinPriceGuard && cfg.blockBelowCostPrice && belowCost;
    const warnedByDeviation = cfg.enforceMinPriceGuard && overDeviation;
    return {
      cfg,
      mat,
      dealCents,
      stdCents,
      costCents,
      deviationPct,
      belowCost,
      overDeviation,
      blockedByCost,
      warnedByDeviation,
    };
  }, [draftMap, testChannelId, testMaterialCode, testDealPriceYuan, omsState.product.baseMaterials]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="渠道履约策略与价格质检"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/fulfillment/store-o2o')}
            >
              <ExternalLink className="size-3.5" />
              <span>门店O2O熔断看板</span>
            </Button>
            {dirtyIds.size > 0 && (
              <>
                <Button variant="secondary" size="sm" onClick={resetUnsaved}>
                  <RotateCcw className="size-3.5" />
                  <span>放弃更改</span>
                </Button>
                <Button variant="primary" size="sm" onClick={saveAllDirty}>
                  <Save className="size-3.5" />
                  <span>保存全部修改 ({dirtyIds.size})</span>
                </Button>
              </>
            )}
          </>
        }
      />

      {/* 顶部概览卡 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>全渠道店铺配置</span>
            <StoreIcon className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900">
            {shopConfigRows.length} 家店铺
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            正向自审开启 {shopConfigRows.filter((r) => r.config.forwardAutoAuditEnabled).length} 家
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>线下O2O体验店</span>
            <Store className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900">
            {storeConfigRows.length} 家门店
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            均已开启超时熔断自动重派大仓
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>门店默认接单SLA</span>
            <Clock className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-amber-700">
            {storeConfigRows[0]?.config.storeAcceptSlaMinutes ?? 15} 分钟
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            最大并发上限 {storeConfigRows[0]?.config.storeMaxConcurrentOrders ?? 30} 单/店
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>低于成本红线阻断</span>
            <ShieldCheck className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-emerald-700">
            {Object.values(draftMap).filter((c) => c.blockBelowCostPrice).length} /{' '}
            {Object.values(draftMap).length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            命中即挂 TAG_PRICE_ANOMALY 入复审
          </div>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) =>
          setActiveTab(v as 'ONLINE_SHOPS' | 'STORE_O2O' | 'PRICE_GUARD')
        }
      >
        <TabsList variant="underline">
          <TabsTrigger value="ONLINE_SHOPS" badge={shopConfigRows.length}>
            线上与全渠道店铺正逆向开关
          </TabsTrigger>
          <TabsTrigger value="STORE_O2O" badge={storeConfigRows.length}>
            线下体验店O2O策略（SLA/并发/熔断）
          </TabsTrigger>
          <TabsTrigger value="PRICE_GUARD" badge={Object.values(draftMap).length}>
            价格质检红线与试算
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: 8大店铺正逆向开关 */}
        <TabsContent value="ONLINE_SHOPS">
          <Card>
            <CardHeader
              bordered
              title="8大销售店铺正逆向履约总控开关"
              description="关闭「正向自动审单」后该店铺订单将跳过免审直入人工审单池；关闭「允许WMS拦截」后发后仅退不自动下发WMS撤单指令"
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">店铺名称 / 编码</th>
                      <th className="px-4 py-2.5">平台类型</th>
                      <th className="px-4 py-2.5 text-center">正向自动审单</th>
                      <th className="px-4 py-2.5 text-center">逆向自动退款</th>
                      <th className="px-4 py-2.5 text-center">允许WMS仅退拦截</th>
                      <th className="px-4 py-2.5">最近更新</th>
                      <th className="px-4 py-2.5 text-left">保存动作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shopConfigRows.map(({ shop, config }) => {
                      const isDirty = dirtyIds.has(config.id);
                      return (
                        <tr key={shop.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{shop.name}</div>
                            <div className="font-mono text-[11px] text-slate-400">
                              {shop.code} · 截单 {shop.cutoffTime}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill
                              tone={shop.channelType === 'O2O' ? 'special' : 'info'}
                              size="sm"
                            >
                              {PLATFORM_BADGE_MAP[shop.platform] ?? shop.platform}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-2">
                              <Switch
                                size="sm"
                                checked={config.forwardAutoAuditEnabled}
                                onCheckedChange={(checked) =>
                                  updateDraft(config.id, { forwardAutoAuditEnabled: checked })
                                }
                              />
                              <span
                                className={
                                  config.forwardAutoAuditEnabled
                                    ? 'text-[#1D2129] font-medium'
                                    : 'text-[#86909C]'
                                }
                              >
                                {config.forwardAutoAuditEnabled ? '开启' : '关闭'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-2">
                              <Switch
                                size="sm"
                                checked={config.reverseAutoRefundEnabled}
                                onCheckedChange={(checked) =>
                                  updateDraft(config.id, { reverseAutoRefundEnabled: checked })
                                }
                              />
                              <span
                                className={
                                  config.reverseAutoRefundEnabled
                                    ? 'text-[#1D2129] font-medium'
                                    : 'text-[#86909C]'
                                }
                              >
                                {config.reverseAutoRefundEnabled ? '开启' : '关闭'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-2">
                              <Switch
                                size="sm"
                                checked={config.allowWmsIntercept}
                                onCheckedChange={(checked) =>
                                  updateDraft(config.id, { allowWmsIntercept: checked })
                                }
                              />
                              <span
                                className={
                                  config.allowWmsIntercept
                                    ? 'text-[#1664FF] font-medium'
                                    : 'text-slate-400'
                                }
                              >
                                {config.allowWmsIntercept ? '允许' : '禁止'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-400">
                            {formatDateTime(config.updatedAt)}
                          </td>
                          <td className="px-4 py-3 text-left">
                            <TableActions
                              maxVisible={1}
                              items={[
                                {
                                  key: 'save',
                                  label: isDirty ? '保存生效' : '已同步',
                                  tone: isDirty ? 'primary' : 'secondary',
                                  onClick: () => saveSingleConfig(config.id),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: 3家线下体验店O2O策略 */}
        <TabsContent value="STORE_O2O" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {storeConfigRows.map(({ outlet, config, activeO2oCount, fallbackWhName }) => {
              const isDirty = dirtyIds.has(config.id);
              const maxConc = config.storeMaxConcurrentOrders ?? 30;
              const loadPct = Math.min(100, Math.round((activeO2oCount / Math.max(1, maxConc)) * 100));

              return (
                <Card key={outlet.id} className={isDirty ? 'ring-2 ring-[#1664FF]/25 border-[#BFD5FF]' : ''}>
                  <CardHeader
                    bordered
                    title={outlet.name}
                    description={`${outlet.city} ${outlet.district} · 店长 ${outlet.managerName} · 营业 ${outlet.businessHours}`}
                    extra={
                      <StatusPill
                        tone={outlet.status === 'OPEN' ? 'success' : 'neutral'}
                        dot
                        size="sm"
                      >
                        {outlet.status === 'OPEN' ? 'O2O接单中' : '暂停'}
                      </StatusPill>
                    }
                  />
                  <CardContent className="space-y-3.5 pt-3.5">
                    {/* 当前实时负载与兜底大仓 */}
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">当前在途待接/备货负载</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {activeO2oCount} / {maxConc} 单 ({loadPct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${
                            loadPct >= 80 ? 'bg-[#CB2634]' : 'bg-[#1664FF]'
                          }`}
                          style={{ width: `${Math.max(4, loadPct)}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-500">
                        熔断/拒单自动兜底大仓：<strong className="text-slate-700">{fallbackWhName}</strong>
                      </div>
                    </div>

                    {/* 核心 SLA & 并发参数 */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          超时熔断SLA（默认15分）
                        </label>
                        <Input
                          type="number"
                          inputSize="sm"
                          mono
                          min={5}
                          max={120}
                          value={config.storeAcceptSlaMinutes ?? 15}
                          onChange={(e) =>
                            updateDraft(config.id, {
                              storeAcceptSlaMinutes: Math.max(1, Number(e.target.value) || 15),
                            })
                          }
                          rightSlot={<span className="text-[11px] text-slate-400">分钟</span>}
                          className="text-right tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          最大并发接单上限
                        </label>
                        <Input
                          type="number"
                          inputSize="sm"
                          mono
                          min={1}
                          max={200}
                          value={config.storeMaxConcurrentOrders ?? 30}
                          onChange={(e) =>
                            updateDraft(config.id, {
                              storeMaxConcurrentOrders: Math.max(1, Number(e.target.value) || 30),
                            })
                          }
                          rightSlot={<span className="text-[11px] text-slate-400">单</span>}
                          className="text-right tabular-nums"
                        />
                      </div>
                    </div>

                    {/* O2O 开关组 */}
                    <div className="space-y-2 rounded-lg border border-slate-200/80 bg-white p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-medium text-slate-800">超时/拒单自动熔断重派大仓</div>
                          <div className="text-[11px] text-slate-400">
                            释放店仓预占并重派区域中心仓，确保不掉单
                          </div>
                        </div>
                        <Switch
                          size="sm"
                          checked={config.storeTimeoutAutoReroute ?? true}
                          onCheckedChange={(checked) =>
                            updateDraft(config.id, { storeTimeoutAutoReroute: checked })
                          }
                        />
                      </div>
                      <div className="border-t border-slate-100 pt-2 flex items-center justify-between">
                        <div>
                          <div className="font-medium text-slate-800">支持到店自提与提货码核销</div>
                          <div className="text-[11px] text-slate-400">
                            POS终端号 {outlet.terminalCode}
                          </div>
                        </div>
                        <Switch
                          size="sm"
                          checked={config.storeAllowSelfPickup ?? true}
                          onCheckedChange={(checked) =>
                            updateDraft(config.id, { storeAllowSelfPickup: checked })
                          }
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[11px] text-slate-400">
                        更新于 {formatDateTime(config.updatedAt)}
                      </span>
                      <Button
                        variant={isDirty ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => saveSingleConfig(config.id)}
                      >
                        <Save className="size-3.5" />
                        <span>{isDirty ? '保存并同步O2O看板' : '保存配置'}</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* Tab 3: 价格质检红线配置与实时试算 */}
        <TabsContent value="PRICE_GUARD" className="space-y-4">
          {/* 价格红线试算卡 */}
          <Card>
            <CardHeader
              bordered
              title="价格质检红线即时模拟试算"
              description="选择渠道、强盛3C商品与模拟成交价，实时验证是否触发「低于成本阻断入复审」或「超最大价差偏离告警」"
            />
            <CardContent className="pt-3.5 space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-500">测试渠道 / 门店</label>
                  <Select value={testChannelId} onValueChange={setTestChannelId}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(draftMap).map((c) => (
                        <SelectItem key={c.targetId} value={c.targetId}>
                          {c.targetName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-500">测试3C商品物料</label>
                  <Select value={testMaterialCode} onValueChange={setTestMaterialCode}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {omsState.product.baseMaterials.map((m) => (
                        <SelectItem key={m.code} value={m.code}>
                          {m.name} ({m.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-500">模拟成交实付价 (元)</label>
                  <Input
                    type="number"
                    inputSize="sm"
                    mono
                    min={0}
                    value={testDealPriceYuan}
                    onChange={(e) => setTestDealPriceYuan(Number(e.target.value) || 0)}
                    rightSlot={<span className="text-[11px] text-slate-400">元</span>}
                    className="text-right tabular-nums"
                  />
                </div>

                {priceCheckPreview && (
                  <div className="flex flex-col justify-center rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>标准价 / 成本价</span>
                      <span className="font-mono tabular-nums text-slate-800">
                        {formatCents(priceCheckPreview.stdCents)} /{' '}
                        {formatCents(priceCheckPreview.costCents)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">较标准价折让</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          priceCheckPreview.deviationPct >
                          priceCheckPreview.cfg.maxPriceDeviationPercent
                            ? 'text-rose-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {priceCheckPreview.deviationPct}% (红线 {priceCheckPreview.cfg.maxPriceDeviationPercent}%)
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {priceCheckPreview && (
                <div
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                    priceCheckPreview.blockedByCost
                      ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                      : priceCheckPreview.warnedByDeviation
                        ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                        : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {priceCheckPreview.blockedByCost ? (
                      <AlertTriangle className="size-4 shrink-0 text-rose-600" />
                    ) : priceCheckPreview.warnedByDeviation ? (
                      <BadgeDollarSign className="size-4 shrink-0 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                    )}
                    <span>
                      {priceCheckPreview.blockedByCost
                        ? `阻断拦截：实付 ${formatCents(priceCheckPreview.dealCents)} 低于物料成本价 ${formatCents(priceCheckPreview.costCents)}，订单将挂 TAG_PRICE_ANOMALY 强制转人工复审池 (REAUDIT)！`
                        : priceCheckPreview.warnedByDeviation
                          ? `价差超红线预警：折让 ${priceCheckPreview.deviationPct}% 超过渠道允许偏离上限 ${priceCheckPreview.cfg.maxPriceDeviationPercent}%，建议人工核查大促券叠加漏洞。`
                          : `质检通过：成交价处于合理毛利与价差容忍区间，可正常放行自动审单。`}
                    </span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 全渠道价格红线表 */}
          <Card>
            <CardHeader
              bordered
              title="各渠道与门店价格质检红线参数"
              description="当订单进入 Stage 5 自动审单时实时执行成本红线核验，防止促销叠加/标价误设引发资损"
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">适用渠道 / 体验店</th>
                      <th className="px-4 py-2.5">节点类型</th>
                      <th className="px-4 py-2.5 text-center">开启最低限价保护</th>
                      <th className="px-4 py-2.5 text-right">最大允许价差偏离</th>
                      <th className="px-4 py-2.5 text-center">低于成本阻断入复审</th>
                      <th className="px-4 py-2.5 text-left">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {Object.values(draftMap).map((cfg) => {
                      const isDirty = dirtyIds.has(cfg.id);
                      return (
                        <tr key={cfg.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900">{cfg.targetName}</div>
                            <div className="font-mono text-[11px] text-slate-400">
                              {cfg.targetId}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusPill
                              tone={cfg.targetType === 'STORE' ? 'special' : 'info'}
                              size="sm"
                            >
                              {cfg.targetType === 'STORE' ? '线下门店' : '销售店铺'}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <Switch
                              size="sm"
                              checked={cfg.enforceMinPriceGuard}
                              onCheckedChange={(checked) =>
                                updateDraft(cfg.id, { enforceMinPriceGuard: checked })
                              }
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="ml-auto w-28">
                              <Input
                                type="number"
                                inputSize="sm"
                                mono
                                min={0}
                                max={80}
                                value={cfg.maxPriceDeviationPercent}
                                onChange={(e) =>
                                  updateDraft(cfg.id, {
                                    maxPriceDeviationPercent: Math.max(
                                      0,
                                      Number(e.target.value) || 0,
                                    ),
                                  })
                                }
                                rightSlot={<span className="text-[11px] text-slate-400">%</span>}
                                className="text-right tabular-nums"
                              />
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <Switch
                              size="sm"
                              checked={cfg.blockBelowCostPrice}
                              onCheckedChange={(checked) =>
                                updateDraft(cfg.id, { blockBelowCostPrice: checked })
                              }
                            />
                          </td>
                          <td className="px-4 py-2.5 text-left">
                            <TableActions
                              maxVisible={1}
                              items={[
                                {
                                  key: 'save',
                                  label: isDirty
                                    ? '保存'
                                    : `已保存(${formatNumber(cfg.maxPriceDeviationPercent)}%)`,
                                  tone: isDirty ? 'primary' : 'secondary',
                                  onClick: () => saveSingleConfig(cfg.id),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
