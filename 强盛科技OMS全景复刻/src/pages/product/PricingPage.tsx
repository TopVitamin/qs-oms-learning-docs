import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calculator,
  CalendarClock,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Card,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { formatCents, formatDate, formatDateTime, parseSafeYuanToCents } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { PricePolicy } from '@/types';
import {
  centsToYuanText,
  DrawerKvGrid,
  DrawerSection,
  formatMarginPercent,
  FormField,
  notifyActionResult,
  PRICE_AUDIT_META,
  SYNC_STATUS_META,
  updateProductSlice,
  yuanTextToCents,
} from './productUtils';

type PricingTab = 'effective' | 'material' | 'sales' | 'formula';

const ALL_SHOP_SENTINEL = '__ALL_SHOPS__';

interface PricePolicyFormState {
  id: string;
  code: string;
  name: string;
  policyScope: 'MATERIAL_PRICE' | 'SALES_PRICE';
  targetCode: string;
  shopId: string;
  regionLabel: string;
  costPriceYuan: string;
  salePriceYuan: string;
  minLimitPriceYuan: string;
  formulaExpression: string;
  effectiveFrom: string;
  effectiveTo: string;
  auditStatus: 'DRAFT' | 'AUDITED' | 'EXPIRED';
  syncStatus: 'SYNCED' | 'PENDING' | 'FAILED';
}

const FORMULA_ATTRIBUTES = [
  {
    token: 'standardPrice',
    label: '标准零售基准价',
    desc: '引用基础物料或销售SKU主档标准零售价（分）',
  },
  {
    token: 'costPrice',
    label: '采购成本价',
    desc: '引用物料采购成本价，用于成本加成定价（如 costPrice * 1.8）',
  },
  {
    token: 'SUM(components.stdPrice)',
    label: '组合子件标准总价',
    desc: '组合套装所有BOM子件标准价乘以数量之和（如商旅礼盒 ¥616.00）',
  },
  {
    token: 'ROUND(expr, 0)',
    label: '整元四舍五入函数',
    desc: '将计算结果对齐至整元或尾数 .00，避免零碎小数价',
  },
];

/** 安全无 eval 的公式价格试算器（仅支持常见强盛定价公式模式） */
function evaluateSafePriceFormula(
  formula: string,
  ctx: { standardPriceCents: number; costPriceCents: number; componentSumCents: number },
): { ok: boolean; cents: number; explanation: string } {
  const cleaned = formula.trim();
  if (!cleaned) {
    return { ok: true, cents: ctx.standardPriceCents, explanation: '默认取标准价' };
  }
  const normalized = cleaned
    .replace(/ROUND\(([^,]+),\s*\d+\)/gi, '$1')
    .replace(/SUM\(components\.stdPrice\)/gi, String(ctx.componentSumCents))
    .replace(/standardPrice/gi, String(ctx.standardPriceCents))
    .replace(/costPrice/gi, String(ctx.costPriceCents))
    .trim();

  // 解析形如 "A * B" 或 "A * B + C" 或 "A - C" 的简单安全算术式
  const mulMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)(?:\s*([+-])\s*(\d+(?:\.\d+)?))?$/);
  if (mulMatch) {
    const base = Number(mulMatch[1]) * Number(mulMatch[2]);
    const op = mulMatch[3];
    const offset = mulMatch[4] ? Number(mulMatch[4]) * 100 : 0;
    const rawCents = op === '+' ? base + offset : op === '-' ? base - offset : base;
    const roundedYuan = Math.round(rawCents / 100) * 100;
    return {
      ok: true,
      cents: Math.max(0, roundedYuan),
      explanation: `基准 ${formatCents(Number(mulMatch[1]))} × 系数 ${mulMatch[2]} → 整元取整`,
    };
  }
  const addSubMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)$/);
  if (addSubMatch) {
    const a = Number(addSubMatch[1]);
    const b = Number(addSubMatch[3]) * 100;
    const res = addSubMatch[2] === '+' ? a + b : Math.max(0, a - b);
    return {
      ok: true,
      cents: Math.round(res),
      explanation: `基准 ${formatCents(a)} ${addSubMatch[2]} ${formatCents(b)}`,
    };
  }
  if (/^\d+(?:\.\d+)?$/.test(normalized)) {
    return {
      ok: true,
      cents: Math.round(Number(normalized)),
      explanation: '直接映射基准值',
    };
  }
  return {
    ok: false,
    cents: ctx.standardPriceCents,
    explanation: '公式格式支持如 standardPrice * 0.85 或 SUM(components.stdPrice) * 0.81',
  };
}

export function PricingPage() {
  const pricePolicies = useOmsStore((s) => s.product.pricePolicies);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const storeProducts = useOmsStore((s) => s.product.storeProducts);
  const shops = useOmsStore((s) => s.master.shops);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<PricingTab>('effective');
  const [auditFilterTab, setAuditFilterTab] = useState('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [drawerPolicyId, setDrawerPolicyId] = useState<string | null>(null);

  // 新增/编辑价目弹窗
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<PricePolicyFormState>({
    id: '',
    code: '',
    name: '',
    policyScope: 'SALES_PRICE',
    targetCode: salesProducts[0]?.skuCode ?? 'SP-GAN-140W',
    shopId: ALL_SHOP_SENTINEL,
    regionLabel: '全国统一价',
    costPriceYuan: '185.00',
    salePriceYuan: '399.00',
    minLimitPriceYuan: '359.00',
    formulaExpression: 'ROUND(standardPrice * 1.0, 0)',
    effectiveFrom: '2026-12-16',
    effectiveTo: '2027-03-31',
    auditStatus: 'DRAFT',
    syncStatus: 'PENDING',
  });

  // Tab4 实时公式试算器状态
  const [formulaSkuCode, setFormulaSkuCode] = useState(
    salesProducts.find((p) => p.skuCode === 'SP-BUNDLE-TRAVEL')?.skuCode ??
      salesProducts[0]?.skuCode ??
      'SP-GAN-140W',
  );
  const [formulaExpr, setFormulaExpr] = useState('SUM(components.stdPrice) * 0.81');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const salesSkuMap = useMemo(
    () => new Map(salesProducts.map((p) => [p.skuCode, p])),
    [salesProducts],
  );

  const openPolicyDialog = (policy?: PricePolicy, presetScope?: 'MATERIAL_PRICE' | 'SALES_PRICE') => {
    if (policy) {
      setForm({
        id: policy.id,
        code: policy.code,
        name: policy.name,
        policyScope: policy.policyScope,
        targetCode: policy.targetCode,
        shopId: policy.shopId ?? ALL_SHOP_SENTINEL,
        regionLabel: policy.regionLabel,
        costPriceYuan: centsToYuanText(policy.costPriceCents),
        salePriceYuan: centsToYuanText(policy.salePriceCents),
        minLimitPriceYuan: centsToYuanText(policy.minLimitPriceCents),
        formulaExpression: policy.formulaExpression ?? '',
        effectiveFrom: formatDate(policy.effectiveFrom),
        effectiveTo: formatDate(policy.effectiveTo),
        auditStatus: policy.auditStatus,
        syncStatus: policy.syncStatus,
      });
    } else {
      const scope = presetScope ?? (activeTab === 'material' ? 'MATERIAL_PRICE' : 'SALES_PRICE');
      const firstTarget =
        scope === 'MATERIAL_PRICE'
          ? baseMaterials[0]?.code ?? 'QS-GAN-140W'
          : salesProducts[0]?.skuCode ?? 'SP-GAN-140W';
      const refMat = materialMap.get(firstTarget);
      const refSp = salesSkuMap.get(firstTarget);
      const costCents = refMat?.costPriceCents ?? 18500;
      const saleCents = refSp?.retailPriceCents ?? refMat?.standardPriceCents ?? 39900;
      const minLimitCents =
        refSp?.minLimitPriceCents ?? Math.round((saleCents * 0.9) / 100) * 100;

      setForm({
        id: '',
        code: `PRC-202612-${String(pricePolicies.length + 1).padStart(3, '0')}`,
        name: '',
        policyScope: scope,
        targetCode: firstTarget,
        shopId: ALL_SHOP_SENTINEL,
        regionLabel: scope === 'MATERIAL_PRICE' ? '集团内调结算价' : '全国统一价',
        costPriceYuan: centsToYuanText(costCents),
        salePriceYuan: centsToYuanText(saleCents),
        minLimitPriceYuan: centsToYuanText(minLimitCents),
        formulaExpression: 'ROUND(standardPrice * 0.95, 0)',
        effectiveFrom: '2026-12-16',
        effectiveTo: '2027-03-31',
        auditStatus: 'DRAFT',
        syncStatus: 'PENDING',
      });
    }
    setDialogOpen(true);
  };

  const formSaleCents = yuanTextToCents(form.salePriceYuan);
  const formMinLimitCents = yuanTextToCents(form.minLimitPriceYuan);
  const formBreachesLimit = formSaleCents < formMinLimitCents;

  const handleSavePolicy = () => {
    if (!form.code.trim() || !form.name.trim()) {
      pushToast({ tone: 'warning', title: '请完善价目信息', description: '策略编码与名称不能为空' });
      return;
    }
    const parsedSale = parseSafeYuanToCents(form.salePriceYuan);
    const parsedMinLimit =
      form.minLimitPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.minLimitPriceYuan);
    const parsedCost =
      form.costPriceYuan.trim() === ''
        ? { ok: true, empty: true, cents: 0 }
        : parseSafeYuanToCents(form.costPriceYuan);
    const invalidPrice = [
      { label: '设定售价', res: parsedSale },
      { label: '最低限价', res: parsedMinLimit },
      { label: '参考成本价', res: parsedCost },
    ].find((item) => !item.res.ok);
    if (invalidPrice) {
      pushToast({
        tone: 'warning',
        title: `${invalidPrice.label}金额无效`,
        description: invalidPrice.res.error ?? '请输入合法的非负有限金额',
      });
      return;
    }
    if (parsedSale.cents < parsedMinLimit.cents) {
      pushToast({
        tone: 'error',
        title: '触碰最低限价保护红线',
        description: `设定售价 ${formatCents(parsedSale.cents)} 低于最低限价 ${formatCents(
          parsedMinLimit.cents,
        )}，已阻断保存。`,
      });
      return;
    }

    const policy: PricePolicy = {
      id: form.id,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      policyScope: form.policyScope,
      targetCode: form.targetCode,
      shopId: form.shopId === ALL_SHOP_SENTINEL ? undefined : form.shopId,
      regionLabel: form.regionLabel.trim() || '全国统一价',
      costPriceCents: parsedCost.cents,
      salePriceCents: parsedSale.cents,
      minLimitPriceCents: parsedMinLimit.cents,
      formulaExpression: form.formulaExpression.trim() || undefined,
      effectiveFrom: `${form.effectiveFrom}T00:00:00+08:00`,
      effectiveTo: `${form.effectiveTo}T23:59:59+08:00`,
      auditStatus: form.auditStatus,
      syncStatus: form.syncStatus,
      updatedAt: new Date().toISOString(),
    };

    const res = dispatch({ type: 'PRODUCT_SAVE_PRICE_POLICY', policy, operator: '价格管控运营' });
    notifyActionResult(res, form.id ? '价目策略已更新' : '新价目策略已保存');
    if (res.ok) setDialogOpen(false);
  };

  const handleAuditToggle = (policy: PricePolicy) => {
    const isAuditing = policy.auditStatus !== 'AUDITED';
    const nextPolicy: PricePolicy = {
      ...policy,
      auditStatus: isAuditing ? 'AUDITED' : 'DRAFT',
      syncStatus: isAuditing ? 'SYNCED' : 'PENDING',
    };
    const res = dispatch({
      type: 'PRODUCT_SAVE_PRICE_POLICY',
      policy: nextPolicy,
      operator: isAuditing ? '价格审核人' : '价格反审人',
    });
    notifyActionResult(res, isAuditing ? '价目策略审核生效并已推送' : '已反审核退回草稿');
  };

  const handleRetryFailedPolicy = (policy: PricePolicy) => {
    const res = dispatch({
      type: 'PRODUCT_SAVE_PRICE_POLICY',
      policy: { ...policy, syncStatus: 'SYNCED' },
      operator: '失败价格重推',
    });
    if (res.ok) {
      // 同步联动清理对应店铺在售目录中的价格同步失败态
      updateProductSlice(
        (prev) => ({
          ...prev,
          storeProducts: prev.storeProducts.map((sp) =>
            sp.salesProductSkuCode === policy.targetCode &&
            (!policy.shopId || sp.shopId === policy.shopId) &&
            sp.priceSyncStatus === 'FAILED'
              ? {
                  ...sp,
                  salePriceCents: policy.salePriceCents,
                  priceSyncStatus: 'SYNCED',
                  hasException: false,
                  exceptionReason: undefined,
                  updatedAt: new Date().toISOString(),
                }
              : sp,
          ),
        }),
        {
          action: 'PRICE_POLICY_RETRY_SYNC',
          summary: `价目策略 ${policy.code} 失败价格重推成功并联动同步店铺目录`,
        },
      );
      pushToast({
        tone: 'success',
        title: `失败价格 ${policy.code} 重推成功`,
        description: `${policy.targetCode}（${policy.regionLabel}）售价 ${formatCents(
          policy.salePriceCents,
        )} 已同步至渠道并消除异常。`,
      });
    }
  };

  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部价目', count: pricePolicies.length },
      {
        key: 'AUDITED',
        label: '已审核生效',
        count: pricePolicies.filter((p) => p.auditStatus === 'AUDITED').length,
        tone: 'success',
      },
      {
        key: 'DRAFT',
        label: '草稿待审',
        count: pricePolicies.filter((p) => p.auditStatus === 'DRAFT').length,
        tone: 'warning',
      },
      {
        key: 'FAILED',
        label: '推送失败',
        count: pricePolicies.filter((p) => p.syncStatus === 'FAILED').length,
        tone: 'danger',
      },
    ],
    [pricePolicies],
  );

  const filterPolicies = (scope?: 'MATERIAL_PRICE' | 'SALES_PRICE') => {
    const q = searchValue.trim().toLowerCase();
    return pricePolicies.filter((p) => {
      if (scope && p.policyScope !== scope) return false;
      if (activeTab === 'effective') {
        if (auditFilterTab === 'AUDITED' && p.auditStatus !== 'AUDITED') return false;
        if (auditFilterTab === 'DRAFT' && p.auditStatus !== 'DRAFT') return false;
        if (auditFilterTab === 'FAILED' && p.syncStatus !== 'FAILED') return false;
      }
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.targetCode.toLowerCase().includes(q) ||
        p.regionLabel.toLowerCase().includes(q)
      );
    });
  };

  const effectivePolicies = useMemo(
    () => filterPolicies(),
    [pricePolicies, activeTab, auditFilterTab, searchValue],
  );
  const materialPolicies = useMemo(
    () => filterPolicies('MATERIAL_PRICE'),
    [pricePolicies, searchValue],
  );
  const salesPolicies = useMemo(
    () => filterPolicies('SALES_PRICE'),
    [pricePolicies, searchValue],
  );

  const policyColumns = useMemo<ColumnDef<PricePolicy>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '价目编码',
        size: 126,
        meta: { mono: true, headerLabel: '价目编码' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setDrawerPolicyId(row.original.id)}
            className="tabular-nums text-[12.5px] font-medium text-[#1664FF] hover:underline"
          >
            {row.original.code}
          </button>
        ),
      },
      {
        accessorKey: 'name',
        header: '价目策略名称',
        size: 196,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-[12.5px] font-medium text-[#1D2129]">
              {row.original.name}
            </div>
            {row.original.formulaExpression && (
              <div className="mt-0.5 truncate tabular-nums text-[11.5px] text-[#86909C]">
                公式：{row.original.formulaExpression}
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'policyScope',
        header: '管控层级 / 目标编码',
        size: 150,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="tabular-nums text-[12.5px] font-medium text-[#1D2129]">
              {row.original.targetCode}
            </div>
            <div className="mt-0.5 text-[11.5px] text-[#86909C]">
              {row.original.policyScope === 'MATERIAL_PRICE' ? '基础物料价' : '渠道销售价'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'regionLabel',
        header: '适用范围 / 店铺',
        size: 140,
        cell: ({ row }) => {
          const shopName = row.original.shopId
            ? shopMap.get(row.original.shopId)?.name ?? row.original.shopId
            : null;
          return (
            <span
              className="block truncate text-[12.5px] text-[#1D2129]"
              title={shopName ?? row.original.regionLabel}
            >
              {shopName ?? row.original.regionLabel}
            </span>
          );
        },
      },
      {
        accessorKey: 'costPriceCents',
        header: '成本价',
        size: 86,
        meta: { numeric: true, headerLabel: '成本价' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => (
          <span className="tabular-nums text-[12.5px] text-[#4E5969]">
            {formatCents(row.original.costPriceCents)}
          </span>
        ),
      },
      {
        accessorKey: 'salePriceCents',
        header: '管控售价',
        size: 98,
        meta: { numeric: true, headerLabel: '管控售价' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums">
            <div className="text-[12.5px] font-medium text-[#1D2129]">
              {formatCents(row.original.salePriceCents)}
            </div>
            <div className="mt-0.5 text-[11.5px] text-[#86909C]">
              毛利 {formatMarginPercent(row.original.salePriceCents, row.original.costPriceCents)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'minLimitPriceCents',
        header: '最低限价保护',
        size: 112,
        meta: { numeric: true, headerLabel: '最低限价保护' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => {
          const buffer = row.original.salePriceCents - row.original.minLimitPriceCents;
          return (
            <div className="text-right tabular-nums">
              <div className="text-[12.5px] font-medium text-[#1D2129]">
                {formatCents(row.original.minLimitPriceCents)}
              </div>
              <div
                className={
                  buffer < 0
                    ? 'mt-0.5 text-[11.5px] font-medium text-[#CB2634]'
                    : 'mt-0.5 text-[11.5px] text-[#86909C]'
                }
              >
                {buffer < 0 ? `破价 ${formatCents(buffer)}` : `余量 +${formatCents(buffer)}`}
              </div>
            </div>
          );
        },
      },
      {
        id: 'effectiveRange',
        header: '价格时效周期',
        size: 120,
        meta: { mono: true, headerLabel: '价格时效周期' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => (
          <div className="tabular-nums text-[12px] text-[#4E5969]">
            <div>{formatDate(row.original.effectiveFrom)}</div>
            <div className="text-[11.5px] text-[#86909C]">
              至 {formatDate(row.original.effectiveTo)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'auditStatus',
        header: '审核 / 同步态',
        size: 118,
        cell: ({ row }) => {
          const aMeta = PRICE_AUDIT_META[row.original.auditStatus];
          const sMeta = SYNC_STATUS_META[row.original.syncStatus];
          return (
            <div className="flex flex-col items-start gap-0.5">
              <StatusPill tone={aMeta.tone} dot size="sm">
                {aMeta.label}
              </StatusPill>
              <span
                className={
                  row.original.syncStatus === 'FAILED'
                    ? 'text-[11.5px] font-medium text-[#CB2634]'
                    : 'text-[11.5px] text-[#86909C]'
                }
              >
                同步：{sMeta.label}
              </span>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 128,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PricePolicy>,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <TableActions
              maxVisible={3}
              items={[
                ...(p.syncStatus === 'FAILED'
                  ? [
                      {
                        key: 'retry',
                        label: '重推',
                        tone: 'danger' as const,
                        onClick: () => handleRetryFailedPolicy(p),
                      },
                    ]
                  : []),
                ...(p.auditStatus === 'DRAFT'
                  ? [
                      {
                        key: 'audit',
                        label: '审核',
                        tone: 'primary' as const,
                        onClick: () => handleAuditToggle(p),
                      },
                    ]
                  : p.auditStatus === 'AUDITED'
                    ? [
                        {
                          key: 'unaudit',
                          label: '反审',
                          tone: 'secondary' as const,
                          onClick: () => handleAuditToggle(p),
                        },
                      ]
                    : []),
                {
                  key: 'edit',
                  label: '编辑',
                  tone: 'primary' as const,
                  onClick: () => openPolicyDialog(p),
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap],
  );

  // Tab4 公式实时试算
  const formulaTargetSp = salesSkuMap.get(formulaSkuCode) ?? salesProducts[0];
  const formulaEvalResult = useMemo(() => {
    if (!formulaTargetSp) {
      return { ok: false, cents: 0, explanation: '无可用商品', componentSumCents: 0, costCents: 0 };
    }
    const componentSumCents = formulaTargetSp.components.reduce(
      (sum, c) => sum + (materialMap.get(c.baseMaterialCode)?.standardPriceCents ?? 0) * c.qty,
      0,
    );
    const costCents = formulaTargetSp.components.reduce(
      (sum, c) => sum + (materialMap.get(c.baseMaterialCode)?.costPriceCents ?? 0) * c.qty,
      0,
    );
    const evalRes = evaluateSafePriceFormula(formulaExpr, {
      standardPriceCents: formulaTargetSp.retailPriceCents,
      costPriceCents: costCents,
      componentSumCents,
    });
    return { ...evalRes, componentSumCents, costCents };
  }, [formulaTargetSp, formulaExpr, materialMap]);

  const inspectedPolicy = useMemo(
    () => pricePolicies.find((p) => p.id === drawerPolicyId) ?? null,
    [pricePolicies, drawerPolicyId],
  );
  const failedPolicies = useMemo(
    () => pricePolicies.filter((p) => p.syncStatus === 'FAILED'),
    [pricePolicies],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="多维价格管控"
        actions={
          <div className="flex items-center gap-2">
            {failedPolicies.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  for (const p of failedPolicies) handleRetryFailedPolicy(p);
                }}
              >
                <RefreshCw />
                重推失败价格 ({failedPolicies.length})
              </Button>
            )}
            <Button size="sm" onClick={() => openPolicyDialog()}>
              <Plus />
              新增价目策略
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as PricingTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="effective" badge={pricePolicies.length} icon={<CalendarClock />}>
            价格时效总览
          </TabsTrigger>
          <TabsTrigger
            value="material"
            badge={pricePolicies.filter((p) => p.policyScope === 'MATERIAL_PRICE').length}
            icon={<Tag />}
          >
            基础物料价
          </TabsTrigger>
          <TabsTrigger
            value="sales"
            badge={pricePolicies.filter((p) => p.policyScope === 'SALES_PRICE').length}
            icon={<ShieldCheck />}
          >
            销售价与最低限价保护
          </TabsTrigger>
          <TabsTrigger
            value="formula"
            badge={failedPolicies.length > 0 ? `${failedPolicies.length} 失败` : undefined}
            badgeTone="danger"
            icon={<Calculator />}
          >
            公式价格属性与同步日志
          </TabsTrigger>
        </TabsList>

        <TabsContent value="effective">
          <ProTable
            tableId="product-pricing-effective"
            data={effectivePolicies}
            columns={policyColumns}
            getRowId={(r) => r.id}
            statusTabs={statusTabs}
            activeStatusTab={auditFilterTab}
            onStatusTabChange={setAuditFilterTab}
            searchPlaceholder="搜索价目编码、策略名称、目标SKU或区域..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            onResetFilters={() => {
              setAuditFilterTab('ALL');
              setSearchValue('');
            }}
            pinnedLeft={['code']}
            pinnedRight={['actions']}
            csvFileName="强盛科技_多维价格时效台账"
            onRowClick={(row) => setDrawerPolicyId(row.id)}
          />
        </TabsContent>

        <TabsContent value="material">
          <ProTable
            tableId="product-pricing-material"
            data={materialPolicies}
            columns={policyColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索基础物料编码 (QS-*) 或结算价名称..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            onResetFilters={() => setSearchValue('')}
            pinnedLeft={['code']}
            pinnedRight={['actions']}
            toolbarExtra={
              <Button
                size="xs"
                variant="secondary"
                onClick={() => openPolicyDialog(undefined, 'MATERIAL_PRICE')}
              >
                <Plus />
                新增物料价
              </Button>
            }
            csvFileName="强盛科技_基础物料基准价"
            onRowClick={(row) => setDrawerPolicyId(row.id)}
          />
        </TabsContent>

        <TabsContent value="sales">
          <ProTable
            tableId="product-pricing-sales"
            data={salesPolicies}
            columns={policyColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索销售SKU (SP-*)、店铺或限价策略..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            onResetFilters={() => setSearchValue('')}
            pinnedLeft={['code']}
            pinnedRight={['actions']}
            toolbarExtra={
              <Button
                size="xs"
                variant="secondary"
                onClick={() => openPolicyDialog(undefined, 'SALES_PRICE')}
              >
                <Plus />
                新增销售控价
              </Button>
            }
            csvFileName="强盛科技_全渠道销售限价策略"
            onRowClick={(row) => setDrawerPolicyId(row.id)}
          />
        </TabsContent>

        <TabsContent value="formula" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左：公式变量字典 */}
            <Card className="lg:col-span-5 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="size-4 text-[#1664FF]" />
                <h3 className="text-sm font-semibold text-slate-900">内置公式价格属性字典</h3>
              </div>
              <div className="space-y-2">
                {FORMULA_ATTRIBUTES.map((attr) => (
                  <div
                    key={attr.token}
                    className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="rounded bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1664FF]">
                        {attr.token}
                      </code>
                      <span className="font-medium text-slate-700">{attr.label}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{attr.desc}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* 右：实时交互公式试算器 */}
            <Card className="lg:col-span-7 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="size-4 text-[#1664FF]" />
                  <h3 className="text-sm font-semibold text-slate-900">公式定价与限价红线试算器</h3>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setFormulaExpr('SUM(components.stdPrice) * 0.81')}
                  >
                    礼盒81折
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setFormulaExpr('standardPrice * 0.92')}
                  >
                    大促92折
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setFormulaExpr('costPrice * 1.9')}
                  >
                    成本加成1.9x
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="试算目标销售 SKU">
                  <Select value={formulaSkuCode} onValueChange={setFormulaSkuCode}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {salesProducts.map((sp) => (
                        <SelectItem key={sp.skuCode} value={sp.skuCode}>
                          {sp.skuCode} · {sp.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="定价公式表达式">
                  <Input
                    inputSize="sm"
                    mono
                    value={formulaExpr}
                    onChange={(e) => setFormulaExpr(e.target.value)}
                  />
                </FormField>
              </div>

              {formulaTargetSp && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-slate-400">子件标准总价</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-700">
                      {formatCents(formulaEvalResult.componentSumCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">最低限价红线</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-700">
                      {formatCents(formulaTargetSp.minLimitPriceCents ?? 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">公式试算售价</div>
                    <div
                      className={[
                        'mt-0.5 font-mono text-base font-semibold tabular-nums',
                        formulaEvalResult.cents < (formulaTargetSp.minLimitPriceCents ?? 0)
                          ? 'text-rose-600'
                          : 'text-[#1664FF]',
                      ].join(' ')}
                    >
                      {formatCents(formulaEvalResult.cents)}
                    </div>
                  </div>
                  <div className="flex flex-col justify-center">
                    {formulaEvalResult.cents < (formulaTargetSp.minLimitPriceCents ?? 0) ? (
                      <StatusPill tone="danger" dot>
                        突破最低限价
                      </StatusPill>
                    ) : (
                      <StatusPill tone="success" dot>
                        符合控价红线
                      </StatusPill>
                    )}
                    <div className="mt-1 text-[11.5px] text-slate-500">
                      {formulaEvalResult.explanation}
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* 价格同步日志与失败重推表 */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200/70 bg-slate-50/70 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">全渠道价格推送同步日志</h3>
                <p className="text-xs text-slate-500">
                  对推送失败的价格策略（如平台活动锁价拒收）可一键发起失败重推
                </p>
              </div>
              {failedPolicies.length > 0 && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => {
                    for (const p of failedPolicies) handleRetryFailedPolicy(p);
                  }}
                >
                  <RefreshCw />
                  全部失败重推 ({failedPolicies.length})
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/60 text-left text-[11px] font-medium text-slate-500">
                    <th className="px-4 py-2.5">价目编码</th>
                    <th className="px-4 py-2.5">目标SKU</th>
                    <th className="px-4 py-2.5">渠道/区域</th>
                    <th className="px-4 py-2.5 text-right">推送售价</th>
                    <th className="px-4 py-2.5">同步结果</th>
                    <th className="px-4 py-2.5">更新时间</th>
                    <th className="px-4 py-2.5 text-left">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pricePolicies.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono font-medium text-[#1664FF]">{p.code}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-800">{p.targetCode}</td>
                      <td className="px-4 py-2.5 text-slate-700">{p.regionLabel}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatCents(p.salePriceCents)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusPill
                          tone={SYNC_STATUS_META[p.syncStatus].tone}
                          dot
                          pulse={p.syncStatus === 'FAILED'}
                        >
                          {SYNC_STATUS_META[p.syncStatus].label}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums">
                        {formatDateTime(p.updatedAt)}
                      </td>
                      <td className="px-4 py-2.5 text-left">
                        <TableActions
                          items={
                            p.syncStatus === 'FAILED'
                              ? [
                                  {
                                    key: 'retry',
                                    label: '失败重推',
                                    tone: 'danger',
                                    onClick: () => handleRetryFailedPolicy(p),
                                  },
                                ]
                              : [
                                  {
                                    key: 'detail',
                                    label: '查看报文',
                                    tone: 'secondary',
                                    onClick: () => setDrawerPolicyId(p.id),
                                  },
                                ]
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 新增/编辑价目策略弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{form.id ? `编辑价目策略 · ${form.code}` : '新增多维价目策略'}</DialogTitle>
            <DialogDescription>
              支持基础物料基准价与全渠道销售控价，内置最低限价红线校验防止误设低价
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="价目策略编码" required>
                <Input
                  mono
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FormField>
              <FormField label="策略名称" required>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 年货节140W氮化镓渠道指导价"
                />
              </FormField>

              <FormField label="管控层级">
                <Select
                  value={form.policyScope}
                  onValueChange={(v) => {
                    const scope = v as 'MATERIAL_PRICE' | 'SALES_PRICE';
                    const defaultTarget =
                      scope === 'MATERIAL_PRICE'
                        ? baseMaterials[0]?.code ?? 'QS-GAN-140W'
                        : salesProducts[0]?.skuCode ?? 'SP-GAN-140W';
                    setForm((p) => ({ ...p, policyScope: scope, targetCode: defaultTarget }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SALES_PRICE">销售价与最低限价 (SALES_PRICE)</SelectItem>
                    <SelectItem value="MATERIAL_PRICE">基础物料结算价 (MATERIAL_PRICE)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="目标编码" required>
                <Select
                  value={form.targetCode}
                  onValueChange={(code) => {
                    const mat = materialMap.get(code);
                    const sp = salesSkuMap.get(code);
                    const saleCents = sp?.retailPriceCents ?? mat?.standardPriceCents;
                    const costCents =
                      mat?.costPriceCents ??
                      (sp
                        ? sp.components.reduce(
                            (s, c) =>
                              s + (materialMap.get(c.baseMaterialCode)?.costPriceCents ?? 0) * c.qty,
                            0,
                          )
                        : undefined);
                    setForm((p) => ({
                      ...p,
                      targetCode: code,
                      costPriceYuan:
                        costCents !== undefined ? centsToYuanText(costCents) : p.costPriceYuan,
                      salePriceYuan:
                        saleCents !== undefined ? centsToYuanText(saleCents) : p.salePriceYuan,
                      minLimitPriceYuan:
                        sp?.minLimitPriceCents !== undefined
                          ? centsToYuanText(sp.minLimitPriceCents)
                          : p.minLimitPriceYuan,
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {form.policyScope === 'MATERIAL_PRICE'
                      ? baseMaterials.map((m) => (
                          <SelectItem key={m.code} value={m.code}>
                            {m.code} · {m.name}
                          </SelectItem>
                        ))
                      : salesProducts.map((sp) => (
                          <SelectItem key={sp.skuCode} value={sp.skuCode}>
                            {sp.skuCode} · {sp.name}
                          </SelectItem>
                        ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="适用店铺（可选）">
                <Select
                  value={form.shopId}
                  onValueChange={(v) => {
                    const shop = shopMap.get(v);
                    setForm((p) => ({
                      ...p,
                      shopId: v,
                      regionLabel: shop ? shop.name : '全国统一价',
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_SHOP_SENTINEL}>全国统一价 / 全店铺通用</SelectItem>
                    {shops.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="区域 / 渠道口径标签">
                <Input
                  value={form.regionLabel}
                  onChange={(e) => setForm((p) => ({ ...p, regionLabel: e.target.value }))}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:grid-cols-3">
              <FormField label="成本价 (元)">
                <Input
                  type="number"
                  step="0.01"
                  mono
                  value={form.costPriceYuan}
                  onChange={(e) => setForm((p) => ({ ...p, costPriceYuan: e.target.value }))}
                />
              </FormField>
              <FormField label="管控售价 (元)" required>
                <Input
                  type="number"
                  step="0.01"
                  mono
                  error={formBreachesLimit}
                  value={form.salePriceYuan}
                  onChange={(e) => setForm((p) => ({ ...p, salePriceYuan: e.target.value }))}
                />
              </FormField>
              <FormField label="最低限价保护 (元)" required>
                <Input
                  type="number"
                  step="0.01"
                  mono
                  value={form.minLimitPriceYuan}
                  onChange={(e) => setForm((p) => ({ ...p, minLimitPriceYuan: e.target.value }))}
                />
              </FormField>
            </div>

            {formBreachesLimit && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertTriangle className="size-4 shrink-0 text-rose-600" />
                <span>
                  管控售价（{formatCents(formSaleCents)}）低于最低限价保护红线（
                  {formatCents(formMinLimitCents)}），已阻断保存！
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label="生效开始日期">
                <Input
                  type="date"
                  mono
                  value={form.effectiveFrom}
                  onChange={(e) => setForm((p) => ({ ...p, effectiveFrom: e.target.value }))}
                />
              </FormField>
              <FormField label="生效截止日期">
                <Input
                  type="date"
                  mono
                  value={form.effectiveTo}
                  onChange={(e) => setForm((p) => ({ ...p, effectiveTo: e.target.value }))}
                />
              </FormField>
              <FormField label="关联公式表达式（选填）">
                <Input
                  mono
                  value={form.formulaExpression}
                  onChange={(e) => setForm((p) => ({ ...p, formulaExpression: e.target.value }))}
                  placeholder="standardPrice * 0.95"
                />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" disabled={formBreachesLimit} onClick={handleSavePolicy}>
              保存价目策略
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 价目详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedPolicy)}
        onOpenChange={(open) => !open && setDrawerPolicyId(null)}
        size="md"
        title={inspectedPolicy?.name ?? '价目策略详情'}
        docNo={inspectedPolicy?.code}
        status={
          inspectedPolicy && (
            <StatusPill tone={PRICE_AUDIT_META[inspectedPolicy.auditStatus].tone} dot>
              {PRICE_AUDIT_META[inspectedPolicy.auditStatus].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedPolicy && (
            <div className="flex items-center gap-1.5">
              {inspectedPolicy.syncStatus === 'FAILED' && (
                <Button
                  size="xs"
                  variant="primary"
                  onClick={() => handleRetryFailedPolicy(inspectedPolicy)}
                >
                  <RefreshCw />
                  失败重推
                </Button>
              )}
              <Button
                size="xs"
                variant="secondary"
                onClick={() => handleAuditToggle(inspectedPolicy)}
              >
                {inspectedPolicy.auditStatus === 'AUDITED' ? '反审核' : '审核生效'}
              </Button>
            </div>
          )
        }
      >
        {inspectedPolicy && (
          <div className="space-y-4">
            <DrawerSection title="价目明细与限价保护">
              <DrawerKvGrid
                cols={3}
                items={[
                  { label: '策略编码', value: inspectedPolicy.code, mono: true },
                  {
                    label: '管控层级',
                    value:
                      inspectedPolicy.policyScope === 'MATERIAL_PRICE'
                        ? '基础物料价'
                        : '全渠道销售价',
                  },
                  { label: '目标编码', value: inspectedPolicy.targetCode, mono: true },
                  { label: '成本基准', value: formatCents(inspectedPolicy.costPriceCents), mono: true },
                  {
                    label: '执行售价',
                    value: (
                      <span className="font-semibold text-[#1664FF]">
                        {formatCents(inspectedPolicy.salePriceCents)}
                      </span>
                    ),
                    mono: true,
                  },
                  {
                    label: '最低限价保护',
                    value: (
                      <span className="font-semibold text-amber-700">
                        {formatCents(inspectedPolicy.minLimitPriceCents)}
                      </span>
                    ),
                    mono: true,
                  },
                  { label: '适用区域', value: inspectedPolicy.regionLabel },
                  {
                    label: '生效起止期',
                    value: `${formatDate(inspectedPolicy.effectiveFrom)} ~ ${formatDate(
                      inspectedPolicy.effectiveTo,
                    )}`,
                    mono: true,
                  },
                  {
                    label: '同步状态',
                    value: (
                      <StatusPill tone={SYNC_STATUS_META[inspectedPolicy.syncStatus].tone} dot size="sm">
                        {SYNC_STATUS_META[inspectedPolicy.syncStatus].label}
                      </StatusPill>
                    ),
                  },
                ]}
              />
            </DrawerSection>

            <DrawerSection title="受影响的店铺在售目录引用">
              <div className="space-y-2">
                {storeProducts
                  .filter(
                    (sp) =>
                      sp.salesProductSkuCode === inspectedPolicy.targetCode &&
                      (!inspectedPolicy.shopId || sp.shopId === inspectedPolicy.shopId),
                  )
                  .map((sp) => (
                    <div
                      key={sp.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-800">
                          {shopMap.get(sp.shopId)?.name ?? sp.shopId}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {sp.platformOuterSkuId}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatCents(sp.salePriceCents)}
                        </div>
                        <StatusPill tone={SYNC_STATUS_META[sp.priceSyncStatus].tone} size="sm">
                          {SYNC_STATUS_META[sp.priceSyncStatus].label}
                        </StatusPill>
                      </div>
                    </div>
                  ))}
                {storeProducts.filter((sp) => sp.salesProductSkuCode === inspectedPolicy.targetCode)
                  .length === 0 && (
                  <p className="text-xs text-slate-400">该策略作用于基础物料结算层，未直接绑定单店链接</p>
                )}
              </div>
            </DrawerSection>

            <DrawerSection title="价格管控操作日志">
              <div className="space-y-2">
                {auditLogs
                  .filter(
                    (l) =>
                      l.summary.includes(inspectedPolicy.code) ||
                      l.summary.includes(inspectedPolicy.targetCode),
                  )
                  .slice(0, 6)
                  .map((log) => (
                    <div key={log.id} className="flex items-start justify-between gap-2 text-xs">
                      <span className="text-slate-700">{log.summary}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        {formatDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
