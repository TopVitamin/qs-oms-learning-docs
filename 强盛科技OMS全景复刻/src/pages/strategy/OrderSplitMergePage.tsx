/**
 * #28 /strategy/order-split-merge 自动合单与拆单策略（P0）
 * MERGE_SPLIT 编排器（实物+虚拟延保自动拆单、按库存拆现货先发[直驱剧本①-E]、同址24h轻件合单）
 * + 近期命中拆合单记录 Tab
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Combine,
  ExternalLink,
  GitBranch,
  Layers,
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
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import type { MergeSplitAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

export function OrderSplitMergePage() {
  const navigate = useNavigate();
  const { omsState, openSimulator, openOrderDrawer, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'RECORDS'>('RULES');
  const builderProps = useMemo(
    () => getCategoryBuilderProps('MERGE_SPLIT'),
    [getCategoryBuilderProps],
  );

  const stockSplitRule = builderProps.rules.find((r) => {
    const act = r.action as MergeSplitAction;
    return act.mode === 'SPLIT' && act.splitDimension === 'BY_STOCK_AVAILABILITY';
  });

  const virtualSplitRule = builderProps.rules.find((r) => {
    const act = r.action as MergeSplitAction;
    return act.mode === 'SPLIT' && act.splitDimension === 'BY_MATERIAL_CATEGORY';
  });

  const outOfStockOrders = useMemo(
    () => omsState.orders.salesOrders.filter((o) => o.status === 'OUT_OF_STOCK'),
    [omsState.orders.salesOrders],
  );

  const splitMergeRecords = useMemo(() => {
    const shopMap = new Map(omsState.master.shops.map((s) => [s.id, s.name]));
    const fulfillmentByOrder = new Map<string, number>();
    for (const fo of omsState.orders.fulfillments) {
      fulfillmentByOrder.set(fo.orderId, (fulfillmentByOrder.get(fo.orderId) ?? 0) + 1);
    }

    const hitOrderIds = new Set(
      omsState.orders.journeyEvents
        .filter((ev) => ev.hitRuleCategory === 'MERGE_SPLIT')
        .map((ev) => ev.orderId),
    );

    return omsState.orders.salesOrders
      .filter((o) => {
        const hasVirtual = o.items.some((i) => i.materialType === 'VIRTUAL_CARD');
        const hasPhysical = o.items.some((i) => i.materialType !== 'VIRTUAL_CARD');
        const multiFo = (fulfillmentByOrder.get(o.id) ?? 0) > 1;
        return (
          hitOrderIds.has(o.id) ||
          multiFo ||
          (hasVirtual && hasPhysical) ||
          o.status === 'PARTIALLY_SHIPPED'
        );
      })
      .map((o) => {
        const hasVirtual = o.items.some((i) => i.materialType === 'VIRTUAL_CARD');
        const hasPhysical = o.items.some((i) => i.materialType !== 'VIRTUAL_CARD');
        const foCount = fulfillmentByOrder.get(o.id) ?? 0;
        const relatedEvent = omsState.orders.journeyEvents.find(
          (ev) => ev.orderId === o.id && ev.hitRuleCategory === 'MERGE_SPLIT',
        );
        const typeLabel = relatedEvent?.hitRuleName
          ? relatedEvent.hitRuleName
          : hasVirtual && hasPhysical
            ? '实物 + 虚拟延保卡自动拆单'
            : o.status === 'PARTIALLY_SHIPPED'
              ? '按库存拆分现货先发'
              : `多履约单拆分 (${foCount}张发货单)`;

        return {
          order: o,
          shopName: shopMap.get(o.shopId) ?? o.shopId,
          foCount,
          typeLabel,
          detail: relatedEvent?.detail ?? `关联 ${foCount} 张履约单，共 ${o.items.length} 行子物料`,
        };
      });
  }, [omsState.orders, omsState.master.shops]);

  const totalHits = useMemo(
    () => builderProps.rules.reduce((sum, r) => sum + r.hitCount, 0),
    [builderProps.rules],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="自动合单与拆单策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/orders/out-of-stock')}
            >
              <ExternalLink className="size-3.5" />
              <span>缺货订单池 ({outOfStockOrders.length})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>测试剧本①-E 缺货拆单</span>
            </Button>
          </>
        }
      />

      {/* 顶部关键状态汇总 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>启用拆合规则</span>
            <GitBranch className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-slate-900">
              {builderProps.rules.filter((r) => r.enabled).length} / {builderProps.rules.length}
            </span>
            <span className="text-xs tabular-nums text-slate-500">
              累计命中 {formatNumber(totalHits)} 次
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>按库存拆现货先发</span>
            <Layers className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5">
            <StatusPill tone={stockSplitRule?.enabled ? 'success' : 'warning'} dot size="sm">
              {stockSplitRule?.enabled
                ? '已开启（剧本①-E拆现货先发）'
                : '已关闭（剧本①-E整单进缺货池）'}
            </StatusPill>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>实物/虚拟延保拆单</span>
            <Combine className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5">
            <StatusPill tone={virtualSplitRule?.enabled ? 'special' : 'neutral'} dot size="sm">
              {virtualSplitRule?.enabled ? '已开启（虚拟卡即时发码）' : '已关闭'}
            </StatusPill>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>近期拆合单据数</span>
            <Sparkles className="size-4 text-sky-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-slate-900">
              {formatNumber(splitMergeRecords.length)}
            </span>
            <span className="text-xs text-slate-400">
              缺货池待处理 {formatNumber(outOfStockOrders.length)} 笔
            </span>
          </div>
        </div>
      </div>

      {/* 剧本①-E联动说明条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/55 px-4 py-2.5 text-xs text-amber-950">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-amber-600" />
          <span>
            演练提示：开启 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-MS-002</code>「缺货订单按库存自动拆分现货先发」后，触发顶栏模拟器
            <strong className="font-semibold"> 剧本①-E（50件移动电源）</strong> 将自动把现有现货拆出先发，而不再整单阻断在缺货池。
          </span>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'RULES' | 'RECORDS')}>
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            拆合单规则编排 (MERGE_SPLIT)
          </TabsTrigger>
          <TabsTrigger value="RECORDS" badge={splitMergeRecords.length}>
            近期命中拆合记录
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="自动合单与多级拆单规则栈"
            subtitle="支持按实物/虚拟品拆分、按可用库存拆现货先发、同店同址24小时轻件自动合单并写VAS合包服务码"
          />
        </TabsContent>

        <TabsContent value="RECORDS">
          <Card>
            <CardHeader
              bordered
              title="近期拆合单与多履约单命中记录"
              description="实时汇总触发拆单（虚拟/实物拆分、按库存先发现货、跨仓拆单）与合单的销售单，点击单号可联查关联发货单"
            />
            <CardContent className="p-0">
              {splitMergeRecords.length === 0 ? (
                <EmptyState
                  compact
                  title="暂无命中拆合记录"
                  description="开启按库存拆单并在顶栏模拟器运行剧本①-E，或创建含Care+延保卡订单即可在此查看拆单记录。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">销售订单号</th>
                        <th className="px-4 py-2.5">店铺</th>
                        <th className="px-4 py-2.5">拆合模式 / 命中规则</th>
                        <th className="px-4 py-2.5">订单状态</th>
                        <th className="px-4 py-2.5 text-right">关联发货单</th>
                        <th className="px-4 py-2.5 text-right">实付金额</th>
                        <th className="px-4 py-2.5">拆合说明</th>
                        <th className="px-4 py-2.5">下单时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {splitMergeRecords.map((row) => (
                        <tr key={row.order.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <DocLink
                              docNo={row.order.orderNo}
                              docType="SALES_ORDER"
                              docId={row.order.id}
                              onOpen={() => openOrderDrawer(row.order.id, row.order.orderNo)}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{row.shopName}</td>
                          <td className="px-4 py-2.5">
                            <StatusPill tone="special" size="sm">
                              {row.typeLabel}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusPill
                              tone={
                                row.order.status === 'PARTIALLY_SHIPPED'
                                  ? 'warning'
                                  : row.order.status === 'SHIPPED' || row.order.status === 'COMPLETED'
                                    ? 'success'
                                    : 'info'
                              }
                              dot
                              size="sm"
                            >
                              {row.order.status}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-800">
                            {formatNumber(row.foCount)} 张
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatCents(row.order.paidAmountCents)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500 max-w-[260px] truncate">
                            {row.detail}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDateTime(row.order.createdAt)}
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
