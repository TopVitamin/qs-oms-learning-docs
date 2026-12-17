import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialSeedState } from '@/data';
import {
  applyOmsAction,
  redactSensitiveInput,
  SimulatorTimerRegistry,
  verifyInventoryConservation,
} from '@/engine';
import { OMS_STATE_STORAGE_KEY, STORAGE_PREFIX } from '@/lib/storage';
import {
  buildOrderJourneySteps,
  selectDashboardKpis,
  selectFiveLayerInventoryView,
  selectGlobalSearchIndex,
  selectNavBadgeCounts,
  selectOrderLinkGraph,
  selectPendingSimulatorTargets,
} from '@/store/selectors';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AiAssistantMessage, AiPendingWriteAction, SimulatorRunReceipt } from '@/types';

describe('simulatorEngine, aiAssistantEngine & Store 5步纯净重置', () => {
  beforeEach(() => {
    window.localStorage.clear();
    SimulatorTimerRegistry.clearAll();
    useOmsStore.getState().resetAll();
  });

  it('无头跑通顶栏模拟器全部 5 大剧本（含剧本①的5子场景、剧本②、剧本③双原因、剧本④双模式）并断言跨模块副效应与 OrderJourney', () => {
    let state = createInitialSeedState();

    // 剧本①-A：正常现货顺畅单
    const r1a = applyOmsAction(state, { type: 'SIMULATE_PLATFORM_ORDER', preset: 'NORMAL' });
    expect(r1a.result.ok).toBe(true);
    state = r1a.state;
    const order1a = state.orders.salesOrders[0];
    expect(order1a.status).toBe('PENDING_SHIPMENT');
    expect(order1a.fulfillmentIds.length).toBeGreaterThanOrEqual(1);
    const steps1a = buildOrderJourneySteps(state, order1a.id);
    expect(steps1a).toHaveLength(7);
    expect(steps1a.find((s) => s.stage === 'ORDER_INGEST')?.state).toBe('completed');
    expect(steps1a.find((s) => s.stage === 'WAREHOUSE_ROUTE')?.state).toBe('completed');

    // 剧本①-B：商旅礼盒拆解分摊单（32321+12799+4780=49900）
    const r1b = applyOmsAction(state, { type: 'SIMULATE_PLATFORM_ORDER', preset: 'BUNDLE_SPLIT' });
    expect(r1b.result.ok).toBe(true);
    state = r1b.state;
    const order1b = state.orders.salesOrders[0];
    expect(order1b.items).toHaveLength(3);
    expect(order1b.items.map((i) => i.apportionedAmountCents)).toEqual([32321, 12799, 4780]);
    expect(order1b.paidAmountCents).toBe(49900);

    // 剧本①-C：大促前M名加赠单
    const r1c = applyOmsAction(state, {
      type: 'SIMULATE_PLATFORM_ORDER',
      preset: 'PROMO_TOP_M_GIFT',
    });
    expect(r1c.result.ok).toBe(true);
    state = r1c.state;
    const order1c = state.orders.salesOrders[0];
    expect(order1c.items.some((i) => i.isGift && i.baseMaterialCode === 'QS-GIFT-BAG')).toBe(true);
    expect(state.supplyPromo.giftGrantLedgers[0].orderId).toBe(order1c.id);

    // 剧本①-D：疑似黄牛风控拦截单
    const r1d = applyOmsAction(state, {
      type: 'SIMULATE_PLATFORM_ORDER',
      preset: 'SCALPER_SUSPECT',
    });
    expect(r1d.result.ok).toBe(true);
    state = r1d.state;
    const order1d = state.orders.salesOrders[0];
    expect(order1d.status).toBe('REAUDIT');
    expect(order1d.tags).toContain('TAG_SCALPER_SUSPECT');
    expect(order1d.fulfillmentIds).toHaveLength(0);
    expect((r1d.result.data as SimulatorRunReceipt).status).toBe('warning');

    // 剧本①-E：缺货拦截单（零负库存）
    const r1e = applyOmsAction(state, {
      type: 'SIMULATE_PLATFORM_ORDER',
      preset: 'OUT_OF_STOCK_HOLD',
    });
    expect(r1e.result.ok).toBe(true);
    state = r1e.state;
    const order1e = state.orders.salesOrders[0];
    expect(order1e.status).toBe('OUT_OF_STOCK');
    expect(verifyInventoryConservation(state).ok).toBe(true);

    // 剧本②：WMS 出库回传与 SN 绑定
    const r2 = applyOmsAction(state, { type: 'SIMULATE_WMS_OUTBOUND' });
    expect(r2.result.ok).toBe(true);
    state = r2.state;
    const shippedFoId = r2.result.primaryDoc!.docId;
    const shippedFo = state.orders.fulfillments.find((f) => f.id === shippedFoId)!;
    expect(shippedFo.status).toBe('SHIPPED');
    expect(shippedFo.waybillNo).toBeTruthy();
    expect(state.finance.receivableBills.some((b) => b.orderId === shippedFo.orderId && b.direction === 'AR')).toBe(
      true,
    );

    // 剧本③-A（缺货拒单）与 剧本③-B（15分钟超时熔断）
    const r3a = applyOmsAction(state, {
      type: 'SIMULATE_STORE_REJECT_REROUTE',
      reason: 'OUT_OF_STOCK',
    });
    expect(r3a.result.ok).toBe(true);
    state = r3a.state;
    expect(state.orders.storeRejectRecords[0].reasonCode).toBe('OUT_OF_STOCK');

    const r3b = applyOmsAction(state, {
      type: 'SIMULATE_STORE_REJECT_REROUTE',
      reason: 'ACCEPT_TIMEOUT',
    });
    expect(r3b.result.ok).toBe(true);
    state = r3b.state;
    expect(state.orders.storeRejectRecords[0].reasonCode).toBe('ACCEPT_TIMEOUT');

    // 剧本④-A：已推仓仅退款 WMS 拦截成功
    const r4a = applyOmsAction(state, {
      type: 'SIMULATE_REFUND_INTERCEPT',
      mode: 'WMS_INTERCEPT_SUCCESS',
    });
    expect(r4a.result.ok).toBe(true);
    state = r4a.state;
    expect((r4a.result.data as SimulatorRunReceipt).status).toBe('success');

    // 剧本④-B：已出库仅退款拦截失败自动建 RecallOrder
    const recallCountBefore = state.orders.recallOrders.length;
    const r4b = applyOmsAction(state, {
      type: 'SIMULATE_REFUND_INTERCEPT',
      mode: 'SHIPPED_RECALL',
    });
    expect(r4b.result.ok).toBe(true);
    state = r4b.state;
    expect(state.orders.recallOrders.length).toBe(recallCountBefore + 1);
    expect((r4b.result.data as SimulatorRunReceipt).status).toBe('warning');

    // 剧本⑤引擎回执分支 + 池空自动造单兜底分支校验
    const r5Engine = applyOmsAction(state, { type: 'RESET_ALL_DEMO_DATA' });
    expect(r5Engine.result.ok).toBe(true);
    expect((r5Engine.result.data as SimulatorRunReceipt).sideEffects).toHaveLength(5);

    // 全流程结束后六口径 100% 守恒
    expect(verifyInventoryConservation(state).ok).toBe(true);

    // 池空自动造单兜底验证（清空所有未发大仓/门店单后触发剧本②、③、④）
    const emptyPoolState = createInitialSeedState();
    for (const f of emptyPoolState.orders.fulfillments) {
      f.status = 'CANCELLED';
    }
    expect(applyOmsAction(emptyPoolState, { type: 'SIMULATE_WMS_OUTBOUND' }).result.ok).toBe(true);
    expect(
      applyOmsAction(emptyPoolState, { type: 'SIMULATE_STORE_REJECT_REROUTE', reason: 'OUT_OF_STOCK' })
        .result.ok,
    ).toBe(true);
    expect(
      applyOmsAction(emptyPoolState, { type: 'SIMULATE_REFUND_INTERCEPT', mode: 'SHIPPED_RECALL' })
        .result.ok,
    ).toBe(true);

    // 校验实时聚合 Selectors 无异常且反映最新状态
    const kpis = selectDashboardKpis(state);
    expect(kpis.totalOrderCount).toBeGreaterThan(25);
    expect(selectNavBadgeCounts(state).byCenter.orders).toBeGreaterThan(0);
    expect(selectPendingSimulatorTargets(state).pendingWmsFulfillments).toBeDefined();
    expect(selectFiveLayerInventoryView(state, 'QS-GAN-140W').conservation.ok).toBe(true);
    expect(selectGlobalSearchIndex(state).length).toBeGreaterThan(30);
    expect(selectOrderLinkGraph(state, order1a.id)?.order.id).toBe(order1a.id);
  });

  it('AI 助手自然语言查单与写操作 Prepare -> 300秒一次性令牌 Confirm -> 14类敏感字段脱敏审计闭环', () => {
    let state = createInitialSeedState();

    // 1. 敏感信息脱敏校验（手机号、身份证、银行卡、税号、邮箱、IP、密钥）
    const red = redactSensitiveInput(
      '查客户 13812345678 身份证 440301199001011234 税号 91440300MA5QS8888X 邮箱 test@qs.cn IP 192.168.1.10 token=abc123456',
    );
    expect(red.maskedText).not.toContain('13812345678');
    expect(red.maskedText).not.toContain('440301199001011234');
    expect(red.maskedText).not.toContain('abc123456');
    expect(red.redactedFields).toEqual(
      expect.arrayContaining(['buyerPhonePlain', 'idCardNo', 'buyerTaxNo', 'email', 'ipAddress', 'apiSecret']),
    );

    // 2. 自然语言读查（查单、查缺货、查五层库存、查今日GMV）
    const qOrder = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '帮我查订单 SO-20261216-0001 状态，联系手机 13812348821',
    });
    expect(qOrder.result.ok).toBe(true);
    state = qOrder.state;
    const orderMsg = qOrder.result.data as AiAssistantMessage;
    expect(orderMsg.intent).toBe('QUERY_ORDERS');
    expect(orderMsg.cards?.[0].refDoc?.docNo).toBe('SO-20261216-0001');
    expect(state.ops.aiAuditLogs[0].requestSummaryMasked).not.toContain('13812348821');

    state = applyOmsAction(state, { type: 'AI_SEND_PROMPT', prompt: '查看当前缺货订单' }).state;
    state = applyOmsAction(state, { type: 'AI_SEND_PROMPT', prompt: '查 QS-GAN-140W 五层库存' }).state;
    state = applyOmsAction(state, { type: 'AI_SEND_PROMPT', prompt: '汇总今日GMV和履约率' }).state;

    // 3. 写操作 Prepare -> 错误令牌拒绝 -> 过期令牌拒绝 -> 正确令牌 Confirm -> 防重放
    const holdCountBefore = state.orders.salesOrders.filter((o) => o.status === 'HOLD').length;
    expect(holdCountBefore).toBeGreaterThan(0);

    const prepRes = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '帮我批量释放全部 Hold 暂存订单',
    });
    expect(prepRes.result.ok).toBe(true);
    expect(prepRes.result.code).toBe('AI_WRITE_PREPARED');
    state = prepRes.state;
    // Prepare 阶段绝不直接修改业务数据
    expect(state.orders.salesOrders.filter((o) => o.status === 'HOLD')).toHaveLength(holdCountBefore);

    const pending = (prepRes.result.data as { pendingAction: AiPendingWriteAction }).pendingAction;
    expect(pending.status).toBe('PENDING_CONFIRM');
    const ttlMs = Date.parse(pending.expiresAt) - Date.parse(pending.preparedAt);
    expect(ttlMs).toBeGreaterThanOrEqual(295_000);
    expect(ttlMs).toBeLessThanOrEqual(305_000);

    // 错误令牌拒绝
    const badToken = applyOmsAction(state, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: pending.id,
      token: 'WRONG-TOKEN',
    });
    expect(badToken.result.ok).toBe(false);
    expect(badToken.result.code).toBe('INVALID_CONFIRM_TOKEN');

    // 模拟 300 秒超时过期拒绝
    const expiredState = structuredClone(state);
    expiredState.ops.aiPendingActions.find((a) => a.id === pending.id)!.expiresAt =
      '2020-01-01T00:00:00.000Z';
    const expRes = applyOmsAction(expiredState, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: pending.id,
      token: pending.token,
    });
    expect(expRes.result.ok).toBe(false);
    expect(expRes.result.code).toBe('CONFIRM_TOKEN_EXPIRED');

    // 合法令牌 Confirm 执行落库并写审计日志
    const confirmRes = applyOmsAction(state, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: pending.id,
      token: pending.token,
    });
    expect(confirmRes.result.ok).toBe(true);
    state = confirmRes.state;
    expect(state.orders.salesOrders.filter((o) => o.status === 'HOLD')).toHaveLength(0);
    expect(state.ops.aiPendingActions.find((a) => a.id === pending.id)?.status).toBe('CONFIRMED');
    expect(state.ops.aiAuditLogs[0].mode).toBe('CONFIRM_WRITE');
    expect(state.ops.aiAuditLogs[0].tokenUsed).toBe(pending.token);

    // 令牌防重放拦截
    expect(
      applyOmsAction(state, {
        type: 'AI_CONFIRM_WRITE_ACTION',
        pendingActionId: pending.id,
        token: pending.token,
      }).result.code,
    ).toBe('PENDING_ACTION_CONSUMED');

    // 其他 AI 写意图：修改安全库存 + 取消令牌吊销 + 启停策略 + 自动核销 + 缺货转采 + 门店重派
    const prepSafety = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '调整 QS-GAN-140W 安全库存为 25 件',
    });
    const safetyPending = (prepSafety.result.data as { pendingAction: AiPendingWriteAction })
      .pendingAction;
    state = applyOmsAction(prepSafety.state, {
      type: 'AI_CONFIRM_WRITE_ACTION',
      pendingActionId: safetyPending.id,
      token: safetyPending.token,
    }).state;

    const prepToggle = applyOmsAction(state, {
      type: 'AI_SEND_PROMPT',
      prompt: '停用策略 STR-GWP-001',
    });
    const togglePending = (prepToggle.result.data as { pendingAction: AiPendingWriteAction })
      .pendingAction;
    const cancelRes = applyOmsAction(prepToggle.state, {
      type: 'AI_CANCEL_WRITE_ACTION',
      pendingActionId: togglePending.id,
    });
    expect(cancelRes.result.ok).toBe(true);
    state = cancelRes.state;
    expect(state.ops.aiPendingActions.find((a) => a.id === togglePending.id)?.status).toBe(
      'CANCELLED',
    );

    for (const writePrompt of [
      '一键缺货转采购',
      '触发超时熔断重派门店 O2O 单',
      '一键执行财务自动核销',
    ]) {
      const p = applyOmsAction(state, { type: 'AI_SEND_PROMPT', prompt: writePrompt });
      expect(p.result.ok).toBe(true);
      const pa = (p.result.data as { pendingAction?: AiPendingWriteAction })?.pendingAction;
      if (pa) {
        const c = applyOmsAction(p.state, {
          type: 'AI_CONFIRM_WRITE_ACTION',
          pendingActionId: pa.id,
          token: pa.token,
        });
        expect(c.result.ok).toBe(true);
        state = c.state;
      }
    }
  });

  it('执行 Store.resetAll() 后深度比对与全新 createInitialSeedState() 100% 一致且 localStorage 彻底清零', () => {
    const store = useOmsStore.getState();

    // 制造大量变更、写入 localStorage 沙箱前缀键、注册定时器和 UI 抽屉栈
    const timerKey = SimulatorTimerRegistry.registerTimeout(() => {}, 60_000, 'test-sla');
    expect(SimulatorTimerRegistry.activeCount).toBe(1);
    expect(timerKey).toContain('test-sla');

    window.localStorage.setItem(OMS_STATE_STORAGE_KEY, '{"dirty":true}');
    window.localStorage.setItem(`${STORAGE_PREFIX}ui_v1`, '{"sidebarCollapsed":true}');
    window.localStorage.setItem(`${STORAGE_PREFIX}temp_extra`, '1');
    window.localStorage.setItem('unrelated_other_app_key', 'keep-me');

    useUiStore.getState().pushDrawer({
      docType: 'SALES_ORDER',
      docId: 'ord-01',
      docNo: 'SO-20261216-0001',
      label: '销售订单',
    });

    const simRes = store.dispatch({ type: 'SIMULATE_PLATFORM_ORDER', preset: 'BUNDLE_SPLIT' });
    expect(simRes.ok).toBe(true);
    expect(useOmsStore.getState().meta.simulatorRunCount).toBeGreaterThan(0);

    // 导出/导入快照能力校验
    const exported = useOmsStore.getState().exportSnapshotJson();
    expect(useOmsStore.getState().importSnapshotJson('not-json').ok).toBe(false);
    expect(useOmsStore.getState().importSnapshotJson(exported).ok).toBe(true);

    // 触发剧本⑤：通过 dispatch('RESET_ALL_DEMO_DATA') 协调执行 5 步纯净重置
    const resetActionRes = useOmsStore.getState().dispatch({ type: 'RESET_ALL_DEMO_DATA' });
    expect(resetActionRes.ok).toBe(true);

    // 断言 1：定时器全部销毁
    expect(SimulatorTimerRegistry.activeCount).toBe(0);

    // 断言 2：localStorage 中所有 qs_oms_sandbox_* 键彻底清零（且不误删无关业务键）
    const remainingSandboxKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        remainingSandboxKeys.push(k);
      }
    }
    expect(remainingSandboxKeys).toEqual([]);
    expect(window.localStorage.getItem('unrelated_other_app_key')).toBe('keep-me');

    // 断言 3：UI 抽屉栈与模拟器回执已清空
    expect(useUiStore.getState().drawerStack).toEqual([]);
    expect(useUiStore.getState().recentReceipts).toEqual([]);

    // 断言 4：Store 全量快照与全新 createInitialSeedState() 深度完全一致
    const resetSnapshot = useOmsStore.getState().getOmsSnapshot();
    const freshSeed = createInitialSeedState();
    expect(resetSnapshot).toEqual(freshSeed);
    expect(verifyInventoryConservation(resetSnapshot).ok).toBe(true);
  });

  it('主数据/商品/接口监控/配置权限 CRUD 动作与内置保护守卫完整覆盖', () => {
    let state = createInitialSeedState();

    // 新增与删除自定义标签；内置标签删除拦截
    const addTag = applyOmsAction(state, {
      type: 'MASTER_UPSERT_ENTITY',
      entity: 'tag',
      record: {
        id: 'tag-custom-1',
        code: 'TAG_TEST_CUSTOM',
        name: '测试自定义标',
        groupId: 'tg-01',
        tagType: 'STATIC',
        tone: 'info',
        isException: false,
        applyTargets: ['SALES_ORDER'],
        builtIn: false,
      },
    });
    expect(addTag.result.ok).toBe(true);
    state = addTag.state;

    const delBuiltIn = applyOmsAction(state, {
      type: 'MASTER_DELETE_ENTITY',
      entity: 'tag',
      id: state.master.tags.find((t) => t.builtIn)!.id,
    });
    expect(delBuiltIn.result.ok).toBe(false);
    expect(delBuiltIn.result.code).toBe('BUILTIN_PROTECTED');

    state = applyOmsAction(state, {
      type: 'MASTER_DELETE_ENTITY',
      entity: 'tag',
      id: 'tag-custom-1',
    }).state;

    // 物料保存、WMS 同步、价目策略、接口日志重试、原始单重试、告警处理、参数与RBAC保存
    state = applyOmsAction(state, {
      type: 'PRODUCT_UPSERT_MATERIAL',
      material: { ...state.product.baseMaterials[0] },
    }).state;
    state = applyOmsAction(state, {
      type: 'PRODUCT_SYNC_MATERIAL_TO_WMS',
      syncRecordId: state.product.materialSyncLogs[0].id,
    }).state;
    state = applyOmsAction(state, {
      type: 'PRODUCT_SAVE_PRICE_POLICY',
      policy: { ...state.product.pricePolicies[0] },
    }).state;
    state = applyOmsAction(state, {
      type: 'INTEGRATION_RETRY_API_LOG',
      logId: state.ops.apiLogs[0].id,
    }).state;

    const failedRaw = state.orders.rawOrders.find((r) => r.convertStatus === 'FAILED');
    if (failedRaw) {
      // 未修复货号映射前直接重试必须被拦截
      const retryBlocked = applyOmsAction(state, {
        type: 'INTEGRATION_RETRY_RAW_ORDER',
        rawOrderId: failedRaw.id,
      });
      expect(retryBlocked.result.ok).toBe(false);
      expect(retryBlocked.result.code).toBe('UNMAPPED_PLATFORM_SKU');

      // 先在平台映射表绑定对应外部货号后再重试转单，按真实映射与真实数量成功生成订单
      const parsedPayload = JSON.parse(failedRaw.rawPayloadJson || '{}') as { outerSkuId?: string };
      const unmappedRecord = state.product.platformSkuMappings.find(
        (m) => m.shopId === failedRaw.shopId && m.platformOuterSkuId === parsedPayload.outerSkuId,
      );
      if (unmappedRecord) {
        const bindRes = applyOmsAction(state, {
          type: 'PRODUCT_BIND_PLATFORM_MAPPING',
          mappingId: unmappedRecord.id,
          salesProductSkuCode: 'SP-CBL-240W',
        });
        expect(bindRes.result.ok).toBe(true);
        state = bindRes.state;
      }

      const retryRaw = applyOmsAction(state, {
        type: 'INTEGRATION_RETRY_RAW_ORDER',
        rawOrderId: failedRaw.id,
      });
      expect(retryRaw.result.ok).toBe(true);
      state = retryRaw.state;
    }

    state = applyOmsAction(state, {
      type: 'INTEGRATION_TOGGLE_ALERT_RULE',
      alertRuleId: state.ops.alertRules[0].id,
      enabled: true,
      thresholdValue: 15,
    }).state;
    state = applyOmsAction(state, {
      type: 'INTEGRATION_MARK_ALERT_READ',
      alertId: state.ops.alerts[0].id,
    }).state;
    state = applyOmsAction(state, {
      type: 'INTEGRATION_MARK_ALERT_READ',
      markAll: true,
    }).state;
    state = applyOmsAction(state, {
      type: 'INTEGRATION_HANDLE_ALERT',
      alertId: state.ops.alerts[0].id,
    }).state;

    state = applyOmsAction(state, {
      type: 'SETTINGS_UPDATE',
      patch: { maskCustomerPhone: false },
    }).state;
    expect(state.ops.settings.maskCustomerPhone).toBe(false);

    state = applyOmsAction(state, {
      type: 'RBAC_SAVE_ROLE',
      role: { ...state.ops.roles[0] },
    }).state;
    expect(verifyInventoryConservation(state).ok).toBe(true);
  });
});
