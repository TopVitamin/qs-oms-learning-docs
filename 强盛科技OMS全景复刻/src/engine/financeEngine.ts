/**
 * 强盛科技全渠道OMS中台 - 财务结算核销、费用分摊与数电蓝红票引擎
 * 零 React / Zustand 依赖，严格执行整数分精度与 5 类核销差异自动归因
 */

import type {
  DocumentRef,
  EInvoiceRecord,
  OmsAction,
  OmsStoreState,
  PeriodClosingRecord,
  PlatformStatementBill,
  ReceivableBill,
  ReconciliationDiffCategory,
  ReconciliationRecord,
  RefundSettlementRecord,
  SalesOrder,
} from '@/types';
import {
  appendAlert,
  appendApiLog,
  appendAuditLog,
  appendJourneyEvent,
  apportionCentsByWeights,
  EngineOutcome,
  failResult,
  findMaterial,
  findShop,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
  toBizDateStamp,
  toPeriodMonth,
} from './helpers';
import { evaluateInvoiceDelayRule } from './strategyEngine';

const SELLER_NAME = '深圳强盛科技股份有限公司';
const SELLER_TAX_NO = '91440300MA5QS8810X';

function generate20DigitInvoiceNo(state: OmsStoreState, ts: string): string {
  const stamp = toBizDateStamp(ts).slice(2); // YYMMDD (6位)
  const seq = (state.meta.sequenceCounters.EINV20 ?? 100000) + 1;
  state.meta.sequenceCounters.EINV20 = seq;
  return `264403${stamp}${String(seq).padStart(8, '0')}`;
}

function isPeriodClosedForShop(
  draft: OmsStoreState,
  periodMonth: string,
  shopId?: string,
): boolean {
  return draft.finance.periodClosings.some(
    (p) =>
      p.status === 'CLOSED' &&
      p.periodMonth === periodMonth &&
      (p.shopId === 'ALL' || !shopId || p.shopId === shopId),
  );
}

function nextPeriodMonthStr(periodMonth: string): string {
  const [yStr, mStr] = periodMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return periodMonth;
  }
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return `${nextY}-${String(nextM).padStart(2, '0')}`;
}

function resolveOpenPeriodMonth(
  draft: OmsStoreState,
  candidatePeriod: string,
  shopId?: string,
): string {
  let cursor = candidatePeriod;
  for (let i = 0; i < 24; i += 1) {
    if (!isPeriodClosedForShop(draft, cursor, shopId)) return cursor;
    cursor = nextPeriodMonthStr(cursor);
  }
  return cursor;
}

/** 为销售订单创建应收单（AR）或应退单（AP_REFUND） */
export function createReceivableBillForOrder(
  draft: OmsStoreState,
  order: SalesOrder,
  direction: 'AR' | 'AP_REFUND',
  options?: {
    amountOverrideCents?: number;
    afterSalesId?: string;
    operator?: string;
    timestamp?: string;
  },
): ReceivableBill {
  const ts = options?.timestamp ?? nowIso();

  if (direction === 'AR') {
    const existingAr = draft.finance.receivableBills.find(
      (b) => b.orderId === order.id && b.direction === 'AR',
    );
    if (existingAr) return existingAr;
  } else if (options?.afterSalesId) {
    const existingAp = draft.finance.receivableBills.find(
      (b) => b.direction === 'AP_REFUND' && b.afterSalesId === options.afterSalesId,
    );
    if (existingAp) return existingAp;
  }

  const nonGiftLines = order.items.filter((i) => !i.isGift);
  const baseLines = nonGiftLines.length > 0 ? nonGiftLines : order.items;

  const totalAmountCents =
    options?.amountOverrideCents ?? order.paidAmountCents;
  const freightAmountCents = direction === 'AR' ? order.freightCents : 0;
  const goodsAmountCents = Math.max(0, totalAmountCents - freightAmountCents);

  const weights = baseLines.map((l) =>
    l.apportionedAmountCents > 0 ? l.apportionedAmountCents : Math.max(1, l.qty),
  );
  const apportionedList = apportionCentsByWeights(goodsAmountCents, weights);

  const prefix = direction === 'AR' ? 'AR' : 'AP';
  const billId = nextEntityId(draft, prefix);
  const billNo = nextSequenceNo(draft, prefix, ts);

  const bill: ReceivableBill = {
    id: billId,
    billNo,
    direction,
    orderId: order.id,
    orderNo: order.orderNo,
    platformOrderNo: order.platformOrderNo,
    shopId: order.shopId,
    platform: order.platform,
    periodMonth: resolveOpenPeriodMonth(draft, toPeriodMonth(ts), order.shopId),
    afterSalesId: options?.afterSalesId,
    goodsAmountCents,
    freightAmountCents,
    discountAmountCents: direction === 'AR' ? order.discountTotalCents : 0,
    totalAmountCents,
    reconciledAmountCents: 0,
    skuDetails: baseLines.map((l, idx) => ({
      baseMaterialCode: l.baseMaterialCode,
      materialName: l.materialName,
      qty: l.qty,
      receivableCents: apportionedList[idx] ?? 0,
      apportionedFeeCents: 0,
    })),
    auditStatus: 'AUDITED',
    reconciliationStatus: 'UNRECONCILED',
    closed: false,
    createdAt: ts,
  };

  draft.finance.receivableBills.unshift(bill);
  if (!order.receivableBillIds.includes(bill.id)) {
    order.receivableBillIds.push(bill.id);
  }

  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'FINANCE_RECONCILE',
    title: direction === 'AR' ? `自动生成应收单 ${billNo}` : `自动生成应退单 ${billNo}`,
    detail: `${direction === 'AR' ? '应收' : '应退'}金额 ¥${(totalAmountCents / 100).toFixed(2)}，已按子SKU分摊入账`,
    status: 'SUCCESS',
    linkedDocs: [
      {
        docType: 'RECEIVABLE_BILL',
        docId: bill.id,
        docNo: bill.billNo,
        label: direction === 'AR' ? '应收单' : '应退单',
        statusText: bill.reconciliationStatus,
      },
    ],
    operator: options?.operator ?? 'FINANCE_ENGINE',
    timestamp: ts,
  });

  return bill;
}

/** 退款完成创建退款结算单 */
export function createRefundSettlement(
  draft: OmsStoreState,
  params: {
    afterSalesId: string;
    afterSalesNo: string;
    orderId: string;
    orderNo: string;
    shopId: string;
    amountCents: number;
    autoConfirm?: boolean;
    operator?: string;
    timestamp?: string;
  },
): RefundSettlementRecord {
  const ts = params.timestamp ?? nowIso();
  // 按 afterSalesId 幂等防重，防止重复创建多张退款结算单
  const existing = draft.finance.refundSettlements.find(
    (s) => s.afterSalesId === params.afterSalesId && s.status !== 'REJECTED',
  );
  if (existing) {
    if (params.autoConfirm && existing.status !== 'CONFIRMED') {
      existing.status = 'CONFIRMED';
      existing.confirmedAt = ts;
      existing.operator = params.operator ?? existing.operator;
    }
    return existing;
  }

  const record: RefundSettlementRecord = {
    id: nextEntityId(draft, 'RFS'),
    settlementNo: nextSequenceNo(draft, 'RFS', ts),
    afterSalesId: params.afterSalesId,
    afterSalesNo: params.afterSalesNo,
    orderId: params.orderId,
    orderNo: params.orderNo,
    shopId: params.shopId,
    refundChannel: 'ORIGINAL_ROUTE',
    appliedAmountCents: params.amountCents,
    actualRefundCents: params.amountCents,
    status: params.autoConfirm ? 'CONFIRMED' : 'PENDING_CONFIRM',
    confirmedAt: params.autoConfirm ? ts : undefined,
    operator: params.operator ?? 'FINANCE_ENGINE',
  };
  draft.finance.refundSettlements.unshift(record);
  return record;
}

/** 售后退款/拦截撤单自动检查已开蓝票并触发数电红冲（直赔不冲红；部分退款仅按实退额部分红冲，不触发全额红冲） */
export function autoTriggerRedInvoiceIfNeeded(
  draft: OmsStoreState,
  orderId: string,
  reason: string,
  operator = 'FINANCE_ENGINE',
  options?: {
    refundAmountCents?: number;
    isFullRefund?: boolean;
    isCompensation?: boolean;
  },
): EInvoiceRecord | null {
  const order = draft.orders.salesOrders.find((o) => o.id === orderId);
  if (!order) return null;

  const policy = evaluateInvoiceDelayRule(order.shopId, draft);
  if (!policy.autoRedReverseOnFullRefund) return null;

  // 额外直赔（未退货）不触发自动数电红冲
  if (options?.isCompensation) return null;

  const activeBlue = draft.finance.invoices.find(
    (inv) =>
      inv.orderId === orderId &&
      inv.invoiceType === 'BLUE' &&
      inv.status === 'ISSUED_BLUE',
  );
  if (!activeBlue) return null;

  // 区分全额退款与部分退款：部分退款仅开具对应实退金额的部分红字发票（蓝票保留 ISSUED_BLUE），严禁自动全额红冲
  let partialAmountCents: number | undefined;
  if (options?.isFullRefund === false) {
    const reqCents = Math.round(options.refundAmountCents ?? 0);
    if (reqCents <= 0) return null;
    const existingRedAbsCents = draft.finance.invoices
      .filter((i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === activeBlue.id)
      .reduce((s, i) => s + Math.abs(i.totalAmountCents), 0);
    const remainReversibleCents = Math.max(0, Math.abs(activeBlue.totalAmountCents) - existingRedAbsCents);
    if (remainReversibleCents <= 0) return null;
    partialAmountCents = Math.min(reqCents, remainReversibleCents);
  }

  const outcome = issueRedInvoiceInternal(draft, activeBlue, reason, operator, partialAmountCents);
  return outcome.result.ok ? (outcome.result.data as EInvoiceRecord) : null;
}

function issueBlueInvoiceInternal(
  draft: OmsStoreState,
  order: SalesOrder,
  params: {
    buyerTitle?: string;
    buyerTaxNo?: string;
    invoiceCategory?: 'ORDINARY_E' | 'SPECIAL_E';
    operator?: string;
  },
): EngineOutcome<EInvoiceRecord> {
  const ts = nowIso();
  const operator = params.operator ?? '税务专员';

  if (order.status === 'CANCELLED') {
    return {
      state: draft,
      result: failResult('ORDER_CANCELLED', `订单 ${order.orderNo} 已取消，禁止开具数电蓝票`),
    };
  }
  if (order.paidAmountCents <= 0) {
    return {
      state: draft,
      result: failResult('ZERO_AMOUNT_ORDER', `订单 ${order.orderNo} 实付金额为 0，无需开票`),
    };
  }

  // 防重开硬校验
  const duplicate = draft.finance.invoices.find(
    (inv) =>
      inv.orderId === order.id &&
      inv.invoiceType === 'BLUE' &&
      (inv.status === 'ISSUED_BLUE' || inv.status === 'ISSUING'),
  );
  if (duplicate) {
    return {
      state: draft,
      result: failResult(
        'DUPLICATE_BLUE_INVOICE',
        `订单 ${order.orderNo} 已开具蓝票 ${duplicate.docNo}（发票号 ${duplicate.invoiceNo}），禁止重复开票`,
      ),
    };
  }

  // 扣减订单已确认退款金额（重开蓝票或部分退款后开票不得按原全额重复开票）
  const confirmedRefundCents = Math.min(
    order.paidAmountCents,
    draft.finance.receivableBills
      .filter((b) => b.orderId === order.id && b.direction === 'AP_REFUND')
      .reduce((s, b) => s + b.totalAmountCents, 0),
  );
  const invoiceableOrderCents = Math.max(0, order.paidAmountCents - confirmedRefundCents);
  if (invoiceableOrderCents <= 0) {
    return {
      state: draft,
      result: failResult(
        'ORDER_FULLY_REFUNDED',
        `订单 ${order.orderNo} 已全额退款（¥${(confirmedRefundCents / 100).toFixed(2)}），可开票净额为 0`,
      ),
    };
  }

  const delayPolicy = evaluateInvoiceDelayRule(order.shopId, draft);
  const taxableLines = order.items.filter((i) => !i.isGift && i.apportionedAmountCents > 0);
  if (taxableLines.length === 0) {
    return {
      state: draft,
      result: failResult('NO_TAXABLE_LINES', '订单无可开票商品明细行'),
    };
  }

  const lineBaseSum = taxableLines.reduce((s, l) => s + l.apportionedAmountCents, 0);
  const effectiveFreightCents =
    confirmedRefundCents > 0
      ? Math.max(0, Math.min(order.freightCents, invoiceableOrderCents - Math.max(0, lineBaseSum - confirmedRefundCents)))
      : order.freightCents;
  const targetGoodsGrossCents = Math.max(0, invoiceableOrderCents - effectiveFreightCents);
  const adjustedLineGrossList =
    confirmedRefundCents > 0
      ? apportionCentsByWeights(
          targetGoodsGrossCents,
          taxableLines.map((l) => Math.max(1, l.apportionedAmountCents)),
        )
      : taxableLines.map((l) => l.apportionedAmountCents);

  const invoiceItems: EInvoiceRecord['items'] = [];
  let sumExcl = 0;
  let sumTax = 0;

  taxableLines.forEach((line, idx) => {
    const mat = findMaterial(draft, line.baseMaterialCode);
    const taxRateBP =
      mat?.taxRateBP ??
      (line.materialType === 'VIRTUAL_CARD'
        ? delayPolicy.virtualServiceTaxRateBP
        : delayPolicy.hardwareTaxRateBP);
    const taxCategoryCode = mat?.taxCategoryCode ?? '1090511010000000000';
    const gross = adjustedLineGrossList[idx] ?? 0;
    const excl = Math.round((gross * 10000) / (10000 + taxRateBP));
    const tax = gross - excl;
    sumExcl += excl;
    sumTax += tax;

    invoiceItems.push({
      baseMaterialCode: line.baseMaterialCode,
      itemName: line.materialName,
      taxCategoryCode,
      qty: line.qty,
      taxRateBP,
      amountExclTaxCents: excl,
      taxAmountCents: tax,
    });
  });

  // 若含运费则计入总价并按硬件主税率拆分税额
  if (effectiveFreightCents > 0) {
    const rate = delayPolicy.hardwareTaxRateBP || 1300;
    const excl = Math.round((effectiveFreightCents * 10000) / (10000 + rate));
    const tax = effectiveFreightCents - excl;
    sumExcl += excl;
    sumTax += tax;
  }

  const totalAmountCents = sumExcl + sumTax;
  const invId = nextEntityId(draft, 'INV');
  const docNo = nextSequenceNo(draft, 'INV', ts);
  const invoiceNo = generate20DigitInvoiceNo(draft, ts);

  const record: EInvoiceRecord = {
    id: invId,
    docNo,
    invoiceNo,
    orderId: order.id,
    orderNo: order.orderNo,
    shopId: order.shopId,
    invoiceCategory: params.invoiceCategory ?? 'ORDINARY_E',
    invoiceType: 'BLUE',
    buyerTitle:
      params.buyerTitle ??
      (delayPolicy.defaultTitleType === 'ENTERPRISE' ? `${order.buyerName}科技公司` : order.buyerName),
    buyerTaxNo: params.buyerTaxNo,
    sellerName: SELLER_NAME,
    sellerTaxNo: SELLER_TAX_NO,
    taxRateBP: invoiceItems[0]?.taxRateBP ?? 1300,
    amountExclTaxCents: sumExcl,
    taxAmountCents: sumTax,
    totalAmountCents,
    items: invoiceItems,
    status: 'ISSUED_BLUE',
    platformPushStatus: 'PUSHED',
    issuedAt: ts,
    createdAt: ts,
  };

  draft.finance.invoices.unshift(record);
  if (!order.invoiceIds.includes(record.id)) {
    order.invoiceIds.push(record.id);
  }

  const refDoc: DocumentRef = {
    docType: 'EINVOICE',
    docId: record.id,
    docNo: record.docNo,
    label: '数电蓝票',
    statusText: 'ISSUED_BLUE',
  };

  appendApiLog(draft, {
    channelGroup: 'EINVOICE',
    direction: 'OUTBOUND',
    interfaceName: 'EINVOICE_ISSUE',
    refDocNo: record.docNo,
    refDoc,
    status: 'SUCCESS',
    payloadSummary: `开具数电蓝票 ${invoiceNo}，含税合计 ¥${(totalAmountCents / 100).toFixed(2)}`,
    createdAt: ts,
  });

  appendJourneyEvent(draft, {
    orderId: order.id,
    stage: 'FINANCE_RECONCILE',
    title: `已开具数电蓝票 ${docNo}`,
    detail: `发票号 ${invoiceNo}，不含税 ¥${(sumExcl / 100).toFixed(2)} + 税额 ¥${(sumTax / 100).toFixed(2)}`,
    status: 'SUCCESS',
    linkedDocs: [refDoc],
    operator,
    timestamp: ts,
  });

  appendAuditLog(draft, {
    module: 'finance',
    action: 'FINANCE_ISSUE_BLUE_INVOICE',
    operator,
    refDoc,
    summary: `为订单 ${order.orderNo} 开具数电蓝票 ${docNo}（${invoiceNo}）`,
    createdAt: ts,
  });

  return {
    state: draft,
    result: okResult('BLUE_INVOICE_ISSUED', `数电蓝票 ${docNo}（${invoiceNo}）开具成功`, {
      data: record,
      primaryDoc: refDoc,
    }),
  };
}

function issueRedInvoiceInternal(
  draft: OmsStoreState,
  blueInv: EInvoiceRecord,
  reason: string,
  operator: string,
  partialAmountCents?: number,
): EngineOutcome<EInvoiceRecord> {
  const ts = nowIso();
  if (blueInv.invoiceType !== 'BLUE') {
    return {
      state: draft,
      result: failResult('NOT_A_BLUE_INVOICE', '仅允许对蓝字数电发票发起红冲'),
    };
  }
  if (blueInv.status !== 'ISSUED_BLUE') {
    return {
      state: draft,
      result: failResult(
        'BLUE_INVOICE_NOT_REVERSIBLE',
        `蓝票 ${blueInv.docNo} 当前状态(${blueInv.status})不可红冲（可能已红冲）`,
      ),
    };
  }

  // 严格校验历史累计已红冲总额，严禁部分红冲后再全额红冲导致超 100% 冲红
  const existingRedAbsCents = draft.finance.invoices
    .filter((i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === blueInv.id)
    .reduce((s, i) => s + Math.abs(i.totalAmountCents), 0);
  const remainReversibleCents = Math.max(0, Math.abs(blueInv.totalAmountCents) - existingRedAbsCents);
  if (remainReversibleCents <= 0) {
    return {
      state: draft,
      result: failResult(
        'RED_INVOICE_EXCEEDS_BLUE',
        `蓝票 ${blueInv.docNo} 已累计冲红 100%，剩余可红冲余额为 ¥0.00`,
      ),
    };
  }

  const targetRedAbsCents =
    typeof partialAmountCents === 'number'
      ? Math.round(partialAmountCents)
      : remainReversibleCents;
  if (targetRedAbsCents <= 0 || targetRedAbsCents > remainReversibleCents) {
    return {
      state: draft,
      result: failResult(
        'RED_INVOICE_EXCEEDS_BLUE',
        `本次红冲额(¥${(targetRedAbsCents / 100).toFixed(2)})超出蓝票 ${blueInv.docNo} 剩余可冲红余额(¥${(remainReversibleCents / 100).toFixed(2)})`,
      ),
    };
  }

  const isExactFullOriginal =
    existingRedAbsCents === 0 && targetRedAbsCents === Math.abs(blueInv.totalAmountCents);

  let redExclAbs: number;
  let redTaxAbs: number;
  let redItems: EInvoiceRecord['items'];

  if (isExactFullOriginal) {
    redExclAbs = Math.abs(blueInv.amountExclTaxCents);
    redTaxAbs = Math.abs(blueInv.taxAmountCents);
    redItems = blueInv.items.map((it) => ({
      ...it,
      qty: -Math.abs(it.qty),
      amountExclTaxCents: -Math.abs(it.amountExclTaxCents),
      taxAmountCents: -Math.abs(it.taxAmountCents),
    }));
  } else {
    const weights = blueInv.items.map((it) => Math.max(1, Math.abs(it.amountExclTaxCents + it.taxAmountCents)));
    const itemGrossShares = apportionCentsByWeights(targetRedAbsCents, weights);
    redExclAbs = 0;
    redTaxAbs = 0;
    redItems = blueInv.items.map((it, idx) => {
      const gross = itemGrossShares[idx] ?? 0;
      const rateBP = it.taxRateBP || blueInv.taxRateBP || 1300;
      const excl = Math.round((gross * 10000) / (10000 + rateBP));
      const tax = gross - excl;
      redExclAbs += excl;
      redTaxAbs += tax;
      return {
        ...it,
        qty: -Math.abs(it.qty),
        amountExclTaxCents: -excl,
        taxAmountCents: -tax,
      };
    });
    if (blueInv.items.length === 0) {
      const rateBP = blueInv.taxRateBP || 1300;
      redExclAbs = Math.round((targetRedAbsCents * 10000) / (10000 + rateBP));
      redTaxAbs = targetRedAbsCents - redExclAbs;
    }
  }

  const redId = nextEntityId(draft, 'INV');
  const redDocNo = nextSequenceNo(draft, 'INV', ts);
  const redInvoiceNo = generate20DigitInvoiceNo(draft, ts);

  const redRecord: EInvoiceRecord = {
    id: redId,
    docNo: redDocNo,
    invoiceNo: redInvoiceNo,
    orderId: blueInv.orderId,
    orderNo: blueInv.orderNo,
    shopId: blueInv.shopId,
    invoiceCategory: blueInv.invoiceCategory,
    invoiceType: 'RED',
    relatedBlueInvoiceId: blueInv.id,
    buyerTitle: blueInv.buyerTitle,
    buyerTaxNo: blueInv.buyerTaxNo,
    sellerName: blueInv.sellerName,
    sellerTaxNo: blueInv.sellerTaxNo,
    taxRateBP: blueInv.taxRateBP,
    amountExclTaxCents: -redExclAbs,
    taxAmountCents: -redTaxAbs,
    totalAmountCents: -targetRedAbsCents,
    items: redItems,
    status: 'RED_ISSUED',
    platformPushStatus: 'PUSHED',
    issuedAt: ts,
    createdAt: ts,
  };

  if (existingRedAbsCents + targetRedAbsCents >= Math.abs(blueInv.totalAmountCents)) {
    blueInv.status = 'REVERSED_BY_RED';
  }
  draft.finance.invoices.unshift(redRecord);

  const order = draft.orders.salesOrders.find((o) => o.id === blueInv.orderId);
  if (order && !order.invoiceIds.includes(redRecord.id)) {
    order.invoiceIds.push(redRecord.id);
  }

  const refDoc: DocumentRef = {
    docType: 'EINVOICE',
    docId: redRecord.id,
    docNo: redRecord.docNo,
    label: '数电红票',
    statusText: 'RED_ISSUED',
  };

  appendApiLog(draft, {
    channelGroup: 'EINVOICE',
    direction: 'OUTBOUND',
    interfaceName: 'EINVOICE_RED_REVERSE',
    refDocNo: redRecord.docNo,
    refDoc,
    status: 'SUCCESS',
    payloadSummary: `对蓝票 ${blueInv.docNo} 开具数电红冲 ${redInvoiceNo}（原因：${reason}）`,
    createdAt: ts,
  });

  if (order) {
    appendJourneyEvent(draft, {
      orderId: order.id,
      stage: 'FINANCE_RECONCILE',
      title: `已自动/人工开具数电红票 ${redDocNo}`,
      detail: `冲红原蓝票 ${blueInv.docNo}，红字金额 ¥${(redRecord.totalAmountCents / 100).toFixed(2)}（${reason}）`,
      status: 'WARNING',
      linkedDocs: [refDoc],
      operator,
      timestamp: ts,
    });
  }

  appendAuditLog(draft, {
    module: 'finance',
    action: 'FINANCE_ISSUE_RED_INVOICE',
    operator,
    refDoc,
    summary: `红冲蓝票 ${blueInv.docNo} 生成红票 ${redDocNo}（${reason}）`,
    createdAt: ts,
  });

  return {
    state: draft,
    result: okResult('RED_INVOICE_ISSUED', `数电红票 ${redDocNo} 已开具，原蓝票 ${blueInv.docNo} 置为已红冲`, {
      data: redRecord,
      primaryDoc: refDoc,
    }),
  };
}

/** 5 类核销差异自动归因引擎 */
export function classifyReconciliationDiff(params: {
  bills: ReceivableBill[];
  statements: PlatformStatementBill[];
  expectedNetCents: number;
  actualGoodsNetCents: number;
  totalFeeCents: number;
  diffCents: number;
  shopCommissionRateBP: number;
  hasLogisticsFreightDiff: boolean;
  logisticsDiffCents?: number;
}): ReconciliationDiffCategory {
  const goodsStatements = params.statements.filter(
    (s) => s.billCategory === 'GOODS_RECEIPT' || s.billCategory === 'GOODS_REFUND',
  );
  if (goodsStatements.length === 0) {
    return 'MISSING_STATEMENT';
  }

  const hasApRefund = params.bills.some((b) => b.direction === 'AP_REFUND');
  const hasGoodsRefundStmt = params.statements.some((s) => s.billCategory === 'GOODS_REFUND');
  if (hasApRefund !== hasGoodsRefundStmt) {
    return 'REFUND_TIMING_LAG';
  }

  const commissionStmts = params.statements.filter(
    (s) => s.billCategory === 'PLATFORM_COMMISSION' || s.billCategory === 'INFLUENCER_COMMISSION',
  );
  const arTotal = params.bills
    .filter((b) => b.direction === 'AR')
    .reduce((s, b) => s + b.totalAmountCents, 0);
  if (commissionStmts.length > 0 && arTotal > 0) {
    const actualCommCents = commissionStmts.reduce((s, st) => s + Math.abs(st.amountCents), 0);
    const expectedCommCents = Math.round((arTotal * params.shopCommissionRateBP) / 10000);
    if (Math.abs(actualCommCents - expectedCommCents) > Math.max(50, Math.round(arTotal * 0.002))) {
      return 'COMMISSION_MISMATCH';
    }
  }

  const absDiff = Math.abs(params.diffCents);
  const absLogDiff = Math.abs(params.logisticsDiffCents ?? 0);
  const hasPromoFeeStmt = params.statements.some((s) => s.billCategory === 'PROMO_FEE');
  const hasFreightStmt = params.statements.some((s) => s.billCategory === 'FREIGHT_INSURANCE');

  // 优先比对物流差额量级：仅当物流差异与核销差额匹配（或无明确平台补贴费用流水且属于小额运费差）才归因 FREIGHT_DIFF
  const isExactLogisticsDiffMatch =
    absLogDiff > 0 && Math.abs(absDiff - absLogDiff) <= 100;
  if (isExactLogisticsDiffMatch) {
    return 'FREIGHT_DIFF';
  }

  if (hasPromoFeeStmt && params.actualGoodsNetCents < params.expectedNetCents) {
    return 'PROMO_SUBSIDY_GAP';
  }

  if (
    (params.logisticsDiffCents === undefined && params.hasLogisticsFreightDiff) ||
    (absLogDiff > 0 && absDiff <= Math.max(3000, absLogDiff)) ||
    (hasFreightStmt && absDiff <= 3000)
  ) {
    return 'FREIGHT_DIFF';
  }

  if (params.actualGoodsNetCents < params.expectedNetCents) {
    return 'PROMO_SUBSIDY_GAP';
  }

  return 'COMMISSION_MISMATCH';
}

// ==================== 财务中心 Action 处理器 ====================

type FinanceAction = Extract<
  OmsAction,
  | { type: 'FINANCE_IMPORT_MOCK_STATEMENTS' }
  | { type: 'FINANCE_RUN_AUTO_RECONCILE' }
  | { type: 'FINANCE_RESOLVE_DIFF' }
  | { type: 'FINANCE_CLOSE_PERIOD' }
  | { type: 'FINANCE_ISSUE_BLUE_INVOICE' }
  | { type: 'FINANCE_ISSUE_RED_INVOICE' }
  | { type: 'FINANCE_CONFIRM_REFUND_SETTLEMENT' }
  | { type: 'FINANCE_SETTLE_LOGISTICS_BILL' }
  | { type: 'FINANCE_SAVE_FEE_RULE' }
>;

export function handleFinanceAction(
  draft: OmsStoreState,
  action: FinanceAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'FINANCE_IMPORT_MOCK_STATEMENTS': {
      const targetBills = draft.finance.receivableBills.filter(
        (b) =>
          !b.closed &&
          b.reconciliationStatus !== 'MATCHED' &&
          (!action.shopId || b.shopId === action.shopId),
      );

      const batchNo = nextSequenceNo(draft, 'IMP', ts);
      let importedCount = 0;

      for (const bill of targetBills) {
        if (bill.auditStatus !== 'AUDITED') continue;
        const expectedCat = bill.direction === 'AR' ? 'GOODS_RECEIPT' : 'GOODS_REFUND';
        // 纳入 periodMonth 与 AP_REFUND 逐笔应退单粒度，支持同订单多次部分退款导入各自实退流水
        const alreadyImported =
          bill.direction === 'AR'
            ? draft.finance.statementBills.some(
                (s) =>
                  s.shopId === bill.shopId &&
                  s.platformOrderNo === bill.platformOrderNo &&
                  s.periodMonth === bill.periodMonth &&
                  s.billCategory === expectedCat,
              )
            : draft.finance.statementBills.some(
                (s) =>
                  s.shopId === bill.shopId &&
                  s.platformOrderNo === bill.platformOrderNo &&
                  s.periodMonth === bill.periodMonth &&
                  s.billCategory === expectedCat &&
                  (s.remark?.includes(bill.billNo) ||
                    (bill.afterSalesId && s.remark?.includes(bill.afterSalesId)) ||
                    Math.abs(s.amountCents) === bill.totalAmountCents),
              );
        if (alreadyImported) continue;

        const shop = findShop(draft, bill.shopId);
        const accountName =
          bill.platform === 'TMALL'
            ? '支付宝企业户'
            : bill.platform === 'JD'
              ? '京东钱包结算户'
              : bill.platform === 'DOUYIN'
                ? '抖音聚合资金户'
                : '微信支付商户号';

        // 1. 货款实收/实退流水
        const goodsStmt: PlatformStatementBill = {
          id: nextEntityId(draft, 'ST'),
          statementNo: nextSequenceNo(draft, 'ST', ts),
          batchNo,
          shopId: bill.shopId,
          platform: bill.platform,
          channelAccountName: accountName,
          platformOrderNo: bill.platformOrderNo,
          billCategory: expectedCat,
          amountCents:
            bill.direction === 'AR' ? bill.totalAmountCents : -Math.abs(bill.totalAmountCents),
          periodMonth: bill.periodMonth,
          auditStatus: 'AUDITED',
          settledAt: ts,
          remark:
            bill.direction === 'AR'
              ? `模拟导入平台结算货款流水（${bill.billNo}）`
              : `模拟导入平台售后实退流水（${bill.billNo}${bill.afterSalesId ? ` / ${bill.afterSalesId}` : ''}）`,
        };
        draft.finance.statementBills.unshift(goodsStmt);
        importedCount += 1;

        // 2. 按费用拆分规则自动拆解平台佣金流水并分摊至子SKU
        if (bill.direction === 'AR' && bill.totalAmountCents > 0) {
          const feeRule = draft.finance.feeSplitRules.find(
            (r) => r.enabled && (r.shopId === bill.shopId || r.shopId === 'ALL'),
          );
          const rateBP = feeRule?.expectedRateBP ?? shop?.commissionRateBP ?? 250;
          const commCents = Math.round((bill.totalAmountCents * rateBP) / 10000);
          if (commCents > 0) {
            const feeStmt: PlatformStatementBill = {
              id: nextEntityId(draft, 'ST'),
              statementNo: nextSequenceNo(draft, 'ST', ts),
              batchNo,
              shopId: bill.shopId,
              platform: bill.platform,
              channelAccountName: accountName,
              platformOrderNo: bill.platformOrderNo,
              billCategory: 'PLATFORM_COMMISSION',
              amountCents: -commCents,
              periodMonth: bill.periodMonth,
              auditStatus: 'AUDITED',
              settledAt: ts,
              remark: `按规则拆解平台技术服务佣金(${(rateBP / 100).toFixed(2)}%)`,
            };
            draft.finance.statementBills.unshift(feeStmt);
            importedCount += 1;

            // SKU 费用分摊（整数分 + 尾差兜底）
            const weights = bill.skuDetails.map((d) =>
              feeRule?.apportionMethod === 'BY_QTY_RATIO'
                ? Math.max(1, d.qty)
                : Math.max(1, d.receivableCents),
            );
            const feeShares = apportionCentsByWeights(commCents, weights);
            bill.skuDetails.forEach((d, idx) => {
              d.apportionedFeeCents = feeShares[idx] ?? 0;
            });
          }
        }
      }

      appendAuditLog(draft, {
        module: 'finance',
        action: 'FINANCE_IMPORT_MOCK_STATEMENTS',
        operator: action.operator ?? '财务会计',
        summary: `导入批次 ${batchNo} 平台资金流水 ${importedCount} 条，并按收支规则完成佣金SKU分摊`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'STATEMENTS_IMPORTED',
          importedCount > 0
            ? `已模拟导入 ${importedCount} 条平台实收/佣金流水（批次 ${batchNo}）并完成SKU费用分摊`
            : '当前所有未核销应收单均已有对应平台流水，无需重复导入',
          { data: { importedCount, batchNo } },
        ),
      };
    }

    case 'FINANCE_RUN_AUTO_RECONCILE': {
      // 仅纳入已审核（AUDITED）且未关账的应收/应退单，按 (periodMonth, shopId, platformOrderNo) 分组防止跨月串账
      const targetBills = draft.finance.receivableBills.filter(
        (b) =>
          !b.closed &&
          b.auditStatus === 'AUDITED' &&
          (!action.periodMonth || b.periodMonth === action.periodMonth),
      );

      const groups = new Map<string, ReceivableBill[]>();
      for (const bill of targetBills) {
        const key = `${bill.periodMonth}::${bill.shopId}::${bill.platformOrderNo}`;
        const list = groups.get(key) ?? [];
        list.push(bill);
        groups.set(key, list);
      }

      const tolerance = draft.ops.settings.reconcileToleranceCents ?? 0;
      let matchedCount = 0;
      let diffCount = 0;

      for (const bills of groups.values()) {
        const first = bills[0];
        const existingRec = draft.finance.reconciliations.find(
          (r) =>
            r.periodMonth === first.periodMonth &&
            r.shopId === first.shopId &&
            r.platformOrderNo === first.platformOrderNo &&
            !r.closed,
        );
        if (existingRec && existingRec.status === 'MANUALLY_CLOSED') {
          continue;
        }

        // 仅纳入同账期且已审核（AUDITED）的平台资金流水
        const statements = draft.finance.statementBills.filter(
          (s) =>
            s.auditStatus === 'AUDITED' &&
            s.periodMonth === first.periodMonth &&
            s.shopId === first.shopId &&
            s.platformOrderNo === first.platformOrderNo,
        );

        const arSum = bills
          .filter((b) => b.direction === 'AR')
          .reduce((s, b) => s + b.totalAmountCents, 0);
        const apSum = bills
          .filter((b) => b.direction === 'AP_REFUND')
          .reduce((s, b) => s + b.totalAmountCents, 0);
        const expectedNetCents = arSum - apSum;

        const goodsStatements = statements.filter(
          (s) => s.billCategory === 'GOODS_RECEIPT' || s.billCategory === 'GOODS_REFUND',
        );
        const feeStatements = statements.filter(
          (s) =>
            s.billCategory === 'PLATFORM_COMMISSION' ||
            s.billCategory === 'PROMO_FEE' ||
            s.billCategory === 'FREIGHT_INSURANCE' ||
            s.billCategory === 'INFLUENCER_COMMISSION',
        );

        const actualGoodsNetCents = goodsStatements.reduce((s, st) => s + st.amountCents, 0);
        const totalFeeCents = feeStatements.reduce((s, st) => s + Math.abs(st.amountCents), 0);
        const diffCents = actualGoodsNetCents - expectedNetCents;

        const shop = findShop(draft, first.shopId);
        const shopCommissionRateBP = shop?.commissionRateBP ?? 250;
        const commissionStmts = statements.filter(
          (s) => s.billCategory === 'PLATFORM_COMMISSION' || s.billCategory === 'INFLUENCER_COMMISSION',
        );
        const hasIndependentCommissionDiff = (() => {
          if (commissionStmts.length === 0 || arSum <= 0) return false;
          const actualCommCents = commissionStmts.reduce((s, st) => s + Math.abs(st.amountCents), 0);
          const expectedCommCents = Math.round((arSum * shopCommissionRateBP) / 10000);
          return Math.abs(actualCommCents - expectedCommCents) > Math.max(50, Math.round(arSum * 0.002));
        })();

        const logisticsDiffCents = draft.finance.logisticsBills.reduce(
          (sum, lb) =>
            sum +
            lb.waybillDetails
              .filter((w) => w.orderNo === first.orderNo && w.diffCents !== 0)
              .reduce((ws, w) => ws + w.diffCents, 0),
          0,
        );
        const hasLogisticsDiff = logisticsDiffCents !== 0;

        const goodsNetMatched =
          (goodsStatements.length > 0 || expectedNetCents === 0) &&
          Math.abs(diffCents) <= tolerance;

        // 即使货款净额平账，若独立存在平台佣金率不符或物流运费差额，仍必须判为差异待排查
        const isMatched =
          goodsNetMatched && !hasIndependentCommissionDiff && !hasLogisticsDiff;

        const diffCategory = isMatched
          ? undefined
          : hasIndependentCommissionDiff && goodsNetMatched
            ? 'COMMISSION_MISMATCH'
            : hasLogisticsDiff && goodsNetMatched
              ? 'FREIGHT_DIFF'
              : classifyReconciliationDiff({
                  bills,
                  statements,
                  expectedNetCents,
                  actualGoodsNetCents,
                  totalFeeCents,
                  diffCents,
                  shopCommissionRateBP,
                  hasLogisticsFreightDiff: hasLogisticsDiff,
                  logisticsDiffCents,
                });

        // 费用按 SKU 应收占比整数分摊回写到 AR 应收单
        const arBill = bills.find((b) => b.direction === 'AR');
        if (arBill && totalFeeCents > 0 && arBill.skuDetails.length > 0) {
          const shares = apportionCentsByWeights(
            totalFeeCents,
            arBill.skuDetails.map((d) => Math.max(1, d.receivableCents)),
          );
          arBill.skuDetails.forEach((d, idx) => {
            d.apportionedFeeCents = shares[idx] ?? 0;
          });
        }

        const recId = existingRec?.id ?? nextEntityId(draft, 'REC');
        const reconcileNo = existingRec?.reconcileNo ?? nextSequenceNo(draft, 'REC', ts);
        const recRecord: ReconciliationRecord = {
          id: recId,
          reconcileNo,
          periodMonth: first.periodMonth,
          platformOrderNo: first.platformOrderNo,
          orderId: first.orderId,
          orderNo: first.orderNo,
          shopId: first.shopId,
          receivableBillIds: bills.map((b) => b.id),
          statementBillIds: statements.map((s) => s.id),
          expectedNetCents,
          actualGoodsNetCents,
          totalFeeCents,
          diffCents,
          status: isMatched ? 'MATCHED' : 'DIFF_PENDING',
          diffCategory,
          closed: false,
          reconciledAt: ts,
        };

        if (existingRec) {
          Object.assign(existingRec, recRecord);
        } else {
          draft.finance.reconciliations.unshift(recRecord);
        }

        for (const stmt of statements) {
          stmt.matchedReconciliationId = recId;
        }
        for (const bill of bills) {
          bill.reconciliationStatus = isMatched ? 'MATCHED' : 'DIFF_PENDING';
          bill.reconciledAmountCents = isMatched ? bill.totalAmountCents : actualGoodsNetCents;
        }

        const order = draft.orders.salesOrders.find((o) => o.id === first.orderId);
        if (order) {
          order.reconciliationStatus = isMatched ? 'RECONCILED' : 'DIFF';
        }

        if (isMatched) {
          matchedCount += 1;
        } else {
          diffCount += 1;
          appendAlert(draft, {
            alertType: 'ALERT_RECONCILE_DIFF',
            severity: 'MEDIUM',
            title: `业财核销差异：${first.orderNo}（${diffCategory}）`,
            detail: `净应收 ¥${(expectedNetCents / 100).toFixed(2)} vs 净实收 ¥${(actualGoodsNetCents / 100).toFixed(2)}，差异 ¥${(diffCents / 100).toFixed(2)}`,
            refDoc: {
              docType: 'RECONCILIATION',
              docId: recId,
              docNo: reconcileNo,
              label: '核销差异单',
              statusText: 'DIFF_PENDING',
            },
            createdAt: ts,
          });
        }
      }

      appendAuditLog(draft, {
        module: 'finance',
        action: 'FINANCE_RUN_AUTO_RECONCILE',
        operator: action.operator ?? '财务核销引擎',
        summary: `执行自动核销完成：平账匹配 ${matchedCount} 笔，自动归因差异 ${diffCount} 笔`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'AUTO_RECONCILE_DONE',
          `自动核销完成：匹配平账 ${matchedCount} 笔，定位差异 ${diffCount} 笔`,
          { data: { matchedCount, diffCount } },
        ),
      };
    }

    case 'FINANCE_RESOLVE_DIFF': {
      const rec = draft.finance.reconciliations.find(
        (r) => r.id === action.reconciliationId || r.reconcileNo === action.reconciliationId,
      );
      if (!rec) {
        return { state: draft, result: failResult('RECONCILIATION_NOT_FOUND', '未找到核销记录') };
      }
      if (rec.closed) {
        return { state: draft, result: failResult('PERIOD_ALREADY_CLOSED', '该笔核销单所属账期已关账锁定，不可修改') };
      }
      if (rec.status !== 'DIFF_PENDING') {
        return { state: draft, result: failResult('NOT_DIFF_PENDING', '仅待排查差异单支持手工调账核销') };
      }

      rec.status = 'MANUALLY_CLOSED';
      rec.resolveNote = action.resolveNote;
      rec.reconciledAt = ts;

      for (const billId of rec.receivableBillIds) {
        const bill = draft.finance.receivableBills.find((b) => b.id === billId);
        if (bill) {
          bill.reconciliationStatus = 'MATCHED';
          bill.reconciledAmountCents = bill.totalAmountCents;
        }
      }

      const order = draft.orders.salesOrders.find((o) => o.id === rec.orderId);
      if (order) {
        order.reconciliationStatus = 'RECONCILED';
        appendJourneyEvent(draft, {
          orderId: order.id,
          stage: 'FINANCE_RECONCILE',
          title: `核销差异已手工调账闭环（${rec.reconcileNo}）`,
          detail: `财务调账说明：${action.resolveNote}`,
          status: 'SUCCESS',
          linkedDocs: [
            {
              docType: 'RECONCILIATION',
              docId: rec.id,
              docNo: rec.reconcileNo,
              label: '核销单',
              statusText: 'MANUALLY_CLOSED',
            },
          ],
          operator: action.operator ?? '财务主管',
          timestamp: ts,
        });
      }

      appendAuditLog(draft, {
        module: 'finance',
        action: 'FINANCE_RESOLVE_DIFF',
        operator: action.operator ?? '财务主管',
        summary: `手工调账核销差异单 ${rec.reconcileNo}：${action.resolveNote}`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('DIFF_RESOLVED', `差异单 ${rec.reconcileNo} 已完成人工调账核销`),
      };
    }

    case 'FINANCE_CLOSE_PERIOD': {
      const targetShop = action.shopId ?? 'ALL';
      const existingClosed = draft.finance.periodClosings.find(
        (p) =>
          p.periodMonth === action.periodMonth &&
          p.shopId === targetShop &&
          p.status === 'CLOSED',
      );
      if (existingClosed) {
        return {
          state: draft,
          result: failResult('PERIOD_ALREADY_CLOSED', `账期 ${action.periodMonth}（${targetShop}）已完成月度关账`),
        };
      }

      const periodRecs = draft.finance.reconciliations.filter(
        (r) =>
          r.periodMonth === action.periodMonth &&
          (targetShop === 'ALL' || r.shopId === targetShop),
      );
      const pendingDiffs = periodRecs.filter((r) => r.status === 'DIFF_PENDING');
      if (pendingDiffs.length > 0) {
        return {
          state: draft,
          result: failResult(
            'UNRESOLVED_RECONCILE_DIFFS',
            `账期 ${action.periodMonth} 尚有 ${pendingDiffs.length} 笔未处理核销差异，请全部排查调账后再执行月度关账`,
          ),
        };
      }

      const periodBills = draft.finance.receivableBills.filter(
        (b) =>
          b.periodMonth === action.periodMonth &&
          (targetShop === 'ALL' || b.shopId === targetShop),
      );
      const unreconciledBills = periodBills.filter(
        (b) => b.reconciliationStatus !== 'MATCHED',
      );
      if (unreconciledBills.length > 0) {
        return {
          state: draft,
          result: failResult(
            'UNRECONCILED_BILLS_REMAIN',
            `账期 ${action.periodMonth} 尚有 ${unreconciledBills.length} 张未完成核销的应收/应退单，请先执行自动核销与差异处理后再关账`,
          ),
        };
      }

      for (const b of periodBills) b.closed = true;
      for (const r of periodRecs) r.closed = true;

      // 统一关账前后净应收口径：AR - AP_REFUND，消除关账瞬间净额跳变
      const periodArSum = periodBills
        .filter((b) => b.direction === 'AR')
        .reduce((s, b) => s + b.totalAmountCents, 0);
      const periodApSum = periodBills
        .filter((b) => b.direction === 'AP_REFUND')
        .reduce((s, b) => s + b.totalAmountCents, 0);
      const totalReceivableCents = periodArSum - periodApSum;
      const totalActualCents = periodRecs.reduce((s, r) => s + r.actualGoodsNetCents, 0);

      const closingRecord: PeriodClosingRecord = {
        id: nextEntityId(draft, 'PCL'),
        periodMonth: action.periodMonth,
        shopId: targetShop,
        totalOrders: periodRecs.length,
        matchedCount: periodRecs.length,
        diffCount: 0,
        totalReceivableCents,
        totalActualCents,
        status: 'CLOSED',
        closedBy: action.operator ?? '财务总监',
        closedAt: ts,
      };
      draft.finance.periodClosings.unshift(closingRecord);

      appendAuditLog(draft, {
        module: 'finance',
        action: 'FINANCE_CLOSE_PERIOD',
        operator: action.operator ?? '财务总监',
        summary: `完成账期 ${action.periodMonth}（${targetShop}）月度关账锁定，共锁定 ${periodBills.length} 张应收应退单`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'PERIOD_CLOSED',
          `账期 ${action.periodMonth} 月度关账锁定成功（共锁定 ${periodBills.length} 张单据）`,
          { data: closingRecord },
        ),
      };
    }

    case 'FINANCE_ISSUE_BLUE_INVOICE': {
      const order = draft.orders.salesOrders.find(
        (o) => o.id === action.orderId || o.orderNo === action.orderId,
      );
      if (!order) {
        return { state: draft, result: failResult('ORDER_NOT_FOUND', `未找到销售订单 ${action.orderId}`) };
      }
      return issueBlueInvoiceInternal(draft, order, {
        buyerTitle: action.buyerTitle,
        buyerTaxNo: action.buyerTaxNo,
        invoiceCategory: action.invoiceCategory,
        operator: action.operator,
      });
    }

    case 'FINANCE_ISSUE_RED_INVOICE': {
      const blueInv = draft.finance.invoices.find(
        (inv) => inv.id === action.blueInvoiceId || inv.docNo === action.blueInvoiceId,
      );
      if (!blueInv) {
        return { state: draft, result: failResult('INVOICE_NOT_FOUND', `未找到蓝字发票 ${action.blueInvoiceId}`) };
      }
      return issueRedInvoiceInternal(
        draft,
        blueInv,
        action.reason ?? '售后退货/开票更正红冲',
        action.operator ?? '税务专员',
      );
    }

    case 'FINANCE_CONFIRM_REFUND_SETTLEMENT': {
      const settlement = draft.finance.refundSettlements.find(
        (s) => s.id === action.settlementId || s.settlementNo === action.settlementId,
      );
      if (!settlement) {
        return { state: draft, result: failResult('SETTLEMENT_NOT_FOUND', '未找到退款结算单') };
      }
      if (settlement.status === 'CONFIRMED') {
        return { state: draft, result: failResult('ALREADY_CONFIRMED', '该退款结算单已确认打款') };
      }
      settlement.status = 'CONFIRMED';
      settlement.confirmedAt = ts;
      settlement.operator = action.operator ?? '出纳专员';
      return {
        state: draft,
        result: okResult('REFUND_SETTLEMENT_CONFIRMED', `退款结算单 ${settlement.settlementNo} 已确认原路打款`),
      };
    }

    case 'FINANCE_SETTLE_LOGISTICS_BILL': {
      const bill = draft.finance.logisticsBills.find(
        (b) => b.id === action.billId || b.billNo === action.billId,
      );
      if (!bill) {
        return { state: draft, result: failResult('LOGISTICS_BILL_NOT_FOUND', '未找到物流运费对账单') };
      }
      if (bill.status === 'SETTLED') {
        return { state: draft, result: failResult('ALREADY_SETTLED', '该物流对账单已结算') };
      }
      bill.status = 'SETTLED';
      appendAuditLog(draft, {
        module: 'finance',
        action: 'FINANCE_SETTLE_LOGISTICS_BILL',
        operator: action.operator ?? '物流结算会计',
        summary: `确认结算 ${bill.carrierName} 运费对账单 ${bill.billNo}（实结 ¥${(bill.actualBilledFreightCents / 100).toFixed(2)}）`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('LOGISTICS_BILL_SETTLED', `物流运费对账单 ${bill.billNo} 已确认结算`),
      };
    }

    case 'FINANCE_SAVE_FEE_RULE': {
      const idx = draft.finance.feeSplitRules.findIndex((r) => r.id === action.rule.id);
      const saved = { ...action.rule, updatedAt: ts };
      if (idx >= 0) {
        draft.finance.feeSplitRules[idx] = saved;
      } else {
        draft.finance.feeSplitRules.unshift(saved);
      }
      return {
        state: draft,
        result: okResult('FEE_RULE_SAVED', `费用拆分规则「${saved.name}」已保存`),
      };
    }
  }
}
