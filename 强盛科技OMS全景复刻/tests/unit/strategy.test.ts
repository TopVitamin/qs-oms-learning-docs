import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import {
  applyOmsAction,
  dryRunCategoryRules,
  evaluateAfterSalesAutoAudit,
  evaluateCondition,
  evaluateConditionGroup,
  evaluateInvoiceDelayRule,
  ingestAndRunOrder,
} from '@/engine';
import type {
  GwpPromotionAction,
  InventorySyncAction,
  SalesOrder,
  ScalperGuardAction,
  StrategyCategory,
  WarehouseRoutingAction,
} from '@/types';

const ALL_11_CATEGORIES: StrategyCategory[] = [
  'SCALPER_GUARD',
  'ORDER_TAGGING',
  'GWP_PROMOTION',
  'HOLD_RULE',
  'AUTO_AUDIT',
  'MERGE_SPLIT',
  'WAREHOUSE_ROUTING',
  'LOGISTICS_MATCH',
  'AFTERSALES_AUTO_AUDIT',
  'INVENTORY_SYNC',
  'INVOICE_DELAY',
];

describe('strategyEngine - 11类可视化策略引擎、实时热生效与Dry-Run试跑', () => {
  it('覆盖全部 11 类 StrategyCategory，支持 10 类运算符与 AND/OR 条件组求值及优先级管理', () => {
    let state = createInitialSeedState();
    const presentCategories = new Set(state.strategies.map((r) => r.category));
    for (const cat of ALL_11_CATEGORIES) {
      expect(presentCategories.has(cat)).toBe(true);
    }

    // 10 类运算符全覆盖
    const ctx: Record<string, unknown> = {
      shopId: 'SHOP-TM-01',
      paidAmountCents: 89900,
      totalItemQty: 3,
      tags: ['TAG_VIP_MEMBER', 'TAG_HIGH_VALUE'],
      buyerRemark: '请发顺丰保价',
    };
    expect(evaluateCondition({ id: '1', field: 'shopId', operator: 'EQ', value: 'SHOP-TM-01' }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '2', field: 'shopId', operator: 'NEQ', value: 'SHOP-JD-01' }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '3', field: 'paidAmountCents', operator: 'GT', value: 80000 }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '4', field: 'paidAmountCents', operator: 'GTE', value: 89900 }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '5', field: 'totalItemQty', operator: 'LT', value: 5 }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '6', field: 'totalItemQty', operator: 'LTE', value: 3 }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '7', field: 'shopId', operator: 'IN', value: ['SHOP-TM-01', 'SHOP-DY-01'] }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '8', field: 'shopId', operator: 'NOT_IN', value: ['SHOP-JD-01'] }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '9', field: 'tags', operator: 'CONTAINS', value: 'TAG_HIGH_VALUE' }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '10', field: 'tags', operator: 'NOT_CONTAINS', value: 'TAG_SCALPER_SUSPECT' }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '11', field: 'buyerRemark', operator: 'CONTAINS', value: '顺丰' }, ctx).matched).toBe(true);
    expect(evaluateCondition({ id: '12', field: 'buyerRemark', operator: 'NOT_CONTAINS', value: '拒收' }, ctx).matched).toBe(true);

    // AND / OR / 空条件组
    expect(
      evaluateConditionGroup(
        {
          logic: 'AND',
          conditions: [
            { id: 'a1', field: 'shopId', operator: 'EQ', value: 'SHOP-TM-01' },
            { id: 'a2', field: 'totalItemQty', operator: 'GT', value: 10 },
          ],
        },
        ctx,
      ).matched,
    ).toBe(false);
    expect(
      evaluateConditionGroup(
        {
          logic: 'OR',
          conditions: [
            { id: 'o1', field: 'shopId', operator: 'EQ', value: 'SHOP-TM-01' },
            { id: 'o2', field: 'totalItemQty', operator: 'GT', value: 10 },
          ],
        },
        ctx,
      ).matched,
    ).toBe(true);
    expect(evaluateConditionGroup({ logic: 'AND', conditions: [] }, ctx).matched).toBe(true);

    // 优先级调整与边界守卫 + 规则 CRUD + 渠道配置保存
    const tagRules = state.strategies
      .filter((r) => r.category === 'ORDER_TAGGING')
      .sort((a, b) => a.priority - b.priority);
    const boundaryFail = applyOmsAction(state, {
      type: 'STRATEGY_MOVE_PRIORITY',
      ruleId: tagRules[0].id,
      direction: 'up',
    });
    expect(boundaryFail.result.ok).toBe(false);
    expect(boundaryFail.result.code).toBe('PRIORITY_BOUNDARY');

    const moveDown = applyOmsAction(state, {
      type: 'STRATEGY_MOVE_PRIORITY',
      ruleId: tagRules[0].id,
      direction: 'down',
    });
    expect(moveDown.result.ok).toBe(true);
    state = moveDown.state;
    const reordered = state.strategies
      .filter((r) => r.category === 'ORDER_TAGGING')
      .sort((a, b) => a.priority - b.priority);
    expect(reordered[0].id).toBe(tagRules[1].id);

    // 新建 -> 编辑升级版本 -> 删除规则
    const createdRes = applyOmsAction(state, {
      type: 'STRATEGY_CREATE_RULE',
      draft: {
        code: 'STR-TAG-CUSTOM',
        name: '测试自定义打标规则',
        category: 'ORDER_TAGGING',
        description: '测试自定义打标说明',
        enabled: true,
        stopOnMatch: false,
        shopScope: [],
        effectiveFrom: '2026-01-01T00:00:00+08:00',
        effectiveTo: '2027-12-31T23:59:59+08:00',
        conditionGroup: { logic: 'AND', conditions: [] },
        action: { addTags: ['TAG_VIP_MEMBER'], applyTarget: 'SALES_ORDER' },
      },
    });
    expect(createdRes.result.ok).toBe(true);
    state = createdRes.state;
    const createdRule = state.strategies.find((r) => r.code === 'STR-TAG-CUSTOM')!;
    expect(createdRule.version).toBe(1);

    const savedRes = applyOmsAction(state, {
      type: 'STRATEGY_SAVE_RULE',
      rule: { ...createdRule, name: '测试自定义打标规则-V2' },
    });
    expect(savedRes.result.ok).toBe(true);
    state = savedRes.state;
    expect(state.strategies.find((r) => r.id === createdRule.id)?.version).toBe(2);

    const delRes = applyOmsAction(state, { type: 'STRATEGY_DELETE_RULE', ruleId: createdRule.id });
    expect(delRes.result.ok).toBe(true);
    state = delRes.state;
    expect(state.strategies.find((r) => r.id === createdRule.id)).toBeUndefined();

    // 渠道配置修改同步门店 SLA 与并发
    const storeCfg = state.ops.channelConfigs.find((c) => c.targetType === 'STORE')!;
    const saveCfg = applyOmsAction(state, {
      type: 'CHANNEL_CONFIG_SAVE',
      config: { ...storeCfg, storeAcceptSlaMinutes: 20, storeMaxConcurrentOrders: 40 },
    });
    expect(saveCfg.result.ok).toBe(true);
    expect(
      saveCfg.state.master.storeOutlets.find((s) => s.id === storeCfg.targetId)?.acceptSlaMinutes,
    ).toBe(20);
  });

  it('修改开关/阈值/寻仓模式/按库存拆单/库存同步比例后，同一测试单的审单态、赠品、黄牛、分配仓与店铺镜像实时改变', () => {
    // 1. AUTO_AUDIT 开关切换改变审单态
    const baseState = createInitialSeedState();
    const normalPayload = {
      shopId: 'SHOP-JD-01',
      buyerName: '策略测试员',
      buyerPhone: '13800001111',
      receiverName: '策略测试员',
      receiverProvince: '浙江省',
      receiverCity: '杭州市',
      receiverDistrict: '西湖区',
      receiverAddress: '文三路100号',
      items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 1 }],
    };

    const autoOn = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: normalPayload,
    });
    expect(autoOn.result.ok).toBe(true);
    expect(autoOn.state.orders.salesOrders[0].status).toBe('PENDING_SHIPMENT');

    const auditDisabledState = applyOmsAction(baseState, {
      type: 'STRATEGY_TOGGLE',
      ruleId: 'rule-audit-01',
      enabled: false,
    }).state;
    const autoOff = applyOmsAction(auditDisabledState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: normalPayload,
    });
    expect(autoOff.result.ok).toBe(true);
    expect(autoOff.state.orders.salesOrders[0].status).toBe('PENDING_AUDIT');

    // 2. HOLD_RULE 开启 15 分钟付款缓冲后，天猫普通单立刻进入 HOLD 池
    const holdOnState = applyOmsAction(baseState, {
      type: 'STRATEGY_TOGGLE',
      ruleId: 'rule-hold-01',
      enabled: true,
    }).state;
    const tmOrderWithHold = applyOmsAction(holdOnState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: { ...normalPayload, shopId: 'SHOP-TM-01' },
    });
    expect(tmOrderWithHold.state.orders.salesOrders[0].status).toBe('HOLD');
    expect(tmOrderWithHold.state.orders.salesOrders[0].holdReasonCode).toBe('HOLD_PAY_BUFFER');

    // 3. GWP_PROMOTION 启停切换 + 主赠缺货降级备品
    const gwpPayload = {
      shopId: 'SHOP-DY-01',
      buyerName: '赠品测试买家',
      buyerPhone: '13600002222',
      receiverName: '赠品测试买家',
      receiverProvince: '广东省',
      receiverCity: '深圳市',
      receiverDistrict: '南山区',
      receiverAddress: '科技园南区88号',
      items: [{ salesProductSkuCode: 'SP-DOCK-USB4', qty: 1 }],
    };
    const gwpOnRes = applyOmsAction(baseState, { type: 'CREATE_MANUAL_ORDER', payload: gwpPayload });
    const gwpOrder = gwpOnRes.state.orders.salesOrders[0];
    expect(gwpOrder.items.some((i) => i.isGift && i.baseMaterialCode === 'QS-GIFT-BAG')).toBe(true);
    expect(
      (gwpOnRes.state.strategies.find((r) => r.id === 'rule-gwp-01')!.action as GwpPromotionAction)
        .grantedCount,
    ).toBe(19);

    const gwpOffState = applyOmsAction(baseState, {
      type: 'STRATEGY_TOGGLE',
      ruleId: 'rule-gwp-01',
      enabled: false,
    }).state;
    const gwpOffRes = applyOmsAction(gwpOffState, { type: 'CREATE_MANUAL_ORDER', payload: gwpPayload });
    expect(gwpOffRes.state.orders.salesOrders[0].items.some((i) => i.isGift)).toBe(false);

    // 主赠品 QS-GIFT-BAG 全网清零时自动降级备品 QS-CBL-240W
    const fallbackState = createInitialSeedState();
    for (const li of fallbackState.inventory.logicalInventories) {
      if (li.baseMaterialCode === 'QS-GIFT-BAG') {
        li.onHandQty = 0;
        li.reservedQty = 0;
        li.frozenQty = 0;
        li.availableQty = 0;
      }
    }
    const gwpFallbackRes = applyOmsAction(fallbackState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: gwpPayload,
    });
    const fallbackGift = gwpFallbackRes.state.orders.salesOrders[0].items.find((i) => i.isGift);
    expect(fallbackGift?.baseMaterialCode).toBe('QS-CBL-240W');
    expect(gwpFallbackRes.state.supplyPromo.giftGrantLedgers[0].usedFallbackGift).toBe(true);

    // 4. SCALPER_GUARD 阈值修改实时改变黄牛拦截结果
    const scalperPayload = {
      shopId: 'SHOP-TM-01',
      buyerName: '批量测试买家',
      buyerPhone: '13799998888',
      receiverName: '批量测试买家',
      receiverProvince: '江苏省',
      receiverCity: '苏州市',
      receiverDistrict: '工业园区',
      receiverAddress: '星湖街999号',
      items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 12 }],
    };
    const scalperHit = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: scalperPayload,
    });
    expect(scalperHit.state.orders.salesOrders[0].status).toBe('REAUDIT');
    expect(scalperHit.state.orders.salesOrders[0].tags).toContain('TAG_SCALPER_SUSPECT');

    // 将限购阈值由 10 上调至 20 且关闭大额 Hold 干扰后，同一 12 件订单直接放行
    const raisedScalperRule = structuredClone(
      baseState.strategies.find((r) => r.id === 'rule-scalper-01')!,
    );
    raisedScalperRule.conditionGroup.conditions[0].value = 20;
    let relaxedState = applyOmsAction(baseState, {
      type: 'STRATEGY_SAVE_RULE',
      rule: raisedScalperRule,
    }).state;
    relaxedState = applyOmsAction(relaxedState, {
      type: 'STRATEGY_TOGGLE',
      ruleId: 'rule-hold-02',
      enabled: false,
    }).state;
    const auditRule = structuredClone(relaxedState.strategies.find((r) => r.id === 'rule-audit-01')!);
    auditRule.conditionGroup.conditions[1].value = 1000000;
    relaxedState = applyOmsAction(relaxedState, {
      type: 'STRATEGY_SAVE_RULE',
      rule: auditRule,
    }).state;

    const scalperPass = applyOmsAction(relaxedState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: scalperPayload,
    });
    expect(scalperPass.state.orders.salesOrders[0].status).toBe('PENDING_SHIPMENT');
    expect(scalperPass.state.orders.salesOrders[0].tags).not.toContain('TAG_SCALPER_SUSPECT');

    // 5. WAREHOUSE_ROUTING 寻仓模式切换（门店优先 ↔ 大仓优先）
    const shanghaiPayload = {
      shopId: 'SHOP-TM-01',
      buyerName: '沪上买家',
      buyerPhone: '13911112222',
      receiverName: '沪上买家',
      receiverProvince: '上海市',
      receiverCity: '上海市',
      receiverDistrict: '静安区',
      receiverAddress: '南京西路1601号',
      items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 1 }],
    };
    const storeFirstRes = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: shanghaiPayload,
    });
    const storeFo = storeFirstRes.state.orders.fulfillments[0];
    expect(storeFo.fulfillmentNodeType).toBe('STORE_O2O');
    expect(storeFo.physicalWarehouseId).toBe('WH-ST-SH');
    expect(storeFo.carrierCode).toBe('DADA_O2O');

    const routeRule = structuredClone(baseState.strategies.find((r) => r.id === 'rule-route-01')!);
    (routeRule.action as WarehouseRoutingAction).nodePreference = 'WAREHOUSE_ONLY';
    const warehouseOnlyState = applyOmsAction(baseState, {
      type: 'STRATEGY_SAVE_RULE',
      rule: routeRule,
    }).state;
    const whFirstRes = applyOmsAction(warehouseOnlyState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: shanghaiPayload,
    });
    const whFo = whFirstRes.state.orders.fulfillments[0];
    expect(whFo.fulfillmentNodeType).toBe('WAREHOUSE');
    expect(whFo.physicalWarehouseId).toBe('WH-EC-SH');

    // 6. MERGE_SPLIT 按库存拆单开关实时改变缺货单行为 + 实虚拆单
    const shortageResOff = applyOmsAction(baseState, {
      type: 'SIMULATE_PLATFORM_ORDER',
      preset: 'OUT_OF_STOCK_HOLD',
    });
    expect(shortageResOff.state.orders.salesOrders[0].status).toBe('OUT_OF_STOCK');

    const splitOnState = applyOmsAction(baseState, {
      type: 'STRATEGY_TOGGLE',
      ruleId: 'rule-split-02',
      enabled: true,
    }).state;
    const shortageResOn = applyOmsAction(splitOnState, {
      type: 'SIMULATE_PLATFORM_ORDER',
      preset: 'OUT_OF_STOCK_HOLD',
    });
    expect(shortageResOn.state.orders.salesOrders[0].status).toBe('PARTIALLY_SHIPPED');
    expect(shortageResOn.state.orders.salesOrders[0].fulfillmentIds.length).toBeGreaterThan(0);

    // 实物 + 虚拟 Care+ 自动拆出 2 张不同轨履约单
    const mixedRes = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: {
        ...normalPayload,
        items: [
          { salesProductSkuCode: 'SP-GAN-140W', qty: 1 },
          { salesProductSkuCode: 'SP-CARD-CARE', qty: 1 },
        ],
      },
    });
    const mixedOrder = mixedRes.state.orders.salesOrders[0];
    const mixedFos = mixedRes.state.orders.fulfillments.filter((f) => f.orderId === mixedOrder.id);
    expect(mixedFos).toHaveLength(2);
    expect(mixedFos.some((f) => f.fulfillmentNodeType === 'VIRTUAL' && f.status === 'SHIPPED')).toBe(
      true,
    );
    expect(mixedFos.some((f) => f.fulfillmentNodeType === 'WAREHOUSE')).toBe(true);

    // 7. LOGISTICS_MATCH 高值发顺丰 & 西藏中通停运自动降级京东物流
    const tibetRes = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: {
        ...normalPayload,
        receiverProvince: '西藏自治区',
        receiverCity: '拉萨市',
        receiverDistrict: '城关区',
        receiverAddress: '北京中路10号',
      },
    });
    expect(tibetRes.state.orders.fulfillments[0].carrierCode).toBe('JD_LOGISTICS');

    const highValueRes = applyOmsAction(baseState, {
      type: 'CREATE_MANUAL_ORDER',
      payload: {
        ...normalPayload,
        items: [{ salesProductSkuCode: 'SP-DOCK-USB4', qty: 2 }], // ¥1398 >= ¥800
      },
    });
    expect(highValueRes.state.orders.fulfillments[0].carrierCode).toBe('SF');
    expect(highValueRes.state.orders.salesOrders[0].tags).toContain('TAG_HIGH_VALUE');

    // 8. INVENTORY_SYNC 阶梯折算系数修改实时改变 L4 店铺镜像
    const invRule = structuredClone(baseState.strategies.find((r) => r.id === 'rule-inv-01')!);
    const dockBefore = baseState.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-TM-01' && m.salesProductSkuCode === 'SP-DOCK-USB4',
    )!.publishedQty;
    (invRule.action as InventorySyncAction).midLadderFactor = 0.8;
    const invUpdated = applyOmsAction(baseState, { type: 'STRATEGY_SAVE_RULE', rule: invRule });
    const dockAfter = invUpdated.state.inventory.shopMirrors.find(
      (m) => m.shopId === 'SHOP-TM-01' && m.salesProductSkuCode === 'SP-DOCK-USB4',
    )!.publishedQty;
    expect(dockAfter).toBeGreaterThan(dockBefore);

    // 9. 低于成本价红线拦截进入 REAUDIT
    const costGuardState = createInitialSeedState();
    const cheapOrder = ingestAndRunOrder(costGuardState, {
      ...normalPayload,
      items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 1, overrideDealTotalCents: 1000 }],
    });
    expect(cheapOrder.result.ok).toBe(true);
    expect(cheapOrder.result.data!.order.status).toBe('REAUDIT');
    expect(cheapOrder.result.data!.order.tags).toContain('TAG_PRICE_ANOMALY');
  });

  it('dryRunCategoryRules 严格零副作用并输出精准 RuleDryRunTrace（覆盖全11类策略）', () => {
    const state = createInitialSeedState();
    const snapshotBefore = structuredClone(state);

    // 1. SCALPER_GUARD
    const scalpDry = dryRunCategoryRules(
      'SCALPER_GUARD',
      { shopId: 'SHOP-TM-01', maxSingleSkuQty: 12, sameReceiver24hOrderCount: 1 },
      state.strategies,
      state,
    );
    expect(scalpDry.matchedRuleIds).toContain('rule-scalper-01');
    expect(scalpDry.resultingStatus).toBe('REAUDIT');
    expect(scalpDry.tags).toContain('TAG_SCALPER_SUSPECT');
    expect(scalpDry.traces[0].matched).toBe(true);

    // 2. ORDER_TAGGING
    const tagDry = dryRunCategoryRules(
      'ORDER_TAGGING',
      { shopId: 'SHOP-DY-01', paidAmountCents: 99900 },
      state.strategies,
      state,
    );
    expect(tagDry.matchedRuleIds).toEqual(['rule-tag-01', 'rule-tag-02']);
    expect(tagDry.tags).toContain('TAG_HIGH_VALUE');
    expect(tagDry.tags).toContain('TAG_LIVE_URGENT');

    // 3. GWP_PROMOTION（含正常命中与名额耗尽跳过）
    const gwpDry = dryRunCategoryRules(
      'GWP_PROMOTION',
      { shopId: 'SHOP-DY-01', skuCodes: ['QS-DOCK-USB4'], paidAmountCents: 69900 },
      state.strategies,
      state,
    );
    expect(gwpDry.matchedRuleIds).toContain('rule-gwp-01');
    expect(gwpDry.addedGifts?.[0].baseMaterialCode).toBe('QS-GIFT-BAG');

    // 4. HOLD_RULE（停用规则标注跳过，大额命中 rule-hold-02）
    const holdDry = dryRunCategoryRules(
      'HOLD_RULE',
      { shopId: 'SHOP-TM-01', orderType: 'NORMAL', paidAmountCents: 350000, hasBuyerRemark: false },
      state.strategies,
      state,
    );
    expect(holdDry.traces.find((t) => t.ruleId === 'rule-hold-01')?.matched).toBe(false);
    expect(holdDry.traces.find((t) => t.ruleId === 'rule-hold-01')?.reason).toContain('停用');
    expect(holdDry.resultingStatus).toBe('HOLD');

    // 5. AUTO_AUDIT
    const auditDry = dryRunCategoryRules(
      'AUTO_AUDIT',
      { shopId: 'SHOP-TM-01', hasBuyerRemark: false, paidAmountCents: 39900, tags: [] },
      state.strategies,
      state,
    );
    expect(auditDry.resultingStatus).toBe('AUDITED');

    // 6. MERGE_SPLIT
    const msDry = dryRunCategoryRules(
      'MERGE_SPLIT',
      {
        shopId: 'SHOP-TM-01',
        containsVirtualAndPhysical: true,
        hasPartialStockout: false,
        sameReceiver24hOrderCount: 2,
        totalWeightGrams: 1200,
      },
      state.strategies,
      state,
    );
    expect(msDry.matchedRuleIds).toContain('rule-split-01');
    expect(msDry.matchedRuleIds).toContain('rule-merge-01');

    // 7. WAREHOUSE_ROUTING（同城上海命中门店，stopOnMatch 拦截后续大仓规则）
    const routeDry = dryRunCategoryRules(
      'WAREHOUSE_ROUTING',
      {
        shopId: 'SHOP-TM-01',
        receiverProvince: '上海市',
        receiverCity: '上海市',
        skuCode: 'SP-GAN-140W',
        baseMaterialCode: 'QS-GAN-140W',
        totalItemQty: 1,
      },
      state.strategies,
      state,
    );
    expect(routeDry.assignedWarehouseId).toBe('WH-ST-SH');
    expect(routeDry.resultingStatus).toBe('ROUTED');
    expect(routeDry.traces[1].reason).toContain('stopOnMatch');

    // 8. LOGISTICS_MATCH（西藏黑名单降级京东）
    const logDry = dryRunCategoryRules(
      'LOGISTICS_MATCH',
      { shopId: 'SHOP-TM-01', paidAmountCents: 39900, receiverProvince: '西藏自治区', tags: [] },
      state.strategies,
      state,
    );
    expect(logDry.matchedCarrierCode).toBe('JD_LOGISTICS');

    // 9~11. AFTERSALES_AUTO_AUDIT / INVENTORY_SYNC / INVOICE_DELAY
    const asDry = dryRunCategoryRules(
      'AFTERSALES_AUTO_AUDIT',
      { shopId: 'SHOP-TM-01', refundAmountCents: 39900, afterSalesType: 'REFUND_ONLY' },
      state.strategies,
      state,
    );
    expect(asDry.matchedRuleIds).toContain('rule-as-01');

    const invDry = dryRunCategoryRules(
      'INVENTORY_SYNC',
      { shopId: 'SHOP-TM-01', sellable: true },
      state.strategies,
      state,
    );
    expect(invDry.matchedRuleIds).toContain('rule-inv-01');

    const einvDry = dryRunCategoryRules(
      'INVOICE_DELAY',
      { shopId: 'SHOP-TM-01', paidAmountCents: 49900 },
      state.strategies,
      state,
    );
    expect(einvDry.matchedRuleIds).toContain('rule-einvoice-01');

    // 直接求值函数验证
    const sampleOrder = state.orders.salesOrders[0] as SalesOrder;
    const asEval = evaluateAfterSalesAutoAudit(
      { type: 'REFUND_ONLY', refundAmountCents: 39900, shopId: 'SHOP-TM-01', reasonCode: 'AS_BUYER_CANCEL' },
      sampleOrder,
      state,
    );
    expect(asEval.matched).toBe(true);
    const invPolicy = evaluateInvoiceDelayRule('SHOP-TM-01', state, 49900);
    expect(invPolicy.autoRedReverseOnFullRefund).toBe(true);
    const invFallback = evaluateInvoiceDelayRule('SHOP-B2B-01', state, 49900);
    expect(invFallback.hardwareTaxRateBP).toBe(1300);

    // 零副作用深度比对
    expect(state).toEqual(snapshotBefore);
  });

  it('黄牛策略白名单校验放行且不触发风控拦截', () => {
    const state = createInitialSeedState();
    const scalpRule = state.strategies.find((r) => r.id === 'rule-scalper-01')!;
    expect((scalpRule.action as ScalperGuardAction).whitelistBuyerIds).toContain('CUST-007');

    // 关掉大额Hold干扰，白名单买家买12件不被黄牛规则拦截
    let clean = applyOmsAction(state, { type: 'STRATEGY_TOGGLE', ruleId: 'rule-hold-02', enabled: false }).state;
    const aud = structuredClone(clean.strategies.find((r) => r.id === 'rule-audit-01')!);
    aud.conditionGroup.conditions[1].value = 1000000;
    clean = applyOmsAction(clean, { type: 'STRATEGY_SAVE_RULE', rule: aud }).state;

    const res = ingestAndRunOrder(clean, {
      shopId: 'SHOP-TM-01',
      buyerId: 'CUST-007',
      buyerName: '白名单大客户',
      buyerPhone: '13588889904',
      receiverName: '白名单大客户',
      receiverProvince: '浙江省',
      receiverCity: '杭州市',
      receiverDistrict: '滨江区',
      receiverAddress: '杭州市滨江区江南大道3850号创新大厦12楼',
      items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 12 }],
    });
    expect(res.result.ok).toBe(true);
    expect(res.result.data!.order.status).toBe('PENDING_SHIPMENT');
  });
});
