import type { DocumentRef } from '@/types/common';
import type { FulfillmentStatus } from '@/types/fulfillment';
import type {
  SimulatorOrderPreset,
  SimulatorRunReceipt,
  SimulatorScenarioType,
} from '@/types/store';

export type {
  DocumentRef,
  FulfillmentStatus,
  SimulatorOrderPreset,
  SimulatorRunReceipt,
  SimulatorScenarioType,
};

export type StoreRejectSimulationReason = 'OUT_OF_STOCK' | 'ACCEPT_TIMEOUT';
export type RefundInterceptMode = 'WMS_INTERCEPT_SUCCESS' | 'SHIPPED_RECALL';

export interface PendingWmsFulfillmentOption {
  fulfillmentNo: string;
  orderNo: string;
  warehouseName: string;
}

export interface PendingStoreO2oOption {
  fulfillmentNo: string;
  orderNo: string;
  storeName: string;
}

export interface InterceptableOrderOption {
  orderNo: string;
  fulfillmentNo: string;
  status: FulfillmentStatus;
}

export interface BusinessSimulatorProps {
  /** 可选受控开关态（用于与 useUiStore.simulatorOpen 联动） */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  pendingWmsFulfillments: PendingWmsFulfillmentOption[];
  pendingStoreO2oOrders: PendingStoreO2oOption[];
  interceptableOrders: InterceptableOrderOption[];
  recentReceipts: SimulatorRunReceipt[];
  /** 本次会话演练次数（省略时默认取 recentReceipts.length） */
  sessionRunCount?: number;
  onSimulateOrder: (preset: SimulatorOrderPreset) => SimulatorRunReceipt;
  onSimulateWmsOutbound: (fulfillmentNo?: string) => SimulatorRunReceipt;
  onSimulateStoreReject: (
    fulfillmentNo?: string,
    reason?: StoreRejectSimulationReason,
  ) => SimulatorRunReceipt;
  onSimulateRefundIntercept: (
    orderNo?: string,
    mode?: RefundInterceptMode,
  ) => SimulatorRunReceipt;
  onResetAllData: () => void;
  onOpenReceiptDoc: (doc: DocumentRef) => void;
  className?: string;
}

export const ORDER_PRESET_META: Array<{
  value: SimulatorOrderPreset;
  label: string;
  hint: string;
  tone: 'neutral' | 'special' | 'warning' | 'danger' | 'info';
}> = [
  {
    value: 'NORMAL',
    label: '正常标准单',
    hint: '标准单品下单 → 自动审单 → 寻仓预占',
    tone: 'neutral',
  },
  {
    value: 'BUNDLE_SPLIT',
    label: '组合礼盒',
    hint: 'SP-BUNDLE-TRAVEL 按 BOM 拆解与成交价整数分摊',
    tone: 'special',
  },
  {
    value: 'PROMO_TOP_M_GIFT',
    label: '大促前M加赠',
    hint: '实时触发 GWP 赠品策略与名额扣减',
    tone: 'info',
  },
  {
    value: 'SCALPER_SUSPECT',
    label: '疑似黄牛',
    hint: '高频同址异常件数触发防刷拦截转复审',
    tone: 'danger',
  },
  {
    value: 'OUT_OF_STOCK_HOLD',
    label: '缺货Hold',
    hint: '超库存下单触发缺货挂起与转采购提示',
    tone: 'warning',
  },
];

export const FULFILLMENT_STATUS_SHORT_LABEL: Partial<Record<FulfillmentStatus, string>> = {
  CREATED: '待下发',
  DISPATCHED_WMS: '已推WMS',
  PICKING_PACKING: '拣货打包中',
  LABEL_PRINTED: '已打面单',
  STORE_PENDING_ACCEPT: '待门店接单',
  STORE_ACCEPTED: '门店已接单',
  SHIPPED: '已出库发货',
};
