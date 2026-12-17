import { useCallback, useState } from 'react';
import { Eye, EyeOff, Flag } from 'lucide-react';
import { StatusPill, type StatusTone } from '@/components/ui';
import {
  formatDateTime,
  formatNumber,
  maskAddress,
  maskName,
  maskPhone,
} from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  ChannelPlatform,
  FulfillmentStatus,
  OmsAction,
  OmsStoreState,
  SalesOrder,
  SalesOrderStatus,
  SalesOrderType,
  SellerFlagColor,
  TagDefinition,
} from '@/types';

// ==================== 13态销售订单状态元数据 ====================

export const ORDER_STATUS_META: Record<
  SalesOrderStatus,
  { label: string; shortLabel: string; tone: StatusTone }
> = {
  PENDING_AUDIT: { label: '待审核', shortLabel: '待审', tone: 'info' },
  HOLD: { label: 'Hold暂存', shortLabel: 'Hold', tone: 'warning' },
  EXCEPTION: { label: '异常拦截', shortLabel: '异常', tone: 'danger' },
  REAUDIT: { label: '待复审', shortLabel: '复审', tone: 'warning' },
  OUT_OF_STOCK: { label: '缺货挂起', shortLabel: '缺货', tone: 'danger' },
  AUDITED: { label: '已审核', shortLabel: '已审', tone: 'success' },
  PENDING_ROUTING: { label: '待寻仓', shortLabel: '待寻仓', tone: 'info' },
  ROUTED: { label: '已寻仓', shortLabel: '已寻仓', tone: 'info' },
  PENDING_SHIPMENT: { label: '待发货', shortLabel: '待发货', tone: 'info' },
  PARTIALLY_SHIPPED: { label: '部分发货', shortLabel: '部分发', tone: 'warning' },
  SHIPPED: { label: '已发货', shortLabel: '已发货', tone: 'success' },
  COMPLETED: { label: '已完成', shortLabel: '已完成', tone: 'success' },
  CANCELLED: { label: '已取消', shortLabel: '已取消', tone: 'neutral' },
};

export const FULFILLMENT_STATUS_META: Record<
  FulfillmentStatus,
  { label: string; tone: StatusTone }
> = {
  CREATED: { label: '待下发WMS', tone: 'info' },
  DISPATCHED_WMS: { label: '已下发WMS', tone: 'info' },
  PICKING_PACKING: { label: '拣货打包中', tone: 'info' },
  LABEL_PRINTED: { label: '已打单待称重', tone: 'special' },
  STORE_PENDING_ACCEPT: { label: '待门店接单', tone: 'warning' },
  STORE_ACCEPTED: { label: '门店已接单', tone: 'info' },
  STORE_READY_PICKUP: { label: '待到店自提', tone: 'special' },
  STORE_REJECTED: { label: '门店已拒单', tone: 'danger' },
  STORE_TIMEOUT: { label: '门店接单超时', tone: 'danger' },
  REROUTED_CLOSED: { label: '熔断已改派', tone: 'neutral' },
  VIRTUAL_ISSUED: { label: '卡券已发码', tone: 'special' },
  SHIPPED: { label: '已出库发货', tone: 'success' },
  CANCEL_REQUESTED: { label: '拦截撤单中', tone: 'warning' },
  CANCELLED: { label: '已撤销', tone: 'neutral' },
  INTERCEPT_FAILED_SHIPPED: { label: '已出库转追回', tone: 'danger' },
};

export const ORDER_TYPE_META: Record<
  SalesOrderType,
  { label: string; tone: StatusTone }
> = {
  NORMAL: { label: '普通零售', tone: 'neutral' },
  PRESALE_DEPOSIT: { label: '定金预售', tone: 'special' },
  PRESALE_FULL: { label: '全款预售', tone: 'special' },
  EXCHANGE: { label: '换货补发', tone: 'info' },
  RESHIP: { label: '售后补寄', tone: 'warning' },
  O2O_PICKUP: { label: '门店自提', tone: 'special' },
  DEALER_DROP: { label: '经销代发', tone: 'info' },
};

export const PLATFORM_LABELS: Record<ChannelPlatform, string> = {
  TMALL: '天猫旗舰店',
  JD: '京东自营',
  DOUYIN: '抖音直播间',
  WECHAT_MINI: '官网小程序',
  OFFLINE_STORE: '线下体验店',
  B2B_DEALER: '经销商渠道',
};

export const RECONCILE_STATUS_META: Record<
  SalesOrder['reconciliationStatus'],
  { label: string; tone: StatusTone }
> = {
  UNRECONCILED: { label: '待核销', tone: 'neutral' },
  RECONCILED: { label: '已核销', tone: 'success' },
  DIFF: { label: '核销差异', tone: 'warning' },
};

export const SELLER_FLAG_META: Record<
  SellerFlagColor,
  { label: string; textClass: string; activeBgClass: string }
> = {
  RED: {
    label: '红旗(加急/投诉)',
    textClass: 'text-[#F53F3F]',
    activeBgClass: 'border-[#FFA39E] bg-[#FFF1F0] text-[#CF1322]',
  },
  YELLOW: {
    label: '黄旗(待核实)',
    textClass: 'text-[#FA8C16]',
    activeBgClass: 'border-[#FFD591] bg-[#FFF7E6] text-[#D46B08]',
  },
  GREEN: {
    label: '绿旗(正常放行)',
    textClass: 'text-[#00B42A]',
    activeBgClass: 'border-[#B7EB8F] bg-[#F6FFED] text-[#389E0D]',
  },
  BLUE: {
    label: '蓝旗(企业/发票)',
    textClass: 'text-[#1664FF]',
    activeBgClass: 'border-[#91CAFF] bg-[#EEF4FF] text-[#0958D9]',
  },
  PURPLE: {
    label: '紫旗(VIP定制)',
    textClass: 'text-[#597EF7]',
    activeBgClass: 'border-[#ADC6FF] bg-[#F0F5FF] text-[#1D39C4]',
  },
};

export function SellerFlagBadge({
  color,
  remark,
}: {
  color?: SellerFlagColor;
  remark?: string;
}) {
  if (!color) {
    return remark ? (
      <span
        className="inline-block max-w-[110px] truncate text-[11px] text-[#6B7785]"
        title={remark}
      >
        {remark}
      </span>
    ) : (
      <span className="text-[11px] text-[#BFBFBF]">-</span>
    );
  }
  const meta = SELLER_FLAG_META[color];
  return (
    <span
      className="inline-flex max-w-[130px] items-center gap-1 whitespace-nowrap"
      title={remark ? `${meta.label}：${remark}` : meta.label}
    >
      <Flag className={`size-3.5 shrink-0 fill-current ${meta.textClass}`} />
      {remark && (
        <span className="truncate text-[11px] text-[#4E5969]">{remark}</span>
      )}
    </span>
  );
}

export const TO_SHIP_STATUSES: SalesOrderStatus[] = [
  'AUDITED',
  'PENDING_ROUTING',
  'ROUTED',
  'PENDING_SHIPMENT',
  'PARTIALLY_SHIPPED',
];

// ==================== 统一动作分发与提示 Hook ====================

export function useOrderDispatch() {
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const runAction = useCallback(
    <T = unknown,>(
      action: OmsAction,
      options?: {
        successTitle?: string;
        errorTitle?: string;
        silent?: boolean;
      },
    ): ActionResult<T> => {
      const res = dispatch<T>(action);
      if (!options?.silent) {
        if (res.ok) {
          pushToast({
            tone: 'success',
            title: options?.successTitle ?? '操作已执行',
            description: res.message,
            actionLabel: res.primaryDoc ? '查看单据' : undefined,
            actionDoc: res.primaryDoc,
          });
        } else {
          pushToast({
            tone: 'error',
            title: options?.errorTitle ?? '操作被业务规则拦截',
            description: res.message,
          });
        }
      }
      return res;
    },
    [dispatch, pushToast],
  );

  const runBatch = useCallback(
    (
      actions: Array<{ label: string; action: OmsAction }>,
      title: string,
    ): {
      okCount: number;
      failCount: number;
      errors: string[];
      succeededIndices: number[];
    } => {
      let okCount = 0;
      const errors: string[] = [];
      const succeededIndices: number[] = [];
      let lastDoc = undefined as ActionResult['primaryDoc'];

      actions.forEach((item, idx) => {
        const res = dispatch(item.action);
        if (res.ok) {
          okCount += 1;
          succeededIndices.push(idx);
          if (res.primaryDoc) lastDoc = res.primaryDoc;
        } else {
          errors.push(`${item.label}：${res.message}`);
        }
      });

      if (errors.length === 0) {
        pushToast({
          tone: 'success',
          title: `${title}成功`,
          description: `共成功处理 ${okCount} 笔单据`,
          actionLabel: lastDoc && okCount === 1 ? '查看单据' : undefined,
          actionDoc: okCount === 1 ? lastDoc : undefined,
        });
      } else if (okCount > 0) {
        pushToast({
          tone: 'warning',
          title: `${title}部分完成（成功 ${okCount} / 拦截 ${errors.length}）`,
          description: errors.slice(0, 2).join('；'),
          durationMs: 6500,
        });
      } else {
        pushToast({
          tone: 'error',
          title: `${title}全部被拦截（${errors.length} 笔）`,
          description: errors.slice(0, 2).join('；'),
          durationMs: 6500,
        });
      }

      return { okCount, failCount: errors.length, errors, succeededIndices };
    },
    [dispatch, pushToast],
  );

  return { runAction, runBatch, pushToast };
}

/**
 * 持久化更新非状态机辅助字段（如未发货单地址/备注修正、Hold自动释放时间延期、未推仓赠品调整、合同号回写）
 * 严格遵循规范：严禁触碰库存六口径与核心状态机跃迁，仅作元数据补充并通过 importSnapshotJson 持久化与审计留痕
 */
export function commitOrderMetadataPatch(
  mutator: (draft: OmsStoreState) => { ok: boolean; message: string; auditSummary?: string; orderId?: string; orderNo?: string },
  operator = '订单运营',
): { ok: boolean; message: string } {
  const store = useOmsStore.getState();
  const snapshot = structuredClone(extractOmsState(store));
  const outcome = mutator(snapshot);
  if (!outcome.ok) {
    return { ok: false, message: outcome.message };
  }
  if (outcome.auditSummary) {
    snapshot.ops.auditLogs.unshift({
      id: `aud-meta-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      module: 'orders',
      action: 'ORDER_METADATA_UPDATE',
      operator,
      refDoc:
        outcome.orderId && outcome.orderNo
          ? {
              docType: 'SALES_ORDER',
              docId: outcome.orderId,
              docNo: outcome.orderNo,
              label: '销售订单',
            }
          : undefined,
      summary: outcome.auditSummary,
      createdAt: new Date().toISOString(),
    });
  }
  const importRes = store.importSnapshotJson(JSON.stringify({ data: snapshot }));
  if (!importRes.ok) {
    return { ok: false, message: importRes.message };
  }
  return { ok: true, message: outcome.message };
}

// ==================== 智能中文地址文本解析器 ====================

export interface ParsedAddressResult {
  receiverName?: string;
  phone?: string;
  province?: string;
  city?: string;
  district?: string;
  address?: string;
}

const MUNICIPALITIES = ['北京市', '上海市', '天津市', '重庆市'];

const PROVINCE_NORMALIZE: Array<{ match: RegExp; canonical: string; isMunicipality?: boolean }> = [
  { match: /北京市?/, canonical: '北京市', isMunicipality: true },
  { match: /上海市?/, canonical: '上海市', isMunicipality: true },
  { match: /天津市?/, canonical: '天津市', isMunicipality: true },
  { match: /重庆市?/, canonical: '重庆市', isMunicipality: true },
  { match: /广东省?/, canonical: '广东省' },
  { match: /浙江省?/, canonical: '浙江省' },
  { match: /江苏省?/, canonical: '江苏省' },
  { match: /湖北省?/, canonical: '湖北省' },
  { match: /四川省?/, canonical: '四川省' },
  { match: /福建省?/, canonical: '福建省' },
  { match: /山东省?/, canonical: '山东省' },
  { match: /河南省?/, canonical: '河南省' },
  { match: /湖南省?/, canonical: '湖南省' },
  { match: /安徽省?/, canonical: '安徽省' },
  { match: /河北省?/, canonical: '河北省' },
  { match: /陕西省?/, canonical: '陕西省' },
  { match: /辽宁省?/, canonical: '辽宁省' },
  { match: /西藏(?:自治区)?/, canonical: '西藏自治区' },
  { match: /新疆(?:维吾尔自治区)?/, canonical: '新疆维吾尔自治区' },
  { match: /广西(?:壮族自治区)?/, canonical: '广西壮族自治区' },
  { match: /内蒙古(?:自治区)?/, canonical: '内蒙古自治区' },
  { match: /宁夏(?:回族自治区)?/, canonical: '宁夏回族自治区' },
];

const CITY_TO_PROVINCE: Record<string, string> = {
  深圳市: '广东省',
  广州市: '广东省',
  东莞市: '广东省',
  佛山市: '广东省',
  杭州市: '浙江省',
  宁波市: '浙江省',
  温州市: '浙江省',
  南京市: '江苏省',
  苏州市: '江苏省',
  无锡市: '江苏省',
  武汉市: '湖北省',
  成都市: '四川省',
  拉萨市: '西藏自治区',
  厦门市: '福建省',
  福州市: '福建省',
  济南市: '山东省',
  青岛市: '山东省',
};

export function parseChineseAddressText(rawText: string): ParsedAddressResult {
  const cleaned = rawText
    .replace(/收货人[:：]?|收件人[:：]?|联系人[:：]?|姓名[:：]?|手机(?:号|号码)?[:：]?|电话[:：]?|地址[:：]?|详细地址[:：]?/g, ' ')
    .replace(/[，,、；;|\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return {};

  let rest = cleaned;
  const result: ParsedAddressResult = {};

  // 1. 提取11位手机号
  const phoneMatch = rest.match(/(?<!\d)(1[3-9]\d{9})(?!\d)/);
  if (phoneMatch) {
    result.phone = phoneMatch[1];
    rest = rest.replace(phoneMatch[1], ' ').replace(/\s+/g, ' ').trim();
  }

  // 2. 尝试识别省/直辖市
  let provinceStartIdx = -1;
  let matchedProvinceText = '';
  let isMunicipality = false;

  for (const item of PROVINCE_NORMALIZE) {
    const m = rest.match(item.match);
    if (m && m.index !== undefined) {
      if (provinceStartIdx === -1 || m.index < provinceStartIdx) {
        provinceStartIdx = m.index;
        matchedProvinceText = m[0];
        result.province = item.canonical;
        isMunicipality = Boolean(item.isMunicipality);
      }
    }
  }

  // 若未写省份但直接写了常见城市名（如“深圳市南山区...”）
  if (!result.province) {
    for (const [cityName, provName] of Object.entries(CITY_TO_PROVINCE)) {
      const shortCity = cityName.replace(/市$/, '');
      const idx = rest.indexOf(cityName);
      const shortIdx = idx >= 0 ? idx : rest.indexOf(shortCity);
      if (shortIdx >= 0) {
        provinceStartIdx = shortIdx;
        result.province = provName;
        result.city = cityName;
        break;
      }
    }
  }

  // 3. 分离收货人姓名与地址主体
  let addrPart = rest;
  if (provinceStartIdx > 0) {
    const before = rest.slice(0, provinceStartIdx).trim();
    const after = rest.slice(provinceStartIdx).trim();
    if (before && before.length <= 12) {
      result.receiverName = before.split(/\s+/)[0];
    }
    addrPart = after;
  } else {
    // 尝试从末尾提取 2~4 字中文姓名（例如 "上海市浦东新区xxx 张明远"）
    const tokens = rest.split(/\s+/);
    if (tokens.length >= 2) {
      const first = tokens[0];
      const last = tokens[tokens.length - 1];
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(first) && !first.endsWith('省') && !first.endsWith('市')) {
        result.receiverName = first;
        addrPart = tokens.slice(1).join(' ');
      } else if (/^[\u4e00-\u9fa5]{2,4}$/.test(last) && !/[区县路街号楼栋室]$/.test(last)) {
        result.receiverName = last;
        addrPart = tokens.slice(0, -1).join(' ');
      }
    }
  }

  // 4. 提取市与区/县
  const compactAddr = addrPart.replace(/\s+/g, '');
  let cursor = compactAddr;
  if (matchedProvinceText && cursor.startsWith(matchedProvinceText)) {
    cursor = cursor.slice(matchedProvinceText.length);
  }

  if (isMunicipality && result.province) {
    result.city = result.province;
    if (cursor.startsWith(result.province)) {
      cursor = cursor.slice(result.province.length);
    }
  } else if (!result.city) {
    const cityMatch = cursor.match(/^([\u4e00-\u9fa5]{2,6}(?:市|自治州|地区|盟))/);
    if (cityMatch) {
      result.city = cityMatch[1];
      cursor = cursor.slice(cityMatch[1].length);
    } else if (result.province && MUNICIPALITIES.includes(result.province)) {
      result.city = result.province;
    }
  } else if (cursor.startsWith(result.city)) {
    cursor = cursor.slice(result.city.length);
  } else if (cursor.startsWith(result.city.replace(/市$/, ''))) {
    cursor = cursor.slice(result.city.length - 1);
  }

  const districtMatch = cursor.match(
    /^([\u4e00-\u9fa5]{2,7}(?:新区|工业园区|高新区|开发区|区|县|旗|市))/,
  );
  if (districtMatch) {
    result.district = districtMatch[1];
    cursor = cursor.slice(districtMatch[1].length);
  }

  // 完整详细地址保留省市区前缀，符合强盛种子数据规范
  const prefix = [
    result.province,
    result.city && result.city !== result.province ? result.city : '',
    result.district,
  ]
    .filter(Boolean)
    .join('');

  if (cursor) {
    result.address = `${prefix}${cursor}`;
  } else if (compactAddr) {
    result.address = compactAddr;
  }

  return result;
}

// ==================== 辅助显示组件 ====================

export function OrderItemsSummary({ order }: { order: SalesOrder }) {
  const totalQty = order.items.reduce((s, i) => s + i.qty, 0);
  const bundleParent = order.items.find((i) => i.isFromBundle)?.bundleParentSkuCode;
  const giftCount = order.items.filter((i) => i.isGift).reduce((s, i) => s + i.qty, 0);
  const hasVirtual = order.items.some((i) => i.materialType === 'VIRTUAL_CARD');
  const primaryItem = order.items.find((i) => !i.isGift) ?? order.items[0];
  const titleText = order.items
    .map((i) => `${i.baseMaterialCode} ${i.materialName} ×${i.qty}${i.isGift ? '(赠)' : ''}`)
    .join('；');

  return (
    <div
      className="flex min-w-0 max-w-[260px] items-center gap-1.5 whitespace-nowrap text-xs"
      title={titleText}
    >
      {bundleParent && (
        <span className="shrink-0 rounded-[4px] bg-[#EEF4FF] px-1.5 py-0 text-[11.5px] leading-4 font-medium text-[#1664FF]">
          套
        </span>
      )}
      {giftCount > 0 && (
        <span className="shrink-0 rounded-[4px] bg-[#FFF3E0] px-1.5 py-0 text-[11.5px] leading-4 font-medium text-[#D25F00]">
          赠×{giftCount}
        </span>
      )}
      {hasVirtual && (
        <span className="shrink-0 rounded-[4px] bg-[#E8F3FF] px-1.5 py-0 text-[11.5px] leading-4 font-medium text-[#1664FF]">
          虚拟
        </span>
      )}
      <span className="truncate text-[#1D2129]">
        {bundleParent
          ? `${primaryItem?.salesProductName ?? bundleParent}`
          : primaryItem?.materialName ?? primaryItem?.baseMaterialCode ?? '-'}
      </span>
      <span className="shrink-0 tabular-nums text-[11px] text-[#86909C]">
        ({order.items.length}行/{formatNumber(totalQty)}件)
      </span>
    </div>
  );
}

export function ReceiverCell({
  order,
  maskNameGlobal,
  maskPhoneGlobal,
}: {
  order: SalesOrder;
  maskNameGlobal: boolean;
  maskPhoneGlobal: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  const shouldMaskName = maskNameGlobal && !revealed;
  const shouldMaskPhone = maskPhoneGlobal && !revealed;
  const displayPhone = revealed
    ? order.buyerPhonePlain ?? order.buyerPhoneMasked
    : maskPhone(order.buyerPhoneMasked, shouldMaskPhone);
  const shortRegion = `${order.receiverProvince}${
    order.receiverCity !== order.receiverProvince ? order.receiverCity : ''
  }${order.receiverDistrict}`;
  const fullTip = revealed
    ? `${order.receiverName} ${displayPhone} ${order.receiverAddress}`
    : `${shortRegion} ${maskAddress(order.receiverAddress, shouldMaskPhone)}`;

  return (
    <div
      className="flex min-w-0 max-w-[235px] items-center gap-1.5 whitespace-nowrap text-xs"
      title={fullTip}
    >
      <span className="shrink-0 font-medium text-[#262626]">
        {maskName(order.receiverName, shouldMaskName)}
      </span>
      <span className="shrink-0 tabular-nums text-[11px] text-[#4E5969]">
        {displayPhone}
      </span>
      <span className="truncate text-[11px] text-[#6B7785]">
        {revealed ? order.receiverAddress : shortRegion}
      </span>
      {(maskNameGlobal || maskPhoneGlobal) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRevealed((v) => !v);
          }}
          title={revealed ? '恢复脱敏显示' : '查看明文收货信息'}
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-md text-[#6B7785] transition-colors hover:bg-[#EEF4FF] hover:text-[#1664FF]"
        >
          {revealed ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
        </button>
      )}
    </div>
  );
}

export function OrderTagBadges({
  tagCodes,
  tagDefs,
  maxVisible = 2,
}: {
  tagCodes: string[];
  tagDefs: TagDefinition[];
  maxVisible?: number;
}) {
  if (!tagCodes || tagCodes.length === 0) return null;
  const visible = tagCodes.slice(0, maxVisible);
  const rest = tagCodes.length - visible.length;

  return (
    <div className="inline-flex items-center gap-1 whitespace-nowrap">
      {visible.map((code) => {
        const def = tagDefs.find((t) => t.code === code);
        const tone: StatusTone =
          def?.tone ??
          (code.includes('SCALPER') || code.includes('RISK') ? 'danger' : 'special');
        return (
          <StatusPill key={code} tone={tone} size="sm">
            {def?.name ?? code}
          </StatusPill>
        );
      })}
      {rest > 0 && (
        <span className="rounded-[4px] bg-[#F2F4F8] px-1.5 py-0 text-[11.5px] leading-4 font-medium tabular-nums text-[#4E5969]">
          +{rest}
        </span>
      )}
    </div>
  );
}

/** 格式化距离自动释放/最晚发货的倒计时文案 */
export function formatRemainingDuration(targetIso?: string, nowMs = Date.now()): {
  label: string;
  tone: StatusTone;
  expired: boolean;
} {
  if (!targetIso) {
    return { label: '手工解锁', tone: 'neutral', expired: false };
  }
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) {
    return { label: formatDateTime(targetIso), tone: 'neutral', expired: false };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    const overMin = Math.max(1, Math.floor(Math.abs(diffMs) / 60_000));
    const overHours = Math.floor(overMin / 60);
    return {
      label: overHours >= 1 ? `已到期 ${overHours}h${overMin % 60}m` : `已到期 ${overMin}m`,
      tone: 'danger',
      expired: true,
    };
  }
  const totalMin = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const text =
    days > 0
      ? `剩 ${days}天${hours}时`
      : hours > 0
        ? `剩 ${hours}时${mins}分`
        : `剩 ${mins}分钟`;
  return {
    label: text,
    tone: totalMin <= 120 ? 'warning' : 'info',
    expired: false,
  };
}
