/**
 * #34 /strategy/anti-scalper 黄牛防刷拦截策略（P0）
 * Tab1: SCALPER_GUARD 可视化 RuleBuilder（单品限购≥10件 & 同址24h高频阈值，改阈值立驱剧本①-D）
 * Tab2: 黄牛防刷白名单 CRUD（购机买家ID / 收件手机号 / 企采白名单地址，真写 Store）
 * Tab3: 拦截命中记录（点击单号打开820px订单抽屉，支持快捷复审放行或判刷单关闭）
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ExternalLink,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { RuleBuilder, TableActions } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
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
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import type { ScalperGuardAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

type WhitelistEntryType = 'BUYER_ID' | 'PHONE' | 'ADDRESS';

interface WhitelistRow {
  id: string;
  ruleId: string;
  ruleCode: string;
  type: WhitelistEntryType;
  value: string;
}

const WHITELIST_TYPE_LABELS: Record<WhitelistEntryType, string> = {
  BUYER_ID: '企采/VIP买家ID',
  PHONE: '白名单手机号',
  ADDRESS: '豁免收货地址',
};

export function AntiScalperStrategyPage() {
  const navigate = useNavigate();
  const {
    omsState,
    openSimulator,
    openOrderDrawer,
    dispatchWithToast,
    getCategoryBuilderProps,
  } = useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'WHITELIST' | 'HITS'>('RULES');
  const [newWlType, setNewWlType] = useState<WhitelistEntryType>('BUYER_ID');
  const [newWlValue, setNewWlValue] = useState('');

  const builderProps = useMemo(
    () => getCategoryBuilderProps('SCALPER_GUARD'),
    [getCategoryBuilderProps],
  );

  const primaryRule = builderProps.rules[0];
  const [selectedRuleId, setSelectedRuleId] = useState<string>(primaryRule?.id ?? '');
  const targetRule =
    builderProps.rules.find((r) => r.id === selectedRuleId) ?? primaryRule;

  // 聚合所有 SCALPER_GUARD 规则中的白名单项
  const whitelistRows = useMemo<WhitelistRow[]>(() => {
    const rows: WhitelistRow[] = [];
    for (const rule of builderProps.rules) {
      const act = rule.action as ScalperGuardAction;
      for (const v of act.whitelistBuyerIds ?? []) {
        rows.push({
          id: `${rule.id}::BUYER_ID::${v}`,
          ruleId: rule.id,
          ruleCode: rule.code,
          type: 'BUYER_ID',
          value: v,
        });
      }
      for (const v of act.whitelistPhones ?? []) {
        rows.push({
          id: `${rule.id}::PHONE::${v}`,
          ruleId: rule.id,
          ruleCode: rule.code,
          type: 'PHONE',
          value: v,
        });
      }
      for (const v of act.whitelistAddresses ?? []) {
        rows.push({
          id: `${rule.id}::ADDRESS::${v}`,
          ruleId: rule.id,
          ruleCode: rule.code,
          type: 'ADDRESS',
          value: v,
        });
      }
    }
    return rows;
  }, [builderProps.rules]);

  const handleAddWhitelist = () => {
    const trimmed = newWlValue.trim();
    if (!trimmed || !targetRule) return;
    const act = targetRule.action as ScalperGuardAction;
    const nextAction: ScalperGuardAction = {
      ...act,
      whitelistBuyerIds: [...(act.whitelistBuyerIds ?? [])],
      whitelistPhones: [...(act.whitelistPhones ?? [])],
      whitelistAddresses: [...(act.whitelistAddresses ?? [])],
    };

    if (newWlType === 'BUYER_ID') {
      if (nextAction.whitelistBuyerIds!.includes(trimmed)) return;
      nextAction.whitelistBuyerIds!.push(trimmed);
    } else if (newWlType === 'PHONE') {
      if (nextAction.whitelistPhones!.includes(trimmed)) return;
      nextAction.whitelistPhones!.push(trimmed);
    } else {
      if (nextAction.whitelistAddresses!.includes(trimmed)) return;
      nextAction.whitelistAddresses!.push(trimmed);
    }

    dispatchWithToast(
      {
        type: 'STRATEGY_SAVE_RULE',
        rule: { ...targetRule, action: nextAction },
      },
      `已添加「${trimmed}」至黄牛防刷白名单`,
    );
    setNewWlValue('');
  };

  const handleDeleteWhitelist = (row: WhitelistRow) => {
    const rule = builderProps.rules.find((r) => r.id === row.ruleId);
    if (!rule) return;
    const act = rule.action as ScalperGuardAction;
    const nextAction: ScalperGuardAction = {
      ...act,
      whitelistBuyerIds:
        row.type === 'BUYER_ID'
          ? (act.whitelistBuyerIds ?? []).filter((v) => v !== row.value)
          : act.whitelistBuyerIds ?? [],
      whitelistPhones:
        row.type === 'PHONE'
          ? (act.whitelistPhones ?? []).filter((v) => v !== row.value)
          : act.whitelistPhones ?? [],
      whitelistAddresses:
        row.type === 'ADDRESS'
          ? (act.whitelistAddresses ?? []).filter((v) => v !== row.value)
          : act.whitelistAddresses ?? [],
    };
    dispatchWithToast(
      {
        type: 'STRATEGY_SAVE_RULE',
        rule: { ...rule, action: nextAction },
      },
      `已从白名单移除「${row.value}」`,
    );
  };

  // 拦截命中订单（实时来自 orders.salesOrders + journeyEvents）
  const hitOrders = useMemo(() => {
    const shopMap = new Map(omsState.master.shops.map((s) => [s.id, s.name]));
    const scalperEventOrderIds = new Set(
      omsState.orders.journeyEvents
        .filter((e) => e.hitRuleCategory === 'SCALPER_GUARD')
        .map((e) => e.orderId),
    );
    return omsState.orders.salesOrders
      .filter(
        (o) =>
          o.tags.includes('TAG_SCALPER_SUSPECT') ||
          scalperEventOrderIds.has(o.id) ||
          (o.status === 'REAUDIT' && (o.reauditReason ?? '').includes('黄牛')),
      )
      .map((o) => {
        const totalQty = o.items.reduce((s, i) => s + i.qty, 0);
        return {
          order: o,
          shopName: shopMap.get(o.shopId) ?? o.shopId,
          totalQty,
        };
      });
  }, [omsState.orders.salesOrders, omsState.orders.journeyEvents, omsState.master.shops]);

  const totalRuleHits = useMemo(
    () => builderProps.rules.reduce((sum, r) => sum + r.hitCount, 0),
    [builderProps.rules],
  );
  const pendingReauditCount = hitOrders.filter((h) => h.order.status === 'REAUDIT').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="黄牛防刷拦截策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/orders/hold-pool')}
            >
              <ExternalLink className="size-3.5" />
              <span>前往复审待核池 ({pendingReauditCount})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>测试剧本①-D 黄牛拦截</span>
            </Button>
          </>
        }
      />

      {/* 顶部风控概览 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>防刷启用规则</span>
            <ShieldAlert className="size-4 text-rose-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900">
            {builderProps.rules.filter((r) => r.enabled).length} / {builderProps.rules.length}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>累计风控拦截次数</span>
            <XCircle className="size-4 text-rose-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-rose-600">
            {formatNumber(totalRuleHits)} 次
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>当前复审池疑似黄牛</span>
            <ShieldCheck className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-amber-700">
            {formatNumber(pendingReauditCount)} 笔
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>豁免白名单条目</span>
            <UserCheck className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-emerald-700">
            {formatNumber(whitelistRows.length)} 条
          </div>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'RULES' | 'WHITELIST' | 'HITS')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            防刷拦截规则编排 (SCALPER_GUARD)
          </TabsTrigger>
          <TabsTrigger value="WHITELIST" badge={whitelistRows.length}>
            企采/VIP防误杀白名单
          </TabsTrigger>
          <TabsTrigger value="HITS" badge={hitOrders.length}>
            拦截命中记录
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: RuleBuilder */}
        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="黄牛扫货与高频刷单拦截规则栈"
            subtitle="默认单品≥10件或同址24h≥4单即拦截进入复审池并挂疑似黄牛标；调高阈值（如改为15件）或停用开关将即时放行剧本①-D的12件爆品订单"
          />
        </TabsContent>

        {/* Tab 2: 白名单 CRUD */}
        <TabsContent value="WHITELIST" className="space-y-4">
          <Card>
            <CardHeader
              bordered
              title="新增白名单豁免条目"
              description="命中白名单的买家ID、收件手机号或企业采购地址将在 Stage 1 自动豁免防黄牛拦截，直接进入正常履约管线"
            />
            <CardContent className="pt-3.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_180px_1fr_auto]">
                <Select
                  value={targetRule?.id ?? ''}
                  onValueChange={setSelectedRuleId}
                >
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="绑定规则" />
                  </SelectTrigger>
                  <SelectContent>
                    {builderProps.rules.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.code} ({r.name.slice(0, 12)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={newWlType}
                  onValueChange={(v) => setNewWlType(v as WhitelistEntryType)}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BUYER_ID">企采/VIP买家ID</SelectItem>
                    <SelectItem value="PHONE">白名单手机号</SelectItem>
                    <SelectItem value="ADDRESS">豁免收货地址</SelectItem>
                  </SelectContent>
                </Select>

                <Input
                  inputSize="sm"
                  placeholder={
                    newWlType === 'BUYER_ID'
                      ? '例如：CUST-008'
                      : newWlType === 'PHONE'
                        ? '例如：138****8821'
                        : '输入完整收货地址...'
                  }
                  value={newWlValue}
                  onChange={(e) => setNewWlValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddWhitelist();
                  }}
                />

                <Button
                  variant="primary"
                  size="sm"
                  disabled={!newWlValue.trim() || !targetRule}
                  onClick={handleAddWhitelist}
                >
                  <Plus className="size-3.5" />
                  <span>加入白名单</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              bordered
              title={`已生效白名单明细 (${whitelistRows.length} 条)`}
              description="所有改动实时写入策略规则载荷并同步记录审计日志"
            />
            <CardContent className="p-0">
              {whitelistRows.length === 0 ? (
                <EmptyState
                  compact
                  title="暂未配置白名单条目"
                  description="可在上方添加企业集采账号或大客户收货地址，防止正常批量采购被误拦。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">豁免维度</th>
                        <th className="px-4 py-2.5">白名单匹配值</th>
                        <th className="px-4 py-2.5">所属拦截规则</th>
                        <th className="px-4 py-2.5 text-left">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {whitelistRows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <StatusPill
                              tone={
                                row.type === 'BUYER_ID'
                                  ? 'special'
                                  : row.type === 'PHONE'
                                    ? 'info'
                                    : 'success'
                              }
                              size="sm"
                            >
                              {WHITELIST_TYPE_LABELS[row.type]}
                            </StatusPill>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-900">
                            {row.value}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">
                            {row.ruleCode}
                          </td>
                          <td className="px-4 py-2.5 text-left">
                            <Button
                              variant="ghost"
                              size="xs"
                              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                              onClick={() => handleDeleteWhitelist(row)}
                            >
                              <Trash2 className="size-3" />
                              <span>移除</span>
                            </Button>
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

        {/* Tab 3: 拦截命中记录（支持直开订单抽屉与快捷处置） */}
        <TabsContent value="HITS">
          <Card>
            <CardHeader
              bordered
              title="黄牛防刷拦截命中订单台账"
              description="点击单号直接打开 820px 订单抽屉查看 7 节点 OrderJourney 命中证据，并可直接在此复审放行或判定刷单关闭释库"
            />
            <CardContent className="p-0">
              {hitOrders.length === 0 ? (
                <EmptyState
                  compact
                  title="当前暂无黄牛拦截命中单"
                  description="触发顶栏「业务演练模拟器」剧本①-D（爆品扫货12件）可立即生成拦截演示订单。"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-4 py-2.5">销售订单号</th>
                        <th className="px-4 py-2.5">来源店铺</th>
                        <th className="px-4 py-2.5">当前状态</th>
                        <th className="px-4 py-2.5 text-right">购买总件数</th>
                        <th className="px-4 py-2.5 text-right">实付金额</th>
                        <th className="px-4 py-2.5">拦截依据</th>
                        <th className="px-4 py-2.5">下单时间</th>
                        <th className="px-4 py-2.5 text-left">快捷处置</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {hitOrders.map(({ order, shopName, totalQty }) => (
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
                                order.status === 'REAUDIT'
                                  ? 'danger'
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
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#CB2634]">
                            {formatNumber(totalQty)} 件
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatCents(order.paidAmountCents)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-[240px] truncate">
                            {order.reauditReason ?? '命中黄牛单品超限/同址高频防刷规则'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDateTime(order.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 text-left">
                            {order.status === 'REAUDIT' ? (
                              <TableActions
                                maxVisible={2}
                                items={[
                                  {
                                    key: 'approve',
                                    label: '误杀放行',
                                    tone: 'primary',
                                    onClick: () =>
                                      dispatchWithToast(
                                        { type: 'ORDER_REAUDIT_APPROVE', orderId: order.id },
                                        '已复审放行并进入寻仓',
                                      ),
                                  },
                                  {
                                    key: 'scalper',
                                    label: '判刷单关闭',
                                    tone: 'danger',
                                    onClick: () =>
                                      dispatchWithToast(
                                        { type: 'ORDER_REAUDIT_CANCEL_SCALPER', orderId: order.id },
                                        '已判定刷单关闭并释放预占库存',
                                      ),
                                  },
                                ]}
                              />
                            ) : (
                              <span className="text-[11px] text-[#86909C]">已处置</span>
                            )}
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
