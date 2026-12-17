/**
 * #27 /strategy/order-audit 自动审单与Hold单策略（P0）
 * 双Tab可视化 RuleBuilder（Tab1 AUTO_AUDIT 自动审单放行 + Tab2 HOLD_RULE 付款缓冲与大额/留言Hold）
 * + Tab3 近期审单与Hold命中轨迹（支持一键跳转订单抽屉与顶栏模拟器联演）
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  PauseCircle,
  Play,
  ShieldCheck,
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
import type { AutoAuditAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

export function OrderAuditStrategyPage() {
  const navigate = useNavigate();
  const {
    omsState,
    highlightRuleId,
    openSimulator,
    openOrderDrawer,
    getCategoryBuilderProps,
  } = useStrategyCenterContext();

  const auditBuilderProps = useMemo(
    () => getCategoryBuilderProps('AUTO_AUDIT'),
    [getCategoryBuilderProps],
  );
  const holdBuilderProps = useMemo(
    () => getCategoryBuilderProps('HOLD_RULE'),
    [getCategoryBuilderProps],
  );

  const [activeTab, setActiveTab] = useState<'AUTO_AUDIT' | 'HOLD_RULE' | 'RECENT_HITS'>('AUTO_AUDIT');

  useEffect(() => {
    if (!highlightRuleId) return;
    if (holdBuilderProps.rules.some((r) => r.id === highlightRuleId)) {
      setActiveTab('HOLD_RULE');
    } else if (auditBuilderProps.rules.some((r) => r.id === highlightRuleId)) {
      setActiveTab('AUTO_AUDIT');
    }
  }, [highlightRuleId, auditBuilderProps.rules, holdBuilderProps.rules]);

  const holdBufferRule = holdBuilderProps.rules.find((r) => r.code === 'STR-HOLD-001');
  const activeHoldOrders = useMemo(
    () => omsState.orders.salesOrders.filter((o) => o.status === 'HOLD'),
    [omsState.orders.salesOrders],
  );
  const pendingAuditOrders = useMemo(
    () => omsState.orders.salesOrders.filter((o) => o.status === 'PENDING_AUDIT'),
    [omsState.orders.salesOrders],
  );

  const totalAuditHits = useMemo(
    () => auditBuilderProps.rules.reduce((sum, r) => sum + r.hitCount, 0),
    [auditBuilderProps.rules],
  );
  const totalHoldHits = useMemo(
    () => holdBuilderProps.rules.reduce((sum, r) => sum + r.hitCount, 0),
    [holdBuilderProps.rules],
  );

  const ignoreRemarkKeywords = useMemo(() => {
    const kws = new Set<string>();
    for (const r of auditBuilderProps.rules) {
      const act = r.action as AutoAuditAction;
      for (const kw of act.ignoreRemarkKeywords ?? []) {
        kws.add(kw);
      }
    }
    return Array.from(kws);
  }, [auditBuilderProps.rules]);

  const recentAuditOrHoldOrders = useMemo(() => {
    const shopMap = new Map(omsState.master.shops.map((s) => [s.id, s.name]));
    return omsState.orders.salesOrders
      .filter((o) => o.status === 'HOLD' || o.status === 'PENDING_AUDIT' || Boolean(o.auditedAt))
      .slice(0, 12)
      .map((o) => ({
        order: o,
        shopName: shopMap.get(o.shopId) ?? o.shopId,
      }));
  }, [omsState.orders.salesOrders, omsState.master.shops]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="自动审单与Hold单策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/orders/hold-pool')}
            >
              <ExternalLink className="size-3.5" />
              <span>查看Hold暂存池 ({activeHoldOrders.length})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>用剧本①验证生效</span>
            </Button>
          </>
        }
      />

      {/* 顶部实时联动指标卡 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>自动审单启用规则</span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-slate-900">
              {auditBuilderProps.rules.filter((r) => r.enabled).length} / {auditBuilderProps.rules.length}
            </span>
            <span className="text-xs tabular-nums text-emerald-600">
              累计放行 {formatNumber(totalAuditHits)} 单
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Hold暂存启用规则</span>
            <PauseCircle className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-slate-900">
              {holdBuilderProps.rules.filter((r) => r.enabled).length} / {holdBuilderProps.rules.length}
            </span>
            <span className="text-xs tabular-nums text-amber-600">
              累计挂起 {formatNumber(totalHoldHits)} 单
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>当前Hold暂存池</span>
            <Clock className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-amber-700">
              {formatNumber(activeHoldOrders.length)}
            </span>
            <span className="text-xs text-slate-400">
              待人工审单 {formatNumber(pendingAuditOrders.length)} 笔
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>15分钟付款缓冲状态</span>
            <ShieldCheck className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <StatusPill tone={holdBufferRule?.enabled ? 'warning' : 'neutral'} dot size="sm">
              {holdBufferRule?.enabled ? '已开启（新单先Hold15分）' : '已关闭（标准单直通出库）'}
            </StatusPill>
          </div>
        </div>
      </div>

      {/* 演示联动提示条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-2.5 text-xs text-[#1D2129]">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
          <span>
            管线执行顺序：<strong className="font-semibold">Stage 4 HOLD_RULE（先判挂起）</strong> →{' '}
            <strong className="font-semibold">Stage 5 AUTO_AUDIT（再判免审放行）</strong>。
            若关闭 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-AUDIT-001</code>，剧本①-A新单将滞留待审池；若开启{' '}
            <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-HOLD-001</code>，天猫/抖音常规单将自动进入15分钟Hold池。
          </span>
        </div>
      </div>

      {/* 三Tab编排与追溯工作台 */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'AUTO_AUDIT' | 'HOLD_RULE' | 'RECENT_HITS')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="AUTO_AUDIT" badge={auditBuilderProps.rules.length}>
            自动审单放行 (AUTO_AUDIT)
          </TabsTrigger>
          <TabsTrigger value="HOLD_RULE" badge={holdBuilderProps.rules.length}>
            Hold暂存拦截 (HOLD_RULE)
          </TabsTrigger>
          <TabsTrigger value="RECENT_HITS" badge={recentAuditOrHoldOrders.length}>
            备注白名单与审单记录
          </TabsTrigger>
        </TabsList>

        <TabsContent value="AUTO_AUDIT">
          <RuleBuilder
            {...auditBuilderProps}
            title="自动审单放行规则栈"
            subtitle="校验无特殊留言、金额阈值、非黄牛标签及价格容差后自动放行进入拆合单与寻仓；支持右侧模拟正常单/大额备注单试跑"
          />
        </TabsContent>

        <TabsContent value="HOLD_RULE">
          <RuleBuilder
            {...holdBuilderProps}
            title="Hold暂存与付款缓冲规则栈"
            subtitle="用于大促付款后15分钟防秒退缓冲、单笔≥¥3,000高客单或买家特殊留言强制挂起人工核实"
          />
        </TabsContent>

        <TabsContent value="RECENT_HITS" className="space-y-4">
          <Card>
            <CardHeader
              bordered
              title="无害买家留言自动忽略词白名单"
              description="当订单买家留言仅包含下列常规无害词时，自动审单引擎将视同无特殊留言直接放行（可在 AUTO_AUDIT 规则中编辑）"
            />
            <CardContent className="pt-3.5">
              {ignoreRemarkKeywords.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {ignoreRemarkKeywords.map((kw) => (
                    <StatusPill key={kw} tone="info" size="md">
                      “{kw}”
                    </StatusPill>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">暂未配置忽略备注关键词</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              bordered
              title="近期自动审单放行与Hold挂起订单"
              description="点击订单号即可滑出 820px DetailDrawer 查看完整 7 节点 OrderJourney 策略命中徽标"
              extra={
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => navigate('/orders/hold-pool')}
                >
                  前往Hold与复审池 →
                </Button>
              }
            />
            <CardContent className="p-0">
              {recentAuditOrHoldOrders.length === 0 ? (
                <EmptyState
                  compact
                  title="暂无审单或Hold订单记录"
                  description="可通过顶栏「业务演练模拟器」触发剧本①实时生成演练订单。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">订单号</th>
                        <th className="px-4 py-2.5">来源店铺</th>
                        <th className="px-4 py-2.5">当前状态</th>
                        <th className="px-4 py-2.5 text-right">买家实付</th>
                        <th className="px-4 py-2.5">买家留言 / Hold原因</th>
                        <th className="px-4 py-2.5">审单/下单时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recentAuditOrHoldOrders.map(({ order, shopName }) => (
                        <tr key={order.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <DocLink
                              docNo={order.orderNo}
                              docType="SALES_ORDER"
                              docId={order.id}
                              onOpen={() => openOrderDrawer(order.id, order.orderNo)}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{shopName}</td>
                          <td className="px-4 py-2.5">
                            <StatusPill
                              tone={
                                order.status === 'HOLD'
                                  ? 'warning'
                                  : order.status === 'PENDING_AUDIT'
                                    ? 'info'
                                    : order.status === 'CANCELLED'
                                      ? 'neutral'
                                      : 'success'
                              }
                              dot
                              size="sm"
                            >
                              {order.status}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatCents(order.paidAmountCents)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-[280px] truncate">
                            {order.holdReasonLabel
                              ? `Hold：${order.holdReasonLabel}`
                              : order.buyerRemark || '标准免审放行'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDateTime(order.auditedAt ?? order.createdAt)}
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
