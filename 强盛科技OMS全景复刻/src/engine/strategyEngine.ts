/**
 * 强盛科技全渠道OMS中台 - 11类可视化策略引擎与无副作用 Dry-Run 试跑管线
 * 零 React / Zustand 依赖，策略修改后热生效直驱跑单与库存镜像
 */

import type {
  AfterSalesAutoAuditAction,
  AfterSalesOrder,
  AnyStrategyAction,
  AutoAuditAction,
  ConditionGroup,
  FulfillmentNodeType,
  GwpPromotionAction,
  HoldRuleAction,
  InvoiceDelayAction,
  LogisticsMatchAction,
  MergeSplitAction,
  OmsAction,
  OmsStoreState,
  OrderLineItem,
  OrderTaggingAction,
  PhysicalWarehouse,
  RuleCondition,
  RuleDryRunResult,
  RuleDryRunTrace,
  RuleHitTrace,
  SalesOrder,
  SalesOrderStatus,
  ScalperGuardAction,
  StrategyCategory,
  StrategyRule,
  WarehouseRoutingAction,
} from '@/types';
import {
  appendAuditLog,
  EngineOutcome,
  failResult,
  findCarrier,
  findGoodLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  findStoreOutletByWarehouse,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
} from './helpers';
import { recalcShopInventoryMirrors } from './inventoryEngine';

// ==================== AST 条件表达式求值引擎 ====================

export function evaluateCondition(
  cond: RuleCondition,
  context: Record<string, unknown>,
): { matched: boolean; detail: string } {
  const actual = context[cond.field];
  const expected = cond.value;

  const toNum = (v: unknown): number => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '') return Number(v);
    return Number.NaN;
  };

  let matched = false;
  switch (cond.operator) {
    case 'EQ':
      matched =
        actual === expected ||
        (typeof actual !== 'undefined' &&
          typeof expected !== 'undefined' &&
          String(actual) === String(expected));
      break;
    case 'NEQ':
      matched =
        actual !== expected &&
        String(actual ?? '') !== String(expected ?? '');
      break;
    case 'GT':
      matched = toNum(actual) > toNum(expected);
      break;
    case 'GTE':
      matched = toNum(actual) >= toNum(expected);
      break;
    case 'LT':
      matched = toNum(actual) < toNum(expected);
      break;
    case 'LTE':
      matched = toNum(actual) <= toNum(expected);
      break;
    case 'IN': {
      const list = Array.isArray(expected)
        ? expected.map(String)
        : String(expected).split(',').map((s) => s.trim());
      if (Array.isArray(actual)) {
        matched = actual.some((item) => list.includes(String(item)));
      } else {
        matched = list.includes(String(actual ?? ''));
      }
      break;
    }
    case 'NOT_IN': {
      const list = Array.isArray(expected)
        ? expected.map(String)
        : String(expected).split(',').map((s) => s.trim());
      if (Array.isArray(actual)) {
        matched = !actual.some((item) => list.includes(String(item)));
      } else {
        matched = !list.includes(String(actual ?? ''));
      }
      break;
    }
    case 'CONTAINS': {
      if (Array.isArray(actual)) {
        if (Array.isArray(expected)) {
          matched = expected.some((e) => actual.map(String).includes(String(e)));
        } else {
          matched = actual.map(String).includes(String(expected));
        }
      } else {
        matched = String(actual ?? '').includes(String(expected ?? ''));
      }
      break;
    }
    case 'NOT_CONTAINS': {
      if (Array.isArray(actual)) {
        if (Array.isArray(expected)) {
          matched = !expected.some((e) => actual.map(String).includes(String(e)));
        } else {
          matched = !actual.map(String).includes(String(expected));
        }
      } else {
        matched = !String(actual ?? '').includes(String(expected ?? ''));
      }
      break;
    }
  }

  const actualStr = Array.isArray(actual) ? `[${actual.join(',')}]` : String(actual ?? '空');
  const expectedStr = Array.isArray(expected) ? `[${expected.join(',')}]` : String(expected);
  return {
    matched,
    detail: `${cond.field}(${actualStr}) ${cond.operator} ${expectedStr} => ${matched ? '命中' : '不满足'}`,
  };
}

export function evaluateConditionGroup(
  group: ConditionGroup,
  context: Record<string, unknown>,
): { matched: boolean; reasons: string[] } {
  if (!group || !Array.isArray(group.conditions) || group.conditions.length === 0) {
    return { matched: true, reasons: ['无附加条件（默认命中）'] };
  }

  const evaluations = group.conditions.map((c) => evaluateCondition(c, context));
  const matched =
    group.logic === 'OR'
      ? evaluations.some((e) => e.matched)
      : evaluations.every((e) => e.matched);

  return {
    matched,
    reasons: evaluations.map((e) => e.detail),
  };
}

function isRuleInShopScope(rule: StrategyRule<AnyStrategyAction>, shopId?: string): boolean {
  if (!rule.shopScope || rule.shopScope.length === 0) return true;
  if (!shopId) return true;
  return rule.shopScope.includes(shopId);
}

// ==================== 区域就近矩阵与寻仓引擎 ====================

const PROVINCE_TO_REGION: Record<string, PhysicalWarehouse['regionGroup']> = {
  上海市: 'EAST_CHINA',
  江苏省: 'EAST_CHINA',
  浙江省: 'EAST_CHINA',
  安徽省: 'EAST_CHINA',
  江西省: 'EAST_CHINA',
  上海: 'EAST_CHINA',
  江苏: 'EAST_CHINA',
  浙江: 'EAST_CHINA',
  安徽: 'EAST_CHINA',
  江西: 'EAST_CHINA',
  北京市: 'NORTH_CHINA',
  天津市: 'NORTH_CHINA',
  河北省: 'NORTH_CHINA',
  山东省: 'NORTH_CHINA',
  山西省: 'NORTH_CHINA',
  辽宁省: 'NORTH_CHINA',
  吉林省: 'NORTH_CHINA',
  黑龙江省: 'NORTH_CHINA',
  内蒙古自治区: 'NORTH_CHINA',
  北京: 'NORTH_CHINA',
  天津: 'NORTH_CHINA',
  河北: 'NORTH_CHINA',
  山东: 'NORTH_CHINA',
  广东省: 'SOUTH_CHINA',
  广西壮族自治区: 'SOUTH_CHINA',
  福建省: 'SOUTH_CHINA',
  湖南省: 'SOUTH_CHINA',
  湖北省: 'SOUTH_CHINA',
  海南省: 'SOUTH_CHINA',
  四川省: 'SOUTH_CHINA',
  重庆市: 'SOUTH_CHINA',
  贵州省: 'SOUTH_CHINA',
  云南省: 'SOUTH_CHINA',
  广东: 'SOUTH_CHINA',
  福建: 'SOUTH_CHINA',
  湖南: 'SOUTH_CHINA',
  湖北: 'SOUTH_CHINA',
};

function inferTargetRegion(province: string, city: string): PhysicalWarehouse['regionGroup'] {
  if (PROVINCE_TO_REGION[province]) return PROVINCE_TO_REGION[province];
  if (PROVINCE_TO_REGION[city]) return PROVINCE_TO_REGION[city];
  if (province.includes('沪') || city.includes('上海') || city.includes('杭州') || city.includes('南京')) {
    return 'EAST_CHINA';
  }
  if (province.includes('京') || city.includes('北京') || city.includes('天津')) {
    return 'NORTH_CHINA';
  }
  if (province.includes('粤') || city.includes('深圳') || city.includes('广州')) {
    return 'SOUTH_CHINA';
  }
  return 'EAST_CHINA';
}

export interface SourcingShipmentGroup {
  fulfillmentNodeType: FulfillmentNodeType;
  physicalWarehouseId: string;
  logicalWarehouseId: string;
  warehouseName: string;
  lines: OrderLineItem[];
  scoreReason: string;
}

export interface SourcingResult {
  ok: boolean;
  allocations: SourcingShipmentGroup[];
  shortageItems: Array<{ baseMaterialCode: string; requiredQty: number; maxAvailableQty: number }>;
  reason: string;
}

function getWarehouseAvailableQty(
  state: OmsStoreState,
  physicalWarehouseId: string,
  baseMaterialCode: string,
): { logicalWarehouseId: string; availableQty: number } {
  const goodLw = findGoodLogicalWarehouse(state, physicalWarehouseId);
  if (!goodLw) return { logicalWarehouseId: '', availableQty: 0 };
  const row = state.inventory.logicalInventories.find(
    (li) =>
      li.logicalWarehouseId === goodLw.id &&
      li.baseMaterialCode === baseMaterialCode,
  );
  return {
    logicalWarehouseId: goodLw.id,
    availableQty: row?.availableQty ?? 0,
  };
}

function getStoreActivePendingCount(state: OmsStoreState, physicalWarehouseId: string): number {
  return state.orders.fulfillments.filter(
    (f) =>
      f.physicalWarehouseId === physicalWarehouseId &&
      f.fulfillmentNodeType === 'STORE_O2O' &&
      (f.status === 'STORE_PENDING_ACCEPT' || f.status === 'STORE_ACCEPTED'),
  ).length;
}

/**
 * 智能寻仓引擎：严格执行 就全 > 就近 > 优先级/权重，支持门店优先/大仓优先与拒单排除
 */
export function runSourcingEngine(
  order: SalesOrder,
  itemsToRoute: OrderLineItem[],
  state: OmsStoreState,
  routingAction?: Partial<WarehouseRoutingAction>,
  options?: {
    excludeWarehouseIds?: string[];
    forceCentralWarehouseFallback?: boolean;
    splitByStockEnabled?: boolean;
    allowNegativeStock?: boolean;
  },
): SourcingResult {
  const excludeSet = new Set<string>([
    ...(order.excludedWarehouseIds ?? []),
    ...(options?.excludeWarehouseIds ?? []),
  ]);

  const virtualLines = itemsToRoute.filter((it) => it.materialType === 'VIRTUAL_CARD');
  const physicalLines = itemsToRoute.filter((it) => it.materialType !== 'VIRTUAL_CARD');
  const allocations: SourcingShipmentGroup[] = [];

  if (virtualLines.length > 0) {
    const defaultCentral =
      state.master.physicalWarehouses.find((w) => w.type === 'CENTRAL_WAREHOUSE') ??
      state.master.physicalWarehouses[0];
    const goodLw = defaultCentral ? findGoodLogicalWarehouse(state, defaultCentral.id) : undefined;
    allocations.push({
      fulfillmentNodeType: 'VIRTUAL',
      physicalWarehouseId: defaultCentral?.id ?? 'WH-EC-SH',
      logicalWarehouseId: goodLw?.id ?? 'LW-EC-GOOD',
      warehouseName: '虚拟卡券发码中心',
      lines: virtualLines,
      scoreReason: '虚拟卡券自动走电子发码履约轨',
    });
  }

  if (physicalLines.length === 0) {
    return {
      ok: true,
      allocations,
      shortageItems: [],
      reason: '仅含虚拟商品，直接走电子发码履约',
    };
  }

  // 聚合所需物料数量
  const needByMat = new Map<string, number>();
  for (const line of physicalLines) {
    needByMat.set(line.baseMaterialCode, (needByMat.get(line.baseMaterialCode) ?? 0) + line.qty);
  }

  const nodePreference = options?.forceCentralWarehouseFallback
    ? 'WAREHOUSE_ONLY'
    : routingAction?.nodePreference ?? 'WAREHOUSE_ONLY';
  const allowMultiSplit = routingAction?.allowMultiWarehouseSplit ?? true;
  const maxStoreConcurrent = routingAction?.storeMaxConcurrentOrders ?? 30;
  const weightMap = new Map<string, number>();
  for (const w of routingAction?.warehousePriorityWeights ?? []) {
    weightMap.set(w.warehouseId, w.weight);
  }

  const targetRegion = inferTargetRegion(order.receiverProvince, order.receiverCity);

  // 区域规则优先排序映射
  const regionRulePriority = new Map<string, number>();
  for (const r of state.master.regionWarehouseRules) {
    if (
      r.province === order.receiverProvince ||
      order.receiverProvince.startsWith(r.province) ||
      r.province.startsWith(order.receiverProvince)
    ) {
      if (!r.shopId || r.shopId === order.shopId) {
        const cur = regionRulePriority.get(r.physicalWarehouseId);
        if (cur === undefined || r.priority < cur) {
          regionRulePriority.set(r.physicalWarehouseId, r.priority);
        }
      }
    }
  }

  const canFulfillAll = (pwId: string): boolean => {
    if (options?.allowNegativeStock) return true;
    for (const [matCode, reqQty] of needByMat.entries()) {
      const { availableQty } = getWarehouseAvailableQty(state, pwId, matCode);
      if (availableQty < reqQty) return false;
    }
    return true;
  };

  const totalDepthScore = (pwId: string): number => {
    let sum = 0;
    for (const matCode of needByMat.keys()) {
      sum += getWarehouseAvailableQty(state, pwId, matCode).availableQty;
    }
    return sum;
  };

  // 同城门店候选集合
  const eligibleStores = state.master.physicalWarehouses.filter((pw) => {
    if (pw.type !== 'STORE_WAREHOUSE' || pw.status !== 'ACTIVE') return false;
    if (excludeSet.has(pw.id) || excludeSet.has(pw.code)) return false;
    const outlet = findStoreOutletByWarehouse(state, pw.id);
    if (outlet && (!outlet.o2oEnabled || outlet.status !== 'OPEN')) return false;
    const cap = outlet?.maxConcurrentOrders ?? pw.maxConcurrentOrders ?? maxStoreConcurrent;
    if (getStoreActivePendingCount(state, pw.id) >= cap) return false;
    const sameCity =
      pw.city === order.receiverCity ||
      pw.province === order.receiverProvince ||
      order.receiverCity.includes(pw.city.replace('市', ''));
    return sameCity;
  });

  // 中心仓/区域仓候选集合
  const eligibleCentral = state.master.physicalWarehouses.filter((pw) => {
    if (pw.type === 'STORE_WAREHOUSE' || pw.status !== 'ACTIVE') return false;
    if (excludeSet.has(pw.id) || excludeSet.has(pw.code)) return false;
    return true;
  });

  const sortCentralCandidates = (list: PhysicalWarehouse[]): PhysicalWarehouse[] =>
    [...list].sort((a, b) => {
      // 1. 就近原则（先看区域仓规则，再看区域分组）
      const aNear = a.regionGroup === targetRegion ? 0 : 1;
      const bNear = b.regionGroup === targetRegion ? 0 : 1;
      if (aNear !== bNear) return aNear - bNear;

      const aRulePrio = regionRulePriority.get(a.id) ?? 999;
      const bRulePrio = regionRulePriority.get(b.id) ?? 999;
      if (aRulePrio !== bRulePrio) return aRulePrio - bRulePrio;

      // 2. 权重降序
      const aWeight = weightMap.get(a.id) ?? weightMap.get(a.code) ?? 50;
      const bWeight = weightMap.get(b.id) ?? weightMap.get(b.code) ?? 50;
      if (aWeight !== bWeight) return bWeight - aWeight;

      // 3. 库存深度降序
      return totalDepthScore(b.id) - totalDepthScore(a.id);
    });

  // Step A: 若门店优先（且未强制兜底中心仓），优先尝试同城门店整单就全
  if (nodePreference === 'STORE_THEN_WAREHOUSE' && eligibleStores.length > 0) {
    const fullStore = eligibleStores.find((st) => canFulfillAll(st.id));
    if (fullStore) {
      const goodLw = findGoodLogicalWarehouse(state, fullStore.id);
      if (goodLw) {
        allocations.push({
          fulfillmentNodeType: 'STORE_O2O',
          physicalWarehouseId: fullStore.id,
          logicalWarehouseId: goodLw.id,
          warehouseName: fullStore.name,
          lines: physicalLines,
          scoreReason: `同城门店优先 + 整单就全命中（${fullStore.name}）`,
        });
        return {
          ok: true,
          allocations,
          shortageItems: [],
          reason: `命中门店优先O2O履约：${fullStore.name}`,
        };
      }
    }
  }

  // Step B: 中心仓/区域仓整单就全（就全 > 就近 > 权重）
  const sortedCentral = sortCentralCandidates(eligibleCentral);
  const fullCentral = sortedCentral.find((wh) => canFulfillAll(wh.id));
  if (fullCentral) {
    const goodLw = findGoodLogicalWarehouse(state, fullCentral.id);
    if (goodLw) {
      const nearText = fullCentral.regionGroup === targetRegion ? '就近区域命中' : '跨区就全兜底';
      allocations.push({
        fulfillmentNodeType: 'WAREHOUSE',
        physicalWarehouseId: fullCentral.id,
        logicalWarehouseId: goodLw.id,
        warehouseName: fullCentral.name,
        lines: physicalLines,
        scoreReason: `整单就全 > ${nearText} > 权重择优（${fullCentral.name}）`,
      });
      return {
        ok: true,
        allocations,
        shortageItems: [],
        reason: `寻仓成功（${fullCentral.name}，${nearText}）`,
      };
    }
  }

  // Step C: 若策略为 WAREHOUSE_THEN_STORE，尝试同城门店就全兜底
  if (nodePreference === 'WAREHOUSE_THEN_STORE' && eligibleStores.length > 0) {
    const fullStore = eligibleStores.find((st) => canFulfillAll(st.id));
    if (fullStore) {
      const goodLw = findGoodLogicalWarehouse(state, fullStore.id);
      if (goodLw) {
        allocations.push({
          fulfillmentNodeType: 'STORE_O2O',
          physicalWarehouseId: fullStore.id,
          logicalWarehouseId: goodLw.id,
          warehouseName: fullStore.name,
          lines: physicalLines,
          scoreReason: `大仓缺货回落同城门店就全（${fullStore.name}）`,
        });
        return {
          ok: true,
          allocations,
          shortageItems: [],
          reason: `大仓不足，回落门店履约：${fullStore.name}`,
        };
      }
    }
  }

  // Step D: 多仓贪心覆盖拆分（仅在允许跨仓拆单且能 100% 满足或开启按库存拆单时执行）
  if (allowMultiSplit || options?.splitByStockEnabled) {
    const tempAvail = new Map<string, number>();
    for (const wh of sortedCentral) {
      for (const matCode of needByMat.keys()) {
        tempAvail.set(
          `${wh.id}::${matCode}`,
          getWarehouseAvailableQty(state, wh.id, matCode).availableQty,
        );
      }
    }

    const whAssignedLines = new Map<string, OrderLineItem[]>();
    const remainingShortages: Array<{ baseMaterialCode: string; requiredQty: number; maxAvailableQty: number }> = [];

    for (const line of physicalLines) {
      let remQty = line.qty;
      for (const wh of sortedCentral) {
        if (remQty <= 0) break;
        const key = `${wh.id}::${line.baseMaterialCode}`;
        const avail = tempAvail.get(key) ?? 0;
        if (avail <= 0) continue;
        const take = Math.min(avail, remQty);
        tempAvail.set(key, avail - take);
        remQty -= take;

        const bucket = whAssignedLines.get(wh.id) ?? [];
        bucket.push({
          ...line,
          qty: take,
          apportionedAmountCents:
            take === line.qty
              ? line.apportionedAmountCents
              : Math.round((line.apportionedAmountCents * take) / line.qty),
        });
        whAssignedLines.set(wh.id, bucket);
      }

      if (remQty > 0) {
        const totalMax = sortedCentral.reduce(
          (sum, wh) => sum + getWarehouseAvailableQty(state, wh.id, line.baseMaterialCode).availableQty,
          0,
        );
        remainingShortages.push({
          baseMaterialCode: line.baseMaterialCode,
          requiredQty: line.qty,
          maxAvailableQty: totalMax,
        });
      }
    }

    const hasFullMultiCoverage = remainingShortages.length === 0 && whAssignedLines.size > 0;
    const canPartialShip =
      Boolean(options?.splitByStockEnabled) && whAssignedLines.size > 0;

    if (hasFullMultiCoverage || canPartialShip) {
      for (const [whId, assignedLines] of whAssignedLines.entries()) {
        const pw = findPhysicalWarehouse(state, whId);
        const goodLw = findGoodLogicalWarehouse(state, whId);
        if (!pw || !goodLw) continue;
        allocations.push({
          fulfillmentNodeType: 'WAREHOUSE',
          physicalWarehouseId: pw.id,
          logicalWarehouseId: goodLw.id,
          warehouseName: pw.name,
          lines: assignedLines,
          scoreReason: hasFullMultiCoverage
            ? `多仓协同拆单覆盖（${pw.name}）`
            : `按库存拆单先发现货（${pw.name}）`,
        });
      }
      return {
        ok: hasFullMultiCoverage || canPartialShip,
        allocations,
        shortageItems: remainingShortages,
        reason: hasFullMultiCoverage
          ? `多仓拆单寻仓成功（拆为 ${whAssignedLines.size} 仓发货）`
          : `按库存拆单放行现货，剩余 ${remainingShortages.length} 项缺货`,
      };
    }
  }

  // Step E: 全部候选仓均无法满足，统计缺口并进入 OUT_OF_STOCK
  const shortageItems: Array<{ baseMaterialCode: string; requiredQty: number; maxAvailableQty: number }> = [];
  for (const [matCode, reqQty] of needByMat.entries()) {
    const maxAvail = sortedCentral.reduce(
      (max, wh) => Math.max(max, getWarehouseAvailableQty(state, wh.id, matCode).availableQty),
      0,
    );
    if (maxAvail < reqQty) {
      shortageItems.push({
        baseMaterialCode: matCode,
        requiredQty: reqQty,
        maxAvailableQty: maxAvail,
      });
    }
  }

  return {
    ok: false,
    allocations: virtualLines.length > 0 ? allocations : [],
    shortageItems,
    reason: `候选仓可用库存不足：${shortageItems
      .map((s) => `${s.baseMaterialCode}(需${s.requiredQty}/最高可用${s.maxAvailableQty})`)
      .join('、')}`,
  };
}

// ==================== 订单上下文构造与完整策略管线 ====================

export function buildOrderEvalContext(
  order: SalesOrder,
  state: OmsStoreState,
  extraTags?: string[],
): Record<string, unknown> {
  const nonGiftItems = order.items.filter((i) => !i.isGift);
  const qtyBySku = new Map<string, number>();
  let totalItemQty = 0;

  for (const item of nonGiftItems) {
    totalItemQty += item.qty;
    qtyBySku.set(item.baseMaterialCode, (qtyBySku.get(item.baseMaterialCode) ?? 0) + item.qty);
  }
  const maxSingleSkuQty =
    qtyBySku.size > 0 ? Math.max(...Array.from(qtyBySku.values())) : 0;

  const skuCodes = Array.from(
    new Set(order.items.flatMap((i) => [i.baseMaterialCode, i.salesProductSkuCode])),
  );

  const hasVirtual = order.items.some((i) => i.materialType === 'VIRTUAL_CARD');
  const hasPhysical = order.items.some((i) => i.materialType !== 'VIRTUAL_CARD');

  const nowMs = Date.parse(order.createdAt) || Date.now();
  const same24hOrders = state.orders.salesOrders.filter((existing) => {
    if (existing.id === order.id || existing.status === 'CANCELLED') return false;
    const t = Date.parse(existing.createdAt);
    if (!Number.isNaN(t) && Math.abs(nowMs - t) > 24 * 3600_000) return false;
    return (
      (existing.receiverAddress && existing.receiverAddress === order.receiverAddress) ||
      (existing.buyerPhoneMasked && existing.buyerPhoneMasked === order.buyerPhoneMasked) ||
      existing.buyerId === order.buyerId
    );
  });

  const tags = Array.from(new Set([...(order.tags ?? []), ...(extraTags ?? [])]));

  // 计算订单总重（克）与部分缺货标记（供 MERGE_SPLIT 规则 STR-MS-002 / STR-MS-003 求值）
  let totalWeightGrams = 0;
  let anyStockout = false;
  let anyInStock = false;
  const needByMat = new Map<string, number>();

  for (const item of order.items) {
    const mat = findMaterial(state, item.baseMaterialCode);
    totalWeightGrams += (mat?.weightGrams ?? 300) * item.qty;
    if (item.materialType !== 'VIRTUAL_CARD') {
      needByMat.set(item.baseMaterialCode, (needByMat.get(item.baseMaterialCode) ?? 0) + item.qty);
    }
  }

  for (const [matCode, reqQty] of needByMat.entries()) {
    const totalAvail = state.inventory.logicalInventories
      .filter((li) => li.baseMaterialCode === matCode && li.logicalType === 'GOOD_SUPPLY')
      .reduce((s, li) => s + li.availableQty, 0);
    if (totalAvail > 0) anyInStock = true;
    if (totalAvail < reqQty) anyStockout = true;
  }

  return {
    shopId: order.shopId,
    platform: order.platform,
    orderType: order.orderType,
    paidAmountCents: order.paidAmountCents,
    goodsTotalCents: order.goodsTotalCents,
    freightCents: order.freightCents,
    totalItemQty,
    maxSingleSkuQty,
    totalWeightGrams,
    hasPartialStockout: anyStockout && anyInStock,
    hasFullStockout: anyStockout && !anyInStock,
    skuCodes,
    tags,
    receiverProvince: order.receiverProvince,
    receiverCity: order.receiverCity,
    receiverDistrict: order.receiverDistrict,
    receiverAddress: order.receiverAddress,
    buyerRemark: order.buyerRemark ?? '',
    hasBuyerRemark: Boolean(order.buyerRemark && order.buyerRemark.trim().length > 0),
    containsVirtualAndPhysical: hasVirtual && hasPhysical,
    sameReceiver24hOrderCount: same24hOrders.length + 1,
    sameBuyer24hOrderCount: same24hOrders.length + 1,
  };
}

export interface PipelineGiftGrant {
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  baseMaterialCode: string;
  materialName: string;
  qty: number;
  rankIndex: number;
  usedFallbackGift: boolean;
}

export interface OrderPipelineResult {
  finalStatus: SalesOrderStatus;
  appliedTags: string[];
  addedGifts: PipelineGiftGrant[];
  holdReasonCode?: string;
  holdReasonLabel?: string;
  holdReleaseAt?: string;
  reauditReason?: string;
  autoApproved: boolean;
  splitByMaterialCategory: boolean;
  splitByStockAvailability: boolean;
  mergeCandidateOrderId?: string;
  sourcingResult?: SourcingResult;
  matchedCarrierCode?: string;
  matchedServiceType?: string;
  traces: RuleHitTrace[];
  matchedRuleIds: string[];
  alertsToEmit: Array<{
    alertType: 'ALERT_SCALPER_DETECTED' | 'ALERT_STOCK_SHORTAGE' | 'ALERT_GIFT_QUOTA_LOW';
    title: string;
    detail: string;
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
  }>;
}

/**
 * 正向订单 8 阶策略执行管线（dryRun=true 零副作用；dryRun=false 供 orderEngine 原子提交）
 */
export function runOrderStrategyPipeline(
  orderDraft: SalesOrder,
  state: OmsStoreState,
  options: {
    dryRun: boolean;
    forceCentralWarehouseFallback?: boolean;
    rulesOverride?: StrategyRule<AnyStrategyAction>[];
  },
): OrderPipelineResult {
  const allRules = options.rulesOverride ?? state.strategies;
  const traces: RuleHitTrace[] = [];
  const matchedRuleIds: string[] = [];
  const appliedTags = new Set<string>(orderDraft.tags ?? []);
  const addedGifts: PipelineGiftGrant[] = [];
  const alertsToEmit: OrderPipelineResult['alertsToEmit'] = [];

  const getCategoryRules = (cat: StrategyCategory) =>
    allRules
      .filter((r) => r.category === cat)
      .sort((a, b) => a.priority - b.priority);

  const ctx = buildOrderEvalContext(orderDraft, state);

  // ============== Stage 1: SCALPER_GUARD 黄牛风控拦截 ==============
  for (const rule of getCategoryRules('SCALPER_GUARD')) {
    if (!rule.enabled) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: '规则已关闭跳过',
        actionSummary: '',
      });
      continue;
    }
    if (!isRuleInShopScope(rule, orderDraft.shopId)) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: `店铺 ${orderDraft.shopId} 不在规则生效范围`,
        actionSummary: '',
      });
      continue;
    }

    const action = rule.action as ScalperGuardAction;
    const isWhitelisted =
      action.whitelistBuyerIds?.includes(orderDraft.buyerId) ||
      action.whitelistPhones?.includes(orderDraft.buyerPhoneMasked) ||
      action.whitelistAddresses?.includes(orderDraft.receiverAddress);

    if (isWhitelisted) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: '买家/地址位于防黄牛白名单，放行跳过',
        actionSummary: '',
      });
      continue;
    }

    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (evalRes.matched) {
      matchedRuleIds.push(rule.id);
      for (const t of action.addTags ?? []) appliedTags.add(t);
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: `拦截进入 ${action.targetStatus} 复审池，加标 ${(action.addTags ?? []).join(',')}`,
      });
      alertsToEmit.push({
        alertType: 'ALERT_SCALPER_DETECTED',
        severity: 'HIGH',
        title: `疑似黄牛风控拦截：${orderDraft.orderNo}`,
        detail: `命中规则 ${rule.code}（${rule.name}）：${evalRes.reasons.join('；')}`,
      });
      return {
        finalStatus: action.targetStatus ?? 'REAUDIT',
        appliedTags: Array.from(appliedTags),
        addedGifts,
        reauditReason: `命中黄牛拦截规则 ${rule.name}`,
        autoApproved: false,
        splitByMaterialCategory: false,
        splitByStockAvailability: false,
        traces,
        matchedRuleIds,
        alertsToEmit,
      };
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  // ============== Stage 2: ORDER_TAGGING 订单自动打标 ==============
  for (const rule of getCategoryRules('ORDER_TAGGING')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    const action = rule.action as OrderTaggingAction;
    if (evalRes.matched) {
      matchedRuleIds.push(rule.id);
      for (const t of action.addTags ?? []) appliedTags.add(t);
      ctx.tags = Array.from(appliedTags);
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: `自动打标：${(action.addTags ?? []).join('、')}`,
      });
      if (rule.stopOnMatch) break;
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  // ============== Stage 3: GWP_PROMOTION 赠品加赠 ==============
  let nonStackableGranted = false;
  for (const rule of getCategoryRules('GWP_PROMOTION')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const action = rule.action as GwpPromotionAction;
    if (nonStackableGranted && !action.stackable) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: '已有不可叠加赠品规则命中，跳过',
        actionSummary: '',
      });
      continue;
    }

    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (!evalRes.matched) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
      continue;
    }

    const hasQuota =
      action.quotaLimit <= 0 || action.grantedCount < action.quotaLimit;
    if (!hasQuota) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: `前M名限量名额已满（${action.grantedCount}/${action.quotaLimit}）`,
        actionSummary: '',
      });
      continue;
    }

    const grantedThisRule: PipelineGiftGrant[] = [];
    const nextRank = action.grantedCount + 1;

    for (const g of action.gifts ?? []) {
      const checkTotalAvail = (matCode: string): number =>
        state.inventory.logicalInventories
          .filter((li) => li.baseMaterialCode === matCode && li.logicalType === 'GOOD_SUPPLY')
          .reduce((s, li) => s + li.availableQty, 0);

      let chosenCode = g.baseMaterialCode;
      let usedFallback = false;

      if (action.checkGiftStockBeforeGrant) {
        const primaryAvail = checkTotalAvail(g.baseMaterialCode);
        if (primaryAvail < g.qty) {
          if (g.fallbackMaterialCode && checkTotalAvail(g.fallbackMaterialCode) >= g.qty) {
            chosenCode = g.fallbackMaterialCode;
            usedFallback = true;
          } else {
            continue;
          }
        }
      }

      const mat = findMaterial(state, chosenCode);
      grantedThisRule.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        baseMaterialCode: chosenCode,
        materialName: mat?.name ?? chosenCode,
        qty: g.qty,
        rankIndex: nextRank,
        usedFallbackGift: usedFallback,
      });
    }

    if (grantedThisRule.length > 0) {
      matchedRuleIds.push(rule.id);
      addedGifts.push(...grantedThisRule);
      if (!action.stackable) nonStackableGranted = true;
      const summaryParts = grantedThisRule.map(
        (g) =>
          `${g.materialName}×${g.qty}${g.usedFallbackGift ? '(主赠缺货降级备品)' : ''} [第${g.rankIndex}名]`,
      );
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: `加赠 ${summaryParts.join('、')}`,
      });
      if (action.quotaLimit > 0 && action.quotaLimit - nextRank <= 5) {
        alertsToEmit.push({
          alertType: 'ALERT_GIFT_QUOTA_LOW',
          severity: 'LOW',
          title: `赠品名额余量预警：${rule.name}`,
          detail: `规则 ${rule.code} 已发放 ${nextRank}/${action.quotaLimit} 名，剩余不足 5 名`,
        });
      }
      if (rule.stopOnMatch) break;
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: '主赠品与备用赠品均无可用库存，跳过加赠',
        actionSummary: '',
      });
    }
  }

  // ============== Stage 3.5: 前置全网库存硬门禁（防负库存与按库存拆单分支） ==============
  const hasStockSplitRuleEnabled = getCategoryRules('MERGE_SPLIT').some((r) => {
    if (!r.enabled || !isRuleInShopScope(r, orderDraft.shopId)) return false;
    const act = r.action as MergeSplitAction;
    return act.mode === 'SPLIT' && act.splitDimension === 'BY_STOCK_AVAILABILITY';
  });

  if (!state.ops.settings.allowNegativeStockAudit) {
    const physicalNeed = new Map<string, number>();
    for (const item of orderDraft.items) {
      if (item.materialType === 'VIRTUAL_CARD') continue;
      physicalNeed.set(
        item.baseMaterialCode,
        (physicalNeed.get(item.baseMaterialCode) ?? 0) + item.qty,
      );
    }
    const networkShortages: Array<{ baseMaterialCode: string; requiredQty: number; maxAvailableQty: number }> = [];
    for (const [matCode, reqQty] of physicalNeed.entries()) {
      const totalNetworkAvail = state.inventory.logicalInventories
        .filter((li) => li.baseMaterialCode === matCode && li.logicalType === 'GOOD_SUPPLY')
        .reduce((s, li) => s + li.availableQty, 0);
      if (totalNetworkAvail < reqQty) {
        networkShortages.push({
          baseMaterialCode: matCode,
          requiredQty: reqQty,
          maxAvailableQty: totalNetworkAvail,
        });
      }
    }

    if (networkShortages.length > 0) {
      if (!hasStockSplitRuleEnabled) {
        const reason = `全网正品可用库存不足（未开启按库存拆单）：${networkShortages
          .map((s) => `${s.baseMaterialCode}(需${s.requiredQty}/全网可用${s.maxAvailableQty})`)
          .join('、')}`;
        alertsToEmit.push({
          alertType: 'ALERT_STOCK_SHORTAGE',
          severity: 'HIGH',
          title: `订单缺货拦截：${orderDraft.orderNo}`,
          detail: reason,
        });
        return {
          finalStatus: 'OUT_OF_STOCK',
          appliedTags: Array.from(appliedTags),
          addedGifts,
          autoApproved: false,
          splitByMaterialCategory: false,
          splitByStockAvailability: false,
          sourcingResult: {
            ok: false,
            allocations: [],
            shortageItems: networkShortages,
            reason,
          },
          traces,
          matchedRuleIds,
          alertsToEmit,
        };
      }
      // 已开启按库存拆单：直接拆分可用现货进入寻仓，跳过大额Hold/审单金额阻断
      const stockSplitRule = getCategoryRules('MERGE_SPLIT').find((r) => {
        if (!r.enabled || !isRuleInShopScope(r, orderDraft.shopId)) return false;
        const act = r.action as MergeSplitAction;
        return act.mode === 'SPLIT' && act.splitDimension === 'BY_STOCK_AVAILABILITY';
      });
      if (stockSplitRule) {
        matchedRuleIds.push(stockSplitRule.id);
        traces.push({
          ruleId: stockSplitRule.id,
          ruleCode: stockSplitRule.code,
          ruleName: stockSplitRule.name,
          category: stockSplitRule.category,
          version: stockSplitRule.version,
          matched: true,
          reasonDetail: '全网部分缺货且已开启按库存拆单策略',
          actionSummary: '自动拆出现货部分先行寻仓发货，缺货余量留池待补',
        });
      }
      const routingRule = getCategoryRules('WAREHOUSE_ROUTING').find(
        (r) => r.enabled && isRuleInShopScope(r, orderDraft.shopId),
      );
      const splitSourcing = runSourcingEngine(
        orderDraft,
        orderDraft.items,
        state,
        routingRule?.action as WarehouseRoutingAction | undefined,
        {
          excludeWarehouseIds: orderDraft.excludedWarehouseIds,
          forceCentralWarehouseFallback: options.forceCentralWarehouseFallback,
          splitByStockEnabled: true,
        },
      );
      if (splitSourcing.ok && splitSourcing.allocations.length > 0) {
        const primary = splitSourcing.allocations[0];
        const logistics = matchLogisticsCarrier(
          orderDraft,
          primary.physicalWarehouseId,
          primary.fulfillmentNodeType,
          state,
          ctx,
          getCategoryRules('LOGISTICS_MATCH'),
          traces,
          matchedRuleIds,
        );
        return {
          finalStatus: 'PARTIALLY_SHIPPED',
          appliedTags: Array.from(appliedTags),
          addedGifts,
          autoApproved: true,
          splitByMaterialCategory: false,
          splitByStockAvailability: true,
          sourcingResult: splitSourcing,
          matchedCarrierCode: logistics.carrierCode,
          matchedServiceType: logistics.serviceType,
          traces,
          matchedRuleIds,
          alertsToEmit,
        };
      }
    }
  }

  // ============== Stage 4: HOLD_RULE 延迟/风控Hold ==============
  for (const rule of getCategoryRules('HOLD_RULE')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    const action = rule.action as HoldRuleAction;
    if (evalRes.matched) {
      matchedRuleIds.push(rule.id);
      const releaseAt =
        action.holdType === 'DURATION_MINUTES' && action.durationMinutes
          ? new Date(Date.now() + action.durationMinutes * 60_000).toISOString()
          : undefined;
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: `Hold暂存：${action.holdReasonLabel ?? action.holdReasonCode}`,
      });
      return {
        finalStatus: 'HOLD',
        appliedTags: Array.from(appliedTags),
        addedGifts,
        holdReasonCode: action.holdReasonCode,
        holdReasonLabel: action.holdReasonLabel,
        holdReleaseAt: releaseAt,
        autoApproved: false,
        splitByMaterialCategory: false,
        splitByStockAvailability: false,
        traces,
        matchedRuleIds,
        alertsToEmit,
      };
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  // ============== Stage 5: AUTO_AUDIT 自动审单 ==============
  let autoApproved = false;
  let allowNegativeStock = state.ops.settings.allowNegativeStockAudit;

  // 检查渠道配置价格红线与自动审单开关
  const shopChannelCfg = state.ops.channelConfigs.find(
    (c) => c.targetType === 'SHOP' && c.targetId === orderDraft.shopId,
  );
  if (shopChannelCfg?.enforceMinPriceGuard) {
    for (const line of orderDraft.items) {
      if (line.isGift) continue;
      const mat = findMaterial(state, line.baseMaterialCode);
      if (
        mat &&
        shopChannelCfg.blockBelowCostPrice &&
        line.apportionedAmountCents < mat.costPriceCents * line.qty
      ) {
        return {
          finalStatus: 'REAUDIT',
          appliedTags: Array.from(new Set([...appliedTags, 'TAG_PRICE_ANOMALY'])),
          addedGifts,
          reauditReason: `物料 ${line.baseMaterialCode} 分摊实付低于成本红线，转人工复审`,
          autoApproved: false,
          splitByMaterialCategory: false,
          splitByStockAvailability: false,
          traces,
          matchedRuleIds,
          alertsToEmit,
        };
      }
    }
  }

  for (const rule of getCategoryRules('AUTO_AUDIT')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const action = rule.action as AutoAuditAction;

    // 忽略无害买家留言关键词
    const evalCtx = { ...ctx };
    if (
      evalCtx.hasBuyerRemark === true &&
      Array.isArray(action.ignoreRemarkKeywords) &&
      action.ignoreRemarkKeywords.length > 0
    ) {
      const remark = String(evalCtx.buyerRemark ?? '').trim();
      if (action.ignoreRemarkKeywords.some((kw) => remark === kw || remark.includes(kw))) {
        evalCtx.hasBuyerRemark = false;
      }
    }

    const evalRes = evaluateConditionGroup(rule.conditionGroup, evalCtx);
    if (evalRes.matched && action.autoApprove && shopChannelCfg?.forwardAutoAuditEnabled !== false) {
      matchedRuleIds.push(rule.id);
      autoApproved = true;
      allowNegativeStock = allowNegativeStock || Boolean(action.allowNegativeStock);
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '免审自动放行，进入拆合单与寻仓',
      });
      if (rule.stopOnMatch) break;
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail:
          shopChannelCfg?.forwardAutoAuditEnabled === false
            ? '渠道配置已关闭正向自动审单'
            : evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  if (!autoApproved) {
    return {
      finalStatus: 'PENDING_AUDIT',
      appliedTags: Array.from(appliedTags),
      addedGifts,
      autoApproved: false,
      splitByMaterialCategory: false,
      splitByStockAvailability: false,
      traces,
      matchedRuleIds,
      alertsToEmit,
    };
  }

  // ============== Stage 6: MERGE_SPLIT 自动拆合单 ==============
  let splitByMaterialCategory = false;
  let splitByStockAvailability = false;
  let mergeCandidateOrderId: string | undefined;

  for (const rule of getCategoryRules('MERGE_SPLIT')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const action = rule.action as MergeSplitAction;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (evalRes.matched) {
      matchedRuleIds.push(rule.id);
      if (action.mode === 'SPLIT') {
        if (action.splitDimension === 'BY_MATERIAL_CATEGORY') {
          splitByMaterialCategory = true;
        } else if (action.splitDimension === 'BY_STOCK_AVAILABILITY') {
          splitByStockAvailability = true;
        }
        traces.push({
          ruleId: rule.id,
          ruleCode: rule.code,
          ruleName: rule.name,
          category: rule.category,
          version: rule.version,
          matched: true,
          reasonDetail: evalRes.reasons.join('；'),
          actionSummary: `触发拆单策略（维度：${action.splitDimension ?? 'BY_WAREHOUSE'}）`,
        });
      } else if (action.mode === 'MERGE') {
        const windowMs = (action.mergeWindowHours ?? 24) * 3600_000;
        const orderTs = Date.parse(orderDraft.createdAt) || Date.now();
        const candidate = state.orders.salesOrders.find((o) => {
          if (o.id === orderDraft.id) return false;
          if (o.shopId !== orderDraft.shopId) return false;
          if (o.receiverAddress !== orderDraft.receiverAddress || o.receiverName !== orderDraft.receiverName) {
            return false;
          }
          if (!['PENDING_AUDIT', 'AUDITED', 'ROUTED'].includes(o.status)) return false;
          const t = Date.parse(o.createdAt);
          return Number.isNaN(t) || Math.abs(orderTs - t) <= windowMs;
        });
        if (candidate) {
          mergeCandidateOrderId = candidate.id;
        }
        traces.push({
          ruleId: rule.id,
          ruleCode: rule.code,
          ruleName: rule.name,
          category: rule.category,
          version: rule.version,
          matched: true,
          reasonDetail: evalRes.reasons.join('；'),
          actionSummary: candidate
            ? `命中同址合单候选 ${candidate.orderNo}`
            : '满足合单条件，当前无同址待合单',
        });
      }
      if (rule.stopOnMatch) break;
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  // 将加赠行临时并入参与寻仓的商品行列表
  const effectiveItems: OrderLineItem[] = [
    ...orderDraft.items,
    ...addedGifts.map((g, idx) => {
      const mat = findMaterial(state, g.baseMaterialCode);
      return {
        lineId: `gift-preview-${idx + 1}`,
        salesProductSkuCode: g.baseMaterialCode,
        baseMaterialCode: g.baseMaterialCode,
        materialName: g.materialName,
        materialType: mat?.materialType ?? 'GIFT',
        qty: g.qty,
        shippedQty: 0,
        refundedQty: 0,
        isGift: true,
        giftRuleId: g.ruleId,
        isFromBundle: false,
        unitStandardPriceCents: mat?.standardPriceCents ?? 0,
        apportionedAmountCents: 0,
        assignedSns: [],
      };
    }),
  ];

  // ============== Stage 7: WAREHOUSE_ROUTING 寻仓路由 ==============
  let matchedRoutingAction: Partial<WarehouseRoutingAction> | undefined;
  for (const rule of getCategoryRules('WAREHOUSE_ROUTING')) {
    if (!rule.enabled || !isRuleInShopScope(rule, orderDraft.shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (evalRes.matched) {
      matchedRuleIds.push(rule.id);
      matchedRoutingAction = rule.action as WarehouseRoutingAction;
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: `寻仓模式 ${matchedRoutingAction.nodePreference ?? 'WAREHOUSE_ONLY'}`,
      });
      if (rule.stopOnMatch) break;
    } else {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  const sourcingResult = runSourcingEngine(
    orderDraft,
    effectiveItems,
    state,
    matchedRoutingAction,
    {
      excludeWarehouseIds: orderDraft.excludedWarehouseIds,
      forceCentralWarehouseFallback: options.forceCentralWarehouseFallback,
      splitByStockEnabled: splitByStockAvailability,
      allowNegativeStock,
    },
  );

  if (!sourcingResult.ok || sourcingResult.allocations.length === 0) {
    alertsToEmit.push({
      alertType: 'ALERT_STOCK_SHORTAGE',
      severity: 'HIGH',
      title: `订单缺货拦截：${orderDraft.orderNo}`,
      detail: sourcingResult.reason,
    });
    return {
      finalStatus: 'OUT_OF_STOCK',
      appliedTags: Array.from(appliedTags),
      addedGifts,
      autoApproved: true,
      splitByMaterialCategory,
      splitByStockAvailability,
      mergeCandidateOrderId,
      sourcingResult,
      traces,
      matchedRuleIds,
      alertsToEmit,
    };
  }

  // ============== Stage 8: LOGISTICS_MATCH 物流匹配（含停运自动降级） ==============
  const primaryAllocation = sourcingResult.allocations[0];
  const matchedLogistics = matchLogisticsCarrier(
    orderDraft,
    primaryAllocation.physicalWarehouseId,
    primaryAllocation.fulfillmentNodeType,
    state,
    ctx,
    getCategoryRules('LOGISTICS_MATCH'),
    traces,
    matchedRuleIds,
  );

  const isVirtualOnly = sourcingResult.allocations.every(
    (a) => a.fulfillmentNodeType === 'VIRTUAL',
  );

  return {
    finalStatus: isVirtualOnly ? 'SHIPPED' : 'PENDING_SHIPMENT',
    appliedTags: Array.from(appliedTags),
    addedGifts,
    autoApproved: true,
    splitByMaterialCategory,
    splitByStockAvailability,
    mergeCandidateOrderId,
    sourcingResult,
    matchedCarrierCode: matchedLogistics.carrierCode,
    matchedServiceType: matchedLogistics.serviceType,
    traces,
    matchedRuleIds,
    alertsToEmit,
  };
}

/**
 * 多级物流匹配：指定快递 > 策略条件命中（含停运黑名单降级） > 仓店默认承运商
 */
export function matchLogisticsCarrier(
  order: SalesOrder,
  physicalWarehouseId: string,
  nodeType: FulfillmentNodeType,
  state: OmsStoreState,
  ctx?: Record<string, unknown>,
  rules?: StrategyRule<AnyStrategyAction>[],
  tracesOut?: RuleHitTrace[],
  matchedRuleIdsOut?: string[],
): { carrierCode: string; serviceType: string; reason: string } {
  if (nodeType === 'VIRTUAL') {
    return { carrierCode: 'VIRTUAL_DELIVERY', serviceType: 'ELECTRONIC_CODE', reason: '虚拟电子发码' };
  }

  const isSuspended = (carrierCode: string, extraBlacklist?: string[]): boolean => {
    const prov = order.receiverProvince;
    if (extraBlacklist?.some((p) => p === prov || prov.includes(p) || p.includes(prov))) {
      return true;
    }
    const carrier = findCarrier(state, carrierCode);
    if (!carrier || carrier.status !== 'ACTIVE') return true;
    return carrier.suspendedProvinces.some(
      (p) => p === prov || prov.includes(p) || p.includes(prov),
    );
  };

  // 1. 人工/平台指定快递
  if (order.specifiedCarrierCode && !isSuspended(order.specifiedCarrierCode)) {
    return {
      carrierCode: order.specifiedCarrierCode,
      serviceType: 'SPECIFIED',
      reason: `遵循指定承运商 ${order.specifiedCarrierCode}`,
    };
  }

  // 2. 门店 O2O 默认同城闪送
  if (nodeType === 'STORE_O2O') {
    const dada = findCarrier(state, 'DADA_O2O');
    if (dada && dada.status === 'ACTIVE') {
      return {
        carrierCode: dada.code,
        serviceType: 'INTRA_CITY',
        reason: '同城门店O2O匹配同城即时配送',
      };
    }
  }

  // 3. 物流策略规则评估
  const evalCtx = ctx ?? buildOrderEvalContext(order, state);
  const logRules =
    rules ??
    state.strategies
      .filter((r) => r.category === 'LOGISTICS_MATCH')
      .sort((a, b) => a.priority - b.priority);

  for (const rule of logRules) {
    if (!rule.enabled || !isRuleInShopScope(rule, order.shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, evalCtx);
    const action = rule.action as LogisticsMatchAction;
    if (evalRes.matched) {
      matchedRuleIdsOut?.push(rule.id);
      const suspended = isSuspended(action.carrierCode, action.blacklistProvinces);
      const chosen = suspended ? action.fallbackCarrierCode || 'JD_LOGISTICS' : action.carrierCode;
      const summary = suspended
        ? `${action.carrierCode} 在 ${order.receiverProvince} 停运/黑名单，自动降级为 ${chosen}`
        : `命中物流规则指定 ${chosen}（${action.serviceType ?? 'EXPRESS'}）`;
      tracesOut?.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: true,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: summary,
      });
      return {
        carrierCode: chosen,
        serviceType: action.serviceType ?? 'EXPRESS',
        reason: summary,
      };
    } else {
      tracesOut?.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        category: rule.category,
        version: rule.version,
        matched: false,
        reasonDetail: evalRes.reasons.join('；'),
        actionSummary: '',
      });
    }
  }

  // 4. 仓库默认承运商兜底
  const pw = findPhysicalWarehouse(state, physicalWarehouseId);
  const defaultCode = pw?.defaultCarrierCode ?? 'SF';
  if (!isSuspended(defaultCode)) {
    return {
      carrierCode: defaultCode,
      serviceType: 'STANDARD_EXPRESS',
      reason: `兜底使用仓库默认承运商 ${defaultCode}`,
    };
  }

  const anyActive = state.master.carriers.find(
    (c) => c.status === 'ACTIVE' && !isSuspended(c.code),
  );
  return {
    carrierCode: anyActive?.code ?? 'SF',
    serviceType: 'STANDARD_EXPRESS',
    reason: `默认承运商停运，自动兜底 ${anyActive?.code ?? 'SF'}`,
  };
}

// ==================== 逆向售后与数电开票策略求值 ====================

export function evaluateAfterSalesAutoAudit(
  afterSales: Pick<AfterSalesOrder, 'type' | 'refundAmountCents' | 'shopId' | 'reasonCode'>,
  order: SalesOrder,
  state: OmsStoreState,
): { matched: boolean; rule?: StrategyRule<AfterSalesAutoAuditAction>; action?: AfterSalesAutoAuditAction } {
  // 校验店铺级「逆向自动退款/自审」开关（#32 渠道策略配置）
  const shopChannelCfg = state.ops.channelConfigs.find(
    (c) => c.targetType === 'SHOP' && c.targetId === afterSales.shopId,
  );
  if (shopChannelCfg && shopChannelCfg.reverseAutoRefundEnabled === false) {
    return { matched: false };
  }

  const ctx: Record<string, unknown> = {
    shopId: afterSales.shopId,
    platform: order.platform,
    afterSalesType: afterSales.type,
    refundAmountCents: afterSales.refundAmountCents,
    reasonCode: afterSales.reasonCode,
    orderStatus: order.status,
    paidAmountCents: order.paidAmountCents,
  };

  const rules = state.strategies
    .filter((r) => r.category === 'AFTERSALES_AUTO_AUDIT' && r.enabled)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of rules) {
    if (!isRuleInShopScope(rule, afterSales.shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (evalRes.matched) {
      return {
        matched: true,
        rule: rule as StrategyRule<AfterSalesAutoAuditAction>,
        action: rule.action as AfterSalesAutoAuditAction,
      };
    }
  }

  return { matched: false };
}

export function evaluateInvoiceDelayRule(
  shopId: string,
  state: OmsStoreState,
  paidAmountCents = 100,
): InvoiceDelayAction {
  const ctx: Record<string, unknown> = { shopId, paidAmountCents };
  const rules = state.strategies
    .filter((r) => r.category === 'INVOICE_DELAY' && r.enabled)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of rules) {
    if (!isRuleInShopScope(rule, shopId)) continue;
    const evalRes = evaluateConditionGroup(rule.conditionGroup, ctx);
    if (evalRes.matched) {
      return rule.action as InvoiceDelayAction;
    }
  }

  return {
    triggerNode: 'ON_COMPLETED',
    delayDays: state.ops.settings.invoiceAutoIssueDelayDays ?? 7,
    autoRedReverseOnFullRefund: true,
    hardwareTaxRateBP: 1300,
    virtualServiceTaxRateBP: 600,
    defaultTitleType: 'PERSONAL',
  };
}

// ==================== RuleBuilder 右侧无副作用 Dry-Run 沙箱 ====================

function summarizeRuleAction(category: StrategyCategory, action: AnyStrategyAction): string {
  const a = action as Record<string, unknown>;
  switch (category) {
    case 'SCALPER_GUARD':
      return `拦截进 ${String(a.targetStatus ?? 'REAUDIT')}，加标 ${((a.addTags as string[]) ?? []).join(',')}`;
    case 'ORDER_TAGGING':
      return `自动加标：${((a.addTags as string[]) ?? []).join('、')}`;
    case 'GWP_PROMOTION': {
      const gwp = action as GwpPromotionAction;
      const gifts = (gwp.gifts ?? []).map((g) => `${g.baseMaterialCode}×${g.qty}`).join('、');
      return `加赠 ${gifts || '配置赠品'}（${gwp.grantMode}，已发 ${gwp.grantedCount}/${gwp.quotaLimit}）`;
    }
    case 'HOLD_RULE': {
      const h = action as HoldRuleAction;
      return `Hold暂存：${h.holdReasonLabel || h.holdReasonCode}${h.durationMinutes ? `（${h.durationMinutes}分钟）` : ''}`;
    }
    case 'AUTO_AUDIT':
      return a.autoApprove ? '自动免审放行' : '转人工审核';
    case 'MERGE_SPLIT': {
      const ms = action as MergeSplitAction;
      return ms.mode === 'MERGE'
        ? `自动合单（${ms.mergeWindowHours ?? 24}h内）`
        : `自动拆单（${ms.splitDimension ?? 'BY_MATERIAL_CATEGORY'}）`;
    }
    case 'WAREHOUSE_ROUTING': {
      const wr = action as WarehouseRoutingAction;
      return `寻仓模式：${wr.nodePreference}`;
    }
    case 'LOGISTICS_MATCH': {
      const lm = action as LogisticsMatchAction;
      return `指定承运商 ${lm.carrierCode}（停运降级 ${lm.fallbackCarrierCode}）`;
    }
    case 'AFTERSALES_AUTO_AUDIT':
      return '自动审核并按履约阶段分流拦截/退货分仓';
    case 'INVENTORY_SYNC': {
      const inv = action as Record<string, unknown>;
      return `高水位≥${String(inv.highWatermarkQty ?? 200)}×${String(inv.highLadderFactor ?? 1)} / 中水位≥${String(inv.midWatermarkQty ?? 50)}×${String(inv.midLadderFactor ?? 0.5)}`;
    }
    case 'INVOICE_DELAY': {
      const inv = action as InvoiceDelayAction;
      return `${inv.triggerNode} 后延迟 ${inv.delayDays} 天自动开蓝票${inv.autoRedReverseOnFullRefund ? '，全退自动红冲' : ''}`;
    }
  }
}

/**
 * 供 RuleBuilder 右侧沙箱调用的无副作用逐规则试跑函数
 */
export function dryRunCategoryRules(
  category: StrategyCategory,
  sampleInput: Record<string, unknown>,
  rules: StrategyRule<AnyStrategyAction>[],
  state: OmsStoreState,
): RuleDryRunResult {
  const sorted = [...rules]
    .filter((r) => r.category === category)
    .sort((a, b) => a.priority - b.priority);

  const sampleShopId = typeof sampleInput.shopId === 'string' ? sampleInput.shopId : undefined;
  const traces: RuleDryRunTrace[] = [];
  const matchedRuleIds: string[] = [];
  const collectedTags: string[] = Array.isArray(sampleInput.tags)
    ? [...(sampleInput.tags as string[])]
    : [];
  const addedGifts: Array<{ baseMaterialCode: string; name: string; qty: number }> = [];
  let resultingStatus: SalesOrderStatus | undefined;
  let assignedWarehouseId: string | undefined;
  let matchedCarrierCode: string | undefined;
  let stopped = false;

  for (const rule of sorted) {
    if (stopped) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        matched: false,
        reason: '已被更高优先级规则 stopOnMatch 终止',
        appliedActionSummary: '',
      });
      continue;
    }

    if (!rule.enabled) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        matched: false,
        reason: '规则开关处于停用状态',
        appliedActionSummary: '',
      });
      continue;
    }

    if (!isRuleInShopScope(rule, sampleShopId)) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        matched: false,
        reason: `店铺 ${sampleShopId} 不在生效范围 [${rule.shopScope.join(', ')}]`,
        appliedActionSummary: '',
      });
      continue;
    }

    const evalRes = evaluateConditionGroup(rule.conditionGroup, {
      ...sampleInput,
      tags: collectedTags,
    });

    if (!evalRes.matched) {
      traces.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleName: rule.name,
        matched: false,
        reason: evalRes.reasons.join('；'),
        appliedActionSummary: '',
      });
      continue;
    }

    // 针对 GWP 做名额检查
    if (category === 'GWP_PROMOTION') {
      const gwp = rule.action as GwpPromotionAction;
      if (gwp.quotaLimit > 0 && gwp.grantedCount >= gwp.quotaLimit) {
        traces.push({
          ruleId: rule.id,
          ruleCode: rule.code,
          ruleName: rule.name,
          matched: false,
          reason: `限量名额已耗尽（${gwp.grantedCount}/${gwp.quotaLimit}）`,
          appliedActionSummary: '',
        });
        continue;
      }
      for (const g of gwp.gifts ?? []) {
        const mat = findMaterial(state, g.baseMaterialCode);
        addedGifts.push({
          baseMaterialCode: g.baseMaterialCode,
          name: mat?.name ?? g.baseMaterialCode,
          qty: g.qty,
        });
      }
    }

    matchedRuleIds.push(rule.id);
    const summary = summarizeRuleAction(category, rule.action);
    traces.push({
      ruleId: rule.id,
      ruleCode: rule.code,
      ruleName: rule.name,
      matched: true,
      reason: evalRes.reasons.join('；'),
      appliedActionSummary: summary,
    });

    if (category === 'SCALPER_GUARD') {
      const a = rule.action as ScalperGuardAction;
      resultingStatus = a.targetStatus;
      for (const t of a.addTags ?? []) if (!collectedTags.includes(t)) collectedTags.push(t);
    } else if (category === 'ORDER_TAGGING') {
      const a = rule.action as OrderTaggingAction;
      for (const t of a.addTags ?? []) if (!collectedTags.includes(t)) collectedTags.push(t);
    } else if (category === 'HOLD_RULE') {
      resultingStatus = 'HOLD';
    } else if (category === 'AUTO_AUDIT') {
      const a = rule.action as AutoAuditAction;
      resultingStatus = a.autoApprove ? 'AUDITED' : 'PENDING_AUDIT';
    } else if (category === 'WAREHOUSE_ROUTING') {
      const a = rule.action as WarehouseRoutingAction;
      const mockOrder: SalesOrder = {
        id: 'dry-run-order',
        orderNo: 'SO-DRYRUN-0001',
        platformOrderNo: 'EXT-DRYRUN',
        shopId: sampleShopId ?? 'SHOP-TM-01',
        platform: 'TMALL',
        orderType: 'NORMAL',
        status: 'PENDING_ROUTING',
        buyerId: 'dry-buyer',
        buyerName: '试跑样单',
        buyerPhoneMasked: '138****0000',
        receiverName: '试跑收件人',
        receiverProvince: String(sampleInput.receiverProvince ?? '上海市'),
        receiverCity: String(sampleInput.receiverCity ?? '上海市'),
        receiverDistrict: String(sampleInput.receiverDistrict ?? '浦东新区'),
        receiverAddress: '试跑地址',
        buyerRemark: '',
        sellerRemark: '',
        tags: collectedTags,
        excludedWarehouseIds: Array.isArray(sampleInput.excludedWarehouseIds)
          ? (sampleInput.excludedWarehouseIds as string[])
          : [],
        items: [
          {
            lineId: 'dry-1',
            salesProductSkuCode: String(sampleInput.skuCode ?? 'SP-GAN-140W'),
            baseMaterialCode: String(sampleInput.baseMaterialCode ?? 'QS-GAN-140W'),
            materialName: '试跑商品',
            materialType: 'FINISHED',
            qty: Number(sampleInput.totalItemQty ?? 1),
            shippedQty: 0,
            refundedQty: 0,
            isGift: false,
            isFromBundle: false,
            unitStandardPriceCents: 39900,
            apportionedAmountCents: Number(sampleInput.paidAmountCents ?? 39900),
            assignedSns: [],
          },
        ],
        goodsTotalCents: Number(sampleInput.paidAmountCents ?? 39900),
        discountTotalCents: 0,
        freightCents: 0,
        paidAmountCents: Number(sampleInput.paidAmountCents ?? 39900),
        fulfillmentIds: [],
        afterSalesIds: [],
        receivableBillIds: [],
        invoiceIds: [],
        reconciliationStatus: 'UNRECONCILED',
        paidAt: nowIso(),
        createdAt: nowIso(),
      };
      const sr = runSourcingEngine(mockOrder, mockOrder.items, state, a);
      assignedWarehouseId = sr.allocations[0]?.physicalWarehouseId;
      resultingStatus = sr.ok ? 'ROUTED' : 'OUT_OF_STOCK';
    } else if (category === 'LOGISTICS_MATCH') {
      const a = rule.action as LogisticsMatchAction;
      const prov = String(sampleInput.receiverProvince ?? '');
      const carrier = findCarrier(state, a.carrierCode);
      const suspended =
        a.blacklistProvinces?.includes(prov) ||
        carrier?.suspendedProvinces.includes(prov);
      matchedCarrierCode = suspended ? a.fallbackCarrierCode : a.carrierCode;
    }

    if (rule.stopOnMatch) {
      stopped = true;
    }
  }

  const finalOutcomeSummary =
    matchedRuleIds.length === 0
      ? `共评估 ${sorted.length} 条规则，未命中任何启用规则（保持默认行为）`
      : `命中 ${matchedRuleIds.length}/${sorted.length} 条规则：${traces
          .filter((t) => t.matched)
          .map((t) => `${t.ruleCode}(${t.appliedActionSummary})`)
          .join(' → ')}`;

  return {
    matchedRuleIds,
    traces,
    finalOutcomeSummary,
    resultingStatus,
    assignedWarehouseId,
    matchedCarrierCode,
    addedGifts: addedGifts.length > 0 ? addedGifts : undefined,
    tags: collectedTags.length > 0 ? collectedTags : undefined,
  };
}

// ==================== 策略 CRUD / 启停 / 优先级调整处理器 ====================

type StrategyAction = Extract<
  OmsAction,
  | { type: 'STRATEGY_TOGGLE' }
  | { type: 'STRATEGY_MOVE_PRIORITY' }
  | { type: 'STRATEGY_SAVE_RULE' }
  | { type: 'STRATEGY_CREATE_RULE' }
  | { type: 'STRATEGY_DELETE_RULE' }
  | { type: 'CHANNEL_CONFIG_SAVE' }
>;

export function handleStrategyAction(
  draft: OmsStoreState,
  action: StrategyAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'STRATEGY_TOGGLE': {
      const rule = draft.strategies.find((r) => r.id === action.ruleId);
      if (!rule) {
        return { state: draft, result: failResult('RULE_NOT_FOUND', `未找到策略规则 ${action.ruleId}`) };
      }
      rule.enabled = action.enabled;
      rule.updatedAt = ts;

      const sideEffects: string[] = [
        `规则 ${rule.code}（${rule.name}）已${action.enabled ? '启用' : '停用'}，立即影响后续跑单`,
      ];
      if (rule.category === 'INVENTORY_SYNC') {
        const refreshed = recalcShopInventoryMirrors(draft, undefined, ts);
        sideEffects.push(`已重算 ${refreshed} 条店铺库存同步镜像`);
      }

      appendAuditLog(draft, {
        module: 'strategy',
        action: 'STRATEGY_TOGGLE',
        operator: action.operator ?? '策略运营',
        refDoc: {
          docType: 'STRATEGY_RULE',
          docId: rule.id,
          docNo: rule.code,
          label: '策略规则',
          statusText: action.enabled ? 'ENABLED' : 'DISABLED',
        },
        summary: `${action.enabled ? '启用' : '停用'}策略 ${rule.code}（${rule.name}）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('STRATEGY_TOGGLED', sideEffects[0], { sideEffects }),
      };
    }

    case 'STRATEGY_MOVE_PRIORITY': {
      const rule = draft.strategies.find((r) => r.id === action.ruleId);
      if (!rule) {
        return { state: draft, result: failResult('RULE_NOT_FOUND', `未找到策略规则 ${action.ruleId}`) };
      }
      const siblings = draft.strategies
        .filter((r) => r.category === rule.category)
        .sort((a, b) => a.priority - b.priority);
      const idx = siblings.findIndex((r) => r.id === rule.id);
      const swapIdx = action.direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= siblings.length) {
        return {
          state: draft,
          result: failResult('PRIORITY_BOUNDARY', '该规则已处于当前分类优先级边界'),
        };
      }
      const target = siblings[swapIdx];
      const tempPrio = rule.priority;
      rule.priority = target.priority;
      target.priority = tempPrio;
      if (rule.priority === target.priority) {
        rule.priority = action.direction === 'up' ? target.priority - 1 : target.priority + 1;
      }
      rule.updatedAt = ts;
      target.updatedAt = ts;

      if (rule.category === 'INVENTORY_SYNC') {
        recalcShopInventoryMirrors(draft, undefined, ts);
      }

      return {
        state: draft,
        result: okResult(
          'STRATEGY_PRIORITY_MOVED',
          `已将规则 ${rule.code} 优先级${action.direction === 'up' ? '上移' : '下移'}，即时生效`,
        ),
      };
    }

    case 'STRATEGY_SAVE_RULE': {
      const idx = draft.strategies.findIndex((r) => r.id === action.rule.id);
      if (idx < 0) {
        return { state: draft, result: failResult('RULE_NOT_FOUND', `未找到待保存规则 ${action.rule.id}`) };
      }
      const prev = draft.strategies[idx];
      const updated: StrategyRule<AnyStrategyAction> = {
        ...action.rule,
        version: prev.version + 1,
        hitCount: prev.hitCount,
        updatedAt: ts,
      };
      draft.strategies[idx] = updated;

      const sideEffects = [`规则 ${updated.code} 升级至 v${updated.version} 并热生效`];
      if (updated.category === 'INVENTORY_SYNC') {
        const refreshed = recalcShopInventoryMirrors(draft, undefined, ts);
        sideEffects.push(`已重算 ${refreshed} 条店铺库存同步镜像`);
      }

      appendAuditLog(draft, {
        module: 'strategy',
        action: 'STRATEGY_SAVE_RULE',
        operator: action.operator ?? '策略运营',
        refDoc: {
          docType: 'STRATEGY_RULE',
          docId: updated.id,
          docNo: updated.code,
          label: '策略规则',
        },
        summary: `更新策略规则 ${updated.code}（${updated.name}）至 v${updated.version}`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('STRATEGY_SAVED', sideEffects[0], {
          data: updated,
          sideEffects,
        }),
      };
    }

    case 'STRATEGY_CREATE_RULE': {
      const sameCategory = draft.strategies.filter((r) => r.category === action.draft.category);
      const maxPrio = sameCategory.reduce((m, r) => Math.max(m, r.priority), 0);
      const created: StrategyRule<AnyStrategyAction> = {
        ...action.draft,
        id: nextEntityId(draft, 'RULE'),
        code: action.draft.code || nextSequenceNo(draft, 'STR', ts, 3),
        priority: maxPrio + 10,
        version: 1,
        hitCount: 0,
        updatedAt: ts,
      };
      draft.strategies.push(created);

      if (created.category === 'INVENTORY_SYNC') {
        recalcShopInventoryMirrors(draft, undefined, ts);
      }

      appendAuditLog(draft, {
        module: 'strategy',
        action: 'STRATEGY_CREATE_RULE',
        operator: action.operator ?? '策略运营',
        refDoc: {
          docType: 'STRATEGY_RULE',
          docId: created.id,
          docNo: created.code,
          label: '策略规则',
        },
        summary: `新建策略规则 ${created.code}（${created.name}）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('STRATEGY_CREATED', `已创建策略规则 ${created.code}（${created.name}）`, {
          data: created,
        }),
      };
    }

    case 'STRATEGY_DELETE_RULE': {
      const idx = draft.strategies.findIndex((r) => r.id === action.ruleId);
      if (idx < 0) {
        return { state: draft, result: failResult('RULE_NOT_FOUND', `未找到规则 ${action.ruleId}`) };
      }
      const [removed] = draft.strategies.splice(idx, 1);
      if (removed.category === 'INVENTORY_SYNC') {
        recalcShopInventoryMirrors(draft, undefined, ts);
      }
      appendAuditLog(draft, {
        module: 'strategy',
        action: 'STRATEGY_DELETE_RULE',
        operator: action.operator ?? '策略运营',
        summary: `删除策略规则 ${removed.code}（${removed.name}）`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('STRATEGY_DELETED', `已删除策略规则 ${removed.code}`),
      };
    }

    case 'CHANNEL_CONFIG_SAVE': {
      const idx = draft.ops.channelConfigs.findIndex((c) => c.id === action.config.id);
      const nextCfg = { ...action.config, updatedAt: ts };
      if (idx >= 0) {
        draft.ops.channelConfigs[idx] = nextCfg;
      } else {
        draft.ops.channelConfigs.push(nextCfg);
      }

      // 同步门店 SLA 与并发上限到 StoreOutlet 与 PhysicalWarehouse
      if (nextCfg.targetType === 'STORE') {
        const outlet = draft.master.storeOutlets.find((s) => s.id === nextCfg.targetId);
        if (outlet) {
          if (typeof nextCfg.storeAcceptSlaMinutes === 'number') {
            outlet.acceptSlaMinutes = nextCfg.storeAcceptSlaMinutes;
          }
          if (typeof nextCfg.storeMaxConcurrentOrders === 'number') {
            outlet.maxConcurrentOrders = nextCfg.storeMaxConcurrentOrders;
          }
          if (typeof nextCfg.storeAllowSelfPickup === 'boolean') {
            outlet.pickupEnabled = nextCfg.storeAllowSelfPickup;
          }
        }
      }

      appendAuditLog(draft, {
        module: 'strategy',
        action: 'CHANNEL_CONFIG_SAVE',
        operator: action.operator ?? '渠道运营',
        summary: `保存渠道履约配置：${nextCfg.targetName}`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('CHANNEL_CONFIG_SAVED', `渠道履约配置「${nextCfg.targetName}」已保存并热生效`),
      };
    }
  }
}
