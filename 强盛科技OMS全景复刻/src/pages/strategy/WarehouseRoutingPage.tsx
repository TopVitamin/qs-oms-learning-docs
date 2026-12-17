/**
 * #29 /strategy/warehouse-routing 智能寻仓与仓店路由策略（P0）
 * WAREHOUSE_ROUTING 编排器（支持 STORE_THEN_WAREHOUSE ↔ WAREHOUSE_ONLY 实时切换、就全>就近>权重调优、按省市SKU实时试跑）
 * + 仓店覆盖省份与履约时效矩阵 Tab
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Building2,
  Compass,
  ExternalLink,
  MapPin,
  Play,
  Store,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { RuleBuilder } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatNumber } from '@/lib/format';
import type { WarehouseRoutingAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

const NODE_PREF_LABELS: Record<WarehouseRoutingAction['nodePreference'], string> = {
  STORE_THEN_WAREHOUSE: '门店O2O优先 → 大仓兜底',
  WAREHOUSE_ONLY: '仅电商大仓优先',
  WAREHOUSE_THEN_STORE: '大仓优先 → 门店兜底',
};

export function WarehouseRoutingPage() {
  const navigate = useNavigate();
  const { omsState, openSimulator, dispatchWithToast, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'MATRIX'>('RULES');
  const [provinceKeyword, setProvinceKeyword] = useState('');

  const builderProps = useMemo(
    () => getCategoryBuilderProps('WAREHOUSE_ROUTING'),
    [getCategoryBuilderProps],
  );

  const topActiveRule = builderProps.rules.find((r) => r.enabled);
  const topPref =
    (topActiveRule?.action as WarehouseRoutingAction | undefined)?.nodePreference ??
    'WAREHOUSE_ONLY';

  const quickSwitchPrimaryMode = (nextMode: WarehouseRoutingAction['nodePreference']) => {
    const targetRule = builderProps.rules[0];
    if (!targetRule) return;
    const prevAction = targetRule.action as WarehouseRoutingAction;
    dispatchWithToast(
      {
        type: 'STRATEGY_SAVE_RULE',
        rule: {
          ...targetRule,
          enabled: true,
          action: {
            ...prevAction,
            nodePreference: nextMode,
          },
        },
      },
      `首选寻仓模式已切换为「${NODE_PREF_LABELS[nextMode]}」`,
    );
  };

  // 构建 6 大实体仓实时正品可用总量与日出库托数产能
  const warehouseStats = useMemo(() => {
    const availByPw = new Map<string, number>();
    for (const li of omsState.inventory.logicalInventories) {
      if (li.logicalType === 'GOOD_SUPPLY') {
        availByPw.set(
          li.physicalWarehouseId,
          (availByPw.get(li.physicalWarehouseId) ?? 0) + li.availableQty,
        );
      }
    }
    return omsState.master.physicalWarehouses.map((pw) => ({
      pw,
      goodAvailableTotal: availByPw.get(pw.id) ?? 0,
      outlet: omsState.master.storeOutlets.find((s) => s.physicalWarehouseId === pw.id),
    }));
  }, [omsState.master.physicalWarehouses, omsState.master.storeOutlets, omsState.inventory.logicalInventories]);

  // 省份与仓店覆盖时效矩阵
  const filteredMatrixRows = useMemo(() => {
    const pwMap = new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w]));
    const lwMap = new Map(omsState.master.logicalWarehouses.map((l) => [l.id, l]));
    const kw = provinceKeyword.trim();
    return omsState.master.regionWarehouseRules
      .filter((r) => {
        if (!kw) return true;
        const pwName = pwMap.get(r.physicalWarehouseId)?.name ?? '';
        return (
          r.province.includes(kw) ||
          (r.city?.includes(kw) ?? false) ||
          pwName.includes(kw) ||
          r.physicalWarehouseId.includes(kw)
        );
      })
      .map((r) => ({
        rule: r,
        pw: pwMap.get(r.physicalWarehouseId),
        lw: lwMap.get(r.logicalWarehouseId),
      }));
  }, [omsState.master.regionWarehouseRules, omsState.master.physicalWarehouses, omsState.master.logicalWarehouses, provinceKeyword]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="智能寻仓与仓店路由策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/fulfillment/store-o2o')}
            >
              <ExternalLink className="size-3.5" />
              <span>门店O2O看板</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>模拟下单验证路由</span>
            </Button>
          </>
        }
      />

      {/* 顶部一键模式切换与实体仓概况 */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-3 shadow-[var(--shadow-card)] lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1D2129]">
                <Compass className="size-4 text-[#1664FF]" />
                <span>北上深同城首规则寻源模式快捷切换（即时影响剧本①-A与①-C）</span>
              </div>
              <p className="mt-1 text-xs text-[#4E5969]">
                当前首选生效模式：<strong className="font-semibold">{NODE_PREF_LABELS[topPref]}</strong>
                ；切换后可立即在右侧沙箱试跑或触发顶栏模拟器验证上海/深圳单分仓变化。
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant={topPref === 'STORE_THEN_WAREHOUSE' ? 'primary' : 'secondary'}
                onClick={() => quickSwitchPrimaryMode('STORE_THEN_WAREHOUSE')}
              >
                <Store className="size-3.5" />
                <span>门店优先 (O2O)</span>
              </Button>
              <Button
                size="xs"
                variant={topPref === 'WAREHOUSE_ONLY' ? 'primary' : 'secondary'}
                onClick={() => quickSwitchPrimaryMode('WAREHOUSE_ONLY')}
              >
                <Warehouse className="size-3.5" />
                <span>仅大仓优先</span>
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>在线履约节点</span>
            <Building2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums text-slate-900">
              {omsState.master.physicalWarehouses.filter((w) => w.type !== 'STORE_WAREHOUSE').length} 大仓 +{' '}
              {omsState.master.storeOutlets.filter((s) => s.o2oEnabled).length} 门店
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            覆盖 {omsState.master.regionWarehouseRules.length} 条省市时效路由明细
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'RULES' | 'MATRIX')}>
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            寻仓与仓店路由编排 (WAREHOUSE_ROUTING)
          </TabsTrigger>
          <TabsTrigger value="MATRIX" badge={omsState.master.regionWarehouseRules.length}>
            仓店覆盖省份与时效矩阵
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="智能寻仓与O2O仓店路由规则栈"
            subtitle="支持调整门店优先/仅大仓模式、三大中心仓权重与门店并发阈值；右侧沙箱按收货省市+物料实时调用 runSourcingEngine 试跑寻仓"
          />
        </TabsContent>

        <TabsContent value="MATRIX" className="space-y-4">
          {/* 6大实体仓实时负载与可用库存快览 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {warehouseStats.map(({ pw, goodAvailableTotal, outlet }) => (
              <div
                key={pw.id}
                className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900">{pw.name}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {pw.code} · {pw.province} {pw.city}
                    </div>
                  </div>
                  <StatusPill
                    tone={pw.type === 'STORE_WAREHOUSE' ? 'special' : 'info'}
                    size="sm"
                  >
                    {pw.type === 'STORE_WAREHOUSE' ? '门店O2O仓' : '中心/区域大仓'}
                  </StatusPill>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50/80 p-2 text-center">
                  <div>
                    <div className="text-[11.5px] text-slate-400">正品总可用</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {formatNumber(goodAvailableTotal)} 件
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-slate-400">日产能上限</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-800">
                      {pw.dailyOutboundPalletCapacity} 托
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-slate-400">
                      {outlet ? '接单SLA' : '默认物流'}
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
                      {outlet ? `${outlet.acceptSlaMinutes}分钟` : pw.defaultCarrierCode}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 覆盖省份与履约时效矩阵表 */}
          <Card>
            <CardHeader
              bordered
              title="仓店覆盖省份与承诺履约时效矩阵"
              description="同城北上深优先匹配智联体验店（2小时达），其余省市按区域仓群优先级与库存深度分配三大中心仓"
              extra={
                <div className="w-56">
                  <Input
                    inputSize="sm"
                    placeholder="筛选省份 / 城市 / 仓库..."
                    value={provinceKeyword}
                    onChange={(e) => setProvinceKeyword(e.target.value)}
                  />
                </div>
              }
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-4 py-2.5">目标省 / 市</th>
                      <th className="px-4 py-2.5">优先级</th>
                      <th className="px-4 py-2.5">履约实体仓</th>
                      <th className="px-4 py-2.5">发货逻辑仓</th>
                      <th className="px-4 py-2.5">判定模式</th>
                      <th className="px-4 py-2.5 text-right">预计妥投时效</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMatrixRows.map(({ rule, pw, lw }) => (
                      <tr key={rule.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="size-3.5 text-slate-400" />
                            <span>
                              {rule.province}
                              {rule.city ? ` / ${rule.city}` : '（全省覆盖）'}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex h-5 min-w-[28px] items-center justify-center rounded bg-[#EEF4FF] px-1.5 font-mono text-[11px] font-semibold tabular-nums text-[#1664FF]">
                            P{rule.priority}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-800">
                            {pw?.name ?? rule.physicalWarehouseId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {rule.physicalWarehouseId}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {lw?.name ?? rule.logicalWarehouseId}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusPill
                            tone={rule.judgeMode === 'PRIORITY_FIRST' ? 'info' : 'special'}
                            size="sm"
                          >
                            {rule.judgeMode === 'PRIORITY_FIRST' ? '优先级优先' : '库存深度优先'}
                          </StatusPill>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          <span
                            className={
                              rule.estimatedTransitHours <= 2
                                ? 'text-[#1664FF]'
                                : rule.estimatedTransitHours <= 24
                                  ? 'text-[#1D2129]'
                                  : 'text-[#4E5969]'
                            }
                          >
                            {rule.estimatedTransitHours} 小时
                          </span>
                        </td>
                      </tr>
                    ))}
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
