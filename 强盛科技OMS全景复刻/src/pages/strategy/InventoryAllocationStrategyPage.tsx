/**
 * #31 /strategy/inventory-allocation 库存同步与阶梯分配策略（P0）
 * INVENTORY_SYNC 编排器（共享比例、高>=200/中50~199/低<50水位阶梯防超卖系数 λ、安全库存）
 * + 渠道共享比例 100.00%（10000bp）实时校准卡 + 受影响店铺镜像实时预览 Tab（保存即刻重算镜像！）
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Layers,
  Percent,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { RuleBuilder } from '@/components/oms';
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
import {
  formatDateTime,
  formatNumber,
  formatRatioPercent,
} from '@/lib/format';
import type { InventorySyncAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

const SHARED_POOL_SHOP_IDS = [
  'SHOP-TM-01',
  'SHOP-JD-01',
  'SHOP-DY-01',
  'SHOP-WX-01',
  'SHOP-B2B-01',
];

export function InventoryAllocationStrategyPage() {
  const navigate = useNavigate();
  const { omsState, dispatchWithToast, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'MIRROR_PREVIEW'>('RULES');
  const [filterShopId, setFilterShopId] = useState<string>('ALL');
  const [filterSkuCode, setFilterSkuCode] = useState<string>('ALL');

  const builderProps = useMemo(
    () => getCategoryBuilderProps('INVENTORY_SYNC'),
    [getCategoryBuilderProps],
  );

  const activeSyncRule = builderProps.rules.find((r) => r.enabled) ?? builderProps.rules[0];
  const activeAction = activeSyncRule?.action as InventorySyncAction | undefined;

  // 渠道共享比例（百分数草稿，保存时转换为 10000bp 整数校验）
  const currentPercentFromStore = useMemo(() => {
    const out: Record<string, number> = {};
    for (const sid of SHARED_POOL_SHOP_IDS) {
      const dec =
        activeAction?.channelRatios?.[sid] ??
        omsState.master.shops.find((s) => s.id === sid)?.channelRatio ??
        0;
      out[sid] = Math.round(dec * 10000) / 100;
    }
    return out;
  }, [activeAction, omsState.master.shops]);

  const [ratioPercents, setRatioPercents] = useState<Record<string, number>>(
    currentPercentFromStore,
  );

  useEffect(() => {
    setRatioPercents(currentPercentFromStore);
  }, [currentPercentFromStore]);

  const sumBP = useMemo(
    () =>
      SHARED_POOL_SHOP_IDS.reduce(
        (acc, sid) => acc + Math.round((ratioPercents[sid] ?? 0) * 100),
        0,
      ),
    [ratioPercents],
  );

  const isSumValid = sumBP === 10000;

  const handleSaveChannelRatios = () => {
    const bpMap: Record<string, number> = {};
    for (const sid of SHARED_POOL_SHOP_IDS) {
      bpMap[sid] = Math.round((ratioPercents[sid] ?? 0) * 100);
    }
    dispatchWithToast(
      {
        type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
        ratios: bpMap,
      },
      '渠道共享比例已保存并重算全部店铺镜像',
    );
  };

  const handleRecalcAllMirrors = () => {
    dispatchWithToast(
      { type: 'INVENTORY_RECALC_SHOP_MIRRORS' },
      '店铺可售镜像已全量重算刷新',
    );
  };

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );
  const spMap = useMemo(
    () => new Map(omsState.product.salesProducts.map((sp) => [sp.skuCode, sp])),
    [omsState.product.salesProducts],
  );

  const filteredMirrors = useMemo(() => {
    return omsState.inventory.shopMirrors.filter((m) => {
      if (filterShopId !== 'ALL' && m.shopId !== filterShopId) return false;
      if (filterSkuCode !== 'ALL' && m.salesProductSkuCode !== filterSkuCode) return false;
      return true;
    });
  }, [omsState.inventory.shopMirrors, filterShopId, filterSkuCode]);

  const mirrorStats = useMemo(() => {
    const total = omsState.inventory.shopMirrors.length;
    const synced = omsState.inventory.shopMirrors.filter((m) => m.syncStatus === 'SYNCED').length;
    const lowProtected = omsState.inventory.shopMirrors.filter(
      (m) => m.basePoolAvailableQty < (activeAction?.midWatermarkQty ?? 50),
    ).length;
    const midHalved = omsState.inventory.shopMirrors.filter(
      (m) =>
        m.basePoolAvailableQty >= (activeAction?.midWatermarkQty ?? 50) &&
        m.basePoolAvailableQty < (activeAction?.highWatermarkQty ?? 200),
    ).length;
    return { total, synced, lowProtected, midHalved };
  }, [omsState.inventory.shopMirrors, activeAction]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="库存同步与阶梯分配策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/inventory/overview')}
            >
              <ExternalLink className="size-3.5" />
              <span>五层库存全景</span>
            </Button>
            <Button variant="primary" size="sm" onClick={handleRecalcAllMirrors}>
              <RefreshCw className="size-3.5" />
              <span>立即重算店铺镜像</span>
            </Button>
          </>
        }
      />

      {/* 阶梯防超卖公式与当前水位参数卡 */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-3 shadow-[var(--shadow-card)] lg:col-span-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1D2129]">
            <SlidersHorizontal className="size-4 text-[#1664FF]" />
            <span>L4 店铺可售镜像阶梯防超卖公式（修改策略或比例实时重算）</span>
          </div>
          <div className="mt-2 rounded-lg border border-[#BFD5FF] bg-white/90 px-3 py-2 font-mono text-xs text-slate-800">
            publishedQty = activityLocked + max(0, ⌊ P × channelRatio × λ(P) ⌋ - shopSafetyStock)
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-[#4E5969]">
            <span>
              高水位(≥{activeAction?.highWatermarkQty ?? 200}): λ={activeAction?.highLadderFactor ?? 1.0}
            </span>
            <span>·</span>
            <span>
              中水位({activeAction?.midWatermarkQty ?? 50}~{(activeAction?.highWatermarkQty ?? 200) - 1}): λ={activeAction?.midLadderFactor ?? 0.5}
            </span>
            <span>·</span>
            <span>
              低水位(&lt;{activeAction?.midWatermarkQty ?? 50}):{' '}
              {activeAction?.lowMode === 'FIXED_QUOTA'
                ? `固定配额 ${activeAction.fixedQuotaQty ?? 3}件`
                : `仅保主店(${shopMap.get(activeAction?.primaryShopId ?? 'SHOP-TM-01')?.name ?? '天猫主店'})`}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>店铺镜像同步健康</span>
            <Layers className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-emerald-700">
              {formatNumber(mirrorStats.synced)} / {formatNumber(mirrorStats.total)}
            </span>
            <span className="text-xs text-slate-400">条已同步</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            中水位折算 {mirrorStats.midHalved} 条 · 低水位保护 {mirrorStats.lowProtected} 条
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>渠道比例总和校验</span>
            <Percent className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-[22px] font-semibold tabular-nums ${
                isSumValid ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {(sumBP / 100).toFixed(2)}%
            </span>
            <StatusPill tone={isSumValid ? 'success' : 'danger'} size="sm">
              {isSumValid ? '10000bp 守恒' : '非100%禁保存'}
            </StatusPill>
          </div>
        </div>
      </div>

      {/* 渠道共享比例 100.00% 快捷校准面板 */}
      <Card>
        <CardHeader
          bordered
          title="全渠道共享池比例分配（强校验 100.00% / 10000bp）"
          description="调整5大公域/私域/经销共享比例，合法提交后同步回写 INV-SYNC 策略并立即刷新全部 L4 店铺可售镜像"
          extra={
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setRatioPercents(currentPercentFromStore)}
              >
                还原当前生效值
              </Button>
              <Button
                variant="primary"
                size="xs"
                onClick={handleSaveChannelRatios}
              >
                应用比例并重算镜像
              </Button>
            </div>
          }
        />
        <CardContent className="pt-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {SHARED_POOL_SHOP_IDS.map((sid) => {
              const shop = shopMap.get(sid);
              const val = ratioPercents[sid] ?? 0;
              return (
                <div
                  key={sid}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    isSumValid
                      ? 'border-slate-200/80 bg-slate-50/50'
                      : 'border-rose-300 bg-rose-50/35'
                  }`}
                >
                  <div className="truncate text-xs font-medium text-slate-800">
                    {shop?.name ?? sid}
                  </div>
                  <div className="mt-0.5 font-mono text-[11.5px] text-slate-400">{sid}</div>
                  <div className="mt-2">
                    <Input
                      type="number"
                      inputSize="sm"
                      mono
                      min={0}
                      max={100}
                      step={1}
                      value={val}
                      onChange={(e) =>
                        setRatioPercents((prev) => ({
                          ...prev,
                          [sid]: e.target.value === '' ? 0 : Number(e.target.value),
                        }))
                      }
                      rightSlot={<span className="text-[11px] text-slate-400">%</span>}
                      className="text-right tabular-nums"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {!isSumValid && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/75 px-3 py-2 text-xs text-rose-800">
              <AlertTriangle className="size-4 shrink-0 text-rose-600" />
              <span>
                当前 5 渠道分配比例合计为 <strong className="font-mono tabular-nums">{(sumBP / 100).toFixed(2)}%</strong>
                （{sumBP > 10000 ? `超出 ${((sumBP - 10000) / 100).toFixed(2)}%` : `缺少 ${((10000 - sumBP) / 100).toFixed(2)}%`}），
                后端引擎强制要求合计严格等于 100.00%（10000bp）。点击「应用比例并重算镜像」也可验证强拦截错误回执。
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'RULES' | 'MIRROR_PREVIEW')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            阶梯防超卖与同步编排 (INVENTORY_SYNC)
          </TabsTrigger>
          <TabsTrigger value="MIRROR_PREVIEW" badge={omsState.inventory.shopMirrors.length}>
            受影响店铺镜像实时预览
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="库存同步与水位阶梯防超卖规则栈"
            subtitle="任意修改高/中水位阈值、折算系数 λ、低水位保护模式或安全库存并保存后，引擎将自动触发全量店铺镜像重算"
          />
        </TabsContent>

        <TabsContent value="MIRROR_PREVIEW">
          <Card>
            <CardHeader
              bordered
              title="L4 店铺可售镜像实时计算透视表"
              description="完整展示当前策略生效后的每店每SKU发布量推导过程，修改阶梯系数或渠道比例后可立即在此验证变动"
              extra={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <Select value={filterShopId} onValueChange={setFilterShopId}>
                      <SelectTrigger size="sm">
                        <SelectValue placeholder="筛选店铺" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">不限店铺</SelectItem>
                        {omsState.master.shops.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="w-44">
                    <Select value={filterSkuCode} onValueChange={setFilterSkuCode}>
                      <SelectTrigger size="sm">
                        <SelectValue placeholder="筛选销售SKU" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">全部销售SKU</SelectItem>
                        {omsState.product.salesProducts.map((sp) => (
                          <SelectItem key={sp.skuCode} value={sp.skuCode}>
                            {sp.skuCode}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              }
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">销售店铺</th>
                      <th className="px-4 py-2.5">销售SKU</th>
                      <th className="px-4 py-2.5 text-right">可发布池 P</th>
                      <th className="px-4 py-2.5 text-right">渠道比例</th>
                      <th className="px-4 py-2.5 text-right">阶梯系数 λ</th>
                      <th className="px-4 py-2.5 text-right">店铺安全库存</th>
                      <th className="px-4 py-2.5 text-right">活动专享锁</th>
                      <th className="px-4 py-2.5 text-right">实发镜像量</th>
                      <th className="px-4 py-2.5">自动同步</th>
                      <th className="px-4 py-2.5">同步时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMirrors.map((mirror) => {
                      const shop = shopMap.get(mirror.shopId);
                      const sp = spMap.get(mirror.salesProductSkuCode);
                      const highTh = activeAction?.highWatermarkQty ?? 200;
                      const midTh = activeAction?.midWatermarkQty ?? 50;
                      const tierTone =
                        mirror.basePoolAvailableQty >= highTh
                          ? 'success'
                          : mirror.basePoolAvailableQty >= midTh
                            ? 'warning'
                            : 'danger';

                      return (
                        <tr key={mirror.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-medium text-slate-800">
                            {shop?.name ?? mirror.shopId}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-mono font-medium text-slate-900">
                              {mirror.salesProductSkuCode}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                              {sp?.name ?? ''}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                            {formatNumber(mirror.basePoolAvailableQty)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {formatRatioPercent(mirror.channelRatio, 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <StatusPill tone={tierTone} size="sm">
                              <span className="font-mono tabular-nums">
                                λ={mirror.ladderFactor.toFixed(2)}
                              </span>
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                            -{formatNumber(mirror.shopSafetyStockQty)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#1664FF]">
                            +{formatNumber(mirror.activityLockedQty)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[13px] font-semibold text-[#1664FF]">
                            {formatNumber(mirror.publishedQty)}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <Switch
                                size="sm"
                                checked={mirror.autoSyncEnabled}
                                aria-label={`切换 ${mirror.shopId} ${mirror.salesProductSkuCode} 自动同步`}
                                onCheckedChange={(checked) =>
                                  dispatchWithToast(
                                    {
                                      type: 'INVENTORY_TOGGLE_SHOP_SYNC',
                                      mirrorId: mirror.id,
                                      enabled: checked,
                                    },
                                    checked ? '已开启库存自动同步' : '已暂停库存自动同步',
                                  )
                                }
                              />
                              <CheckCircle2
                                className={`size-3.5 ${
                                  mirror.syncStatus === 'SYNCED'
                                    ? 'text-[#1664FF]'
                                    : 'text-[#86909C]'
                                }`}
                              />
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-400">
                            {formatDateTime(mirror.lastSyncedAt)}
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
