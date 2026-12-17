/**
 * #33 /strategy/gwp-gifts GWP赠品与会员礼策略（P0）
 * GWP_PROMOTION 编排器（前M名限量赠 QS-GIFT-BAG、满额满件、主赠缺货自动降级备品）
 * + 实时名额进度条 (grantedCount/quotaLimit) + 赠品发放台账快捷跳转与预览
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  ExternalLink,
  Gift,
  PackageCheck,
  Play,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { RuleBuilder } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DocLink,
  EmptyState,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatDateTime, formatNumber } from '@/lib/format';
import type { GwpPromotionAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

const GRANT_MODE_LABELS: Record<GwpPromotionAction['grantMode'], string> = {
  TOP_M_LIMITED: '前M名限量赠',
  AMOUNT_THRESHOLD: '满额加赠',
  QTY_THRESHOLD: '满件加赠',
  MEMBER_GIFT: '会员复购礼',
};

export function GwpGiftsStrategyPage() {
  const navigate = useNavigate();
  const { omsState, openSimulator, openOrderDrawer, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'LEDGERS'>('RULES');

  const builderProps = useMemo(
    () => getCategoryBuilderProps('GWP_PROMOTION'),
    [getCategoryBuilderProps],
  );

  // 计算每种物料的全网正品可用库存（用于直观提示主赠品/备品余量）
  const materialAvailMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const li of omsState.inventory.logicalInventories) {
      if (li.logicalType === 'GOOD_SUPPLY') {
        map.set(
          li.baseMaterialCode,
          (map.get(li.baseMaterialCode) ?? 0) + li.availableQty,
        );
      }
    }
    return map;
  }, [omsState.inventory.logicalInventories]);

  const materialNameMap = useMemo(
    () => new Map(omsState.product.baseMaterials.map((m) => [m.code, m.name])),
    [omsState.product.baseMaterials],
  );

  const shopNameMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s.name])),
    [omsState.master.shops],
  );

  const gwpQuotaCards = useMemo(() => {
    return builderProps.rules.map((rule) => {
      const act = rule.action as GwpPromotionAction;
      const limit = act.quotaLimit ?? 0;
      const granted = act.grantedCount ?? 0;
      const remaining = limit > 0 ? Math.max(0, limit - granted) : -1;
      const pct = limit > 0 ? Math.min(100, Math.round((granted / limit) * 100)) : 0;
      const primaryGift = act.gifts?.[0];
      const primaryStock = primaryGift
        ? materialAvailMap.get(primaryGift.baseMaterialCode) ?? 0
        : 0;
      const fallbackStock = primaryGift?.fallbackMaterialCode
        ? materialAvailMap.get(primaryGift.fallbackMaterialCode) ?? 0
        : 0;
      return {
        rule,
        act,
        limit,
        granted,
        remaining,
        pct,
        primaryGift,
        primaryStock,
        fallbackStock,
      };
    });
  }, [builderProps.rules, materialAvailMap]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="GWP赠品与会员礼策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/supply-promo/gift-records')}
            >
              <ExternalLink className="size-3.5" />
              <span>跳转赠品发放台账 ({omsState.supplyPromo.giftGrantLedgers.length})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>测试剧本①-C 前M名加赠</span>
            </Button>
          </>
        }
      />

      {/* 各GWP活动限量名额进度条与主/备赠品库存监控卡 */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {gwpQuotaCards.map(
          ({
            rule,
            act,
            limit,
            granted,
            remaining,
            pct,
            primaryGift,
            primaryStock,
            fallbackStock,
          }) => {
            const isNearEmpty = limit > 0 && remaining <= 5;
            return (
              <div
                key={rule.id}
                className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Gift className="size-4 shrink-0 text-[#1664FF]" />
                      <h3 className="truncate text-[13px] font-semibold text-slate-900">
                        {rule.name}
                      </h3>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11.5px] text-slate-500">
                        {rule.code}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <StatusPill tone="special" size="sm">
                        {GRANT_MODE_LABELS[act.grantMode] ?? act.grantMode}
                      </StatusPill>
                      <span>{act.stackable ? '可叠加赠品' : '互斥不叠加'}</span>
                      <span>·</span>
                      <span>
                        {act.checkGiftStockBeforeGrant ? '加赠前强校验库存' : '不检赠品库存'}
                      </span>
                    </div>
                  </div>
                  <StatusPill tone={rule.enabled ? 'success' : 'neutral'} dot size="sm">
                    {rule.enabled ? '生效中' : '已停用'}
                  </StatusPill>
                </div>

                {/* grantedCount / maxGrants 实时进度条 */}
                <div className="mt-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">已发放 / 名额上限</span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-slate-900">
                        {formatNumber(granted)} / {limit > 0 ? formatNumber(limit) : '不限'}
                      </span>
                      {limit > 0 && (
                        <StatusPill
                          tone={
                            remaining === 0
                              ? 'danger'
                              : isNearEmpty
                                ? 'warning'
                                : 'info'
                          }
                          size="sm"
                        >
                          {remaining === 0 ? '名额已耗尽' : `余 ${remaining} 名`}
                        </StatusPill>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        remaining === 0
                          ? 'bg-rose-500'
                          : isNearEmpty
                            ? 'bg-amber-500'
                            : 'bg-[#1664FF]'
                      }`}
                      style={{ width: `${limit > 0 ? Math.max(4, pct) : 100}%` }}
                    />
                  </div>
                </div>

                {/* 主赠品与缺货降级备品全网可用库存 */}
                {primaryGift && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/75 bg-slate-50/70 px-3 py-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <PackageCheck className="size-3.5 text-emerald-600" />
                      <span>
                        主赠：<strong className="font-mono">{primaryGift.baseMaterialCode}</strong>{' '}
                        ({materialNameMap.get(primaryGift.baseMaterialCode) ?? primaryGift.baseMaterialCode})
                        ×{primaryGift.qty}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          primaryStock < 10 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        [全网可用 {formatNumber(primaryStock)}]
                      </span>
                    </div>
                    {primaryGift.fallbackMaterialCode && (
                      <div className="flex items-center gap-1 text-slate-500">
                        <AlertTriangle className="size-3 text-amber-500" />
                        <span>
                          缺货降级：<code className="font-mono text-slate-700">{primaryGift.fallbackMaterialCode}</code>{' '}
                          (可用 {formatNumber(fallbackStock)})
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          },
        )}
      </div>

      {/* 联动提示条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-2.5 text-xs text-[#1D2129]">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
          <span>
            实时联动：关闭 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-GWP-001</code> 或将名额上限调为等于已发数后，
            执行顶栏模拟器 <strong className="font-semibold">剧本①-C（抖音USB4扩展坞）</strong> 将立即停止自动加赠定制收纳包。
          </span>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'RULES' | 'LEDGERS')}>
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            GWP赠品策略编排 (GWP_PROMOTION)
          </TabsTrigger>
          <TabsTrigger value="LEDGERS" badge={omsState.supplyPromo.giftGrantLedgers.length}>
            近期赠品发放命中台账
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="GWP满赠、前M名限量与会员礼规则栈"
            subtitle="按优先级评估互斥与叠加，支持点击动作胶囊微调名额上限、主赠品与降级备品，右侧可试跑验证"
          />
        </TabsContent>

        <TabsContent value="LEDGERS">
          <Card>
            <CardHeader
              bordered
              title="近期GWP赠品发放流水（实时同步自营销台账）"
              description="每笔加赠均记录命中规则、前M名序号及是否发生主赠缺货降级备品"
              extra={
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => navigate('/supply-promo/gift-records')}
                >
                  <ExternalLink className="size-3" />
                  <span>打开完整赠品台账</span>
                </Button>
              }
            />
            <CardContent className="p-0">
              {omsState.supplyPromo.giftGrantLedgers.length === 0 ? (
                <EmptyState
                  compact
                  title="暂无赠品发放记录"
                  description="触发顶栏模拟器剧本①-C即可实时生成新的前M名加赠流水。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">订单号</th>
                        <th className="px-4 py-2.5">来源店铺</th>
                        <th className="px-4 py-2.5">命中规则</th>
                        <th className="px-4 py-2.5 text-right">发放顺位</th>
                        <th className="px-4 py-2.5">实发赠品</th>
                        <th className="px-4 py-2.5 text-right">件数</th>
                        <th className="px-4 py-2.5">降级状态</th>
                        <th className="px-4 py-2.5">发放时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {omsState.supplyPromo.giftGrantLedgers.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <DocLink
                              docNo={item.orderNo}
                              docType="SALES_ORDER"
                              docId={item.orderId}
                              onOpen={() => openOrderDrawer(item.orderId, item.orderNo)}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            {shopNameMap.get(item.shopId) ?? item.shopId}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-800">{item.ruleName}</div>
                            <div className="font-mono text-[11.5px] text-slate-400">
                              {item.ruleCode}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#1664FF]">
                            第 {item.rankIndex} 名
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-mono font-medium text-slate-900">
                              {item.giftMaterialCode}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.giftMaterialName}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatNumber(item.qty)}
                          </td>
                          <td className="px-4 py-2.5">
                            {item.usedFallbackGift ? (
                              <StatusPill tone="warning" size="sm">
                                主赠缺货降级备品
                              </StatusPill>
                            ) : (
                              <StatusPill tone="success" size="sm">
                                主赠品正常发
                              </StatusPill>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDateTime(item.grantedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
