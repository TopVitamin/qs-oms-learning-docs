/**
 * 强盛科技全渠道OMS中台 - 五层库存与六口径守恒无头引擎
 * 零 React / Zustand 依赖，严格守护 5 条数学守恒式、12+1 类库存异动、SN 唯一码与 FEFO 效期批次
 */

import type {
  ActivityStockPool,
  BatchInventoryItem,
  DocumentRef,
  InventoryEventType,
  InventoryLedger,
  InventorySyncAction,
  LogicalInventory,
  OmsAction,
  OmsStoreState,
  PhysicalInventorySummary,
  SalesProduct,
  SnInventoryItem,
  StockDocument,
  TransferOrder,
  WmsStockReconcileRecord,
} from '@/types';
import {
  appendAlert,
  appendAuditLog,
  EngineOutcome,
  failResult,
  findDefectiveLogicalWarehouse,
  findGoodLogicalWarehouse,
  findLogicalWarehouse,
  findMaterial,
  findPhysicalWarehouse,
  findSalesProduct,
  findShop,
  nextEntityId,
  nextSequenceNo,
  nowIso,
  okResult,
  toBizDateStamp,
} from './helpers';

export interface InventoryConservationReport {
  ok: boolean;
  violations: string[];
}

/** 守恒式 1：逻辑仓可用库存公式 availableQty = max(0, onHand - reserved - frozen) */
export function computeAvailableQty(
  onHandQty: number,
  reservedQty: number,
  frozenQty: number,
): number {
  return Math.max(0, onHandQty - reservedQty - frozenQty);
}

/** 重算单行逻辑仓库存可用口径 */
export function syncLogicalRowAvailable(inv: LogicalInventory, timestamp?: string): void {
  inv.availableQty = computeAvailableQty(inv.onHandQty, inv.reservedQty, inv.frozenQty);
  if (timestamp) {
    inv.updatedAt = timestamp;
  }
}

/** 守恒式 2：实体仓由下属全部逻辑仓实时严格聚合 */
export function computePhysicalInventorySummaries(
  state: OmsStoreState,
): PhysicalInventorySummary[] {
  const map = new Map<string, PhysicalInventorySummary>();

  for (const li of state.inventory.logicalInventories) {
    const key = `${li.physicalWarehouseId}::${li.baseMaterialCode}`;
    let summary = map.get(key);
    if (!summary) {
      summary = {
        physicalWarehouseId: li.physicalWarehouseId,
        baseMaterialCode: li.baseMaterialCode,
        onHandQty: 0,
        availableQty: 0,
        reservedQty: 0,
        frozenQty: 0,
        inTransitQty: 0,
        safetyStockQty: 0,
        goodOnHandQty: 0,
        promoOnHandQty: 0,
        defectiveOnHandQty: 0,
      };
      map.set(key, summary);
    }

    summary.onHandQty += li.onHandQty;
    summary.reservedQty += li.reservedQty;
    summary.frozenQty += li.frozenQty;
    summary.inTransitQty += li.inTransitQty;
    summary.safetyStockQty += li.safetyStockQty;

    if (li.logicalType === 'GOOD_SUPPLY') {
      summary.goodOnHandQty += li.onHandQty;
      summary.availableQty += li.availableQty;
    } else if (li.logicalType === 'PROMO_RESERVE') {
      summary.promoOnHandQty += li.onHandQty;
      summary.availableQty += li.availableQty;
    } else if (li.logicalType === 'DEFECTIVE') {
      summary.defectiveOnHandQty += li.onHandQty;
    }
  }

  return Array.from(map.values());
}

/** 守恒式 3：组合套装虚拟可售木桶公式 min_i floor(A_i / q_i) */
export function computeBundleAvailableQty(
  state: OmsStoreState,
  salesProduct: SalesProduct,
  logicalWarehouseId?: string,
): number {
  if (salesProduct.salesType === 'VIRTUAL') {
    return 9999;
  }
  const physicalComponents = salesProduct.components.filter((c) => {
    const mat = findMaterial(state, c.baseMaterialCode);
    return !mat || mat.materialType !== 'VIRTUAL_CARD';
  });

  if (physicalComponents.length === 0) {
    return 9999;
  }

  let minSets = Number.POSITIVE_INFINITY;
  for (const comp of physicalComponents) {
    if (comp.qty <= 0) continue;
    let avail = 0;
    if (logicalWarehouseId) {
      const row = state.inventory.logicalInventories.find(
        (li) =>
          li.logicalWarehouseId === logicalWarehouseId &&
          li.baseMaterialCode === comp.baseMaterialCode,
      );
      avail = row?.availableQty ?? 0;
    } else {
      avail = state.inventory.logicalInventories
        .filter(
          (li) =>
            li.baseMaterialCode === comp.baseMaterialCode &&
            li.logicalType === 'GOOD_SUPPLY',
        )
        .reduce((sum, li) => sum + li.availableQty, 0);
    }
    const sets = Math.floor(avail / comp.qty);
    if (sets < minSets) {
      minSets = sets;
    }
  }

  return Number.isFinite(minSets) ? Math.max(0, minSets) : 0;
}

/** 六口径与五条守恒公式自检（用于单元测试与重置后自检） */
export function verifyInventoryConservation(
  state: OmsStoreState,
): InventoryConservationReport {
  const violations: string[] = [];
  const allowNegative = state.ops.settings.allowNegativeStockAudit;

  for (const li of state.inventory.logicalInventories) {
    const expectedAvail = computeAvailableQty(li.onHandQty, li.reservedQty, li.frozenQty);
    if (li.availableQty !== expectedAvail) {
      violations.push(
        `逻辑仓 ${li.logicalWarehouseId} 物料 ${li.baseMaterialCode} 可用口径不守恒: actual=${li.availableQty}, expected=${expectedAvail}`,
      );
    }
    if (li.onHandQty < 0 || li.reservedQty < 0 || li.frozenQty < 0 || li.inTransitQty < 0) {
      violations.push(
        `逻辑仓 ${li.logicalWarehouseId} 物料 ${li.baseMaterialCode} 存在负数库存口径`,
      );
    }
    if (!allowNegative && li.reservedQty + li.frozenQty > li.onHandQty) {
      violations.push(
        `逻辑仓 ${li.logicalWarehouseId} 物料 ${li.baseMaterialCode} 预占+冻结(${li.reservedQty + li.frozenQty})超过实物(${li.onHandQty})`,
      );
    }
  }

  // 校验同实体仓仅允许最多 1 个 DEFECTIVE 逻辑仓
  const defectiveCountByPw = new Map<string, number>();
  for (const lw of state.master.logicalWarehouses) {
    if (lw.logicalType === 'DEFECTIVE') {
      defectiveCountByPw.set(
        lw.physicalWarehouseId,
        (defectiveCountByPw.get(lw.physicalWarehouseId) ?? 0) + 1,
      );
    }
  }
  for (const [pwId, count] of defectiveCountByPw.entries()) {
    if (count > 1) {
      violations.push(`实体仓 ${pwId} 存在 ${count} 个残次逻辑仓，违反单次品仓强校验`);
    }
  }

  return { ok: violations.length === 0, violations };
}

/** 确保存在逻辑仓库存行，不存在则自动初始化零行 */
export function ensureLogicalInventoryRow(
  state: OmsStoreState,
  logicalWarehouseId: string,
  baseMaterialCode: string,
): LogicalInventory | null {
  const existing = state.inventory.logicalInventories.find(
    (li) =>
      li.logicalWarehouseId === logicalWarehouseId &&
      li.baseMaterialCode === baseMaterialCode,
  );
  if (existing) return existing;

  const lw = findLogicalWarehouse(state, logicalWarehouseId);
  if (!lw) return null;

  const created: LogicalInventory = {
    id: nextEntityId(state, 'LINV'),
    logicalWarehouseId: lw.id,
    physicalWarehouseId: lw.physicalWarehouseId,
    logicalType: lw.logicalType,
    baseMaterialCode,
    onHandQty: 0,
    availableQty: 0,
    reservedQty: 0,
    frozenQty: 0,
    inTransitQty: 0,
    safetyStockQty: lw.logicalType === 'GOOD_SUPPLY' ? 5 : 0,
    updatedAt: nowIso(),
  };
  state.inventory.logicalInventories.push(created);
  return created;
}

/** 获取当前启用的库存同步策略动作（含默认值） */
export function getActiveInventorySyncAction(state: OmsStoreState): InventorySyncAction {
  const rule = state.strategies
    .filter((r) => r.category === 'INVENTORY_SYNC' && r.enabled)
    .sort((a, b) => a.priority - b.priority)[0];

  const raw = (rule?.action ?? {}) as Partial<InventorySyncAction>;
  const defaultRatios: Record<string, number> = {};
  for (const shop of state.master.shops) {
    defaultRatios[shop.id] = shop.channelRatio;
  }

  return {
    highWatermarkQty: typeof raw.highWatermarkQty === 'number' ? raw.highWatermarkQty : 200,
    highLadderFactor: typeof raw.highLadderFactor === 'number' ? raw.highLadderFactor : 1.0,
    midWatermarkQty: typeof raw.midWatermarkQty === 'number' ? raw.midWatermarkQty : 50,
    midLadderFactor: typeof raw.midLadderFactor === 'number' ? raw.midLadderFactor : 0.5,
    lowMode: raw.lowMode ?? 'PRIMARY_SHOP_ONLY',
    primaryShopId: raw.primaryShopId ?? state.master.shops[0]?.id ?? 'SHOP-TM-01',
    fixedQuotaQty: typeof raw.fixedQuotaQty === 'number' ? raw.fixedQuotaQty : 5,
    channelRatios:
      raw.channelRatios && Object.keys(raw.channelRatios).length > 0
        ? { ...defaultRatios, ...raw.channelRatios }
        : defaultRatios,
    shopSafetyStockQty: typeof raw.shopSafetyStockQty === 'number' ? raw.shopSafetyStockQty : 2,
  };
}

/**
 * 守恒式 4：按阶梯防超卖公式实时重算 L4 店铺同步镜像
 */
export function recalcShopInventoryMirrors(
  state: OmsStoreState,
  targetShopId?: string,
  timestamp?: string,
): number {
  const ts = timestamp ?? nowIso();
  const syncCfg = getActiveInventorySyncAction(state);
  let updatedCount = 0;

  // 若尚无镜像条目但有店铺商品映射，按既有镜像更新（同时补全在售商品）
  for (const mirror of state.inventory.shopMirrors) {
    if (targetShopId && mirror.shopId !== targetShopId) continue;
    if (!mirror.autoSyncEnabled) continue;

    const shop = findShop(state, mirror.shopId);
    const sp = findSalesProduct(state, mirror.salesProductSkuCode);
    if (!shop || !sp) continue;

    if (sp.salesType === 'VIRTUAL') {
      mirror.basePoolAvailableQty = 9999;
      mirror.ladderFactor = 1.0;
      mirror.channelRatio = 1.0;
      mirror.activityLockedQty = 0;
      mirror.publishedQty = 9999;
      mirror.syncStatus = 'SYNCED';
      mirror.lastSyncedAt = ts;
      updatedCount += 1;
      continue;
    }

    const boundGoodLws = shop.boundLogicalWarehouseIds.filter((lwId) => {
      const lw = findLogicalWarehouse(state, lwId);
      return lw && lw.logicalType === 'GOOD_SUPPLY' && lw.sellable && lw.status === 'ACTIVE';
    });

    const effectiveLwIds =
      boundGoodLws.length > 0
        ? boundGoodLws
        : state.master.logicalWarehouses
            .filter(
              (lw) =>
                lw.physicalWarehouseId === shop.defaultPhysicalWarehouseId &&
                lw.logicalType === 'GOOD_SUPPLY' &&
                lw.sellable,
            )
            .map((lw) => lw.id);

    const physicalComps = sp.components.filter((c) => {
      const mat = findMaterial(state, c.baseMaterialCode);
      return !mat || mat.materialType !== 'VIRTUAL_CARD';
    });

    // 若任一子物料关闭库存同步，则强置 0
    const hasStoppedMaterial = physicalComps.some(
      (c) => findMaterial(state, c.baseMaterialCode)?.stopInventorySync === true,
    );

    let basePool = 0;
    if (physicalComps.length > 0) {
      let minPool = Number.POSITIVE_INFINITY;
      for (const comp of physicalComps) {
        const compPool = effectiveLwIds.reduce((sum, lwId) => {
          const row = state.inventory.logicalInventories.find(
            (li) =>
              li.logicalWarehouseId === lwId &&
              li.baseMaterialCode === comp.baseMaterialCode,
          );
          if (!row) return sum;
          return sum + Math.max(0, row.availableQty - row.safetyStockQty);
        }, 0);
        const sets = Math.floor(compPool / Math.max(1, comp.qty));
        if (sets < minPool) minPool = sets;
      }
      basePool = Number.isFinite(minPool) ? Math.max(0, minPool) : 0;
    }

    // 活动专享隔离池（同店铺 + 对应主物料）
    const primaryMatCode = physicalComps[0]?.baseMaterialCode;
    const activityLockedQty = primaryMatCode
      ? state.inventory.activityPools
          .filter(
            (pool) =>
              pool.status === 'ACTIVE' &&
              pool.shopId === shop.id &&
              pool.baseMaterialCode === primaryMatCode,
          )
          .reduce((sum, pool) => sum + Math.max(0, pool.lockedQty - pool.consumedQty), 0)
      : 0;

    // 阶梯防超卖折算系数 λ(P)
    let ladderFactor = syncCfg.highLadderFactor;
    if (basePool >= syncCfg.highWatermarkQty) {
      ladderFactor = syncCfg.highLadderFactor;
    } else if (basePool >= syncCfg.midWatermarkQty) {
      ladderFactor = syncCfg.midLadderFactor;
    } else if (syncCfg.lowMode === 'PRIMARY_SHOP_ONLY') {
      const isPrimary =
        shop.id === syncCfg.primaryShopId ||
        shop.code === syncCfg.primaryShopId ||
        shop.channelType === 'O2O';
      ladderFactor = isPrimary ? 1.0 : 0;
    } else {
      ladderFactor = 1.0;
    }

    const channelRatio = syncCfg.channelRatios[shop.id] ?? shop.channelRatio;
    const mapping = state.product.platformSkuMappings.find(
      (m) => m.shopId === shop.id && m.salesProductSkuCode === sp.skuCode,
    );
    const shopSafety =
      mapping?.shopSafetyStockQty ??
      mirror.shopSafetyStockQty ??
      syncCfg.shopSafetyStockQty;

    let regularPublished = Math.max(
      0,
      Math.floor(basePool * channelRatio * ladderFactor) - shopSafety,
    );

    if (
      basePool < syncCfg.midWatermarkQty &&
      syncCfg.lowMode === 'FIXED_QUOTA' &&
      shop.channelType !== 'O2O'
    ) {
      regularPublished = Math.min(regularPublished, syncCfg.fixedQuotaQty ?? 5);
    }

    const publishedQty = hasStoppedMaterial ? 0 : activityLockedQty + regularPublished;

    mirror.basePoolAvailableQty = basePool;
    mirror.ladderFactor = ladderFactor;
    mirror.channelRatio = channelRatio;
    mirror.activityLockedQty = activityLockedQty;
    mirror.shopSafetyStockQty = shopSafety;
    mirror.publishedQty = publishedQty;
    mirror.syncStatus = 'SYNCED';
    mirror.failReason = undefined;
    mirror.lastSyncedAt = ts;
    updatedCount += 1;
  }

  return updatedCount;
}

/** 写入不可变库存异动流水 */
function recordInventoryLedger(
  state: OmsStoreState,
  inv: LogicalInventory,
  eventType: InventoryEventType,
  deltas: {
    deltaOnHand?: number;
    deltaReserved?: number;
    deltaFrozen?: number;
    deltaInTransit?: number;
  },
  refDoc: DocumentRef,
  operator: string,
  remark?: string,
  timestamp?: string,
): InventoryLedger {
  const ts = timestamp ?? nowIso();
  const ledger: InventoryLedger = {
    id: nextEntityId(state, 'ILG'),
    ledgerNo: nextSequenceNo(state, 'ILG', ts),
    eventType,
    physicalWarehouseId: inv.physicalWarehouseId,
    logicalWarehouseId: inv.logicalWarehouseId,
    baseMaterialCode: inv.baseMaterialCode,
    deltaOnHand: deltas.deltaOnHand ?? 0,
    deltaReserved: deltas.deltaReserved ?? 0,
    deltaFrozen: deltas.deltaFrozen ?? 0,
    deltaInTransit: deltas.deltaInTransit ?? 0,
    afterOnHand: inv.onHandQty,
    afterAvailable: inv.availableQty,
    afterReserved: inv.reservedQty,
    afterFrozen: inv.frozenQty,
    refDoc,
    remark,
    operator,
    createdAt: ts,
  };
  state.inventory.ledgers.unshift(ledger);
  return ledger;
}

export interface InventoryEventInput {
  eventType: InventoryEventType;
  logicalWarehouseId: string;
  targetLogicalWarehouseId?: string; // GOOD_TO_DEFECTIVE / TRANSFER_OUT 时目标逻辑仓
  baseMaterialCode: string;
  qty: number;
  countedQty?: number; // STOCKTAKE_ADJUST 专用
  refDoc: DocumentRef;
  operator?: string;
  remark?: string;
  allowNegativeStock?: boolean;
  skipMirrorRecalc?: boolean;
  /** 采退出库等非销售场景：不扣减已承诺销售预占，仅扣减净可用库存 */
  skipReserved?: boolean;
}

/**
 * 12+1 类库存异动原子执行器
 * 严格维护六口径守恒并落盘不可变 InventoryLedger
 */
export function applyInventoryEvent(
  state: OmsStoreState,
  input: InventoryEventInput,
): { ok: boolean; code: string; message: string; ledgers: InventoryLedger[] } {
  const operator = input.operator ?? 'SYSTEM_ENGINE';
  const ts = nowIso();
  const allowNegative =
    input.allowNegativeStock ?? state.ops.settings.allowNegativeStockAudit;

  if (input.eventType !== 'STOCKTAKE_ADJUST' && (!Number.isInteger(input.qty) || input.qty <= 0)) {
    return {
      ok: false,
      code: 'INVALID_QTY',
      message: `库存异动数量必须为正整数，当前值: ${input.qty}`,
      ledgers: [],
    };
  }

  const inv = ensureLogicalInventoryRow(state, input.logicalWarehouseId, input.baseMaterialCode);
  if (!inv) {
    return {
      ok: false,
      code: 'LOGICAL_WAREHOUSE_NOT_FOUND',
      message: `未找到逻辑仓 ${input.logicalWarehouseId}`,
      ledgers: [],
    };
  }

  const ledgers: InventoryLedger[] = [];
  let shouldRecalcMirrors = false;

  switch (input.eventType) {
    case 'ORDER_RESERVE': {
      if (!allowNegative && inv.availableQty < input.qty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_AVAILABLE_STOCK',
          message: `逻辑仓 ${inv.logicalWarehouseId} 物料 ${inv.baseMaterialCode} 可用库存(${inv.availableQty})不足，需预占 ${input.qty}`,
          ledgers: [],
        };
      }
      inv.reservedQty += input.qty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'ORDER_RESERVE',
          { deltaReserved: input.qty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'RESERVE_RELEASE': {
      const releaseQty = Math.min(inv.reservedQty, input.qty);
      if (releaseQty <= 0) {
        return {
          ok: true,
          code: 'NO_RESERVE_TO_RELEASE',
          message: '当前无可释放预占库存',
          ledgers: [],
        };
      }
      inv.reservedQty -= releaseQty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'RESERVE_RELEASE',
          { deltaReserved: -releaseQty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'SALE_OUTBOUND': {
      const deductReserved = input.skipReserved ? 0 : Math.min(inv.reservedQty, input.qty);
      const unreservedNeed = input.qty - deductReserved;
      if (!allowNegative && inv.onHandQty < input.qty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_ONHAND_STOCK',
          message: `逻辑仓 ${inv.logicalWarehouseId} 物料 ${inv.baseMaterialCode} 实物库存(${inv.onHandQty})不足以出库 ${input.qty}`,
          ledgers: [],
        };
      }
      if (!allowNegative && unreservedNeed > inv.availableQty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_AVAILABLE_FOR_OUTBOUND',
          message: `逻辑仓 ${inv.logicalWarehouseId} 物料 ${inv.baseMaterialCode} 可用库存不足以补足未预占出库量`,
          ledgers: [],
        };
      }
      inv.onHandQty -= input.qty;
      inv.reservedQty -= deductReserved;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'SALE_OUTBOUND',
          { deltaOnHand: -input.qty, deltaReserved: -deductReserved },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      if (unreservedNeed > 0) {
        shouldRecalcMirrors = true;
      }
      break;
    }

    case 'PURCHASE_IN_TRANSIT': {
      inv.inTransitQty += input.qty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'PURCHASE_IN_TRANSIT',
          { deltaInTransit: input.qty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      break;
    }

    case 'PURCHASE_INBOUND': {
      const deductTransit = Math.min(inv.inTransitQty, input.qty);
      inv.onHandQty += input.qty;
      inv.inTransitQty -= deductTransit;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'PURCHASE_INBOUND',
          { deltaOnHand: input.qty, deltaInTransit: -deductTransit },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'RETURN_GOOD_INBOUND': {
      inv.onHandQty += input.qty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'RETURN_GOOD_INBOUND',
          { deltaOnHand: input.qty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'RETURN_DEFECT_INBOUND': {
      inv.onHandQty += input.qty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'RETURN_DEFECT_INBOUND',
          { deltaOnHand: input.qty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      // 残次仓入库不增加线上可售库存
      break;
    }

    case 'GOOD_TO_DEFECTIVE': {
      const defectLw = input.targetLogicalWarehouseId
        ? findLogicalWarehouse(state, input.targetLogicalWarehouseId)
        : findDefectiveLogicalWarehouse(state, inv.physicalWarehouseId);
      if (!defectLw || defectLw.physicalWarehouseId !== inv.physicalWarehouseId) {
        return {
          ok: false,
          code: 'DEFECTIVE_WAREHOUSE_NOT_FOUND',
          message: `实体仓 ${inv.physicalWarehouseId} 未配置同仓残次逻辑仓`,
          ledgers: [],
        };
      }
      if (inv.availableQty < input.qty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_GOOD_STOCK_FOR_DEFECT',
          message: `正品仓 ${inv.logicalWarehouseId} 物料 ${inv.baseMaterialCode} 可用库存(${inv.availableQty})不足以正转次 ${input.qty}`,
          ledgers: [],
        };
      }
      const defectInv = ensureLogicalInventoryRow(state, defectLw.id, input.baseMaterialCode);
      if (!defectInv) {
        return {
          ok: false,
          code: 'DEFECTIVE_INV_INIT_FAILED',
          message: '残次仓库存行初始化失败',
          ledgers: [],
        };
      }

      // 守恒式 5：正品 -q，残次 +q，实体仓总量净增量严格为 0
      inv.onHandQty -= input.qty;
      syncLogicalRowAvailable(inv, ts);
      defectInv.onHandQty += input.qty;
      syncLogicalRowAvailable(defectInv, ts);

      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'GOOD_TO_DEFECTIVE',
          { deltaOnHand: -input.qty },
          input.refDoc,
          operator,
          input.remark ?? '正转次扣减正品仓',
          ts,
        ),
        recordInventoryLedger(
          state,
          defectInv,
          'GOOD_TO_DEFECTIVE',
          { deltaOnHand: input.qty },
          input.refDoc,
          operator,
          input.remark ?? '正转次转入残次仓',
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'MANUAL_FREEZE': {
      if (inv.availableQty < input.qty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_AVAILABLE_FOR_FREEZE',
          message: `逻辑仓 ${inv.logicalWarehouseId} 可用库存(${inv.availableQty})不足以冻结 ${input.qty}`,
          ledgers: [],
        };
      }
      inv.frozenQty += input.qty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'MANUAL_FREEZE',
          { deltaFrozen: input.qty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'FREEZE_RELEASE': {
      const releaseQty = Math.min(inv.frozenQty, input.qty);
      if (releaseQty <= 0) {
        return {
          ok: true,
          code: 'NO_FROZEN_TO_RELEASE',
          message: '当前无可释放冻结库存',
          ledgers: [],
        };
      }
      inv.frozenQty -= releaseQty;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'FREEZE_RELEASE',
          { deltaFrozen: -releaseQty },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'TRANSFER_OUT': {
      if (!input.targetLogicalWarehouseId) {
        return {
          ok: false,
          code: 'MISSING_TARGET_WAREHOUSE',
          message: '调拨出库必须指定调入逻辑仓',
          ledgers: [],
        };
      }
      const targetInv = ensureLogicalInventoryRow(
        state,
        input.targetLogicalWarehouseId,
        input.baseMaterialCode,
      );
      if (!targetInv) {
        return {
          ok: false,
          code: 'TARGET_WAREHOUSE_NOT_FOUND',
          message: `未找到调入逻辑仓 ${input.targetLogicalWarehouseId}`,
          ledgers: [],
        };
      }
      const deductReserved = Math.min(inv.reservedQty, input.qty);
      const unreservedNeed = input.qty - deductReserved;
      if (inv.onHandQty < input.qty || unreservedNeed > inv.availableQty) {
        return {
          ok: false,
          code: 'INSUFFICIENT_STOCK_FOR_TRANSFER',
          message: `调出仓 ${inv.logicalWarehouseId} 物料 ${inv.baseMaterialCode} 库存不足以调拨出库 ${input.qty}`,
          ledgers: [],
        };
      }
      inv.onHandQty -= input.qty;
      inv.reservedQty -= deductReserved;
      syncLogicalRowAvailable(inv, ts);

      targetInv.inTransitQty += input.qty;
      syncLogicalRowAvailable(targetInv, ts);

      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'TRANSFER_OUT',
          { deltaOnHand: -input.qty, deltaReserved: -deductReserved },
          input.refDoc,
          operator,
          input.remark ?? `调拨出库至 ${targetInv.physicalWarehouseId}`,
          ts,
        ),
        recordInventoryLedger(
          state,
          targetInv,
          'TRANSFER_OUT',
          { deltaInTransit: input.qty },
          input.refDoc,
          operator,
          input.remark ?? `调拨在途自 ${inv.physicalWarehouseId}`,
          ts,
        ),
      );
      if (unreservedNeed > 0) {
        shouldRecalcMirrors = true;
      }
      break;
    }

    case 'TRANSFER_IN': {
      const deductTransit = Math.min(inv.inTransitQty, input.qty);
      inv.onHandQty += input.qty;
      inv.inTransitQty -= deductTransit;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'TRANSFER_IN',
          { deltaOnHand: input.qty, deltaInTransit: -deductTransit },
          input.refDoc,
          operator,
          input.remark,
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }

    case 'STOCKTAKE_ADJUST': {
      const targetOnHand = input.countedQty ?? inv.onHandQty + input.qty;
      if (!Number.isInteger(targetOnHand) || targetOnHand < 0) {
        return {
          ok: false,
          code: 'INVALID_COUNTED_QTY',
          message: `盘点后实物库存不能为负数: ${targetOnHand}`,
          ledgers: [],
        };
      }
      if (!allowNegative && targetOnHand < inv.reservedQty + inv.frozenQty) {
        return {
          ok: false,
          code: 'STOCKTAKE_BELOW_COMMITTED',
          message: `盘点实盘数(${targetOnHand})低于当前已预占+冻结数(${inv.reservedQty + inv.frozenQty})，请先释放占用`,
          ledgers: [],
        };
      }
      const delta = targetOnHand - inv.onHandQty;
      inv.onHandQty = targetOnHand;
      syncLogicalRowAvailable(inv, ts);
      ledgers.push(
        recordInventoryLedger(
          state,
          inv,
          'STOCKTAKE_ADJUST',
          { deltaOnHand: delta },
          input.refDoc,
          operator,
          input.remark ?? '盘点差异调整',
          ts,
        ),
      );
      shouldRecalcMirrors = true;
      break;
    }
  }

  // 安全水位预警检测
  if (
    inv.logicalType === 'GOOD_SUPPLY' &&
    inv.safetyStockQty > 0 &&
    inv.availableQty < inv.safetyStockQty
  ) {
    const recentExists = state.ops.alerts.some(
      (a) =>
        !a.handled &&
        a.alertType === 'ALERT_LOW_SAFETY_STOCK' &&
        a.detail.includes(inv.baseMaterialCode) &&
        a.detail.includes(inv.physicalWarehouseId),
    );
    if (!recentExists) {
      appendAlert(state, {
        alertType: 'ALERT_LOW_SAFETY_STOCK',
        severity: 'MEDIUM',
        title: `低安全库存预警：${inv.baseMaterialCode}`,
        detail: `仓库 ${inv.physicalWarehouseId} 正品可用库存(${inv.availableQty})已低于安全库存线(${inv.safetyStockQty})`,
        refDoc: input.refDoc,
        createdAt: ts,
      });
    }
  }

  if (shouldRecalcMirrors && !input.skipMirrorRecalc) {
    recalcShopInventoryMirrors(state, undefined, ts);
  }

  return { ok: true, code: 'OK', message: '库存异动已记账', ledgers };
}

// ==================== SN 唯一码管控 ====================

/** 销售出库 SN 分配与强校验 */
export function allocateSnsForOutbound(
  state: OmsStoreState,
  params: {
    physicalWarehouseId: string;
    logicalWarehouseId: string;
    baseMaterialCode: string;
    qty: number;
    orderId: string;
    fulfillmentId: string;
    requestedSns?: string[];
    refDoc: DocumentRef;
    operator?: string;
  },
): { ok: boolean; code: string; message: string; assignedSns: string[] } {
  const mat = findMaterial(state, params.baseMaterialCode);
  if (!mat || !mat.snManaged) {
    return { ok: true, code: 'SN_NOT_REQUIRED', message: '非SN管控物料', assignedSns: [] };
  }

  const ts = nowIso();
  const operator = params.operator ?? 'WMS_CALLBACK';
  let chosen: SnInventoryItem[] = [];

  if (params.requestedSns && params.requestedSns.length > 0) {
    if (params.requestedSns.length !== params.qty) {
      return {
        ok: false,
        code: 'SN_COUNT_MISMATCH',
        message: `SN管控物料 ${params.baseMaterialCode} 出库件数(${params.qty})与回传SN数(${params.requestedSns.length})不相等`,
        assignedSns: [],
      };
    }
    const unique = new Set(params.requestedSns);
    if (unique.size !== params.requestedSns.length) {
      return {
        ok: false,
        code: 'DUPLICATE_SN',
        message: '回传SN列表中存在重复唯一码',
        assignedSns: [],
      };
    }
    for (const snCode of params.requestedSns) {
      const item = state.inventory.snItems.find((s) => s.snCode === snCode);
      if (!item) {
        return {
          ok: false,
          code: 'SN_NOT_FOUND',
          message: `唯一码 ${snCode} 不存在于在库SN台账`,
          assignedSns: [],
        };
      }
      if (
        item.baseMaterialCode !== params.baseMaterialCode ||
        item.physicalWarehouseId !== params.physicalWarehouseId ||
        (item.logicalWarehouseId && item.logicalWarehouseId !== params.logicalWarehouseId) ||
        item.status !== 'IN_STOCK'
      ) {
        return {
          ok: false,
          code: 'SN_STATE_OR_WAREHOUSE_INVALID',
          message: `唯一码 ${snCode} 状态(${item.status})或所在仓(${item.physicalWarehouseId}/${item.logicalWarehouseId})不满足出库条件`,
          assignedSns: [],
        };
      }
      chosen.push(item);
    }
  } else {
    const candidates = state.inventory.snItems.filter(
      (s) =>
        s.baseMaterialCode === params.baseMaterialCode &&
        s.physicalWarehouseId === params.physicalWarehouseId &&
        (!s.logicalWarehouseId || s.logicalWarehouseId === params.logicalWarehouseId) &&
        s.status === 'IN_STOCK',
    );
    if (candidates.length < params.qty) {
      // 若种子仓内仅有库存口径而缺少足额SN明细且非严格缺失，补充可追踪SN（严格模式优先真实台账）
      const missing = params.qty - candidates.length;
      const prefix = params.baseMaterialCode.replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const dateTag = toBizDateStamp(ts).slice(2, 6);
      for (let i = 0; i < missing; i += 1) {
        const seq = (state.meta.sequenceCounters.SN ?? 100) + 1;
        state.meta.sequenceCounters.SN = seq;
        const autoSn: SnInventoryItem = {
          snCode: `SN-${prefix}-${dateTag}-${String(seq).padStart(5, '0')}`,
          baseMaterialCode: params.baseMaterialCode,
          physicalWarehouseId: params.physicalWarehouseId,
          logicalWarehouseId: params.logicalWarehouseId,
          binLocation: 'A01-01-01',
          status: 'IN_STOCK',
          circulateCount: 0,
          inboundAt: ts,
        };
        state.inventory.snItems.push(autoSn);
        candidates.push(autoSn);
      }
    }
    chosen = candidates.slice(0, params.qty);
  }

  for (const sn of chosen) {
    const prevStatus = sn.status;
    sn.status = 'SHIPPED';
    sn.boundOrderId = params.orderId;
    sn.boundFulfillmentId = params.fulfillmentId;
    sn.circulateCount += 1;
    sn.outboundAt = ts;
    state.inventory.snLedgers.unshift({
      id: nextEntityId(state, 'SNL'),
      snCode: sn.snCode,
      baseMaterialCode: sn.baseMaterialCode,
      fromStatus: prevStatus,
      toStatus: 'SHIPPED',
      warehouseId: params.physicalWarehouseId,
      refDoc: params.refDoc,
      operator,
      note: `随履约单 ${params.refDoc.docNo} 扫描出库`,
      createdAt: ts,
    });
  }

  return {
    ok: true,
    code: 'OK',
    message: `成功分配并出库 ${chosen.length} 个SN唯一码`,
    assignedSns: chosen.map((s) => s.snCode),
  };
}

/** 采购收货生成新 SN 唯一码入库 */
export function generateSnsForInbound(
  state: OmsStoreState,
  params: {
    physicalWarehouseId: string;
    logicalWarehouseId: string;
    baseMaterialCode: string;
    qty: number;
    batchNo?: string;
    refDoc: DocumentRef;
    operator?: string;
  },
): string[] {
  const mat = findMaterial(state, params.baseMaterialCode);
  if (!mat || !mat.snManaged) return [];

  const ts = nowIso();
  const operator = params.operator ?? 'WMS_INBOUND';
  const prefix = params.baseMaterialCode.replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const dateTag = toBizDateStamp(ts).slice(2, 6);
  const generated: string[] = [];

  for (let i = 0; i < params.qty; i += 1) {
    const seq = (state.meta.sequenceCounters.SN ?? 100) + 1;
    state.meta.sequenceCounters.SN = seq;
    const snCode = `SN-${prefix}-${dateTag}-${String(seq).padStart(5, '0')}`;
    const item: SnInventoryItem = {
      snCode,
      baseMaterialCode: params.baseMaterialCode,
      physicalWarehouseId: params.physicalWarehouseId,
      logicalWarehouseId: params.logicalWarehouseId,
      binLocation: 'A02-01-01',
      batchNo: params.batchNo,
      status: 'IN_STOCK',
      circulateCount: 1,
      inboundAt: ts,
    };
    state.inventory.snItems.unshift(item);
    state.inventory.snLedgers.unshift({
      id: nextEntityId(state, 'SNL'),
      snCode,
      baseMaterialCode: params.baseMaterialCode,
      fromStatus: 'NEW',
      toStatus: 'IN_STOCK',
      warehouseId: params.physicalWarehouseId,
      refDoc: params.refDoc,
      operator,
      note: `采购收货入库生成SN`,
      createdAt: ts,
    });
    generated.push(snCode);
  }

  return generated;
}

// ==================== FEFO 效期批次与 90 天临期预警 ====================

export function remainingDaysUntil(expiryDateIso: string, referenceIso?: string): number {
  const ref = referenceIso ? Date.parse(referenceIso) : Date.now();
  const exp = Date.parse(expiryDateIso);
  if (Number.isNaN(ref) || Number.isNaN(exp)) return 365;
  return Math.floor((exp - ref) / (24 * 60 * 60 * 1000));
}

export function refreshNearExpiryAlerts(
  state: OmsStoreState,
  referenceIso?: string,
): BatchInventoryItem[] {
  const ref = referenceIso ?? state.meta.seedInitializedAt ?? nowIso();
  const alerted: BatchInventoryItem[] = [];

  for (const batch of state.inventory.batches) {
    const mat = findMaterial(state, batch.baseMaterialCode);
    const threshold =
      mat?.warningThresholdDays ?? state.ops.settings.nearExpiryAutoDefectiveDays ?? 90;
    const rem = remainingDaysUntil(batch.expiryDate, ref);
    batch.nearExpiryAlert = batch.qty > 0 && rem <= threshold;
    if (batch.nearExpiryAlert) {
      alerted.push(batch);
    }
  }
  return alerted;
}

/** FEFO 最早效期批次优先扣减（自动跨相邻效期批次拆分） */
export function deductFefoBatches(
  state: OmsStoreState,
  params: {
    physicalWarehouseId: string;
    logicalWarehouseId: string;
    baseMaterialCode: string;
    qty: number;
    refDoc: DocumentRef;
    operator?: string;
    preferredBatchNo?: string;
  },
): { deductedBatches: Array<{ batchNo: string; qty: number }>; shortageQty: number } {
  const mat = findMaterial(state, params.baseMaterialCode);
  if (!mat || !mat.batchManaged) {
    return { deductedBatches: [], shortageQty: 0 };
  }

  const ts = nowIso();
  const operator = params.operator ?? 'WMS_CALLBACK';
  refreshNearExpiryAlerts(state, ts);

  // 严格排除已过期批次（remainingDaysUntil <= 0）
  const candidates = state.inventory.batches
    .filter(
      (b) =>
        b.physicalWarehouseId === params.physicalWarehouseId &&
        b.logicalWarehouseId === params.logicalWarehouseId &&
        b.baseMaterialCode === params.baseMaterialCode &&
        b.qty - b.allocatedQty - b.detainedQty > 0 &&
        remainingDaysUntil(b.expiryDate, ts) > 0,
    )
    .sort((a, b) => {
      if (params.preferredBatchNo) {
        if (a.batchNo === params.preferredBatchNo) return -1;
        if (b.batchNo === params.preferredBatchNo) return 1;
      }
      return a.expiryDate.localeCompare(b.expiryDate);
    });

  let remaining = params.qty;
  const deductedBatches: Array<{ batchNo: string; qty: number }> = [];

  for (const batch of candidates) {
    if (remaining <= 0) break;
    const avail = Math.max(0, batch.qty - batch.allocatedQty - batch.detainedQty);
    const take = Math.min(avail, remaining);
    if (take <= 0) continue;

    batch.qty -= take;
    remaining -= take;
    deductedBatches.push({ batchNo: batch.batchNo, qty: take });

    state.inventory.batchLedgers.unshift({
      id: nextEntityId(state, 'BLG'),
      batchNo: batch.batchNo,
      baseMaterialCode: batch.baseMaterialCode,
      warehouseId: params.physicalWarehouseId,
      eventType: 'SALE_OUTBOUND',
      deltaQty: -take,
      afterQty: batch.qty,
      refDoc: params.refDoc,
      operator,
      createdAt: ts,
    });
  }

  return { deductedBatches, shortageQty: remaining };
}

// ==================== 库存中心与仓间调拨 Action 处理器 ====================

type InventoryAction = Extract<
  OmsAction,
  | { type: 'INVENTORY_UPDATE_CHANNEL_RATIOS' }
  | { type: 'INVENTORY_RECALC_SHOP_MIRRORS' }
  | { type: 'INVENTORY_TOGGLE_SHOP_SYNC' }
  | { type: 'INVENTORY_UPDATE_SAFETY_STOCK' }
  | { type: 'INVENTORY_GOOD_TO_DEFECTIVE' }
  | { type: 'INVENTORY_MANUAL_FREEZE' }
  | { type: 'INVENTORY_RELEASE_FREEZE' }
  | { type: 'INVENTORY_STOCKTAKE_ADJUST' }
  | { type: 'INVENTORY_WMS_RECONCILE' }
  | { type: 'INVENTORY_RELEASE_STOCKOUT_ALERT' }
  | { type: 'TRANSFER_CREATE' }
  | { type: 'TRANSFER_SHIP_OUT' }
  | { type: 'TRANSFER_RECEIVE_IN' }
>;

export function handleInventoryAction(
  draft: OmsStoreState,
  action: InventoryAction,
): EngineOutcome {
  const ts = nowIso();

  switch (action.type) {
    case 'INVENTORY_UPDATE_CHANNEL_RATIOS': {
      const entries = Object.entries(action.ratios);
      if (entries.length === 0) {
        return {
          state: draft,
          result: failResult('EMPTY_RATIOS', '渠道分配比例不能为空'),
        };
      }

      // 强制 10000bp（100.00%）整数校验
      let sumBP = 0;
      for (const [shopId, bp] of entries) {
        if (!Number.isInteger(bp) || bp < 0 || bp > 10000) {
          return {
            state: draft,
            result: failResult(
              'INVALID_CHANNEL_RATIO_BP',
              `店铺 ${shopId} 的分配比例必须为 0~10000 的整数基点，当前值: ${bp}`,
            ),
          };
        }
        sumBP += bp;
      }
      if (sumBP !== 10000) {
        const diffPercent = (Math.abs(sumBP - 10000) / 100).toFixed(2);
        const dirText = sumBP > 10000 ? `超出 ${diffPercent}%` : `缺少 ${diffPercent}%`;
        return {
          state: draft,
          result: failResult(
            'CHANNEL_RATIO_NOT_10000_BP',
            `渠道分配比例合计必须严格等于 100.00%（10000bp），当前合计 ${(sumBP / 100).toFixed(2)}%（${dirText}）`,
            { data: { sumBP, diffBP: sumBP - 10000 } },
          ),
        };
      }

      const ratioDecimals: Record<string, number> = {};
      for (const [shopId, bp] of entries) {
        const decimal = Number((bp / 10000).toFixed(4));
        ratioDecimals[shopId] = decimal;
        const shop = findShop(draft, shopId);
        if (shop) {
          shop.channelRatio = decimal;
        }
      }

      const syncRule = draft.strategies.find((r) => r.category === 'INVENTORY_SYNC');
      if (syncRule) {
        const prevAction = (syncRule.action ?? {}) as Record<string, unknown>;
        syncRule.action = {
          ...prevAction,
          channelRatios: {
            ...((prevAction.channelRatios as Record<string, number>) ?? {}),
            ...ratioDecimals,
          },
        };
        syncRule.version += 1;
        syncRule.updatedAt = ts;
      }

      const refreshed = recalcShopInventoryMirrors(draft, undefined, ts);
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_UPDATE_CHANNEL_RATIOS',
        operator: action.operator ?? '库存专员',
        summary: `更新渠道库存分配比例（合计100.00%），即时重算 ${refreshed} 条店铺镜像`,
        afterSnapshot: action.ratios,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'CHANNEL_RATIOS_UPDATED',
          `渠道分配比例已保存（100.00%校验通过），并同步重算 ${refreshed} 条店铺可售镜像`,
          { sideEffects: [`已更新 ${entries.length} 个店铺渠道比例`, `重算 ${refreshed} 条店铺同步镜像`] },
        ),
      };
    }

    case 'INVENTORY_RECALC_SHOP_MIRRORS': {
      const updated = recalcShopInventoryMirrors(draft, action.shopId, ts);
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_RECALC_SHOP_MIRRORS',
        operator: action.operator ?? '库存专员',
        summary: `手动触发店铺可售库存镜像重算，刷新 ${updated} 条记录`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult('SHOP_MIRRORS_RECALCULATED', `已实时重算并同步 ${updated} 条店铺库存镜像`, {
          data: { updated },
        }),
      };
    }

    case 'INVENTORY_TOGGLE_SHOP_SYNC': {
      const mirror = draft.inventory.shopMirrors.find((m) => m.id === action.mirrorId);
      if (!mirror) {
        return {
          state: draft,
          result: failResult('MIRROR_NOT_FOUND', `未找到店铺镜像记录 ${action.mirrorId}`),
        };
      }
      mirror.autoSyncEnabled = action.enabled;
      if (action.enabled) {
        recalcShopInventoryMirrors(draft, mirror.shopId, ts);
      }
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_TOGGLE_SHOP_SYNC',
        operator: action.operator ?? '库存专员',
        summary: `${action.enabled ? '开启' : '暂停'} 店铺 ${mirror.shopId} SKU ${mirror.salesProductSkuCode} 库存自动同步`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult(
          'SHOP_SYNC_TOGGLED',
          `已${action.enabled ? '开启' : '关闭'} ${mirror.salesProductSkuCode} 的库存自动同步`,
        ),
      };
    }

    case 'INVENTORY_UPDATE_SAFETY_STOCK': {
      const row = draft.inventory.logicalInventories.find(
        (li) => li.id === action.logicalInventoryId,
      );
      if (!row) {
        return {
          state: draft,
          result: failResult('LOGICAL_INV_NOT_FOUND', `未找到逻辑仓库存记录 ${action.logicalInventoryId}`),
        };
      }
      if (!Number.isInteger(action.safetyStockQty) || action.safetyStockQty < 0) {
        return {
          state: draft,
          result: failResult('INVALID_SAFETY_STOCK', '安全库存必须为非负整数'),
        };
      }
      const beforeQty = row.safetyStockQty;
      row.safetyStockQty = action.safetyStockQty;
      row.updatedAt = ts;
      const refreshed = recalcShopInventoryMirrors(draft, undefined, ts);
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_UPDATE_SAFETY_STOCK',
        operator: action.operator ?? '库存专员',
        summary: `调整 ${row.logicalWarehouseId}/${row.baseMaterialCode} 安全库存：${beforeQty} → ${action.safetyStockQty}`,
        createdAt: ts,
      });
      return {
        state: draft,
        result: okResult(
          'SAFETY_STOCK_UPDATED',
          `已将 ${row.baseMaterialCode} 安全库存调整为 ${action.safetyStockQty}，并重算 ${refreshed} 条店铺镜像`,
          { sideEffects: [`安全库存 ${beforeQty} → ${action.safetyStockQty}`, `重算 ${refreshed} 条店铺镜像`] },
        ),
      };
    }

    case 'INVENTORY_GOOD_TO_DEFECTIVE': {
      const goodLw = findGoodLogicalWarehouse(draft, action.physicalWarehouseId);
      const defectLw = findDefectiveLogicalWarehouse(draft, action.physicalWarehouseId);
      if (!goodLw || !defectLw) {
        return {
          state: draft,
          result: failResult(
            'WAREHOUSE_PAIR_NOT_FOUND',
            `实体仓 ${action.physicalWarehouseId} 缺少正品或残次逻辑仓`,
          ),
        };
      }

      const docId = nextEntityId(draft, 'SD');
      const docNo = nextSequenceNo(draft, 'SD', ts);
      const refDoc: DocumentRef = {
        docType: 'STOCK_DOC',
        docId,
        docNo,
        label: '正转次调整单',
        statusText: 'COMPLETED',
      };

      const invRes = applyInventoryEvent(draft, {
        eventType: 'GOOD_TO_DEFECTIVE',
        logicalWarehouseId: goodLw.id,
        targetLogicalWarehouseId: defectLw.id,
        baseMaterialCode: action.baseMaterialCode,
        qty: action.qty,
        refDoc,
        operator: action.operator ?? '仓库主管',
        remark: action.reason ?? '临期/破损正转次',
      });
      if (!invRes.ok) {
        return { state: draft, result: failResult(invRes.code, invRes.message) };
      }

      // 联动批次扣减
      if (action.batchNo) {
        const batch = draft.inventory.batches.find(
          (b) =>
            b.batchNo === action.batchNo &&
            b.physicalWarehouseId === goodLw.physicalWarehouseId &&
            b.baseMaterialCode === action.baseMaterialCode,
        );
        if (batch) {
          const take = Math.min(batch.qty, action.qty);
          batch.qty -= take;
          draft.inventory.batchLedgers.unshift({
            id: nextEntityId(draft, 'BLG'),
            batchNo: batch.batchNo,
            baseMaterialCode: batch.baseMaterialCode,
            warehouseId: goodLw.physicalWarehouseId,
            eventType: 'GOOD_TO_DEFECTIVE',
            deltaQty: -take,
            afterQty: batch.qty,
            refDoc,
            operator: action.operator ?? '仓库主管',
            createdAt: ts,
          });
        }
      }

      // 联动 SN 状态跃迁至 DEFECTIVE
      if (action.snCodes && action.snCodes.length > 0) {
        for (const snCode of action.snCodes) {
          const sn = draft.inventory.snItems.find((s) => s.snCode === snCode);
          if (sn && sn.status === 'IN_STOCK') {
            sn.status = 'DEFECTIVE';
            sn.logicalWarehouseId = defectLw.id;
            draft.inventory.snLedgers.unshift({
              id: nextEntityId(draft, 'SNL'),
              snCode: sn.snCode,
              baseMaterialCode: sn.baseMaterialCode,
              fromStatus: 'IN_STOCK',
              toStatus: 'DEFECTIVE',
              warehouseId: goodLw.physicalWarehouseId,
              refDoc,
              operator: action.operator ?? '仓库主管',
              note: action.reason ?? '正转次报残',
              createdAt: ts,
            });
          }
        }
      }

      const stockDoc: StockDocument = {
        id: docId,
        docNo,
        docType: 'GOOD_TO_DEFECTIVE',
        fromLogicalWarehouseId: goodLw.id,
        toLogicalWarehouseId: defectLw.id,
        physicalWarehouseId: goodLw.physicalWarehouseId,
        reasonCode: 'GOOD_TO_DEFECTIVE',
        reasonText: action.reason ?? '正转次报残',
        lines: [
          {
            baseMaterialCode: action.baseMaterialCode,
            qty: action.qty,
            batchNo: action.batchNo,
            snCodes: action.snCodes,
          },
        ],
        status: 'COMPLETED',
        operator: action.operator ?? '仓库主管',
        createdAt: ts,
        completedAt: ts,
      };
      draft.inventory.stockDocuments.unshift(stockDoc);

      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_GOOD_TO_DEFECTIVE',
        operator: action.operator ?? '仓库主管',
        refDoc,
        summary: `实体仓 ${goodLw.physicalWarehouseId} 物料 ${action.baseMaterialCode} 正转次 ${action.qty} 件（实体总量守恒不变）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult(
          'GOOD_TO_DEFECTIVE_DONE',
          `已完成正转次 ${action.qty} 件（单号 ${docNo}），正品可用减少且实体仓总量净增 0`,
          {
            primaryDoc: refDoc,
            sideEffects: [
              `正品仓 ${goodLw.code} 实物/可用 -${action.qty}`,
              `残次仓 ${defectLw.code} 实物 +${action.qty}`,
              '实体仓总量守恒净变动 0，店铺镜像已同步下调',
            ],
          },
        ),
      };
    }

    case 'INVENTORY_MANUAL_FREEZE': {
      const lw = findLogicalWarehouse(draft, action.logicalWarehouseId);
      if (!lw) {
        return {
          state: draft,
          result: failResult('LOGICAL_WAREHOUSE_NOT_FOUND', `未找到逻辑仓 ${action.logicalWarehouseId}`),
        };
      }
      // 若指定批次扣留，先校验该批次剩余可扣留量，避免逻辑仓冻结而批次仍被 FEFO 分配
      let targetBatch = undefined as (typeof draft.inventory.batches)[number] | undefined;
      if (action.batchId) {
        targetBatch = draft.inventory.batches.find((b) => b.id === action.batchId);
        if (!targetBatch) {
          return {
            state: draft,
            result: failResult('BATCH_NOT_FOUND', `未找到批次 ${action.batchId}`),
          };
        }
        const batchFreeQty = Math.max(
          0,
          targetBatch.qty - targetBatch.allocatedQty - targetBatch.detainedQty,
        );
        if (action.qty > batchFreeQty) {
          return {
            state: draft,
            result: failResult(
              'BATCH_DETAIN_EXCEEDS_FREE_QTY',
              `批次 ${targetBatch.batchNo} 当前可扣留余量仅 ${batchFreeQty} 件，无法扣留 ${action.qty} 件`,
            ),
          };
        }
      }
      const docId = nextEntityId(draft, 'SD');
      const docNo = nextSequenceNo(draft, 'SD', ts);
      const refDoc: DocumentRef = {
        docType: 'STOCK_DOC',
        docId,
        docNo,
        label: targetBatch ? '批次质量扣留单' : '库存冻结/活动锁库单',
        statusText: 'COMPLETED',
      };

      const invRes = applyInventoryEvent(draft, {
        eventType: 'MANUAL_FREEZE',
        logicalWarehouseId: lw.id,
        baseMaterialCode: action.baseMaterialCode,
        qty: action.qty,
        refDoc,
        operator: action.operator ?? '运营专员',
        remark: action.campaignName ?? '人工库存预占冻结',
      });
      if (!invRes.ok) {
        return { state: draft, result: failResult(invRes.code, invRes.message) };
      }

      if (targetBatch) {
        targetBatch.detainedQty += action.qty;
      }

      const stockDoc: StockDocument = {
        id: docId,
        docNo,
        docType: targetBatch ? 'BATCH_DETAIN' : 'MANUAL_RESERVE',
        fromLogicalWarehouseId: lw.id,
        physicalWarehouseId: lw.physicalWarehouseId,
        reasonText: action.campaignName ?? (targetBatch ? `批次 ${targetBatch.batchNo} 质量扣留` : '人工库存预占'),
        expireAt: action.expireAt,
        lines: [
          {
            baseMaterialCode: action.baseMaterialCode,
            batchNo: targetBatch?.batchNo ?? action.batchNo,
            qty: action.qty,
          },
        ],
        status: 'COMPLETED',
        operator: action.operator ?? '运营专员',
        createdAt: ts,
        completedAt: ts,
      };
      draft.inventory.stockDocuments.unshift(stockDoc);

      if (action.campaignName && action.shopId) {
        const pool: ActivityStockPool = {
          id: nextEntityId(draft, 'POOL'),
          campaignName: action.campaignName,
          shopId: action.shopId,
          logicalWarehouseId: lw.id,
          baseMaterialCode: action.baseMaterialCode,
          lockedQty: action.qty,
          consumedQty: 0,
          startAt: ts,
          endAt: action.expireAt ?? new Date(Date.now() + 7 * 86400_000).toISOString(),
          status: 'ACTIVE',
        };
        draft.inventory.activityPools.unshift(pool);
        recalcShopInventoryMirrors(draft, action.shopId, ts);
      }

      appendAuditLog(draft, {
        module: 'inventory',
        action: 'INVENTORY_MANUAL_FREEZE',
        operator: action.operator ?? '运营专员',
        refDoc,
        summary: `冻结 ${lw.code} 物料 ${action.baseMaterialCode} 共 ${action.qty} 件`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('MANUAL_FREEZE_DONE', `已冻结库存 ${action.qty} 件（单号 ${docNo}）`, {
          primaryDoc: refDoc,
          sideEffects: [`冻结库存 +${action.qty}，可用库存 -${action.qty}`],
        }),
      };
    }

    case 'INVENTORY_RELEASE_FREEZE': {
      if (action.poolId) {
        const pool = draft.inventory.activityPools.find((p) => p.id === action.poolId);
        if (!pool) {
          return { state: draft, result: failResult('POOL_NOT_FOUND', `未找到活动锁库池 ${action.poolId}`) };
        }
        if (pool.status === 'RELEASED') {
          return { state: draft, result: failResult('POOL_ALREADY_RELEASED', '该活动锁库池已释放') };
        }
        const releaseQty = Math.max(0, pool.lockedQty - pool.consumedQty);
        pool.status = 'RELEASED';
        if (releaseQty > 0) {
          applyInventoryEvent(draft, {
            eventType: 'FREEZE_RELEASE',
            logicalWarehouseId: pool.logicalWarehouseId,
            baseMaterialCode: pool.baseMaterialCode,
            qty: releaseQty,
            refDoc: {
              docType: 'STOCK_DOC',
              docId: pool.id,
              docNo: pool.id,
              label: '活动锁库释放',
            },
            operator: action.operator ?? '运营专员',
            remark: `释放活动池 ${pool.campaignName} 剩余锁库`,
          });
        } else {
          recalcShopInventoryMirrors(draft, pool.shopId, ts);
        }
        return {
          state: draft,
          result: okResult('POOL_RELEASED', `已释放活动锁库池 ${pool.campaignName} 剩余 ${releaseQty} 件库存`),
        };
      }

      if (action.stockDocId) {
        const doc = draft.inventory.stockDocuments.find((d) => d.id === action.stockDocId);
        if (!doc || !doc.fromLogicalWarehouseId) {
          return { state: draft, result: failResult('STOCK_DOC_NOT_FOUND', '未找到可释放的预占单') };
        }
        if (doc.status === 'CANCELLED') {
          return { state: draft, result: failResult('ALREADY_RELEASED', '该冻结单已释放') };
        }
        for (const line of doc.lines) {
          applyInventoryEvent(draft, {
            eventType: 'FREEZE_RELEASE',
            logicalWarehouseId: doc.fromLogicalWarehouseId,
            baseMaterialCode: line.baseMaterialCode,
            qty: line.qty,
            refDoc: {
              docType: 'STOCK_DOC',
              docId: doc.id,
              docNo: doc.docNo,
              label: '释放预占单',
            },
            operator: action.operator ?? '运营专员',
            remark: '人工提前释放预占',
          });
          if (doc.docType === 'BATCH_DETAIN' && line.batchNo) {
            const batch = draft.inventory.batches.find(
              (b) =>
                b.batchNo === line.batchNo &&
                b.logicalWarehouseId === doc.fromLogicalWarehouseId &&
                b.baseMaterialCode === line.baseMaterialCode,
            );
            if (batch) {
              batch.detainedQty = Math.max(0, batch.detainedQty - line.qty);
            }
          }
        }
        doc.status = 'CANCELLED';
        return {
          state: draft,
          result: okResult('STOCK_DOC_RELEASED', `已提前释放预占单 ${doc.docNo}`),
        };
      }

      return { state: draft, result: failResult('MISSING_TARGET', '请指定要释放的活动池或预占单') };
    }

    case 'INVENTORY_STOCKTAKE_ADJUST': {
      const lw = findLogicalWarehouse(draft, action.logicalWarehouseId);
      if (!lw) {
        return {
          state: draft,
          result: failResult('LOGICAL_WAREHOUSE_NOT_FOUND', `未找到逻辑仓 ${action.logicalWarehouseId}`),
        };
      }
      // 防重复过账：检查来源草稿单或对账记录是否已完成过账
      const linkedDraft = action.draftStockDocId
        ? draft.inventory.stockDocuments.find((d) => d.id === action.draftStockDocId)
        : undefined;
      if (linkedDraft && linkedDraft.status !== 'DRAFT') {
        return {
          state: draft,
          result: failResult('DRAFT_ALREADY_POSTED', `调整草稿单 ${linkedDraft.docNo} 已审核过账，禁止重复过账`),
        };
      }
      const linkedReconcile = action.reconcileRecordId
        ? draft.inventory.wmsReconcileRecords.find((r) => r.id === action.reconcileRecordId)
        : linkedDraft
          ? draft.inventory.wmsReconcileRecords.find((r) => r.adjustDocId === linkedDraft.id)
          : undefined;
      if (linkedReconcile && linkedReconcile.status !== 'DIFF_PENDING') {
        return {
          state: draft,
          result: failResult(
            'RECONCILE_ALREADY_ADJUSTED',
            `WMS对账记录 ${linkedReconcile.reconcileNo} 已平账过账，禁止从其他入口重复过账`,
          ),
        };
      }

      const currentRow = ensureLogicalInventoryRow(draft, lw.id, action.baseMaterialCode);
      const beforeQty = currentRow?.onHandQty ?? 0;
      const docId = linkedDraft ? linkedDraft.id : nextEntityId(draft, 'SD');
      const docNo = linkedDraft ? linkedDraft.docNo : nextSequenceNo(draft, 'SD', ts);
      const refDoc: DocumentRef = {
        docType: 'STOCK_DOC',
        docId,
        docNo,
        label: '库存盘点调整单',
        statusText: 'COMPLETED',
      };

      const invRes = applyInventoryEvent(draft, {
        eventType: 'STOCKTAKE_ADJUST',
        logicalWarehouseId: lw.id,
        baseMaterialCode: action.baseMaterialCode,
        qty: Math.abs(action.countedQty - beforeQty),
        countedQty: action.countedQty,
        refDoc,
        operator: action.operator ?? '仓库盘点员',
        remark: action.reason ?? '实盘差异调整',
      });
      if (!invRes.ok) {
        return { state: draft, result: failResult(invRes.code, invRes.message) };
      }

      if (linkedDraft) {
        linkedDraft.status = 'COMPLETED';
        linkedDraft.completedAt = ts;
        linkedDraft.lines = [
          {
            baseMaterialCode: action.baseMaterialCode,
            qty: action.countedQty - beforeQty,
            systemQty: beforeQty,
            countedQty: action.countedQty,
          },
        ];
      } else {
        draft.inventory.stockDocuments.unshift({
          id: docId,
          docNo,
          docType: 'STOCKTAKE',
          fromLogicalWarehouseId: lw.id,
          physicalWarehouseId: lw.physicalWarehouseId,
          reasonText: action.reason ?? '实盘差异调整',
          lines: [
            {
              baseMaterialCode: action.baseMaterialCode,
              qty: action.countedQty - beforeQty,
              systemQty: beforeQty,
              countedQty: action.countedQty,
            },
          ],
          status: 'COMPLETED',
          operator: action.operator ?? '仓库盘点员',
          createdAt: ts,
          completedAt: ts,
        });
      }

      // 同步回写关联的 WMS 对账记录及可能并存的对账草稿状态，确保跨页刷新永不重复过账
      if (linkedReconcile) {
        const oldDraftId = linkedReconcile.adjustDocId;
        linkedReconcile.status = 'ADJUSTED';
        linkedReconcile.adjustDocId = docId;
        if (oldDraftId && oldDraftId !== docId) {
          const orphanDraft = draft.inventory.stockDocuments.find(
            (d) => d.id === oldDraftId && d.status === 'DRAFT',
          );
          if (orphanDraft) {
            orphanDraft.status = 'COMPLETED';
            orphanDraft.completedAt = ts;
          }
        }
      }

      return {
        state: draft,
        result: okResult(
          'STOCKTAKE_ADJUSTED',
          `盘点调整完成（${docNo}）：${action.baseMaterialCode} 实物 ${beforeQty} → ${action.countedQty}`,
          { primaryDoc: refDoc },
        ),
      };
    }

    case 'INVENTORY_WMS_RECONCILE': {
      const pw = findPhysicalWarehouse(draft, action.physicalWarehouseId);
      if (!pw) {
        return {
          state: draft,
          result: failResult('WAREHOUSE_NOT_FOUND', `未找到实体仓 ${action.physicalWarehouseId}`),
        };
      }

      const summaries = computePhysicalInventorySummaries(draft).filter(
        (s) => s.physicalWarehouseId === pw.id,
      );
      const today = ts.slice(0, 10);
      let diffCount = 0;
      const createdRecords: WmsStockReconcileRecord[] = [];

      summaries.forEach((summary, idx) => {
        // 模拟 WMS 实盘数：首条有货物料产生 -1 差异用于演练差异调整单生成，其余严格平账
        const hasMockDiff = idx === 0 && summary.goodOnHandQty >= 20;
        const diffQty = hasMockDiff ? -1 : 0;
        const wmsOnHandQty = summary.onHandQty + diffQty;
        const recId = nextEntityId(draft, 'WRC');
        const reconcileNo = nextSequenceNo(draft, 'WRC', ts);
        let adjustDocId: string | undefined;

        if (diffQty !== 0) {
          diffCount += 1;
          const goodLw = findGoodLogicalWarehouse(draft, pw.id);
          const docId = nextEntityId(draft, 'SD');
          const docNo = nextSequenceNo(draft, 'SD', ts);
          adjustDocId = docId;
          draft.inventory.stockDocuments.unshift({
            id: docId,
            docNo,
            docType: 'STOCKTAKE',
            fromLogicalWarehouseId: goodLw?.id,
            physicalWarehouseId: pw.id,
            reasonCode: 'WMS_RECONCILE_DIFF',
            reasonText: `WMS日终对账差异(${diffQty})待审调整单`,
            lines: [
              {
                baseMaterialCode: summary.baseMaterialCode,
                qty: diffQty,
                // 与目标正品逻辑仓口径严格一致（禁止把实体仓总账写入正品仓草稿）
                systemQty: summary.goodOnHandQty,
                countedQty: Math.max(0, summary.goodOnHandQty + diffQty),
              },
            ],
            status: 'DRAFT',
            operator: action.operator ?? 'WMS对账任务',
            createdAt: ts,
          });
          appendAlert(draft, {
            alertType: 'ALERT_WMS_RECONCILE_DIFF',
            severity: 'MEDIUM',
            title: `WMS日终库存对账差异：${pw.name}`,
            detail: `物料 ${summary.baseMaterialCode} OMS账面(${summary.onHandQty}) 与 WMS实盘(${wmsOnHandQty}) 存在差异 ${diffQty}，已自动生成待审调整单 ${docNo}`,
            refDoc: {
              docType: 'STOCK_DOC',
              docId,
              docNo,
              label: '对账差异调整单',
            },
            createdAt: ts,
          });
        }

        const record: WmsStockReconcileRecord = {
          id: recId,
          reconcileNo,
          reconcileDate: today,
          physicalWarehouseId: pw.id,
          baseMaterialCode: summary.baseMaterialCode,
          omsOnHandQty: summary.onHandQty,
          wmsOnHandQty,
          diffQty,
          status: diffQty === 0 ? 'MATCHED' : 'DIFF_PENDING',
          adjustDocId,
          createdAt: ts,
        };
        draft.inventory.wmsReconcileRecords.unshift(record);
        createdRecords.push(record);
      });

      return {
        state: draft,
        result: okResult(
          'WMS_RECONCILE_COMPLETED',
          `已完成 ${pw.name} WMS库存对账（共核对 ${createdRecords.length} 个SKU，发现 ${diffCount} 处差异并生成调整单）`,
          { data: { total: createdRecords.length, diffCount } },
        ),
      };
    }

    case 'INVENTORY_RELEASE_STOCKOUT_ALERT': {
      const alert = draft.inventory.stockoutAlerts.find((a) => a.id === action.alertId);
      if (!alert) {
        return { state: draft, result: failResult('STOCKOUT_ALERT_NOT_FOUND', '未找到报缺记录') };
      }
      alert.status = 'RELEASED';
      return {
        state: draft,
        result: okResult('STOCKOUT_ALERT_RELEASED', `已释放物料 ${alert.baseMaterialCode} 的实物报缺记录`),
      };
    }

    case 'TRANSFER_CREATE': {
      const fromPw = findPhysicalWarehouse(draft, action.fromWarehouseId);
      const toPw = findPhysicalWarehouse(draft, action.toWarehouseId);
      if (!fromPw || !toPw) {
        return { state: draft, result: failResult('WAREHOUSE_NOT_FOUND', '调出仓或调入仓不存在') };
      }
      if (fromPw.id === toPw.id) {
        return { state: draft, result: failResult('SAME_WAREHOUSE', '调出仓与调入仓不能相同') };
      }
      const fromGoodLw = findGoodLogicalWarehouse(draft, fromPw.id);
      if (!fromGoodLw) {
        return { state: draft, result: failResult('GOOD_LW_NOT_FOUND', `调出仓 ${fromPw.name} 缺少正品逻辑仓`) };
      }
      if (action.lines.length === 0) {
        return { state: draft, result: failResult('EMPTY_TRANSFER_LINES', '调拨明细不能为空') };
      }

      const transferId = nextEntityId(draft, 'TR');
      const transferNo = nextSequenceNo(draft, 'TR', ts);
      const refDoc: DocumentRef = {
        docType: 'TRANSFER_ORDER',
        docId: transferId,
        docNo: transferNo,
        label: '仓间调拨单',
        statusText: 'APPROVED',
      };

      // 预占调出仓正品库存
      for (const line of action.lines) {
        const res = applyInventoryEvent(draft, {
          eventType: 'ORDER_RESERVE',
          logicalWarehouseId: fromGoodLw.id,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.qty,
          refDoc,
          operator: action.operator ?? '调拨计划员',
          remark: `调拨单 ${transferNo} 锁定调出库存`,
        });
        if (!res.ok) {
          return { state: draft, result: failResult(res.code, res.message) };
        }
      }

      const tr: TransferOrder = {
        id: transferId,
        transferNo,
        source: 'MANUAL',
        fromWarehouseId: fromPw.id,
        toWarehouseId: toPw.id,
        lines: action.lines.map((l) => ({
          baseMaterialCode: l.baseMaterialCode,
          plannedQty: l.qty,
          shippedQty: 0,
          receivedQty: 0,
          batchNo: l.batchNo,
        })),
        status: 'APPROVED',
        operator: action.operator ?? '调拨计划员',
        createdAt: ts,
      };
      draft.allocation.transferOrders.unshift(tr);

      appendAuditLog(draft, {
        module: 'inventory',
        action: 'TRANSFER_CREATE',
        operator: action.operator ?? '调拨计划员',
        refDoc,
        summary: `创建仓间调拨单 ${transferNo}（${fromPw.name} → ${toPw.name}）并预占调出库存`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('TRANSFER_CREATED', `调拨单 ${transferNo} 已创建并锁定调出仓预占库存`, {
          primaryDoc: refDoc,
          data: tr,
        }),
      };
    }

    case 'TRANSFER_SHIP_OUT': {
      const tr = draft.allocation.transferOrders.find(
        (t) => t.id === action.transferId || t.transferNo === action.transferId,
      );
      if (!tr) {
        return { state: draft, result: failResult('TRANSFER_NOT_FOUND', '未找到调拨单') };
      }
      if (tr.status !== 'CREATED' && tr.status !== 'APPROVED') {
        return {
          state: draft,
          result: failResult('INVALID_TRANSFER_STATE', `调拨单 ${tr.transferNo} 当前状态(${tr.status})不可执行调拨出库`),
        };
      }
      const fromGoodLw = findGoodLogicalWarehouse(draft, tr.fromWarehouseId);
      const toGoodLw = findGoodLogicalWarehouse(draft, tr.toWarehouseId);
      if (!fromGoodLw || !toGoodLw) {
        return { state: draft, result: failResult('GOOD_LW_NOT_FOUND', '调出或调入仓缺少正品逻辑仓') };
      }

      const refDoc: DocumentRef = {
        docType: 'TRANSFER_ORDER',
        docId: tr.id,
        docNo: tr.transferNo,
        label: '仓间调拨单',
        statusText: 'OUTBOUND_IN_TRANSIT',
      };

      for (const line of tr.lines) {
        const res = applyInventoryEvent(draft, {
          eventType: 'TRANSFER_OUT',
          logicalWarehouseId: fromGoodLw.id,
          targetLogicalWarehouseId: toGoodLw.id,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.plannedQty,
          refDoc,
          operator: action.operator ?? 'WMS出库回传',
        });
        if (!res.ok) {
          return { state: draft, result: failResult(res.code, res.message) };
        }
        const mat = findMaterial(draft, line.baseMaterialCode);
        const fefo = deductFefoBatches(draft, {
          physicalWarehouseId: tr.fromWarehouseId,
          logicalWarehouseId: fromGoodLw.id,
          baseMaterialCode: line.baseMaterialCode,
          qty: line.plannedQty,
          refDoc,
          operator: action.operator,
          preferredBatchNo: line.batchNo,
        });
        if (mat?.batchManaged && fefo.shortageQty > 0) {
          return {
            state: draft,
            result: failResult(
              'TRANSFER_BATCH_SHORTAGE',
              `物料 ${line.baseMaterialCode} 在源仓可发批次余额不足，缺口 ${fefo.shortageQty} 件，已拦截出库以防总账与批次账撕裂`,
            ),
          };
        }
        if (fefo.deductedBatches.length > 0) {
          line.deductedBatches = fefo.deductedBatches;
          line.batchNo = fefo.deductedBatches[0].batchNo;
        }
        // 调拨出库同步迁移 SN 唯一码（标记为 ALLOCATED 在途占用，收货入库后落至目标仓 IN_STOCK）
        if (mat?.snManaged) {
          const movableSns = draft.inventory.snItems
            .filter(
              (s) =>
                s.baseMaterialCode === line.baseMaterialCode &&
                s.physicalWarehouseId === tr.fromWarehouseId &&
                (!s.logicalWarehouseId || s.logicalWarehouseId === fromGoodLw.id) &&
                s.status === 'IN_STOCK',
            )
            .slice(0, line.plannedQty);
          line.transferredSns = movableSns.map((s) => s.snCode);
          for (const sn of movableSns) {
            const prev = sn.status;
            sn.status = 'ALLOCATED';
            draft.inventory.snLedgers.unshift({
              id: nextEntityId(draft, 'SNL'),
              snCode: sn.snCode,
              baseMaterialCode: sn.baseMaterialCode,
              fromStatus: prev,
              toStatus: 'ALLOCATED',
              warehouseId: tr.fromWarehouseId,
              refDoc,
              operator: action.operator ?? 'WMS出库回传',
              note: `随调拨单 ${tr.transferNo} 出库在途（发往 ${tr.toWarehouseId}）`,
              createdAt: ts,
            });
          }
        }
        line.shippedQty = line.plannedQty;
      }

      tr.status = 'OUTBOUND_IN_TRANSIT';
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'TRANSFER_SHIP_OUT',
        operator: action.operator ?? 'WMS出库回传',
        refDoc,
        summary: `调拨单 ${tr.transferNo} 已出库在途（调出仓扣实物/预占，调入仓增在途）`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('TRANSFER_SHIPPED', `调拨单 ${tr.transferNo} 已出库并记入调入仓在途库存`, {
          primaryDoc: refDoc,
        }),
      };
    }

    case 'TRANSFER_RECEIVE_IN': {
      const tr = draft.allocation.transferOrders.find(
        (t) => t.id === action.transferId || t.transferNo === action.transferId,
      );
      if (!tr) {
        return { state: draft, result: failResult('TRANSFER_NOT_FOUND', '未找到调拨单') };
      }
      if (tr.status !== 'OUTBOUND_IN_TRANSIT') {
        return {
          state: draft,
          result: failResult('INVALID_TRANSFER_STATE', `调拨单 ${tr.transferNo} 尚未出库在途，无法确认调拨入库`),
        };
      }
      const toGoodLw = findGoodLogicalWarehouse(draft, tr.toWarehouseId);
      if (!toGoodLw) {
        return { state: draft, result: failResult('GOOD_LW_NOT_FOUND', '调入仓缺少正品逻辑仓') };
      }

      const refDoc: DocumentRef = {
        docType: 'TRANSFER_ORDER',
        docId: tr.id,
        docNo: tr.transferNo,
        label: '仓间调拨单',
        statusText: 'INBOUND_COMPLETED',
      };

      for (const line of tr.lines) {
        const receiveQty = line.shippedQty > 0 ? line.shippedQty : line.plannedQty;
        const res = applyInventoryEvent(draft, {
          eventType: 'TRANSFER_IN',
          logicalWarehouseId: toGoodLw.id,
          baseMaterialCode: line.baseMaterialCode,
          qty: receiveQty,
          refDoc,
          operator: action.operator ?? '调入仓收货员',
        });
        if (!res.ok) {
          return { state: draft, result: failResult(res.code, res.message) };
        }
        line.receivedQty = receiveQty;

        // 若含多批次扣减明细，按原始各批精确入库；否则退回单批次字段
        const batchesToReceive =
          line.deductedBatches && line.deductedBatches.length > 0
            ? line.deductedBatches
            : line.batchNo
              ? [{ batchNo: line.batchNo, qty: receiveQty }]
              : [];

        for (const bItem of batchesToReceive) {
          const existingToBatch = draft.inventory.batches.find(
            (b) =>
              b.batchNo === bItem.batchNo &&
              b.physicalWarehouseId === tr.toWarehouseId &&
              b.logicalWarehouseId === toGoodLw.id &&
              b.baseMaterialCode === line.baseMaterialCode,
          );
          if (existingToBatch) {
            existingToBatch.qty += bItem.qty;
          } else {
            const sourceBatch = draft.inventory.batches.find(
              (b) => b.batchNo === bItem.batchNo && b.baseMaterialCode === line.baseMaterialCode,
            );
            draft.inventory.batches.push({
              id: nextEntityId(draft, 'BAT'),
              batchNo: bItem.batchNo,
              baseMaterialCode: line.baseMaterialCode,
              physicalWarehouseId: tr.toWarehouseId,
              logicalWarehouseId: toGoodLw.id,
              binLocation: 'S01-01-01',
              manufacturedAt: sourceBatch?.manufacturedAt ?? ts.slice(0, 10),
              expiryDate:
                sourceBatch?.expiryDate ??
                new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
              qty: bItem.qty,
              allocatedQty: 0,
              detainedQty: 0,
              nearExpiryAlert: false,
            });
          }
          draft.inventory.batchLedgers.unshift({
            id: nextEntityId(draft, 'BLG'),
            batchNo: bItem.batchNo,
            baseMaterialCode: line.baseMaterialCode,
            warehouseId: tr.toWarehouseId,
            eventType: 'TRANSFER_IN',
            deltaQty: bItem.qty,
            afterQty:
              draft.inventory.batches.find(
                (b) =>
                  b.batchNo === bItem.batchNo &&
                  b.physicalWarehouseId === tr.toWarehouseId &&
                  b.logicalWarehouseId === toGoodLw.id &&
                  b.baseMaterialCode === line.baseMaterialCode,
              )?.qty ?? bItem.qty,
            refDoc,
            operator: action.operator ?? '调入仓收货员',
            createdAt: ts,
          });
        }

        // 同步迁移 SN 唯一码归属仓至调入仓并恢复 IN_STOCK
        if (line.transferredSns && line.transferredSns.length > 0) {
          for (const snCode of line.transferredSns) {
            const snObj = draft.inventory.snItems.find((s) => s.snCode === snCode);
            if (!snObj) continue;
            const prev = snObj.status;
            snObj.status = 'IN_STOCK';
            snObj.physicalWarehouseId = tr.toWarehouseId;
            snObj.logicalWarehouseId = toGoodLw.id;
            draft.inventory.snLedgers.unshift({
              id: nextEntityId(draft, 'SNL'),
              snCode: snObj.snCode,
              baseMaterialCode: snObj.baseMaterialCode,
              fromStatus: prev,
              toStatus: 'IN_STOCK',
              warehouseId: tr.toWarehouseId,
              refDoc,
              operator: action.operator ?? '调入仓收货员',
              note: `调拨单 ${tr.transferNo} 收货入库，SN迁移至 ${tr.toWarehouseId}/${toGoodLw.id}`,
              createdAt: ts,
            });
          }
        }
      }

      tr.status = 'INBOUND_COMPLETED';
      tr.completedAt = ts;

      if (tr.vehiclePlanId) {
        const vPlan = draft.allocation.vehiclePlans.find((v) => v.id === tr.vehiclePlanId);
        if (vPlan) vPlan.status = 'COMPLETED';
      }

      refreshNearExpiryAlerts(draft, ts);
      appendAuditLog(draft, {
        module: 'inventory',
        action: 'TRANSFER_RECEIVE_IN',
        operator: action.operator ?? '调入仓收货员',
        refDoc,
        summary: `调拨单 ${tr.transferNo} 已确认入库，调入仓可用库存与店铺镜像已同步上调`,
        createdAt: ts,
      });

      return {
        state: draft,
        result: okResult('TRANSFER_RECEIVED', `调拨单 ${tr.transferNo} 调拨入库完成，调入仓可用库存已实时增加`, {
          primaryDoc: refDoc,
        }),
      };
    }
  }
}
