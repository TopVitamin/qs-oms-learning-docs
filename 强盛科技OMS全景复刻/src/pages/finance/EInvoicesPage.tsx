import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  FileMinus2,
  Save,
  Sliders,
} from 'lucide-react';
import { apportionCentsByWeights } from '@/engine/helpers';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type BulkActionItem,
  type FilterFieldConfig,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatBasisPoints, formatCents, formatDateTime } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { EInvoiceRecord, EInvoiceStatus } from '@/types';
import { EInvoicePreviewCard } from './EInvoicePreviewCard';
import {
  AmountText,
  centsToYuanText,
  EINVOICE_STATUS_META,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  notifyFinanceResult,
  PUSH_STATUS_META,
  pushFinanceToast,
  SELLER_COMPANY_CONFIG,
  updateFinanceSlice,
  yuanTextToCents,
} from './financeUtils';

type InvoiceMainTab = 'queue' | 'ledger' | 'red-confirm' | 'tax-config';

interface AuditQueueRow {
  rowId: string;
  source: 'EXISTING_DRAFT' | 'UNINVOICED_ORDER';
  existingInvoice?: EInvoiceRecord;
  orderId: string;
  orderNo: string;
  shopId: string;
  invoiceCategory: 'ORDINARY_E' | 'SPECIAL_E';
  buyerTitle: string;
  buyerTaxNo?: string;
  totalAmountCents: number;
  taxRateBP: number;
  queueStatus: 'PENDING_ISSUE' | 'ISSUE_FAILED' | 'ELIGIBLE_ORDER';
  failReason?: string;
  createdAt: string;
}

export default function EInvoicesPage() {
  const navigate = useNavigate();
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [mainTab, setMainTab] = useState<InvoiceMainTab>('ledger');
  const [ledgerStatusTab, setLedgerStatusTab] = useState('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerFilters, setLedgerFilters] = useState<Record<string, unknown>>({});

  // 820px 仿真实数电发票票面预览抽屉
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'preview' | 'tax-detail' | 'logs'>('preview');

  // 异常税号修改并重试开票弹窗（及手工开蓝票复用）
  const [retryRow, setRetryRow] = useState<AuditQueueRow | null>(null);
  const [retryTitle, setRetryTitle] = useState('');
  const [retryTaxNo, setRetryTaxNo] = useState('');
  const [retryCategory, setRetryCategory] = useState<'ORDINARY_E' | 'SPECIAL_E'>('ORDINARY_E');

  // 全额 / 部分红冲弹窗
  const [redTarget, setRedTarget] = useState<EInvoiceRecord | null>(null);
  const [redMode, setRedMode] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [partialRedYuan, setPartialRedYuan] = useState('');
  const [redReason, setRedReason] = useState('售后退货/购方抬头更正发起数电红冲');

  // Tab4 延迟开票天数配置
  const [delayDaysInput, setDelayDaysInput] = useState<string>(
    String(omsState.ops.settings.invoiceAutoIssueDelayDays),
  );

  const shopMap = useMemo(
    () => new Map(omsState.master.shops.map((s) => [s.id, s])),
    [omsState.master.shops],
  );

  const invoices = omsState.finance.invoices;

  // Tab 1 开票审核队列：汇聚 PENDING_ISSUE / ISSUE_FAILED 草稿 + 尚未开蓝票的已发/完成订单
  const auditQueueRows = useMemo<AuditQueueRow[]>(() => {
    const list: AuditQueueRow[] = [];
    const ordersWithActiveOrDraftInvoice = new Set<string>();

    for (const inv of invoices) {
      if (
        inv.invoiceType === 'BLUE' &&
        (inv.status === 'ISSUED_BLUE' ||
          inv.status === 'ISSUING' ||
          inv.status === 'RED_PENDING')
      ) {
        ordersWithActiveOrDraftInvoice.add(inv.orderId);
      }
      if (inv.status === 'PENDING_ISSUE' || inv.status === 'ISSUE_FAILED') {
        ordersWithActiveOrDraftInvoice.add(inv.orderId);
        list.push({
          rowId: `draft-${inv.id}`,
          source: 'EXISTING_DRAFT',
          existingInvoice: inv,
          orderId: inv.orderId,
          orderNo: inv.orderNo,
          shopId: inv.shopId,
          invoiceCategory: inv.invoiceCategory,
          buyerTitle: inv.buyerTitle,
          buyerTaxNo: inv.buyerTaxNo,
          totalAmountCents: inv.totalAmountCents,
          taxRateBP: inv.taxRateBP,
          queueStatus: inv.status,
          failReason: inv.failReason,
          createdAt: inv.createdAt,
        });
      }
    }

    for (const ord of omsState.orders.salesOrders) {
      if (!['SHIPPED', 'COMPLETED'].includes(ord.status)) continue;
      if (ord.paidAmountCents <= 0) continue;
      if (ordersWithActiveOrDraftInvoice.has(ord.id)) continue;
      const hasVirtualOnly = ord.items.every((i) => i.materialType === 'VIRTUAL_CARD');
      list.push({
        rowId: `ord-${ord.id}`,
        source: 'UNINVOICED_ORDER',
        orderId: ord.id,
        orderNo: ord.orderNo,
        shopId: ord.shopId,
        invoiceCategory: 'ORDINARY_E',
        buyerTitle: `个人（${ord.buyerName}）`,
        totalAmountCents: ord.paidAmountCents,
        taxRateBP: hasVirtualOnly ? 600 : 1300,
        queueStatus: 'ELIGIBLE_ORDER',
        createdAt: ord.paidAt ?? ord.createdAt,
      });
    }

    return list;
  }, [invoices, omsState.orders.salesOrders]);

  // Tab 2 台账状态Tab
  const ledgerStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部发票', count: invoices.length },
      {
        key: 'ISSUED_BLUE',
        label: '有效蓝票',
        count: invoices.filter((i) => i.status === 'ISSUED_BLUE').length,
        tone: 'success',
      },
      {
        key: 'RED_ISSUED',
        label: '数电红票',
        count: invoices.filter((i) => i.status === 'RED_ISSUED').length,
        tone: 'danger',
      },
      {
        key: 'REVERSED_BY_RED',
        label: '已红冲蓝票',
        count: invoices.filter((i) => i.status === 'REVERSED_BY_RED').length,
        tone: 'neutral',
      },
      {
        key: 'RED_PENDING',
        label: '待红冲',
        count: invoices.filter((i) => i.status === 'RED_PENDING').length,
        tone: 'warning',
      },
      {
        key: 'ISSUE_FAILED',
        label: '开票异常',
        count: invoices.filter((i) => i.status === 'ISSUE_FAILED').length,
        tone: 'danger',
      },
      {
        key: 'PENDING_ISSUE',
        label: '待开蓝票',
        count: invoices.filter((i) => i.status === 'PENDING_ISSUE').length,
        tone: 'info',
      },
    ],
    [invoices],
  );

  const ledgerFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'invoiceType',
        label: '蓝/红字',
        type: 'select',
        options: [
          { value: 'BLUE', label: '蓝字正数票' },
          { value: 'RED', label: '红字负数票' },
        ],
      },
      {
        key: 'invoiceCategory',
        label: '发票种类',
        type: 'select',
        options: [
          { value: 'ORDINARY_E', label: '数电普通发票' },
          { value: 'SPECIAL_E', label: '数电增值税专票' },
        ],
      },
      {
        key: 'platformPushStatus',
        label: '平台回传态',
        type: 'select',
        options: [
          { value: 'PUSHED', label: '已回传平台' },
          { value: 'NOT_PUSHED', label: '未回传' },
          { value: 'FAILED', label: '回传失败' },
        ],
      },
    ],
    [],
  );

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (ledgerStatusTab !== 'ALL' && inv.status !== ledgerStatusTab) return false;
      if (ledgerFilters.invoiceType && inv.invoiceType !== ledgerFilters.invoiceType) return false;
      if (ledgerFilters.invoiceCategory && inv.invoiceCategory !== ledgerFilters.invoiceCategory) {
        return false;
      }
      if (
        ledgerFilters.platformPushStatus &&
        inv.platformPushStatus !== ledgerFilters.platformPushStatus
      ) {
        return false;
      }
      if (q) {
        const text = [
          inv.docNo,
          inv.invoiceNo,
          inv.orderNo,
          inv.buyerTitle,
          inv.buyerTaxNo ?? '',
          inv.sellerName,
        ]
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [invoices, ledgerFilters, ledgerSearch, ledgerStatusTab]);

  // Tab 3 红字确认单（待红冲蓝票 + 已开数电红票）
  const redConfirmInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => i.status === 'RED_PENDING' || i.invoiceType === 'RED',
      ),
    [invoices],
  );

  // ==================== 核心业务动作 ====================

  /** 单笔开具蓝票（调用 FINANCE_ISSUE_BLUE_INVOICE，成功后清理原草稿/失败记录防重行） */
  const issueBlueForQueueRow = (
    row: AuditQueueRow,
    override?: {
      buyerTitle?: string;
      buyerTaxNo?: string;
      invoiceCategory?: 'ORDINARY_E' | 'SPECIAL_E';
    },
  ) => {
    const category = override?.invoiceCategory ?? row.invoiceCategory;
    const taxNo = (override?.buyerTaxNo ?? row.buyerTaxNo)?.trim();
    if (category === 'SPECIAL_E' && (!taxNo || !/^[0-9A-HJ-NPQRTUWXY]{15,20}$/i.test(taxNo))) {
      pushFinanceToast(
        'error',
        '专票购方税号校验失败',
        '增值税专用发票需填写15~20位合法统一社会信用代码/纳税人识别号（如 91510100MA6988102X）。',
      );
      return false;
    }

    const res = store.dispatch<EInvoiceRecord>({
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: row.orderId,
      buyerTitle: override?.buyerTitle ?? row.buyerTitle,
      buyerTaxNo: taxNo || undefined,
      invoiceCategory: category,
      operator: '沈佳宜',
    });

    notifyFinanceResult(res, `数电蓝票已开具并回传平台`);

    if (res.ok && row.existingInvoice) {
      const oldId = row.existingInvoice.id;
      updateFinanceSlice((prev) => ({
        ...prev,
        invoices: prev.invoices.filter((i) => i.id !== oldId),
      }));
    }
    if (res.ok && res.data) {
      setPreviewInvoiceId(res.data.id);
      setDrawerTab('preview');
    }
    return res.ok;
  };

  /** 批量开具数电蓝票（内置防重开与失败税号跳过校验） */
  const handleBatchIssueBlue = (rows: AuditQueueRow[]) => {
    let okCount = 0;
    let failCount = 0;
    const removedDraftIds = new Set<string>();

    for (const row of rows) {
      if (
        row.invoiceCategory === 'SPECIAL_E' &&
        (!row.buyerTaxNo || !/^[0-9A-HJ-NPQRTUWXY]{15,20}$/i.test(row.buyerTaxNo))
      ) {
        failCount += 1;
        continue;
      }
      const res = store.dispatch<EInvoiceRecord>({
        type: 'FINANCE_ISSUE_BLUE_INVOICE',
        orderId: row.orderId,
        buyerTitle: row.buyerTitle,
        buyerTaxNo: row.buyerTaxNo,
        invoiceCategory: row.invoiceCategory,
        operator: '沈佳宜',
      });
      if (res.ok) {
        okCount += 1;
        if (row.existingInvoice) removedDraftIds.add(row.existingInvoice.id);
      } else {
        failCount += 1;
      }
    }

    if (removedDraftIds.size > 0) {
      updateFinanceSlice((prev) => ({
        ...prev,
        invoices: prev.invoices.filter((i) => !removedDraftIds.has(i.id)),
      }));
    }

    pushFinanceToast(
      failCount === 0 ? 'success' : okCount > 0 ? 'warning' : 'error',
      `批量开票执行完毕：成功 ${okCount} 张，拦截 ${failCount} 张`,
      failCount > 0
        ? '存在税号格式异常或已开蓝票防重开拦截的单据，请点击「修改税号重试」逐笔修复。'
        : '所有已开蓝票均已生成20位数电票号并同步回传平台。',
    );
  };

  const openRetryModal = (row: AuditQueueRow) => {
    setRetryRow(row);
    setRetryTitle(row.buyerTitle);
    setRetryTaxNo(
      row.queueStatus === 'ISSUE_FAILED' && row.buyerTaxNo?.includes('INVALID')
        ? '91510100MA6988102X'
        : row.buyerTaxNo ?? '',
    );
    setRetryCategory(row.invoiceCategory);
  };

  const handleConfirmRetryIssue = () => {
    if (!retryRow) return;
    const ok = issueBlueForQueueRow(retryRow, {
      buyerTitle: retryTitle.trim() || retryRow.buyerTitle,
      buyerTaxNo: retryTaxNo.trim() || undefined,
      invoiceCategory: retryCategory,
    });
    if (ok) {
      setRetryRow(null);
    }
  };

  /** 打开全额 / 部分红冲弹窗 */
  const openRedDialog = (blueInv: EInvoiceRecord) => {
    setRedTarget(blueInv);
    setRedMode('FULL');
    const existingRedSum = invoices
      .filter((i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === blueInv.id)
      .reduce((s, i) => s + Math.abs(i.totalAmountCents), 0);
    const remainCents = Math.max(0, blueInv.totalAmountCents - existingRedSum);
    setPartialRedYuan(centsToYuanText(Math.round(remainCents / 2)));
    setRedReason(
      blueInv.status === 'RED_PENDING'
        ? '确认红字信息表：售后退货全额冲红'
        : '售后退货退款/开票抬头更正发起数电红冲',
    );
  };

  const handleConfirmRedReverse = () => {
    if (!redTarget) return;

    // 计算历史累计已部分红冲金额
    const existingRedAbsCents = invoices
      .filter((i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === redTarget.id)
      .reduce((s, i) => s + Math.abs(i.totalAmountCents), 0);
    const remainReversibleCents = Math.max(0, redTarget.totalAmountCents - existingRedAbsCents);

    if (redMode === 'FULL') {
      if (remainReversibleCents <= 0) {
        pushFinanceToast(
          'error',
          '无剩余可红冲余额',
          `原蓝票 ${redTarget.docNo} 已累计冲红 100%，不可再次红冲。`,
        );
        return;
      }
      // 若原单处于 RED_PENDING（如 inv-08），先将状态归一化为 ISSUED_BLUE 再交由引擎按剩余可冲红余额闭环红冲
      if (redTarget.status === 'RED_PENDING') {
        updateFinanceSlice((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) =>
            i.id === redTarget.id ? { ...i, status: 'ISSUED_BLUE' as EInvoiceStatus } : i,
          ),
        }));
      }
      const res = store.dispatch<EInvoiceRecord>({
        type: 'FINANCE_ISSUE_RED_INVOICE',
        blueInvoiceId: redTarget.id,
        reason: redReason.trim() || '财务手工发起剩余余额全额数电红冲',
        operator: '沈佳宜',
      });
      notifyFinanceResult(res, '数电红字发票已按剩余可冲红余额开具');
      if (res.ok && res.data) {
        setRedTarget(null);
        setPreviewInvoiceId(res.data.id);
        setDrawerTab('preview');
      }
      return;
    }

    // 部分红冲模式：严控 <= 剩余可红冲含税金额，精确反算不含税与税额（零尾差）
    const partialCents = yuanTextToCents(partialRedYuan);
    if (partialCents <= 0) {
      pushFinanceToast('error', '部分红冲金额必须大于 ¥0.00');
      return;
    }
    if (partialCents > remainReversibleCents) {
      pushFinanceToast(
        'error',
        '部分红冲金额超限',
        `当前原蓝票剩余可红冲余额为 ${formatCents(remainReversibleCents)}，禁止超额红冲。`,
      );
      return;
    }

    const defaultRateBP =
      typeof redTarget.taxRateBP === 'number' && Number.isFinite(redTarget.taxRateBP) && redTarget.taxRateBP >= 0
        ? redTarget.taxRateBP
        : 1300;
    const ts = new Date().toISOString();
    const stamp = ts.slice(0, 10).replace(/-/g, '');
    const seq = (omsState.meta.sequenceCounters.INV ?? 20) + 1;
    const redDocNo = `INV-${stamp}-${String(seq).padStart(4, '0')}`;
    const redInvoiceNo = `264403${stamp.slice(2)}${String(100000 + invoices.length + seq).padStart(8, '0')}`;
    const redId = `inv-red-part-${Date.now()}`;
    const willBeFullyReversed = existingRedAbsCents + partialCents >= redTarget.totalAmountCents;

    // 使用最大余数法整数分摊部分红冲金额，确保每行同向非负、合计精确零尾差且保留各行税率
    const sourceItems = redTarget.items.length > 0 ? redTarget.items : [];
    const weights = sourceItems.map((it) =>
      Math.max(1, Math.abs(it.amountExclTaxCents + it.taxAmountCents)),
    );
    const apportionedGross =
      sourceItems.length > 0 ? apportionCentsByWeights(partialCents, weights) : [];
    const apportionedLines =
      sourceItems.length > 0
        ? sourceItems
            .map((it, idx) => {
              const lineGross = apportionedGross[idx] ?? 0;
              if (lineGross <= 0) return null;
              const lineRateBP =
                typeof it.taxRateBP === 'number' &&
                Number.isFinite(it.taxRateBP) &&
                it.taxRateBP >= 0
                  ? it.taxRateBP
                  : defaultRateBP;
              const lineExcl = Math.round((lineGross * 10000) / (10000 + lineRateBP));
              const lineTax = lineGross - lineExcl;
              return {
                baseMaterialCode: it.baseMaterialCode,
                itemName: `${it.itemName}（部分红冲折让）`,
                taxCategoryCode: it.taxCategoryCode,
                qty: -Math.max(1, Math.abs(it.qty)),
                taxRateBP: lineRateBP,
                amountExclTaxCents: -lineExcl,
                taxAmountCents: -lineTax,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
        : (() => {
            const exclAbs = Math.round((partialCents * 10000) / (10000 + defaultRateBP));
            const taxAbs = partialCents - exclAbs;
            return [
              {
                baseMaterialCode: 'QS-PARTIAL-RED',
                itemName: '原蓝票商品（部分红冲折让）',
                taxCategoryCode: '1090511010000000000',
                qty: -1,
                taxRateBP: defaultRateBP,
                amountExclTaxCents: -exclAbs,
                taxAmountCents: -taxAbs,
              },
            ];
          })();

    const totalExclNeg = apportionedLines.reduce((s, l) => s + l.amountExclTaxCents, 0);
    const totalTaxNeg = apportionedLines.reduce((s, l) => s + l.taxAmountCents, 0);
    const partialRedRecord: EInvoiceRecord = {
      id: redId,
      docNo: redDocNo,
      invoiceNo: redInvoiceNo,
      orderId: redTarget.orderId,
      orderNo: redTarget.orderNo,
      shopId: redTarget.shopId,
      invoiceCategory: redTarget.invoiceCategory,
      invoiceType: 'RED',
      relatedBlueInvoiceId: redTarget.id,
      buyerTitle: redTarget.buyerTitle,
      buyerTaxNo: redTarget.buyerTaxNo,
      sellerName: redTarget.sellerName,
      sellerTaxNo: redTarget.sellerTaxNo,
      taxRateBP: defaultRateBP,
      amountExclTaxCents: totalExclNeg,
      taxAmountCents: totalTaxNeg,
      totalAmountCents: -partialCents,
      items: apportionedLines,
      status: 'RED_ISSUED',
      platformPushStatus: 'PUSHED',
      issuedAt: ts,
      createdAt: ts,
    };

    const refDoc = {
      docType: 'EINVOICE' as const,
      docId: redId,
      docNo: redDocNo,
      label: '部分数电红票',
      statusText: 'RED_ISSUED',
    };

    updateFinanceSlice(
      (prev) => ({
        ...prev,
        invoices: [
          partialRedRecord,
          ...prev.invoices.map((i) =>
            i.id === redTarget.id && willBeFullyReversed
              ? { ...i, status: 'REVERSED_BY_RED' as EInvoiceStatus }
              : i,
          ),
        ],
      }),
      {
        bumpSequenceKey: 'INV',
        audit: {
          action: 'FINANCE_ISSUE_PARTIAL_RED_INVOICE',
          summary: `对蓝票 ${redTarget.docNo} 发起部分红冲生成 ${redDocNo}（红字金额 ${formatCents(-partialCents)}，原因：${redReason.trim() || '部分退货折让'}）`,
          refDoc,
        },
        apiLog: {
          channelGroup: 'EINVOICE',
          direction: 'OUTBOUND',
          interfaceName: 'EINVOICE_RED_REVERSE',
          refDocNo: redDocNo,
          refDoc,
          status: 'SUCCESS',
          payloadSummary: `对蓝票 ${redTarget.invoiceNo} 开具部分红字数电票 ${redInvoiceNo}（${formatCents(-partialCents)}）`,
        },
        journeyEvent: {
          orderId: redTarget.orderId,
          stage: 'FINANCE_RECONCILE',
          title: `已开具部分数电红票 ${redDocNo}`,
          detail: `对蓝票 ${redTarget.docNo} 部分红冲 ${formatCents(-partialCents)}（${redReason.trim() || '部分退货折让'}）`,
          status: 'WARNING',
          linkedDocs: [refDoc],
          operator: '沈佳宜',
        },
      },
    );

    pushFinanceToast(
      'success',
      `部分数电红票 ${redDocNo} 已开具`,
      `红字冲销金额 ${formatCents(-partialCents)}（不含税 ${formatCents(totalExclNeg)} + 税额 ${formatCents(totalTaxNeg)}）`,
      refDoc,
    );
    setRedTarget(null);
    setPreviewInvoiceId(redId);
    setDrawerTab('preview');
  };

  const handleSaveDelayDays = () => {
    const days = Math.max(0, Math.min(30, Number.parseInt(delayDaysInput, 10) || 0));
    const res = store.dispatch({
      type: 'SETTINGS_UPDATE',
      patch: { invoiceAutoIssueDelayDays: days },
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, `延迟开票天数已更新为签收后 ${days} 天`);
  };

  // ==================== 表格列定义 ====================

  const queueColumns = useMemo<ColumnDef<AuditQueueRow>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联销售订单',
        size: 164,
        meta: { mono: true, headerLabel: '关联销售订单' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.orderNo}
              docType="SALES_ORDER"
              docId={row.original.orderId}
            />
            {row.original.existingInvoice && (
              <div className="font-mono text-[11.5px] text-slate-400">
                草稿 {row.original.existingInvoice.docNo}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'shopId',
        accessorKey: 'shopId',
        header: '店铺',
        size: 152,
        meta: { headerLabel: '店铺' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">
            {shopMap.get(row.original.shopId)?.name ?? row.original.shopId}
          </span>
        ),
      },
      {
        id: 'invoiceCategory',
        accessorKey: 'invoiceCategory',
        header: '票种',
        size: 108,
        meta: { headerLabel: '票种' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.invoiceCategory === 'SPECIAL_E' ? 'special' : 'info'}
            size="sm"
          >
            {row.original.invoiceCategory === 'SPECIAL_E' ? '数电专票' : '数电普票'}
          </StatusPill>
        ),
      },
      {
        id: 'buyerTitle',
        accessorKey: 'buyerTitle',
        header: '购方抬头 / 税号',
        size: 215,
        meta: { headerLabel: '购方抬头' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-900">
              {row.original.buyerTitle}
            </div>
            <div
              className={cn(
                'truncate font-mono text-[11px]',
                row.original.queueStatus === 'ISSUE_FAILED'
                  ? 'font-semibold text-rose-600'
                  : 'text-slate-400',
              )}
            >
              {row.original.buyerTaxNo ?? '个人免填税号'}
            </div>
          </div>
        ),
      },
      {
        id: 'totalAmountCents',
        accessorKey: 'totalAmountCents',
        header: '拟开票含税额',
        size: 120,
        meta: { numeric: true, align: 'right', headerLabel: '拟开票含税额' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <AmountText cents={row.original.totalAmountCents} className="font-semibold" />
        ),
      },
      {
        id: 'taxRateBP',
        accessorKey: 'taxRateBP',
        header: '税率',
        size: 74,
        meta: { numeric: true, align: 'right', headerLabel: '税率' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {formatBasisPoints(row.original.taxRateBP, 0)}
          </span>
        ),
      },
      {
        id: 'queueStatus',
        accessorKey: 'queueStatus',
        header: '队列状态 / 异常说明',
        size: 210,
        meta: { headerLabel: '队列状态' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => {
          const st = row.original.queueStatus;
          return (
            <div className="space-y-0.5">
              <StatusPill
                tone={st === 'ISSUE_FAILED' ? 'danger' : st === 'PENDING_ISSUE' ? 'info' : 'warning'}
                size="sm"
                dot
              >
                {st === 'ISSUE_FAILED'
                  ? '税号校验失败'
                  : st === 'PENDING_ISSUE'
                    ? '待审待开票'
                    : '已发未开蓝票'}
              </StatusPill>
              {row.original.failReason && (
                <div className="text-[11px] text-rose-600 line-clamp-1" title={row.original.failReason}>
                  {row.original.failReason}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 196,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<AuditQueueRow>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'issue-blue',
                label: '开具蓝票',
                tone: 'primary',
                hidden: row.original.queueStatus === 'ISSUE_FAILED',
                onClick: () => issueBlueForQueueRow(row.original),
              },
              {
                key: 'retry',
                label: row.original.queueStatus === 'ISSUE_FAILED' ? '改税号重试' : '核对抬头',
                tone: row.original.queueStatus === 'ISSUE_FAILED' ? 'primary' : 'secondary',
                onClick: () => openRetryModal(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [shopMap],
  );

  const queueBulkActions = useMemo<BulkActionItem<AuditQueueRow>[]>(
    () => [
      {
        key: 'batch-issue-blue',
        label: '批量开具数电蓝票（防重开校验）',
        variant: 'primary',
        icon: <FileCheck2 className="size-3.5" />,
        onClick: (rows, clear) => {
          handleBatchIssueBlue(rows);
          clear();
        },
      },
    ],
    [],
  );

  const ledgerColumns = useMemo<ColumnDef<EInvoiceRecord>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '内部单号 / 20位票号',
        size: 192,
        meta: { mono: true, headerLabel: '数电发票号' } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setPreviewInvoiceId(row.original.id);
                setDrawerTab('preview');
              }}
              className="font-mono text-xs font-semibold tabular-nums text-[#1664FF] hover:underline"
            >
              {row.original.docNo}
            </button>
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {row.original.invoiceNo}
            </div>
          </div>
        ),
      },
      {
        id: 'invoiceType',
        accessorKey: 'invoiceType',
        header: '票种 / 蓝红字',
        size: 136,
        meta: {
          headerLabel: '票种/蓝红字',
          csvFormatter: (r) =>
            `${r.invoiceType === 'RED' ? '红字' : '蓝字'}-${r.invoiceCategory === 'SPECIAL_E' ? '专票' : '普票'}`,
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <StatusPill tone={row.original.invoiceType === 'RED' ? 'danger' : 'info'} size="sm" dot>
              {row.original.invoiceType === 'RED' ? '红票' : '蓝票'}
            </StatusPill>
            <StatusPill
              tone={row.original.invoiceCategory === 'SPECIAL_E' ? 'special' : 'neutral'}
              size="sm"
            >
              {row.original.invoiceCategory === 'SPECIAL_E' ? '专票' : '普票'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联订单',
        size: 158,
        meta: { mono: true, headerLabel: '关联订单' } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.orderNo}
            docType="SALES_ORDER"
            docId={row.original.orderId}
          />
        ),
      },
      {
        id: 'buyerTitle',
        accessorKey: 'buyerTitle',
        header: '购方抬头 / 税号',
        size: 196,
        meta: { headerLabel: '购方抬头' } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-900">
              {row.original.buyerTitle}
            </div>
            <div className="truncate font-mono text-[11px] text-slate-400">
              {row.original.buyerTaxNo ?? '个人抬头'}
            </div>
          </div>
        ),
      },
      {
        id: 'taxRateBP',
        accessorKey: 'taxRateBP',
        header: '税率',
        size: 74,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '税率',
          csvFormatter: (r) => formatBasisPoints(r.taxRateBP, 0),
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700">
            {formatBasisPoints(row.original.taxRateBP, 0)}
          </span>
        ),
      },
      {
        id: 'amountExclTaxCents',
        accessorKey: 'amountExclTaxCents',
        header: '不含税额',
        size: 112,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '不含税额',
          csvFormatter: (r) => (r.amountExclTaxCents / 100).toFixed(2),
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => <AmountText cents={row.original.amountExclTaxCents} />,
      },
      {
        id: 'taxAmountCents',
        accessorKey: 'taxAmountCents',
        header: '税额',
        size: 98,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '税额',
          csvFormatter: (r) => (r.taxAmountCents / 100).toFixed(2),
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => <AmountText cents={row.original.taxAmountCents} />,
      },
      {
        id: 'totalAmountCents',
        accessorKey: 'totalAmountCents',
        header: '价税合计',
        size: 118,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '价税合计',
          csvFormatter: (r) => (r.totalAmountCents / 100).toFixed(2),
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => (
          <AmountText cents={row.original.totalAmountCents} className="font-semibold" />
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '开票态 / 回传态',
        size: 152,
        meta: {
          headerLabel: '发票状态',
          csvFormatter: (r) =>
            `${EINVOICE_STATUS_META[r.status].label}/${PUSH_STATUS_META[r.platformPushStatus].label}`,
        } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => {
          const stMeta = EINVOICE_STATUS_META[row.original.status];
          const pMeta = PUSH_STATUS_META[row.original.platformPushStatus];
          return (
            <div className="space-y-0.5">
              <StatusPill tone={stMeta.tone} size="sm" dot>
                {stMeta.label}
              </StatusPill>
              <div className="text-[11.5px] text-slate-400">{pMeta.label}</div>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 176,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<EInvoiceRecord>,
        cell: ({ row }) => {
          const inv = row.original;
          const canRed =
            inv.invoiceType === 'BLUE' &&
            (inv.status === 'ISSUED_BLUE' || inv.status === 'RED_PENDING');
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'retry-failed',
                  label: '改税重试',
                  tone: 'primary',
                  hidden: inv.status !== 'ISSUE_FAILED',
                  onClick: () =>
                    openRetryModal({
                      rowId: `draft-${inv.id}`,
                      source: 'EXISTING_DRAFT',
                      existingInvoice: inv,
                      orderId: inv.orderId,
                      orderNo: inv.orderNo,
                      shopId: inv.shopId,
                      invoiceCategory: inv.invoiceCategory,
                      buyerTitle: inv.buyerTitle,
                      buyerTaxNo: inv.buyerTaxNo,
                      totalAmountCents: inv.totalAmountCents,
                      taxRateBP: inv.taxRateBP,
                      queueStatus: 'ISSUE_FAILED',
                      failReason: inv.failReason,
                      createdAt: inv.createdAt,
                    }),
                },
                {
                  key: 'preview',
                  label: '票面预览',
                  onClick: () => {
                    setPreviewInvoiceId(inv.id);
                    setDrawerTab('preview');
                  },
                },
                {
                  key: 'red',
                  label: '红冲',
                  tone: 'danger',
                  hidden: !canRed,
                  onClick: () => openRedDialog(inv),
                },
              ]}
            />
          );
        },
      },
    ],
    [],
  );

  const previewInvoice = useMemo(
    () => invoices.find((i) => i.id === previewInvoiceId) ?? null,
    [invoices, previewInvoiceId],
  );

  const previewContext = useMemo(() => {
    if (!previewInvoice) return null;
    const relatedBlue = previewInvoice.relatedBlueInvoiceId
      ? invoices.find((i) => i.id === previewInvoice.relatedBlueInvoiceId)
      : undefined;
    const relatedReds = invoices.filter(
      (i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === previewInvoice.id,
    );
    const apiLogs = omsState.ops.apiLogs.filter(
      (l) =>
        l.channelGroup === 'EINVOICE' &&
        (l.refDocNo === previewInvoice.docNo ||
          l.payloadSummary.includes(previewInvoice.docNo) ||
          l.payloadSummary.includes(previewInvoice.invoiceNo)),
    );
    return { relatedBlue, relatedReds, apiLogs };
  }, [invoices, omsState.ops.apiLogs, previewInvoice]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="数电发票与红冲管理"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const firstIssued = invoices.find((i) => i.status === 'ISSUED_BLUE') ?? invoices[0];
                if (firstIssued) {
                  setPreviewInvoiceId(firstIssued.id);
                  setDrawerTab('preview');
                }
              }}
            >
              <Eye className="size-3.5" />
              预览数电票面样例
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (auditQueueRows.length > 0) {
                  setMainTab('queue');
                  handleBatchIssueBlue(
                    auditQueueRows.filter((r) => r.queueStatus !== 'ISSUE_FAILED'),
                  );
                } else {
                  pushFinanceToast('info', '当前暂无待批量开具的蓝票队列');
                }
              }}
            >
              <FileCheck2 className="size-3.5" />
              一键批开待开蓝票 ({auditQueueRows.filter((r) => r.queueStatus !== 'ISSUE_FAILED').length})
            </Button>
          </>
        }
      />

      {/* 4-Tab 税务管理工作台 */}
      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as InvoiceMainTab)}>
        <TabsList variant="underline">
          <TabsTrigger
            value="queue"
            badge={auditQueueRows.length}
            badgeTone={auditQueueRows.some((r) => r.queueStatus === 'ISSUE_FAILED') ? 'danger' : 'info'}
          >
            开票审核队列
          </TabsTrigger>
          <TabsTrigger value="ledger" badge={invoices.length}>
            数电发票台账 (INV-*)
          </TabsTrigger>
          <TabsTrigger
            value="red-confirm"
            badge={redConfirmInvoices.length}
            badgeTone={
              redConfirmInvoices.some((i) => i.status === 'RED_PENDING') ? 'warning' : 'neutral'
            }
          >
            红字确认单
          </TabsTrigger>
          <TabsTrigger value="tax-config" icon={<Building2 />}>
            税率与销方配置（深圳强盛科技）
          </TabsTrigger>
        </TabsList>

        {/* Tab 1：开票审核队列 */}
        <TabsContent value="queue">
          <ProTable
            tableId="finance-einvoice-audit-queue"
            data={auditQueueRows}
            columns={queueColumns}
            getRowId={(r) => r.rowId}
            searchPlaceholder="搜索订单号、购方抬头或纳税人识别号..."
            pinnedLeft={['orderNo']}
            pinnedRight={['actions']}
            enableRowSelection
            bulkActions={queueBulkActions}
            csvFileName="强盛OMS_待开票审核队列"
            emptyTitle="所有符合条件的订单均已开具数电蓝票"
            emptyDescription="可通过顶栏「业务演练模拟器」执行剧本②出库新订单，即可在此审核队列一键开具蓝票。"
          />
        </TabsContent>

        {/* Tab 2：数电发票台账 */}
        <TabsContent value="ledger">
          <ProTable
            tableId="finance-einvoice-ledger"
            data={filteredLedger}
            columns={ledgerColumns}
            getRowId={(r) => r.id}
            statusTabs={ledgerStatusTabs}
            activeStatusTab={ledgerStatusTab}
            onStatusTabChange={setLedgerStatusTab}
            searchPlaceholder="搜索单号(INV-*)、20位发票号、销售单号或购方抬头税号..."
            searchValue={ledgerSearch}
            onSearchChange={setLedgerSearch}
            filterFields={ledgerFilterFields}
            filterValues={ledgerFilters}
            onFilterChange={setLedgerFilters}
            onResetFilters={() => {
              setLedgerSearch('');
              setLedgerFilters({});
            }}
            pinnedLeft={['docNo']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_数电发票蓝红台账"
            onRowClick={(inv) => {
              setPreviewInvoiceId(inv.id);
              setDrawerTab('preview');
            }}
          />
        </TabsContent>

        {/* Tab 3：红字确认单 */}
        <TabsContent value="red-confirm">
          <Card>
            <CardHeader
              bordered
              title="数电红字信息确认单与已冲红台账"
              description="支持对处于「待红冲确认(RED_PENDING)」的蓝票一键签发数电红票，或查看已开具红字冲销凭证票面"
            />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                    <th className="px-4 py-2.5 text-left">发票单号 / 20位票号</th>
                    <th className="px-4 py-2.5 text-left">性质</th>
                    <th className="px-4 py-2.5 text-left">关联订单 / 原蓝票</th>
                    <th className="px-4 py-2.5 text-left">购方抬头</th>
                    <th className="px-4 py-2.5 text-right">不含税额</th>
                    <th className="px-4 py-2.5 text-right">税额</th>
                    <th className="px-4 py-2.5 text-right">价税合计</th>
                    <th className="px-4 py-2.5 text-left">红冲状态</th>
                    <th className="px-4 py-2.5 text-left">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {redConfirmInvoices.map((inv) => {
                    const origBlue = inv.relatedBlueInvoiceId
                      ? invoices.find((b) => b.id === inv.relatedBlueInvoiceId)
                      : undefined;
                    const stMeta = EINVOICE_STATUS_META[inv.status];
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-[#1664FF]">
                            {inv.docNo}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {inv.invoiceNo}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill
                            tone={inv.invoiceType === 'RED' ? 'danger' : 'warning'}
                            size="sm"
                            dot
                          >
                            {inv.invoiceType === 'RED' ? '红字数电票' : '待冲蓝票'}
                          </StatusPill>
                        </td>
                        <td className="px-4 py-3 space-y-0.5">
                          <DocLink
                            docNo={inv.orderNo}
                            docType="SALES_ORDER"
                            docId={inv.orderId}
                            size="xs"
                          />
                          {origBlue && (
                            <div className="font-mono text-[11px] text-slate-400">
                              冲销原蓝票：{origBlue.docNo}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-800">{inv.buyerTitle}</td>
                        <td className="px-4 py-3 text-right">
                          <AmountText cents={inv.amountExclTaxCents} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <AmountText cents={inv.taxAmountCents} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <AmountText cents={inv.totalAmountCents} className="font-semibold" />
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill tone={stMeta.tone} size="sm" dot>
                            {stMeta.label}
                          </StatusPill>
                        </td>
                        <td className="px-4 py-3 text-left">
                          <TableActions
                            maxVisible={2}
                            items={[
                              {
                                key: 'red-confirm',
                                label: '确认红冲开票',
                                tone: 'danger',
                                hidden: inv.status !== 'RED_PENDING',
                                onClick: () => openRedDialog(inv),
                              },
                              {
                                key: 'preview',
                                label: '票面',
                                onClick: () => {
                                  setPreviewInvoiceId(inv.id);
                                  setDrawerTab('preview');
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {/* Tab 4：税率与销方深圳强盛科技配置 */}
        <TabsContent value="tax-config" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-6">
              <CardHeader
                bordered
                title="销方开票主体档案（深圳强盛科技）"
                description="全渠道数电蓝/红票统一销方抬头、统一社会信用代码与电子发票专用章归属主体"
              />
              <CardContent className="pt-4">
                <FinanceKvGrid
                  cols={2}
                  items={[
                    { label: '销方名称', value: SELLER_COMPANY_CONFIG.sellerName },
                    { label: '销方纳税人识别号', value: SELLER_COMPANY_CONFIG.sellerTaxNo, mono: true },
                    { label: '注册地址与电话', value: SELLER_COMPANY_CONFIG.sellerAddressPhone },
                    { label: '基本开户行及账号', value: SELLER_COMPANY_CONFIG.sellerBankAccount, mono: true },
                    { label: '默认开票人', value: SELLER_COMPANY_CONFIG.defaultIssuer },
                    { label: '默认复核人', value: SELLER_COMPANY_CONFIG.defaultReviewer },
                    { label: '硬件数码默认税率', value: '13% (1300 bp)', mono: true },
                    { label: '虚拟延保服务税率', value: '6% (600 bp)', mono: true },
                  ]}
                />
              </CardContent>
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader
                bordered
                title="延迟开票与售后自动红冲策略参数"
                description="与策略中心 #36「售后自审与发票策略」实时联动"
                extra={
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => navigate('/strategy/aftersales-invoice')}
                  >
                    <Sliders className="size-3" />
                    打开策略编排器
                    <ExternalLink className="size-3" />
                  </Button>
                }
              />
              <CardContent className="pt-4 space-y-4">
                <FinanceFormField
                  label="默认签收后延迟自动开蓝票天数（天）"
                  hint="降低七天无理由极速退货导致的频繁蓝票红冲率，默认 1 天。"
                >
                  <div className="flex items-center gap-2">
                    <Input
                      inputSize="sm"
                      type="number"
                      min="0"
                      max="30"
                      value={delayDaysInput}
                      onChange={(e) => setDelayDaysInput(e.target.value)}
                      className="max-w-[120px] text-right font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">天</span>
                    <Button size="sm" variant="primary" onClick={handleSaveDelayDays}>
                      <Save className="size-3.5" />
                      保存参数
                    </Button>
                  </div>
                </FinanceFormField>

                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-3 text-xs space-y-1.5 text-emerald-950">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                    <CheckCircle2 className="size-3.5" />
                    内置税务风控强校验（冻结引擎保障）
                  </div>
                  <div>1. 防重开蓝票：同订单已存在 ISSUED_BLUE / ISSUING 蓝票时强制拦截（DUPLICATE_BLUE_INVOICE）。</div>
                  <div>2. 价税严守恒：全部明细行与整票强制校验 不含税额 + 税额 === 价税合计（零1分偏差）。</div>
                  <div>3. 售后自动红冲：全额退款完成且原单已开蓝票时，自动触发红字数电发票冲销。</div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader
              bordered
              title="强盛3C基础物料税率与税收分类编码对照表"
              description="开具数电发票时按商品基础物料自动匹配 13%（数码硬件/配件）或 6%（强盛 Care+ 延保电子服务）税率"
            />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                    <th className="px-4 py-2 text-left">基础物料编码</th>
                    <th className="px-4 py-2 text-left">物料名称</th>
                    <th className="px-4 py-2 text-left">物料类别</th>
                    <th className="px-4 py-2 text-left">国家税收分类编码</th>
                    <th className="px-4 py-2 text-right">适用增值税税率</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {omsState.product.baseMaterials.map((mat) => (
                    <tr key={mat.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                        {mat.code}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">{mat.name}</td>
                      <td className="px-4 py-2.5">
                        <StatusPill
                          tone={mat.materialType === 'VIRTUAL_CARD' ? 'special' : 'info'}
                          size="sm"
                        >
                          {mat.materialType === 'VIRTUAL_CARD' ? '虚拟延保服务' : '数码实物硬件'}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                        {mat.taxCategoryCode ?? '1090511010000000000'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <StatusPill
                          tone={(mat.taxRateBP ?? 1300) <= 600 ? 'special' : 'success'}
                          size="sm"
                        >
                          {formatBasisPoints(mat.taxRateBP ?? 1300, 0)}
                        </StatusPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 异常税号修改并重推开票弹窗 */}
      <Dialog
        open={Boolean(retryRow)}
        onOpenChange={(open) => {
          if (!open) setRetryRow(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>核对购方抬头税号并开具数电蓝票</DialogTitle>
            <DialogDescription>
              关联订单 {retryRow?.orderNo} · 含税金额{' '}
              {retryRow ? formatCents(retryRow.totalAmountCents) : ''}
            </DialogDescription>
          </DialogHeader>
          {retryRow && (
            <DialogBody className="space-y-3.5">
              {retryRow.failReason && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>原开票失败原因：{retryRow.failReason}</div>
                </div>
              )}

              <FinanceFormField label="发票种类" required>
                <Select
                  value={retryCategory}
                  onValueChange={(v) => setRetryCategory(v as 'ORDINARY_E' | 'SPECIAL_E')}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ORDINARY_E">电子发票（普通发票）</SelectItem>
                    <SelectItem value="SPECIAL_E">电子发票（增值税专用发票）</SelectItem>
                  </SelectContent>
                </Select>
              </FinanceFormField>

              <FinanceFormField label="购买方抬头名称" required>
                <Input
                  inputSize="sm"
                  value={retryTitle}
                  onChange={(e) => setRetryTitle(e.target.value)}
                />
              </FinanceFormField>

              <FinanceFormField
                label="购买方统一社会信用代码 / 纳税人识别号"
                required={retryCategory === 'SPECIAL_E'}
                hint="企业抬头或增值税专用发票需填写18位有效税号（不含非法字符 I/O/Z/S/V）"
              >
                <Input
                  inputSize="sm"
                  mono
                  value={retryTaxNo}
                  onChange={(e) => setRetryTaxNo(e.target.value.toUpperCase())}
                  placeholder="如 91510100MA6988102X"
                />
              </FinanceFormField>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRetryRow(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmRetryIssue}>
              <FileCheck2 className="size-3.5" />
              保存并立即开具蓝票
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 全额 / 部分红冲弹窗 */}
      <Dialog
        open={Boolean(redTarget)}
        onOpenChange={(open) => {
          if (!open) setRedTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>发起数电发票红冲（全额 / 部分）</DialogTitle>
            <DialogDescription>
              原蓝票 {redTarget?.docNo}（20位票号 {redTarget?.invoiceNo}，价税合计{' '}
              {redTarget ? formatCents(redTarget.totalAmountCents) : ''}）
            </DialogDescription>
          </DialogHeader>
          {redTarget && (
            <DialogBody className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRedMode('FULL')}
                  className={cn(
                    'rounded-lg border p-3 text-left text-xs transition-all',
                    redMode === 'FULL'
                      ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50',
                  )}
                >
                  <div className="font-semibold text-slate-900">全额数电红冲</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    全额冲销 {formatCents(-Math.abs(redTarget.totalAmountCents))}，原蓝票置为已红冲作废
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setRedMode('PARTIAL')}
                  className={cn(
                    'rounded-lg border p-3 text-left text-xs transition-all',
                    redMode === 'PARTIAL'
                      ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50',
                  )}
                >
                  <div className="font-semibold text-slate-900">部分折让/退货红冲</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    按指定部分退货或价保折让金额开具负数数电红票
                  </div>
                </button>
              </div>

              {redMode === 'PARTIAL' && (
                <FinanceFormField
                  label="本次部分红冲含税金额（元）"
                  required
                  hint={`原蓝票总额 ${formatCents(redTarget.totalAmountCents)}，系统将按 ${formatBasisPoints(
                    redTarget.taxRateBP,
                    0,
                  )} 自动拆分负数不含税额与税额`}
                >
                  <Input
                    inputSize="sm"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={partialRedYuan}
                    onChange={(e) => setPartialRedYuan(e.target.value)}
                    className="text-right font-mono tabular-nums"
                  />
                </FinanceFormField>
              )}

              <FinanceFormField label="红字冲销原因说明" required>
                <Textarea
                  rows={2}
                  value={redReason}
                  onChange={(e) => setRedReason(e.target.value)}
                  placeholder="如：买家退货退款、价保折让、购方税号抬头更正..."
                />
              </FinanceFormField>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRedTarget(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmRedReverse}>
              <FileMinus2 className="size-3.5" />
              {redMode === 'FULL' ? '确认全额开具红票' : '确认部分红冲开票'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 820px 仿真实数电发票票面预览抽屉 */}
      <DetailDrawer
        open={Boolean(previewInvoice)}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoiceId(null);
        }}
        size="lg"
        title="数电发票票面预览与税务明细"
        docNo={previewInvoice?.docNo}
        status={
          previewInvoice && (
            <StatusPill
              tone={EINVOICE_STATUS_META[previewInvoice.status].tone}
              dot
              size="sm"
            >
              {EINVOICE_STATUS_META[previewInvoice.status].label}
            </StatusPill>
          )
        }
        headerActions={
          previewInvoice &&
          previewInvoice.invoiceType === 'BLUE' &&
          (previewInvoice.status === 'ISSUED_BLUE' || previewInvoice.status === 'RED_PENDING') && (
            <Button
              size="xs"
              variant="danger"
              onClick={() => openRedDialog(previewInvoice)}
            >
              <FileMinus2 className="size-3" />
              发起红冲
            </Button>
          )
        }
      >
        {previewInvoice && previewContext && (
          <Tabs value={drawerTab} onValueChange={(v) => setDrawerTab(v as typeof drawerTab)}>
            <TabsList variant="underline">
              <TabsTrigger value="preview">仿真实数电发票票面</TabsTrigger>
              <TabsTrigger value="tax-detail" badge={previewInvoice.items.length}>
                购销税率与关联单据
              </TabsTrigger>
              <TabsTrigger value="logs" badge={previewContext.apiLogs.length}>
                税控回传报文日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="preview" className="space-y-4">
              <EInvoicePreviewCard
                invoice={previewInvoice}
                relatedBlueInvoice={previewContext.relatedBlue}
              />

              {/* 蓝红票互跳关联卡 */}
              {(previewContext.relatedBlue || previewContext.relatedReds.length > 0) && (
                <FinanceSection title="蓝红字冲销关联链路">
                  <div className="flex flex-wrap gap-2 text-xs">
                    {previewContext.relatedBlue && (
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setPreviewInvoiceId(previewContext.relatedBlue!.id)}
                      >
                        查看被冲销原蓝票 {previewContext.relatedBlue.docNo}
                      </Button>
                    )}
                    {previewContext.relatedReds.map((red) => (
                      <Button
                        key={red.id}
                        size="xs"
                        variant="secondary"
                        className="text-rose-600"
                        onClick={() => setPreviewInvoiceId(red.id)}
                      >
                        查看关联数电红票 {red.docNo} ({formatCents(red.totalAmountCents)})
                      </Button>
                    ))}
                  </div>
                </FinanceSection>
              )}
            </TabsContent>

            <TabsContent value="tax-detail" className="space-y-4">
              <FinanceSection title="关联订单与开票元数据">
                <FinanceKvGrid
                  cols={3}
                  items={[
                    {
                      label: '关联销售订单',
                      value: (
                        <DocLink
                          docNo={previewInvoice.orderNo}
                          docType="SALES_ORDER"
                          docId={previewInvoice.orderId}
                        />
                      ),
                    },
                    {
                      label: '开票店铺',
                      value: shopMap.get(previewInvoice.shopId)?.name ?? previewInvoice.shopId,
                    },
                    { label: '20位数电票号', value: previewInvoice.invoiceNo, mono: true },
                    { label: '购方抬头', value: previewInvoice.buyerTitle },
                    { label: '购方税号', value: previewInvoice.buyerTaxNo ?? '个人免填', mono: true },
                    { label: '销方主体', value: previewInvoice.sellerName },
                    {
                      label: '不含税额',
                      value: <AmountText cents={previewInvoice.amountExclTaxCents} />,
                    },
                    {
                      label: '税额',
                      value: <AmountText cents={previewInvoice.taxAmountCents} />,
                    },
                    {
                      label: '价税合计',
                      value: <AmountText cents={previewInvoice.totalAmountCents} className="font-semibold" />,
                    },
                  ]}
                />
              </FinanceSection>
            </TabsContent>

            <TabsContent value="logs" className="space-y-3">
              <FinanceSection title={`税控接口与平台回传报文 (${previewContext.apiLogs.length})`}>
                {previewContext.apiLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无该发票的额外税控报文日志。</p>
                ) : (
                  <div className="space-y-2">
                    {previewContext.apiLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-800">
                              {log.interfaceName}
                            </span>
                            <StatusPill
                              tone={log.status === 'SUCCESS' ? 'success' : 'danger'}
                              size="sm"
                            >
                              {log.status}
                            </StatusPill>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatDateTime(log.createdAt)} · {log.durationMs}ms
                          </span>
                        </div>
                        <div className="mt-1 text-slate-600">{log.payloadSummary}</div>
                      </div>
                    ))}
                  </div>
                )}
              </FinanceSection>
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>
    </div>
  );
}
