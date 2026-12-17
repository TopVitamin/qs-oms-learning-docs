import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Clock,
  Lock,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SimpleTooltip,
  StatusPill,
} from '@/components/ui';
import type { InventorySixMetrics, SkuOptionItem } from './types';

export interface SixMetricsHeaderProps {
  skuOptions: SkuOptionItem[];
  selectedSku: string;
  onSelectSku: (sku: string) => void;
  metrics: InventorySixMetrics;
  scopeLabel?: string;
  isScoped?: boolean;
  onResetScope?: () => void;
  className?: string;
}

export function SixMetricsHeader({
  skuOptions,
  selectedSku,
  onSelectSku,
  metrics,
  scopeLabel = '全网六口径汇总',
  isScoped = false,
  onResetScope,
  className,
}: SixMetricsHeaderProps) {
  const selectedItem = skuOptions.find((s) => s.sku === selectedSku);

  const conservationSum =
    metrics.availableQty + metrics.reservedQty + metrics.frozenQty;
  const conservationDiff = metrics.onHandQty - conservationSum;
  const isConserved = conservationDiff === 0;

  const isLowSafety =
    metrics.safetyStockQty > 0 && metrics.availableQty < metrics.safetyStockQty;
  const safetyShortage = Math.max(0, metrics.safetyStockQty - metrics.availableQty);
  const safetyCoveragePercent =
    metrics.safetyStockQty > 0
      ? Math.round((metrics.availableQty / metrics.safetyStockQty) * 100)
      : 100;

  const cards = [
    {
      key: 'onHandQty',
      label: '实物库存 (On-Hand)',
      value: metrics.onHandQty,
      hint: '仓内账面实物总量 = 可用 + 预占 + 冻结',
      icon: Box,
      accentClass: 'text-slate-900',
      iconClass: 'bg-slate-100 text-slate-600',
      alert: !isConserved,
    },
    {
      key: 'availableQty',
      label: '可用库存 (Available)',
      value: metrics.availableQty,
      hint: '当前可对外分配与售卖的净可用量',
      icon: PackageCheck,
      accentClass: isLowSafety ? 'text-amber-700' : 'text-emerald-700',
      iconClass: isLowSafety
        ? 'bg-amber-50 text-amber-600'
        : 'bg-emerald-50 text-emerald-600',
      alert: isLowSafety,
    },
    {
      key: 'reservedQty',
      label: '预占库存 (Reserved)',
      value: metrics.reservedQty,
      hint: '已审订单、活动锁库与手工预占锁定数量',
      icon: Lock,
      accentClass: 'text-sky-700',
      iconClass: 'bg-sky-50 text-sky-600',
      alert: false,
    },
    {
      key: 'frozenQty',
      label: '冻结库存 (Frozen)',
      value: metrics.frozenQty,
      hint: '残次品、质量扣留、盘点冻结不可售数量',
      icon: Clock,
      accentClass: 'text-amber-700',
      iconClass: 'bg-amber-50 text-amber-600',
      alert: false,
    },
    {
      key: 'inTransitQty',
      label: '在途库存 (In-Transit)',
      value: metrics.inTransitQty,
      hint: '采购已发与跨仓调拨在途预计到货量',
      icon: Truck,
      accentClass: 'text-[#1D2129]',
      iconClass: 'bg-[#F2F4F8] text-[#4E5969]',
      alert: false,
    },
    {
      key: 'safetyStockQty',
      label: '安全库存 (Safety)',
      value: metrics.safetyStockQty,
      hint: `当前可用覆盖安全水位 ${safetyCoveragePercent}%`,
      icon: ShieldAlert,
      accentClass: 'text-slate-700',
      iconClass: isLowSafety
        ? 'bg-rose-50 text-rose-600'
        : 'bg-slate-100 text-slate-500',
      alert: isLowSafety,
    },
  ];

  return (
    <div
      className={cn(
        'rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {/* 顶部 SKU 选择器 + 统计口径 + 守恒与安全水位实时状态 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-[320px]">
            <Select value={selectedSku} onValueChange={onSelectSku}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="选择查看穿透视图的物料 SKU" />
              </SelectTrigger>
              <SelectContent>
                {skuOptions.map((item) => (
                  <SelectItem key={item.sku} value={item.sku}>
                    <span className="inline-flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#1664FF]">
                        {item.sku}
                      </span>
                      <span className="truncate text-slate-700">{item.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 物料管控特征徽标 */}
          {selectedItem && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedItem.isSnManaged && (
                <StatusPill tone="special" size="sm">
                  SN唯一码管控
                </StatusPill>
              )}
              {selectedItem.isBatchManaged && (
                <StatusPill tone="info" size="sm">
                  FEFO效期批次
                </StatusPill>
              )}
              {selectedItem.isGift && (
                <StatusPill tone="warning" size="sm">
                  GWP赠品
                </StatusPill>
              )}
            </div>
          )}

          {/* 当前指标作用域（全局 vs 选中节点） */}
          <div className="flex items-center gap-1.5">
            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
              口径：{scopeLabel}
            </span>
            {isScoped && onResetScope && (
              <button
                type="button"
                onClick={onResetScope}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
              >
                <RotateCcw className="size-3" />
                <span>返回全网汇总</span>
              </button>
            )}
          </div>
        </div>

        {/* 右侧：实时守恒检验绿标 + 安全库存预警 */}
        <div className="flex flex-wrap items-center gap-2">
          <SimpleTooltip
            content={`守恒公式验证：实物 ${formatNumber(metrics.onHandQty)} ${
              isConserved ? '=' : '≠'
            } 可用 ${formatNumber(metrics.availableQty)} + 预占 ${formatNumber(
              metrics.reservedQty,
            )} + 冻结 ${formatNumber(metrics.frozenQty)}（合计 ${formatNumber(
              conservationSum,
            )}）`}
          >
            <span>
              {isConserved ? (
                <StatusPill tone="success" icon={<CheckCircle2 />}>
                  <span>六口径守恒校验通过</span>
                  <span className="hidden xl:inline font-mono text-[11px] tabular-nums opacity-80">
                    ({formatNumber(metrics.onHandQty)} = {formatNumber(metrics.availableQty)}+
                    {formatNumber(metrics.reservedQty)}+{formatNumber(metrics.frozenQty)})
                  </span>
                </StatusPill>
              ) : (
                <StatusPill tone="danger" icon={<AlertTriangle />}>
                  <span className="tabular-nums">
                    六口径守恒偏差 {conservationDiff > 0 ? `+${conservationDiff}` : conservationDiff}
                  </span>
                </StatusPill>
              )}
            </span>
          </SimpleTooltip>

          {isLowSafety ? (
            <StatusPill tone="warning" icon={<AlertTriangle />}>
              <span className="tabular-nums">
                低于安全水位（缺口 {formatNumber(safetyShortage)} 件）
              </span>
            </StatusPill>
          ) : (
            <StatusPill tone="neutral" icon={<ShieldCheck />}>
              <span className="tabular-nums">安全水位覆盖 {safetyCoveragePercent}%</span>
            </StatusPill>
          )}
        </div>
      </div>

      {/* 六口径数字卡片栅格 */}
      <div className="mt-3.5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => {
          const IconComp = card.icon;
          return (
            <SimpleTooltip key={card.key} content={card.hint}>
              <div
                className={cn(
                  'rounded-lg border px-3 py-2.5 transition-colors',
                  card.alert
                    ? 'border-amber-300/90 bg-amber-50/45'
                    : 'border-slate-200/80 bg-slate-50/45 hover:border-slate-300/80 hover:bg-white',
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-medium text-slate-500">
                    {card.label}
                  </span>
                  <span
                    className={cn(
                      'inline-flex size-5 shrink-0 items-center justify-center rounded-md',
                      card.iconClass,
                    )}
                    aria-hidden="true"
                  >
                    <IconComp className="size-3" />
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-end gap-1">
                  <span
                    className={cn(
                      'text-xl leading-7 font-semibold tabular-nums tracking-tight',
                      card.accentClass,
                    )}
                  >
                    {formatNumber(card.value)}
                  </span>
                  <span className="text-[11px] text-slate-400">件</span>
                </div>
              </div>
            </SimpleTooltip>
          );
        })}
      </div>
    </div>
  );
}
