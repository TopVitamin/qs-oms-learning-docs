/**
 * 强盛科技全渠道OMS中台 - 无头业务引擎统一分发入口（100% 纯函数、零 React/Zustand 依赖）
 * 每次执行通过 structuredClone 保障事务原子性：任意 Guard 失败自动回滚返回原 state 引用
 */

import type { OmsAction, OmsStoreState } from '@/types';
import { type EngineOutcome, failResult } from './helpers';
import { handleInventoryAction } from './inventoryEngine';
import { handleStrategyAction } from './strategyEngine';
import { handleAfterSalesAction, handleOrderAction } from './orderEngine';
import { handleFulfillmentAction } from './fulfillmentEngine';
import { handleAllocationAction } from './allocationEngine';
import { handleFinanceAction } from './financeEngine';
import { handleCrudAction } from './crudEngine';
import { handleAiAssistantAction } from './aiAssistantEngine';
import { handleSimulatorAction } from './simulatorEngine';

/**
 * 统一纯函数状态机与业务动作分发器
 * 严格遵循不可变与原子事务约定：失败时绝不污染原 state，返回原始 state 引用
 */
export function applyOmsAction(
  state: OmsStoreState,
  action: OmsAction,
): EngineOutcome {
  const draft = structuredClone(state);
  let outcome: EngineOutcome;

  switch (action.type) {
    // 1. 顶栏业务演练模拟器 5 大剧本
    case 'SIMULATE_PLATFORM_ORDER':
    case 'SIMULATE_WMS_OUTBOUND':
    case 'SIMULATE_STORE_REJECT_REROUTE':
    case 'SIMULATE_REFUND_INTERCEPT':
    case 'RESET_ALL_DEMO_DATA':
      outcome = handleSimulatorAction(draft, action);
      break;

    // 2. 销售订单主状态机与人工操作
    case 'CREATE_MANUAL_ORDER':
    case 'ORDER_REPLACE_ITEM':
    case 'ORDER_AUDIT_APPROVE':
    case 'ORDER_REVERSE_AUDIT':
    case 'ORDER_HOLD':
    case 'ORDER_RELEASE_HOLD':
    case 'ORDER_REAUDIT_APPROVE':
    case 'ORDER_REAUDIT_CANCEL_SCALPER':
    case 'ORDER_FIX_EXCEPTION_AND_RERUN':
    case 'ORDER_RERUN_PIPELINE':
    case 'ORDER_SPLIT_BY_STOCK':
    case 'ORDER_MANUAL_SPLIT':
    case 'ORDER_MERGE':
    case 'ORDER_CHANGE_WAREHOUSE_CARRIER':
    case 'ORDER_ADD_TAG':
    case 'ORDER_REMOVE_TAG':
    case 'ORDER_CANCEL':
    case 'ORDER_CONFIRM_RECEIPT':
    case 'ORDER_CONVERT_SHORTAGE_TO_PO':
      outcome = handleOrderAction(draft, action);
      break;

    // 3. 履约中心与门店 O2O
    case 'FULFILLMENT_DISPATCH_WMS':
    case 'FULFILLMENT_PRINT_WAYBILL':
    case 'FULFILLMENT_WMS_OUTBOUND':
    case 'FULFILLMENT_REQUEST_CANCEL':
    case 'FULFILLMENT_STORE_ACCEPT':
    case 'FULFILLMENT_STORE_READY_PICKUP':
    case 'FULFILLMENT_STORE_SHIP':
    case 'FULFILLMENT_STORE_REJECT_OR_TIMEOUT':
    case 'STORE_RETURN_CONFIRM':
      outcome = handleFulfillmentAction(draft, action);
      break;

    // 4. 逆向售后、逐单质检与包裹追回
    case 'AFTERSALES_CREATE':
    case 'AFTERSALES_APPROVE':
    case 'AFTERSALES_REJECT':
    case 'AFTERSALES_SUBMIT_RETURN_WAYBILL':
    case 'AFTERSALES_EXECUTE_QC':
    case 'AFTERSALES_RETURN_TO_SENDER':
    case 'RECALL_SIMULATE_ARRIVE_AND_RESTOCK':
      outcome = handleAfterSalesAction(draft, action);
      break;

    // 5. 五层库存与仓间调拨
    case 'INVENTORY_UPDATE_CHANNEL_RATIOS':
    case 'INVENTORY_RECALC_SHOP_MIRRORS':
    case 'INVENTORY_TOGGLE_SHOP_SYNC':
    case 'INVENTORY_UPDATE_SAFETY_STOCK':
    case 'INVENTORY_GOOD_TO_DEFECTIVE':
    case 'INVENTORY_MANUAL_FREEZE':
    case 'INVENTORY_RELEASE_FREEZE':
    case 'INVENTORY_STOCKTAKE_ADJUST':
    case 'INVENTORY_WMS_RECONCILE':
    case 'INVENTORY_RELEASE_STOCKOUT_ALERT':
    case 'TRANSFER_CREATE':
    case 'TRANSFER_SHIP_OUT':
    case 'TRANSFER_RECEIVE_IN':
      outcome = handleInventoryAction(draft, action);
      break;

    // 6. 11 类可视化策略引擎
    case 'STRATEGY_TOGGLE':
    case 'STRATEGY_MOVE_PRIORITY':
    case 'STRATEGY_SAVE_RULE':
    case 'STRATEGY_CREATE_RULE':
    case 'STRATEGY_DELETE_RULE':
    case 'CHANNEL_CONFIG_SAVE':
      outcome = handleStrategyAction(draft, action);
      break;

    // 7. 智能调拨五环节四生成器引擎
    case 'ALLOCATION_RECALC_RATIO':
    case 'ALLOCATION_SAVE_MANUAL_RATIO':
    case 'ALLOCATION_UPDATE_DEMAND_WEEK':
    case 'ALLOCATION_RUN_BATCH_ENGINE':
    case 'ALLOCATION_UPDATE_STORE_ALLOCATED_QTY':
    case 'ALLOCATION_VALIDATE_AND_SCHEDULE_VEHICLE':
    case 'ALLOCATION_DISPATCH_TO_TRANSFER':
      outcome = handleAllocationAction(draft, action);
      break;

    // 8. 财务结算、自动核销与数电蓝红票
    case 'FINANCE_IMPORT_MOCK_STATEMENTS':
    case 'FINANCE_RUN_AUTO_RECONCILE':
    case 'FINANCE_RESOLVE_DIFF':
    case 'FINANCE_CLOSE_PERIOD':
    case 'FINANCE_ISSUE_BLUE_INVOICE':
    case 'FINANCE_ISSUE_RED_INVOICE':
    case 'FINANCE_CONFIRM_REFUND_SETTLEMENT':
    case 'FINANCE_SETTLE_LOGISTICS_BILL':
    case 'FINANCE_SAVE_FEE_RULE':
      outcome = handleFinanceAction(draft, action);
      break;

    // 9 & 10. 采购营销、基础主数据、商品中心、接口监控与系统配置 CRUD
    case 'PURCHASE_CREATE_ORDER':
    case 'PURCHASE_APPROVE_ORDER':
    case 'PURCHASE_RECEIVE_INBOUND':
    case 'PURCHASE_RETURN_COMPLETE':
    case 'CAMPAIGN_PAUSE_AND_RELEASE':
    case 'MASTER_UPSERT_ENTITY':
    case 'MASTER_DELETE_ENTITY':
    case 'PRODUCT_UPSERT_MATERIAL':
    case 'PRODUCT_UPSERT_SALES_SKU':
    case 'PRODUCT_BIND_PLATFORM_MAPPING':
    case 'PRODUCT_SYNC_MATERIAL_TO_WMS':
    case 'PRODUCT_SAVE_PRICE_POLICY':
    case 'INTEGRATION_RETRY_API_LOG':
    case 'INTEGRATION_RETRY_RAW_ORDER':
    case 'INTEGRATION_CONVERT_WMS_RESULT':
    case 'INTEGRATION_TOGGLE_ALERT_RULE':
    case 'INTEGRATION_MARK_ALERT_READ':
    case 'INTEGRATION_HANDLE_ALERT':
    case 'SETTINGS_UPDATE':
    case 'RBAC_SAVE_ROLE':
      outcome = handleCrudAction(draft, action);
      break;

    // 11. AI 智能运营助手读查与双阶段确认写入
    case 'AI_SEND_PROMPT':
    case 'AI_CONFIRM_WRITE_ACTION':
    case 'AI_CANCEL_WRITE_ACTION':
      outcome = handleAiAssistantAction(draft, action);
      break;

    default: {
      const exhaustiveCheck: never = action;
      return {
        state,
        result: failResult(
          'UNKNOWN_ACTION',
          `不支持的业务动作: ${String((exhaustiveCheck as { type?: string })?.type)}`,
        ),
      };
    }
  }

  // 原子事务保证：失败回滚返回原始未修改 state（除非明确标记 persistOnFailure 保留审计/失败态）
  if (!outcome.result.ok && !outcome.persistOnFailure) {
    return { state, result: outcome.result };
  }
  return outcome;
}

export * from './helpers';
export * from './inventoryEngine';
export * from './strategyEngine';
export * from './orderEngine';
export * from './fulfillmentEngine';
export * from './allocationEngine';
export * from './financeEngine';
export * from './crudEngine';
export * from './aiAssistantEngine';
export * from './simulatorEngine';
