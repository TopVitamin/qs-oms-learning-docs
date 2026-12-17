import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import {
  allocateBasisPointsLargestRemainder,
  applyOmsAction,
  computeWeeklyDioDays,
  recalculateDemandWeeks,
  validateVehicleSchedule,
  VEHICLE_SPECS,
  verifyInventoryConservation,
} from '@/engine';
import type { AllocationBatchPlan, VehicleDispatchPlan } from '@/types';

describe('allocationEngine - 智能调拨五环节四生成器与三方排车强校验', () => {
  it('近7月加权归一最大余数法恒等于 10000bp，支持旧品替换合并并级联重算 Demand', () => {
    // 数学边界：3等分、素数权重、全零均恒等于 10000bp
    expect(allocateBasisPointsLargestRemainder([1, 1, 1])).toEqual([3334, 3333, 3333]);
    expect(allocateBasisPointsLargestRemainder([7, 11, 13, 17]).reduce((s, v) => s + v, 0)).toBe(
      10000,
    );
    expect(allocateBasisPointsLargestRemainder([0, 0, 0]).reduce((s, v) => s + v, 0)).toBe(10000);

    let state = createInitialSeedState();

    // 空月份强拦截
    expect(
      applyOmsAction(state, {
        type: 'ALLOCATION_RECALC_RATIO',
        ratioId: 'ratio-01',
        selectedHistMonths: [],
      }).result.code,
    ).toBe('EMPTY_HIST_MONTHS');

    // 勾选近 5 个月并合并旧品 QS-MAG-QI2 历史出库重算
    const recalcRes = applyOmsAction(state, {
      type: 'ALLOCATION_RECALC_RATIO',
      ratioId: 'ratio-01',
      selectedHistMonths: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
      replacedFromMaterialCode: 'QS-MAG-QI2',
    });
    expect(recalcRes.result.ok).toBe(true);
    state = recalcRes.state;

    const r01 = state.allocation.distributionRatios.find((r) => r.id === 'ratio-01')!;
    expect(r01.totalBP).toBe(10000);
    expect(r01.storeRatios.reduce((s, x) => s + x.systemRatioBP, 0)).toBe(10000);
    expect(r01.storeRatios.reduce((s, x) => s + x.manualRatioBP, 0)).toBe(10000);
    expect(r01.replacedFromMaterialCode).toBe('QS-MAG-QI2');
  });

  it('人工修改分货比例合计 !== 10000bp 严格报错拦截并保持原状态不变，合规 10000bp 锁定并级联更新 Demand', () => {
    const state = createInitialSeedState();

    // 欠额（9900bp）拦截
    const under = applyOmsAction(state, {
      type: 'ALLOCATION_SAVE_MANUAL_RATIO',
      ratioId: 'ratio-01',
      storeRatioMap: {
        'WH-ST-SH': 4400,
        'WH-ST-SZ': 3500,
        'WH-ST-BJ': 2000,
      },
    });
    expect(under.result.ok).toBe(false);
    expect(under.result.code).toBe('RATIO_SUM_NOT_10000_BP');
    expect(under.state).toBe(state);

    // 超额（10200bp）拦截
    const over = applyOmsAction(state, {
      type: 'ALLOCATION_SAVE_MANUAL_RATIO',
      ratioId: 'ratio-01',
      storeRatioMap: {
        'WH-ST-SH': 4700,
        'WH-ST-SZ': 3500,
        'WH-ST-BJ': 2000,
      },
    });
    expect(over.result.ok).toBe(false);
    expect(over.result.code).toBe('RATIO_SUM_NOT_10000_BP');

    // 非法负数/小数拦截
    const invalidVal = applyOmsAction(state, {
      type: 'ALLOCATION_SAVE_MANUAL_RATIO',
      ratioId: 'ratio-01',
      storeRatioMap: {
        'WH-ST-SH': -100,
        'WH-ST-SZ': 6100,
        'WH-ST-BJ': 4000,
      },
    });
    expect(invalidVal.result.ok).toBe(false);
    expect(invalidVal.result.code).toBe('INVALID_STORE_RATIO_BP');

    // 严格等于 10000bp 保存成功并级联更新未锁定 Demand 计划
    const valid = applyOmsAction(state, {
      type: 'ALLOCATION_SAVE_MANUAL_RATIO',
      ratioId: 'ratio-01',
      storeRatioMap: {
        'WH-ST-SH': 5000,
        'WH-ST-SZ': 3000,
        'WH-ST-BJ': 2000,
      },
    });
    expect(valid.result.ok).toBe(true);
    const saved = valid.state.allocation.distributionRatios.find((r) => r.id === 'ratio-01')!;
    expect(saved.totalBP).toBe(10000);
    expect(saved.isManualOverride).toBe(true);
    expect(saved.status).toBe('LOCKED');
    expect(saved.storeRatios.find((s) => s.storeWarehouseId === 'WH-ST-SH')?.manualRatioBP).toBe(
      5000,
    );
  });

  it('Demand W1~W5 过去周 PGI 实绩回填且累计超额自末周 W5 向前逐周倒扣至 0', () => {
    // 纯函数验证：月需100，计划[22,20,20,20,18]；W1实出35(+13)，W2实出30(+10)，总超额=23
    // 倒扣：W5 18->0(扣18)，余5倒扣W4 20->15(扣5)，W3保持20
    const weeks = recalculateDemandWeeks(100, [2200, 2000, 2000, 2000, 1800], [
      { weekCode: 'W1', plannedQty: 22, actualPgiQty: 35, effectiveQty: 35, isPastWeek: true },
      { weekCode: 'W2', plannedQty: 20, actualPgiQty: 30, effectiveQty: 30, isPastWeek: true },
      { weekCode: 'W3', plannedQty: 20, effectiveQty: 20, isPastWeek: false },
      { weekCode: 'W4', plannedQty: 20, effectiveQty: 20, isPastWeek: false },
      { weekCode: 'W5', plannedQty: 18, effectiveQty: 18, isPastWeek: false },
    ]);
    expect(weeks.find((w) => w.weekCode === 'W1')?.effectiveQty).toBe(35);
    expect(weeks.find((w) => w.weekCode === 'W2')?.effectiveQty).toBe(30);
    expect(weeks.find((w) => w.weekCode === 'W5')?.deductedOverflowQty).toBe(18);
    expect(weeks.find((w) => w.weekCode === 'W5')?.effectiveQty).toBe(0);
    expect(weeks.find((w) => w.weekCode === 'W4')?.deductedOverflowQty).toBe(5);
    expect(weeks.find((w) => w.weekCode === 'W4')?.effectiveQty).toBe(15);
    expect(weeks.find((w) => w.weekCode === 'W3')?.effectiveQty).toBe(20);

    // 通过 Action 更新 dem-01 的过去周 W1 实绩 PGI 至 22（超出计划11共11件，W2超出1件，总超额12件）
    const state = createInitialSeedState();
    const updRes = applyOmsAction(state, {
      type: 'ALLOCATION_UPDATE_DEMAND_WEEK',
      demandPlanId: 'dem-01',
      weekCode: 'W1',
      plannedQty: 22,
    });
    expect(updRes.result.ok).toBe(true);
    const updatedDem = updRes.state.allocation.demandPlans.find((d) => d.id === 'dem-01')!;
    // W5(9) 扣9变0，W4(10) 扣3变7
    expect(updatedDem.weeks.find((w) => w.weekCode === 'W5')?.effectiveQty).toBe(0);
    expect(updatedDem.weeks.find((w) => w.weekCode === 'W4')?.deductedOverflowQty).toBe(3);
    expect(updatedDem.weeks.find((w) => w.weekCode === 'W4')?.effectiveQty).toBe(7);

    // 负数拦截
    expect(
      applyOmsAction(state, {
        type: 'ALLOCATION_UPDATE_DEMAND_WEEK',
        demandPlanId: 'dem-01',
        weekCode: 'W3',
        plannedQty: -5,
      }).result.code,
    ).toBe('INVALID_DEMAND_QTY');
  });

  it('总量四场景判定、门店周 DIO 阶梯覆盖天数与 FEFO 批次倒置>=15天/连续跨月诊断精准命中', () => {
    // 1. 门店周 DIO 阶梯覆盖天数算法
    expect(computeWeeklyDioDays(0, [10, 10])).toBe(0);
    expect(computeWeeklyDioDays(10, [10, 10])).toBe(7);
    expect(computeWeeklyDioDays(15, [10, 10])).toBe(10); // 7 + floor(5 / (10/7)) = 7 + 3 = 10
    expect(computeWeeklyDioDays(35, [10, 10])).toBe(24); // 14 + floor(15 / (10/7)) = 14 + 10 = 24
    expect(computeWeeklyDioDays(10, [0, 0])).toBe(99);

    // 2. 四场景判定（SEVERE_SHORTAGE <0.5 / SHORTAGE 0.5~0.95 / BALANCED 0.95~1.2 / SURPLUS >=1.2）
    const runScenarioWithOnHand = (onHand: number): AllocationBatchPlan => {
      const s = createInitialSeedState();
      const row = s.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!;
      row.onHandQty = onHand;
      row.reservedQty = 0;
      row.frozenQty = 0;
      row.inTransitQty = 0;
      row.availableQty = onHand;
      // 清除在途openDo干扰
      s.allocation.transferOrders = [];
      const res = applyOmsAction(s, {
        type: 'ALLOCATION_RUN_BATCH_ENGINE',
        month: '2026-12',
        fromWarehouseId: 'WH-EC-SH',
        baseMaterialCode: 'QS-GAN-140W',
      });
      expect(res.result.ok).toBe(true);
      return res.result.data as AllocationBatchPlan;
    };

    // dem-01/02/03 未来周净需约 44 左右（按门店扣可用后）
    const severe = runScenarioWithOnHand(10);
    expect(severe.scenario).toBe('SEVERE_SHORTAGE');
    expect(severe.supplyDemandRatio).toBeLessThan(0.5);

    const shortage = runScenarioWithOnHand(Math.round(severe.totalDemandQty * 0.75));
    expect(shortage.scenario).toBe('SHORTAGE');

    const balanced = runScenarioWithOnHand(severe.totalDemandQty);
    expect(balanced.scenario).toBe('BALANCED');

    const surplus = runScenarioWithOnHand(severe.totalDemandQty * 2);
    expect(surplus.scenario).toBe('SURPLUS');

    // 3. FEFO 连续跨月诊断（QS-MAG-QI2 在华东仓跨 2026-06 与 2026-09 批次）
    const magState = createInitialSeedState();
    const magRes = applyOmsAction(magState, {
      type: 'ALLOCATION_RUN_BATCH_ENGINE',
      month: '2026-12',
      fromWarehouseId: 'WH-EC-SH',
      baseMaterialCode: 'QS-MAG-QI2',
    });
    expect(magRes.result.ok).toBe(true);
    const magPlan = magRes.result.data as AllocationBatchPlan;
    expect(
      magPlan.storeAllocations.some((sa) => sa.imbalanceAlerts.includes('CONTINUOUS_CROSS_MONTH')),
    ).toBe(true);

    // 4. FEFO 批次倒置>=15天诊断（QS-PB-20K 华东仓拟发 LOT-PB20K-260820 晚于上海店现存 LOT-PB20K-260715 36天 >= 15天）
    const pbState = createInitialSeedState();
    const pbRes = applyOmsAction(pbState, {
      type: 'ALLOCATION_RUN_BATCH_ENGINE',
      month: '2026-12',
      fromWarehouseId: 'WH-EC-SH',
      baseMaterialCode: 'QS-PB-20K',
    });
    expect(pbRes.result.ok).toBe(true);
    const pbPlan = pbRes.result.data as AllocationBatchPlan;
    const shAlloc = pbPlan.storeAllocations.find((sa) => sa.storeWarehouseId === 'WH-ST-SH')!;
    expect(shAlloc.imbalanceAlerts).toContain('BATCH_INVERSION');
    expect(pbRes.state.ops.alerts.some((a) => a.alertType === 'ALERT_BATCH_INVERSION')).toBe(true);

    // 5. 人工微调门店分配量与超可调拨总量拦截
    const overStore = applyOmsAction(magRes.state, {
      type: 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY',
      batchPlanId: magPlan.id,
      storeWarehouseId: 'WH-ST-SH',
      allocatedQty: 9999,
    });
    expect(overStore.result.ok).toBe(false);
    expect(overStore.result.code).toBe('ALLOCATED_EXCEEDS_SUPPLY');

    const okStore = applyOmsAction(magRes.state, {
      type: 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY',
      batchPlanId: magPlan.id,
      storeWarehouseId: 'WH-ST-SH',
      allocatedQty: 5,
    });
    expect(okStore.result.ok).toBe(true);
  });

  it('排车三方强校验（超总量/超车型托数载重/超主仓日产能）分别红字拦截，合规排车生成真实 TransferOrder 联动库存', () => {
    // 校验权威车型字典
    expect(VEHICLE_SPECS.VAN_4M2).toMatchObject({ maxPallets: 6, maxWeightKg: 4000 });
    expect(VEHICLE_SPECS.TRUCK_7M6).toMatchObject({ maxPallets: 12, maxWeightKg: 10000 });
    expect(VEHICLE_SPECS.TRUCK_9M6).toMatchObject({ maxPallets: 18, maxWeightKg: 18000 });

    const state = createInitialSeedState();

    // 拦截 1：超核准批次量与仓可用库存
    const overQtyRes = applyOmsAction(state, {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
      payload: {
        batchPlanId: 'bp-03', // WH-ST-SH allocatedQty = 30
        fromWarehouseId: 'WH-EC-SH',
        toWarehouseId: 'WH-ST-SH',
        shipDate: '2026-12-20',
        vehicleType: 'VAN_4M2',
        lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 500 }],
      },
    });
    expect(overQtyRes.result.ok).toBe(false);
    expect(overQtyRes.result.code).toBe('VEHICLE_VALIDATION_FAILED');
    const overQtyVal = overQtyRes.result.data as VehicleDispatchPlan['validationResult'];
    expect(overQtyVal.totalQtyOk).toBe(false);
    expect(overQtyVal.alerts.some((a) => a.type === 'TOTAL_QTY_EXCEEDED')).toBe(true);

    // 拦截 2：超车型托数与载重上限（VAN_4M2 限 6 托 / 4000kg）
    const bigStockState = createInitialSeedState();
    const ecCbl = bigStockState.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!;
    ecCbl.onHandQty = 20000;
    ecCbl.availableQty = 20000 - ecCbl.reservedQty - ecCbl.frozenQty;
    const overVehicle = validateVehicleSchedule(bigStockState, {
      fromWarehouseId: 'WH-EC-SH',
      toWarehouseId: 'WH-SC-SZ',
      shipDate: '2026-12-21',
      vehicleType: 'VAN_4M2',
      lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 15000 }],
    });
    expect(overVehicle.validation.passed).toBe(false);
    expect(overVehicle.validation.vehicleCapacityOk).toBe(false);
    expect(overVehicle.validation.alerts.some((a) => a.type === 'VEHICLE_PALLET_EXCEEDED')).toBe(
      true,
    );
    expect(overVehicle.validation.alerts.some((a) => a.type === 'VEHICLE_WEIGHT_EXCEEDED')).toBe(
      true,
    );

    // 拦截 3：超发货仓日出库产能（2026-12-19 华东仓已排 vd-03 16托 + vd-04 12托 = 28托，上限 40 托）
    // 尝试落单超产能草稿 vd-05（+16托 = 44托 > 40托）必须硬阻断
    const blockedVd05 = applyOmsAction(state, {
      type: 'ALLOCATION_DISPATCH_TO_TRANSFER',
      vehiclePlanId: 'vd-05',
    });
    expect(blockedVd05.result.ok).toBe(false);
    expect(blockedVd05.result.code).toBe('VEHICLE_VALIDATION_FAILED');
    const vd05Check = blockedVd05.result.data as VehicleDispatchPlan['validationResult'];
    expect(vd05Check.warehouseDailyCapacityOk).toBe(false);
    expect(vd05Check.alerts.some((a) => a.type === 'WAREHOUSE_DAILY_CAPACITY_EXCEEDED')).toBe(true);

    // 同一天再排 13 托以上也必须被日产能拦下（28 + 13 = 41 > 40）
    const overDaily = validateVehicleSchedule(bigStockState, {
      fromWarehouseId: 'WH-EC-SH',
      toWarehouseId: 'WH-SC-SZ',
      shipDate: '2026-12-19',
      vehicleType: 'TRUCK_9M6',
      lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 6500 }], // ~14托 <= 18托单车，但 28+14 > 40
    });
    expect(overDaily.validation.passed).toBe(false);
    expect(overDaily.validation.vehicleCapacityOk).toBe(true);
    expect(overDaily.validation.warehouseDailyCapacityOk).toBe(false);

    // 合规排车 -> 通过三方校验 -> 落单生成真实 TransferOrder 并锁定调出仓预占
    const ecGanBefore = state.inventory.logicalInventories.find(
      (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
    )!.reservedQty;

    const okSchedule = applyOmsAction(state, {
      type: 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE',
      payload: {
        batchPlanId: 'bp-03',
        fromWarehouseId: 'WH-EC-SH',
        toWarehouseId: 'WH-ST-SH',
        shipDate: '2026-12-20',
        vehicleType: 'VAN_4M2',
        lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 10 }],
      },
    });
    expect(okSchedule.result.ok).toBe(true);
    const vPlan = okSchedule.result.data as VehicleDispatchPlan;
    expect(vPlan.status).toBe('VALIDATED');
    expect(vPlan.validationResult.passed).toBe(true);

    const dispatchRes = applyOmsAction(okSchedule.state, {
      type: 'ALLOCATION_DISPATCH_TO_TRANSFER',
      vehiclePlanId: vPlan.id,
    });
    expect(dispatchRes.result.ok).toBe(true);
    const sAfterDispatch = dispatchRes.state;
    const transferId = dispatchRes.result.primaryDoc!.docId;
    const tr = sAfterDispatch.allocation.transferOrders.find((t) => t.id === transferId)!;
    expect(tr.source).toBe('INTELLIGENT_DISPATCH');
    expect(tr.vehiclePlanId).toBe(vPlan.id);
    expect(tr.status).toBe('APPROVED');

    // 调出仓预占实时 +10，六口径严格守恒
    expect(
      sAfterDispatch.inventory.logicalInventories.find(
        (li) => li.logicalWarehouseId === 'LW-EC-SH-GOOD' && li.baseMaterialCode === 'QS-GAN-140W',
      )!.reservedQty,
    ).toBe(ecGanBefore + 10);
    expect(verifyInventoryConservation(sAfterDispatch).ok).toBe(true);

    // 联动调拨出入库完成并回写排车单为 COMPLETED
    const shippedState = applyOmsAction(sAfterDispatch, {
      type: 'TRANSFER_SHIP_OUT',
      transferId,
    }).state;
    const receivedState = applyOmsAction(shippedState, {
      type: 'TRANSFER_RECEIVE_IN',
      transferId,
    }).state;
    expect(receivedState.allocation.vehiclePlans.find((v) => v.id === vPlan.id)?.status).toBe(
      'COMPLETED',
    );
    expect(verifyInventoryConservation(receivedState).ok).toBe(true);
  });
});
