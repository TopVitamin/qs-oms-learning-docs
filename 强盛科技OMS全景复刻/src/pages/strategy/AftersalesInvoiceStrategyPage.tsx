/**
 * #36 /strategy/aftersales-invoice 售后自审与发票策略（P0）
 * 双Tab可视化 RuleBuilder：
 * - Tab1: AFTERSALES_AUTO_AUDIT（未发秒撤 / 已推WMS自动拦截 / 退货原仓分流 / 良品SN匹配AG自动退，直驱剧本④）
 * - Tab2: INVOICE_DELAY（按店铺触发节点延迟N天开数电蓝票、全额退款自动红冲开关、硬件13%/延保6%税率配置）
 * - Tab3: 近期售后拦截与数电蓝红票执行联查
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ExternalLink,
  FileCheck2,
  Play,
  Receipt,
  RotateCcw,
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
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  formatBasisPoints,
  formatCents,
  formatDateTime,
  formatNumber,
} from '@/lib/format';
import type { AfterSalesAutoAuditAction, InvoiceDelayAction } from '@/types';
import { useStrategyCenterContext } from './useStrategyActions';

export function AftersalesInvoiceStrategyPage() {
  const navigate = useNavigate();
  const {
    omsState,
    highlightRuleId,
    openSimulator,
    openDoc,
    getCategoryBuilderProps,
  } = useStrategyCenterContext();

  const aftersalesBuilderProps = useMemo(
    () => getCategoryBuilderProps('AFTERSALES_AUTO_AUDIT'),
    [getCategoryBuilderProps],
  );
  const invoiceBuilderProps = useMemo(
    () => getCategoryBuilderProps('INVOICE_DELAY'),
    [getCategoryBuilderProps],
  );

  const [activeTab, setActiveTab] = useState<
    'AFTERSALES_AUTO_AUDIT' | 'INVOICE_DELAY' | 'RECENT_DOCS'
  >('AFTERSALES_AUTO_AUDIT');

  useEffect(() => {
    if (!highlightRuleId) return;
    if (invoiceBuilderProps.rules.some((r) => r.id === highlightRuleId)) {
      setActiveTab('INVOICE_DELAY');
    } else if (aftersalesBuilderProps.rules.some((r) => r.id === highlightRuleId)) {
      setActiveTab('AFTERSALES_AUTO_AUDIT');
    }
  }, [highlightRuleId, aftersalesBuilderProps.rules, invoiceBuilderProps.rules]);

  const activeAsAction = (
    aftersalesBuilderProps.rules.find((r) => r.enabled) ?? aftersalesBuilderProps.rules[0]
  )?.action as AfterSalesAutoAuditAction | undefined;

  const activeInvAction = (
    invoiceBuilderProps.rules.find((r) => r.enabled) ?? invoiceBuilderProps.rules[0]
  )?.action as InvoiceDelayAction | undefined;

  const shopNameMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s.name])),
    [omsState.master.shops],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="售后自审与发票策略"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/orders/aftersales')}
            >
              <ExternalLink className="size-3.5" />
              <span>售后申请单 ({omsState.orders.afterSales.length})</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/finance/e-invoices')}
            >
              <Receipt className="size-3.5" />
              <span>数电发票台账 ({omsState.finance.invoices.length})</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openSimulator}>
              <Play className="size-3.5 fill-current" />
              <span>测试剧本④ 仅退款拦截</span>
            </Button>
          </>
        }
      />

      {/* 顶部双引擎关键状态 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>已推仓自动WMS拦截</span>
            <RotateCcw className="size-4 text-rose-500" />
          </div>
          <div className="mt-1.5">
            <StatusPill
              tone={activeAsAction?.autoTriggerWmsIntercept ? 'success' : 'warning'}
              dot
              size="sm"
            >
              {activeAsAction?.autoTriggerWmsIntercept
                ? '已开启（剧本④自动拦截）'
                : '已关闭（需人工发起拦截）'}
            </StatusPill>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>良品+SN一致AG自动退</span>
            <ShieldCheck className="size-4 text-emerald-500" />
          </div>
          <div className="mt-1.5">
            <StatusPill
              tone={activeAsAction?.autoRefundOnGoodQcAndSnMatch ? 'success' : 'neutral'}
              dot
              size="sm"
            >
              {activeAsAction?.autoRefundOnGoodQcAndSnMatch
                ? '已开启（SN防调包守卫）'
                : '转人工确认退款'}
            </StatusPill>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>数电蓝票延迟开具</span>
            <FileCheck2 className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[20px] font-semibold tabular-nums text-slate-900">
              T + {formatNumber(activeInvAction?.delayDays ?? 1)} 天
            </span>
            <span className="text-xs text-slate-400">
              ({activeInvAction?.triggerNode ?? 'ON_COMPLETED'})
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>全退自动红冲与税率</span>
            <Receipt className="size-4 text-[#1664FF]" />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusPill
              tone={activeInvAction?.autoRedReverseOnFullRefund ? 'danger' : 'neutral'}
              size="sm"
            >
              {activeInvAction?.autoRedReverseOnFullRefund ? '全退自动红冲' : '手工红冲'}
            </StatusPill>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              硬件{formatBasisPoints(activeInvAction?.hardwareTaxRateBP ?? 1300, 0)} / 延保
              {formatBasisPoints(activeInvAction?.virtualServiceTaxRateBP ?? 600, 0)}
            </span>
          </div>
        </div>
      </div>

      {/* 剧本④联动提示 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-2.5 text-xs text-[#1D2129]">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
          <span>
            逆向闭环联动：修改 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-AS-001</code> 退款上限或停用自审后，
            触发顶栏模拟器 <strong className="font-semibold">剧本④（买家已推仓仅退款）</strong> 将即时切换自动秒撤拦截 vs 转人工客服审核；
            全额退款完成后将依据 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">STR-EINVOICE-001</code> 自动触发数电红字发票冲销。
          </span>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) =>
          setActiveTab(v as 'AFTERSALES_AUTO_AUDIT' | 'INVOICE_DELAY' | 'RECENT_DOCS')
        }
      >
        <TabsList variant="underline">
          <TabsTrigger value="AFTERSALES_AUTO_AUDIT" badge={aftersalesBuilderProps.rules.length}>
            售后自动审核与拦截 (AFTERSALES_AUTO_AUDIT)
          </TabsTrigger>
          <TabsTrigger value="INVOICE_DELAY" badge={invoiceBuilderProps.rules.length}>
            数电延迟开票与红冲 (INVOICE_DELAY)
          </TabsTrigger>
          <TabsTrigger
            value="RECENT_DOCS"
            badge={omsState.orders.afterSales.length + omsState.finance.invoices.length}
          >
            近期售后与发票执行联查
          </TabsTrigger>
        </TabsList>

        <TabsContent value="AFTERSALES_AUTO_AUDIT">
          <RuleBuilder
            {...aftersalesBuilderProps}
            title="售后自动审批、WMS拦截与AG自退规则栈"
            subtitle="支持按退款金额阈值、售后类型（仅退/退货退款）配置未发秒撤、已推仓自动拦截、退货仓分流与SN匹配良品自动退款"
          />
        </TabsContent>

        <TabsContent value="INVOICE_DELAY">
          <RuleBuilder
            {...invoiceBuilderProps}
            title="数电蓝票延迟开具与全退自动红冲规则栈"
            subtitle="按销售店铺配置蓝票触发节点（发货/签收/交易完成）、延迟天数、3C硬件13%与Care+延保6%税率红线及全退自动红冲"
          />
        </TabsContent>

        <TabsContent value="RECENT_DOCS" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              bordered
              title={`近期售后申请与拦截单 (${omsState.orders.afterSales.length})`}
              description="点击售后单号或关联销售单号可零跳转展开抽屉"
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-3.5 py-2">售后单号</th>
                      <th className="px-3.5 py-2">类型</th>
                      <th className="px-3.5 py-2">状态</th>
                      <th className="px-3.5 py-2 text-right">退款额</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {omsState.orders.afterSales.slice(0, 8).map((as) => (
                      <tr key={as.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2">
                          <DocLink
                            docNo={as.afterSalesNo}
                            docType="AFTER_SALES"
                            docId={as.id}
                            onOpen={() =>
                              openDoc({
                                docType: 'AFTER_SALES',
                                docId: as.id,
                                docNo: as.afterSalesNo,
                                label: '售后申请单',
                              })
                            }
                          />
                          <div className="font-mono text-[11.5px] text-slate-400">
                            {as.orderNo} · {shopNameMap.get(as.shopId) ?? as.shopId}
                          </div>
                        </td>
                        <td className="px-3.5 py-2 text-slate-700">{as.type}</td>
                        <td className="px-3.5 py-2">
                          <StatusPill
                            tone={
                              as.status.includes('MISMATCH') || as.status.includes('REJECT')
                                ? 'danger'
                                : as.status === 'COMPLETED'
                                  ? 'success'
                                  : 'warning'
                            }
                            dot
                            size="sm"
                          >
                            {as.status}
                          </StatusPill>
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums font-medium text-rose-600">
                          -{formatCents(as.refundAmountCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              bordered
              title={`近期数电蓝票与自动红冲记录 (${omsState.finance.invoices.length})`}
              description="全额退货完成后由 INVOICE_DELAY 策略自动联动生成数电红字发票"
            />
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-medium text-slate-500">
                      <th className="px-3.5 py-2">发票单号</th>
                      <th className="px-3.5 py-2">蓝/红字</th>
                      <th className="px-3.5 py-2 text-right">价税合计</th>
                      <th className="px-3.5 py-2">开具时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {omsState.finance.invoices.slice(0, 8).map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2">
                          <DocLink
                            docNo={inv.docNo}
                            docType="EINVOICE"
                            docId={inv.id}
                            onOpen={() =>
                              openDoc({
                                docType: 'EINVOICE',
                                docId: inv.id,
                                docNo: inv.docNo,
                                label: '数电发票',
                              })
                            }
                          />
                          <div className="font-mono text-[11.5px] text-slate-400">
                            {inv.orderNo} · {inv.buyerTitle}
                          </div>
                        </td>
                        <td className="px-3.5 py-2">
                          <StatusPill
                            tone={inv.invoiceType === 'RED' ? 'danger' : 'info'}
                            dot
                            size="sm"
                          >
                            {inv.invoiceType === 'RED' ? '数电红票' : '数电蓝票'}
                          </StatusPill>
                        </td>
                        <td
                          className={`px-3.5 py-2 text-right font-mono tabular-nums font-semibold ${
                            inv.totalAmountCents < 0 ? 'text-rose-600' : 'text-slate-900'
                          }`}
                        >
                          {formatCents(inv.totalAmountCents)}
                        </td>
                        <td className="px-3.5 py-2 font-mono tabular-nums text-slate-500">
                          {formatDateTime(inv.issuedAt ?? inv.createdAt)}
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
