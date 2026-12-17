/**
 * #30 /strategy/logistics-routing 分物流匹配与停运管控（P0）
 * LOGISTICS_MATCH 编排器（高值≥¥800顺丰保价、常规中通标快西藏停运降级京东）
 * + Tab2 仓库合作物流与区域停运黑名单管理（支持编辑停运黑名单省份并实时演示中通西藏降级！）
 */

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Play,
  Plus,
  Truck,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { RuleBuilder } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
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
import { formatCents, formatNumber } from '@/lib/format';
import type { LogisticsCarrier, LogisticsMatchAction } from '@/types';
import { PROVINCE_OPTIONS } from './strategySchemas';
import { useStrategyCenterContext } from './useStrategyActions';

export function LogisticsRoutingPage() {
  const { omsState, openSimulator, dispatchWithToast, getCategoryBuilderProps } =
    useStrategyCenterContext();

  const [activeTab, setActiveTab] = useState<'RULES' | 'BLACKLIST'>('RULES');
  const [selectedProvinceByCarrier, setSelectedProvinceByCarrier] = useState<
    Record<string, string>
  >({});

  const builderProps = useMemo(
    () => getCategoryBuilderProps('LOGISTICS_MATCH'),
    [getCategoryBuilderProps],
  );

  const totalSuspendedCount = useMemo(
    () =>
      omsState.master.carriers.reduce((sum, c) => sum + c.suspendedProvinces.length, 0),
    [omsState.master.carriers],
  );

  const ztoCarrier = omsState.master.carriers.find((c) => c.code === 'ZTO');
  const ztoRule = builderProps.rules.find(
    (r) => (r.action as LogisticsMatchAction).carrierCode === 'ZTO',
  );
  const ztoAction = ztoRule?.action as LogisticsMatchAction | undefined;
  const isTibetSuspended =
    Boolean(ztoCarrier?.suspendedProvinces.includes('西藏自治区')) ||
    Boolean(ztoAction?.blacklistProvinces?.includes('西藏自治区'));

  const warehouseNameMap = useMemo(
    () => new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w.name])),
    [omsState.master.physicalWarehouses],
  );

  const handleAddSuspendedProvince = (carrier: LogisticsCarrier) => {
    const prov = selectedProvinceByCarrier[carrier.id];
    if (!prov) return;
    if (carrier.suspendedProvinces.includes(prov)) return;

    const updatedCarrier: LogisticsCarrier = {
      ...carrier,
      suspendedProvinces: [...carrier.suspendedProvinces, prov],
    };
    dispatchWithToast(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'carrier',
        record: updatedCarrier as unknown as Record<string, unknown>,
      },
      `已将「${prov}」加入 ${carrier.name} 停运黑名单`,
    );
    setSelectedProvinceByCarrier((prev) => ({ ...prev, [carrier.id]: '' }));
  };

  const handleRemoveSuspendedProvince = (carrier: LogisticsCarrier, prov: string) => {
    const updatedCarrier: LogisticsCarrier = {
      ...carrier,
      suspendedProvinces: carrier.suspendedProvinces.filter((p) => p !== prov),
    };
    dispatchWithToast(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'carrier',
        record: updatedCarrier as unknown as Record<string, unknown>,
      },
      `已从 ${carrier.name} 解除「${prov}」停运管控`,
    );

    // 若关联物流策略规则也含该省黑名单，一并提示或保持清晰一致
    const matchingRule = builderProps.rules.find(
      (r) =>
        (r.action as LogisticsMatchAction).carrierCode === carrier.code &&
        (r.action as LogisticsMatchAction).blacklistProvinces?.includes(prov),
    );
    if (matchingRule) {
      const act = matchingRule.action as LogisticsMatchAction;
      dispatchWithToast(
        {
          type: 'STRATEGY_SAVE_RULE',
          rule: {
            ...matchingRule,
            action: {
              ...act,
              blacklistProvinces: act.blacklistProvinces.filter((p) => p !== prov),
            },
          },
        },
        `已同步从规则 ${matchingRule.code} 移除「${prov}」`,
      );
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="分物流匹配与停运管控"
        actions={
          <Button variant="primary" size="sm" onClick={openSimulator}>
            <Play className="size-3.5 fill-current" />
            <span>模拟下单测试分物流</span>
          </Button>
        }
      />

      {/* 顶部关键指标 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>启用物流策略</span>
            <Truck className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900">
            {builderProps.rules.filter((r) => r.enabled).length} / {builderProps.rules.length}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>合作承运商数</span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-slate-900">
            {omsState.master.carriers.filter((c) => c.status === 'ACTIVE').length} 家
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>当前停运黑名单区域</span>
            <Ban className="size-4 text-rose-500" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tabular-nums text-rose-600">
            {formatNumber(totalSuspendedCount)} 项
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>中通西藏停运自动降级</span>
            <AlertTriangle className="size-4 text-amber-500" />
          </div>
          <div className="mt-1.5">
            <StatusPill tone={isTibetSuspended ? 'warning' : 'success'} dot size="sm">
              {isTibetSuspended
                ? `生效中 → 降级 ${ztoAction?.fallbackCarrierCode ?? 'JD_LOGISTICS'}`
                : '西藏正常派送'}
            </StatusPill>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'RULES' | 'BLACKLIST')}>
        <TabsList variant="underline">
          <TabsTrigger value="RULES" badge={builderProps.rules.length}>
            分物流匹配规则编排 (LOGISTICS_MATCH)
          </TabsTrigger>
          <TabsTrigger value="BLACKLIST" badge={totalSuspendedCount}>
            合作物流与停运黑名单管控
          </TabsTrigger>
        </TabsList>

        <TabsContent value="RULES">
          <RuleBuilder
            {...builderProps}
            title="分物流承运商匹配规则栈"
            subtitle="支持按实付金额(≥¥800强制顺丰保价)、标签、省份配置首选承运商与停运降级备选；右侧选择「西藏停运自动降级单」可立即验证降级"
          />
        </TabsContent>

        <TabsContent value="BLACKLIST" className="space-y-4">
          {/* 中通西藏停运自动降级实时演示卡 */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/55 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                  <AlertTriangle className="size-4 text-amber-600" />
                  <span>区域停运熔断自动降级演示：中通快递（西藏自治区）</span>
                </div>
                <p className="text-xs text-amber-900/80">
                  当常规数码配件单（实付 &lt; ¥800，收件省份 = 西藏自治区）命中中通规则{' '}
                  <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-LOG-002</code> 时，引擎实时检测承运商与规则停运黑名单并自动降级承运商，避免拉面单失败卡单：
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-amber-200/90 bg-white px-3 py-2 text-xs">
                <StatusPill tone="neutral" size="sm">
                  首选: ZTO 中通
                </StatusPill>
                <ArrowRight className="size-3.5 text-amber-500" />
                {isTibetSuspended ? (
                  <>
                    <StatusPill tone="danger" size="sm">
                      西藏停运命中
                    </StatusPill>
                    <ArrowRight className="size-3.5 text-emerald-500" />
                    <StatusPill tone="success" dot size="sm">
                      自动降级: {ztoAction?.fallbackCarrierCode ?? 'JD_LOGISTICS'}
                    </StatusPill>
                  </>
                ) : (
                  <StatusPill tone="success" dot size="sm">
                    正常下发 ZTO 中通
                  </StatusPill>
                )}
              </div>
            </div>
          </div>

          {/* 4大合作承运商 + 合作仓 + 可编辑停运省份黑名单 */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            {omsState.master.carriers.map((carrier) => {
              const availableProvinces = PROVINCE_OPTIONS.filter(
                (p) => !carrier.suspendedProvinces.includes(p.value),
              );
              const selectedProv = selectedProvinceByCarrier[carrier.id] ?? '';

              return (
                <Card key={carrier.id}>
                  <CardHeader
                    bordered
                    title={`${carrier.name} (${carrier.code})`}
                    description={`首重基价 ${formatCents(carrier.baseFreightCents)} · 续重 ${formatCents(carrier.extraKgFreightCents)}/kg`}
                    extra={
                      <StatusPill
                        tone={carrier.status === 'ACTIVE' ? 'success' : 'neutral'}
                        dot
                        size="sm"
                      >
                        {carrier.serviceType === 'INTRA_CITY' ? '同城闪送' : '标准快递'}
                      </StatusPill>
                    }
                  />
                  <CardContent className="space-y-3 pt-3.5">
                    {/* 合作发货仓 */}
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                        已开通合作实体仓（{carrier.supportedWarehouseIds.length} 仓）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {carrier.supportedWarehouseIds.map((whId) => (
                          <span
                            key={whId}
                            className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                          >
                            {warehouseNameMap.get(whId) ?? whId}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* 可编辑停运黑名单省份 */}
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-700">
                          停运黑名单省份（命中即自动切换降级物流）
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          {carrier.suspendedProvinces.length} 省停运
                        </span>
                      </div>

                      {carrier.suspendedProvinces.length === 0 ? (
                        <div className="mb-2.5 text-xs text-emerald-700">
                          全网正常揽收派送，无停运省份
                        </div>
                      ) : (
                        <div className="mb-2.5 flex flex-wrap gap-1.5">
                          {carrier.suspendedProvinces.map((prov) => (
                            <span
                              key={prov}
                              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-200/90"
                            >
                              <span>{prov}</span>
                              <button
                                type="button"
                                aria-label={`解除 ${carrier.name} 在 ${prov} 的停运`}
                                onClick={() => handleRemoveSuspendedProvince(carrier, prov)}
                                className="rounded-full p-0.5 text-rose-400 hover:bg-rose-100 hover:text-rose-700"
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Select
                            value={selectedProv}
                            onValueChange={(val) =>
                              setSelectedProvinceByCarrier((prev) => ({
                                ...prev,
                                [carrier.id]: val,
                              }))
                            }
                          >
                            <SelectTrigger size="sm">
                              <SelectValue placeholder="选择新增停运省份..." />
                            </SelectTrigger>
                            <SelectContent>
                              {availableProvinces.map((p) => (
                                <SelectItem key={p.value} value={p.value}>
                                  {p.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!selectedProv}
                          onClick={() => handleAddSuspendedProvince(carrier)}
                        >
                          <Plus className="size-3.5" />
                          <span>加入黑名单</span>
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
