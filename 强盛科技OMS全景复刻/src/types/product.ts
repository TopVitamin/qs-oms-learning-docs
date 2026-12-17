/**
 * 商品中心领域契约（对应 /product/* #10~#17）
 * 基础物料以 QS-* 开头，销售SKU以 SP-* 开头（权威裁定7）
 */

import type { ChannelPlatform } from './master';

export type MaterialCategory =
  | 'FINISHED'
  | 'SEMI_FINISHED'
  | 'ACCESSORY'
  | 'GIFT'
  | 'PACKAGING'
  | 'CONSUMABLE'
  | 'GIFT_BOX'
  | 'VIRTUAL'
  | 'VIRTUAL_CARD';

export type MaterialGiftType = 'NON_GIFT' | 'NORMAL_GIFT' | 'PURCHASED_GIFT';

export type MaterialSaleLifecycle = 'ON_SALE' | 'STOP_SALE' | 'DELISTED';

export type SalesProductType =
  | 'SINGLE'
  | 'BUNDLE'
  | 'VIRTUAL'
  | 'MULTI_CHOICE';

export interface Brand {
  id: string;
  code: string;
  name: string;
  englishName: string;
  originCountry: string;
  status: 'ACTIVE' | 'DISABLED';
}

export interface Category {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  level: 1 | 2 | 3;
  sortOrder: number;
  boundAttributeIds: string[];
  status: 'ACTIVE' | 'DISABLED';
}

export interface ProductAttribute {
  id: string;
  code: string;
  name: string;
  attrScope: 'BASE' | 'SALES';
  inputType: 'TEXT' | 'SINGLE_SELECT' | 'MULTI_SELECT' | 'NUMBER';
  required: boolean;
  options: string[];
  status: 'ACTIVE' | 'DISABLED';
}

export interface PackagingUnit {
  id: string;
  code: string;
  name: string; // 件/盒/套/箱
  baseConversionQty: number;
  status: 'ACTIVE' | 'DISABLED';
}

export interface SemiFinishedBomItem {
  childMaterialCode: string;
  ratioQty: number;
}

export interface BaseMaterial {
  id: string;
  code: string; // 如 'QS-GAN-140W'
  name: string;
  barcode: string;
  spuCode?: string; // 款号
  erpExternalCode?: string; // 外部ERP编码
  specifications?: string; // 物料规格描述
  brandId: string;
  categoryId: string;
  materialType: MaterialCategory;
  giftType?: MaterialGiftType; // 赠品类型：非赠品 / 普通赠品 / 外采赠品
  bbuOrgName?: string; // 销售组织BBU
  sourceSystem?: 'LOCAL' | 'ERP_SYNC' | 'PIM_SYNC'; // 数据来源
  saleLifecycle?: MaterialSaleLifecycle; // 在售 / 停售 / 退市
  isCtrlStore?: boolean; // 是否管控库存
  omnichannelEnabled?: boolean; // 全渠道销售标识
  o2oSalesEnabled?: boolean; // 门店销售标识
  specialScanMode?: 'NONE' | 'RANGE_SCAN' | 'COMPLEX_BARCODE'; // 特殊扫码配置
  colorName?: string; // 外观颜色
  attributeValues?: Record<string, string>; // 动态类目属性值映射（按 category.boundAttributeIds）
  semiFinishedComponents?: SemiFinishedBomItem[]; // 半成品/礼盒组套子物料
  unitName: string;
  snManaged: boolean;
  batchManaged: boolean;
  shelfLifeDays?: number; // 保质期（天）
  warningThresholdDays?: number; // 临期预警天数
  quitStockDays?: number; // 退出可售库存天数
  rejectInboundDays?: number; // 禁收天数
  forbidOutboundDays?: number; // 禁售出库天数
  standardPriceCents: number;
  costPriceCents: number;
  purchasingPriceCents?: number; // 核定采购价
  processingFeeCents?: number; // 委外加工费
  currency?: 'CNY' | 'USD' | 'HKD';
  taxRateBP: number; // 1300(13%) / 600(6%)
  taxItemName?: string; // 开票货物或应税劳务名称
  taxCategoryCode: string; // 19位税收分类编码
  weightGrams: number; // 毛重(g)
  netWeightGrams?: number; // 净重(g)
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
  volumeCm3?: number; // 体积(cm³)
  unitsPerCarton: number;
  cartonsPerPallet: number;
  allocatedWarehouseIds: string[];
  stopInventorySync?: boolean;
  status: 'ACTIVE' | 'DISCONTINUED';
  updatedAt: string;
}

export interface MaterialWarehouseSyncRecord {
  id: string;
  baseMaterialCode: string;
  materialName: string;
  physicalWarehouseId: string;
  wmsSkuCode: string;
  syncStatus: 'SYNCED' | 'PENDING' | 'FAILED';
  failReason?: string;
  lastSyncedAt: string;
}

export interface BarcodeChangeOrder {
  id: string;
  changeNo: string;
  reason: string;
  lines: Array<{
    baseMaterialCode: string;
    oldBarcode: string;
    newBarcode: string;
  }>;
  status: 'DRAFT' | 'PENDING_SYNC' | 'COMPLETED';
  operator: string;
  createdAt: string;
}

export interface BundleComponent {
  baseMaterialCode: string;
  qty: number;
  shareWeight?: number; // 默认按 standardPriceCents * qty 自动计算
  shareRatioBP?: number; // 若手工指定分摊万分比，同套装合计必须为10000
}

export interface SalesProduct {
  id: string;
  skuCode: string; // 如 'SP-BUNDLE-TRAVEL'
  spuCode?: string; // 所属款式号（支撑款式视图/货品视图双模式）
  barcode?: string; // 销售条码
  name: string;
  salesType: SalesProductType;
  brandId?: string;
  categoryId?: string;
  unitName?: string;
  customerCategory?: string; // 客户分类
  operationOrgName?: string; // 运营组织
  taxRateBP?: number;
  taxItemName?: string;
  taxCategoryCode?: string;
  multiChoiceDispatchRule?: 'ORDER_FIXED' | 'MAX_AVAILABLE_FIRST' | 'MIN_COST_FIRST';
  retailPriceCents: number;
  minLimitPriceCents?: number;
  components: BundleComponent[];
  multiChoicePoolCodes?: string[]; // 福袋多选一候选物料
  assignedShopIds: string[];
  assignedStoreIds: string[];
  ignoreComponentPriceSync: boolean;
  status: 'ON_SHELF' | 'OFF_SHELF';
  updatedAt: string;
}

export interface PlatformSkuMapping {
  id: string;
  shopId: string;
  platform: ChannelPlatform;
  platformOuterSkuId: string;
  platformOuterItemId?: string;
  platformTitle: string;
  platformSpecName?: string;
  platformCategoryName?: string;
  platformPriceCents?: number;
  platformStockQty?: number;
  platformShelfStatus?: 'ON_SALE' | 'IN_WAREHOUSE';
  lastPulledAt?: string;
  salesProductSkuCode: string;
  matchStatus: 'MATCHED' | 'UNMAPPED' | 'CONFLICT';
  autoSyncInventory: boolean;
  shopSafetyStockQty: number;
  updatedAt: string;
}

export interface StoreProductListing {
  id: string;
  shopId: string;
  platform: ChannelPlatform;
  salesProductSkuCode: string;
  platformOuterSkuId: string;
  productTitle: string;
  costPriceCents: number;
  tagPriceCents: number;
  salePriceCents: number;
  shelfStatus: 'ON_SALE' | 'IN_STOCK_OFF_SHELF';
  priceSyncStatus: 'SYNCED' | 'PENDING' | 'FAILED';
  autoSyncInventory: boolean;
  hasException: boolean;
  exceptionReason?: string;
  updatedAt: string;
}

export interface PricePolicy {
  id: string;
  code: string;
  name: string;
  policyScope: 'MATERIAL_PRICE' | 'SALES_PRICE';
  targetCode: string; // baseMaterialCode 或 salesProductSkuCode
  shopId?: string;
  regionLabel: string;
  costPriceCents: number;
  salePriceCents: number;
  minLimitPriceCents: number;
  formulaExpression?: string;
  effectiveFrom: string;
  effectiveTo: string;
  auditStatus: 'DRAFT' | 'AUDITED' | 'EXPIRED';
  syncStatus: 'SYNCED' | 'PENDING' | 'FAILED';
  updatedAt: string;
}
