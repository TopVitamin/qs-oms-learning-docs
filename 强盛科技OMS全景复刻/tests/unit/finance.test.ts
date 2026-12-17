import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import { applyOmsAction } from '@/engine';
import type { EInvoiceRecord, ReconciliationDiffCategory } from '@/types';

describe('financeEngine - 应收应退、费用SKU整数分摊、自动核销5类归因、关账锁定与数电蓝红票', () => {
  it('出库自动生成 AR 应收单，售后退款自动生成 AP_REFUND 应退单与退款结算单', () => {
    let state = createInitialSeedState();

    // 1. 触发 ord-10 (fo-02) WMS 出库 -> 自动生成 AR 应收单
    const shipRes = applyOmsAction(state, {
      type: 'FULFILLMENT_WMS_OUTBOUND',
      fulfillmentId: 'fo-02',
    });
    expect(shipRes.result.ok).toBe(true);
    state = shipRes.state;
    const ar = state.finance.receivableBills.find(
      (b) => b.orderId === 'ord-10' && b.direction === 'AR',
    )!;
    expect(ar).toBeDefined();
    expect(ar.totalAmountCents).toBe(39900);
    expect(ar.skuDetails.reduce((s, d) => s + d.receivableCents, 0)).toBe(ar.goodsAmountCents);

    // 2. 对已推仓未出库的 ord-11 (fo-03) 发起仅退款 -> 自动撤单并生成 AP_REFUND 与退款结算单
    const asRes = applyOmsAction(state, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-11',
        afterSalesType: 'REFUND_ONLY',
        reasonCode: 'AS_BUYER_CANCEL',
        reasonText: '测试退款生成AP_REFUND',
        refundAmountCents: 69900,
        items: [{ lineId: 'ord-11-l1', baseMaterialCode: 'QS-DOCK-USB4', qty: 1 }],
      },
    });
    expect(asRes.result.ok).toBe(true);
    state = asRes.state;
    const ap = state.finance.receivableBills.find(
      (b) => b.orderId === 'ord-11' && b.direction === 'AP_REFUND',
    )!;
    expect(ap).toBeDefined();
    expect(ap.totalAmountCents).toBe(69900);
    expect(
      state.finance.refundSettlements.some((rs) => rs.orderId === 'ord-11' && rs.status === 'CONFIRMED'),
    ).toBe(true);
  });

  it('平台流水拆解佣金按子 SKU 应收占比整数分摊（零尾差），并支持费用规则保存', () => {
    let state = createInitialSeedState();

    // 导入缺失平台流水（包含 ar-01 商旅礼盒 3 个子SKU: 32321/12799/4780，合计49900分）
    const importRes = applyOmsAction(state, {
      type: 'FINANCE_IMPORT_MOCK_STATEMENTS',
      shopId: 'SHOP-TM-01',
    });
    expect(importRes.result.ok).toBe(true);
    state = importRes.state;

    const ar01 = state.finance.receivableBills.find((b) => b.id === 'ar-01')!;
    const commStmt = state.finance.statementBills.find(
      (s) =>
        s.platformOrderNo === ar01.platformOrderNo && s.billCategory === 'PLATFORM_COMMISSION',
    )!;
    expect(commStmt).toBeDefined();
    expect(commStmt.amountCents).toBeLessThan(0);

    // 校验 3 个子 SKU 分摊的平台佣金之和严格等于佣金流水绝对值（零 1 分尾差）
    const feeSum = ar01.skuDetails.reduce((s, d) => s + d.apportionedFeeCents, 0);
    expect(feeSum).toBe(Math.abs(commStmt.amountCents));
    expect(ar01.skuDetails[0].apportionedFeeCents).toBeGreaterThan(
      ar01.skuDetails[1].apportionedFeeCents,
    );
    expect(ar01.skuDetails[1].apportionedFeeCents).toBeGreaterThan(
      ar01.skuDetails[2].apportionedFeeCents,
    );

    // 保存自定义费用拆分规则
    const feeRuleSave = applyOmsAction(state, {
      type: 'FINANCE_SAVE_FEE_RULE',
      rule: {
        id: 'fsr-custom-01',
        code: 'FEE-CUSTOM-01',
        name: '自定义促销满减拆分规则',
        shopId: 'SHOP-TM-01',
        feeType: 'PROMO_SUBSIDY',
        matchKeywords: ['满减'],
        apportionMethod: 'BY_SKU_RECEIVABLE_RATIO',
        expectedRateBP: 100,
        auditStatus: 'AUDITED',
        enabled: true,
        updatedAt: '2026-12-16T10:00:00+08:00',
      },
    });
    expect(feeRuleSave.result.ok).toBe(true);
    expect(feeRuleSave.state.finance.feeSplitRules.some((r) => r.id === 'fsr-custom-01')).toBe(
      true,
    );
  });

  it('自动核销精准匹配与全部 5 类 ReconciliationDiffCategory 自动归因，以及月度关账锁定防改', () => {
    let state = createInitialSeedState();

    // 运行全量自动核销引擎
    const recRes = applyOmsAction(state, {
      type: 'FINANCE_RUN_AUTO_RECONCILE',
      periodMonth: '2026-12',
    });
    expect(recRes.result.ok).toBe(true);
    state = recRes.state;

    // 精确匹配订单（ord-18 / ord-22 / ord-25）均为 MATCHED 且 diffCents === 0
    for (const orderId of ['ord-18', 'ord-22', 'ord-25']) {
      const rec = state.finance.reconciliations.find((r) => r.orderId === orderId)!;
      expect(rec.status).toBe('MATCHED');
      expect(rec.diffCents).toBe(0);
    }

    // 校验 5 类差异全部被自动核销引擎准确归因
    const expectedCategories: Record<string, ReconciliationDiffCategory> = {
      'ord-16': 'MISSING_STATEMENT',
      'ord-19': 'COMMISSION_MISMATCH',
      'ord-20': 'REFUND_TIMING_LAG',
      'ord-23': 'PROMO_SUBSIDY_GAP',
      'ord-24': 'FREIGHT_DIFF',
    };
    for (const [orderId, expectedCat] of Object.entries(expectedCategories)) {
      const rec = state.finance.reconciliations.find((r) => r.orderId === orderId)!;
      expect(rec.status).toBe('DIFF_PENDING');
      expect(rec.diffCategory).toBe(expectedCat);
    }

    // 尚有未处理差异时尝试月度关账 2026-12 必须严格拦截
    const closeFail = applyOmsAction(state, {
      type: 'FINANCE_CLOSE_PERIOD',
      periodMonth: '2026-12',
    });
    expect(closeFail.result.ok).toBe(false);
    expect(closeFail.result.code).toBe('UNRESOLVED_RECONCILE_DIFFS');

    // 已关账账期 2026-11 不可重复关账
    const reCloseFail = applyOmsAction(state, {
      type: 'FINANCE_CLOSE_PERIOD',
      periodMonth: '2026-11',
    });
    expect(reCloseFail.result.ok).toBe(false);
    expect(reCloseFail.result.code).toBe('PERIOD_ALREADY_CLOSED');

    // 全部差异手工调账后执行月度关账锁定
    const pendingDiffIds = state.finance.reconciliations
      .filter((r) => r.periodMonth === '2026-12' && r.status === 'DIFF_PENDING')
      .map((r) => r.id);
    for (const recId of pendingDiffIds) {
      const resolveRes = applyOmsAction(state, {
        type: 'FINANCE_RESOLVE_DIFF',
        reconciliationId: recId,
        resolveNote: '财务已核对原始凭证并手工调账平账',
      });
      expect(resolveRes.result.ok).toBe(true);
      state = resolveRes.state;
    }

    const closeOk = applyOmsAction(state, {
      type: 'FINANCE_CLOSE_PERIOD',
      periodMonth: '2026-12',
    });
    expect(closeOk.result.ok).toBe(true);
    state = closeOk.state;

    // 关账后 2026-12 全部单据 locked (closed === true)，严禁再修改核销差异
    const closedRec = state.finance.reconciliations.find((r) => r.periodMonth === '2026-12')!;
    expect(closedRec.closed).toBe(true);
    const modifyClosed = applyOmsAction(state, {
      type: 'FINANCE_RESOLVE_DIFF',
      reconciliationId: closedRec.id,
      resolveNote: '试图篡改已关账记录',
    });
    expect(modifyClosed.result.ok).toBe(false);
    expect(modifyClosed.result.code).toBe('PERIOD_ALREADY_CLOSED');

    // 确认退款结算单与物流运费账单结算
    const confirmRefund = applyOmsAction(state, {
      type: 'FINANCE_CONFIRM_REFUND_SETTLEMENT',
      settlementId: 'rs-02',
    });
    expect(confirmRefund.result.ok).toBe(true);
    const settleLog = applyOmsAction(confirmRefund.state, {
      type: 'FINANCE_SETTLE_LOGISTICS_BILL',
      billId: 'lb-03',
    });
    expect(settleLog.result.ok).toBe(true);
    expect(settleLog.state.finance.logisticsBills.find((b) => b.id === 'lb-03')?.status).toBe(
      'SETTLED',
    );
  });

  it('数电蓝票开具（不含税+税额严格等于含税总额）、防重复开票与手动/售后自动数电红冲闭环', () => {
    let state = createInitialSeedState();

    // 1. 为未开票订单 ord-16 开具数电蓝票（含商旅礼盒 3 行 13% 税率）
    const blueRes = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: 'ord-16',
      buyerTitle: '上海强盛演示科技有限公司',
      buyerTaxNo: '91310115MA1K998877',
      invoiceCategory: 'SPECIAL_E',
    });
    expect(blueRes.result.ok).toBe(true);
    state = blueRes.state;
    const blueInv = blueRes.result.data as EInvoiceRecord;
    expect(blueInv.invoiceType).toBe('BLUE');
    expect(blueInv.status).toBe('ISSUED_BLUE');
    expect(blueInv.invoiceNo).toMatch(/^\d{20}$/);
    expect(blueInv.amountExclTaxCents + blueInv.taxAmountCents).toBe(blueInv.totalAmountCents);
    expect(blueInv.totalAmountCents).toBe(49900);

    // 2. 防重复开票硬拦截
    const dupBlue = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: 'ord-16',
    });
    expect(dupBlue.result.ok).toBe(false);
    expect(dupBlue.result.code).toBe('DUPLICATE_BLUE_INVOICE');

    // 已取消订单严禁开具蓝票
    const cancelledOrder = state.orders.salesOrders.find((o) => o.status === 'CANCELLED')!;
    expect(
      applyOmsAction(state, {
        type: 'FINANCE_ISSUE_BLUE_INVOICE',
        orderId: cancelledOrder.id,
      }).result.code,
    ).toBe('ORDER_CANCELLED');

    // 3. 手动发起数电红冲闭环 + 防二次红冲
    const redRes = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_RED_INVOICE',
      blueInvoiceId: blueInv.id,
      reason: '购方抬头更正全额红冲',
    });
    expect(redRes.result.ok).toBe(true);
    state = redRes.state;
    const redInv = redRes.result.data as EInvoiceRecord;
    expect(redInv.invoiceType).toBe('RED');
    expect(redInv.status).toBe('RED_ISSUED');
    expect(redInv.totalAmountCents).toBe(-49900);
    expect(redInv.amountExclTaxCents + redInv.taxAmountCents).toBe(redInv.totalAmountCents);
    expect(state.finance.invoices.find((i) => i.id === blueInv.id)?.status).toBe('REVERSED_BY_RED');

    // 二次红冲必须拦截
    expect(
      applyOmsAction(state, {
        type: 'FINANCE_ISSUE_RED_INVOICE',
        blueInvoiceId: blueInv.id,
      }).result.code,
    ).toBe('BLUE_INVOICE_NOT_REVERSIBLE');

    // 4. 售后全额退款自动触发已开蓝票数电红冲（先为 ord-10 开蓝票 -> 发起仅退款拦截撤单）
    const blue10 = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: 'ord-10',
    });
    expect(blue10.result.ok).toBe(true);
    state = blue10.state;
    const blue10Id = (blue10.result.data as EInvoiceRecord).id;

    const autoRedAs = applyOmsAction(state, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-10',
        afterSalesType: 'REFUND_ONLY',
        reasonCode: 'AS_BUYER_CANCEL',
        reasonText: '全额退款自动红冲闭环验证',
        refundAmountCents: 39900,
        items: [{ lineId: 'ord-10-l1', baseMaterialCode: 'QS-GAN-140W', qty: 1 }],
      },
    });
    expect(autoRedAs.result.ok).toBe(true);
    expect(autoRedAs.state.finance.invoices.find((i) => i.id === blue10Id)?.status).toBe(
      'REVERSED_BY_RED',
    );
    expect(
      autoRedAs.state.finance.invoices.some(
        (i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === blue10Id,
      ),
    ).toBe(true);
  });
});
