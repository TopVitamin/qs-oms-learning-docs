/**
 * #35 /strategy/tagging 订单与单据自动打标策略（P0）
 * ORDER_TAGGING 编排器（条件自动加挂多标签胶囊，所有下拉与胶囊实时读取全局 master.tags）
 * + 全局标签胶囊墙 + 近期自动打标命中单据预览
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ExternalLink, Play, Sparkles, Tag, Tags } from 'lucide-react';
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
import { useStrategyCenterContext } from './useStrategyActions';

export function TaggingStrategyPage() {
  const navigate = useNavigate();
  const { omsState, openSimulator, openOrderDrawer, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'TAGGED_ORDERS'>('RULES');

  const builderProps = useMemo(
    () => getCategoryBuilderProps('ORDER_TAGGING'),
    [getCategoryBuilderProps],
  );

  const tagByCode = useMemo(
    () => new Map(omsState.master.tags.map((t) => [t.code, t])),
    [omsState.master.tags],
  );

  const shopNameMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s.name])),
    [omsState.master.shops],
  );

  const taggedOrders = useMemo(
    () => omsState.orders.salesOrders.filter((o) => o.tags.length > 0).slice(0, 15),
    [omsState.orders.salesOrders],
  );

  const totalHits = useMemo(
    () => builderProps.rules.reduce((sum, r) => sum + r.hitCount, 0),
    [builderProps.rules],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="订单与单据自动打标策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/foundation/tags')}
            >
              <ExternalLink className="size-3.5" />
              <span>维护全局标签库 ({omsState.master.tags.length})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>模拟下单验证级联打标</span>
            </Button>
          </>
        }
      />

      {/* 全局标签字典胶囊预览墙（实时读取 master.tags） */}
      <Card>
        <CardHeader
          bordered
          title={`全局可用标签字典胶囊预览（共 ${formatNumber(omsState.master.tags.length)} 项，累计打标命中 ${formatNumber(totalHits)} 次）`}
          description="下方胶囊同步自基础中心「全局标签管理」，新增自定义标签后立即出现在打标策略的动作下拉选项中"
          extra={
            <span className="inline-flex items-center gap-1 text-[11px] text-[#1664FF]">
              <Sparkles className="size-3.5" />
              <span>支持多规则叠加 (stopOnMatch=false)</span>
            </span>
          }
        />
        <CardContent className="pt-3.5">
          <div className="flex flex-wrap gap-2">
            {omsState.master.tags.map((tag) => (
              <div
                key={tag.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2 py-1"
              >
                <StatusPill tone={tag.tone} dot size="sm">
                  {tag.name}
                </StatusPill>
                <span className="font-mono text-[11.5px] text-slate-400">{tag.code}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'RULES' | 'TAGGED_ORDERS')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            自动打标规则编排 (ORDER_TAGGING)
          </TabsTrigger>
          <TabsTrigger value="TAGGED_ORDERS" badge={taggedOrders.length}>
            近期带标签单据预览
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="订单与履约单自动打标规则栈"
            subtitle="打标规则默认支持叠加命中（stopOnMatch 关闭），例如抖音高值单可同时加挂「高值3C保价 + 直播间急单 + 优先发货」"
          />
        </TabsContent>

        <TabsContent value="TAGGED_ORDERS">
          <Card>
            <CardHeader
              bordered
              title="近期已自动加挂标签的销售订单"
              description="点击单号可打开 820px 详情抽屉，直观查看打标规则与后续物流保价/风控规则的级联命中链路"
            />
            <CardContent className="p-0">
              {taggedOrders.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Tags />}
                  title="暂无带标签订单"
                  description="触发模拟下单即可观察自动打标胶囊实时挂载。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">销售订单号</th>
                        <th className="px-4 py-2.5">来源店铺</th>
                        <th className="px-4 py-2.5 text-right">买家实付</th>
                        <th className="px-4 py-2.5">已挂标签胶囊</th>
                        <th className="px-4 py-2.5">订单状态</th>
                        <th className="px-4 py-2.5">下单时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {taggedOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <DocLink
                              docNo={order.orderNo}
                              docType="SALES_ORDER"
                              docId={order.id}
                              onOpen={() => openOrderDrawer(order.id, order.orderNo)}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            {shopNameMap.get(order.shopId) ?? order.shopId}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatCents(order.paidAmountCents)}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              {order.tags.map((code) => {
                                const def = tagByCode.get(code);
                                return (
                                  <StatusPill
                                    key={code}
                                    tone={def?.tone ?? 'special'}
                                    size="sm"
                                    icon={<Tag />}
                                  >
                                    {def?.name ?? code}
                                  </StatusPill>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusPill tone="info" dot size="sm">
                              {order.status}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDateTime(order.createdAt)}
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
