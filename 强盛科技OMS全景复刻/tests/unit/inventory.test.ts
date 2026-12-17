import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import {
  allocateSnsForOutbound,
  applyInventoryEvent,
  applyOmsAction,
  apportionCentsByWeights,
  computeBundleAvailableQty,
  computePhysicalInventorySummaries,
  deductFefoBatches,
  expandSalesProductItems,
  generateSnsForInbound,
  recalcShopInventoryMirrors,
  refreshNearExpiryAlerts,
  verifyInventoryConservation,
} from '@/engine';
import type { DocumentRef, OmsStoreState } from '@/types';

const TEST_REF: DocumentRef = {
  docType: 'STOCK_DOC',
  docId: 'test-doc-1',
  docNo: 'SD-20261216-9999',
  label: '单元测试库存单',
};

function assertFullConservation(state: OmsStoreState): void {
  const report = verifyInventoryConservation(state);
  expect(report.violations).toEqual([]);
  expect(report.ok).toBe(true);

  for (const li of state.inventory.logicalInventories) {
    expect(li.onHandQty).toBe(li.availableQty + li.reservedQty + li.frozenQty);
  }

  const summaries = computePhysicalInventorySummaries(state);
  for (const summary of summaries) {
    const children = state.inventory.logicalInventories.filter(
      (li) =>
        li.physicalWarehouseId === summary.physicalWarehouseId &&
        li.baseMaterialCode === summary.baseMaterialCode,
    );
    expect(summary.onHandQty).toBe(children.reduce((s, c) => s + c.onHandQty, 0));
    expect(summary.reservedQty).toBe(children.reduce((s, c) => s + c.reservedQty, 0));
    expect(summary.frozenQty).toBe(children.reduce((s, c) => s + c.frozenQty, 0));
    expect(summary.inTransitQty).toBe(children.reduce((s, c) => s + c.inTransitQty, 0));
    expect(summary.goodOnHandQty + summary.promoOnHandQty + summary.defectiveOnHandQty).toBe(
      summary.onHandQty,
    );
  }
}

describe('inventoryEngine - 五层库存、六口径守恒与SN/FEFO管控', () => {
  it('初始种子数据 100% 满足六口径与实体仓聚合守恒及同实体仓单残次仓约束', () => {
    const state = createInitialSeedState();
    assertFullConservation(state);

    // 同实体仓新增第 2 个 DEFECTIVE 逻辑仓必须强拦截
    const dupDefectRes = applyOmsAction(state, {
      type: 'MASTER_UPSERT_ENTITY',
      entity: 'logicalWarehouse',
      record: {
        id: 'LW-EC-SH-DEFECT-2',
        code: 'LW-EC-SH-DEFECT-2',
        name: '华东非法第二残次仓',
        physicalWarehouseId: 'WH-EC-SH',
        logicalType: 'DEFECTIVE',
        sellable: false,
        routingPriority: 99,
        status: 'ACTIVE',
      },
    });
    expect(dupDefectRes.result.ok).toBe(false);
    expect(dupDefectRes.result.code).toBe('SINGLE_DEFECTIVE_WAREHOUSE_VIOLATION');
    expect(dupDefectRes.state).toBe(state);
  });

  it('连续执行全部 12+1 类库存异动事件后，六口径守恒与实体仓聚合 100% 成立', () => {
    const state = createInitialSeedState();
    const lwEcGood = 'LW-EC-SH-GOOD';
    const lwEcDefect = 'LW-EC-SH-DEFECT';
    const lwScGood = 'LW-SC-SZ-GOOD';
    const mat = 'QS-GAN-140W';

    const getRow = (lwId: string) =>
      state.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === lwId && li.baseMaterialCode === mat,
      )!;

    const ecBefore = { ...getRow(lwEcGood) };

    // 1. ORDER_RESERVE
    let r = applyInventoryEvent(state, {
      eventType: 'ORDER_RESERVE',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 5,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).reservedQty).toBe(ecBefore.reservedQty + 5);
    expect(getRow(lwEcGood).availableQty).toBe(ecBefore.availableQty - 5);
    assertFullConservation(state);

    // 2. RESERVE_RELEASE
    r = applyInventoryEvent(state, {
      eventType: 'RESERVE_RELEASE',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 2,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).reservedQty).toBe(ecBefore.reservedQty + 3);
    assertFullConservation(state);

    // 3. SALE_OUTBOUND（扣除实物与预占，availableQty 保持不变）
    const availBeforeOutbound = getRow(lwEcGood).availableQty;
    r = applyInventoryEvent(state, {
      eventType: 'SALE_OUTBOUND',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 3,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).availableQty).toBe(availBeforeOutbound);
    expect(getRow(lwEcGood).onHandQty).toBe(ecBefore.onHandQty - 3);
    assertFullConservation(state);

    // 4. PURCHASE_IN_TRANSIT
    r = applyInventoryEvent(state, {
      eventType: 'PURCHASE_IN_TRANSIT',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 20,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).inTransitQty).toBe(ecBefore.inTransitQty + 20);
    assertFullConservation(state);

    // 5. PURCHASE_INBOUND
    r = applyInventoryEvent(state, {
      eventType: 'PURCHASE_INBOUND',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 20,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).inTransitQty).toBe(ecBefore.inTransitQty);
    assertFullConservation(state);

    // 6. RETURN_GOOD_INBOUND
    const onHandBeforeRet = getRow(lwEcGood).onHandQty;
    r = applyInventoryEvent(state, {
      eventType: 'RETURN_GOOD_INBOUND',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 2,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).onHandQty).toBe(onHandBeforeRet + 2);
    assertFullConservation(state);

    // 7. RETURN_DEFECT_INBOUND（残次入库不影响正品可用）
    const goodAvailBeforeDef = getRow(lwEcGood).availableQty;
    const defBefore = getRow(lwEcDefect).onHandQty;
    r = applyInventoryEvent(state, {
      eventType: 'RETURN_DEFECT_INBOUND',
      logicalWarehouseId: lwEcDefect,
      baseMaterialCode: mat,
      qty: 2,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcDefect).onHandQty).toBe(defBefore + 2);
    expect(getRow(lwEcGood).availableQty).toBe(goodAvailBeforeDef);
    assertFullConservation(state);

    // 8. GOOD_TO_DEFECTIVE（实体仓总量净变动 === 0）
    const pwBefore = computePhysicalInventorySummaries(state).find(
      (s) => s.physicalWarehouseId === 'WH-EC-SH' && s.baseMaterialCode === mat,
    )!;
    r = applyInventoryEvent(state, {
      eventType: 'GOOD_TO_DEFECTIVE',
      logicalWarehouseId: lwEcGood,
      targetLogicalWarehouseId: lwEcDefect,
      baseMaterialCode: mat,
      qty: 4,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    const pwAfter = computePhysicalInventorySummaries(state).find(
      (s) => s.physicalWarehouseId === 'WH-EC-SH' && s.baseMaterialCode === mat,
    )!;
    expect(pwAfter.onHandQty - pwBefore.onHandQty).toBe(0);
    expect(pwAfter.goodOnHandQty).toBe(pwBefore.goodOnHandQty - 4);
    expect(pwAfter.defectiveOnHandQty).toBe(pwBefore.defectiveOnHandQty + 4);
    assertFullConservation(state);

    // 9. MANUAL_FREEZE
    const frozenBefore = getRow(lwEcGood).frozenQty;
    r = applyInventoryEvent(state, {
      eventType: 'MANUAL_FREEZE',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 6,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).frozenQty).toBe(frozenBefore + 6);
    assertFullConservation(state);

    // 10. FREEZE_RELEASE
    r = applyInventoryEvent(state, {
      eventType: 'FREEZE_RELEASE',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 6,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwEcGood).frozenQty).toBe(frozenBefore);
    assertFullConservation(state);

    // 11. TRANSFER_OUT（调出仓实扣，调入仓增在途）
    const scTransitBefore = getRow(lwScGood).inTransitQty;
    r = applyInventoryEvent(state, {
      eventType: 'TRANSFER_OUT',
      logicalWarehouseId: lwEcGood,
      targetLogicalWarehouseId: lwScGood,
      baseMaterialCode: mat,
      qty: 5,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwScGood).inTransitQty).toBe(scTransitBefore + 5);
    assertFullConservation(state);

    // 12. TRANSFER_IN（调入仓在途转实物可用）
    const scOnHandBefore = getRow(lwScGood).onHandQty;
    r = applyInventoryEvent(state, {
      eventType: 'TRANSFER_IN',
      logicalWarehouseId: lwScGood,
      baseMaterialCode: mat,
      qty: 5,
      refDoc: TEST_REF,
    });
    expect(r.ok).toBe(true);
    expect(getRow(lwScGood).onHandQty).toBe(scOnHandBefore + 5);
    expect(getRow(lwScGood).inTransitQty).toBe(scTransitBefore);
    assertFullConservation(state);

    // 13. STOCKTAKE_ADJUST（合规实盘调整 + 低于已预占冻结强拦截）
    const curRow = getRow(lwEcGood);
    const badAdjust = applyInventoryEvent(state, {
      eventType: 'STOCKTAKE_ADJUST',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 0,
      countedQty: curRow.reservedQty + curRow.frozenQty - 1,
      refDoc: TEST_REF,
    });
    expect(badAdjust.ok).toBe(false);
    expect(badAdjust.code).toBe('STOCKTAKE_BELOW_COMMITTED');

    const okAdjust = applyInventoryEvent(state, {
      eventType: 'STOCKTAKE_ADJUST',
      logicalWarehouseId: lwEcGood,
      baseMaterialCode: mat,
      qty: 1,
      countedQty: curRow.onHandQty + 1,
      refDoc: TEST_REF,
    });
    expect(okAdjust.ok).toBe(true);
    assertFullConservation(state);

    // 校验错误守卫：非法数量、不存在逻辑仓、超额预占/出库/冻结/调拨缺少目标仓
    expect(
      applyInventoryEvent(state, {
        eventType: 'ORDER_RESERVE',
        logicalWarehouseId: lwEcGood,
        baseMaterialCode: mat,
        qty: 0,
        refDoc: TEST_REF,
      }).code,
    ).toBe('INVALID_QTY');
    expect(
      applyInventoryEvent(state, {
        eventType: 'ORDER_RESERVE',
        logicalWarehouseId: 'LW-NOT-EXIST',
        baseMaterialCode: mat,
        qty: 1,
        refDoc: TEST_REF,
      }).code,
    ).toBe('LOGICAL_WAREHOUSE_NOT_FOUND');
    expect(
      applyInventoryEvent(state, {
        eventType: 'ORDER_RESERVE',
        logicalWarehouseId: lwEcGood,
        baseMaterialCode: mat,
        qty: 999999,
        refDoc: TEST_REF,
      }).code,
    ).toBe('INSUFFICIENT_AVAILABLE_STOCK');
    expect(
      applyInventoryEvent(state, {
        eventType: 'SALE_OUTBOUND',
        logicalWarehouseId: lwEcGood,
        baseMaterialCode: mat,
        qty: 999999,
        refDoc: TEST_REF,
      }).code,
    ).toBe('INSUFFICIENT_ONHAND_STOCK');
    expect(
      applyInventoryEvent(state, {
        eventType: 'MANUAL_FREEZE',
        logicalWarehouseId: lwEcGood,
        baseMaterialCode: mat,
        qty: 999999,
        refDoc: TEST_REF,
      }).code,
    ).toBe('INSUFFICIENT_AVAILABLE_FOR_FREEZE');
    expect(
      applyInventoryEvent(state, {
        eventType: 'TRANSFER_OUT',
        logicalWarehouseId: lwEcGood,
        baseMaterialCode: mat,
        qty: 1,
        refDoc: TEST_REF,
      }).code,
    ).toBe('MISSING_TARGET_WAREHOUSE');
  });

  it('组合礼盒 SP-BUNDLE-TRAVEL 分摊严格等于 49900 分（32321+12799+4780，零1分偏差）与木桶可售套数精准计算', () => {
    const state = createInitialSeedState();
    const expanded = expandSalesProductItems(state, [
      { salesProductSkuCode: 'SP-BUNDLE-TRAVEL', qty: 1, overrideDealTotalCents: 49900 },
    ]);

    expect(expanded.ok).toBe(true);
    const lines = expanded.expanded!.items;
    expect(lines).toHaveLength(3);
    expect(lines.every((l) => l.isFromBundle && l.bundleParentSkuCode === 'SP-BUNDLE-TRAVEL')).toBe(
      true,
    );

    const byCode = Object.fromEntries(lines.map((l) => [l.baseMaterialCode, l.apportionedAmountCents]));
    expect(byCode['QS-GAN-140W']).toBe(32321);
    expect(byCode['QS-CBL-240W']).toBe(12799);
    expect(byCode['QS-GIFT-BAG']).toBe(4780);
    expect(32321 + 12799 + 4780).toBe(49900);
    expect(lines.reduce((s, l) => s + l.apportionedAmountCents, 0)).toBe(49900);

    // 极端奇数分尾差兜底校验（3等权分摊10001分 & 负向分摊）
    const oddShares = apportionCentsByWeights(10001, [1, 1, 1]);
    expect(oddShares).toEqual([3333, 3333, 3335]);
    expect(oddShares.reduce((s, v) => s + v, 0)).toBe(10001);
    const zeroWeightShares = apportionCentsByWeights(100, [0, 0, 0]);
    expect(zeroWeightShares.reduce((s, v) => s + v, 0)).toBe(100);

    // 组合套装木桶可售套数公式 min_i floor(A_i / q_i)
    const bundleSp = state.product.salesProducts.find((p) => p.skuCode === 'SP-BUNDLE-TRAVEL')!;
    const ecGan = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!;
    const ecCbl = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-CBL-240W',
    )!;
    const ecBag = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GIFT-BAG',
    )!;

    const expectedEcSets = Math.min(
      Math.floor(ecGan.availableQty / 1),
      Math.floor(ecCbl.availableQty / 2),
      Math.floor(ecBag.availableQty / 1),
    );
    expect(computeBundleAvailableQty(state, bundleSp, 'LW-EC-SH-GOOD')).toBe(expectedEcSets);

    // 人为压低 240W 线缆库存使其成为新木桶短板（availableQty = 15 => floor(15/2) = 7套）
    ecCbl.availableQty = 15;
    expect(computeBundleAvailableQty(state, bundleSp, 'LW-EC-SH-GOOD')).toBe(7);

    // 虚拟延保卡固定返回 9999
    const virtualSp = state.product.salesProducts.find((p) => p.skuCode === 'SP-CARD-CARE')!;
    expect(computeBundleAvailableQty(state, virtualSp)).toBe(9999);

    // 商品中心编辑组合套装分摊比例合计 !== 10000bp 强拦截
    const badBundleSave = applyOmsAction(state, {
      type: 'PRODUCT_UPSERT_SALES_SKU',
      product: {
        ...bundleSp,
        components: [
          { baseMaterialCode: 'QS-GAN-140W', qty: 1, shareRatioBP: 5000 },
          { baseMaterialCode: 'QS-CBL-240W', qty: 2, shareRatioBP: 3000 },
          { baseMaterialCode: 'QS-GIFT-BAG', qty: 1, shareRatioBP: 1500 },
        ],
      },
    });
    expect(badBundleSave.result.ok).toBe(false);
    expect(badBundleSave.result.code).toBe('BUNDLE_SHARE_RATIO_NOT_10000_BP');
  });

  it('正转次 Action（含批次与SN联动）保证同实体仓总量净变动严格为 0 且残次不增可售', () => {
    const state = createInitialSeedState();
    const beforePw = computePhysicalInventorySummaries(state).find(
      (s) => s.physicalWarehouseId === 'WH-EC-SH' && s.baseMaterialCode === 'QS-PB-20K',
    )!;
    const inStockSn = state.inventory.snItems.find(
      (s) =>
        s.baseMaterialCode === 'QS-PB-20K' &&
        s.physicalWarehouseId === 'WH-EC-SH' &&
        s.status === 'IN_STOCK',
    )!;
    const nearBatch = state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260130')!;
    const batchQtyBefore = nearBatch.qty;

    const out = applyOmsAction(state, {
      type: 'INVENTORY_GOOD_TO_DEFECTIVE',
      physicalWarehouseId: 'WH-EC-SH',
      baseMaterialCode: 'QS-PB-20K',
      qty: 2,
      batchNo: 'LOT-PB20K-260130',
      snCodes: [inStockSn.snCode],
      reason: '临期电芯转残次隔离',
    });

    expect(out.result.ok).toBe(true);
    assertFullConservation(out.state);

    const afterPw = computePhysicalInventorySummaries(out.state).find(
      (s) => s.physicalWarehouseId === 'WH-EC-SH' && s.baseMaterialCode === 'QS-PB-20K',
    )!;
    expect(afterPw.onHandQty - beforePw.onHandQty).toBe(0);
    expect(afterPw.goodOnHandQty).toBe(beforePw.goodOnHandQty - 2);
    expect(afterPw.defectiveOnHandQty).toBe(beforePw.defectiveOnHandQty + 2);
    expect(afterPw.availableQty).toBe(beforePw.availableQty - 2);

    const updatedSn = out.state.inventory.snItems.find((s) => s.snCode === inStockSn.snCode)!;
    expect(updatedSn.status).toBe('DEFECTIVE');
    expect(updatedSn.logicalWarehouseId).toBe('LW-EC-SH-DEFECT');

    const updatedBatch = out.state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260130')!;
    expect(updatedBatch.qty).toBe(batchQtyBefore - 2);
  });

  it('SN唯一码绑定出库防重用与异常校验，及 FEFO 最早效期优先扣减与 90 天临期告警', () => {
    const state = createInitialSeedState();

    // 1. SN 唯一码绑定与防重用
    const targetSn = state.inventory.snItems.find(
      (s) =>
        s.baseMaterialCode === 'QS-GAN-140W' &&
        s.physicalWarehouseId === 'WH-EC-SH' &&
        s.status === 'IN_STOCK',
    )!;

    // 件数不匹配拦截
    expect(
      allocateSnsForOutbound(state, {
        physicalWarehouseId: 'WH-EC-SH',
        logicalWarehouseId: 'LW-EC-SH-GOOD',
        baseMaterialCode: 'QS-GAN-140W',
        qty: 2,
        orderId: 'ord-test',
        fulfillmentId: 'fo-test',
        requestedSns: [targetSn.snCode],
        refDoc: TEST_REF,
      }).code,
    ).toBe('SN_COUNT_MISMATCH');

    // 重复SN拦截
    expect(
      allocateSnsForOutbound(state, {
        physicalWarehouseId: 'WH-EC-SH',
        logicalWarehouseId: 'LW-EC-SH-GOOD',
        baseMaterialCode: 'QS-GAN-140W',
        qty: 2,
        orderId: 'ord-test',
        fulfillmentId: 'fo-test',
        requestedSns: [targetSn.snCode, targetSn.snCode],
        refDoc: TEST_REF,
      }).code,
    ).toBe('DUPLICATE_SN');

    // 不存在SN拦截
    expect(
      allocateSnsForOutbound(state, {
        physicalWarehouseId: 'WH-EC-SH',
        logicalWarehouseId: 'LW-EC-SH-GOOD',
        baseMaterialCode: 'QS-GAN-140W',
        qty: 1,
        orderId: 'ord-test',
        fulfillmentId: 'fo-test',
        requestedSns: ['SN-FAKE-999999'],
        refDoc: TEST_REF,
      }).code,
    ).toBe('SN_NOT_FOUND');

    // 跨仓错发拦截
    expect(
      allocateSnsForOutbound(state, {
        physicalWarehouseId: 'WH-SC-SZ',
        logicalWarehouseId: 'LW-SC-SZ-GOOD',
        baseMaterialCode: 'QS-GAN-140W',
        qty: 1,
        orderId: 'ord-test',
        fulfillmentId: 'fo-test',
        requestedSns: [targetSn.snCode],
        refDoc: TEST_REF,
      }).code,
    ).toBe('SN_STATE_OR_WAREHOUSE_INVALID');

    // 正常绑定出库
    const bindOk = allocateSnsForOutbound(state, {
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-GAN-140W',
      qty: 1,
      orderId: 'ord-test',
      fulfillmentId: 'fo-test',
      requestedSns: [targetSn.snCode],
      refDoc: TEST_REF,
    });
    expect(bindOk.ok).toBe(true);
    expect(bindOk.assignedSns).toEqual([targetSn.snCode]);
    expect(targetSn.status).toBe('SHIPPED');

    // 再次使用同一已出库 SN 必须严格阻断（防重用）
    const reuseRes = allocateSnsForOutbound(state, {
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-GAN-140W',
      qty: 1,
      orderId: 'ord-test-2',
      fulfillmentId: 'fo-test-2',
      requestedSns: [targetSn.snCode],
      refDoc: TEST_REF,
    });
    expect(reuseRes.ok).toBe(false);
    expect(reuseRes.code).toBe('SN_STATE_OR_WAREHOUSE_INVALID');

    // 采购收货生成新 SN
    const genSns = generateSnsForInbound(state, {
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-GAN-140W',
      qty: 2,
      refDoc: TEST_REF,
    });
    expect(genSns).toHaveLength(2);
    expect(state.inventory.snItems.find((s) => s.snCode === genSns[0])?.status).toBe('IN_STOCK');

    // 2. FEFO 90天临期检测与最早效期优先跨批次扣减
    const alerted = refreshNearExpiryAlerts(state, '2026-12-16T10:30:00+08:00');
    expect(alerted.some((b) => b.batchNo === 'LOT-PB20K-260130')).toBe(true);
    expect(alerted.some((b) => b.batchNo === 'LOT-PB20K-260820')).toBe(false);

    // WH-EC-SH / LW-EC-SH-GOOD 拥有 LOT-PB20K-260130 (6件, 2027-01-30) 与 LOT-PB20K-260820 (12件, 2027-08-20)
    // 扣减 8 件必须先全扣最早效期 6 件，再扣次早效期 2 件
    const fefoRes = deductFefoBatches(state, {
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-PB-20K',
      qty: 8,
      refDoc: TEST_REF,
    });
    expect(fefoRes.deductedBatches).toEqual([
      { batchNo: 'LOT-PB20K-260130', qty: 6 },
      { batchNo: 'LOT-PB20K-260820', qty: 2 },
    ]);
    expect(state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260130')?.qty).toBe(0);
    expect(state.inventory.batches.find((b) => b.batchNo === 'LOT-PB20K-260820')?.qty).toBe(10);
  });

  it('渠道分配比例 !== 10000bp 强拦截与高/中/低三档阶梯防超卖店铺镜像公式精准校验', () => {
    const state = createInitialSeedState();

    // 非 10000bp 严格拦截且原子回滚
    const badUnder = applyOmsAction(state, {
      type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
      ratios: {
        'SHOP-TM-01': 3000,
        'SHOP-JD-01': 2500,
        'SHOP-DY-01': 1500,
        'SHOP-WX-01': 1500,
        'SHOP-B2B-01': 1000, // 合计 9500bp
      },
    });
    expect(badUnder.result.ok).toBe(false);
    expect(badUnder.result.code).toBe('CHANNEL_RATIO_NOT_10000_BP');
    expect(badUnder.state).toBe(state);

    const badOver = applyOmsAction(state, {
      type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
      ratios: {
        'SHOP-TM-01': 4500,
        'SHOP-JD-01': 2500,
        'SHOP-DY-01': 1500,
        'SHOP-WX-01': 1500,
        'SHOP-B2B-01': 1000, // 合计 11000bp
      },
    });
    expect(badOver.result.ok).toBe(false);
    expect(badOver.result.code).toBe('CHANNEL_RATIO_NOT_10000_BP');

    // 合规 10000bp 立即生效并刷新镜像
    const validUpdate = applyOmsAction(state, {
      type: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
      ratios: {
        'SHOP-TM-01': 5000,
        'SHOP-JD-01': 2000,
        'SHOP-DY-01': 1000,
        'SHOP-WX-01': 1000,
        'SHOP-B2B-01': 1000,
      },
    });
    expect(validUpdate.result.ok).toBe(true);
    const nextState = validUpdate.state;

    // 校验高水位（QS-GAN-140W 三大中心仓净可发布池 P = 72+79+70 = 221 >= 200, lambda = 1.0）
    const tmGan = nextState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-TM-01' && m.salesProductSkuCode === 'SP-GAN-140W',
    )!;
    expect(tmGan.basePoolAvailableQty).toBe(221);
    expect(tmGan.ladderFactor).toBe(1.0);
    expect(tmGan.channelRatio).toBe(0.5);
    expect(tmGan.publishedQty).toBe(
      tmGan.activityLockedQty + Math.max(0, Math.floor(221 * 0.5 * 1.0) - tmGan.shopSafetyStockQty),
    );

    // 校验中水位（QS-DOCK-USB4 三大中心仓净可发布池 P = 38+39+27 = 104 ∈ [50,200), lambda = 0.5）
    const jdDock = nextState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-JD-01' && m.salesProductSkuCode === 'SP-DOCK-USB4',
    )!;
    expect(jdDock.basePoolAvailableQty).toBe(104);
    expect(jdDock.ladderFactor).toBe(0.5);
    expect(jdDock.publishedQty).toBe(
      jdDock.activityLockedQty + Math.max(0, Math.floor(104 * 0.2 * 0.5) - jdDock.shopSafetyStockQty),
    );

    // 校验低水位（QS-PB-20K 三大中心仓净可发布池 P = 13+8+5 = 26 < 50）
    // PRIMARY_SHOP_ONLY 模式：天猫主店 lambda=1.0，小程序非主店 lambda=0
    const tmPb = nextState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-TM-01' && m.salesProductSkuCode === 'SP-PB-20K',
    )!;
    const wxPb = nextState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-WX-01' && m.salesProductSkuCode === 'SP-PB-20K',
    )!;
    expect(tmPb.basePoolAvailableQty).toBe(26);
    expect(tmPb.ladderFactor).toBe(1.0);
    expect(wxPb.ladderFactor).toBe(0);
    expect(wxPb.publishedQty).toBe(wxPb.activityLockedQty);

    // 切换低水位为 FIXED_QUOTA（fixedQuotaQty=3）后重算，小程序获得配额上限保护
    const invRule = nextState.strategies.find((r) => r.category === 'INVENTORY_SYNC')!;
    (invRule.action as Record<string, unknown>).lowMode = 'FIXED_QUOTA';
    (invRule.action as Record<string, unknown>).fixedQuotaQty = 3;
    recalcShopInventoryMirrors(nextState);
    const wxPbFixed = nextState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-WX-01' && m.salesProductSkuCode === 'SP-PB-20K',
    )!;
    expect(wxPbFixed.ladderFactor).toBe(1.0);
    expect(wxPbFixed.publishedQty).toBeLessThanOrEqual(3 + wxPbFixed.activityLockedQty);
  });

  it('仓内冻结/释放、盘点、WMS对账、仓间调拨全链路与采购入库均保持守恒', () => {
    let state = createInitialSeedState();

    // 冻结 + 活动池 + 提前释放
    const freezeRes = applyOmsAction(state, {
      type: 'INVENTORY_MANUAL_FREEZE',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-CBL-240W',
      qty: 10,
      campaignName: '年终极客闪购锁库',
      shopId: 'SHOP-TM-01',
    });
    expect(freezeRes.result.ok).toBe(true);
    state = freezeRes.state;
    assertFullConservation(state);

    const createdPool = state.inventory.activityPools.find(
      (p) => p.campaignName === '年终极客闪购锁库',
    )!;
    const relPoolRes = applyOmsAction(state, {
      type: 'INVENTORY_RELEASE_FREEZE',
      poolId: createdPool.id,
    });
    expect(relPoolRes.result.ok).toBe(true);
    state = relPoolRes.state;
    assertFullConservation(state);

    // 释放预占单据（不含活动池）
    const docFreeze = applyOmsAction(state, {
      type: 'INVENTORY_MANUAL_FREEZE',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-HUB-MINI',
      qty: 5,
    });
    expect(docFreeze.result.ok).toBe(true);
    state = docFreeze.state;
    const relDoc = applyOmsAction(state, {
      type: 'INVENTORY_RELEASE_FREEZE',
      stockDocId: docFreeze.result.primaryDoc!.docId,
    });
    expect(relDoc.result.ok).toBe(true);
    state = relDoc.state;

    // 开关镜像同步、安全库存、盘点调整、WMS对账、释放报缺
    const mirrorId = state.inventory.shopMirrors[0].id;
    state = applyOmsAction(state, { type: 'INVENTORY_TOGGLE_SHOP_SYNC', mirrorId, enabled: false }).state;
    state = applyOmsAction(state, { type: 'INVENTORY_TOGGLE_SHOP_SYNC', mirrorId, enabled: true }).state;
    state = applyOmsAction(state, { type: 'INVENTORY_RECALC_SHOP_MIRRORS' }).state;

    const linv = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-HUB-MINI',
    )!;
    state = applyOmsAction(state, {
      type: 'INVENTORY_UPDATE_SAFETY_STOCK',
      logicalInventoryId: linv.id,
      safetyStockQty: 20,
    }).state;
    state = applyOmsAction(state, {
      type: 'INVENTORY_STOCKTAKE_ADJUST',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      baseMaterialCode: 'QS-HUB-MINI',
      countedQty: linv.onHandQty + 3,
      reason: '年终盘盈入账',
    }).state;

    const recRes = applyOmsAction(state, {
      type: 'INVENTORY_WMS_RECONCILE',
      physicalWarehouseId: 'WH-EC-SH',
    });
    expect(recRes.result.ok).toBe(true);
    state = recRes.state;

    const alertId = state.inventory.stockoutAlerts[0].id;
    state = applyOmsAction(state, { type: 'INVENTORY_RELEASE_STOCKOUT_ALERT', alertId }).state;

    // 仓间调拨全链路：CREATE -> SHIP_OUT -> RECEIVE_IN
    const trCreate = applyOmsAction(state, {
      type: 'TRANSFER_CREATE',
      fromWarehouseId: 'WH-EC-SH',
      toWarehouseId: 'WH-ST-SH',
      lines: [{ baseMaterialCode: 'QS-MAG-QI2', qty: 3 }],
    });
    expect(trCreate.result.ok).toBe(true);
    state = trCreate.state;
    assertFullConservation(state);
    const trId = trCreate.result.primaryDoc!.docId;

    const trShip = applyOmsAction(state, { type: 'TRANSFER_SHIP_OUT', transferId: trId });
    expect(trShip.result.ok).toBe(true);
    state = trShip.state;
    assertFullConservation(state);

    const trRecv = applyOmsAction(state, { type: 'TRANSFER_RECEIVE_IN', transferId: trId });
    expect(trRecv.result.ok).toBe(true);
    state = trRecv.state;
    assertFullConservation(state);

    // 采购全链路与大促暂停释放锁库
    const poCreate = applyOmsAction(state, {
      type: 'PURCHASE_CREATE_ORDER',
      payload: {
        supplierId: 'SUP-01',
        supplierName: '深圳硅能微电子科技有限公司',
        targetWarehouseId: 'WH-EC-SH',
        lines: [{ baseMaterialCode: 'QS-GAN-140W', orderQty: 5, unitCostCents: 21000 }],
      },
    });
    expect(poCreate.result.ok).toBe(true);
    state = poCreate.state;
    const poId = poCreate.result.primaryDoc!.docId;

    state = applyOmsAction(state, { type: 'PURCHASE_APPROVE_ORDER', poId }).state;
    assertFullConservation(state);
    state = applyOmsAction(state, { type: 'PURCHASE_RECEIVE_INBOUND', poId }).state;
    assertFullConservation(state);

    const prTarget = state.supplyPromo.purchaseReturns.find((r) => r.status !== 'COMPLETED');
    if (prTarget) {
      const prDone = applyOmsAction(state, {
        type: 'PURCHASE_RETURN_COMPLETE',
        returnId: prTarget.id,
      });
      expect(prDone.result.ok).toBe(true);
      state = prDone.state;
      assertFullConservation(state);
    }

    const camp = state.supplyPromo.campaigns.find((c) => c.status === 'ACTIVE');
    if (camp) {
      const campRes = applyOmsAction(state, {
        type: 'CAMPAIGN_PAUSE_AND_RELEASE',
        campaignId: camp.id,
      });
      expect(campRes.result.ok).toBe(true);
      state = campRes.state;
      assertFullConservation(state);
    }
  });
});
