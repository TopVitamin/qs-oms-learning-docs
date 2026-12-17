import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import { applyOmsAction, verifyInventoryConservation } from '@/engine';
import type { SalesOrderStatus } from '@/types';

const ALL_13_ORDER_STATUSES: SalesOrderStatus[] = [
  'PENDING_AUDIT',
  'HOLD',
  'REAUDIT',
  'EXCEPTION',
  'OUT_OF_STOCK',
  'AUDITED',
  'PENDING_ROUTING',
  'ROUTED',
  'PENDING_SHIPMENT',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'COMPLETED',
  'CANCELLED',
];

describe('orderEngine & fulfillmentEngine - 订单13态、履约三轨、门店熔断与逆向质检防调包', () => {
  it('覆盖全部 13 种 SalesOrderStatus，验证合法跃迁、非法跃迁拦截及反审核在已打单/出库后严格阻断', () => {
    let state = createInitialSeedState();

    // 1. 种子覆盖全部 13 态
    const seedStatuses = new Set(state.orders.salesOrders.map((o) => o.status));
    for (const s of ALL_13_ORDER_STATUSES) {
      expect(seedStatuses.has(s)).toBe(true);
    }

    // 2. PENDING_AUDIT -> HOLD -> RELEASE_HOLD -> PENDING_SHIPMENT
    const holdRes = applyOmsAction(state, {
      type: 'ORDER_HOLD',
      orderId: 'ord-01',
      holdReasonCode: 'MANUAL_CHECK',
      holdReasonLabel: '人工核对礼品袋',
      durationMinutes: 30,
    });
    expect(holdRes.result.ok).toBe(true);
    state = holdRes.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-01')?.status).toBe('HOLD');

    // 非法跃迁：HOLD 不可直接 ORDER_AUDIT_APPROVE
    const badAudit = applyOmsAction(state, { type: 'ORDER_AUDIT_APPROVE', orderId: 'ord-01' });
    expect(badAudit.result.ok).toBe(false);
    expect(badAudit.result.code).toBe('INVALID_STATUS_FOR_AUDIT');

    const releaseRes = applyOmsAction(state, { type: 'ORDER_RELEASE_HOLD', orderId: 'ord-01' });
    expect(releaseRes.result.ok).toBe(true);
    state = releaseRes.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-01')?.status).toBe('PENDING_SHIPMENT');

    // 3. 反审核合法场景：DISPATCHED_WMS 状态可反审回退 PENDING_AUDIT 并释放仓内预占
    const ecGanBeforeRev = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;
    const revOk = applyOmsAction(state, {
      type: 'ORDER_REVERSE_AUDIT',
      orderId: 'ord-10', // fo-02 = DISPATCHED_WMS, QS-GAN-140W x1
      reason: '客户临时改地址',
    });
    expect(revOk.result.ok).toBe(true);
    state = revOk.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-10')?.status).toBe('PENDING_AUDIT');
    expect(state.orders.fulfillments.find((f) => f.id === 'fo-02')?.status).toBe('CANCELLED');
    const ecGanAfterRev = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;
    expect(ecGanAfterRev).toBe(ecGanBeforeRev - 1);

    // 4. 反审核严格阻断：已打单（LABEL_PRINTED, ord-14/fo-07）与已出库（SHIPPED, ord-16）严禁反审核
    const revBlockedLabel = applyOmsAction(state, {
      type: 'ORDER_REVERSE_AUDIT',
      orderId: 'ord-14',
    });
    expect(revBlockedLabel.result.ok).toBe(false);
    expect(revBlockedLabel.result.code).toBe('REVERSE_AUDIT_BLOCKED_BY_WMS');

    const revBlockedShipped = applyOmsAction(state, {
      type: 'ORDER_REVERSE_AUDIT',
      orderId: 'ord-16',
    });
    expect(revBlockedShipped.result.ok).toBe(false);
    expect(revBlockedShipped.result.code).toBe('INVALID_STATUS_FOR_REVERSE_AUDIT');

    // 5. 已发货订单严禁直接 ORDER_CANCEL，未发货订单确认收货严禁通过
    expect(
      applyOmsAction(state, { type: 'ORDER_CANCEL', orderId: 'ord-16' }).result.code,
    ).toBe('CANNOT_CANCEL_SHIPPED_ORDER');
    expect(
      applyOmsAction(state, { type: 'ORDER_CONFIRM_RECEIPT', orderId: 'ord-10' }).result.code,
    ).toBe('NOT_SHIPPED');

    // 已发货订单确认收货 -> COMPLETED
    const confirmReceipt = applyOmsAction(state, {
      type: 'ORDER_CONFIRM_RECEIPT',
      orderId: 'ord-16',
    });
    expect(confirmReceipt.result.ok).toBe(true);
    state = confirmReceipt.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-16')?.status).toBe('COMPLETED');

    // 6. REAUDIT 判刷单关闭释放 12 件预占 + 异常订单修复重跑 + 缺货转采购级联入库解锁
    const revScalperBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;
    const cancelScalper = applyOmsAction(state, {
      type: 'ORDER_REAUDIT_CANCEL_SCALPER',
      orderId: 'ord-04',
    });
    expect(cancelScalper.result.ok).toBe(true);
    state = cancelScalper.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-04')?.status).toBe('CANCELLED');
    expect(
      state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(revScalperBefore - 12);

    // EXCEPTION 修复地址重跑
    const fixExc = applyOmsAction(state, {
      type: 'ORDER_FIX_EXCEPTION_AND_RERUN',
      orderId: 'ord-05',
      receiverAddress: '江苏省南京市鼓楼区中山北路88号1202室',
    });
    expect(fixExc.result.ok).toBe(true);
    state = fixExc.state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-05')?.status).toBe('PENDING_SHIPMENT');

    // 缺货单 ord-06 种子已关联有效 po-03，防重转采拦截；收货 po-03 入库后自动级联解锁 ord-06
    const dupPo = applyOmsAction(state, { type: 'ORDER_CONVERT_SHORTAGE_TO_PO', orderId: 'ord-06' });
    expect(dupPo.result.ok).toBe(false);
    expect(dupPo.result.code).toBe('DUPLICATE_SHORTAGE_PO');
    state = applyOmsAction(state, { type: 'PURCHASE_RECEIVE_INBOUND', poId: 'po-03' }).state;
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-06')?.status).not.toBe('OUT_OF_STOCK');

    // 人工拆单、合单、加减标签、改仓改物流
    const s2 = createInitialSeedState();
    const splitRes = applyOmsAction(s2, {
      type: 'ORDER_MANUAL_SPLIT',
      orderId: 'ord-01',
      splitLineIds: ['ord-01-l2'],
    });
    expect(splitRes.result.ok).toBe(true);
    let s3 = splitRes.state;
    const childId = splitRes.result.primaryDoc!.docId;

    const mergeRes = applyOmsAction(s3, { type: 'ORDER_MERGE', orderIds: ['ord-01', childId] });
    expect(mergeRes.result.ok).toBe(true);
    s3 = mergeRes.state;
    expect(s3.orders.salesOrders.find((o) => o.id === childId)?.status).toBe('CANCELLED');

    s3 = applyOmsAction(s3, { type: 'ORDER_ADD_TAG', orderId: 'ord-01', tagCode: 'TAG_PRIORITY_SHIP' }).state;
    s3 = applyOmsAction(s3, { type: 'ORDER_REMOVE_TAG', orderId: 'ord-01', tagCode: 'TAG_PRIORITY_SHIP' }).state;

    const chWh = applyOmsAction(s3, {
      type: 'ORDER_CHANGE_WAREHOUSE_CARRIER',
      orderId: 'ord-10',
      physicalWarehouseId: 'WH-SC-SZ',
      carrierCode: 'SF',
    });
    expect(chWh.result.ok).toBe(true);
    expect(chWh.state.orders.fulfillments.find((f) => f.id === 'fo-02')?.physicalWarehouseId).toBe(
      'WH-SC-SZ',
    );

    expect(verifyInventoryConservation(state).ok).toBe(true);
    expect(verifyInventoryConservation(chWh.state).ok).toBe(true);
  });

  it('WMS 下发、撤回释放预占、打单与回传出库 SN + FEFO 闭环及 AR 应收单生成', () => {
    let state = createInitialSeedState();

    // 1. 下发 WMS（fo-01 CREATED -> DISPATCHED_WMS）-> 打单（LABEL_PRINTED）-> 出库回传（SHIPPED）
    const dispatchRes = applyOmsAction(state, {
      type: 'FULFILLMENT_DISPATCH_WMS',
      fulfillmentId: 'fo-01',
    });
    expect(dispatchRes.result.ok).toBe(true);
    state = dispatchRes.state;
    expect(state.orders.fulfillments.find((f) => f.id === 'fo-01')?.status).toBe('DISPATCHED_WMS');

    const printRes = applyOmsAction(state, {
      type: 'FULFILLMENT_PRINT_WAYBILL',
      fulfillmentId: 'fo-01',
    });
    expect(printRes.result.ok).toBe(true);
    state = printRes.state;
    expect(state.orders.fulfillments.find((f) => f.id === 'fo-01')?.status).toBe('LABEL_PRINTED');

    const dockRowBefore = {
      ...state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-DOCK-USB4',
      )!,
    };

    const shipRes = applyOmsAction(state, {
      type: 'FULFILLMENT_WMS_OUTBOUND',
      fulfillmentId: 'fo-01',
    });
    expect(shipRes.result.ok).toBe(true);
    state = shipRes.state;

    const fo01 = state.orders.fulfillments.find((f) => f.id === 'fo-01')!;
    expect(fo01.status).toBe('SHIPPED');
    expect(fo01.items[0].assignedSns).toHaveLength(1);
    const shippedSn = state.inventory.snItems.find((s) => s.snCode === fo01.items[0].assignedSns[0])!;
    expect(shippedSn.status).toBe('SHIPPED');
    expect(shippedSn.boundOrderId).toBe('ord-09');

    // 实扣实物与预占，可用库存严格不变
    const dockRowAfter = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-DOCK-USB4',
    )!;
    expect(dockRowAfter.onHandQty).toBe(dockRowBefore.onHandQty - 1);
    expect(dockRowAfter.reservedQty).toBe(dockRowBefore.reservedQty - 1);
    expect(dockRowAfter.availableQty).toBe(dockRowBefore.availableQty);

    // 主单推进至 SHIPPED 并自动生 AR 应收单
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-09')?.status).toBe('SHIPPED');
    expect(state.finance.receivableBills.some((b) => b.orderId === 'ord-09' && b.direction === 'AR')).toBe(
      true,
    );

    // 2. 撤回未出库履约单释放预占（fo-02 DISPATCHED_WMS -> CANCELLED）
    const ganBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;
    const cancelFo = applyOmsAction(state, {
      type: 'FULFILLMENT_REQUEST_CANCEL',
      fulfillmentId: 'fo-02',
      reason: 'WMS波次未开始撤单',
    });
    expect(cancelFo.result.ok).toBe(true);
    state = cancelFo.state;
    expect(state.orders.fulfillments.find((f) => f.id === 'fo-02')?.status).toBe('CANCELLED');
    expect(
      state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(ganBefore - 1);

    // 已出库单不可直接撤回
    expect(
      applyOmsAction(state, { type: 'FULFILLMENT_REQUEST_CANCEL', fulfillmentId: 'fo-01' }).result.code,
    ).toBe('CANNOT_CANCEL_SHIPPED_FULFILLMENT');

    // 3. 含锂电 FEFO 物料出库（深圳门店自提单 fo-05 -> 接单 -> 备货待自提 -> 错码拦截 -> 正码核销出库扣最早批次）
    state = applyOmsAction(state, { type: 'FULFILLMENT_STORE_ACCEPT', fulfillmentId: 'fo-05' }).state;
    const readyRes = applyOmsAction(state, {
      type: 'FULFILLMENT_STORE_READY_PICKUP',
      fulfillmentId: 'fo-05',
    });
    expect(readyRes.result.ok).toBe(true);
    state = readyRes.state;
    const verifyCode = (readyRes.result.data as { pickupVerifyCode: string }).pickupVerifyCode;

    // 错核销码阻断
    expect(
      applyOmsAction(state, {
        type: 'FULFILLMENT_STORE_SHIP',
        fulfillmentId: 'fo-05',
        pickupVerifyCode: '000000',
      }).result.code,
    ).toBe('PICKUP_CODE_MISMATCH');

    const pbBatchBefore = state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260810')!.qty;
    const pickupOk = applyOmsAction(state, {
      type: 'FULFILLMENT_STORE_SHIP',
      fulfillmentId: 'fo-05',
      pickupVerifyCode: verifyCode,
    });
    expect(pickupOk.result.ok).toBe(true);
    state = pickupOk.state;
    expect(state.orders.fulfillments.find((f) => f.id === 'fo-05')?.status).toBe('SHIPPED');
    expect(state.orders.salesOrders.find((o) => o.id === 'ord-13')?.status).toBe('COMPLETED');
    expect(state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260810')!.qty).toBe(
      pbBatchBefore - 1,
    );

    // 门店逆向单确认
    const pendingStoreRet = state.orders.storeReturnOrders.find((r) => r.status !== 'COMPLETED');
    if (pendingStoreRet) {
      const srRes = applyOmsAction(state, {
        type: 'STORE_RETURN_CONFIRM',
        storeReturnId: pendingStoreRet.id,
      });
      expect(srRes.result.ok).toBe(true);
      state = srRes.state;
    }

    expect(verifyInventoryConservation(state).ok).toBe(true);
  });

  it('门店 O2O 缺货拒单（OUT_OF_STOCK）与 15 分钟超时熔断（ACCEPT_TIMEOUT）自动释放店仓预占并重派中心大仓', () => {
    let state = createInitialSeedState();

    // 场景 A：上海静安店 fo-04 缺货拒单 -> 释放 LW-ST-SH-GOOD 预占 -> 自动重派华东中心仓 WH-EC-SH -> 原单 REROUTED_CLOSED
    const shStoreBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-ST-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;
    const ecBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;

    const rejectRes = applyOmsAction(state, {
      type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
      fulfillmentId: 'fo-04',
      reason: 'OUT_OF_STOCK',
    });
    expect(rejectRes.result.ok).toBe(true);
    state = rejectRes.state;

    const oldFo4 = state.orders.fulfillments.find((f) => f.id === 'fo-04')!;
    expect(oldFo4.status).toBe('REROUTED_CLOSED');
    expect(oldFo4.reroutedToFulfillmentId).toBeTruthy();

    const newEcFo = state.orders.fulfillments.find((f) => f.id === oldFo4.reroutedToFulfillmentId)!;
    expect(newEcFo.fulfillmentNodeType).toBe('WAREHOUSE');
    expect(newEcFo.physicalWarehouseId).toBe('WH-EC-SH');
    expect(newEcFo.status).toBe('DISPATCHED_WMS');
    expect(newEcFo.reroutedFromFulfillmentId).toBe('fo-04');

    expect(state.orders.salesOrders.find((o) => o.id === 'ord-12')?.excludedWarehouseIds).toContain(
      'WH-ST-SH',
    );
    expect(
      state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-ST-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(shStoreBefore - 1);
    expect(
      state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(ecBefore + 1);
    expect(state.orders.storeRejectRecords[0].reasonCode).toBe('OUT_OF_STOCK');
    expect(state.ops.alerts[0].alertType).toBe('ALERT_STORE_REROUTE');

    // 场景 B：北京三里屯店 fo-15 15分钟超时熔断 -> 自动重派华北区域仓 WH-NC-BJ -> 原单 REROUTED_CLOSED
    const timeoutRes = applyOmsAction(state, {
      type: 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT',
      fulfillmentId: 'fo-15',
      reason: 'ACCEPT_TIMEOUT',
    });
    expect(timeoutRes.result.ok).toBe(true);
    state = timeoutRes.state;

    const oldFo15 = state.orders.fulfillments.find((f) => f.id === 'fo-15')!;
    expect(oldFo15.status).toBe('REROUTED_CLOSED');
    const newNcFo = state.orders.fulfillments.find((f) => f.id === oldFo15.reroutedToFulfillmentId)!;
    expect(newNcFo.physicalWarehouseId).toBe('WH-NC-BJ');
    expect(state.orders.storeRejectRecords[0].reasonCode).toBe('ACCEPT_TIMEOUT');

    expect(verifyInventoryConservation(state).ok).toBe(true);
  });

  it('已推仓仅退款 WMS 拦截撤单成功与已出库拦截失败自动建 RecallOrder 双分支及追回回库闭环', () => {
    // 分支 1：已推仓未出库（ord-10 / fo-02 DISPATCHED_WMS）-> WMS 拦截撤单成功 -> 释预占 + AP_REFUND
    const s1 = createInitialSeedState();
    const ganBefore = s1.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;

    const interceptOk = applyOmsAction(s1, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-10',
        afterSalesType: 'REFUND_ONLY',
        reasonCode: 'AS_BUYER_CANCEL',
        reasonText: '拍错颜色申请仅退款',
        refundAmountCents: 39900,
        items: [{ lineId: 'ord-10-l1', baseMaterialCode: 'QS-GAN-140W', qty: 1 }],
      },
    });
    expect(interceptOk.result.ok).toBe(true);
    expect(interceptOk.state.orders.fulfillments.find((f) => f.id === 'fo-02')?.status).toBe(
      'CANCELLED',
    );
    expect(interceptOk.state.orders.salesOrders.find((o) => o.id === 'ord-10')?.status).toBe(
      'CANCELLED',
    );
    expect(
      interceptOk.state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(ganBefore - 1);
    expect(
      interceptOk.state.finance.receivableBills.some(
        (b) => b.orderId === 'ord-10' && b.direction === 'AP_REFUND',
      ),
    ).toBe(true);
    expect(verifyInventoryConservation(interceptOk.state).ok).toBe(true);

    // 分支 2：已出库（ord-16 / fo-10 SHIPPED）-> 拦截失败 -> 阻断直接退款并自动建 RecallOrder
    const s2 = createInitialSeedState();
    const apCountBefore = s2.finance.receivableBills.filter((b) => b.direction === 'AP_REFUND').length;
    const recallCreate = applyOmsAction(s2, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-16',
        afterSalesType: 'REFUND_ONLY',
        reasonCode: 'AS_BUYER_CANCEL',
        reasonText: '不想要了申请仅退款',
        refundAmountCents: 49900,
        items: [{ lineId: 'ord-16-l1', baseMaterialCode: 'QS-GAN-140W', qty: 1 }],
      },
    });
    expect(recallCreate.result.ok).toBe(true);
    let s3 = recallCreate.state;
    expect(s3.orders.fulfillments.find((f) => f.id === 'fo-10')?.status).toBe(
      'INTERCEPT_FAILED_SHIPPED',
    );
    // 阻断退款：此时不得生成 AP_REFUND
    expect(s3.finance.receivableBills.filter((b) => b.direction === 'AP_REFUND')).toHaveLength(
      apCountBefore,
    );
    const createdRecall = s3.orders.recallOrders[0];
    expect(createdRecall.orderId).toBe('ord-16');
    expect(createdRecall.status).toBe('RECALL_IN_TRANSIT');

    // 模拟快递截回原仓核验无损入库 -> 回补正品库存 + SN恢复 IN_STOCK + 放行 AP_REFUND
    const ganOnHandBefore = s3.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.onHandQty;
    const restockRes = applyOmsAction(s3, {
      type: 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK',
      recallId: createdRecall.id,
    });
    expect(restockRes.result.ok).toBe(true);
    s3 = restockRes.state;
    expect(s3.orders.recallOrders.find((r) => r.id === createdRecall.id)?.status).toBe('QC_RESTOCKED');
    expect(s3.orders.salesOrders.find((o) => o.id === 'ord-16')?.status).toBe('CANCELLED');
    expect(
      s3.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.onHandQty,
    ).toBe(ganOnHandBefore + 1);
    expect(
      s3.inventory.snItems.find((s) => s.snCode === 'SN-QSGAN140-2612-90001')?.status,
    ).toBe('IN_STOCK');
    expect(
      s3.finance.receivableBills.some((b) => b.orderId === 'ord-16' && b.direction === 'AP_REFUND'),
    ).toBe(true);
    expect(verifyInventoryConservation(s3).ok).toBe(true);
  });

  it('退货逐单质检 SN 防调包严格置 QC_SN_MISMATCH 阻断退款；良品自动退款与红冲；残次入次品仓；补寄超额阻断', () => {
    // 1. SN 不匹配防调包阻断（as-03 预期 SN-QSDOCK4-2612-90006，故意扫假 SN）
    const s1 = createInitialSeedState();
    const apBefore = s1.finance.receivableBills.filter((b) => b.direction === 'AP_REFUND').length;
    const snMismatchQc = applyOmsAction(s1, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 1,
          defectiveQty: 0,
          scannedSn: 'SN-FAKE-SWAP-0001',
        },
      ],
    });
    expect(snMismatchQc.result.ok).toBe(true);
    expect(snMismatchQc.result.code).toBe('QC_SN_MISMATCH_BLOCKED');
    let s1After = snMismatchQc.state;
    expect(s1After.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe('QC_SN_MISMATCH');
    expect(s1After.finance.receivableBills.filter((b) => b.direction === 'AP_REFUND')).toHaveLength(
      apBefore,
    );
    expect(s1After.ops.alerts[0].alertType).toBe('ALERT_SN_MISMATCH');

    // 原样寄回单关闭
    const rts = applyOmsAction(s1After, {
      type: 'AFTERSALES_RETURN_TO_SENDER',
      afterSalesId: 'as-03',
    });
    expect(rts.result.ok).toBe(true);
    expect(rts.state.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe(
      'RETURN_TO_SENDER',
    );

    // 2. SN 匹配 + 良品入正品仓 -> AG 自动退款 + 蓝票自动红冲（ord-19 已有蓝票 inv-02）
    const s2 = createInitialSeedState();
    const dockGoodBefore = s2.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-DOCK-USB4',
    )!.availableQty;
    const goodQc = applyOmsAction(s2, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 1,
          defectiveQty: 0,
          scannedSn: 'SN-QSDOCK4-2612-90006',
        },
      ],
    });
    expect(goodQc.result.ok).toBe(true);
    expect(goodQc.state.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe('COMPLETED');
    expect(
      goodQc.state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-DOCK-USB4',
      )!.availableQty,
    ).toBe(dockGoodBefore + 1);
    expect(
      goodQc.state.inventory.snItems.find((s) => s.snCode === 'SN-QSDOCK4-2612-90006')?.status,
    ).toBe('IN_STOCK');
    // ord-19 原蓝票 inv-02 为 109800 分，as-03 仅部分退货 69900 分，因此自动开具 -69900 部分红票，原蓝票保留 ISSUED_BLUE
    expect(
      goodQc.state.finance.invoices.find((i) => i.id === 'inv-02')?.status,
    ).toBe('ISSUED_BLUE');
    const partialRed = goodQc.state.finance.invoices.find(
      (i) => i.invoiceType === 'RED' && i.relatedBlueInvoiceId === 'inv-02',
    );
    expect(partialRed).toBeDefined();
    expect(partialRed?.totalAmountCents).toBe(-69900);

    // 3. SN 匹配 + 残次品 -> 入残次仓（正品可用不增），转 QC_PASSED_DEFECTIVE 待人工确认退款
    const s3 = createInitialSeedState();
    const defBefore = s3.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-DEFECT' && li.baseMaterialCode === 'QS-DOCK-USB4',
    )!.onHandQty;
    const defQc = applyOmsAction(s3, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-03',
      items: [
        {
          baseMaterialCode: 'QS-DOCK-USB4',
          goodQty: 0,
          defectiveQty: 1,
          scannedSn: 'SN-QSDOCK4-2612-90006',
        },
      ],
    });
    expect(defQc.result.ok).toBe(true);
    expect(defQc.state.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe(
      'QC_PASSED_DEFECTIVE',
    );
    expect(
      defQc.state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-DEFECT' && li.baseMaterialCode === 'QS-DOCK-USB4',
      )!.onHandQty,
    ).toBe(defBefore + 1);
    const defApprove = applyOmsAction(defQc.state, {
      type: 'AFTERSALES_APPROVE',
      afterSalesId: 'as-03',
      comment: '核定折损后同意退款',
    });
    expect(defApprove.result.ok).toBe(true);
    expect(defApprove.state.orders.afterSales.find((a) => a.id === 'as-03')?.status).toBe(
      'COMPLETED',
    );

    // 4. 换货单审核 -> 寄回运单 -> 良品质检自动生换出销售单
    const s4 = createInitialSeedState();
    let s4Cur = applyOmsAction(s4, { type: 'AFTERSALES_APPROVE', afterSalesId: 'as-05' }).state;
    s4Cur = applyOmsAction(s4Cur, {
      type: 'AFTERSALES_SUBMIT_RETURN_WAYBILL',
      afterSalesId: 'as-05',
      returnWaybillNo: 'SF9988776655',
    }).state;
    const exQc = applyOmsAction(s4Cur, {
      type: 'AFTERSALES_EXECUTE_QC',
      afterSalesId: 'as-05',
      items: [
        {
          baseMaterialCode: 'QS-GAN-140W',
          goodQty: 1,
          defectiveQty: 0,
          scannedSn: 'SN-QSGAN140-2612-90007',
        },
      ],
    });
    expect(exQc.result.ok).toBe(true);
    expect(exQc.state.orders.afterSales.find((a) => a.id === 'as-05')?.status).toBe(
      'EXCHANGE_ORDER_CREATED',
    );
    expect(exQc.state.orders.afterSales.find((a) => a.id === 'as-05')?.exchangeOrderId).toBeTruthy();

    // 5. 补寄金额超原实付额严格阻断；合规补寄审核通过生成补寄子单
    const s5 = createInitialSeedState();
    const reshipOver = applyOmsAction(s5, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-25', // paidAmountCents = 31600
        afterSalesType: 'RESHIP',
        reasonCode: 'AS_MISSING_PART',
        reasonText: '恶意超额补寄测试',
        refundAmountCents: 35000,
        items: [{ lineId: 'ord-25-l1', baseMaterialCode: 'QS-CBL-240W', qty: 1 }],
      },
    });
    expect(reshipOver.result.ok).toBe(false);
    expect(reshipOver.result.code).toBe('RESHIP_AMOUNT_EXCEEDED');

    const reshipOk = applyOmsAction(s5, {
      type: 'AFTERSALES_CREATE',
      payload: {
        orderId: 'ord-25',
        afterSalesType: 'RESHIP',
        reasonCode: 'AS_MISSING_PART',
        reasonText: '少发1根快充线补寄',
        refundAmountCents: 7900,
        items: [{ lineId: 'ord-25-l1', baseMaterialCode: 'QS-CBL-240W', qty: 1 }],
      },
    });
    expect(reshipOk.result.ok).toBe(true);
    const reshipId = reshipOk.result.primaryDoc!.docId;
    const reshipApproved = applyOmsAction(reshipOk.state, {
      type: 'AFTERSALES_APPROVE',
      afterSalesId: reshipId,
    });
    expect(reshipApproved.result.ok).toBe(true);
    expect(reshipApproved.state.orders.afterSales.find((a) => a.id === reshipId)?.status).toBe(
      'RESHIP_FULFILLING',
    );

    // 驳回售后 + 平台SKU映射绑定级联修复异常订单 + WMS结果单转换
    const s6 = createInitialSeedState();
    expect(
      applyOmsAction(s6, { type: 'AFTERSALES_REJECT', afterSalesId: 'as-05', comment: '不符合换货条件' })
        .state.orders.afterSales.find((a) => a.id === 'as-05')?.status,
    ).toBe('AUDIT_REJECTED');

    const unmapped = s6.product.platformSkuMappings.find((m) => m.matchStatus === 'UNMAPPED');
    if (unmapped) {
      const bindRes = applyOmsAction(s6, {
        type: 'PRODUCT_BIND_PLATFORM_MAPPING',
        mappingId: unmapped.id,
        salesProductSkuCode: 'SP-HUB-MINI',
      });
      expect(bindRes.result.ok).toBe(true);
    }

    const pendingWmsRes = s6.ops.wmsResultQueue.find((w) => w.convertStatus !== 'CONVERTED');
    if (pendingWmsRes) {
      const convRes = applyOmsAction(s6, {
        type: 'INTEGRATION_CONVERT_WMS_RESULT',
        resultId: pendingWmsRes.id,
      });
      expect(convRes.result.ok).toBe(true);
    }

    expect(verifyInventoryConservation(goodQc.state).ok).toBe(true);
  });
});
