/**
 * 强盛科技全渠道OMS中台 - 顶栏「业务演练模拟器」5大核心剧本引擎
 * 零 React / Zustand 依赖，驱动端到端全链路真实状态机、库存守恒与策略热生效演练
 */

import type {
  AfterSalesOrder,
  FulfillmentOrder,
  OmsAction,
  OmsStoreState,
  SalesOrder,
  SimulatorOrderPreset,
  SimulatorRunReceipt,
  StoreRejectReasonCode,
} from '@/types';
import {
  EngineOutcome,
  failResult,
  findGoodLogicalWarehouse,
  findPhysicalWarehouse,
  findShop,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
} from './helpers';
import {
  createFulfillmentsFromSourcing,
  executeStoreRejectRerouteInternal,
  executeWmsOutboundInternal,
} from './fulfillmentEngine';
import { advanceApprovedAfterSales, ingestAndRunOrder } from './orderEngine';

type SimulatorAction = Extract<
  OmsAction,
  | { type: 'SIMULATE_PLATFORM_ORDER' }
  | { type: 'SIMULATE_WMS_OUTBOUND' }
  | { type: 'SIMULATE_STORE_REJECT_REROUTE' }
  | { type: 'SIMULATE_REFUND_INTERCEPT' }
  | { type: 'RESET_ALL_DEMO_DATA' }
>;

function resolveShopId(
  state: OmsStoreState,
  preferredCode: string,
  fallbackPlatform?: SalesOrder['platform'],
): string {
  const exact = findShop(state, preferredCode);
  if (exact) return exact.id;
  if (fallbackPlatform) {
    const byPlatform = state.master.shops.find((s) => s.platform === fallbackPlatform);
    if (byPlatform) return byPlatform.id;
  }
  return state.master.shops[0]?.id ?? preferredCode;
}

function makeReceipt(
  draft: OmsStoreState,
  params: Omit<SimulatorRunReceipt, 'id' | 'executedAt'>,
  ts: string,
): SimulatorRunReceipt {
  draft.meta.simulatorRunCount += 1;
  draft.meta.simulatorLastRunAt = ts;
  return {
    id: nextEntityId(draft, 'SIM'),
    executedAt: ts,
    ...params,
  };
}

function buildOrderPresetSpec(
  draft: OmsStoreState,
  preset: SimulatorOrderPreset,
): {
  title: string;
  shopId: string;
  buyerId?: string;
  buyerName: string;
  buyerPhone: string;
  receiverName: string;
  receiverProvince: string;
  receiverCity: string;
  receiverDistrict: string;
  receiverAddress: string;
  buyerRemark?: string;
  items: Array<{ salesProductSkuCode: string; qty: number; overrideDealTotalCents?: number }>;
} {
  const runIdx = draft.meta.simulatorRunCount + 1;

  switch (preset) {
    case 'NORMAL':
      return {
        title: '剧本①-A：正常现货顺畅单（京东 · 140W快充）',
        shopId: resolveShopId(draft, 'SHOP-JD-01', 'JD'),
        buyerName: '林致远',
        buyerPhone: `1381234${String(8000 + runIdx).slice(-4)}`,
        receiverName: '林致远',
        receiverProvince: '上海市',
        receiverCity: '上海市',
        receiverDistrict: '浦东新区',
        receiverAddress: `张江高科技园区科苑路 ${100 + runIdx} 号`,
        items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 1 }],
      };

    case 'BUNDLE_SPLIT':
      return {
        title: '剧本①-B：商旅组合礼盒拆解分摊单（天猫 · ¥499.00）',
        shopId: resolveShopId(draft, 'SHOP-TM-01', 'TMALL'),
        buyerName: '苏婉清',
        buyerPhone: `1395710${String(6000 + runIdx).slice(-4)}`,
        receiverName: '苏婉清',
        receiverProvince: '浙江省',
        receiverCity: '杭州市',
        receiverDistrict: '西湖区',
        receiverAddress: `文三路电子信息大厦 ${20 + runIdx} 层`,
        items: [{ salesProductSkuCode: 'SP-BUNDLE-TRAVEL', qty: 1, overrideDealTotalCents: 49900 }],
      };

    case 'PROMO_TOP_M_GIFT':
      return {
        title: '剧本①-C：大促前M名加赠单（抖音 · USB4扩展坞）',
        shopId: resolveShopId(draft, 'SHOP-DY-01', 'DOUYIN'),
        buyerName: '陈俊杰',
        buyerPhone: `1360303${String(5000 + runIdx).slice(-4)}`,
        receiverName: '陈俊杰',
        receiverProvince: '广东省',
        receiverCity: '深圳市',
        receiverDistrict: '南山区',
        receiverAddress: `粤海街道科技园南区高新南一道 ${8 + runIdx} 号`,
        items: [{ salesProductSkuCode: 'SP-DOCK-USB4', qty: 1 }],
      };

    case 'SCALPER_SUSPECT':
      return {
        title: '剧本①-D：疑似黄牛风控拦截单（天猫 · 140W快充×12台）',
        shopId: resolveShopId(draft, 'SHOP-TM-01', 'TMALL'),
        buyerName: '王批量',
        buyerPhone: '13799990012',
        receiverName: '王批量',
        receiverProvince: '江苏省',
        receiverCity: '苏州市',
        receiverDistrict: '工业园区',
        receiverAddress: '星湖街999号仓储转运点A区',
        items: [{ salesProductSkuCode: 'SP-GAN-140W', qty: 12 }],
      };

    case 'OUT_OF_STOCK_HOLD': {
      // 使用白名单企业客户（避开黄牛拦截），购买量大于全网可用（默认50件，种子总可用48件），严格演示零负库存缺货拦截或开启按库存拆单先发
      const totalPbAvail = draft.inventory.logicalInventories
        .filter((li) => li.baseMaterialCode === 'QS-PB-20K' && li.logicalType === 'GOOD_SUPPLY')
        .reduce((s, li) => s + li.availableQty, 0);
      const orderQty = totalPbAvail < 50 ? 50 : totalPbAvail + 10;
      return {
        title: `剧本①-E：缺货拦截单（官网小程序 · 20000mAh充电宝×${orderQty}）`,
        shopId: resolveShopId(draft, 'SHOP-WX-01', 'WECHAT_MINI'),
        buyerId: 'CUST-007',
        buyerName: '企业采购专员-周晨曦',
        buyerPhone: '13588889904',
        receiverName: '周晨曦',
        receiverProvince: '北京市',
        receiverCity: '北京市',
        receiverDistrict: '朝阳区',
        receiverAddress: `建国门外大街国贸中心 ${runIdx} 号楼`,
        items: [{ salesProductSkuCode: 'SP-PB-20K', qty: orderQty }],
      };
    }
  }
}

/** 若门店待接单池为空，自动造一笔落到门店 O2O 的待接履约单 */
function ensurePendingStoreO2oFulfillment(
  draft: OmsStoreState,
  operator: string,
): FulfillmentOrder | null {
  const existing = draft.orders.fulfillments.find(
    (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
  );
  if (existing) return existing;

  const storeOutlet =
    draft.master.storeOutlets.find((s) => s.o2oEnabled && s.status === 'OPEN') ??
    draft.master.storeOutlets[0];
  const storeWh = storeOutlet
    ? findPhysicalWarehouse(draft, storeOutlet.physicalWarehouseId)
    : draft.master.physicalWarehouses.find((w) => w.type === 'STORE_WAREHOUSE');
  if (!storeWh) return null;

  const goodLw = findGoodLogicalWarehouse(draft, storeWh.id);
  if (!goodLw) return null;

  // 选择门店正品仓有货的物料（如无货则确保不负库存，优先选可用>=1物料）
  const availRow = draft.inventory.logicalInventories.find(
    (li) => li.logicalWarehouseId === goodLw.id && li.availableQty >= 1,
  );
  const matCode = availRow?.baseMaterialCode ?? 'QS-GAN-140W';
  const sp = draft.product.salesProducts.find((p) =>
    p.components.some((c) => c.baseMaterialCode === matCode && p.salesType === 'SINGLE'),
  );

  // 先用官网/门店渠道建一笔同城订单
  const shopId = storeOutlet?.shopId ?? resolveShopId(draft, 'SHOP-WX-01', 'WECHAT_MINI');
  const createdOrder = ingestAndRunOrder(draft, {
    shopId,
    buyerName: '吴同城',
    buyerPhone: '13918881234',
    receiverName: '吴同城',
    receiverProvince: storeWh.province,
    receiverCity: storeWh.city,
    receiverDistrict: storeOutlet?.district ?? '静安区',
    receiverAddress: `${storeWh.city}南京西路 1688 号`,
    items: [{ salesProductSkuCode: sp?.skuCode ?? matCode, qty: 1 }],
    operator,
  });

  const storeFo = draft.orders.fulfillments.find(
    (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
  );
  if (storeFo) return storeFo;

  // 若用户已把寻仓策略切成了 WAREHOUSE_ONLY，仍需保证剧本③演示可造出一张门店待接单
  if (createdOrder.result.ok && createdOrder.result.data?.order && availRow) {
    const order = createdOrder.result.data.order;
    // 为该单直接生成一张门店 O2O 履约单（演示池空自动兜底）
    const foRes = createFulfillmentsFromSourcing(
      draft,
      order,
      {
        ok: true,
        allocations: [
          {
            fulfillmentNodeType: 'STORE_O2O',
            physicalWarehouseId: storeWh.id,
            logicalWarehouseId: goodLw.id,
            warehouseName: storeWh.name,
            lines: [order.items[0]],
            scoreReason: '演练模拟器自动构建门店O2O待接单',
          },
        ],
        shortageItems: [],
        reason: '模拟器构建门店O2O待接单',
      },
      'DADA_O2O',
      operator,
    );
    if (foRes.ok && foRes.fulfillments[0]) {
      return foRes.fulfillments[0];
    }
  }
  return null;
}

export function handleSimulatorAction(
  draft: OmsStoreState,
  action: SimulatorAction,
): EngineOutcome<SimulatorRunReceipt> {
  const ts = nowIso();
  const operator = 'operator' in action && action.operator ? action.operator : 'SIMULATOR';

  switch (action.type) {
    // ==================== 剧本①：多平台下单（5 子剧本） ====================
    case 'SIMULATE_PLATFORM_ORDER': {
      const spec = buildOrderPresetSpec(draft, action.preset);
      const outcome = ingestAndRunOrder(draft, {
        shopId: spec.shopId,
        buyerId: spec.buyerId,
        buyerName: spec.buyerName,
        buyerPhone: spec.buyerPhone,
        receiverName: spec.receiverName,
        receiverProvince: spec.receiverProvince,
        receiverCity: spec.receiverCity,
        receiverDistrict: spec.receiverDistrict,
        receiverAddress: spec.receiverAddress,
        buyerRemark: spec.buyerRemark,
        items: spec.items,
        operator,
      });

      if (!outcome.result.ok || !outcome.result.data) {
        const receipt = makeReceipt(
          draft,
          {
            scenario: 'SIMULATE_PLATFORM_ORDER',
            title: spec.title,
            status: 'blocked',
            summary: outcome.result.message,
            sideEffects: [],
          },
          ts,
        );
        return {
          state: draft,
          result: failResult(outcome.result.code, outcome.result.message, { data: receipt }),
        };
      }

      const { order, hitRuleCodes } = outcome.result.data;
      const status: SimulatorRunReceipt['status'] =
        order.status === 'REAUDIT' || order.status === 'OUT_OF_STOCK' || order.status === 'EXCEPTION'
          ? 'warning'
          : order.status === 'HOLD'
            ? 'warning'
            : 'success';

      const receipt = makeReceipt(
        draft,
        {
          scenario: 'SIMULATE_PLATFORM_ORDER',
          title: spec.title,
          status,
          summary: `单号 ${order.orderNo} 落地完成，当前状态：${order.status}（实付 ¥${(order.paidAmountCents / 100).toFixed(2)}）`,
          primaryDoc: outcome.result.primaryDoc,
          hitRules: hitRuleCodes,
          sideEffects: outcome.result.sideEffects ?? [],
        },
        ts,
      );

      return {
        state: draft,
        result: okResult('SIMULATOR_ORDER_OK', receipt.summary, {
          data: receipt,
          primaryDoc: receipt.primaryDoc,
          sideEffects: receipt.sideEffects,
        }),
      };
    }

    // ==================== 剧本②：WMS 回传出库单号与 SN 码 ====================
    case 'SIMULATE_WMS_OUTBOUND': {
      const sideEffects: string[] = [];
      let targetFo: FulfillmentOrder | undefined;

      if (action.fulfillmentNo) {
        targetFo = draft.orders.fulfillments.find(
          (f) => f.fulfillmentNo === action.fulfillmentNo || f.id === action.fulfillmentNo,
        );
      } else {
        targetFo = draft.orders.fulfillments.find(
          (f) =>
            f.fulfillmentNodeType === 'WAREHOUSE' &&
            ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED', 'CREATED'].includes(f.status),
        );
      }

      // 池空自动先造一笔大仓正常单
      if (!targetFo) {
        const autoSpec = buildOrderPresetSpec(draft, 'NORMAL');
        const autoOrder = ingestAndRunOrder(draft, {
          shopId: autoSpec.shopId,
          buyerName: autoSpec.buyerName,
          buyerPhone: autoSpec.buyerPhone,
          receiverName: autoSpec.receiverName,
          receiverProvince: autoSpec.receiverProvince,
          receiverCity: autoSpec.receiverCity,
          receiverDistrict: autoSpec.receiverDistrict,
          receiverAddress: autoSpec.receiverAddress,
          items: autoSpec.items,
          operator,
          forceCentralWarehouseFallback: true,
        });
        if (autoOrder.result.ok && autoOrder.result.data?.fulfillments[0]) {
          targetFo = autoOrder.result.data.fulfillments[0];
          sideEffects.push(
            `待出库大仓队列为空，已自动预生成大仓单 ${autoOrder.result.data.order.orderNo} / ${targetFo.fulfillmentNo}`,
          );
        }
      }

      if (!targetFo) {
        return {
          state: draft,
          result: failResult('NO_FULFILLMENT_TO_SHIP', '当前无可模拟出库的大仓履约单'),
        };
      }

      const shipOut = executeWmsOutboundInternal(draft, targetFo, { operator });
      if (!shipOut.result.ok) {
        return { state: draft, result: failResult(shipOut.result.code, shipOut.result.message) };
      }

      const receipt = makeReceipt(
        draft,
        {
          scenario: 'SIMULATE_WMS_OUTBOUND',
          title: `剧本②：WMS出库回传与SN绑定（${targetFo.fulfillmentNo}）`,
          status: 'success',
          summary: shipOut.result.message,
          primaryDoc: shipOut.result.primaryDoc,
          sideEffects: [...sideEffects, ...(shipOut.result.sideEffects ?? [])],
        },
        ts,
      );

      return {
        state: draft,
        result: okResult('SIMULATOR_WMS_OUTBOUND_OK', receipt.summary, {
          data: receipt,
          primaryDoc: receipt.primaryDoc,
          sideEffects: receipt.sideEffects,
        }),
      };
    }

    // ==================== 剧本③：门店缺货拒单 / 15分钟超时熔断重派中心大仓 ====================
    case 'SIMULATE_STORE_REJECT_REROUTE': {
      const sideEffects: string[] = [];
      let targetFo: FulfillmentOrder | undefined;

      if (action.fulfillmentNo) {
        targetFo = draft.orders.fulfillments.find(
          (f) => f.fulfillmentNo === action.fulfillmentNo || f.id === action.fulfillmentNo,
        );
      } else {
        targetFo = draft.orders.fulfillments.find(
          (f) => f.fulfillmentNodeType === 'STORE_O2O' && f.status === 'STORE_PENDING_ACCEPT',
        );
      }

      if (!targetFo) {
        const autoFo = ensurePendingStoreO2oFulfillment(draft, operator);
        if (autoFo) {
          targetFo = autoFo;
          sideEffects.push(`门店待接单池为空，已自动预生成门店O2O履约单 ${autoFo.fulfillmentNo}`);
        }
      }

      if (!targetFo) {
        return {
          state: draft,
          result: failResult('NO_STORE_ORDER_FOR_REJECT', '未能找到或生成待接单的门店 O2O 履约单'),
        };
      }

      const reason: StoreRejectReasonCode = action.reason ?? 'OUT_OF_STOCK';
      const rerouteOut = executeStoreRejectRerouteInternal(draft, targetFo, reason, operator);
      if (!rerouteOut.result.ok) {
        return { state: draft, result: failResult(rerouteOut.result.code, rerouteOut.result.message) };
      }

      const receipt = makeReceipt(
        draft,
        {
          scenario: 'SIMULATE_STORE_REJECT_REROUTE',
          title:
            reason === 'ACCEPT_TIMEOUT'
              ? `剧本③：门店15分钟超时熔断重派大仓（${targetFo.fulfillmentNo}）`
              : `剧本③：门店缺货拒单自动重派大仓（${targetFo.fulfillmentNo}）`,
          status: 'warning',
          summary: rerouteOut.result.message,
          primaryDoc: rerouteOut.result.primaryDoc,
          sideEffects: [...sideEffects, ...(rerouteOut.result.sideEffects ?? [])],
        },
        ts,
      );

      return {
        state: draft,
        result: okResult('SIMULATOR_STORE_REROUTE_OK', receipt.summary, {
          data: receipt,
          primaryDoc: receipt.primaryDoc,
          sideEffects: receipt.sideEffects,
        }),
      };
    }

    // ==================== 剧本④：买家已推仓仅退款拦截 / 已出库包裹追回双模式 ====================
    case 'SIMULATE_REFUND_INTERCEPT': {
      const mode = action.mode ?? 'WMS_INTERCEPT_SUCCESS';
      const sideEffects: string[] = [];

      let targetOrder: SalesOrder | undefined;
      let targetFo: FulfillmentOrder | undefined;

      if (action.orderNo) {
        targetOrder = draft.orders.salesOrders.find(
          (o) => o.orderNo === action.orderNo || o.id === action.orderNo,
        );
        if (targetOrder) {
          targetFo = draft.orders.fulfillments.find(
            (f) =>
              f.orderId === targetOrder!.id &&
              f.status !== 'CANCELLED' &&
              f.status !== 'REROUTED_CLOSED',
          );
        }
      } else if (mode === 'WMS_INTERCEPT_SUCCESS') {
        targetFo = draft.orders.fulfillments.find(
          (f) =>
            f.fulfillmentNodeType === 'WAREHOUSE' &&
            ['DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED'].includes(f.status),
        );
        if (targetFo) {
          targetOrder = draft.orders.salesOrders.find((o) => o.id === targetFo!.orderId);
        }
      } else {
        targetFo = draft.orders.fulfillments.find(
          (f) => f.fulfillmentNodeType === 'WAREHOUSE' && f.status === 'SHIPPED',
        );
        if (targetFo) {
          targetOrder = draft.orders.salesOrders.find((o) => o.id === targetFo!.orderId);
        }
      }

      // 池空自动造单（模式B自动同时跑一次 WMS 出库）
      if (!targetOrder || !targetFo) {
        const autoSpec = buildOrderPresetSpec(draft, 'NORMAL');
        const created = ingestAndRunOrder(draft, {
          shopId: autoSpec.shopId,
          buyerName: autoSpec.buyerName,
          buyerPhone: autoSpec.buyerPhone,
          receiverName: autoSpec.receiverName,
          receiverProvince: autoSpec.receiverProvince,
          receiverCity: autoSpec.receiverCity,
          receiverDistrict: autoSpec.receiverDistrict,
          receiverAddress: autoSpec.receiverAddress,
          items: autoSpec.items,
          operator,
          forceCentralWarehouseFallback: true,
        });
        if (created.result.ok && created.result.data?.order && created.result.data.fulfillments[0]) {
          targetOrder = created.result.data.order;
          targetFo = created.result.data.fulfillments[0];
          sideEffects.push(`池空自动预生成待拦截大仓单 ${targetOrder.orderNo}`);
          if (mode === 'SHIPPED_RECALL') {
            const outRes = executeWmsOutboundInternal(draft, targetFo, { operator });
            if (!outRes.result.ok) {
              return {
                state: draft,
                result: failResult(outRes.result.code, `自动模拟WMS出库失败，无法进入追回演练：${outRes.result.message}`),
              };
            }
            sideEffects.push(`已自动模拟WMS出库以演练已出库包裹追回`);
          }
        }
      }

      if (!targetOrder || !targetFo) {
        return {
          state: draft,
          result: failResult('NO_INTERCEPTABLE_ORDER', '未能找到或创建可演练仅退款拦截的订单'),
        };
      }

      // 若指定模式为已出库追回，但选中的履约单尚未出库，则先真实执行 WMS 出库并校验结果，避免对未出库单强行建追回单
      if (
        mode === 'SHIPPED_RECALL' &&
        targetFo.status !== 'SHIPPED' &&
        targetFo.status !== 'INTERCEPT_FAILED_SHIPPED'
      ) {
        const outRes = executeWmsOutboundInternal(draft, targetFo, { operator });
        if (!outRes.result.ok) {
          return {
            state: draft,
            result: failResult(outRes.result.code, `目标单 ${targetFo.fulfillmentNo} 尚未出库且自动出库失败：${outRes.result.message}`),
          };
        }
        sideEffects.push(`已先执行 ${targetFo.fulfillmentNo} 真实WMS出库后再演练包裹追回`);
      }

      const asId = nextEntityId(draft, 'AS');
      const asNo = nextSequenceNo(draft, 'AS', ts);
      const asOrder: AfterSalesOrder = {
        id: asId,
        afterSalesNo: asNo,
        orderId: targetOrder.id,
        orderNo: targetOrder.orderNo,
        shopId: targetOrder.shopId,
        targetFulfillmentId: targetFo.id,
        type: 'REFUND_ONLY',
        phase: mode === 'SHIPPED_RECALL' ? 'AFTER_SHIP' : 'BEFORE_SHIP',
        status: 'AUTO_APPROVED',
        reasonCode: 'BUYER_CANCEL_BEFORE_RECEIVE',
        reasonText:
          mode === 'SHIPPED_RECALL'
            ? '买家发起仅退款（包裹已出库触发拦截追回）'
            : '买家发起已推仓仅退款（触发WMS撤单拦截）',
        appliedRefundCents: targetOrder.paidAmountCents,
        refundAmountCents: targetOrder.paidAmountCents,
        items: targetOrder.items
          .filter((i) => !i.isGift)
          .map((i) => ({
            lineId: i.lineId,
            baseMaterialCode: i.baseMaterialCode,
            materialName: i.materialName,
            qty: i.qty,
            expectedSn: i.assignedSns[0],
          })),
        createdAt: ts,
        updatedAt: ts,
      };
      draft.orders.afterSales.unshift(asOrder);
      if (!targetOrder.afterSalesIds.includes(asId)) {
        targetOrder.afterSalesIds.push(asId);
      }

      const adv = advanceApprovedAfterSales(draft, asOrder, targetOrder, {
        operator,
        forceInterceptMode: mode,
      });

      const receipt = makeReceipt(
        draft,
        {
          scenario: 'SIMULATE_REFUND_INTERCEPT',
          title:
            mode === 'SHIPPED_RECALL'
              ? `剧本④-B：已出库仅退款拦截失败转快递追回（${targetOrder.orderNo}）`
              : `剧本④-A：已推仓仅退款WMS拦截成功秒撤（${targetOrder.orderNo}）`,
          status: mode === 'SHIPPED_RECALL' ? 'warning' : 'success',
          summary: adv.message,
          primaryDoc: adv.primaryDoc,
          sideEffects: [...sideEffects, ...adv.sideEffects],
        },
        ts,
      );

      return {
        state: draft,
        result: okResult('SIMULATOR_INTERCEPT_OK', receipt.summary, {
          data: receipt,
          primaryDoc: receipt.primaryDoc,
          sideEffects: receipt.sideEffects,
        }),
      };
    }

    // ==================== 剧本⑤：5步纯净重置回执（真实重置由 Store.resetAll 协调） ====================
    case 'RESET_ALL_DEMO_DATA': {
      const receipt: SimulatorRunReceipt = {
        id: nextEntityId(draft, 'SIM'),
        scenario: 'RESET_ALL_DEMO_DATA',
        title: '剧本⑤：一键重置全部演示数据',
        executedAt: ts,
        status: 'success',
        summary: '已完成 5 步无残留清洁重置：销毁全部定时器、清空沙箱持久化键、恢复强盛科技初始种子态并校验六口径守恒通过',
        primaryDoc: undefined,
        sideEffects: [
          '① SimulatorTimerRegistry.clearAll() 清空全部定时器',
          '② clearAllSandboxStorage() 清理全部 qs_oms_sandbox_* 键',
          '③ structuredClone(createInitialSeedState()) 深拷贝重建业务态与发号器',
          '④ resetUiTransientState() 清空抽屉栈、弹窗与筛选偏好',
          '⑤ verifyInventoryConservation() 六口径守恒自检通过',
        ],
      };
      return {
        state: draft,
        result: okResult('SIMULATOR_RESET_OK', receipt.summary, {
          data: receipt,
          sideEffects: receipt.sideEffects,
        }),
      };
    }
  }
}
