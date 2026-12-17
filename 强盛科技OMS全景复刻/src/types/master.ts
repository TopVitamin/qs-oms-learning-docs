/**
 * 基础中心主数据领域契约（对应 /foundation/* #2~#9）
 */

export type ChannelPlatform =
  | 'TMALL'
  | 'JD'
  | 'DOUYIN'
  | 'WECHAT_MINI'
  | 'OFFLINE_STORE'
  | 'B2B_DEALER';

export type ChannelType = 'PUBLIC' | 'PRIVATE' | 'O2O' | 'DEALER';

export type WarehouseType =
  | 'CENTRAL_WAREHOUSE'
  | 'REGIONAL_WAREHOUSE'
  | 'STORE_WAREHOUSE';

/** 逻辑仓类型（权威裁定6） */
export type LogicalWarehouseType =
  | 'GOOD_SUPPLY'
  | 'PROMO_RESERVE'
  | 'DEFECTIVE';

export interface Company {
  id: string;
  code: string;
  name: string;
  shortName: string;
  creditCode: string;
  procurementMode: 'CENTRALIZED' | 'INDEPENDENT';
  independentAccounting: boolean;
  legalPerson: string;
  taxRateDefaultBP: number;
  status: 'ACTIVE' | 'DISABLED';
  createdAt: string;
}

export interface CompanyOrgNode {
  id: string;
  code: string;
  name: string;
  companyId: string;
  parentId: string | null;
  orgType: 'GROUP' | 'DEPARTMENT' | 'REGION' | 'STORE_TEAM' | 'AUDIT_GROUP';
  leaderName: string;
  memberCount: number;
  sortOrder: number;
  status: 'ACTIVE' | 'DISABLED';
}

export interface Employee {
  id: string;
  employeeNo: string;
  name: string;
  phoneMasked: string;
  phonePlain?: string;
  email: string;
  companyId: string;
  orgIds: string[];
  position: string;
  auditGroupName?: string;
  roleIds: string[];
  joinedAt: string;
  employmentStatus: 'ON_JOB' | 'RESIGNED';
  accountStatus: 'ENABLED' | 'LOCKED';
}

export interface BusinessPartner {
  id: string;
  code: string;
  name: string;
  shortName: string;
  partnerType: 'SUPPLIER' | 'DEALER';
  cooperationMode: 'DIRECT_PURCHASE' | 'CONSIGNMENT' | 'DROPSHIP' | 'WHOLESALE';
  province: string;
  city: string;
  address: string;
  contactName: string;
  contactPhoneMasked: string;
  settlementTerms: 'PREPAID' | 'MONTHLY_30' | 'MONTHLY_60';
  relatedSkuCount: number;
  status: 'ACTIVE' | 'DISABLED';
}

export interface CustomerProfile {
  id: string;
  customerNo: string;
  nickname: string;
  name: string;
  phoneMasked: string;
  platform: ChannelPlatform;
  memberLevel: 'NORMAL' | 'SILVER' | 'GOLD' | 'BLACK_GOLD';
  totalOrderCount: number;
  totalSpentCents: number;
  isRiskListed: boolean;
  lastOrderAt: string;
}

export interface Shop {
  id: string;
  code: string;
  externalShopCode?: string; // 外部平台店铺编码/SellerId
  name: string;
  platform: ChannelPlatform;
  channelType: ChannelType;
  businessMode: 'SELF_OPERATED' | 'POP_FLAGSHIP' | 'LIVE_COMMERCE' | 'O2O_RETAIL' | 'B2B_DROP';
  companyId: string;
  boundLogicalWarehouseIds: string[];
  defaultPhysicalWarehouseId: string;
  defaultReturnWarehouseId?: string; // 默认售后退货仓
  channelRatio: number; // 0~1，例 1.0 / 0.8 / 0.6
  commissionRateBP: number; // 万分比基点，如 250 = 2.50%
  cutoffTime: string; // 如 '16:00'
  orderSyncEnabled?: boolean; // 自动拉单开关
  orderSyncStartAt?: string; // 拉单起始时间
  contactName?: string; // 店铺运营负责人
  authStatus: 'AUTHORIZED' | 'EXPIRING_SOON' | 'EXPIRED';
  authExpireAt: string;
  status: 'ACTIVE' | 'PAUSED';
}

export interface StoreOutlet {
  id: string;
  code: string;
  name: string;
  shopId: string;
  physicalWarehouseId: string;
  province: string;
  city: string;
  district: string;
  address: string;
  managerName: string;
  contactPhone: string;
  businessHours: string;
  o2oEnabled: boolean;
  pickupEnabled: boolean;
  acceptSlaMinutes: number; // 权威裁定8：默认15分钟
  maxConcurrentOrders: number; // 默认30单
  fallbackCentralWarehouseId: string;
  terminalCode: string;
  status: 'OPEN' | 'CLOSED_TEMP';
}

export interface PhysicalWarehouse {
  id: string;
  code: string;
  externalWmsWarehouseCode?: string; // 外部WMS仓库编码
  platformWarehouseCode?: string; // 平台协同仓编码（如菜鸟/京配）
  name: string;
  type: WarehouseType;
  regionGroup: 'EAST_CHINA' | 'NORTH_CHINA' | 'SOUTH_CHINA' | 'STORE_O2O';
  province: string;
  city: string;
  address: string;
  zipCode?: string;
  contactName: string;
  contactPhone?: string;
  returnReceiverName?: string;
  returnPhone?: string;
  returnAddress?: string;
  storeOutletId?: string;
  wmsEnabled: boolean;
  wmsVendorCode?: string;
  dailyOutboundPalletCapacity: number; // 华东40 / 华南35 / 华北25 / 门店6
  maxDailyOrderCapacity?: number; // 单日最大订单产能上限
  maxConcurrentOrders?: number;
  acceptSlaMinutes?: number;
  defaultCarrierCode: string;
  status: 'ACTIVE' | 'MAINTENANCE';
}

export interface LogicalWarehouse {
  id: string;
  code: string;
  name: string;
  physicalWarehouseId: string;
  logicalType: LogicalWarehouseType;
  sellable: boolean;
  priority: number;
  dispatchPoolEnabled?: boolean;
  status: 'ACTIVE' | 'DISABLED';
}

export interface RegionalWarehouse {
  id: string;
  code: string;
  name: string;
  shopIds: string[];
  coveredProvinces: string[];
  judgeMode: 'PRIORITY_FIRST' | 'DEPTH_FIRST';
  status: 'ACTIVE' | 'DISABLED';
}

export interface RegionWarehouseRule {
  id: string;
  regionalWarehouseId?: string;
  shopId?: string;
  province: string;
  city?: string;
  logicalWarehouseId: string;
  physicalWarehouseId: string;
  priority: number;
  estimatedTransitHours: number;
  judgeMode: 'PRIORITY_FIRST' | 'DEPTH_FIRST';
}

export interface LogisticsCarrier {
  id: string;
  code: string; // 'SF' | 'JD_LOGISTICS' | 'ZTO' | 'YTO' | 'DADA_O2O'
  name: string;
  serviceType: 'EXPRESS' | 'INTRA_CITY' | 'TRUNK_FREIGHT';
  platformCodeMap: Partial<Record<ChannelPlatform, string>>;
  supportedWarehouseIds: string[];
  suspendedProvinces: string[]; // 停运黑名单省市
  baseFreightCents: number;
  extraKgFreightCents: number;
  status: 'ACTIVE' | 'DISABLED';
}

export interface AdminRegionNode {
  code: string;
  name: string;
  level: 'PROVINCE' | 'CITY' | 'DISTRICT' | 'STREET';
  parentCode: string | null;
  sortOrder: number;
  enabled: boolean;
}

export interface TagGroup {
  id: string;
  code: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface TagDefinition {
  id: string;
  code: string; // 如 'TAG_HIGH_VALUE' | 'TAG_SCALPER_SUSPECT'
  name: string;
  groupId: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'special';
  tagType: 'STATIC' | 'DYNAMIC';
  isExceptionTag: boolean;
  applyTargets: Array<'SALES_ORDER' | 'FULFILLMENT' | 'AFTER_SALES' | 'CUSTOMER'>;
  builtIn: boolean;
  enabled: boolean;
}

export type ReasonDictCategory =
  | 'HOLD'
  | 'CANCEL'
  | 'STORE_REJECT'
  | 'AFTERSALES'
  | 'SCRAP'
  | 'INTERCEPT'
  | 'DEFECT_GRADE';

export interface ReasonDictionary {
  id: string;
  category: ReasonDictCategory;
  code: string;
  label: string;
  autoReportShortage?: boolean;
  requiresNote?: boolean;
  builtIn: boolean;
  enabled: boolean;
  sortOrder: number;
}
