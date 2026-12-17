import type { InventorySixMetrics } from '@/types/inventory';
import type { LogicalWarehouseType } from '@/types/master';

export type { InventorySixMetrics, LogicalWarehouseType };

export interface SkuOptionItem {
  sku: string;
  name: string;
  spec?: string;
  isSnManaged?: boolean;
  isBatchManaged?: boolean;
  isGift?: boolean;
  isVirtual?: boolean;
}

export interface PhysicalWarehouseNode {
  id: string;
  code: string;
  name: string;
  region: string;
  metrics: InventorySixMetrics;
  snCount?: number;
  batchCount?: number;
  nearExpiryCount?: number;
}

export interface LogicalWarehouseNode {
  id: string;
  code?: string;
  physicalWarehouseId: string;
  name: string;
  logicalType: LogicalWarehouseType;
  sellable?: boolean;
  metrics: InventorySixMetrics;
}

export interface ChannelRatioNode {
  id: string;
  logicalWarehouseId: string;
  /** 业务渠道/店铺编码（如 SHOP-TM-01），作为 onUpdateChannelRatios 的键 */
  channelCode: string;
  channelName: string;
  /** 百分比 0~100，同一逻辑仓下各渠道比例之和强制等于 100% */
  ratioPercent: number;
  allocatedAvailable: number;
  syncStrategyLabel: string;
  poolName?: string;
}

export type ShopMirrorSyncStatus = 'SYNCED' | 'PENDING' | 'WARNING' | 'FAILED';

export interface ShopMirrorNode {
  id: string;
  channelNodeId: string;
  shopId?: string;
  shopName: string;
  platform: string;
  mirrorQty: number;
  safetyStockQty?: number;
  ladderFactor?: number;
  autoSyncEnabled?: boolean;
  lastSyncedAt: string;
  syncStatus: ShopMirrorSyncStatus;
  failReason?: string;
}

export interface L0DrilldownTarget {
  level: 'L1_PHYSICAL' | 'L2_LOGICAL';
  warehouseId: string;
  warehouseName: string;
  warehouseCode?: string;
  sku: string;
}

export type SelectedTopologyNode =
  | { layer: 'L1'; id: string }
  | { layer: 'L2'; id: string }
  | { layer: 'L3'; id: string }
  | { layer: 'L4'; id: string };

export const LOGICAL_WAREHOUSE_TYPE_META: Record<
  LogicalWarehouseType,
  { label: string; tone: 'success' | 'special' | 'danger'; borderAccent: string }
> = {
  GOOD_SUPPLY: {
    label: '正品供货仓',
    tone: 'success',
    borderAccent: 'border-l-emerald-500',
  },
  PROMO_RESERVE: {
    label: '大促备货仓',
    tone: 'special',
    borderAccent: 'border-l-violet-500',
  },
  DEFECTIVE: {
    label: '残次品仓',
    tone: 'danger',
    borderAccent: 'border-l-rose-500',
  },
};

export interface FiveLayerInventoryProps {
  skuOptions: SkuOptionItem[];
  selectedSku: string;
  onSelectSku: (sku: string) => void;
  totalMetrics: InventorySixMetrics;
  physicalWarehouses: PhysicalWarehouseNode[];
  logicalWarehouses: LogicalWarehouseNode[];
  channelRatios: ChannelRatioNode[];
  shopMirrors: ShopMirrorNode[];
  /**
   * 直接编辑某逻辑仓下的渠道分配比例（UI 强制校验合计严格等于 100% 后才触发）
   * @param logicalWarehouseId 所属逻辑仓 ID
   * @param ratios 键为 ChannelRatioNode.channelCode，值为 0~100 百分比（合计=100）
   */
  onUpdateChannelRatios?: (
    logicalWarehouseId: string,
    ratios: Record<string, number>,
  ) => void;
  /** 一键全量重算并同步店铺库存镜像 */
  onRecalcAllMirrors?: () => void;
  /** 手动触发单个店铺库存镜像同步 */
  onSyncShopMirror?: (shopMirrorId: string) => void;
  /** 点击实体仓或逻辑仓下钻查看 L0 批次效期与 SN 唯一码明细 */
  onInspectL0Detail?: (target: L0DrilldownTarget) => void;
  className?: string;
}
