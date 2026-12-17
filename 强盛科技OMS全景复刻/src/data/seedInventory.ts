/**
 * 强盛科技全渠道OMS中台 - 五层库存与六口径守恒种子数据（对应 OmsStoreState['inventory']）
 * 严格守恒约束：
 * 1. 每条 LogicalInventory 恒满足 availableQty === onHandQty - reservedQty - frozenQty 且 reservedQty + frozenQty <= onHandQty
 * 2. 实体仓库存由下属逻辑仓实时聚合，天然守恒
 * 3. 全部 4 类 snManaged 物料的在库/残次 SN 数量与各逻辑仓 onHandQty 1:1 严格对应（另含已出库/退货质检/异常VOID历史SN）
 * 4. 全部 2 类 FEFO 锂电物料（QS-MAG-QI2 / QS-PB-20K）的批次总量与对应供货/备货仓 onHandQty 严格一致，含1组剩余45天临期预警批次
 * 5. 初始店铺库存镜像按五层阶梯防超卖公式与 10000bp 渠道分配比例精确推演生成
 */

import type {
  ActivityStockPool,
  BatchInventoryItem,
  BatchLedgerEvent,
  DispatchStockPool,
  InventoryLedger,
  LogicalInventory,
  LogicalWarehouseType,
  PhysicalStockoutAlert,
  ShopInventoryMirror,
  SnInventoryItem,
  SnLedgerEvent,
  StockDocument,
  WmsStockReconcileRecord,
} from '@/types';
import { SEED_LOGICAL_WAREHOUSES, SEED_SHOPS } from './seedMaster';
import { SEED_PLATFORM_SKU_MAPPINGS, SEED_SALES_PRODUCTS } from './seedProducts';
import { SEED_CHANNEL_ALLOCATION_RATIOS } from './seedStrategies';

const SEED_TIME = '2026-12-16T10:00:00+08:00';

interface RawInvSpec {
  lwId: string;
  code: string;
  onHand: number;
  reserved: number;
  frozen: number;
  inTransit: number;
  safety: number;
}

const LW_META = new Map(
  SEED_LOGICAL_WAREHOUSES.map((lw) => [
    lw.id,
    { physicalWarehouseId: lw.physicalWarehouseId, logicalType: lw.logicalType as LogicalWarehouseType },
  ]),
);

function buildLogicalInventory(spec: RawInvSpec, idx: number): LogicalInventory {
  const meta = LW_META.get(spec.lwId);
  if (!meta) {
    throw new Error(`Unknown logicalWarehouseId in seedInventory: ${spec.lwId}`);
  }
  const availableQty = Math.max(0, spec.onHand - spec.reserved - spec.frozen);
  return {
    id: `LINV-${String(idx + 1).padStart(3, '0')}`,
    logicalWarehouseId: spec.lwId,
    physicalWarehouseId: meta.physicalWarehouseId,
    logicalType: meta.logicalType,
    baseMaterialCode: spec.code,
    onHandQty: spec.onHand,
    reservedQty: spec.reserved,
    frozenQty: spec.frozen,
    inTransitQty: spec.inTransit,
    safetyStockQty: spec.safety,
    availableQty,
    updatedAt: SEED_TIME,
  };
}

/**
 * 15个逻辑仓 × 7类实物物料 + 3个中心正品仓 × 1类虚拟延保卡 = 108条逻辑仓账本
 * 预占数(reserved)与 seedOrders.ts 未出库在途订单 1:1 严格对齐；
 * 冻结数(frozen)与 activityPools / MANUAL_RESERVE / BATCH_DETAIN 严格对齐；
 * 在途数(inTransit)与在途采购单 PO-20261215-0001 及在途调拨单 TR-20261216-0001 严格对齐。
 */
const RAW_LOGICAL_SPECS: RawInvSpec[] = [
  // ==================== 1. QS-GAN-140W（高水位：三大中心仓净可发布池 = 72+79+70 = 221 >= 200） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-GAN-140W', onHand: 110, reserved: 18, frozen: 10, inTransit: 40, safety: 10 }, // avail=82, net=72
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-GAN-140W', onHand: 20, reserved: 0, frozen: 10, inTransit: 0, safety: 0 }, // avail=10
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-GAN-140W', onHand: 3, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-GAN-140W', onHand: 90, reserved: 1, frozen: 0, inTransit: 0, safety: 10 }, // avail=89, net=79
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-GAN-140W', onHand: 14, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-GAN-140W', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-GAN-140W', onHand: 80, reserved: 0, frozen: 0, inTransit: 0, safety: 10 }, // avail=80, net=70
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-GAN-140W', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-GAN-140W', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-GAN-140W', onHand: 14, reserved: 1, frozen: 0, inTransit: 10, safety: 3 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-GAN-140W', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-GAN-140W', onHand: 12, reserved: 1, frozen: 0, inTransit: 0, safety: 3 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-GAN-140W', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-GAN-140W', onHand: 12, reserved: 0, frozen: 0, inTransit: 0, safety: 3 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-GAN-140W', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 2. QS-MAG-QI2（中水位：三大中心仓净可发布池 = 34+31+26 = 91，SN + FEFO） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-MAG-QI2', onHand: 46, reserved: 2, frozen: 4, inTransit: 0, safety: 6 }, // avail=40, net=34
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-MAG-QI2', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-MAG-QI2', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-MAG-QI2', onHand: 38, reserved: 1, frozen: 0, inTransit: 0, safety: 6 }, // avail=37, net=31
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-MAG-QI2', onHand: 6, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-MAG-QI2', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-MAG-QI2', onHand: 30, reserved: 0, frozen: 0, inTransit: 0, safety: 4 }, // avail=30, net=26
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-MAG-QI2', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-MAG-QI2', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-MAG-QI2', onHand: 10, reserved: 1, frozen: 0, inTransit: 8, safety: 2 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-MAG-QI2', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-MAG-QI2', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-MAG-QI2', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-MAG-QI2', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-MAG-QI2', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 3. QS-DOCK-USB4（中水位：三大中心仓净可发布池 = 38+39+27 = 104，SN管控） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-DOCK-USB4', onHand: 52, reserved: 6, frozen: 0, inTransit: 0, safety: 8 }, // avail=46, net=38
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-DOCK-USB4', onHand: 10, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-DOCK-USB4', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-DOCK-USB4', onHand: 46, reserved: 1, frozen: 0, inTransit: 0, safety: 6 }, // avail=45, net=39
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-DOCK-USB4', onHand: 10, reserved: 0, frozen: 8, inTransit: 0, safety: 0 }, // avail=2
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-DOCK-USB4', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-DOCK-USB4', onHand: 34, reserved: 1, frozen: 0, inTransit: 0, safety: 6 }, // avail=33, net=27
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-DOCK-USB4', onHand: 4, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-DOCK-USB4', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-DOCK-USB4', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-DOCK-USB4', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-DOCK-USB4', onHand: 6, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-DOCK-USB4', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-DOCK-USB4', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-DOCK-USB4', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 4. QS-PB-20K（低水位：总正品可用=48<50 确保剧本1-E 50件触发缺货；SN + FEFO含临期预警） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-PB-20K', onHand: 18, reserved: 0, frozen: 0, inTransit: 60, safety: 5 }, // avail=18, net=13
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-PB-20K', onHand: 4, reserved: 0, frozen: 4, inTransit: 0, safety: 0 }, // 批次扣留4件
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-PB-20K', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-PB-20K', onHand: 12, reserved: 0, frozen: 0, inTransit: 0, safety: 4 }, // avail=12, net=8
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-PB-20K', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-PB-20K', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-PB-20K', onHand: 8, reserved: 0, frozen: 0, inTransit: 0, safety: 3 }, // avail=8, net=5
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-PB-20K', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-PB-20K', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-PB-20K', onHand: 4, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-PB-20K', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-PB-20K', onHand: 3, reserved: 0, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-PB-20K', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-PB-20K', onHand: 4, reserved: 1, frozen: 0, inTransit: 0, safety: 2 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-PB-20K', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 5. QS-CBL-240W（配件，高水位） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-CBL-240W', onHand: 360, reserved: 3, frozen: 0, inTransit: 0, safety: 30 },
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-CBL-240W', onHand: 60, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-CBL-240W', onHand: 5, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-CBL-240W', onHand: 280, reserved: 0, frozen: 0, inTransit: 0, safety: 25 },
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-CBL-240W', onHand: 40, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-CBL-240W', onHand: 3, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-CBL-240W', onHand: 220, reserved: 0, frozen: 0, inTransit: 0, safety: 20 },
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-CBL-240W', onHand: 20, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-CBL-240W', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-CBL-240W', onHand: 40, reserved: 0, frozen: 0, inTransit: 0, safety: 6 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-CBL-240W', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-CBL-240W', onHand: 32, reserved: 1, frozen: 0, inTransit: 0, safety: 5 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-CBL-240W', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-CBL-240W', onHand: 35, reserved: 1, frozen: 0, inTransit: 0, safety: 5 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-CBL-240W', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 6. QS-HUB-MINI（配件，高水位） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-HUB-MINI', onHand: 160, reserved: 5, frozen: 0, inTransit: 0, safety: 15 },
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-HUB-MINI', onHand: 20, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-HUB-MINI', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-HUB-MINI', onHand: 120, reserved: 0, frozen: 0, inTransit: 0, safety: 12 },
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-HUB-MINI', onHand: 15, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-HUB-MINI', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-HUB-MINI', onHand: 90, reserved: 0, frozen: 0, inTransit: 0, safety: 10 },
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-HUB-MINI', onHand: 10, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-HUB-MINI', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-HUB-MINI', onHand: 20, reserved: 0, frozen: 0, inTransit: 0, safety: 4 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-HUB-MINI', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-HUB-MINI', onHand: 16, reserved: 0, frozen: 0, inTransit: 0, safety: 3 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-HUB-MINI', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-HUB-MINI', onHand: 18, reserved: 0, frozen: 0, inTransit: 0, safety: 4 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-HUB-MINI', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 7. QS-GIFT-BAG（赠品/礼盒组件，高水位） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-GIFT-BAG', onHand: 180, reserved: 0, frozen: 0, inTransit: 0, safety: 20 },
  { lwId: 'LW-EC-SH-PROMO', code: 'QS-GIFT-BAG', onHand: 40, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-EC-SH-DEFECT', code: 'QS-GIFT-BAG', onHand: 2, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-GIFT-BAG', onHand: 150, reserved: 1, frozen: 0, inTransit: 0, safety: 15 },
  { lwId: 'LW-SC-SZ-PROMO', code: 'QS-GIFT-BAG', onHand: 30, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-SC-SZ-DEFECT', code: 'QS-GIFT-BAG', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-GIFT-BAG', onHand: 100, reserved: 0, frozen: 0, inTransit: 0, safety: 10 },
  { lwId: 'LW-NC-BJ-PROMO', code: 'QS-GIFT-BAG', onHand: 15, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-NC-BJ-DEFECT', code: 'QS-GIFT-BAG', onHand: 1, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SH-GOOD', code: 'QS-GIFT-BAG', onHand: 24, reserved: 0, frozen: 0, inTransit: 0, safety: 4 },
  { lwId: 'LW-ST-SH-DEFECT', code: 'QS-GIFT-BAG', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-BJ-GOOD', code: 'QS-GIFT-BAG', onHand: 20, reserved: 0, frozen: 0, inTransit: 0, safety: 4 },
  { lwId: 'LW-ST-BJ-DEFECT', code: 'QS-GIFT-BAG', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },
  { lwId: 'LW-ST-SZ-GOOD', code: 'QS-GIFT-BAG', onHand: 22, reserved: 0, frozen: 0, inTransit: 0, safety: 4 },
  { lwId: 'LW-ST-SZ-DEFECT', code: 'QS-GIFT-BAG', onHand: 0, reserved: 0, frozen: 0, inTransit: 0, safety: 0 },

  // ==================== 8. QS-CARD-CARE（虚拟Care+延保卡，三大中心正品仓） ====================
  { lwId: 'LW-EC-SH-GOOD', code: 'QS-CARD-CARE', onHand: 500, reserved: 0, frozen: 0, inTransit: 0, safety: 20 },
  { lwId: 'LW-SC-SZ-GOOD', code: 'QS-CARD-CARE', onHand: 500, reserved: 0, frozen: 0, inTransit: 0, safety: 20 },
  { lwId: 'LW-NC-BJ-GOOD', code: 'QS-CARD-CARE', onHand: 500, reserved: 0, frozen: 0, inTransit: 0, safety: 20 },
];

export const SEED_LOGICAL_INVENTORIES: LogicalInventory[] = RAW_LOGICAL_SPECS.map((spec, idx) =>
  buildLogicalInventory(spec, idx),
);

/**
 * 16组 FEFO 效期批次（覆盖 QS-PB-20K 与 QS-MAG-QI2）
 * - LOT-PB20K-260130 剩余 45 天 <= 90天，触发 nearExpiryAlert: true 临期预警
 * - LOT-PB20K-260820（华东仓 mfg 2026-08-20）比上海店现存 LOT-PB20K-260715（mfg 2026-07-15）晚36天，支撑智能调拨批次倒置>=15天告警
 * - LOT-MAG-260610 与 LOT-MAG-260925 跨生产月份，支撑连续跨月告警
 */
export const SEED_BATCH_INVENTORY_ITEMS: BatchInventoryItem[] = [
  // QS-PB-20K（保质期365天，预警线90天）
  {
    id: 'BAT-001',
    batchNo: 'LOT-PB20K-260130',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    binLocation: 'EC-B02-01-01',
    manufacturedAt: '2026-01-30',
    expiryDate: '2027-01-30',
    qty: 6,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: true,
  },
  {
    id: 'BAT-002',
    batchNo: 'LOT-PB20K-260820',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    binLocation: 'EC-B02-01-02',
    manufacturedAt: '2026-08-20',
    expiryDate: '2027-08-20',
    qty: 12,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-003',
    batchNo: 'LOT-PB20K-261015',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-PROMO',
    binLocation: 'EC-P01-03-01',
    manufacturedAt: '2026-10-15',
    expiryDate: '2027-10-15',
    qty: 4,
    allocatedQty: 0,
    detainedQty: 4,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-004',
    batchNo: 'LOT-PB20K-260901',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-SC-SZ',
    logicalWarehouseId: 'LW-SC-SZ-GOOD',
    binLocation: 'SC-B01-02-01',
    manufacturedAt: '2026-09-01',
    expiryDate: '2027-09-01',
    qty: 12,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-005',
    batchNo: 'LOT-PB20K-260918',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-NC-BJ',
    logicalWarehouseId: 'LW-NC-BJ-GOOD',
    binLocation: 'NC-B03-01-04',
    manufacturedAt: '2026-09-18',
    expiryDate: '2027-09-18',
    qty: 8,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-006',
    batchNo: 'LOT-PB20K-260715',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-ST-SH',
    logicalWarehouseId: 'LW-ST-SH-GOOD',
    binLocation: 'SH-ST-02',
    manufacturedAt: '2026-07-15',
    expiryDate: '2027-07-15',
    qty: 4,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-007',
    batchNo: 'LOT-PB20K-260805',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-ST-BJ',
    logicalWarehouseId: 'LW-ST-BJ-GOOD',
    binLocation: 'BJ-ST-02',
    manufacturedAt: '2026-08-05',
    expiryDate: '2027-08-05',
    qty: 3,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-008',
    batchNo: 'LOT-PB20K-260810',
    baseMaterialCode: 'QS-PB-20K',
    physicalWarehouseId: 'WH-ST-SZ',
    logicalWarehouseId: 'LW-ST-SZ-GOOD',
    binLocation: 'SZ-ST-02',
    manufacturedAt: '2026-08-10',
    expiryDate: '2027-08-10',
    qty: 4,
    allocatedQty: 1,
    detainedQty: 0,
    nearExpiryAlert: false,
  },

  // QS-MAG-QI2（保质期540天，预警线90天）
  {
    id: 'BAT-009',
    batchNo: 'LOT-MAG-260610',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    binLocation: 'EC-A03-01-01',
    manufacturedAt: '2026-06-10',
    expiryDate: '2027-12-02',
    qty: 18,
    allocatedQty: 2,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-010',
    batchNo: 'LOT-MAG-260925',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    binLocation: 'EC-A03-01-02',
    manufacturedAt: '2026-09-25',
    expiryDate: '2028-03-18',
    qty: 28,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-011',
    batchNo: 'LOT-MAG-261010',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-PROMO',
    binLocation: 'EC-P02-01-01',
    manufacturedAt: '2026-10-10',
    expiryDate: '2028-04-02',
    qty: 8,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-012',
    batchNo: 'LOT-MAG-260812',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-SC-SZ',
    logicalWarehouseId: 'LW-SC-SZ-GOOD',
    binLocation: 'SC-A02-03-01',
    manufacturedAt: '2026-08-12',
    expiryDate: '2028-02-03',
    qty: 38,
    allocatedQty: 1,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-013',
    batchNo: 'LOT-MAG-261012',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-SC-SZ',
    logicalWarehouseId: 'LW-SC-SZ-PROMO',
    binLocation: 'SC-P01-02-01',
    manufacturedAt: '2026-10-12',
    expiryDate: '2028-04-04',
    qty: 6,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-014',
    batchNo: 'LOT-MAG-260905',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-NC-BJ',
    logicalWarehouseId: 'LW-NC-BJ-GOOD',
    binLocation: 'NC-A01-02-03',
    manufacturedAt: '2026-09-05',
    expiryDate: '2028-02-27',
    qty: 30,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-015',
    batchNo: 'LOT-MAG-260720',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-ST-SH',
    logicalWarehouseId: 'LW-ST-SH-GOOD',
    binLocation: 'SH-ST-01',
    manufacturedAt: '2026-07-20',
    expiryDate: '2028-01-11',
    qty: 10,
    allocatedQty: 1,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-016',
    batchNo: 'LOT-MAG-260801',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-ST-BJ',
    logicalWarehouseId: 'LW-ST-BJ-GOOD',
    binLocation: 'BJ-ST-01',
    manufacturedAt: '2026-08-01',
    expiryDate: '2028-01-23',
    qty: 8,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
  {
    id: 'BAT-017',
    batchNo: 'LOT-MAG-260818',
    baseMaterialCode: 'QS-MAG-QI2',
    physicalWarehouseId: 'WH-ST-SZ',
    logicalWarehouseId: 'LW-ST-SZ-GOOD',
    binLocation: 'SZ-ST-01',
    manufacturedAt: '2026-08-18',
    expiryDate: '2028-02-09',
    qty: 8,
    allocatedQty: 0,
    detainedQty: 0,
    nearExpiryAlert: false,
  },
];

const SN_PREFIX_MAP: Record<string, string> = {
  'QS-GAN-140W': 'QSGAN140',
  'QS-MAG-QI2': 'QSMAGQI2',
  'QS-DOCK-USB4': 'QSDOCK4',
  'QS-PB-20K': 'QSPB20K',
};

const BIN_PREFIX_MAP: Record<string, string> = {
  'WH-EC-SH': 'EC-A01',
  'WH-SC-SZ': 'SC-A01',
  'WH-NC-BJ': 'NC-A01',
  'WH-ST-SH': 'SH-ST',
  'WH-ST-BJ': 'BJ-ST',
  'WH-ST-SZ': 'SZ-ST',
};

/**
 * 确定性构建全部 SN 唯一码台账：
 * - 与 15 个逻辑仓中 4 类 snManaged 物料的 onHandQty 1:1 严格一一对应
 * - 附带已发货/退货待质检/疑似调包VOID的历史 SN，支撑全链路单据联查与质检演示
 */
function buildSeedSnItems(): SnInventoryItem[] {
  const items: SnInventoryItem[] = [];
  const counters: Record<string, number> = {
    'QS-GAN-140W': 0,
    'QS-MAG-QI2': 0,
    'QS-DOCK-USB4': 0,
    'QS-PB-20K': 0,
  };

  // 为每条批次物料预先建立 logicalWarehouseId+material -> 批次队列
  const batchQueues = new Map<string, Array<{ batchNo: string; remaining: number }>>();
  for (const bat of SEED_BATCH_INVENTORY_ITEMS) {
    const key = `${bat.logicalWarehouseId}::${bat.baseMaterialCode}`;
    const list = batchQueues.get(key) ?? [];
    list.push({ batchNo: bat.batchNo, remaining: bat.qty });
    batchQueues.set(key, list);
  }

  for (const inv of SEED_LOGICAL_INVENTORIES) {
    const prefix = SN_PREFIX_MAP[inv.baseMaterialCode];
    if (!prefix || inv.onHandQty <= 0) continue;

    const isDefective = inv.logicalType === 'DEFECTIVE';
    const queue = batchQueues.get(`${inv.logicalWarehouseId}::${inv.baseMaterialCode}`);
    const binPrefix = BIN_PREFIX_MAP[inv.physicalWarehouseId] ?? 'GEN';

    for (let i = 0; i < inv.onHandQty; i += 1) {
      counters[inv.baseMaterialCode] += 1;
      const seq = String(counters[inv.baseMaterialCode]).padStart(5, '0');
      let assignedBatchNo: string | undefined;
      if (queue) {
        const slot = queue.find((b) => b.remaining > 0);
        if (slot) {
          assignedBatchNo = slot.batchNo;
          slot.remaining -= 1;
        }
      }

      const isRestockedOrder20 =
        inv.logicalWarehouseId === 'LW-EC-SH-GOOD' &&
        inv.baseMaterialCode === 'QS-MAG-QI2' &&
        i < 2;

      items.push({
        snCode: `SN-${prefix}-2612-${seq}`,
        baseMaterialCode: inv.baseMaterialCode,
        physicalWarehouseId: inv.physicalWarehouseId,
        logicalWarehouseId: inv.logicalWarehouseId,
        binLocation: `${binPrefix}-${isDefective ? 'DF' : '01'}-${String((i % 20) + 1).padStart(2, '0')}`,
        batchNo: assignedBatchNo,
        status: isDefective ? 'DEFECTIVE' : 'IN_STOCK',
        circulateCount: isRestockedOrder20 ? 2 : 1,
        inboundAt: isRestockedOrder20 ? '2026-12-15T16:40:00+08:00' : '2026-12-08T14:00:00+08:00',
      });
    }
  }

  // 历史已出库、客退待质检、疑似调包 VOID 的 SN 台账（已离库不计入在库 onHandQty）
  const historicalOrderSns: SnInventoryItem[] = [
    {
      snCode: 'SN-QSGAN140-2612-90001',
      baseMaterialCode: 'QS-GAN-140W',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      binLocation: 'EC-A01-01-01',
      status: 'SHIPPED',
      boundOrderId: 'ord-16',
      boundFulfillmentId: 'fo-10',
      circulateCount: 1,
      inboundAt: '2026-12-02T10:00:00+08:00',
      outboundAt: '2026-12-15T17:20:00+08:00',
    },
    {
      snCode: 'SN-QSDOCK4-2612-90002',
      baseMaterialCode: 'QS-DOCK-USB4',
      physicalWarehouseId: 'WH-SC-SZ',
      logicalWarehouseId: 'LW-SC-SZ-GOOD',
      binLocation: 'SC-A01-01-02',
      status: 'SHIPPED',
      boundOrderId: 'ord-17',
      boundFulfillmentId: 'fo-11',
      boundAfterSalesId: 'as-01',
      circulateCount: 1,
      inboundAt: '2026-12-03T11:00:00+08:00',
      outboundAt: '2026-12-15T19:10:00+08:00',
    },
    {
      snCode: 'SN-QSGAN140-2612-90003',
      baseMaterialCode: 'QS-GAN-140W',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      binLocation: 'EC-A01-01-03',
      status: 'SHIPPED',
      boundOrderId: 'ord-18',
      boundFulfillmentId: 'fo-12',
      boundAfterSalesId: 'as-02',
      circulateCount: 1,
      inboundAt: '2026-12-01T09:00:00+08:00',
      outboundAt: '2026-12-12T15:00:00+08:00',
    },
    {
      snCode: 'SN-QSGAN140-FAKE-88991',
      baseMaterialCode: 'QS-GAN-140W',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-DEFECT',
      binLocation: 'EC-QC-HOLD',
      status: 'VOID',
      boundOrderId: 'ord-18',
      boundAfterSalesId: 'as-02',
      circulateCount: 1,
      inboundAt: '2026-12-16T08:30:00+08:00',
    },
    {
      snCode: 'SN-QSMAGQI2-2612-90004',
      baseMaterialCode: 'QS-MAG-QI2',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      batchNo: 'LOT-MAG-260610',
      status: 'SHIPPED',
      boundOrderId: 'ord-18',
      boundFulfillmentId: 'fo-12',
      circulateCount: 1,
      inboundAt: '2026-12-01T09:00:00+08:00',
      outboundAt: '2026-12-12T15:00:00+08:00',
    },
    {
      snCode: 'SN-QSGAN140-2612-90005',
      baseMaterialCode: 'QS-GAN-140W',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      status: 'SHIPPED',
      boundOrderId: 'ord-19',
      boundFulfillmentId: 'fo-13',
      circulateCount: 1,
      inboundAt: '2026-12-01T09:00:00+08:00',
      outboundAt: '2026-12-13T11:30:00+08:00',
    },
    {
      snCode: 'SN-QSDOCK4-2612-90006',
      baseMaterialCode: 'QS-DOCK-USB4',
      physicalWarehouseId: 'WH-EC-SH',
      logicalWarehouseId: 'LW-EC-SH-GOOD',
      status: 'RETURNED_QC',
      boundOrderId: 'ord-19',
      boundFulfillmentId: 'fo-13',
      boundAfterSalesId: 'as-03',
      circulateCount: 1,
      inboundAt: '2026-12-01T09:00:00+08:00',
      outboundAt: '2026-12-13T11:30:00+08:00',
    },
    {
      snCode: 'SN-QSGAN140-2612-90007',
      baseMaterialCode: 'QS-GAN-140W',
      physicalWarehouseId: 'WH-SC-SZ',
      logicalWarehouseId: 'LW-SC-SZ-GOOD',
      status: 'SHIPPED',
      boundOrderId: 'ord-22',
      boundFulfillmentId: 'fo-16',
      boundAfterSalesId: 'as-05',
      circulateCount: 1,
      inboundAt: '2026-12-02T10:00:00+08:00',
      outboundAt: '2026-12-13T16:40:00+08:00',
    },
    {
      snCode: 'SN-QSPB20K-2612-90008',
      baseMaterialCode: 'QS-PB-20K',
      physicalWarehouseId: 'WH-SC-SZ',
      logicalWarehouseId: 'LW-SC-SZ-GOOD',
      batchNo: 'LOT-PB20K-260901',
      status: 'SHIPPED',
      boundOrderId: 'ord-23',
      boundFulfillmentId: 'fo-17',
      circulateCount: 1,
      inboundAt: '2026-12-03T10:00:00+08:00',
      outboundAt: '2026-12-14T10:20:00+08:00',
    },
    {
      snCode: 'SN-QSPB20K-2612-90009',
      baseMaterialCode: 'QS-PB-20K',
      physicalWarehouseId: 'WH-SC-SZ',
      logicalWarehouseId: 'LW-SC-SZ-GOOD',
      batchNo: 'LOT-PB20K-260901',
      status: 'SHIPPED',
      boundOrderId: 'ord-23',
      boundFulfillmentId: 'fo-17',
      circulateCount: 1,
      inboundAt: '2026-12-03T10:00:00+08:00',
      outboundAt: '2026-12-14T10:20:00+08:00',
    },
    {
      snCode: 'SN-QSDOCK4-2612-90010',
      baseMaterialCode: 'QS-DOCK-USB4',
      physicalWarehouseId: 'WH-NC-BJ',
      logicalWarehouseId: 'LW-NC-BJ-GOOD',
      status: 'SHIPPED',
      boundOrderId: 'ord-24',
      boundFulfillmentId: 'fo-18',
      circulateCount: 1,
      inboundAt: '2026-12-04T10:00:00+08:00',
      outboundAt: '2026-12-14T14:50:00+08:00',
    },
  ];

  return [...items, ...historicalOrderSns];
}

export const SEED_SN_ITEMS: SnInventoryItem[] = buildSeedSnItems();

export const SEED_ACTIVITY_STOCK_POOLS: ActivityStockPool[] = [
  {
    id: 'POOL-01',
    campaignId: 'CMP-01',
    campaignName: '双十二3C极客节·天猫旗舰店专享池',
    shopId: 'SHOP-TM-01',
    logicalWarehouseId: 'LW-EC-SH-PROMO',
    baseMaterialCode: 'QS-GAN-140W',
    lockedQty: 20,
    consumedQty: 10,
    startAt: '2026-12-10T00:00:00+08:00',
    endAt: '2026-12-20T23:59:59+08:00',
    status: 'ACTIVE',
  },
  {
    id: 'POOL-02',
    campaignId: 'CMP-02',
    campaignName: '抖音超级品牌日·USB4扩展坞锁库池',
    shopId: 'SHOP-DY-01',
    logicalWarehouseId: 'LW-SC-SZ-PROMO',
    baseMaterialCode: 'QS-DOCK-USB4',
    lockedQty: 12,
    consumedQty: 4,
    startAt: '2026-12-12T00:00:00+08:00',
    endAt: '2026-12-19T23:59:59+08:00',
    status: 'ACTIVE',
  },
  {
    id: 'POOL-03',
    campaignId: 'CMP-01',
    campaignName: '强盛小程序黑金会员Qi2无线充礼遇池',
    shopId: 'SHOP-WX-01',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-MAG-QI2',
    lockedQty: 10,
    consumedQty: 6,
    startAt: '2026-12-10T00:00:00+08:00',
    endAt: '2026-12-25T23:59:59+08:00',
    status: 'ACTIVE',
  },
];

/**
 * 依据五层库存阶梯防超卖公式 + 套装木桶公式精确计算初始店铺同步镜像
 */
function buildInitialShopMirrors(): ShopInventoryMirror[] {
  const mirrors: ShopInventoryMirror[] = [];
  const goodInvByKey = new Map<string, LogicalInventory>();
  for (const inv of SEED_LOGICAL_INVENTORIES) {
    if (inv.logicalType === 'GOOD_SUPPLY') {
      goodInvByKey.set(`${inv.logicalWarehouseId}::${inv.baseMaterialCode}`, inv);
    }
  }

  let idx = 0;
  for (const shop of SEED_SHOPS) {
    const shopMappings = SEED_PLATFORM_SKU_MAPPINGS.filter(
      (m) => m.shopId === shop.id && m.matchStatus === 'MATCHED' && m.salesProductSkuCode,
    );
    const seenSkus = new Set<string>();

    for (const mapping of shopMappings) {
      const skuCode = mapping.salesProductSkuCode;
      if (seenSkus.has(skuCode)) continue;
      seenSkus.add(skuCode);

      const sp = SEED_SALES_PRODUCTS.find((p) => p.skuCode === skuCode);
      if (!sp) continue;

      // 组合套装木桶聚合公式：对每个子物料计算总可发布池，再取 min(floor(pool_i / qty_i))
      let basePoolAvailableQty = Number.POSITIVE_INFINITY;
      let activityLockedQty = 0;

      for (const comp of sp.components) {
        let compPool = 0;
        for (const lwId of shop.boundLogicalWarehouseIds) {
          const inv = goodInvByKey.get(`${lwId}::${comp.baseMaterialCode}`);
          if (inv) {
            compPool += Math.max(0, inv.availableQty - inv.safetyStockQty);
          }
        }
        const setsPossible = Math.floor(compPool / comp.qty);
        if (setsPossible < basePoolAvailableQty) {
          basePoolAvailableQty = setsPossible;
        }
        const activePools = SEED_ACTIVITY_STOCK_POOLS.filter(
          (p) =>
            p.status === 'ACTIVE' &&
            p.shopId === shop.id &&
            p.baseMaterialCode === comp.baseMaterialCode,
        );
        for (const p of activePools) {
          activityLockedQty += Math.max(0, p.lockedQty - p.consumedQty);
        }
      }
      if (!Number.isFinite(basePoolAvailableQty)) basePoolAvailableQty = 0;

      const isStoreO2o = shop.channelType === 'O2O';
      const channelRatio = isStoreO2o
        ? 1.0
        : (SEED_CHANNEL_ALLOCATION_RATIOS[shop.id] ?? shop.channelRatio);

      let ladderFactor = 1.0;
      let publishedQty = 0;

      if (isStoreO2o) {
        ladderFactor = 1.0;
        publishedQty = Math.max(0, basePoolAvailableQty - mapping.shopSafetyStockQty);
      } else if (basePoolAvailableQty >= 200) {
        ladderFactor = 1.0;
        publishedQty = Math.max(
          0,
          Math.floor(basePoolAvailableQty * channelRatio * ladderFactor) +
            activityLockedQty -
            mapping.shopSafetyStockQty,
        );
      } else if (basePoolAvailableQty >= 50) {
        ladderFactor = 0.5;
        publishedQty = Math.max(
          0,
          Math.floor(basePoolAvailableQty * channelRatio * ladderFactor) +
            activityLockedQty -
            mapping.shopSafetyStockQty,
        );
      } else {
        // 低水位(<50)：关闭多渠共享，仅保留主店 SHOP-TM-01 保护配额
        ladderFactor = shop.id === 'SHOP-TM-01' ? 1.0 : 0;
        publishedQty =
          shop.id === 'SHOP-TM-01'
            ? Math.max(0, basePoolAvailableQty - mapping.shopSafetyStockQty)
            : activityLockedQty;
      }

      idx += 1;
      const isFailedSyncDemo = shop.id === 'SHOP-DY-01' && skuCode === 'SP-LUCKY-GEEK';
      mirrors.push({
        id: `MIR-${String(idx).padStart(3, '0')}`,
        shopId: shop.id,
        salesProductSkuCode: skuCode,
        basePoolAvailableQty,
        ladderFactor,
        channelRatio,
        activityLockedQty,
        shopSafetyStockQty: mapping.shopSafetyStockQty,
        publishedQty,
        autoSyncEnabled: mapping.autoSyncInventory,
        lastSyncedAt: '2026-12-16T10:15:00+08:00',
        syncStatus: isFailedSyncDemo ? 'FAILED' : 'SYNCED',
        failReason: isFailedSyncDemo ? '抖音开放平台库存回写限流（QPS超限），支持手工重试' : undefined,
      });
    }
  }

  return mirrors;
}

export const SEED_SHOP_INVENTORY_MIRRORS: ShopInventoryMirror[] = buildInitialShopMirrors();

export const SEED_STOCK_DOCUMENTS: StockDocument[] = [
  {
    id: 'stk-01',
    docNo: 'STK-20261214-0001',
    docType: 'MANUAL_RESERVE',
    fromLogicalWarehouseId: 'LW-EC-SH-GOOD',
    physicalWarehouseId: 'WH-EC-SH',
    reasonCode: 'VIP_B2B_LOCK',
    reasonText: '华东政企大客户年终采购备货冻结锁库',
    expireAt: '2026-12-22T23:59:59+08:00',
    lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 10 }],
    status: 'APPROVED',
    operator: '赵海峰',
    createdAt: '2026-12-14T10:30:00+08:00',
  },
  {
    id: 'stk-02',
    docNo: 'STK-20261215-0002',
    docType: 'GOOD_TO_DEFECTIVE',
    fromLogicalWarehouseId: 'LW-EC-SH-GOOD',
    toLogicalWarehouseId: 'LW-EC-SH-DEFECT',
    physicalWarehouseId: 'WH-EC-SH',
    reasonCode: 'DEF_OUTER_BOX',
    reasonText: '库内巡检发现外彩盒压损，执行正转次转移至残次逻辑仓',
    lines: [{ baseMaterialCode: 'QS-GAN-140W', qty: 2 }],
    status: 'COMPLETED',
    operator: '郑子墨',
    createdAt: '2026-12-15T11:20:00+08:00',
    completedAt: '2026-12-15T11:35:00+08:00',
  },
  {
    id: 'stk-03',
    docNo: 'STK-20261215-0003',
    docType: 'STOCKTAKE',
    fromLogicalWarehouseId: 'LW-SC-SZ-GOOD',
    physicalWarehouseId: 'WH-SC-SZ',
    reasonCode: 'MONTHLY_CYCLE_COUNT',
    reasonText: '华南中心仓12月中旬高值3C循环盘点（账实一致）',
    lines: [
      { baseMaterialCode: 'QS-DOCK-USB4', qty: 0, systemQty: 46, countedQty: 46 },
      { baseMaterialCode: 'QS-MAG-QI2', qty: 0, systemQty: 38, countedQty: 38 },
    ],
    status: 'COMPLETED',
    operator: '罗建国',
    createdAt: '2026-12-15T16:00:00+08:00',
    completedAt: '2026-12-15T17:15:00+08:00',
  },
  {
    id: 'stk-04',
    docNo: 'STK-20261215-0004',
    docType: 'BATCH_DETAIN',
    fromLogicalWarehouseId: 'LW-EC-SH-PROMO',
    physicalWarehouseId: 'WH-EC-SH',
    reasonCode: 'QA_SPOT_CHECK',
    reasonText: '锂电3C认证抽检暂扣大促备货仓 LOT-PB20K-261015 共4件',
    expireAt: '2026-12-20T18:00:00+08:00',
    lines: [{ baseMaterialCode: 'QS-PB-20K', qty: 4, batchNo: 'LOT-PB20K-261015' }],
    status: 'APPROVED',
    operator: '郑子墨',
    createdAt: '2026-12-15T14:10:00+08:00',
  },
  {
    id: 'stk-05',
    docNo: 'STK-20261212-0005',
    docType: 'PURCHASE_IN',
    toLogicalWarehouseId: 'LW-EC-SH-GOOD',
    physicalWarehouseId: 'WH-EC-SH',
    reasonText: '采购单 PO-20261210-0001 到货质检上架入库',
    lines: [
      { baseMaterialCode: 'QS-GAN-140W', qty: 60 },
      { baseMaterialCode: 'QS-CBL-240W', qty: 200 },
    ],
    status: 'COMPLETED',
    refDoc: {
      docType: 'PURCHASE_ORDER',
      docId: 'po-01',
      docNo: 'PO-20261210-0001',
      label: '采购订单',
    },
    operator: '赵海峰',
    createdAt: '2026-12-12T15:00:00+08:00',
    completedAt: '2026-12-12T16:30:00+08:00',
  },
  {
    id: 'stk-06',
    docNo: 'STK-20261216-0006',
    docType: 'TRANSFER_OUT',
    fromLogicalWarehouseId: 'LW-EC-SH-GOOD',
    toLogicalWarehouseId: 'LW-ST-SH-GOOD',
    physicalWarehouseId: 'WH-EC-SH',
    reasonText: '智能排车调拨单 TR-20261216-0001 华东仓发出至上海静安店',
    lines: [
      { baseMaterialCode: 'QS-GAN-140W', qty: 10 },
      { baseMaterialCode: 'QS-MAG-QI2', qty: 8, batchNo: 'LOT-MAG-260610' },
    ],
    status: 'COMPLETED',
    refDoc: {
      docType: 'TRANSFER_ORDER',
      docId: 'tr-01',
      docNo: 'TR-20261216-0001',
      label: '调拨单',
    },
    operator: '赵海峰',
    createdAt: '2026-12-16T08:00:00+08:00',
    completedAt: '2026-12-16T08:45:00+08:00',
  },
];

export const SEED_WMS_RECONCILE_RECORDS: WmsStockReconcileRecord[] = [
  {
    id: 'WREC-01',
    reconcileNo: 'WR-20261216-0001',
    reconcileDate: '2026-12-16',
    physicalWarehouseId: 'WH-EC-SH',
    baseMaterialCode: 'QS-GAN-140W',
    omsOnHandQty: 133,
    wmsOnHandQty: 133,
    diffQty: 0,
    status: 'MATCHED',
    createdAt: '2026-12-16T02:00:00+08:00',
  },
  {
    id: 'WREC-02',
    reconcileNo: 'WR-20261216-0002',
    reconcileDate: '2026-12-16',
    physicalWarehouseId: 'WH-EC-SH',
    baseMaterialCode: 'QS-CBL-240W',
    omsOnHandQty: 425,
    wmsOnHandQty: 423,
    diffQty: -2,
    status: 'DIFF_PENDING',
    createdAt: '2026-12-16T02:00:00+08:00',
  },
  {
    id: 'WREC-03',
    reconcileNo: 'WR-20261216-0003',
    reconcileDate: '2026-12-16',
    physicalWarehouseId: 'WH-SC-SZ',
    baseMaterialCode: 'QS-DOCK-USB4',
    omsOnHandQty: 57,
    wmsOnHandQty: 57,
    diffQty: 0,
    status: 'MATCHED',
    createdAt: '2026-12-16T02:05:00+08:00',
  },
  {
    id: 'WREC-04',
    reconcileNo: 'WR-20261216-0004',
    reconcileDate: '2026-12-16',
    physicalWarehouseId: 'WH-NC-BJ',
    baseMaterialCode: 'QS-PB-20K',
    omsOnHandQty: 9,
    wmsOnHandQty: 9,
    diffQty: 0,
    status: 'MATCHED',
    createdAt: '2026-12-16T02:10:00+08:00',
  },
  {
    id: 'WREC-05',
    reconcileNo: 'WR-20261215-0005',
    reconcileDate: '2026-12-15',
    physicalWarehouseId: 'WH-EC-SH',
    baseMaterialCode: 'QS-GIFT-BAG',
    omsOnHandQty: 222,
    wmsOnHandQty: 222,
    diffQty: 0,
    status: 'ADJUSTED',
    adjustDocId: 'stk-03',
    createdAt: '2026-12-15T02:00:00+08:00',
  },
];

export const SEED_STOCKOUT_ALERTS: PhysicalStockoutAlert[] = [
  {
    id: 'SOA-01',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    physicalWarehouseId: 'WH-EC-SH',
    baseMaterialCode: 'QS-PB-20K',
    shortageQty: 32,
    sourceDoc: {
      docType: 'SALES_ORDER',
      docId: 'ord-06',
      docNo: 'SO-20261216-0006',
      label: '缺货订单',
    },
    expireAt: '2026-12-19T10:00:00+08:00',
    status: 'ACTIVE',
    createdAt: '2026-12-16T09:15:00+08:00',
  },
  {
    id: 'SOA-02',
    logicalWarehouseId: 'LW-ST-BJ-GOOD',
    physicalWarehouseId: 'WH-ST-BJ',
    baseMaterialCode: 'QS-DOCK-USB4',
    shortageQty: 1,
    sourceDoc: {
      docType: 'FULFILLMENT',
      docId: 'fo-06',
      docNo: 'FO-20261216-0006',
      label: '门店拒单履约单',
    },
    expireAt: '2026-12-17T09:00:00+08:00',
    status: 'RESOLVED',
    createdAt: '2026-12-16T08:12:00+08:00',
  },
];

export const SEED_DISPATCH_POOLS: DispatchStockPool[] = [
  {
    id: 'DP-01',
    poolCode: 'POOL-EC-MAIN',
    poolName: '华东全渠道高周转调度池',
    sourceLogicalWarehouseIds: ['LW-EC-SH-GOOD', 'LW-EC-SH-PROMO'],
    baseMaterialCode: 'QS-GAN-140W',
    dispatchableQty: 92,
    allocatedQty: 65,
    strategyCode: 'STR-INV-001',
    updatedAt: SEED_TIME,
  },
  {
    id: 'DP-02',
    poolCode: 'POOL-SC-LIVE',
    poolName: '华南直播与私域弹性调度池',
    sourceLogicalWarehouseIds: ['LW-SC-SZ-GOOD', 'LW-SC-SZ-PROMO'],
    baseMaterialCode: 'QS-DOCK-USB4',
    dispatchableQty: 47,
    allocatedQty: 32,
    strategyCode: 'STR-INV-001',
    updatedAt: SEED_TIME,
  },
  {
    id: 'DP-03',
    poolCode: 'POOL-ALL-B2B',
    poolName: '经销商代发共享配额调度池',
    sourceLogicalWarehouseIds: ['LW-EC-SH-GOOD', 'LW-SC-SZ-GOOD'],
    baseMaterialCode: 'QS-HUB-MINI',
    dispatchableQty: 275,
    allocatedQty: 80,
    strategyCode: 'STR-INV-001',
    updatedAt: SEED_TIME,
  },
];

export const SEED_INVENTORY_LEDGERS: InventoryLedger[] = [
  {
    id: 'LDG-001',
    ledgerNo: 'IL-20261212-0001',
    eventType: 'PURCHASE_INBOUND',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: 60,
    deltaReserved: 0,
    deltaFrozen: 0,
    deltaInTransit: -60,
    afterOnHand: 122,
    afterAvailable: 112,
    afterReserved: 0,
    afterFrozen: 10,
    refDoc: { docType: 'PURCHASE_ORDER', docId: 'po-01', docNo: 'PO-20261210-0001', label: '采购入库' },
    remark: '硅能微电子140W氮化镓采购入库完成',
    operator: '赵海峰',
    createdAt: '2026-12-12T16:30:00+08:00',
  },
  {
    id: 'LDG-002',
    ledgerNo: 'IL-20261214-0002',
    eventType: 'MANUAL_FREEZE',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: 0,
    deltaReserved: 0,
    deltaFrozen: 10,
    deltaInTransit: 0,
    afterOnHand: 112,
    afterAvailable: 102,
    afterReserved: 0,
    afterFrozen: 10,
    refDoc: { docType: 'STOCK_DOC', docId: 'stk-01', docNo: 'STK-20261214-0001', label: '人工预占单' },
    remark: '华东政企大客户备货冻结10件',
    operator: '赵海峰',
    createdAt: '2026-12-14T10:30:00+08:00',
  },
  {
    id: 'LDG-003',
    ledgerNo: 'IL-20261215-0003',
    eventType: 'GOOD_TO_DEFECTIVE',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: -2,
    deltaReserved: 0,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 110,
    afterAvailable: 100,
    afterReserved: 0,
    afterFrozen: 10,
    refDoc: { docType: 'STOCK_DOC', docId: 'stk-02', docNo: 'STK-20261215-0002', label: '正转次单' },
    remark: '外包装压损正转次扣减正品仓2件',
    operator: '郑子墨',
    createdAt: '2026-12-15T11:35:00+08:00',
  },
  {
    id: 'LDG-004',
    ledgerNo: 'IL-20261215-0004',
    eventType: 'GOOD_TO_DEFECTIVE',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-DEFECT',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: 2,
    deltaReserved: 0,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 3,
    afterAvailable: 3,
    afterReserved: 0,
    afterFrozen: 0,
    refDoc: { docType: 'STOCK_DOC', docId: 'stk-02', docNo: 'STK-20261215-0002', label: '正转次单' },
    remark: '外包装压损正转次入残次仓2件（实体仓总量净增0）',
    operator: '郑子墨',
    createdAt: '2026-12-15T11:35:00+08:00',
  },
  {
    id: 'LDG-005',
    ledgerNo: 'IL-20261215-0005',
    eventType: 'PURCHASE_IN_TRANSIT',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-PB-20K',
    deltaOnHand: 0,
    deltaReserved: 0,
    deltaFrozen: 0,
    deltaInTransit: 60,
    afterOnHand: 18,
    afterAvailable: 18,
    afterReserved: 0,
    afterFrozen: 0,
    refDoc: { docType: 'PURCHASE_ORDER', docId: 'po-02', docNo: 'PO-20261215-0001', label: '采购在途' },
    remark: '新动力能源20000mAh移动电源60件已发货在途',
    operator: '赵海峰',
    createdAt: '2026-12-15T15:00:00+08:00',
  },
  {
    id: 'LDG-006',
    ledgerNo: 'IL-20261215-0006',
    eventType: 'RETURN_GOOD_INBOUND',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-MAG-QI2',
    deltaOnHand: 2,
    deltaReserved: 0,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 46,
    afterAvailable: 40,
    afterReserved: 2,
    afterFrozen: 4,
    refDoc: { docType: 'RETURN_QC', docId: 'qc-02', docNo: 'RMA-20261215-0002', label: '退货良品入库' },
    remark: '退货质检SN核验通过，2件Qi2无线充恢复正品可售库存',
    operator: '郑子墨',
    createdAt: '2026-12-15T16:40:00+08:00',
  },
  {
    id: 'LDG-007',
    ledgerNo: 'IL-20261215-0007',
    eventType: 'SALE_OUTBOUND',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: -1,
    deltaReserved: -1,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 110,
    afterAvailable: 82,
    afterReserved: 18,
    afterFrozen: 10,
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-10', docNo: 'FO-20261216-0010', label: '礼盒发货出库' },
    remark: '商旅礼盒订单 SO-20261216-0016 华东WMS扫描 SN-QSGAN140-2612-90001 出库实扣',
    operator: 'WMS_CALLBACK',
    createdAt: '2026-12-15T17:20:00+08:00',
  },
  {
    id: 'LDG-008',
    ledgerNo: 'IL-20261216-0008',
    eventType: 'RESERVE_RELEASE',
    physicalWarehouseId: 'WH-ST-BJ',
    logicalWarehouseId: 'LW-ST-BJ-GOOD',
    baseMaterialCode: 'QS-DOCK-USB4',
    deltaOnHand: 0,
    deltaReserved: -1,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 6,
    afterAvailable: 6,
    afterReserved: 0,
    afterFrozen: 0,
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-06', docNo: 'FO-20261216-0006', label: '门店拒单释库' },
    remark: '北京三里屯店缺货拒单，自动释放门店逻辑仓预占并重派华北区域仓',
    operator: 'SYSTEM_ENGINE',
    createdAt: '2026-12-16T08:12:00+08:00',
  },
  {
    id: 'LDG-009',
    ledgerNo: 'IL-20261216-0009',
    eventType: 'ORDER_RESERVE',
    physicalWarehouseId: 'WH-NC-BJ',
    logicalWarehouseId: 'LW-NC-BJ-GOOD',
    baseMaterialCode: 'QS-DOCK-USB4',
    deltaOnHand: 0,
    deltaReserved: 1,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 34,
    afterAvailable: 33,
    afterReserved: 1,
    afterFrozen: 0,
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-07', docNo: 'FO-20261216-0007', label: '重派大仓预占' },
    remark: '门店熔断重派接棒，华北区域仓自动预占 QS-DOCK-USB4 × 1',
    operator: 'SYSTEM_ENGINE',
    createdAt: '2026-12-16T08:12:05+08:00',
  },
  {
    id: 'LDG-010',
    ledgerNo: 'IL-20261216-0010',
    eventType: 'TRANSFER_OUT',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: -10,
    deltaReserved: -10,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 110,
    afterAvailable: 82,
    afterReserved: 18,
    afterFrozen: 10,
    refDoc: { docType: 'TRANSFER_ORDER', docId: 'tr-01', docNo: 'TR-20261216-0001', label: '智能排车调拨出库' },
    remark: '调拨单 TR-20261216-0001 华东中心仓出库发往上海静安体验店',
    operator: '赵海峰',
    createdAt: '2026-12-16T08:45:00+08:00',
  },
  {
    id: 'LDG-011',
    ledgerNo: 'IL-20261216-0011',
    eventType: 'ORDER_RESERVE',
    physicalWarehouseId: 'WH-EC-SH',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    baseMaterialCode: 'QS-GAN-140W',
    deltaOnHand: 0,
    deltaReserved: 12,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 110,
    afterAvailable: 82,
    afterReserved: 18,
    afterFrozen: 10,
    refDoc: { docType: 'SALES_ORDER', docId: 'ord-04', docNo: 'SO-20261216-0004', label: '疑似黄牛复审预占' },
    remark: '复审单 SO-20261216-0004 暂锁12件库存待人工风控核实',
    operator: 'SYSTEM_ENGINE',
    createdAt: '2026-12-16T09:20:00+08:00',
  },
  {
    id: 'LDG-012',
    ledgerNo: 'IL-20261216-0012',
    eventType: 'ORDER_RESERVE',
    physicalWarehouseId: 'WH-SC-SZ',
    logicalWarehouseId: 'LW-SC-SZ-GOOD',
    baseMaterialCode: 'QS-GIFT-BAG',
    deltaOnHand: 0,
    deltaReserved: 1,
    deltaFrozen: 0,
    deltaInTransit: 0,
    afterOnHand: 150,
    afterAvailable: 149,
    afterReserved: 1,
    afterFrozen: 0,
    refDoc: { docType: 'SALES_ORDER', docId: 'ord-11', docNo: 'SO-20261216-0011', label: 'GWP赠品预占' },
    remark: '命中前50名加赠规则(第18名)，自动预占定制收纳包1件',
    operator: 'SYSTEM_ENGINE',
    createdAt: '2026-12-16T09:42:00+08:00',
  },
];

export const SEED_SN_LEDGERS: SnLedgerEvent[] = [
  {
    id: 'SNL-01',
    snCode: 'SN-QSGAN140-2612-90001',
    baseMaterialCode: 'QS-GAN-140W',
    fromStatus: 'IN_STOCK',
    toStatus: 'SHIPPED',
    warehouseId: 'WH-EC-SH',
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-10', docNo: 'FO-20261216-0010', label: '礼盒发货单' },
    operator: 'WMS_CALLBACK',
    note: '华东仓扫码绑定商旅礼盒订单出库',
    createdAt: '2026-12-15T17:20:00+08:00',
  },
  {
    id: 'SNL-02',
    snCode: 'SN-QSDOCK4-2612-90002',
    baseMaterialCode: 'QS-DOCK-USB4',
    fromStatus: 'IN_STOCK',
    toStatus: 'SHIPPED',
    warehouseId: 'WH-SC-SZ',
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-11', docNo: 'FO-20261216-0011', label: '大仓发货单' },
    operator: 'WMS_CALLBACK',
    note: '华南仓出库交付顺丰快递，后续发生仅退款已转追回单 RC-20261216-0001',
    createdAt: '2026-12-15T19:10:00+08:00',
  },
  {
    id: 'SNL-03',
    snCode: 'SN-QSGAN140-FAKE-88991',
    baseMaterialCode: 'QS-GAN-140W',
    fromStatus: 'NEW',
    toStatus: 'VOID',
    warehouseId: 'WH-EC-SH',
    refDoc: { docType: 'RETURN_QC', docId: 'qc-01', docNo: 'RMA-20261216-0001', label: '退货质检单' },
    operator: '郑子墨',
    note: '退回SN与原出库SN(SN-QSGAN140-2612-90003)不符，疑似调包永久标异锁死',
    createdAt: '2026-12-16T08:30:00+08:00',
  },
  {
    id: 'SNL-04',
    snCode: 'SN-QSDOCK4-2612-90006',
    baseMaterialCode: 'QS-DOCK-USB4',
    fromStatus: 'SHIPPED',
    toStatus: 'RETURNED_QC',
    warehouseId: 'WH-EC-SH',
    refDoc: { docType: 'AFTER_SALES', docId: 'as-03', docNo: 'AS-20261216-0003', label: '退货退款单' },
    operator: 'WMS_CALLBACK',
    note: '退货包裹到达华东仓已扫码收货，待逐单质检核验',
    createdAt: '2026-12-16T09:10:00+08:00',
  },
  {
    id: 'SNL-05',
    snCode: 'SN-QSMAGQI2-2612-00001',
    baseMaterialCode: 'QS-MAG-QI2',
    fromStatus: 'RETURNED_QC',
    toStatus: 'IN_STOCK',
    warehouseId: 'WH-EC-SH',
    refDoc: { docType: 'RETURN_QC', docId: 'qc-02', docNo: 'RMA-20261215-0002', label: '退货质检单' },
    operator: '郑子墨',
    note: 'SN核验一致且未拆封良品，恢复华东正品仓可售状态',
    createdAt: '2026-12-15T16:40:00+08:00',
  },
];

export const SEED_BATCH_LEDGERS: BatchLedgerEvent[] = [
  {
    id: 'BATL-01',
    batchNo: 'LOT-PB20K-260130',
    baseMaterialCode: 'QS-PB-20K',
    warehouseId: 'WH-EC-SH',
    eventType: 'PURCHASE_INBOUND',
    deltaQty: 6,
    afterQty: 6,
    refDoc: { docType: 'STOCK_DOC', docId: 'stk-05', docNo: 'STK-20261212-0005', label: '初期结存导入' },
    operator: 'SYSTEM_SEED',
    createdAt: '2026-12-01T09:00:00+08:00',
  },
  {
    id: 'BATL-02',
    batchNo: 'LOT-PB20K-261015',
    baseMaterialCode: 'QS-PB-20K',
    warehouseId: 'WH-EC-SH',
    eventType: 'MANUAL_FREEZE',
    deltaQty: 0,
    afterQty: 4,
    refDoc: { docType: 'STOCK_DOC', docId: 'stk-04', docNo: 'STK-20261215-0004', label: '批次质量扣留' },
    operator: '郑子墨',
    createdAt: '2026-12-15T14:10:00+08:00',
  },
  {
    id: 'BATL-03',
    batchNo: 'LOT-MAG-260610',
    baseMaterialCode: 'QS-MAG-QI2',
    warehouseId: 'WH-EC-SH',
    eventType: 'TRANSFER_OUT',
    deltaQty: -8,
    afterQty: 18,
    refDoc: { docType: 'TRANSFER_ORDER', docId: 'tr-01', docNo: 'TR-20261216-0001', label: 'FEFO先到期先出调拨' },
    operator: '赵海峰',
    createdAt: '2026-12-16T08:45:00+08:00',
  },
  {
    id: 'BATL-04',
    batchNo: 'LOT-PB20K-260901',
    baseMaterialCode: 'QS-PB-20K',
    warehouseId: 'WH-SC-SZ',
    eventType: 'SALE_OUTBOUND',
    deltaQty: -2,
    afterQty: 12,
    refDoc: { docType: 'FULFILLMENT', docId: 'fo-17', docNo: 'FO-20261214-0017', label: '销售出库' },
    operator: 'WMS_CALLBACK',
    createdAt: '2026-12-14T10:20:00+08:00',
  },
];
