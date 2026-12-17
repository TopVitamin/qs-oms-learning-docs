import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Calculator,
  CheckCircle2,
  Edit3,
  Percent,
  Plus,
  Sparkles,
  Tag,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type ProColumnMeta } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { apportionCentsByWeights } from '@/engine/helpers';
import { formatBasisPoints, formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type {
  FeeCategoryItem,
  FeeSplitRule,
  StatementBillCategory,
} from '@/types';
import {
  AmountText,
  APPORTION_METHOD_META,
  BILL_AUDIT_META,
  centsToYuanText,
  FEE_RULE_TYPE_META,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  notifyFinanceResult,
  pushFinanceToast,
  STATEMENT_CATEGORY_META,
  updateFinanceSlice,
  yuanTextToCents,
} from './financeUtils';

type FeeRulesTab = 'categories' | 'rules' | 'results';

interface FlattenedSkuFeeRow {
  id: string;
  billId: string;
  billNo: string;
  orderId: string;
  orderNo: string;
  shopId: string;
  periodMonth: string;
  baseMaterialCode: string;
  materialName: string;
  qty: number;
  receivableCents: number;
  apportionedFeeCents: number;
  effectiveRateBP: number;
}

export default function FeeRulesPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [activeTab, setActiveTab] = useState<FeeRulesTab>('rules');

  // Tab1 收支分类字典弹窗
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<FeeCategoryItem | null>(null);
  const [catForm, setCatForm] = useState<{
    code: string;
    name: string;
    direction: 'INCOME' | 'EXPENSE';
    billCategory: StatementBillCategory;
    accountingSubjectCode: string;
    enabled: boolean;
  }>({
    code: '',
    name: '',
    direction: 'EXPENSE',
    billCategory: 'PLATFORM_COMMISSION',
    accountingSubjectCode: '6601.05',
    enabled: true,
  });

  // Tab2 费用拆分规则弹窗
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleForm, setRuleForm] = useState<{
    code: string;
    name: string;
    shopId: string;
    feeType: FeeSplitRule['feeType'];
    matchKeywordsText: string;
    apportionMethod: FeeSplitRule['apportionMethod'];
    expectedRatePercent: string;
    auditStatus: 'DRAFT' | 'AUDITED';
    enabled: boolean;
  }>({
    code: '',
    name: '',
    shopId: 'SHOP-TM-01',
    feeType: 'PLATFORM_COMMISSION',
    matchKeywordsText: '技术服务费, 平台佣金',
    apportionMethod: 'BY_SKU_RECEIVABLE_RATIO',
    expectedRatePercent: '2.50',
    auditStatus: 'AUDITED',
    enabled: true,
  });

  // 规则详情抽屉
  const [inspectedRuleId, setInspectedRuleId] = useState<string | null>(null);

  // Tab3 实时账单试算器状态
  const arBills = useMemo(
    () => omsState.finance.receivableBills.filter((b) => b.direction === 'AR'),
    [omsState.finance.receivableBills],
  );
  const [trialBillId, setTrialBillId] = useState<string>(arBills[0]?.id ?? 'ar-01');
  const [trialRuleId, setTrialRuleId] = useState<string>(
    omsState.finance.feeSplitRules[0]?.id ?? 'fsr-01',
  );
  const [trialMethod, setTrialMethod] = useState<FeeSplitRule['apportionMethod']>(
    'BY_SKU_RECEIVABLE_RATIO',
  );
  const [trialCustomFeeYuan, setTrialCustomFeeYuan] = useState<string>('');

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  // Tab3 展平已落账 SKU 费用分摊结果
  const flattenedFeeRows = useMemo<FlattenedSkuFeeRow[]>(() => {
    const out: FlattenedSkuFeeRow[] = [];
    for (const bill of omsState.finance.receivableBills) {
      if (bill.direction !== 'AR') continue;
      bill.skuDetails.forEach((sku, idx) => {
        const effRateBP =
          sku.receivableCents > 0
            ? Math.round((Math.abs(sku.apportionedFeeCents) * 10000) / sku.receivableCents)
            : 0;
        out.push({
          id: `${bill.id}-${sku.baseMaterialCode}-${idx}`,
          billId: bill.id,
          billNo: bill.billNo,
          orderId: bill.orderId,
          orderNo: bill.orderNo,
          shopId: bill.shopId,
          periodMonth: bill.periodMonth,
          baseMaterialCode: sku.baseMaterialCode,
          materialName: sku.materialName ?? sku.baseMaterialCode,
          qty: sku.qty,
          receivableCents: sku.receivableCents,
          apportionedFeeCents: sku.apportionedFeeCents,
          effectiveRateBP: effRateBP,
        });
      });
    }
    return out;
  }, [omsState.finance.receivableBills]);

  // 实时账单试算演示结果（严格复用 engine/helpers.ts apportionCentsByWeights）
  const trialResult = useMemo(() => {
    const bill = arBills.find((b) => b.id === trialBillId) ?? arBills[0];
    const rule =
      omsState.finance.feeSplitRules.find((r) => r.id === trialRuleId) ??
      omsState.finance.feeSplitRules[0];
    if (!bill) return null;

    const defaultRateBP = rule?.expectedRateBP ?? 250;
    const autoFeeCents = Math.round((bill.totalAmountCents * defaultRateBP) / 10000);
    const totalFeeCents =
      trialCustomFeeYuan.trim() !== '' ? Math.max(0, yuanTextToCents(trialCustomFeeYuan)) : autoFeeCents;

    const weights = bill.skuDetails.map((d) =>
      trialMethod === 'BY_QTY_RATIO' ? Math.max(1, d.qty) : Math.max(1, d.receivableCents),
    );
    const sumWeights = weights.reduce((s, w) => s + w, 0);
    const shares = apportionCentsByWeights(totalFeeCents, weights);

    const rows = bill.skuDetails.map((d, idx) => ({
      ...d,
      weight: weights[idx],
      weightPercent: sumWeights > 0 ? ((weights[idx] / sumWeights) * 100).toFixed(2) : '0.00',
      apportionedCents: shares[idx] ?? 0,
      isTailRow: idx === bill.skuDetails.length - 1 && bill.skuDetails.length > 1,
    }));

    return {
      bill,
      rule,
      defaultRateBP,
      totalFeeCents,
      sumSharesCents: shares.reduce((s, v) => s + v, 0),
      rows,
    };
  }, [arBills, omsState.finance.feeSplitRules, trialBillId, trialCustomFeeYuan, trialMethod, trialRuleId]);

  // ==================== Tab1 收支分类动作 ====================

  const openCreateCategory = () => {
    setEditingCat(null);
    setCatForm({
      code: `EXP_CUSTOM_${omsState.finance.feeCategories.length + 1}`,
      name: '',
      direction: 'EXPENSE',
      billCategory: 'PROMO_FEE',
      accountingSubjectCode: '6601.05',
      enabled: true,
    });
    setCatDialogOpen(true);
  };

  const openEditCategory = (item: FeeCategoryItem) => {
    setEditingCat(item);
    setCatForm({
      code: item.code,
      name: item.name,
      direction: item.direction,
      billCategory: item.billCategory,
      accountingSubjectCode: item.accountingSubjectCode,
      enabled: item.enabled,
    });
    setCatDialogOpen(true);
  };

  const handleSaveCategory = () => {
    if (!catForm.code.trim() || !catForm.name.trim()) {
      pushFinanceToast('error', '请完善收支分类编码与名称');
      return;
    }
    const nextItem: FeeCategoryItem = {
      id: editingCat?.id ?? `fc-${Date.now()}`,
      code: catForm.code.trim().toUpperCase(),
      name: catForm.name.trim(),
      direction: catForm.direction,
      billCategory: catForm.billCategory,
      accountingSubjectCode: catForm.accountingSubjectCode.trim() || '6601.99',
      enabled: catForm.enabled,
    };

    updateFinanceSlice(
      (prev) => {
        const exists = prev.feeCategories.some((c) => c.id === nextItem.id);
        return {
          ...prev,
          feeCategories: exists
            ? prev.feeCategories.map((c) => (c.id === nextItem.id ? nextItem : c))
            : [...prev.feeCategories, nextItem],
        };
      },
      {
        audit: {
          action: 'FINANCE_SAVE_FEE_CATEGORY',
          summary: `${editingCat ? '更新' : '新增'}收支分类「${nextItem.name}」(${nextItem.accountingSubjectCode})`,
        },
      },
    );
    pushFinanceToast('success', `收支分类「${nextItem.name}」已保存`);
    setCatDialogOpen(false);
  };

  const handleToggleCategory = (item: FeeCategoryItem, enabled: boolean) => {
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        feeCategories: prev.feeCategories.map((c) =>
          c.id === item.id ? { ...c, enabled } : c,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_TOGGLE_FEE_CATEGORY',
          summary: `${enabled ? '启用' : '停用'}收支分类 ${item.code} (${item.name})`,
        },
      },
    );
  };

  // ==================== Tab2 费用拆分规则动作 ====================

  const openCreateRule = () => {
    setEditingRuleId(null);
    setRuleForm({
      code: `FEE-RULE-${String(omsState.finance.feeSplitRules.length + 1).padStart(2, '0')}`,
      name: '',
      shopId: 'SHOP-TM-01',
      feeType: 'PLATFORM_COMMISSION',
      matchKeywordsText: '平台佣金, 技术服务费',
      apportionMethod: 'BY_SKU_RECEIVABLE_RATIO',
      expectedRatePercent: '2.50',
      auditStatus: 'AUDITED',
      enabled: true,
    });
    setRuleDialogOpen(true);
  };

  const openEditRule = (rule: FeeSplitRule) => {
    setEditingRuleId(rule.id);
    setRuleForm({
      code: rule.code,
      name: rule.name,
      shopId: rule.shopId,
      feeType: rule.feeType,
      matchKeywordsText: rule.matchKeywords.join(', '),
      apportionMethod: rule.apportionMethod,
      expectedRatePercent:
        rule.expectedRateBP !== undefined ? (rule.expectedRateBP / 100).toFixed(2) : '',
      auditStatus: rule.auditStatus,
      enabled: rule.enabled,
    });
    setRuleDialogOpen(true);
  };

  const handleSaveRule = () => {
    if (!ruleForm.code.trim() || !ruleForm.name.trim()) {
      pushFinanceToast('error', '请填写规则编码与名称');
      return;
    }
    const keywords = ruleForm.matchKeywordsText
      .split(/[,，、;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const rateNum = Number.parseFloat(ruleForm.expectedRatePercent);
    const expectedRateBP =
      ruleForm.expectedRatePercent.trim() !== '' && Number.isFinite(rateNum) && rateNum >= 0
        ? Math.round(rateNum * 100)
        : undefined;

    const rule: FeeSplitRule = {
      id: editingRuleId ?? `fsr-${Date.now()}`,
      code: ruleForm.code.trim().toUpperCase(),
      name: ruleForm.name.trim(),
      shopId: ruleForm.shopId,
      feeType: ruleForm.feeType,
      matchKeywords: keywords.length > 0 ? keywords : ['平台费用'],
      apportionMethod: ruleForm.apportionMethod,
      expectedRateBP,
      auditStatus: ruleForm.auditStatus,
      enabled: ruleForm.enabled,
      updatedAt: new Date().toISOString(),
    };

    const res = store.dispatch({
      type: 'FINANCE_SAVE_FEE_RULE',
      rule,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, '费用拆分规则保存成功');
    if (res.ok) {
      setRuleDialogOpen(false);
    }
  };

  const handleQuickRuleUpdate = (rule: FeeSplitRule, patch: Partial<FeeSplitRule>, title: string) => {
    const res = store.dispatch({
      type: 'FINANCE_SAVE_FEE_RULE',
      rule: { ...rule, ...patch },
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, title);
  };

  // ==================== 表格列定义 ====================

  const categoryColumns = useMemo<ColumnDef<FeeCategoryItem>[]>(
    () => [
      {
        id: 'code',
        accessorKey: 'code',
        header: '分类编码',
        size: 132,
        meta: { mono: true, headerLabel: '分类编码' } satisfies ProColumnMeta<FeeCategoryItem>,
      },
      {
        id: 'name',
        accessorKey: 'name',
        header: '收支分类名称',
        size: 200,
        meta: { headerLabel: '收支分类名称' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => (
          <span className="font-medium text-slate-900">{row.original.name}</span>
        ),
      },
      {
        id: 'direction',
        accessorKey: 'direction',
        header: '收支方向',
        size: 100,
        meta: { headerLabel: '收支方向' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.direction === 'INCOME' ? 'success' : 'danger'}
            size="sm"
            dot
          >
            {row.original.direction === 'INCOME' ? '收入项' : '支出/扣费'}
          </StatusPill>
        ),
      },
      {
        id: 'billCategory',
        accessorKey: 'billCategory',
        header: '映射平台流水费项',
        size: 170,
        meta: { headerLabel: '映射流水费项' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => {
          const meta = STATEMENT_CATEGORY_META[row.original.billCategory];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'accountingSubjectCode',
        accessorKey: 'accountingSubjectCode',
        header: '会计科目编码',
        size: 130,
        meta: { mono: true, headerLabel: '会计科目编码' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
            {row.original.accountingSubjectCode}
          </span>
        ),
      },
      {
        id: 'enabled',
        accessorKey: 'enabled',
        header: '启用态',
        size: 96,
        meta: { align: 'center', headerLabel: '启用态' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => (
          <div className="flex justify-center" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.enabled}
              onCheckedChange={(checked) => handleToggleCategory(row.original, checked)}
            />
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 96,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<FeeCategoryItem>,
        cell: ({ row }) => (
          <div className="flex justify-start" data-stop-row-click="true">
            <Button size="xs" variant="ghost" onClick={() => openEditCategory(row.original)}>
              <Edit3 className="size-3" />
              编辑
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  const ruleColumns = useMemo<ColumnDef<FeeSplitRule>[]>(
    () => [
      {
        id: 'code',
        accessorKey: 'code',
        header: '规则编码',
        size: 130,
        meta: { mono: true, headerLabel: '规则编码' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setInspectedRuleId(row.original.id)}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.code}
          </button>
        ),
      },
      {
        id: 'name',
        accessorKey: 'name',
        header: '费用拆分规则名称',
        size: 240,
        meta: { headerLabel: '规则名称' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {row.original.shopId === 'ALL'
                ? '全渠道通用'
                : shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
            </div>
          </div>
        ),
      },
      {
        id: 'feeType',
        accessorKey: 'feeType',
        header: '费用类型',
        size: 135,
        meta: { headerLabel: '费用类型' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => {
          const meta = FEE_RULE_TYPE_META[row.original.feeType];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'matchKeywords',
        accessorKey: 'matchKeywords',
        header: '账单匹配关键字',
        size: 180,
        meta: {
          headerLabel: '匹配关键字',
          csvFormatter: (r) => r.matchKeywords.join('; '),
        } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.matchKeywords.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center gap-0.5 rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[11px] font-medium text-[#1664FF] ring-1 ring-inset ring-[#1664FF]/25"
              >
                <Tag className="size-2.5" />
                {kw}
              </span>
            ))}
          </div>
        ),
      },
      {
        id: 'expectedRateBP',
        accessorKey: 'expectedRateBP',
        header: '协议扣点',
        size: 102,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '协议扣点',
          csvFormatter: (r) =>
            r.expectedRateBP !== undefined ? formatBasisPoints(r.expectedRateBP) : '按实际流水',
        } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) =>
          row.original.expectedRateBP !== undefined ? (
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
              {formatBasisPoints(row.original.expectedRateBP)}
            </span>
          ) : (
            <span className="text-xs text-slate-400">按流水实额</span>
          ),
      },
      {
        id: 'apportionMethod',
        accessorKey: 'apportionMethod',
        header: 'SKU分摊公式',
        size: 175,
        meta: {
          headerLabel: 'SKU分摊公式',
          csvFormatter: (r) => APPORTION_METHOD_META[r.apportionMethod].label,
        } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">
            {APPORTION_METHOD_META[row.original.apportionMethod].label}
          </span>
        ),
      },
      {
        id: 'auditStatus',
        accessorKey: 'auditStatus',
        header: '审核态',
        size: 92,
        meta: { headerLabel: '审核态' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => {
          const meta = BILL_AUDIT_META[row.original.auditStatus];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'enabled',
        accessorKey: 'enabled',
        header: '启停',
        size: 76,
        meta: { align: 'center', headerLabel: '启停' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <div className="flex justify-center" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.enabled}
              onCheckedChange={(checked) =>
                handleQuickRuleUpdate(
                  row.original,
                  { enabled: checked },
                  checked ? '规则已启用' : '规则已停用',
                )
              }
            />
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 164,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<FeeSplitRule>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={3}
            items={[
              {
                key: 'audit',
                label: '审核',
                tone: 'primary',
                hidden: row.original.auditStatus !== 'DRAFT',
                onClick: () =>
                  handleQuickRuleUpdate(
                    row.original,
                    { auditStatus: 'AUDITED' },
                    '费用规则审核生效',
                  ),
              },
              {
                key: 'trial',
                label: '试算',
                onClick: () => {
                  setTrialRuleId(row.original.id);
                  setTrialMethod(row.original.apportionMethod);
                  setTrialCustomFeeYuan('');
                  setActiveTab('results');
                },
              },
              {
                key: 'edit',
                label: '编辑',
                onClick: () => openEditRule(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [shopMap],
  );

  const feeResultColumns = useMemo<ColumnDef<FlattenedSkuFeeRow>[]>(
    () => [
      {
        id: 'billNo',
        accessorKey: 'billNo',
        header: '应收单号',
        size: 160,
        meta: { mono: true, headerLabel: '应收单号' } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.billNo}
            docType="RECEIVABLE_BILL"
            docId={row.original.billId}
          />
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '销售订单号',
        size: 160,
        meta: { mono: true, headerLabel: '销售订单号' } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
          />
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '销售店铺',
        size: 155,
        meta: {
          headerLabel: '销售店铺',
          csvFormatter: (r) => shopMap.get(r.shopId)?.name ?? r.shopId,
        } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <span className="truncate text-xs text-slate-700">
            {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
          </span>
        ),
      },
      {
        id: 'baseMaterialCode',
        accessorKey: 'baseMaterialCode',
        header: '基础物料SKU',
        size: 210,
        meta: { headerLabel: '基础物料SKU' } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-medium text-slate-900">
              {row.original.baseMaterialCode}
            </div>
            <div className="truncate text-[11px] text-slate-400">
              {row.original.materialName}
            </div>
          </div>
        ),
      },
      {
        id: 'qty',
        accessorKey: 'qty',
        header: '件数',
        size: 72,
        meta: { numeric: true, align: 'right', headerLabel: '件数' } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => <span className="tabular-nums">{formatNumber(row.original.qty)}</span>,
      },
      {
        id: 'receivableCents',
        accessorKey: 'receivableCents',
        header: 'SKU应收额',
        size: 116,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: 'SKU应收额',
          csvFormatter: (r) => (r.receivableCents / 100).toFixed(2),
        } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => <AmountText cents={row.original.receivableCents} />,
      },
      {
        id: 'apportionedFeeCents',
        accessorKey: 'apportionedFeeCents',
        header: '已分摊平台费用',
        size: 126,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '已分摊平台费用',
          csvFormatter: (r) => (-Math.abs(r.apportionedFeeCents) / 100).toFixed(2),
        } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <AmountText cents={-Math.abs(row.original.apportionedFeeCents)} highlightZero />
        ),
      },
      {
        id: 'effectiveRateBP',
        accessorKey: 'effectiveRateBP',
        header: '实际费用率',
        size: 100,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '实际费用率',
          csvFormatter: (r) => formatBasisPoints(r.effectiveRateBP),
        } satisfies ProColumnMeta<FlattenedSkuFeeRow>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-600">
            {formatBasisPoints(row.original.effectiveRateBP)}
          </span>
        ),
      },
    ],
    [shopMap],
  );

  const inspectedRule = useMemo(
    () => omsState.finance.feeSplitRules.find((r) => r.id === inspectedRuleId) ?? null,
    [inspectedRuleId, omsState.finance.feeSplitRules],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="收支分类与费用拆分规则"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={openCreateCategory}>
              <Plus className="size-3.5" />
              新建收支分类
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateRule}>
              <Percent className="size-3.5" />
              新建费用拆分规则
            </Button>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as FeeRulesTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="categories" badge={omsState.finance.feeCategories.length}>
            收支分类字典
          </TabsTrigger>
          <TabsTrigger value="rules" badge={omsState.finance.feeSplitRules.length}>
            平台费用匹配与SKU分摊规则
          </TabsTrigger>
          <TabsTrigger value="results" badge={flattenedFeeRows.length} icon={<Calculator />}>
            费用拆分结果明细与实时试算
          </TabsTrigger>
        </TabsList>

        {/* Tab 1：收支分类字典 */}
        <TabsContent value="categories">
          <ProTable
            tableId="finance-fee-categories"
            data={omsState.finance.feeCategories}
            columns={categoryColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索收支分类编码、名称或会计科目编码..."
            csvFileName="强盛OMS_收支分类字典"
          />
        </TabsContent>

        {/* Tab 2：平台费用匹配与分摊规则 */}
        <TabsContent value="rules">
          <ProTable
            tableId="finance-fee-split-rules"
            data={omsState.finance.feeSplitRules}
            columns={ruleColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索规则编码、规则名称或账单关键字..."
            pinnedLeft={['code']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_平台费用拆分规则"
            onRowClick={(r) => setInspectedRuleId(r.id)}
          />
        </TabsContent>

        {/* Tab 3：费用拆分结果明细 + 实时账单试算器 */}
        <TabsContent value="results" className="space-y-4">
          <Card>
            <CardHeader
              bordered
              title="实时账单费用拆解与 SKU 整数分摊试算器"
              description="选择任意多SKU应收单（如商旅礼盒 AR-20261215-0001）与分摊公式，实时验证向下取整 + 末行尾差兜底算法零1分偏差"
              extra={
                <StatusPill tone="special" icon={<Sparkles className="size-3" />}>
                  与 financeEngine.ts 100% 同源引擎
                </StatusPill>
              }
            />
            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <FinanceFormField label="试算样例应收单">
                  <Select value={trialBillId} onValueChange={setTrialBillId}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {arBills.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.billNo} ({b.skuDetails.length}行 · {formatCents(b.totalAmountCents)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FinanceFormField>

                <FinanceFormField label="套用费用拆分规则">
                  <Select
                    value={trialRuleId}
                    onValueChange={(val) => {
                      setTrialRuleId(val);
                      const matched = omsState.finance.feeSplitRules.find((r) => r.id === val);
                      if (matched) setTrialMethod(matched.apportionMethod);
                      setTrialCustomFeeYuan('');
                    }}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {omsState.finance.feeSplitRules.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.code} · {r.expectedRateBP ? formatBasisPoints(r.expectedRateBP) : '自定义'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FinanceFormField>

                <FinanceFormField label="SKU分摊公式">
                  <Select
                    value={trialMethod}
                    onValueChange={(v) => setTrialMethod(v as FeeSplitRule['apportionMethod'])}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BY_SKU_RECEIVABLE_RATIO">按SKU应收额占比分摊</SelectItem>
                      <SelectItem value="BY_QTY_RATIO">按商品件数占比分摊</SelectItem>
                    </SelectContent>
                  </Select>
                </FinanceFormField>

                <FinanceFormField
                  label="自定义待分摊费用（元，可选）"
                  hint="留空则按所选规则协议扣点自动计算"
                >
                  <Input
                    inputSize="sm"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={
                      trialResult ? `默认 ${centsToYuanText(trialResult.totalFeeCents)}` : '例如 12.48'
                    }
                    value={trialCustomFeeYuan}
                    onChange={(e) => setTrialCustomFeeYuan(e.target.value)}
                    className="text-right font-mono tabular-nums"
                  />
                </FinanceFormField>
              </div>

              {trialResult && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        待分摊总费用：
                        <strong className="font-mono text-rose-600 tabular-nums">
                          -{formatCents(trialResult.totalFeeCents)}
                        </strong>
                        <span className="ml-1 text-slate-400">
                          ({trialResult.totalFeeCents} 分)
                        </span>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-slate-600">
                        公式：{APPORTION_METHOD_META[trialMethod].formula}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-700 tabular-nums">
                      <CheckCircle2 className="size-3.5" />
                      Σ分摊 = {formatCents(trialResult.sumSharesCents)}（零尾差）
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                          <th className="px-3 py-2 text-left">子SKU编码 / 名称</th>
                          <th className="px-3 py-2 text-right">件数</th>
                          <th className="px-3 py-2 text-right">SKU应收额</th>
                          <th className="px-3 py-2 text-right">权重占比</th>
                          <th className="px-3 py-2 text-right">试算分摊费用(元)</th>
                          <th className="px-3 py-2 text-right">整数分(cents)</th>
                          <th className="px-3 py-2 text-left">尾差校验</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {trialResult.rows.map((r, idx) => (
                          <tr key={`${r.baseMaterialCode}-${idx}`}>
                            <td className="px-3 py-2">
                              <span className="font-mono font-medium text-slate-900">
                                {r.baseMaterialCode}
                              </span>
                              <span className="ml-2 text-slate-500">{r.materialName}</span>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{r.qty}</td>
                            <td className="px-3 py-2 text-right">
                              <AmountText cents={r.receivableCents} />
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                              {r.weightPercent}%
                            </td>
                            <td className="px-3 py-2 text-right">
                              <AmountText
                                cents={-Math.abs(r.apportionedCents)}
                                className="font-semibold"
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                              {r.apportionedCents} 分
                            </td>
                            <td className="px-3 py-2">
                              {r.isTailRow ? (
                                <StatusPill tone="special" size="sm">
                                  末行尾差兜底
                                </StatusPill>
                              ) : (
                                <span className="text-[11px] text-slate-400">向下取整</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <ProTable
            tableId="finance-fee-split-results"
            data={flattenedFeeRows}
            columns={feeResultColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索应收单号、销售订单号或基础物料SKU..."
            csvFileName="强盛OMS_SKU费用分摊明细台账"
          />
        </TabsContent>
      </Tabs>

      {/* 新增/编辑收支分类弹窗 */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingCat ? '编辑收支分类' : '新建收支分类字典'}</DialogTitle>
            <DialogDescription>
              维护平台资金流水与总账会计科目的标准映射关系。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FinanceFormField label="分类编码" required>
                <Input
                  inputSize="sm"
                  mono
                  value={catForm.code}
                  onChange={(e) => setCatForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="如 EXP_LIVE_FEE"
                />
              </FinanceFormField>
              <FinanceFormField label="收支分类名称" required>
                <Input
                  inputSize="sm"
                  value={catForm.name}
                  onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 直播间流量投流扣费"
                />
              </FinanceFormField>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FinanceFormField label="收支方向" required>
                <Select
                  value={catForm.direction}
                  onValueChange={(v) =>
                    setCatForm((p) => ({ ...p, direction: v as 'INCOME' | 'EXPENSE' }))
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INCOME">收入项 (INCOME)</SelectItem>
                    <SelectItem value="EXPENSE">支出/扣费 (EXPENSE)</SelectItem>
                  </SelectContent>
                </Select>
              </FinanceFormField>
              <FinanceFormField label="映射平台流水费项" required>
                <Select
                  value={catForm.billCategory}
                  onValueChange={(v) =>
                    setCatForm((p) => ({ ...p, billCategory: v as StatementBillCategory }))
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      Object.keys(STATEMENT_CATEGORY_META) as StatementBillCategory[]
                    ).map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {STATEMENT_CATEGORY_META[cat].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FinanceFormField>
              <FinanceFormField label="会计科目编码" required>
                <Input
                  inputSize="sm"
                  mono
                  value={catForm.accountingSubjectCode}
                  onChange={(e) =>
                    setCatForm((p) => ({ ...p, accountingSubjectCode: e.target.value }))
                  }
                  placeholder="如 6601.05"
                />
              </FinanceFormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCatDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveCategory}>
              保存分类
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑费用拆分规则弹窗 */}
      <Dialog open={ruleDialogOpen} onOpenChange={setRuleDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingRuleId ? '编辑平台费用拆分规则' : '新建平台费用拆分规则'}</DialogTitle>
            <DialogDescription>
              保存后通过 FINANCE_SAVE_FEE_RULE 即刻生效于多平台账单导入与SKU整数分摊。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FinanceFormField label="规则编码" required>
                <Input
                  inputSize="sm"
                  mono
                  value={ruleForm.code}
                  onChange={(e) => setRuleForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FinanceFormField>
              <FinanceFormField label="适用店铺" required>
                <Select
                  value={ruleForm.shopId}
                  onValueChange={(v) => setRuleForm((p) => ({ ...p, shopId: v }))}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">全渠道通用 (ALL)</SelectItem>
                    {omsState.master.shops.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FinanceFormField>
            </div>

            <FinanceFormField label="规则名称" required>
              <Input
                inputSize="sm"
                value={ruleForm.name}
                onChange={(e) => setRuleForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="如 天猫3C类目技术服务费按SKU应收占比分摊"
              />
            </FinanceFormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FinanceFormField label="费用类型" required>
                <Select
                  value={ruleForm.feeType}
                  onValueChange={(v) =>
                    setRuleForm((p) => ({ ...p, feeType: v as FeeSplitRule['feeType'] }))
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FEE_RULE_TYPE_META) as FeeSplitRule['feeType'][]).map((ft) => (
                      <SelectItem key={ft} value={ft}>
                        {FEE_RULE_TYPE_META[ft].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FinanceFormField>

              <FinanceFormField label="协议扣点 (%)" hint="留空则按实际账单额">
                <Input
                  inputSize="sm"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={ruleForm.expectedRatePercent}
                  onChange={(e) =>
                    setRuleForm((p) => ({ ...p, expectedRatePercent: e.target.value }))
                  }
                  placeholder="如 2.50"
                  className="text-right font-mono tabular-nums"
                />
              </FinanceFormField>

              <FinanceFormField label="SKU分摊方式" required>
                <Select
                  value={ruleForm.apportionMethod}
                  onValueChange={(v) =>
                    setRuleForm((p) => ({
                      ...p,
                      apportionMethod: v as FeeSplitRule['apportionMethod'],
                    }))
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BY_SKU_RECEIVABLE_RATIO">按SKU应收额占比</SelectItem>
                    <SelectItem value="BY_QTY_RATIO">按商品件数占比</SelectItem>
                  </SelectContent>
                </Select>
              </FinanceFormField>
            </div>

            <FinanceFormField
              label="平台账单摘要匹配关键字（逗号分隔）"
              required
              hint="导入原始账单时按关键字自动归类拆解对应费用项"
            >
              <Input
                inputSize="sm"
                value={ruleForm.matchKeywordsText}
                onChange={(e) =>
                  setRuleForm((p) => ({ ...p, matchKeywordsText: e.target.value }))
                }
                placeholder="天猫佣金, 技术服务费"
              />
            </FinanceFormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRuleDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveRule}>
              保存费用拆分规则
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 规则详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedRule)}
        onOpenChange={(open) => {
          if (!open) setInspectedRuleId(null);
        }}
        size="md"
        title="费用拆分规则详情"
        docNo={inspectedRule?.code}
        status={
          inspectedRule && (
            <StatusPill tone={inspectedRule.enabled ? 'success' : 'neutral'} dot size="sm">
              {inspectedRule.enabled ? '启用中' : '已停用'}
            </StatusPill>
          )
        }
      >
        {inspectedRule && (
          <div className="space-y-4">
            <FinanceSection title="规则配置与公式参数">
              <FinanceKvGrid
                cols={2}
                items={[
                  { label: '规则编码', value: inspectedRule.code, mono: true },
                  { label: '规则名称', value: inspectedRule.name },
                  {
                    label: '适用店铺',
                    value:
                      inspectedRule.shopId === 'ALL'
                        ? '全渠道通用'
                        : shopMap.get(inspectedRule.shopId)?.name ?? inspectedRule.shopId,
                  },
                  {
                    label: '费用类型',
                    value: FEE_RULE_TYPE_META[inspectedRule.feeType].label,
                  },
                  {
                    label: '协议扣点',
                    value:
                      inspectedRule.expectedRateBP !== undefined
                        ? formatBasisPoints(inspectedRule.expectedRateBP)
                        : '按账单实际扣费',
                    mono: true,
                  },
                  {
                    label: 'SKU分摊方式',
                    value: APPORTION_METHOD_META[inspectedRule.apportionMethod].label,
                  },
                  {
                    label: '计算公式',
                    value: APPORTION_METHOD_META[inspectedRule.apportionMethod].formula,
                  },
                  { label: '最近更新', value: formatDateTime(inspectedRule.updatedAt), mono: true },
                ]}
              />
            </FinanceSection>

            <FinanceSection title="平台流水摘要匹配关键字">
              <div className="flex flex-wrap gap-1.5">
                {inspectedRule.matchKeywords.map((kw) => (
                  <StatusPill key={kw} tone="info" size="sm">
                    {kw}
                  </StatusPill>
                ))}
              </div>
            </FinanceSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
