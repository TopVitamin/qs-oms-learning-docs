import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialSeedState } from '@/data';
import {
  applyOmsAction,
  deductFefoBatches,
  recalculateDemandWeeks,
  redactSensitiveInput,
  SimulatorTimerRegistry,
  verifyInventoryConservation,
} from '@/engine';
import { inferDocTypeFromNo } from '@/hooks/useDocDrawerSync';
import { buildCsvContent } from '@/lib/csvExport';
import { parseSafeYuanToCents } from '@/lib/format';
import { TooltipProvider } from '@/components/ui';
import { StoreO2oBoardPage } from '@/pages/fulfillment/StoreO2oBoardPage';
import { selectSalesChannelReport } from '@/store/selectors';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AiPendingWriteAction, EInvoiceRecord } from '@/types';

afterEach(() => {
  vi.useRealTimers();
  SimulatorTimerRegistry.clearAll();
});

describe('Wave 1 & Wave 2 深度走查回归测试集（P3-05）', () => {
  it('P1-05：同单跨 SKU 互换 SN 必须触发 QC_SN_MISMATCH，绝不误标他单/在库正品 SN 为 VOID，且拦截小数质检数量', () => {
    const state = createInitialSeedState();
    // ord-19 同时购买了 QS-GAN-140W (SN-QSGAN140-2612-90005) 与 QS-DOCK-USB4 (SN-QSDOCK4-2612-90006)
    // as-03 申请退货的是 QS-DOCK-USB4，故意拿同单另一 SKU QS-GAN-140W 的 SN 去扫码
    const swapRes = applyOmsAction(state, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 1,
          defectiveQty: 0,
          scannedSn: 'SN-QSGAN140-2612-90005',
        },
      ],
    });
    expect(swapRes.result.ok).toBe(true);
    expect(swapRes.result.code).toBe('QC_SN_MISMATCH_BLOCKED');
    expect(swapRes.state.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe(
      'QC_SN_MISMATCH',
    );

    // 扫入一个属于仓库在库正品的无关 SN，触发 SN_MISMATCH 时不得将该无关在库 SN 标为 VOID
    const inStockForeignSn = state.inventory.snItems.find(
      (s) => s.status === 'IN_STOCK' && !s.boundOrderId,
    )!;
    const foreignRes = applyOmsAction(state, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 1,
          defectiveQty: 0,
          scannedSn: inStockForeignSn.snCode,
        },
      ],
    });
    expect(foreignRes.result.code).toBe('QC_SN_MISMATCH_BLOCKED');
    expect(
      foreignRes.state.inventory.snItems.find((s) => s.snCode === inStockForeignSn.snCode)?.status,
    ).toBe('IN_STOCK');

    // 小数质检数必须被引擎拒绝且库存不变
    const decimalRes = applyOmsAction(state, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 0.5,
          defectiveQty: 0,
          scannedSn: 'SN-QSDOCK4-2612-90006',
        },
      ],
    });
    expect(decimalRes.result.ok).toBe(false);
    expect(decimalRes.result.code).toBe('INVALID_QC_QTY');
  });

  it('P1-07：部分退款与直赔不触发全额红冲；部分红冲后再全额红冲严控 <= 100% 余额；重开蓝票扣除已确认退款额', () => {
    let state = createInitialSeedState();

    // 1. 先为 ord-16 (实付 49900 分) 开蓝票
    const blue1 = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: 'ord-16',
    });
    expect(blue1.result.ok).toBe(true);
    state = blue1.state;
    const blueInv = blue1.result.data as EInvoiceRecord;
    expect(blueInv.totalAmountCents).toBe(49900);

    // 2. 发起 5000 分小额直赔（COMPENSATE）→ 审批完成后不触发自动红冲，蓝票仍为 ISSUED_BLUE
    const compCreate = applyOmsAction(state, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-16',
        afterSalesType: 'COMPENSATE',
        reasonCode: 'AS_DAMAGED_PACKAGE',
        reasonText: '包装微损直赔50元',
        refundAmountCents: 5000,
        items: [{ lineId: 'ord-16-l1', baseMaterialCode: 'QS-GAN-140W', qty: 1 }],
      },
    });
    expect(compCreate.result.ok).toBe(true);
    state = compCreate.state;
    const compAsId = (compCreate.result.data as { id: string }).id;
    const compApprove = applyOmsAction(state, {
      type: 'AFTERSALES_APPROVE',
      afterSalesId: compAsId,
    });
    expect(compApprove.result.ok).toBe(true);
    state = compApprove.state;
    expect(state.finance.invoices.find((i) => i.id === blueInv.id)?.status).toBe('ISSUED_BLUE');
    expect(
      state.finance.invoices.filter(
        (i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === blueInv.id,
      ),
    ).toHaveLength(0);

    // 3. 模拟已存在一笔 20000 分部分红票后，再点击全额红冲 → 仅红冲剩余 29900 分，总冲红严格等于 49900 分（100%）
    state.finance.invoices.unshift({
      ...blueInv,
      id: 'inv-partial-test-1',
      docNo: 'INV-20261216-9901',
      invoiceNo: '26440326121600999901',
      invoiceType: 'RED',
      relatedBlueInvoiceId: blueInv.id,
      amountExclTaxCents: -17699,
      taxAmountCents: -2301,
      totalAmountCents: -20000,
      status: 'RED_ISSUED',
    });
    const fullRedAfterPartial = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_RED_INVOICE',
      blueInvoiceId: blueInv.id,
      reason: '冲红剩余全部余额',
    });
    expect(fullRedAfterPartial.result.ok).toBe(true);
    state = fullRedAfterPartial.state;
    const remainRed = fullRedAfterPartial.result.data as EInvoiceRecord;
    expect(remainRed.totalAmountCents).toBe(-29900);
    const totalRedAbs = state.finance.invoices
      .filter((i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === blueInv.id)
      .reduce((s, i) => s + Math.abs(i.totalAmountCents), 0);
    expect(totalRedAbs).toBe(49900);
    expect(state.finance.invoices.find((i) => i.id === blueInv.id)?.status).toBe('REVERSED_BY_RED');

    // 4. 原蓝票冲红后重开蓝票：必须扣减此前已确认的 5000 分退款，重开金额为 44900 分而非 49900 分
    const reissue = applyOmsAction(state, {
      type: 'FINANCE_ISSUE_BLUE_INVOICE',
      orderId: 'ord-16',
    });
    expect(reissue.result.ok).toBe(true);
    const newBlue = reissue.result.data as EInvoiceRecord;
    expect(newBlue.totalAmountCents).toBe(44900);
    expect(newBlue.amountExclTaxCents + newBlue.taxAmountCents).toBe(44900);
  });

  it('P2-04 & P2-05 & P2-06 & P2-07：小总量周需求保和、供给不双扣且扣冻结、多车累计排车额度与重复 SKU 库存校验', () => {
    // P2-07：月需求 3 件按 [2000, 2000, 2000, 2000, 2000] 拆分之和必须严格 === 3（禁止四舍五入变成 4）
    const smallWeeks = recalculateDemandWeeks(3, [2000, 2000, 2000, 2000, 2000]);
    expect(smallWeeks.reduce((s, w) => s + w.plannedQty, 0)).toBe(3);

    const smallWeeksUneven = recalculateDemandWeeks(3, [1800, 1800, 1800, 1800, 2800]);
    expect(smallWeeksUneven.reduce((s, w) => s + w.plannedQty, 0)).toBe(3);

    // P2-06：同批次计划对同一门店拆两车累加超核准量必须被拦截
    let state = createInitialSeedState();
    // 先生成一个全新批次计划（选现货充足的 QS-GAN-140W），明确拿到某门店核准量
    const freshPlanRes = applyOmsAction(state, {
      type: 'ALLOCATION_RUN_BATCH_ENGINE',
      month: '2026-12',
      fromWarehouseId: 'WH-EC-SH',
      baseMaterialCode: 'QS-GAN-140W',
    });
    expect(freshPlanRes.result.ok).toBe(true);
    state = freshPlanRes.state;
    const freshBp = freshPlanRes.result.data as {
      id: string;
      storeAllocations: Array<{ storeWarehouseId: string; allocatedQty: number }>;
    };
    const targetStore = freshBp.storeAllocations.find((s) => s.allocatedQty >= 10)!;
    const firstLeg = Math.max(1, Math.min(20, Math.floor(targetStore.allocatedQty * 0.6)));
    const secondLegExceed = targetStore.allocatedQty - firstLeg + 5;

    const car1 = applyOmsAction(state, {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
      payload: {
        batchPlanId: freshBp.id,
        fromWarehouseId: 'WH-EC-SH',
        toWarehouseId: targetStore.storeWarehouseId,
        shipDate: '2026-12-20',
        vehicleType: 'TRUCK_9M6',
        lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: firstLeg }],
      },
    });
    expect(car1.result.ok).toBe(true);
    state = car1.state;

    // 再排第二车使同门店累计排车量超出核准上限，必须拦截
    const car2Over = applyOmsAction(state, {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
      payload: {
        batchPlanId: freshBp.id,
        fromWarehouseId: 'WH-EC-SH',
        toWarehouseId: targetStore.storeWarehouseId,
        shipDate: '2026-12-21',
        vehicleType: 'TRUCK_9M6',
        lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: secondLegExceed }],
      },
    });
    expect(car2Over.result.ok).toBe(false);
    expect(car2Over.result.code).toBe('VEHICLE_VALIDATION_FAILED');

    // 同车重复传 2 行相同 SKU 试图合计超过仓内可用量必须拦截
    const ecPbInv = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-PB-20K',
    )!;
    const halfPlusOne = Math.floor(ecPbInv.availableQty / 2) + 1;
    const dupLineOver = applyOmsAction(state, {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
      payload: {
        fromWarehouseId: 'WH-EC-SH',
        toWarehouseId: 'WH-ST-SH',
        shipDate: '2026-12-22',
        vehicleType: 'TRUCK_9M6',
        lines: [
          { baseMaterialCode: 'QS-PB-20K', qty: halfPlusOne },
          { baseMaterialCode: 'QS-PB-20K', qty: halfPlusOne },
        ],
      },
    });
    expect(dupLineOver.result.ok).toBe(false);
    expect(dupLineOver.result.code).toBe('VEHICLE_VALIDATION_FAILED');

    // P2-04：供给计算直接使用 availableQty + inTransitQty，正确扣减 frozenQty 且不双扣 openDoQty
    const ecGanInv = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!;
    const freezeRes = applyOmsAction(state, {
      type: 'INVENTORY_MANUAL_FREEZE',
      logicalWarehouseId: ecGanInv.logicalWarehouseId,
      baseMaterialCode: ecGanInv.baseMaterialCode,
      qty: 10,
      campaignName: '质量抽检冻结验证调拨供给扣减',
    });
    expect(freezeRes.result.ok).toBe(true);
    const invAfterFreeze = freezeRes.state.inventory.logicalInventories.find(
      (li) => li.id === ecGanInv.id,
    )!;
    const batchRun = applyOmsAction(freezeRes.state, {
      type: 'ALLOCATION_RUN_BATCH_ENGINE',
      month: '2026-12',
      fromWarehouseId: 'WH-EC-SH',
      baseMaterialCode: 'QS-GAN-140W',
    });
    expect(batchRun.result.ok).toBe(true);
    const plan = batchRun.result.data as { allocatableStockQty: number };
    expect(plan.allocatableStockQty).toBe(invAfterFreeze.availableQty + invAfterFreeze.inTransitQty);
  });

  it('P1-03 & P2-08 & P2-09：AI 吊销写权限跨入口引擎层拦截并保留审计，令牌过期状态持久化，自由文本深度脱敏', () => {
    let state = createInitialSeedState();

    // 1. 先以管理员身份发起写指令生成 Prepare 提案
    const prep = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '释放全部Hold暂存订单',
    });
    expect(prep.result.ok).toBe(true);
    state = prep.state;
    const pending = (prep.result.data as { pendingAction: AiPendingWriteAction }).pendingAction;

    // 2. 吊销 ROLE-SUPER-ADMIN 的 AI 写权限（canApproveAiWrite: false）
    const superAdmin = state.ops.roles.find((r) => r.id === 'ROLE-SUPER-ADMIN')!;
    const revokeRes = applyOmsAction(state, {
      type: 'RBAC_SAVE_ROLE',
      role: { ...superAdmin, canApproveAiWrite: false },
    });
    expect(revokeRes.result.ok).toBe(true);
    state = revokeRes.state;

    // 3. 模拟顶栏抽屉未传 roleId 直接发写指令 → 必须被引擎拦截且 DENIED 审计落库不回滚
    const auditBefore = state.ops.aiAuditLogs.length;
    const blockedPrompt = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '执行全量自动核销',
    });
    expect(blockedPrompt.result.ok).toBe(false);
    expect(blockedPrompt.result.code).toBe('AI_WRITE_PERMISSION_DENIED');
    expect(blockedPrompt.persistOnFailure).toBe(true);
    expect(blockedPrompt.state.ops.aiAuditLogs.length).toBe(auditBefore + 1);
    expect(blockedPrompt.state.ops.aiAuditLogs[0].status).toBe('DENIED');

    // 4. 试图确认之前的提案 → 同样被引擎层拦截并写入 DENIED 审计
    const blockedConfirm = applyOmsAction(blockedPrompt.state, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: pending.id,
      token: pending.token,
    });
    expect(blockedConfirm.result.ok).toBe(false);
    expect(blockedConfirm.result.code).toBe('AI_WRITE_PERMISSION_DENIED');
    expect(blockedConfirm.persistOnFailure).toBe(true);

    // 5. 恢复权限后测试令牌超时 → EXPIRED 状态与审计必须持久化落库
    let restored = applyOmsAction(blockedConfirm.state, {
      type: 'RBAC_SAVE_ROLE',
      role: { ...superAdmin, canApproveAiWrite: true },
    }).state;
    const targetPending = restored.ops.aiPendingActions.find((a) => a.id === pending.id)!;
    targetPending.expiresAt = new Date(Date.now() - 5000).toISOString();

    const expiredConfirm = applyOmsAction(restored, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: pending.id,
      token: pending.token,
    });
    expect(expiredConfirm.result.ok).toBe(false);
    expect(expiredConfirm.result.code).toBe('CONFIRM_TOKEN_EXPIRED');
    expect(expiredConfirm.persistOnFailure).toBe(true);
    expect(
      expiredConfirm.state.ops.aiPendingActions.find((a) => a.id === pending.id)?.status,
    ).toBe('EXPIRED');
    expect(expiredConfirm.state.ops.aiAuditLogs[0].status).toBe('EXPIRED');

    // 6. P2-09：单字符邮箱、中文地址、姓名、成本底价深度脱敏，且查单未命中时不回显原明文
    const red = redactSensitiveInput(
      '收件人：张明远，地址上海市浦东新区张江高科技园区科苑路88号，邮箱 a@b.com，采购底价:185',
    );
    expect(red.maskedText).not.toContain('张明远');
    expect(red.maskedText).not.toContain('科苑路88号');
    expect(red.maskedText).not.toContain('a@b.com');
    expect(red.maskedText).toContain('a***@b.com');
    expect(red.maskedText).toContain('[COST_REDACTED]');
  });

  it('P2-10：门店 O2O 看板执行 Store.resetAll() 后 resetEpoch 递增，SLA 倒计时定时器自动重建并持续递减', () => {
    vi.useFakeTimers();
    useOmsStore.getState().resetAll();

    const { container } = render(
      <TooltipProvider>
        <MemoryRouter>
          <StoreO2oBoardPage />
        </MemoryRouter>
      </TooltipProvider>,
    );

    const epochBefore = useUiStore.getState().resetEpoch;
    expect(SimulatorTimerRegistry.activeCount).toBeGreaterThanOrEqual(1);

    // 停留页面期间执行一键纯净重置（会清空 SimulatorTimerRegistry 并递增 resetEpoch）
    act(() => {
      useOmsStore.getState().resetAll();
    });
    expect(useUiStore.getState().resetEpoch).toBe(epochBefore + 1);
    // 重置后 StoreO2oBoardPage 必须自动重新注册 SLA 秒级倒计时器
    expect(SimulatorTimerRegistry.activeCount).toBeGreaterThanOrEqual(1);

    const textBeforeTick = container.textContent ?? '';
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    const textAfterTick = container.textContent ?? '';
    expect(textAfterTick).not.toBe(textBeforeTick);
  });

  it('P1-04 & P1-10 & P1-11 & P1-12 & P1-14 & P1-16 & P1-17 & P2-16 & P2-19：核心状态机守恒、渠道开关、报表口径与工具安全回归', () => {
    let state = createInitialSeedState();

    // P1-04：补寄金额填 0 或 1 分不能绕过标准价守卫
    const reshipBypass = applyOmsAction(state, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-18', // 实付 64800
        afterSalesType: 'RESHIP',
        reasonCode: 'AS_DAMAGED_PACKAGE',
        reasonText: '测试补寄填1分绕过',
        refundAmountCents: 1,
        items: [{ lineId: 'ord-18-l1', baseMaterialCode: 'QS-DOCK-USB4', qty: 2 }], // 标准价 69900 * 2 = 139800 > 64800
      },
    });
    expect(reshipBypass.result.ok).toBe(false);
    expect(reshipBypass.result.code).toBe('RESHIP_AMOUNT_EXCEEDED');

    // P1-16：关闭店铺 reverseAutoRefundEnabled 后售后不再自动审单放行，进入人工审核队列
    const ord10 = state.orders.salesOrders.find((o) => o.id === 'ord-10')!;
    const ord10ShopCfg = state.ops.channelConfigs.find(
      (c) => c.targetType === 'SHOP' && c.targetId === ord10.shopId,
    )!;
    const disableAutoAs = applyOmsAction(state, {
      type: 'CHANNEL_CONFIG_SAVE',
      config: { ...ord10ShopCfg, reverseAutoRefundEnabled: false },
    });
    expect(disableAutoAs.result.ok).toBe(true);
    const asManual = applyOmsAction(disableAutoAs.state, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-10',
        afterSalesType: 'REFUND_ONLY',
        reasonCode: 'AS_BUYER_CANCEL',
        reasonText: '关闭店铺逆向自动开关后测试',
        refundAmountCents: 39900,
        items: [{ lineId: 'ord-10-l1', baseMaterialCode: 'QS-GAN-140W', qty: 1 }],
      },
    });
    expect(asManual.result.ok).toBe(true);
    expect(asManual.result.code).toBe('AFTERSALES_CREATED');
    expect((asManual.result.data as { status: string }).status).toBe('PENDING_MANUAL_AUDIT');

    // P1-10：履约单撤回后清空订单行 assignedLogicalWarehouseId，主单取消不再二次释库错扣他单预占
    const fo02 = state.orders.fulfillments.find((f) => f.id === 'fo-02')!;
    const cancelFo = applyOmsAction(state, {
      type: 'FULFILLMENT_REQUEST_CANCEL',
      fulfillmentId: fo02.id,
      reason: '测试撤单释库不残留',
    });
    expect(cancelFo.result.ok).toBe(true);
    const invAfterFoCancel = cancelFo.state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === fo02.logicalWarehouseId && li.baseMaterialCode === 'QS-GAN-140W',
    )!;
    const cancelOrd = applyOmsAction(cancelFo.state, {
      type: 'ORDER_CANCEL',
      orderId: fo02.orderId,
      reason: '履约单已撤回后再取消主单',
    });
    expect(cancelOrd.result.ok).toBe(true);
    const invAfterOrdCancel = cancelOrd.state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === fo02.logicalWarehouseId && li.baseMaterialCode === 'QS-GAN-140W',
    )!;
    expect(invAfterOrdCancel.reservedQty).toBe(invAfterFoCancel.reservedQty);
    expect(verifyInventoryConservation(cancelOrd.state).ok).toBe(true);

    // P1-12：FEFO 必须过滤已过期批次（remainingDaysUntil <= 0）
    const expiredState = createInitialSeedState();
    const firstPbBatch = expiredState.inventory.batches.find(
      (b) => b.baseMaterialCode === 'QS-PB-20K' && b.logicalWarehouseId === 'LW-EC-SH-GOOD',
    )!;
    firstPbBatch.expiryDate = '2020-01-01'; // 设为已过期
    const fefoRes = deductFefoBatches(expiredState, {
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-PB-20K',
      qty: 1,
      refDoc: { docType: 'FULFILLMENT', docId: 'fo-test', docNo: 'FO-TEST-0001', label: '测试履约单' },
    });
    expect(fefoRes.deductedBatches.every((b) => b.batchNo !== firstPbBatch.batchNo)).toBe(true);

    // P1-14：WMS 缺 SN 的失败出库回传（wmsq-05）重试不得自动补码洗白，且 FAILED 状态持久化；盘点结果（wmsq-04）真实调账
    const wmsMissingSn = applyOmsAction(state, {
      type: 'INTEGRATION_CONVERT_WMS_RESULT',
      resultId: 'wmsq-05',
    });
    expect(wmsMissingSn.result.ok).toBe(false);
    expect(wmsMissingSn.result.code).toBe('MISSING_WMS_SN_CODES');
    expect(wmsMissingSn.persistOnFailure).toBe(true);

    const cblBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-CBL-240W',
    )!.onHandQty;
    const wmsStocktake = applyOmsAction(state, {
      type: 'INTEGRATION_CONVERT_WMS_RESULT',
      resultId: 'wmsq-04',
    });
    expect(wmsStocktake.result.ok).toBe(true);
    const cblAfter = wmsStocktake.state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-CBL-240W',
    )!.onHandQty;
    expect(cblAfter).toBe(cblBefore - 2);

    // P1-17：报表净销口径不双重扣减已取消订单
    const reportState = createInitialSeedState();
    const cancelledOrd = reportState.orders.salesOrders.find((o) => o.status === 'CANCELLED')!;
    const beforeReport = selectSalesChannelReport(reportState);
    reportState.finance.receivableBills.unshift({
      id: 'ap-cancelled-test',
      billNo: 'AP-20261216-9999',
      direction: 'AP_REFUND',
      orderId: cancelledOrd.id,
      orderNo: cancelledOrd.orderNo,
      platformOrderNo: cancelledOrd.platformOrderNo,
      shopId: cancelledOrd.shopId,
      platform: cancelledOrd.platform,
      periodMonth: '2026-12',
      goodsAmountCents: cancelledOrd.paidAmountCents,
      freightAmountCents: 0,
      discountAmountCents: 0,
      totalAmountCents: cancelledOrd.paidAmountCents,
      reconciledAmountCents: 0,
      skuDetails: [],
      auditStatus: 'AUDITED',
      reconciliationStatus: 'MATCHED',
      closed: false,
      createdAt: '2026-12-16T10:00:00+08:00',
    });
    const afterReport = selectSalesChannelReport(reportState);
    expect(afterReport.netSalesCents).toBe(beforeReport.netSalesCents);

    // P2-16：前缀推断精准区分 REC- / JDL / ST- / STK-
    expect(inferDocTypeFromNo('REC-20261215-0001')).toBe('RECONCILIATION');
    expect(inferDocTypeFromNo('JDL9910203040')).toBe('PACKAGE');
    expect(inferDocTypeFromNo('ST-ALI-20261215-001')).toBe('STATEMENT_BILL');
    expect(inferDocTypeFromNo('STK-20261214-0001')).toBe('STOCK_DOC');

    // P2-19：CSV 导出防范公式注入
    const csv = buildCsvContent(
      [{ name: '=CMD()', amount: 100, note: '+SUM(A1:A2)' }],
      [
        { header: '名称', accessor: (r) => r.name },
        { header: '金额', accessor: (r) => r.amount },
        { header: '备注', accessor: (r) => r.note },
      ],
    );
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'+SUM(A1:A2)");
  });

  it('GPT深度审计Wave 1-3核心状态机与数据边界回归：安全金额、预售尾款Hold拦截、批次扣留同步与支付合计校验', () => {
    // 1. 安全金额解析器：拦截 1e307 溢出、空串、负值，且允许合法 0
    expect(parseSafeYuanToCents('1e307').ok).toBe(false);
    expect(parseSafeYuanToCents('').empty).toBe(true);
    expect(parseSafeYuanToCents('-10').ok).toBe(false);
    expect(parseSafeYuanToCents('-10', { allowNegative: true })).toMatchObject({
      ok: true,
      cents: -1000,
    });
    expect(parseSafeYuanToCents('0')).toMatchObject({ ok: true, cents: 0 });

    const state = createInitialSeedState();

    // 2. 待付预售尾款订单（SO-20261216-0003）未付尾款禁止释放；登记付清尾款后应放行成功
    const presaleOrder = state.orders.salesOrders.find((o) => o.orderNo === 'SO-20261216-0003');
    expect(presaleOrder).toBeDefined();
    const releasePresale = applyOmsAction(state, {
      type: 'ORDER_RELEASE_HOLD',
      orderId: presaleOrder!.id,
    });
    expect(releasePresale.result.ok).toBe(false);
    expect(releasePresale.result.code).toBe('PRESALE_BALANCE_UNPAID');

    const paidPresaleState = structuredClone(state);
    const paidTarget = paidPresaleState.orders.salesOrders.find((o) => o.id === presaleOrder!.id)!;
    paidTarget.presaleBalancePaid = true;
    const releaseAfterPay = applyOmsAction(paidPresaleState, {
      type: 'ORDER_RELEASE_HOLD',
      orderId: paidTarget.id,
    });
    expect(releaseAfterPay.result.ok).toBe(true);

    // 3. 普通已付款手工单支付流水合计与订单实付不一致必须拦截
    const mismatchPay = applyOmsAction(state, {
      type: 'CREATE_MANUAL_ORDER',
      payload: {
        shopId: 'SHOP-TM-01',
        orderType: 'NORMAL',
        buyerName: '测试买家',
        buyerPhone: '13800138000',
        receiverName: '测试买家',
        receiverProvince: '上海市',
        receiverCity: '上海市',
        receiverDistrict: '浦东新区',
        receiverAddress: '上海市浦东新区测试路1号',
        items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 1 }],
        paymentRecords: [
          {
            id: 'pay-mismatch-1',
            paymentNo: 'PAY-MISMATCH-1',
            method: 'ALIPAY',
            amountCents: 100,
            paidAt: new Date().toISOString(),
          },
        ],
      },
    });
    expect(mismatchPay.result.ok).toBe(false);
    expect(mismatchPay.result.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    // 4. 批次扣留同步更新 batch.detainedQty，释放后精确回冲且六口径保持守恒
    const targetBatch = state.inventory.batches.find((b) => b.qty - b.detainedQty >= 2);
    expect(targetBatch).toBeDefined();
    const origDetained = targetBatch!.detainedQty;
    const detainRes = applyOmsAction(state, {
      type: 'INVENTORY_MANUAL_FREEZE',
      logicalWarehouseId: targetBatch!.logicalWarehouseId,
      baseMaterialCode: targetBatch!.baseMaterialCode,
      qty: 2,
      batchId: targetBatch!.id,
      batchNo: targetBatch!.batchNo,
      campaignName: '质检抽检扣留回归',
    });
    expect(detainRes.result.ok).toBe(true);
    const detainedBatch = detainRes.state.inventory.batches.find((b) => b.id === targetBatch!.id)!;
    expect(detainedBatch.detainedQty).toBe(origDetained + 2);
    const stockDocId = detainRes.result.primaryDoc!.docId;
    expect(
      detainRes.state.inventory.stockDocuments.find((d) => d.id === stockDocId)?.docType,
    ).toBe('BATCH_DETAIN');

    const releaseRes = applyOmsAction(detainRes.state, {
      type: 'INVENTORY_RELEASE_FREEZE',
      stockDocId,
    });
    expect(releaseRes.result.ok).toBe(true);
    const releasedBatch = releaseRes.state.inventory.batches.find((b) => b.id === targetBatch!.id)!;
    expect(releasedBatch.detainedQty).toBe(origDetained);
    expect(verifyInventoryConservation(releaseRes.state).ok).toBe(true);
  });

  it('零遗留收口边界回归：采购退货不误扣销售预占、WMS实发/实收防绕过、日结同口径与盘点单防双过账', () => {
    // 1. 采购退货出库（skipReserved: true）不得扣减销售预占 reservedQty，同时保持六口径守恒
    const state = createInitialSeedState();
    const targetInv = state.inventory.logicalInventories.find(
      (li) =>
        li.logicalWarehouseId === 'LW-EC-SH-GOOD' &&
        li.reservedQty > 0 &&
        li.availableQty >= 2,
    );
    expect(targetInv).toBeDefined();
    const origReserved = targetInv!.reservedQty;
    const origAvail = targetInv!.availableQty;
    const origOnHand = targetInv!.onHandQty;

    const prState = structuredClone(state);
    prState.supplyPromo.purchaseReturns.unshift({
      ...prState.supplyPromo.purchaseReturns[0],
      id: 'pret-reg-01',
      returnNo: 'PRET-REG-0001',
      poId: '',
      poNo: '',
      fromWarehouseId: 'WH-EC-SH',
      fromLogicalWarehouseId: 'LW-EC-SH-GOOD',
      reason: '采购退货防误扣销售预占回归',
      status: 'APPROVED',
      totalAmountCents: 10000,
      lines: [
        {
          baseMaterialCode: targetInv!.baseMaterialCode,
          returnQty: 1,
          shippedQty: 0,
          unitCostCents: 10000,
        },
      ],
      createdAt: new Date().toISOString(),
    });
    const compPr = applyOmsAction(prState, {
      type: 'PURCHASE_RETURN_COMPLETE',
      returnId: 'pret-reg-01',
    });
    expect(compPr.result.ok).toBe(true);
    const afterPrInv = compPr.state.inventory.logicalInventories.find((li) => li.id === targetInv!.id)!;
    expect(afterPrInv.reservedQty).toBe(origReserved);
    expect(afterPrInv.availableQty).toBe(origAvail - 1);
    expect(afterPrInv.onHandQty).toBe(origOnHand - 1);
    expect(verifyInventoryConservation(compPr.state).ok).toBe(true);

    // 2. WMS 实绩回传实发数量不匹配必须拦截，禁止绕过核验直接全量整单完结
    const pendingFo = state.orders.fulfillments.find(
      (fo) =>
        fo.fulfillmentNodeType === 'WAREHOUSE' &&
        fo.status !== 'SHIPPED' &&
        fo.status !== 'CANCELLED',
    );
    expect(pendingFo).toBeDefined();
    const foTotalQty = pendingFo!.items.reduce((s, it) => s + it.qty, 0);
    const wmsState = structuredClone(state);
    wmsState.ops.wmsResultQueue.unshift({
      id: 'wmsres-reg-01',
      resultNo: 'WMSRES-REG-0001',
      category: 'SHIPMENT_OUTBOUND',
      warehouseId: pendingFo!.physicalWarehouseId,
      sourceDocNo: pendingFo!.fulfillmentNo,
      sourceDocType: 'FULFILLMENT',
      expectedQty: foTotalQty,
      actualQty: foTotalQty + 99,
      convertStatus: 'PENDING',
      receivedAt: new Date().toISOString(),
      rawJson: '{"source":"regression"}',
    });
    const shortShipConvert = applyOmsAction(wmsState, {
      type: 'INTEGRATION_CONVERT_WMS_RESULT',
      resultId: 'wmsres-reg-01',
    });
    expect(shortShipConvert.result.ok).toBe(false);
    expect(shortShipConvert.result.code).toBe('WMS_OUTBOUND_QTY_MISMATCH');

    // 3. WMS 日结对账生成良品逻辑仓口径盘点草稿，从任一入口过账后另一入口禁止重复过账
    const reconRes = applyOmsAction(state, {
      type: 'INVENTORY_WMS_RECONCILE',
      physicalWarehouseId: 'WH-EC-SH',
    });
    expect(reconRes.result.ok).toBe(true);
    const reconState = reconRes.state;
    const reconRec = reconState.inventory.wmsReconcileRecords.find(
      (r) => r.status === 'DIFF_PENDING' && Boolean(r.adjustDocId),
    );
    expect(reconRec).toBeDefined();
    const draftDoc = reconState.inventory.stockDocuments.find(
      (d) => d.id === reconRec!.adjustDocId,
    )!;
    expect(draftDoc.status).toBe('DRAFT');
    const draftLine = draftDoc.lines[0];
    const goodInv = state.inventory.logicalInventories.find(
      (li) =>
        li.logicalWarehouseId === draftDoc.fromLogicalWarehouseId &&
        li.baseMaterialCode === draftLine.baseMaterialCode,
    )!;
    // 草稿盘点基线必须严格等于良品逻辑仓在库量（而非全实体仓合计）
    expect(draftLine.systemQty).toBe(goodInv.onHandQty);
    expect(draftLine.countedQty).toBe(Math.max(0, goodInv.onHandQty + reconRec!.diffQty));

    // 从盘点调整单入口过账草稿
    const postDraft = applyOmsAction(reconState, {
      type: 'INVENTORY_STOCKTAKE_ADJUST',
      logicalWarehouseId: draftDoc.fromLogicalWarehouseId!,
      baseMaterialCode: draftLine.baseMaterialCode,
      countedQty: draftLine.countedQty!,
      reason: '审核通过日结盘点草稿',
      draftStockDocId: draftDoc.id,
    });
    expect(postDraft.result.ok).toBe(true);
    expect(
      postDraft.state.inventory.stockDocuments.find((d) => d.id === draftDoc.id)?.status,
    ).toBe('COMPLETED');
    expect(
      postDraft.state.inventory.wmsReconcileRecords.find((r) => r.id === reconRec!.id)?.status,
    ).toBe('ADJUSTED');
    expect(verifyInventoryConservation(postDraft.state).ok).toBe(true);

    // 同一草稿或同一日结差异记录再次试图过账，必须双双被拦截
    const dupDraftPost = applyOmsAction(postDraft.state, {
      type: 'INVENTORY_STOCKTAKE_ADJUST',
      logicalWarehouseId: draftDoc.fromLogicalWarehouseId!,
      baseMaterialCode: draftLine.baseMaterialCode,
      countedQty: draftLine.countedQty!,
      reason: '重复过账草稿测试',
      draftStockDocId: draftDoc.id,
    });
    expect(dupDraftPost.result.ok).toBe(false);
    expect(dupDraftPost.result.code).toBe('DRAFT_ALREADY_POSTED');

    const dupReconPost = applyOmsAction(postDraft.state, {
      type: 'INVENTORY_STOCKTAKE_ADJUST',
      logicalWarehouseId: draftDoc.fromLogicalWarehouseId!,
      baseMaterialCode: draftLine.baseMaterialCode,
      countedQty: draftLine.countedQty!,
      reason: '从日结页重复生成调账测试',
      reconcileRecordId: reconRec!.id,
    });
    expect(dupReconPost.result.ok).toBe(false);
    expect(dupReconPost.result.code).toBe('RECONCILE_ALREADY_ADJUSTED');
  });
});
