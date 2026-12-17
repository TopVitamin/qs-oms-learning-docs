import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Gift,
  PanelRightClose,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Tag,
  Truck,
  Warehouse,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
} from '@/components/ui';
import type {
  FieldSchema,
  RuleDryRunResult,
  RuleSamplePreset,
} from './types';

export interface RuleTestSandboxProps {
  samplePresets: RuleSamplePreset[];
  fieldSchemas: FieldSchema[];
  result: RuleDryRunResult | null;
  onRunDryRun: (sampleInput: Record<string, unknown>) => void;
  onClearResult: () => void;
  onCollapse: () => void;
  onFocusRule?: (ruleId: string) => void;
  className?: string;
}

const KNOWN_FIELD_LABELS: Record<string, { label: string; unit?: string }> = {
  shopId: { label: '来源店铺' },
  platform: { label: '销售平台' },
  paidAmountCents: { label: '实付金额', unit: '分' },
  paidAmountYuan: { label: '实付金额', unit: '元' },
  totalItemQty: { label: '购买总件数', unit: '件' },
  receiverProvince: { label: '收货省份' },
  receiverCity: { label: '收货城市' },
  receiverDistrict: { label: '收货区县' },
  skuCode: { label: '销售SKU' },
  baseMaterialCode: { label: '基础物料' },
  buyerRemark: { label: '买家备注' },
  orderType: { label: '订单类型' },
  recentBuyerOrderCount24h: { label: '24h同买家单数', unit: '单' },
  recentAddressOrderCount24h: { label: '24h同地址单数', unit: '单' },
  hasGift: { label: '包含赠品' },
  isBundle: { label: '组合礼盒' },
  tags: { label: '已有订单标签' },
  afterSalesType: { label: '售后类型' },
  qcResult: { label: '质检结论' },
};

export function RuleTestSandbox({
  samplePresets,
  fieldSchemas,
  result,
  onRunDryRun,
  onClearResult,
  onCollapse,
  onFocusRule,
  className,
}: RuleTestSandboxProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    samplePresets[0]?.id ?? '',
  );
  const [samplePayload, setSamplePayload] = useState<Record<string, unknown>>(
    () => ({ ...(samplePresets[0]?.payload ?? {}) }),
  );

  // 当页面切换策略分类导致 samplePresets 更新时同步首个预置样单
  useEffect(() => {
    const first = samplePresets[0];
    if (first && !samplePresets.some((p) => p.id === selectedPresetId)) {
      setSelectedPresetId(first.id);
      setSamplePayload({ ...first.payload });
    }
  }, [samplePresets, selectedPresetId]);

  const schemaMap = useMemo(
    () => new Map(fieldSchemas.map((s) => [s.key, s])),
    [fieldSchemas],
  );

  const handleSelectPreset = (presetId: string) => {
    const found = samplePresets.find((p) => p.id === presetId);
    setSelectedPresetId(presetId);
    if (found) {
      setSamplePayload({ ...found.payload });
    }
    onClearResult?.();
  };

  const updateField = (key: string, value: unknown) => {
    setSamplePayload((prev) => ({ ...prev, [key]: value }));
    onClearResult?.();
  };

  const editableKeys = useMemo(() => {
    const keys = new Set<string>(Object.keys(samplePayload));
    if (keys.size === 0) {
      for (const fs of fieldSchemas.slice(0, 6)) {
        keys.add(fs.key);
      }
    }
    return Array.from(keys);
  }, [samplePayload, fieldSchemas]);

  return (
    <aside
      aria-label="策略实时试跑沙箱"
      className={cn(
        'w-full lg:w-[340px] shrink-0 rounded-xl border border-slate-200/80 bg-white shadow-[var(--shadow-card)]',
        'flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-140px)]',
        className,
      )}
    >
      {/* 顶栏 */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#1664FF]">
            <FlaskConical className="size-4" />
          </span>
          <div>
            <h3 className="text-[13px] font-semibold text-slate-900">策略试跑沙箱</h3>
            <p className="text-[11px] text-slate-400">纯内存推演，零业务副作用</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="收起策略试跑沙箱"
          className="inline-flex size-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <PanelRightClose className="size-4" />
        </button>
      </div>

      {/* 可滚动主体 */}
      <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5">
        {/* 1. 预置测试样单 */}
        {samplePresets.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-500">
              选择预置测试样单
            </label>
            <div className="flex flex-wrap gap-1.5">
              {samplePresets.map((preset) => {
                const active = preset.id === selectedPresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-left text-xs font-medium transition-all',
                      active
                        ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF] shadow-2xs'
                        : 'border-slate-200/90 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
                    )}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. 参数微调表单 */}
        <div className="space-y-2 rounded-lg border border-slate-200/75 bg-slate-50/60 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-600">
              样单参数微调
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {editableKeys.length} 项入参
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {editableKeys.map((key) => {
              const schema = schemaMap.get(key);
              const val = samplePayload[key];
              const meta = KNOWN_FIELD_LABELS[key];
              const label = schema?.label ?? meta?.label ?? key;
              const unit = schema?.unit ?? meta?.unit;

              if (
                schema?.valueType === 'boolean' ||
                typeof val === 'boolean'
              ) {
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5"
                  >
                    <span className="text-xs text-slate-700">{label}</span>
                    <Switch
                      size="sm"
                      checked={Boolean(val)}
                      onCheckedChange={(checked) => updateField(key, checked)}
                    />
                  </div>
                );
              }

              if (schema?.valueType === 'enum' && schema.options?.length) {
                return (
                  <div key={key} className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-500">
                      {label}
                    </label>
                    <Select
                      value={String(val ?? '')}
                      onValueChange={(next) => updateField(key, next)}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue placeholder={`选择${label}`} />
                      </SelectTrigger>
                      <SelectContent>
                        {schema.options
                          .filter((opt) => opt.value !== '')
                          .map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              }

              if (
                schema?.valueType === 'number' ||
                typeof val === 'number'
              ) {
                return (
                  <div key={key} className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-500">
                      {label}
                    </label>
                    <Input
                      type="number"
                      inputSize="sm"
                      mono
                      value={
                        typeof val === 'number' || typeof val === 'string' ? val : ''
                      }
                      onChange={(e) =>
                        updateField(
                          key,
                          e.target.value === '' ? 0 : Number(e.target.value),
                        )
                      }
                      rightSlot={
                        unit ? (
                          <span className="text-[11px] text-slate-400">{unit}</span>
                        ) : undefined
                      }
                      className="text-right tabular-nums"
                    />
                  </div>
                );
              }

              if (Array.isArray(val) || schema?.valueType === 'string-array') {
                const arrVal = Array.isArray(val) ? val.map(String) : [];
                return (
                  <div key={key} className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-500">
                      {label}（逗号分隔）
                    </label>
                    <Input
                      inputSize="sm"
                      value={arrVal.join(', ')}
                      onChange={(e) =>
                        updateField(
                          key,
                          e.target.value
                            .split(/[,，]+/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                  </div>
                );
              }

              return (
                <div key={key} className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-500">
                    {label}
                  </label>
                  <Input
                    inputSize="sm"
                    value={String(val ?? '')}
                    onChange={(e) => updateField(key, e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. 执行试跑按钮 */}
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="md"
            className="flex-1"
            onClick={() => onRunDryRun(samplePayload)}
          >
            <Play className="size-3.5 fill-current" />
            <span>立即试跑</span>
          </Button>
          {result && (
            <Button
              variant="secondary"
              size="md"
              aria-label="清空试跑结果"
              onClick={onClearResult}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
        </div>

        {/* 4. 试跑结果与逐条追踪轨迹 */}
        {result && (
          <div className="space-y-3 border-t border-slate-200/70 pt-3">
            {/* 总结判定卡片 */}
            <div
              className={cn(
                'rounded-lg border p-3',
                result.matchedRuleIds.length > 0
                  ? 'border-emerald-200/90 bg-emerald-50/70'
                  : 'border-slate-200/90 bg-slate-50/90',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Sparkles
                    className={cn(
                      'size-3.5',
                      result.matchedRuleIds.length > 0
                        ? 'text-emerald-600'
                        : 'text-slate-400',
                    )}
                  />
                  试跑最终判定
                </span>
                <StatusPill
                  tone={result.matchedRuleIds.length > 0 ? 'success' : 'neutral'}
                  size="sm"
                >
                  <span className="tabular-nums">
                    命中 {formatNumber(result.matchedRuleIds.length)}/
                    {formatNumber(result.traces.length)}
                  </span>
                </StatusPill>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-slate-700">
                {result.finalOutcomeSummary}
              </p>

              {/* 结构化输出预览 */}
              {(result.resultingStatus ||
                result.assignedWarehouseId ||
                result.matchedCarrierCode ||
                (result.addedGifts && result.addedGifts.length > 0) ||
                (result.tags && result.tags.length > 0)) && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-emerald-200/60 pt-2">
                  {result.resultingStatus && (
                    <StatusPill tone="info" size="sm">
                      目标状态: {result.resultingStatus}
                    </StatusPill>
                  )}
                  {result.assignedWarehouseId && (
                    <StatusPill tone="special" size="sm" icon={<Warehouse />}>
                      分配仓: {result.assignedWarehouseId}
                    </StatusPill>
                  )}
                  {result.matchedCarrierCode && (
                    <StatusPill tone="info" size="sm" icon={<Truck />}>
                      物流: {result.matchedCarrierCode}
                    </StatusPill>
                  )}
                  {result.addedGifts?.map((g) => (
                    <StatusPill
                      key={g.baseMaterialCode}
                      tone="special"
                      size="sm"
                      icon={<Gift />}
                    >
                      赠 {g.name} ×{g.qty}
                    </StatusPill>
                  ))}
                  {result.tags?.map((t) => (
                    <StatusPill key={t} tone="warning" size="sm" icon={<Tag />}>
                      {t}
                    </StatusPill>
                  ))}
                </div>
              )}
            </div>

            {/* 逐条规则评估明细 */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">
                逐条优先级评估轨迹（点击定位卡片）
              </div>
              {result.traces.map((trace) => (
                <button
                  key={trace.ruleId}
                  type="button"
                  onClick={() => onFocusRule?.(trace.ruleId)}
                  className={cn(
                    'w-full rounded-lg border p-2 text-left transition-colors',
                    trace.matched
                      ? 'border-emerald-200 bg-emerald-50/45 hover:bg-emerald-50/80'
                      : 'border-slate-200/75 bg-white hover:bg-slate-50',
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-slate-800">
                      {trace.matched ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <SkipForward className="size-3.5 shrink-0 text-slate-400" />
                      )}
                      <span className="truncate">{trace.ruleName}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {trace.ruleCode}
                    </span>
                  </div>
                  <div className="mt-1 pl-5 text-[11px] leading-4 text-slate-500">
                    {trace.reason}
                  </div>
                  {trace.matched && trace.appliedActionSummary && (
                    <div className="mt-1 pl-5 text-[11px] font-medium text-emerald-700">
                      → {trace.appliedActionSummary}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
