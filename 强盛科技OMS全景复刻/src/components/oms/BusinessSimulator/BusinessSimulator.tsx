import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  History,
  PackageCheck,
  Play,
  RotateCcw,
  ShieldAlert,
  ShoppingCart,
  Store,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
} from '@/components/ui';
import { ScenarioButtonCard } from './ScenarioButtonCard';
import { SimulatorReceiptCard } from './SimulatorReceiptCard';
import {
  FULFILLMENT_STATUS_SHORT_LABEL,
  ORDER_PRESET_META,
  type BusinessSimulatorProps,
  type RefundInterceptMode,
  type SimulatorOrderPreset,
  type SimulatorRunReceipt,
  type StoreRejectSimulationReason,
} from './types';

const AUTO_SELECT_VALUE = '__AUTO__';

export function BusinessSimulator({
  open,
  onOpenChange,
  pendingWmsFulfillments,
  pendingStoreO2oOrders,
  interceptableOrders,
  recentReceipts,
  sessionRunCount,
  onSimulateOrder,
  onSimulateWmsOutbound,
  onSimulateStoreReject,
  onSimulateRefundIntercept,
  onResetAllData,
  onOpenReceiptDoc,
  className,
}: BusinessSimulatorProps) {
  const [localPopoverOpen, setLocalPopoverOpen] = useState(false);
  const popoverOpen = open ?? localPopoverOpen;
  const setPopoverOpen = (next: boolean) => {
    setLocalPopoverOpen(next);
    onOpenChange?.(next);
  };
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [showAllReceipts, setShowAllReceipts] = useState(false);

  // 剧本①：多平台下单子场景
  const [orderPreset, setOrderPreset] = useState<SimulatorOrderPreset>('NORMAL');

  // 剧本②：WMS 出库目标发货单
  const [selectedWmsNo, setSelectedWmsNo] = useState<string>(AUTO_SELECT_VALUE);

  // 剧本③：门店 O2O 目标发货单与熔断原因
  const [selectedStoreNo, setSelectedStoreNo] = useState<string>(AUTO_SELECT_VALUE);
  const [storeRejectReason, setStoreRejectReason] =
    useState<StoreRejectSimulationReason>('OUT_OF_STOCK');

  // 剧本④：仅退款拦截目标订单与双分支模式
  const [selectedInterceptOrderNo, setSelectedInterceptOrderNo] =
    useState<string>(AUTO_SELECT_VALUE);
  const [interceptMode, setInterceptMode] =
    useState<RefundInterceptMode>('WMS_INTERCEPT_SUCCESS');

  // 本地最近一次回执兜底（当父组件尚未把新回执同步入 recentReceipts 时仍可即时展示）
  const [lastLocalReceipt, setLastLocalReceipt] = useState<SimulatorRunReceipt | null>(
    null,
  );

  const mergedReceipts = useMemo(() => {
    if (!lastLocalReceipt) return recentReceipts;
    if (recentReceipts.some((r) => r.id === lastLocalReceipt.id)) {
      return recentReceipts;
    }
    return [lastLocalReceipt, ...recentReceipts];
  }, [recentReceipts, lastLocalReceipt]);

  const effectiveRunCount = sessionRunCount ?? mergedReceipts.length;
  const visibleReceipts = showAllReceipts
    ? mergedReceipts
    : mergedReceipts.slice(0, 3);

  const selectedPresetInfo = ORDER_PRESET_META.find((p) => p.value === orderPreset);

  // 校验已选单号是否仍在候选列表中，失效时自动回退 __AUTO__
  const resolvedWmsValue = pendingWmsFulfillments.some(
    (item) => item.fulfillmentNo === selectedWmsNo,
  )
    ? selectedWmsNo
    : AUTO_SELECT_VALUE;

  const resolvedStoreValue = pendingStoreO2oOrders.some(
    (item) => item.fulfillmentNo === selectedStoreNo,
  )
    ? selectedStoreNo
    : AUTO_SELECT_VALUE;

  const resolvedInterceptValue = interceptableOrders.some(
    (item) => item.orderNo === selectedInterceptOrderNo,
  )
    ? selectedInterceptOrderNo
    : AUTO_SELECT_VALUE;

  const handleTriggerOrder = () => {
    const receipt = onSimulateOrder(orderPreset);
    setLastLocalReceipt(receipt);
  };

  const handleTriggerWmsOutbound = () => {
    const target =
      resolvedWmsValue === AUTO_SELECT_VALUE ? undefined : resolvedWmsValue;
    const receipt = onSimulateWmsOutbound(target);
    setLastLocalReceipt(receipt);
    setSelectedWmsNo(AUTO_SELECT_VALUE);
  };

  const handleTriggerStoreReject = () => {
    const target =
      resolvedStoreValue === AUTO_SELECT_VALUE ? undefined : resolvedStoreValue;
    const receipt = onSimulateStoreReject(target, storeRejectReason);
    setLastLocalReceipt(receipt);
    setSelectedStoreNo(AUTO_SELECT_VALUE);
  };

  const handleTriggerRefundIntercept = () => {
    const target =
      resolvedInterceptValue === AUTO_SELECT_VALUE
        ? undefined
        : resolvedInterceptValue;
    const receipt = onSimulateRefundIntercept(target, interceptMode);
    setLastLocalReceipt(receipt);
    setSelectedInterceptOrderNo(AUTO_SELECT_VALUE);
  };

  const handleConfirmReset = () => {
    onResetAllData();
    setLastLocalReceipt(null);
    setSelectedWmsNo(AUTO_SELECT_VALUE);
    setSelectedStoreNo(AUTO_SELECT_VALUE);
    setSelectedInterceptOrderNo(AUTO_SELECT_VALUE);
    setResetDialogOpen(false);
    setPopoverOpen(false);
  };

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen} modal={false}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="打开业务演练模拟器"
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all duration-150 select-none',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50',
              popoverOpen
                ? 'bg-[#1664FF] text-white shadow-[0_2px_6px_rgb(22_100_255/0.3)]'
                : 'bg-[#EEF4FF] text-[#1664FF] hover:bg-[#DCE8FF]',
              className,
            )}
          >
            <Play className="size-3 shrink-0 fill-current" aria-hidden="true" />
            <span className="whitespace-nowrap">业务演练模拟器</span>
            {effectiveRunCount > 0 && (
              <span
                className={cn(
                  'inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
                  popoverOpen
                    ? 'bg-white/25 text-white'
                    : 'bg-[#1664FF] text-white',
                )}
              >
                {formatNumber(effectiveRunCount)}
              </span>
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="end"
          sideOffset={8}
          className="w-[480px] max-w-[calc(100vw-24px)] overflow-hidden p-0"
        >
          {/* 顶部控制台标题栏 */}
          <div className="flex items-center justify-between gap-2 border-b border-[#F0F2F6] bg-gradient-to-r from-[#F2F7FF] via-white to-white px-4 py-3.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#1664FF] text-white">
                  <Play className="size-3 fill-current" />
                </span>
                <h3 className="text-[14px] font-semibold text-[#1D2129]">
                  OMS 端到端业务演练模拟器
                </h3>
                <StatusPill tone="special" size="sm">
                  <span className="tabular-nums">
                    本会话 {formatNumber(effectiveRunCount)} 次
                  </span>
                </StatusPill>
              </div>
              <p className="mt-1 text-[11px] text-[#86909C]">
                实时读取当前策略中心配置驱动状态机流转，非阻断画布便于即时观察列表与库存变化
              </p>
            </div>
            <PopoverClose asChild>
              <button
                type="button"
                aria-label="关闭模拟器面板"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[#86909C] transition-colors hover:bg-[#F2F4F8] hover:text-[#1D2129]"
              >
                <X className="size-4" />
              </button>
            </PopoverClose>
          </div>

          {/* 主体滚动区：剧本①~④ + 回执历史 */}
          <div className="max-h-[68vh] space-y-2.5 overflow-y-auto bg-[#F7F9FC] p-3.5">
            {/* 剧本①：多平台下单（5档快捷芯片） */}
            <ScenarioButtonCard
              stepBadge="1"
              title="模拟多平台下单"
              description="选择业务场景芯片，即时走完拉单归一化 → BOM拆解 → 六口径预占 → 策略引擎评估"
              icon={<ShoppingCart />}
              badgeTone="indigo"
              actionLabel="立即派发模拟订单"
              actionVariant="primary"
              onExecute={handleTriggerOrder}
            >
              <div className="flex flex-wrap gap-1.5">
                {ORDER_PRESET_META.map((preset) => {
                  const active = orderPreset === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setOrderPreset(preset.value)}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-[11px] font-medium transition-all',
                        active
                          ? 'bg-[#1664FF] text-white'
                          : 'bg-[#F2F4F8] text-[#4E5969] hover:bg-[#EEF4FF] hover:text-[#1664FF]',
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              {selectedPresetInfo && (
                <div className="rounded-md bg-[#EEF4FF]/70 px-2.5 py-1.5 text-[11px] text-[#0E52DB]">
                  场景说明：{selectedPresetInfo.hint}
                </div>
              )}
            </ScenarioButtonCard>

            {/* 剧本②：模拟WMS回传出库单号与SN */}
            <ScenarioButtonCard
              stepBadge="2"
              title="模拟 WMS 回传出库单号与 SN"
              description="回传快递面单与 3C 唯一序列号，原子扣减实物与预占库存并自动生成财务应收单"
              icon={<PackageCheck />}
              badgeTone="emerald"
              actionLabel="回传出库与 SN 码"
              actionVariant="secondary"
              onExecute={handleTriggerWmsOutbound}
            >
              <Select value={resolvedWmsValue} onValueChange={setSelectedWmsNo}>
                <SelectTrigger size="sm">
                  <SelectValue placeholder="选择待出库履约单" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_SELECT_VALUE}>
                    {pendingWmsFulfillments.length > 0
                      ? `自动选择首笔待出库单（共 ${pendingWmsFulfillments.length} 笔）`
                      : '暂无待出库单（点击将自动造单并出库）'}
                  </SelectItem>
                  {pendingWmsFulfillments.map((item) => (
                    <SelectItem key={item.fulfillmentNo} value={item.fulfillmentNo}>
                      <span className="font-mono text-xs">{item.fulfillmentNo}</span>
                      <span className="ml-1.5 text-xs text-slate-500">
                        ({item.orderNo} · {item.warehouseName})
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ScenarioButtonCard>

            {/* 剧本③：模拟门店O2O拒单或超时熔断重派大仓 */}
            <ScenarioButtonCard
              stepBadge="3"
              title="模拟门店 O2O 拒单 / 超时熔断重派大仓"
              description="释放原门店仓预占，自动重跑寻仓改派区域中心大仓并写入全链路分支轨迹"
              icon={<Store />}
              badgeTone="amber"
              actionLabel="触发熔断重派大仓"
              actionVariant="secondary"
              onExecute={handleTriggerStoreReject}
            >
              <Select value={resolvedStoreValue} onValueChange={setSelectedStoreNo}>
                <SelectTrigger size="sm">
                  <SelectValue placeholder="选择待接单的门店 O2O 发货单" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_SELECT_VALUE}>
                    {pendingStoreO2oOrders.length > 0
                      ? `自动选择首笔门店待接单（共 ${pendingStoreO2oOrders.length} 笔）`
                      : '暂无待接门店单（自动构造并演练熔断）'}
                  </SelectItem>
                  {pendingStoreO2oOrders.map((item) => (
                    <SelectItem key={item.fulfillmentNo} value={item.fulfillmentNo}>
                      <span className="font-mono text-xs">{item.fulfillmentNo}</span>
                      <span className="ml-1.5 text-xs text-slate-500">
                        ({item.orderNo} · {item.storeName})
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div
                role="group"
                aria-label="门店熔断触发原因"
                className="grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => setStoreRejectReason('OUT_OF_STOCK')}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                    storeRejectReason === 'OUT_OF_STOCK'
                      ? 'border-amber-400 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  门店缺货拒单 (OUT_OF_STOCK)
                </button>
                <button
                  type="button"
                  onClick={() => setStoreRejectReason('ACCEPT_TIMEOUT')}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                    storeRejectReason === 'ACCEPT_TIMEOUT'
                      ? 'border-amber-400 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  超时15m熔断 (ACCEPT_TIMEOUT)
                </button>
              </div>
            </ScenarioButtonCard>

            {/* 剧本④：模拟买家已推仓仅退款拦截追回 */}
            <ScenarioButtonCard
              stepBadge="4"
              title="模拟买家已推仓仅退款拦截 / 追回"
              description="演练未出库 WMS 拦截秒撤与已出库包裹在途追回双分支及逆向工单闭环"
              icon={<ShieldAlert />}
              badgeTone="rose"
              actionLabel="触发仅退款拦截演练"
              actionVariant="secondary"
              onExecute={handleTriggerRefundIntercept}
            >
              <Select
                value={resolvedInterceptValue}
                onValueChange={setSelectedInterceptOrderNo}
              >
                <SelectTrigger size="sm">
                  <SelectValue placeholder="选择可拦截订单" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_SELECT_VALUE}>
                    {interceptableOrders.length > 0
                      ? `自动匹配符合当前模式的可拦截单（共 ${interceptableOrders.length} 笔）`
                      : '暂无可拦截单（自动构造并执行演练）'}
                  </SelectItem>
                  {interceptableOrders.map((item) => (
                    <SelectItem key={item.orderNo} value={item.orderNo}>
                      <span className="font-mono text-xs">{item.orderNo}</span>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                        {item.fulfillmentNo}
                      </span>
                      <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[11px] text-slate-600">
                        {FULFILLMENT_STATUS_SHORT_LABEL[item.status] ?? item.status}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div
                role="group"
                aria-label="仅退款拦截模式"
                className="grid grid-cols-2 gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => setInterceptMode('WMS_INTERCEPT_SUCCESS')}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                    interceptMode === 'WMS_INTERCEPT_SUCCESS'
                      ? 'border-rose-400 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  未出库 WMS 拦截成功
                </button>
                <button
                  type="button"
                  onClick={() => setInterceptMode('SHIPPED_RECALL')}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                    interceptMode === 'SHIPPED_RECALL'
                      ? 'border-rose-400 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                  )}
                >
                  已出库快递追回质检
                </button>
              </div>
            </ScenarioButtonCard>

            {/* 结构化演练回执历史区 */}
            {mergedReceipts.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <History className="size-3.5 text-[#1664FF]" />
                    演练执行回执（最新优先）
                  </span>
                  {mergedReceipts.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllReceipts((prev) => !prev)}
                      className="text-[11px] font-medium text-[#1664FF] hover:text-[#0E52DB]"
                    >
                      {showAllReceipts
                        ? '仅看最近 3 条'
                        : `查看全部 ${mergedReceipts.length} 条`}
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {visibleReceipts.map((receipt, idx) => (
                    <SimulatorReceiptCard
                      key={receipt.id}
                      receipt={receipt}
                      highlight={idx === 0}
                      onOpenDoc={(doc) => {
                        onOpenReceiptDoc(doc);
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 剧本⑤：底部独立红区一键重置全部演示数据 */}
          <div className="flex items-center justify-between gap-3 border-t border-rose-200/80 bg-rose-50/75 px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                <span className="inline-flex size-4 items-center justify-center rounded bg-rose-600 text-[11px] font-bold text-white">
                  5
                </span>
                <span>沙箱出厂态恢复</span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-rose-700/80">
                清空本地沙箱缓存并纯净重置全部订单、库存与策略种子数据
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              className="shrink-0 px-2.5"
              onClick={() => setResetDialogOpen(true)}
            >
              <RotateCcw className="size-3" />
              <span>一键重置数据</span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {/* 剧本⑤ Radix Dialog 二次确认弹窗 */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="size-4 shrink-0" />
              <span>确认重置全部演示沙箱数据？</span>
            </DialogTitle>
            <DialogDescription>
              此操作将彻底恢复深圳强盛科技 OMS 初始教学种子态，不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <ul className="space-y-1.5 rounded-lg border border-rose-200/80 bg-rose-50/60 p-3 text-xs text-rose-900">
              <li>• 清空浏览器本地所有 qs_oms_sandbox_* 持久化键值</li>
              <li>• 重建初始 20 笔样例订单、六口径守恒库存、SN/FEFO 批次与 18 条策略规则</li>
              <li>• 清空本次会话模拟演练生成的单据、财务核销与回执记录</li>
              <li>• 自动关闭当前打开的单据联查抽屉并重置筛选状态</li>
            </ul>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setResetDialogOpen(false)}
            >
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmReset}>
              <RotateCcw className="size-3.5" />
              确认纯净重置
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
