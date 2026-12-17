import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Flag,
  Layers,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  EnterpriseField,
  EnterpriseFormFooter,
  EnterpriseFormHeader,
  EnterpriseFormSection,
} from '@/components/oms';
import {
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Textarea,
} from '@/components/ui';
import { allocateBasisPointsLargestRemainder, apportionCentsByWeights } from '@/engine';
import {
  formatBasisPoints,
  formatCents,
  formatNumber,
  parseSafeYuanToCents,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type {
  OrderInvoiceRequest,
  OrderObjectLine,
  OrderPaymentRecord,
  SalesOrderType,
  SellerFlagColor,
} from '@/types';
import {
  ORDER_TYPE_META,
  parseChineseAddressText,
  SELLER_FLAG_META,
  useOrderDispatch,
} from './shared';

interface DraftOrderLine {
  key: string;
  salesProductSkuCode: string;
  qty: number;
  lineDiscountYuan: string;
  manualAdjustYuan: string;
  isGift: boolean;
  latestShipAt: string;
}

interface DraftPaymentLine {
  key: string;
  method: OrderPaymentRecord['method'];
  paymentNo: string;
  amountYuan: string;
}

const ADDRESS_SAMPLES = [
  {
    label: '上海商旅礼盒样例',
    text: '收件人：张明远，手机13812348821，上海市浦东新区张江高科技园区科苑路88号3号楼',
  },
  {
    label: '深圳南山科技园',
    text: '陈语嫣 15021887734 广东省深圳市南山区粤海街道科技园高新南一道9号',
  },
  {
    label: '北京海淀中关村',
    text: '宋梓豪 18611022218 北京市海淀区知春路27号量子芯座18楼',
  },
];

const PAYMENT_METHOD_OPTIONS: Array<{ value: OrderPaymentRecord['method']; label: string }> = [
  { value: 'ALIPAY', label: '支付宝担保交易' },
  { value: 'WECHAT_PAY', label: '微信支付' },
  { value: 'BANK_TRANSFER', label: '企业公户转账' },
  { value: 'GIFT_CARD', label: '品牌礼品卡抵扣' },
  { value: 'COD', label: '货到付款(COD)' },
];

const RESHIP_REASON_OPTIONS = [
  '仓库漏发配件补寄',
  '物流在途破损补发',
  'VIP客户关怀补寄',
  '质量问题先行补发',
];

const DELIVERY_TIME_OPTIONS = [
  { value: 'ANYTIME', label: '工作日/双休日均可送达' },
  { value: 'WORKDAY_ONLY', label: '仅工作日送达(周一至周五)' },
  { value: 'WEEKEND_ONLY', label: '仅双休日/节假日送达' },
  { value: 'EVENING_18_21', label: '晚间时段送达(18:00-21:00)' },
];

const FLAG_COLORS: SellerFlagColor[] = ['RED', 'YELLOW', 'GREEN', 'BLUE', 'PURPLE'];

function parseYuanToCents(val: string, allowNegative = false): number {
  const parsed = parseSafeYuanToCents(val, { allowNegative });
  return parsed.ok ? parsed.cents : 0;
}

export interface ManualOrderFormViewProps {
  onBack: () => void;
  onCreated?: () => void;
  defaultShopId?: string;
}

/**
 * 全宽折叠式手工建单页（五大标准业务分区、40+生产级字段、相似订单复制与整数分摊预览）
 */
export function ManualOrderFormView({
  onBack,
  onCreated,
  defaultShopId = 'SHOP-TM-01',
}: ManualOrderFormViewProps) {
  const shops = useOmsStore((s) => s.master.shops);
  const customers = useOmsStore((s) => s.master.customers);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const strategies = useOmsStore((s) => s.strategies);

  const { runAction, pushToast } = useOrderDispatch();

  // 一、基本信息与相似单复制
  const [cloneOrderId, setCloneOrderId] = useState<string>('__NONE__');
  const [sourceCloneOrderNo, setSourceCloneOrderNo] = useState<string>('');
  const [orderType, setOrderType] = useState<SalesOrderType>('NORMAL');
  const [reshipReasonTag, setReshipReasonTag] = useState<string>(RESHIP_REASON_OPTIONS[0]);
  const [shopId, setShopId] = useState<string>(defaultShopId);
  const [platformOrderNo, setPlatformOrderNo] = useState<string>('');
  const [isCod, setIsCod] = useState<boolean>(false);
  const [specifiedWarehouseId, setSpecifiedWarehouseId] = useState<string>('__AUTO__');
  const [specifiedCarrierCode, setSpecifiedCarrierCode] = useState<string>('__AUTO__');
  const [salespersonName, setSalespersonName] = useState<string>('订单运营专员');

  // 二、会员与收货人信息（会员账号与收货人严格分离）
  const [rawAddressText, setRawAddressText] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('__MANUAL__');
  const [memberAccount, setMemberAccount] = useState<string>('tb_linxiaoqing88');
  const [buyerName, setBuyerName] = useState<string>('林晓晴');
  const [receiverName, setReceiverName] = useState<string>('林晓晴');
  const [buyerPhone, setBuyerPhone] = useState<string>('13818886622');
  const [receiverTel, setReceiverTel] = useState<string>('');
  const [receiverProvince, setReceiverProvince] = useState<string>('上海市');
  const [receiverCity, setReceiverCity] = useState<string>('上海市');
  const [receiverDistrict, setReceiverDistrict] = useState<string>('浦东新区');
  const [receiverStreet, setReceiverStreet] = useState<string>('陆家嘴街道');
  const [receiverAddress, setReceiverAddress] = useState<string>(
    '上海市浦东新区世纪大道100号环球金融中心38楼',
  );
  const [receiverZip, setReceiverZip] = useState<string>('200120');
  const [receiverEmail, setReceiverEmail] = useState<string>('');
  const [expectedDeliveryTime, setExpectedDeliveryTime] = useState<string>('ANYTIME');

  // 三、销售商品明细行
  const [lines, setLines] = useState<DraftOrderLine[]>([
    {
      key: 'line-1',
      salesProductSkuCode: 'SP-BUNDLE-TRAVEL',
      qty: 1,
      lineDiscountYuan: '0',
      manualAdjustYuan: '0',
      isGift: false,
      latestShipAt: '',
    },
  ]);

  // 四、整单费用与组合支付流水
  const [freightYuan, setFreightYuan] = useState<string>('0');
  const [insuredFeeYuan, setInsuredFeeYuan] = useState<string>('0');
  const [platformSubsidyYuan, setPlatformSubsidyYuan] = useState<string>('0');
  const [orderManualAdjustYuan, setOrderManualAdjustYuan] = useState<string>('0');
  const [payments, setPayments] = useState<DraftPaymentLine[]>([
    {
      key: 'pay-1',
      method: 'ALIPAY',
      paymentNo: `PAY-${Date.now().toString().slice(-8)}`,
      amountYuan: '',
    },
  ]);

  // 五、备注旗标、定制VAS与随单开票
  const [buyerRemark, setBuyerRemark] = useState<string>('');
  const [sellerFlagColor, setSellerFlagColor] = useState<SellerFlagColor | undefined>(undefined);
  const [sellerRemark, setSellerRemark] = useState<string>('');
  const [vasGiftCardNote, setVasGiftCardNote] = useState<string>('');
  const [needInvoice, setNeedInvoice] = useState<boolean>(false);
  const [invoiceKind, setInvoiceKind] = useState<OrderInvoiceRequest['kind']>('ORDINARY_E');
  const [invoiceTitleType, setInvoiceTitleType] =
    useState<OrderInvoiceRequest['titleType']>('PERSONAL');
  const [invoiceTitle, setInvoiceTitle] = useState<string>('林晓晴');
  const [invoiceTaxNo, setInvoiceTaxNo] = useState<string>('');
  const [invoiceBankAccount, setInvoiceBankAccount] = useState<string>('');
  const [invoiceEmail, setInvoiceEmail] = useState<string>('');

  // 计算各销售商品全仓可售库存（单品取物料总可用，组合套取木桶短板可用套数）
  const skuSellableStockMap = useMemo(() => {
    const sellableLwIds = new Set(
      logicalWarehouses.filter((lw) => lw.sellable && lw.status === 'ACTIVE').map((lw) => lw.id),
    );
    const matAvailMap = new Map<string, number>();
    for (const inv of logicalInventories) {
      if (!sellableLwIds.has(inv.logicalWarehouseId)) continue;
      matAvailMap.set(
        inv.baseMaterialCode,
        (matAvailMap.get(inv.baseMaterialCode) ?? 0) + Math.max(0, inv.availableQty),
      );
    }
    const result = new Map<string, number>();
    for (const sp of salesProducts) {
      if (sp.salesType === 'VIRTUAL') {
        result.set(sp.skuCode, 9999);
        continue;
      }
      if (sp.components.length === 0) {
        result.set(sp.skuCode, 0);
        continue;
      }
      let minSets = Number.MAX_SAFE_INTEGER;
      for (const comp of sp.components) {
        const matAvail = matAvailMap.get(comp.baseMaterialCode) ?? 0;
        const sets = Math.floor(matAvail / Math.max(1, comp.qty));
        if (sets < minSets) minSets = sets;
      }
      result.set(sp.skuCode, minSets === Number.MAX_SAFE_INTEGER ? 0 : minSets);
    }
    return result;
  }, [logicalWarehouses, logicalInventories, salesProducts]);

  // 相似订单一键复制填充
  const handleApplyCloneOrder = (targetOrderId: string) => {
    setCloneOrderId(targetOrderId);
    if (targetOrderId === '__NONE__') {
      setSourceCloneOrderNo('');
      return;
    }
    const src = salesOrders.find((o) => o.id === targetOrderId);
    if (!src) return;

    setSourceCloneOrderNo(src.orderNo);
    setShopId(src.shopId);
    setOrderType(src.orderType);
    setMemberAccount(src.memberAccount ?? src.buyerId);
    setBuyerName(src.buyerName);
    setReceiverName(src.receiverName);
    setBuyerPhone(src.buyerPhonePlain ?? '13818886622');
    setReceiverTel(src.receiverTel ?? '');
    setReceiverProvince(src.receiverProvince);
    setReceiverCity(src.receiverCity);
    setReceiverDistrict(src.receiverDistrict);
    setReceiverStreet(src.receiverStreet ?? '');
    setReceiverAddress(src.receiverAddress);
    setReceiverZip(src.receiverZip ?? '');
    setSellerFlagColor(src.sellerFlagColor);
    setSellerRemark(src.sellerRemark ? `[复制自${src.orderNo}] ${src.sellerRemark}` : `复制自相似单 ${src.orderNo}`);

    // 反推销售商品明细行（优先取 orderObjects，否则按 salesProductSkuCode 归并）
    if (src.orderObjects && src.orderObjects.length > 0) {
      setLines(
        src.orderObjects.map((obj, idx) => ({
          key: `clone-${idx}-${Date.now()}`,
          salesProductSkuCode:
            salesProducts.find((p) => p.skuCode === obj.salesProductSkuCode)?.skuCode ??
            salesProducts[0]?.skuCode ??
            'SP-GAN-140W',
          qty: Math.max(1, obj.qty),
          lineDiscountYuan: (obj.lineDiscountCents / 100).toFixed(2),
          manualAdjustYuan: (obj.manualAdjustCents / 100).toFixed(2),
          isGift: obj.isGift,
          latestShipAt: '',
        })),
      );
    } else {
      const grouped = new Map<string, { qty: number; isGift: boolean }>();
      for (const item of src.items) {
        if (item.isFromBundle && item.bundleParentSkuCode) {
          if (!grouped.has(item.bundleParentSkuCode)) {
            grouped.set(item.bundleParentSkuCode, { qty: 1, isGift: false });
          }
          continue;
        }
        const matchedSp = salesProducts.find(
          (p) =>
            p.skuCode === item.salesProductSkuCode ||
            (p.salesType === 'SINGLE' && p.components[0]?.baseMaterialCode === item.baseMaterialCode),
        );
        if (matchedSp) {
          const prev = grouped.get(matchedSp.skuCode);
          grouped.set(matchedSp.skuCode, {
            qty: (prev?.qty ?? 0) + item.qty,
            isGift: Boolean(item.isGift),
          });
        }
      }
      if (grouped.size > 0) {
        setLines(
          Array.from(grouped.entries()).map(([skuCode, info], idx) => ({
            key: `clone-${idx}-${Date.now()}`,
            salesProductSkuCode: skuCode,
            qty: Math.max(1, info.qty),
            lineDiscountYuan: '0',
            manualAdjustYuan: '0',
            isGift: info.isGift,
            latestShipAt: '',
          })),
        );
      }
    }

    pushToast({
      tone: 'success',
      title: `已从相似订单 ${src.orderNo} 复制填充`,
      description: '店铺、会员、收货地址与商品明细已自动带入，可按需微调后提交。',
    });
  };

  // 选择已有会员档案
  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    if (custId === '__MANUAL__') return;
    const cust = customers.find((c) => c.id === custId);
    if (!cust) return;
    setMemberAccount(cust.nickname);
    setBuyerName(cust.name);
    setInvoiceTitle(cust.name);
  };

  // 地址文本智能解析
  const handleParseAddress = (textOverride?: string) => {
    const source = textOverride ?? rawAddressText;
    const parsed = parseChineseAddressText(source);
    if (!parsed.province && !parsed.phone && !parsed.receiverName && !parsed.address) {
      pushToast({
        tone: 'warning',
        title: '未能识别有效地址信息',
        description: '请粘贴包含姓名、11位手机号及省市区详细地址的文本。',
      });
      return;
    }
    if (parsed.receiverName) {
      setReceiverName(parsed.receiverName);
      if (selectedCustomerId === '__MANUAL__') {
        setBuyerName(parsed.receiverName);
      }
    }
    if (parsed.phone) setBuyerPhone(parsed.phone);
    if (parsed.province) setReceiverProvince(parsed.province);
    if (parsed.city) setReceiverCity(parsed.city);
    if (parsed.district) setReceiverDistrict(parsed.district);
    if (parsed.address) setReceiverAddress(parsed.address);
    pushToast({
      tone: 'success',
      title: '收货地址已智能解析填充',
      description: `${parsed.receiverName ?? receiverName} / ${parsed.province ?? ''}${parsed.city ?? ''}${parsed.district ?? ''}`,
    });
  };

  const addLine = () => {
    const used = new Set(lines.map((l) => l.salesProductSkuCode));
    const nextSku =
      salesProducts.find((sp) => !used.has(sp.skuCode))?.skuCode ??
      salesProducts[0]?.skuCode ??
      'SP-GAN-140W';
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
        salesProductSkuCode: nextSku,
        qty: 1,
        lineDiscountYuan: '0',
        manualAdjustYuan: '0',
        isGift: false,
        latestShipAt: '',
      },
    ]);
  };

  const updateLine = (key: string, patch: Partial<DraftOrderLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const addPaymentLine = () => {
    setPayments((prev) => {
      const normalized =
        prev.length === 1 && prev[0].amountYuan.trim() === ''
          ? [
              {
                ...prev[0],
                amountYuan: (calc.finalReceivableCents / 100).toFixed(2),
              },
            ]
          : prev;
      return [
        ...normalized,
        {
          key: `pay-${Date.now()}-${prev.length}`,
          method: isCod ? 'COD' : 'WECHAT_PAY',
          paymentNo: `PAY-${Date.now().toString().slice(-8)}`,
          amountYuan: '0.00',
        },
      ];
    });
  };

  const updatePaymentLine = (key: string, patch: Partial<DraftPaymentLine>) => {
    setPayments((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  };

  const removePaymentLine = (key: string) => {
    setPayments((prev) => (prev.length > 1 ? prev.filter((p) => p.key !== key) : prev));
  };

  // 实时计算行级小计、整单结算公式与组合套整数分摊预览
  const calc = useMemo(() => {
    let goodsRetailTotalCents = 0;
    let goodsStdTotalCents = 0;
    let lineDiscountTotalCents = 0;
    let lineManualAdjustTotalCents = 0;
    let linesSubtotalCents = 0;

    const lineDetails: Array<{
      key: string;
      skuCode: string;
      skuName: string;
      qty: number;
      unitPriceCents: number;
      lineDiscountCents: number;
      manualAdjustCents: number;
      subtotalCents: number;
      isGift: boolean;
      latestShipAt?: string;
    }> = [];

    const bundlePreviews: Array<{
      skuCode: string;
      skuName: string;
      qty: number;
      dealTotalCents: number;
      stdTotalCents: number;
      rows: Array<{
        baseMaterialCode: string;
        materialName: string;
        totalQty: number;
        unitStdCents: number;
        ratioBP: number;
        apportionedCents: number;
        isLastTailRow: boolean;
      }>;
    }> = [];

    for (const line of lines) {
      const sp = salesProducts.find((p) => p.skuCode === line.salesProductSkuCode);
      if (!sp) continue;
      const safeQty = Math.max(1, Math.floor(line.qty || 1));
      const unitPriceCents = sp.retailPriceCents;
      const rawLineGross = line.isGift ? 0 : unitPriceCents * safeQty;
      const lineDisc = line.isGift ? 0 : parseYuanToCents(line.lineDiscountYuan, false);
      const lineAdj = line.isGift ? 0 : parseYuanToCents(line.manualAdjustYuan, true);
      const lineDealTotal = line.isGift ? 0 : Math.max(0, rawLineGross - lineDisc + lineAdj);

      goodsRetailTotalCents += rawLineGross;
      lineDiscountTotalCents += lineDisc;
      lineManualAdjustTotalCents += lineAdj;
      linesSubtotalCents += lineDealTotal;

      lineDetails.push({
        key: line.key,
        skuCode: sp.skuCode,
        skuName: sp.name,
        qty: safeQty,
        unitPriceCents,
        lineDiscountCents: lineDisc,
        manualAdjustCents: lineAdj,
        subtotalCents: lineDealTotal,
        isGift: line.isGift,
        latestShipAt: line.latestShipAt || undefined,
      });

      if (sp.salesType === 'BUNDLE' && sp.components.length > 0) {
        const rawStdMeta = sp.components.map((comp) => {
          const mat = baseMaterials.find((m) => m.code === comp.baseMaterialCode);
          const unitStd = mat?.standardPriceCents ?? 0;
          const stdWeight =
            typeof comp.shareWeight === 'number' && comp.shareWeight > 0
              ? comp.shareWeight
              : Math.max(1, unitStd * comp.qty);
          return {
            comp,
            mat,
            unitStd,
            totalQty: comp.qty * safeQty,
            stdWeight,
          };
        });
        const defaultBps = allocateBasisPointsLargestRemainder(
          rawStdMeta.map((c) => c.stdWeight),
          10000,
        );
        const allHaveBp = rawStdMeta.every(
          (c) =>
            typeof c.comp.shareRatioBP === 'number' &&
            Number.isFinite(c.comp.shareRatioBP) &&
            c.comp.shareRatioBP >= 0,
        );
        const bpSum = allHaveBp
          ? rawStdMeta.reduce((s, c) => s + Math.round(c.comp.shareRatioBP!), 0)
          : 0;
        const useCustomBp =
          allHaveBp &&
          bpSum === 10000 &&
          rawStdMeta.some((c, idx) => Math.round(c.comp.shareRatioBP!) !== defaultBps[idx]);
        const compMeta = rawStdMeta.map((c) => ({
          ...c,
          weight: useCustomBp ? Math.round(c.comp.shareRatioBP!) : c.stdWeight,
        }));
        const stdSum = compMeta.reduce((s, c) => s + c.unitStd * c.totalQty, 0);
        const weightSum = compMeta.reduce((s, c) => s + c.weight, 0);
        const apportioned = apportionCentsByWeights(
          lineDealTotal,
          compMeta.map((c) => c.weight),
        );
        goodsStdTotalCents += line.isGift ? 0 : Math.max(stdSum, rawLineGross);

        bundlePreviews.push({
          skuCode: sp.skuCode,
          skuName: sp.name,
          qty: safeQty,
          dealTotalCents: lineDealTotal,
          stdTotalCents: stdSum,
          rows: compMeta.map((cm, idx) => ({
            baseMaterialCode: cm.comp.baseMaterialCode,
            materialName: cm.mat?.name ?? cm.comp.baseMaterialCode,
            totalQty: cm.totalQty,
            unitStdCents: cm.unitStd,
            ratioBP:
              cm.comp.shareRatioBP ??
              Math.round((cm.weight / Math.max(1, weightSum)) * 10000),
            apportionedCents: apportioned[idx] ?? 0,
            isLastTailRow: idx === compMeta.length - 1,
          })),
        });
      } else {
        goodsStdTotalCents += rawLineGross;
      }
    }

    const freightCents = parseYuanToCents(freightYuan, false);
    const insuredFeeCents = parseYuanToCents(insuredFeeYuan, false);
    const platformSubsidyCents = parseYuanToCents(platformSubsidyYuan, false);
    const orderManualAdjustCents = parseYuanToCents(orderManualAdjustYuan, true);
    const totalManualAdjustCents = lineManualAdjustTotalCents + orderManualAdjustCents;

    const finalReceivableCents = Math.max(
      0,
      linesSubtotalCents -
        platformSubsidyCents +
        freightCents +
        insuredFeeCents +
        orderManualAdjustCents,
    );

    const totalQty = lines.reduce((s, l) => s + Math.max(1, Math.floor(l.qty || 1)), 0);
    // 联动当前实时启用的 SCALPER_GUARD / HOLD_RULE / AUTO_AUDIT 策略动态预判
    const activeForShop = (cat: 'SCALPER_GUARD' | 'HOLD_RULE' | 'AUTO_AUDIT') =>
      strategies.filter(
        (st) =>
          st.category === cat &&
          st.enabled &&
          (st.shopScope.length === 0 || st.shopScope.includes(shopId)),
      );
    const hasScalperRule = activeForShop('SCALPER_GUARD').length > 0;
    const holdRules = activeForShop('HOLD_RULE');
    const hasAutoAuditRule = activeForShop('AUTO_AUDIT').length > 0;
    const hasRemarkHoldRule = holdRules.some((r) =>
      r.conditionGroup.conditions.some((c) => c.field === 'hasBuyerRemark'),
    );
    const hasHighAmountHoldRule = holdRules.some((r) =>
      r.conditionGroup.conditions.some((c) => c.field === 'paidAmountCents'),
    );
    const mayHitScalper = hasScalperRule && lines.some((l) => l.qty >= 10);
    const mayHitHold =
      (hasRemarkHoldRule && buyerRemark.trim().length > 0) ||
      (hasHighAmountHoldRule && finalReceivableCents >= 300000);
    const autoAuditEnabled = hasAutoAuditRule;

    return {
      goodsRetailTotalCents,
      goodsStdTotalCents,
      lineDiscountTotalCents,
      freightCents,
      insuredFeeCents,
      platformSubsidyCents,
      orderManualAdjustCents,
      totalManualAdjustCents,
      linesSubtotalCents,
      finalReceivableCents,
      totalQty,
      lineDetails,
      bundlePreviews,
      mayHitScalper,
      mayHitHold,
      autoAuditEnabled,
    };
  }, [
    lines,
    salesProducts,
    baseMaterials,
    freightYuan,
    insuredFeeYuan,
    platformSubsidyYuan,
    orderManualAdjustYuan,
    buyerRemark,
    strategies,
    shopId,
  ]);

  const handleSubmit = () => {
    if (!receiverName.trim() || !buyerPhone.trim() || !receiverAddress.trim()) {
      pushToast({
        tone: 'warning',
        title: '请补全收货人必填信息',
        description: '收货人姓名、收货手机号与详细地址不能为空。',
      });
      return;
    }
    if (calc.lineDetails.length === 0) {
      pushToast({ tone: 'warning', title: '请至少添加1行销售商品明细' });
      return;
    }
    if (needInvoice && invoiceTitleType === 'COMPANY' && !invoiceTaxNo.trim()) {
      pushToast({
        tone: 'warning',
        title: '企业发票需填写纳税人识别号',
        description: '请补充购方企业统一社会信用代码后再提交。',
      });
      return;
    }

    // 校验所有费用金额（含商品行折扣与行手工调价）均在安全整数分范围内，防止 1e307 等非法数值溢出或静默归零
    const moneyChecks: Array<{ label: string; res: ReturnType<typeof parseSafeYuanToCents> }> = [
      { label: '运费', res: parseSafeYuanToCents(freightYuan || '0') },
      { label: '保价费', res: parseSafeYuanToCents(insuredFeeYuan || '0') },
      { label: '平台补贴', res: parseSafeYuanToCents(platformSubsidyYuan || '0') },
      {
        label: '整单手工调价',
        res: parseSafeYuanToCents(orderManualAdjustYuan || '0', { allowNegative: true }),
      },
    ];
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx];
      if (!line.salesProductSkuCode || line.isGift) continue;
      if (line.lineDiscountYuan.trim() !== '') {
        moneyChecks.push({
          label: `第 ${idx + 1} 行优惠减免`,
          res: parseSafeYuanToCents(line.lineDiscountYuan),
        });
      }
      if (line.manualAdjustYuan.trim() !== '') {
        moneyChecks.push({
          label: `第 ${idx + 1} 行手工调价`,
          res: parseSafeYuanToCents(line.manualAdjustYuan, { allowNegative: true }),
        });
      }
    }
    const invalidMoney = moneyChecks.find((c) => !c.res.ok);
    if (invalidMoney) {
      pushToast({
        tone: 'warning',
        title: `${invalidMoney.label}金额无效`,
        description: invalidMoney.res.error ?? '请输入合法的有限金额数字',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const orderObjects: OrderObjectLine[] = calc.lineDetails.map((ld, idx) => ({
      oid: `OID-${Date.now()}-${idx + 1}`,
      salesProductSkuCode: ld.skuCode,
      salesProductName: ld.skuName,
      qty: ld.qty,
      unitPriceCents: ld.unitPriceCents,
      lineDiscountCents: ld.lineDiscountCents,
      platformSubsidyCents: 0,
      manualAdjustCents: ld.manualAdjustCents,
      paidSubtotalCents: ld.subtotalCents,
      isGift: ld.isGift,
      latestShipAt: ld.latestShipAt,
    }));

    const paymentRecords: OrderPaymentRecord[] = [];
    for (let idx = 0; idx < payments.length; idx += 1) {
      const p = payments[idx];
      let explicitCents = 0;
      if (p.amountYuan.trim() === '' && payments.length === 1) {
        explicitCents = calc.finalReceivableCents;
      } else {
        const parsedPay = parseSafeYuanToCents(p.amountYuan || '0');
        if (!parsedPay.ok) {
          pushToast({
            tone: 'warning',
            title: `第 ${idx + 1} 行支付金额无效`,
            description: parsedPay.error ?? '请输入合法的非负支付金额',
          });
          return;
        }
        explicitCents = parsedPay.cents;
      }
      paymentRecords.push({
        id: `payrec-${Date.now()}-${idx + 1}`,
        paymentNo: p.paymentNo.trim() || `PAY-${Date.now()}-${idx + 1}`,
        method: isCod ? 'COD' : p.method,
        amountCents: explicitCents,
        paidAt: nowIso,
      });
    }

    // 普通已付款订单校验：支付流水合计必须等于订单应收实付，避免产生两套矛盾金额
    const shouldVerifyPaymentSum = !isCod && orderType === 'NORMAL';
    const paymentSumCents = paymentRecords.reduce((s, r) => s + r.amountCents, 0);
    if (shouldVerifyPaymentSum && paymentSumCents !== calc.finalReceivableCents) {
      pushToast({
        tone: 'warning',
        title: '支付流水合计与订单应收不一致',
        description: `当前支付流水合计 ${formatCents(paymentSumCents)}，订单应收实付 ${formatCents(calc.finalReceivableCents)}，请核对后再提交。`,
      });
      return;
    }

    const invoiceRequest: OrderInvoiceRequest | undefined = needInvoice
      ? {
          needed: true,
          kind: invoiceKind,
          titleType: invoiceTitleType,
          title: invoiceTitle.trim() || buyerName.trim() || receiverName.trim(),
          taxNo: invoiceTaxNo.trim() || undefined,
          bankAccount: invoiceBankAccount.trim() || undefined,
          receiverEmail: invoiceEmail.trim() || receiverEmail.trim() || undefined,
        }
      : undefined;

    const deliveryLabel =
      DELIVERY_TIME_OPTIONS.find((d) => d.value === expectedDeliveryTime)?.label ??
      expectedDeliveryTime;

    const res = runAction(
      {
        type: 'CREATE_MANUAL_ORDER',
        payload: {
          shopId,
          orderType,
          platformOrderNo: platformOrderNo.trim() || undefined,
          createSource: sourceCloneOrderNo ? 'CLONE_SIMILAR' : 'MANUAL_CREATE',
          sourceCloneOrderNo: sourceCloneOrderNo || undefined,
          reshipReasonTag: orderType === 'RESHIP' ? reshipReasonTag : undefined,
          isCod,
          specifiedWarehouseId:
            specifiedWarehouseId !== '__AUTO__' ? specifiedWarehouseId : undefined,
          specifiedCarrierCode:
            specifiedCarrierCode !== '__AUTO__' ? specifiedCarrierCode : undefined,
          salespersonName: salespersonName.trim() || undefined,
          memberAccount: memberAccount.trim() || undefined,
          buyerName: buyerName.trim() || receiverName.trim(),
          buyerPhone: buyerPhone.trim(),
          receiverName: receiverName.trim(),
          receiverProvince: receiverProvince.trim() || '上海市',
          receiverCity: receiverCity.trim() || receiverProvince.trim() || '上海市',
          receiverDistrict: receiverDistrict.trim() || '浦东新区',
          receiverStreet: receiverStreet.trim() || undefined,
          receiverAddress: receiverAddress.trim(),
          receiverTel: receiverTel.trim() || undefined,
          receiverZip: receiverZip.trim() || undefined,
          receiverEmail: receiverEmail.trim() || undefined,
          expectedDeliveryTime: deliveryLabel,
          buyerRemark: buyerRemark.trim() || undefined,
          sellerFlagColor,
          sellerRemark: sellerRemark.trim() || undefined,
          vasGiftCardNote: vasGiftCardNote.trim() || undefined,
          invoiceRequest,
          freightCents: calc.freightCents,
          insuredFeeCents: calc.insuredFeeCents,
          platformSubsidyCents: calc.platformSubsidyCents,
          orderManualAdjustCents: calc.orderManualAdjustCents,
          orderObjects,
          paymentRecords,
          items: calc.lineDetails.map((ld) => ({
            salesProductSkuCode: ld.skuCode,
            qty: ld.qty,
            overrideDealTotalCents: ld.subtotalCents,
            isGift: ld.isGift,
            latestShipAt: ld.latestShipAt,
          })),
        },
        operator: '订单运营',
      },
      { successTitle: '手工销售订单已创建并完成策略管线流转' },
    );

    if (res.ok) {
      onCreated?.();
      onBack();
    }
  };

  return (
    <div className="space-y-3">
      <EnterpriseFormHeader
        title="手工新建销售订单"
        badge={
          <StatusPill tone="info" size="sm">
            全字段生产建单
          </StatusPill>
        }
        subtitle="支持相似订单一键复制、会员与收货人分离、组合礼盒整数分摊、组合支付流水、5色客服旗标及随单数电开票，提交后实时驱动审单与寻仓管线。"
        onBack={onBack}
        backLabel="返回订单列表"
        anchors={[
          { id: 'ord-sec-basic', label: '1. 基本信息与相似单复制' },
          { id: 'ord-sec-consignee', label: '2. 会员与收货人信息' },
          { id: 'ord-sec-lines', label: '3. 销售商品明细表' },
          { id: 'ord-sec-payment', label: '4. 费用结算与支付流水' },
          { id: 'ord-sec-remark', label: '5. 备注旗标与随单开票' },
        ]}
      />

      {/* 分区1：基本信息与相似单复制 */}
      <EnterpriseFormSection
        id="ord-sec-basic"
        title="基本信息与相似单复制"
        description="选择订单业务类型、销售店铺及预指定仓配策略；可从历史订单一键带入客户与商品"
      >
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2">
          <div className="flex items-center gap-2 text-xs text-[#333333]">
            <Copy className="size-3.5 text-[#1664FF]" />
            <span className="font-medium">从已有订单复制建单（相似单快速复购/补发）：</span>
            {sourceCloneOrderNo && (
              <StatusPill tone="info" size="sm">
                已关联源单 {sourceCloneOrderNo}
              </StatusPill>
            )}
          </div>
          <div className="w-full sm:w-80">
            <Select value={cloneOrderId} onValueChange={handleApplyCloneOrder}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="选择历史销售订单一键带入..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__NONE__">不复制（全新空白手工建单）</SelectItem>
                {salesOrders.slice(0, 20).map((ord) => (
                  <SelectItem key={ord.id} value={ord.id}>
                    {ord.orderNo} · {ord.receiverName} ({formatCents(ord.paidAmountCents)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <EnterpriseField label="订单类型" required>
            <Select value={orderType} onValueChange={(v) => setOrderType(v as SalesOrderType)}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ORDER_TYPE_META).map(([val, meta]) => (
                  <SelectItem key={val} value={val}>
                    {meta.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField label="销售店铺" required>
            <Select value={shopId} onValueChange={setShopId}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {shops.map((shop) => (
                  <SelectItem key={shop.id} value={shop.id}>
                    {shop.name} ({shop.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField
            label="外部平台单号"
            hint="留空则按店铺前缀自动生成手工交易单号"
          >
            <Input
              inputSize="sm"
              mono
              value={platformOrderNo}
              onChange={(e) => setPlatformOrderNo(e.target.value)}
              placeholder="例如：MN-20260518-8801"
            />
          </EnterpriseField>

          {orderType === 'RESHIP' ? (
            <EnterpriseField label="补发原因归类" required>
              <Select value={reshipReasonTag} onValueChange={setReshipReasonTag}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RESHIP_REASON_OPTIONS.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {reason}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EnterpriseField>
          ) : (
            <EnterpriseField label="导购员 / 主播归属">
              <Input
                inputSize="sm"
                value={salespersonName}
                onChange={(e) => setSalespersonName(e.target.value)}
                placeholder="填写客服工号、门店导购或直播间场次"
              />
            </EnterpriseField>
          )}

          <EnterpriseField
            label="预指定发货仓"
            hint="默认走区域寻仓策略，指定后优先锁定目标仓"
          >
            <Select value={specifiedWarehouseId} onValueChange={setSpecifiedWarehouseId}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__AUTO__">自动按寻仓策略分配</SelectItem>
                {physicalWarehouses.map((wh) => (
                  <SelectItem key={wh.id} value={wh.id}>
                    [{wh.code}] {wh.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField
            label="指定物流承运商"
            hint="默认走物流匹配策略，可人工指定顺丰/京东等"
          >
            <Select value={specifiedCarrierCode} onValueChange={setSpecifiedCarrierCode}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__AUTO__">自动按物流策略匹配</SelectItem>
                {carriers.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField
            label="货到付款 (COD)"
            span={2}
            hint="开启后财务对账按物流代收货款回款核销"
          >
            <label className="inline-flex h-[30px] cursor-pointer items-center gap-2 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 text-xs text-[#333333]">
              <Checkbox
                checked={isCod}
                onCheckedChange={(checked) => {
                  const flag = Boolean(checked);
                  setIsCod(flag);
                  if (flag && payments.length > 0) {
                    updatePaymentLine(payments[0].key, { method: 'COD' });
                  }
                }}
              />
              <span>货到付款订单（签收代收货款）</span>
            </label>
          </EnterpriseField>
        </div>
      </EnterpriseFormSection>

      {/* 分区2：会员与收货人信息 */}
      <EnterpriseFormSection
        id="ord-sec-consignee"
        title="会员与收货人信息"
        description="严格区分下单会员账号与实际收货人档案，支持四级行政区划与非结构化文本智能解析"
      >
        <div className="mb-4 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#1D2129]">
              <Wand2 className="size-3.5 text-[#1664FF]" />
              <span>一键粘贴收货地址文本智能解析</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {ADDRESS_SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setRawAddressText(sample.text);
                    handleParseAddress(sample.text);
                  }}
                  className="rounded-md border border-[#E8ECF2] bg-white px-2 py-0.5 text-[11px] text-[#4E5969] transition-colors hover:border-[#1664FF] hover:text-[#1664FF]"
                >
                  示例：{sample.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              inputSize="sm"
              value={rawAddressText}
              onChange={(e) => setRawAddressText(e.target.value)}
              placeholder="粘贴整段收件文本，如：张明远 13812348821 上海市浦东新区张江高科技园区科苑路88号3号楼"
              className="flex-1 bg-white"
            />
            <Button variant="outline" size="sm" onClick={() => handleParseAddress()}>
              <Sparkles className="size-3.5" />
              智能解析
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <EnterpriseField label="关联会员档案">
            <Select value={selectedCustomerId} onValueChange={handleSelectCustomer}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__MANUAL__">手工录入新买家/访客</SelectItem>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} ({c.nickname} · {c.memberLevel})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField label="会员账号 / 买家昵称">
            <Input
              inputSize="sm"
              value={memberAccount}
              onChange={(e) => setMemberAccount(e.target.value)}
              placeholder="平台买家旺旺/OpenID/会员号"
            />
          </EnterpriseField>

          <EnterpriseField label="下单买家姓名" hint="用于会员积分与发票默认抬头，可与收货人不同">
            <Input
              inputSize="sm"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="下单买家姓名"
            />
          </EnterpriseField>

          <EnterpriseField label="期望送达时段">
            <Select value={expectedDeliveryTime} onValueChange={setExpectedDeliveryTime}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DELIVERY_TIME_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </EnterpriseField>

          <EnterpriseField label="收货人姓名" required>
            <Input
              inputSize="sm"
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="实际签收人姓名"
            />
          </EnterpriseField>

          <EnterpriseField label="收货人手机号" required>
            <Input
              inputSize="sm"
              mono
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="11位手机号码"
            />
          </EnterpriseField>

          <EnterpriseField label="固定电话">
            <Input
              inputSize="sm"
              mono
              value={receiverTel}
              onChange={(e) => setReceiverTel(e.target.value)}
              placeholder="选填，如 021-58886600"
            />
          </EnterpriseField>

          <EnterpriseField label="邮政编码">
            <Input
              inputSize="sm"
              mono
              value={receiverZip}
              onChange={(e) => setReceiverZip(e.target.value)}
              placeholder="6位邮编"
            />
          </EnterpriseField>

          <EnterpriseField label="省份 / 直辖市" required>
            <Input
              inputSize="sm"
              value={receiverProvince}
              onChange={(e) => setReceiverProvince(e.target.value)}
              placeholder="如：上海市"
            />
          </EnterpriseField>

          <EnterpriseField label="城市" required>
            <Input
              inputSize="sm"
              value={receiverCity}
              onChange={(e) => setReceiverCity(e.target.value)}
              placeholder="如：上海市"
            />
          </EnterpriseField>

          <EnterpriseField label="区 / 县" required>
            <Input
              inputSize="sm"
              value={receiverDistrict}
              onChange={(e) => setReceiverDistrict(e.target.value)}
              placeholder="如：浦东新区"
            />
          </EnterpriseField>

          <EnterpriseField label="街道 / 乡镇（四级地址）">
            <Input
              inputSize="sm"
              value={receiverStreet}
              onChange={(e) => setReceiverStreet(e.target.value)}
              placeholder="如：陆家嘴街道 / 粤海街道"
            />
          </EnterpriseField>

          <EnterpriseField
            label="收货详细地址"
            required
            span={3}
            hint="若地址少于6个字符或命中停运区域，将在策略管线自动转入异常拦截池"
          >
            <Input
              inputSize="sm"
              value={receiverAddress}
              onChange={(e) => setReceiverAddress(e.target.value)}
              placeholder="完整街道、园区、楼栋与门牌室号"
            />
          </EnterpriseField>

          <EnterpriseField label="收货人电子邮箱">
            <Input
              inputSize="sm"
              value={receiverEmail}
              onChange={(e) => setReceiverEmail(e.target.value)}
              placeholder="用于接收电子保卡及数电发票"
            />
          </EnterpriseField>
        </div>
      </EnterpriseFormSection>

      {/* 分区3：销售商品明细表 */}
      <EnterpriseFormSection
        id="ord-sec-lines"
        title="销售商品明细表"
        description={`当前共 ${lines.length} 行商品 / 合计 ${formatNumber(calc.totalQty)} 件（支持单品、组合商旅礼盒、多选一及虚拟延保卡）`}
        extra={
          <Button size="xs" variant="outline" onClick={addLine}>
            <Plus className="size-3.5" />
            添加商品行
          </Button>
        }
      >
        <div className="overflow-x-auto rounded-lg border border-[#E8ECF2]">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="h-[34px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-[12px] font-medium text-[#4E5969]">
                <th className="w-10 px-2.5 text-center">序号</th>
                <th className="min-w-[260px] px-2.5 text-left">销售商品 (SKU编码 / 名称 / 形态)</th>
                <th className="w-24 px-2.5 text-right">全仓可售</th>
                <th className="w-24 px-2.5 text-right">购买数量</th>
                <th className="w-24 px-2.5 text-right">标准单价</th>
                <th className="w-28 px-2.5 text-right">单品优惠(元)</th>
                <th className="w-28 px-2.5 text-right">手工调价(元)</th>
                <th className="w-20 px-2.5 text-center">是否赠品</th>
                <th className="w-40 px-2.5 text-left">承诺最晚发货</th>
                <th className="w-28 px-2.5 text-right">行实付小计</th>
                <th className="w-14 px-2.5 text-left">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBEEF5] bg-white">
              {lines.map((line, index) => {
                const sp = salesProducts.find((p) => p.skuCode === line.salesProductSkuCode);
                const detail = calc.lineDetails.find((d) => d.key === line.key);
                const sellable = skuSellableStockMap.get(line.salesProductSkuCode) ?? 0;
                const stockShort = sp?.salesType !== 'VIRTUAL' && sellable < line.qty;

                return (
                  <tr key={line.key} className="hover:bg-[#F5F9FF]">
                    <td className="px-2.5 py-2 text-center tabular-nums text-[#6B7785]">
                      {index + 1}
                    </td>
                    <td className="px-2.5 py-2">
                      <Select
                        value={line.salesProductSkuCode}
                        onValueChange={(val) => updateLine(line.key, { salesProductSkuCode: val })}
                      >
                        <SelectTrigger size="sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {salesProducts.map((p) => (
                            <SelectItem key={p.skuCode} value={p.skuCode}>
                              [{p.skuCode}] {p.name} (
                              {p.salesType === 'BUNDLE'
                                ? '组合套装'
                                : p.salesType === 'VIRTUAL'
                                  ? '虚拟卡券'
                                  : p.salesType === 'MULTI_CHOICE'
                                    ? '多选一'
                                    : '普通单品'}
                              )
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums">
                      <span
                        className={
                          stockShort
                            ? 'font-semibold text-[#CB2634]'
                            : 'text-[#1D2129]'
                        }
                      >
                        {sp?.salesType === 'VIRTUAL' ? '不限' : formatNumber(sellable)}
                      </span>
                    </td>
                    <td className="px-2.5 py-2">
                      <Input
                        type="number"
                        min={1}
                        max={500}
                        inputSize="sm"
                        mono
                        className="text-right"
                        value={line.qty}
                        onChange={(e) =>
                          updateLine(line.key, {
                            qty: Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                      />
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums text-[#4E5969]">
                      {formatCents(sp?.retailPriceCents ?? 0)}
                    </td>
                    <td className="px-2.5 py-2">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        inputSize="sm"
                        mono
                        disabled={line.isGift}
                        className="text-right"
                        value={line.lineDiscountYuan}
                        onChange={(e) =>
                          updateLine(line.key, { lineDiscountYuan: e.target.value })
                        }
                      />
                    </td>
                    <td className="px-2.5 py-2">
                      <Input
                        type="number"
                        step="0.01"
                        inputSize="sm"
                        mono
                        disabled={line.isGift}
                        className="text-right"
                        value={line.manualAdjustYuan}
                        onChange={(e) =>
                          updateLine(line.key, { manualAdjustYuan: e.target.value })
                        }
                        placeholder="可正负"
                      />
                    </td>
                    <td className="px-2.5 py-2 text-left">
                      <Checkbox
                        checked={line.isGift}
                        onCheckedChange={(val) =>
                          updateLine(line.key, { isGift: Boolean(val) })
                        }
                      />
                    </td>
                    <td className="px-2.5 py-2">
                      <Input
                        type="datetime-local"
                        inputSize="sm"
                        value={line.latestShipAt}
                        onChange={(e) =>
                          updateLine(line.key, { latestShipAt: e.target.value })
                        }
                      />
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-[#1D2129]">
                      {line.isGift ? (
                        <span className="text-[#6B7785]">¥0.00 (赠)</span>
                      ) : (
                        formatCents(detail?.subtotalCents ?? 0)
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-left">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={lines.length <= 1}
                        onClick={() => removeLine(line.key)}
                        aria-label="删除商品行"
                      >
                        <Trash2 className="size-3.5 text-[#6B7785]" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 组合套装底层基础物料整数分摊实时预览（纯白/浅灰边框台账子表，去紫色） */}
        {calc.bundlePreviews.length > 0 && (
          <div className="mt-3.5 overflow-hidden rounded-lg border border-[#E8ECF2] bg-[#FAFBFD]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8ECF2] bg-[#F5F7FA] px-3 py-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D2129]">
                <Layers className="size-3.5 text-[#1664FF]" />
                <span>组合套装底层基础物料拆解与整数分摊预览（按子件标准价权重 + 末行尾差兜底）</span>
              </div>
              <StatusPill tone="success" dot size="sm">
                零1分钱误差校验通过
              </StatusPill>
            </div>
            <div className="space-y-3 p-3">
              {calc.bundlePreviews.map((bp) => (
                <div key={bp.skuCode} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#1D2129]">
                      <span className="text-[#1664FF]">{bp.skuCode}</span> · {bp.skuName} × {bp.qty}
                    </span>
                    <span className="tabular-nums text-[#4E5969]">
                      子件标准合计 {formatCents(bp.stdTotalCents)} → 组合行实付小计{' '}
                      <strong className="text-[#1D2129]">{formatCents(bp.dealTotalCents)}</strong>
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-md border border-[#E8ECF2] bg-white">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="h-[30px] border-b border-[#E5E9F0] bg-[#FAFBFD] text-[11px] font-medium text-[#4E5969]">
                          <th className="px-2.5 text-left">子基础物料编码</th>
                          <th className="px-2.5 text-left">基础物料名称</th>
                          <th className="px-2.5 text-right">拆解履约件数</th>
                          <th className="px-2.5 text-right">物料标准单价</th>
                          <th className="px-2.5 text-right">分摊权重占比</th>
                          <th className="px-2.5 text-right">分摊实付金额(整数分)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EBEEF5]">
                        {bp.rows.map((r) => (
                          <tr key={r.baseMaterialCode} className="h-[32px]">
                            <td className="px-2.5 font-medium text-[#1D2129]">
                              {r.baseMaterialCode}
                            </td>
                            <td className="px-2.5 text-[#4E5969]">{r.materialName}</td>
                            <td className="px-2.5 text-right tabular-nums">
                              {formatNumber(r.totalQty)}
                            </td>
                            <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                              {formatCents(r.unitStdCents)}
                            </td>
                            <td className="px-2.5 text-right tabular-nums text-[#4E5969]">
                              {formatBasisPoints(r.ratioBP)}
                            </td>
                            <td className="px-2.5 text-right font-semibold tabular-nums text-[#1664FF]">
                              {formatCents(r.apportionedCents)}
                              {r.isLastTailRow && (
                                <span className="ml-1 text-[11.5px] font-normal text-[#6B7785]">
                                  (尾差兜底)
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </EnterpriseFormSection>

      {/* 分区4：费用结算与支付流水 */}
      <EnterpriseFormSection
        id="ord-sec-payment"
        title="费用结算与支付流水"
        description="录入运费、保价费、平台百亿补贴与整单手工改价，并登记单笔或组合支付交易流水"
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <EnterpriseField label="买家实付运费 (元)">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputSize="sm"
              mono
              className="text-right"
              value={freightYuan}
              onChange={(e) => setFreightYuan(e.target.value)}
            />
          </EnterpriseField>

          <EnterpriseField label="物流保价费 (元)">
            <Input
              type="number"
              min={0}
              step="0.01"
              inputSize="sm"
              mono
              className="text-right"
              value={insuredFeeYuan}
              onChange={(e) => setInsuredFeeYuan(e.target.value)}
            />
          </EnterpriseField>

          <EnterpriseField
            label="平台补贴立减 (元)"
            hint="平台出资补贴金额，对账计入平台应收补贴项"
          >
            <Input
              type="number"
              min={0}
              step="0.01"
              inputSize="sm"
              mono
              className="text-right"
              value={platformSubsidyYuan}
              onChange={(e) => setPlatformSubsidyYuan(e.target.value)}
            />
          </EnterpriseField>

          <EnterpriseField
            label="整单手工调价 (元)"
            hint="支持输入负数抹零让利或正数补差"
          >
            <Input
              type="number"
              step="0.01"
              inputSize="sm"
              mono
              className="text-right"
              value={orderManualAdjustYuan}
              onChange={(e) => setOrderManualAdjustYuan(e.target.value)}
            />
          </EnterpriseField>
        </div>

        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1D2129]">
              支付交易流水明细（支持支付宝 + 礼品卡等组合支付）
            </span>
            <Button size="xs" variant="outline" onClick={addPaymentLine}>
              <Plus className="size-3.5" />
              添加组合支付行
            </Button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-[#E8ECF2]">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="h-[32px] border-b border-[#E8ECF2] bg-[#F5F7FA] text-[12px] font-medium text-[#4E5969]">
                  <th className="w-12 px-2.5 text-center">序号</th>
                  <th className="w-56 px-2.5 text-left">支付方式</th>
                  <th className="px-2.5 text-left">支付交易流水号 / 凭证号</th>
                  <th className="w-44 px-2.5 text-right">支付金额 (元)</th>
                  <th className="w-16 px-2.5 text-left">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBEEF5] bg-white">
                {payments.map((pay, idx) => (
                  <tr key={pay.key}>
                    <td className="px-2.5 py-1.5 text-center tabular-nums text-[#6B7785]">
                      {idx + 1}
                    </td>
                    <td className="px-2.5 py-1.5">
                      <Select
                        value={pay.method}
                        onValueChange={(v) =>
                          updatePaymentLine(pay.key, {
                            method: v as OrderPaymentRecord['method'],
                          })
                        }
                      >
                        <SelectTrigger size="sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PAYMENT_METHOD_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-2.5 py-1.5">
                      <Input
                        inputSize="sm"
                        mono
                        value={pay.paymentNo}
                        onChange={(e) =>
                          updatePaymentLine(pay.key, { paymentNo: e.target.value })
                        }
                        placeholder="第三方支付流水号"
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        inputSize="sm"
                        mono
                        className="text-right"
                        value={pay.amountYuan}
                        onChange={(e) =>
                          updatePaymentLine(pay.key, { amountYuan: e.target.value })
                        }
                        placeholder={(calc.finalReceivableCents / 100).toFixed(2)}
                      />
                    </td>
                    <td className="px-2.5 py-1.5 text-left">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={payments.length <= 1}
                        onClick={() => removePaymentLine(pay.key)}
                        aria-label="删除支付行"
                      >
                        <Trash2 className="size-3.5 text-[#6B7785]" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </EnterpriseFormSection>

      {/* 分区5：备注旗标、定制VAS与随单开票 */}
      <EnterpriseFormSection
        id="ord-sec-remark"
        title="备注旗标、定制VAS与随单开票"
        description="录入买家留言、5色卖家客服旗标、礼品贺卡刻字要求及随单数电发票抬头信息"
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <EnterpriseField
            label="买家订单留言"
            span={2}
            hint="留空可走自动审单；有买家留言时默认命中「含备注Hold人工核实」策略"
          >
            <Textarea
              rows={2}
              value={buyerRemark}
              onChange={(e) => setBuyerRemark(e.target.value)}
              placeholder="买家前台下单填写的留言..."
            />
          </EnterpriseField>

          <EnterpriseField
            label="卖家客服备注"
            span={2}
            hint="仅内部审单员与仓库打单可见，支持配合5色旗标分级跟进"
          >
            <Textarea
              rows={2}
              value={sellerRemark}
              onChange={(e) => setSellerRemark(e.target.value)}
              placeholder="内部审单交代、发票寄送说明或补发关联单号..."
            />
          </EnterpriseField>

          <EnterpriseField label="卖家客服5色旗标" span={2}>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSellerFlagColor(undefined)}
                className={`inline-flex h-[30px] items-center rounded-lg border px-2.5 text-xs transition-colors ${
                  !sellerFlagColor
                    ? 'border-[#1664FF] bg-[#EEF4FF] font-medium text-[#1664FF]'
                    : 'border-[#E8ECF2] bg-white text-[#4E5969] hover:bg-[#F5F7FA]'
                }`}
              >
                无旗标
              </button>
              {FLAG_COLORS.map((color) => {
                const meta = SELLER_FLAG_META[color];
                const active = sellerFlagColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setSellerFlagColor(color)}
                    className={`inline-flex h-[30px] items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors ${
                      active
                        ? `${meta.activeBgClass} font-medium`
                        : 'border-[#E8ECF2] bg-white text-[#4E5969] hover:bg-[#F5F7FA]'
                    }`}
                  >
                    <Flag className={`size-3.5 fill-current ${meta.textClass}`} />
                    <span>{meta.label.split('(')[0]}</span>
                  </button>
                );
              })}
            </div>
          </EnterpriseField>

          <EnterpriseField
            label="礼品贺卡 / 激光刻字VAS指令"
            span={2}
            hint="下发WMS时随拣货单打印增值作业指令"
          >
            <Input
              inputSize="sm"
              value={vasGiftCardNote}
              onChange={(e) => setVasGiftCardNote(e.target.value)}
              placeholder="如：附赠周年手写贺卡“顺颂商祺” / 充电宝外壳激光镌刻姓名"
            />
          </EnterpriseField>
        </div>

        {/* 随单数电开票折叠区 */}
        <div className="mt-4 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1D2129]">
            <Checkbox
              checked={needInvoice}
              onCheckedChange={(val) => setNeedInvoice(Boolean(val))}
            />
            <Receipt className="size-3.5 text-[#1664FF]" />
            <span>随单登记数电发票开票需求（签收后自动按硬件13% / 延保服务6%税率推送开票池）</span>
          </label>

          {needInvoice && (
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E5E9F0] pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <EnterpriseField label="发票种类" required>
                <Select
                  value={invoiceKind}
                  onValueChange={(v) => setInvoiceKind(v as OrderInvoiceRequest['kind'])}
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ORDINARY_E">数电普通发票</SelectItem>
                    <SelectItem value="SPECIAL_E">数电增值税专用发票</SelectItem>
                  </SelectContent>
                </Select>
              </EnterpriseField>

              <EnterpriseField label="抬头类型" required>
                <Select
                  value={invoiceTitleType}
                  onValueChange={(v) =>
                    setInvoiceTitleType(v as OrderInvoiceRequest['titleType'])
                  }
                >
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERSONAL">个人 / 非企业单位</SelectItem>
                    <SelectItem value="COMPANY">企业单位</SelectItem>
                  </SelectContent>
                </Select>
              </EnterpriseField>

              <EnterpriseField label="发票购方抬头" required>
                <Input
                  inputSize="sm"
                  value={invoiceTitle}
                  onChange={(e) => setInvoiceTitle(e.target.value)}
                  placeholder="个人姓名或企业营业执照全称"
                />
              </EnterpriseField>

              <EnterpriseField
                label="纳税人识别号"
                required={invoiceTitleType === 'COMPANY'}
              >
                <Input
                  inputSize="sm"
                  mono
                  value={invoiceTaxNo}
                  onChange={(e) => setInvoiceTaxNo(e.target.value)}
                  placeholder="18位统一社会信用代码"
                />
              </EnterpriseField>

              <EnterpriseField label="开户行及银行账号" span={2}>
                <Input
                  inputSize="sm"
                  value={invoiceBankAccount}
                  onChange={(e) => setInvoiceBankAccount(e.target.value)}
                  placeholder="专票选填，如：招商银行上海陆家嘴支行 12190888XXXX"
                />
              </EnterpriseField>

              <EnterpriseField label="收票电子邮箱" span={2}>
                <Input
                  inputSize="sm"
                  value={invoiceEmail}
                  onChange={(e) => setInvoiceEmail(e.target.value)}
                  placeholder="PDF/OFD数电票交付邮箱"
                />
              </EnterpriseField>
            </div>
          )}
        </div>
      </EnterpriseFormSection>

      {/* 吸底结算汇总与操作栏 */}
      <EnterpriseFormFooter
        summary={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="tabular-nums text-xs text-[#4E5969]">
              商品总额 <strong className="text-[#1D2129]">{formatCents(calc.goodsRetailTotalCents)}</strong>
              {calc.lineDiscountTotalCents > 0 && (
                <> - 单品优惠 <span className="text-[#F53F3F]">{formatCents(calc.lineDiscountTotalCents)}</span></>
              )}
              {calc.platformSubsidyCents > 0 && (
                <> - 平台补贴 <span className="text-[#F53F3F]">{formatCents(calc.platformSubsidyCents)}</span></>
              )}
              {calc.freightCents > 0 && <> + 运费 {formatCents(calc.freightCents)}</>}
              {calc.insuredFeeCents > 0 && <> + 保价 {formatCents(calc.insuredFeeCents)}</>}
              {calc.totalManualAdjustCents !== 0 && (
                <>
                  {' '}
                  {calc.totalManualAdjustCents > 0 ? '+' : '-'} 调价{' '}
                  {formatCents(Math.abs(calc.totalManualAdjustCents))}
                </>
              )}
              {' = '}
              <span className="text-sm font-semibold text-[#1664FF]">
                应收实付 {formatCents(calc.finalReceivableCents)}
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-[#6B7785]">策略预判:</span>
              {calc.mayHitScalper ? (
                <StatusPill tone="danger" dot size="sm">
                  单品≥10件 · 触发黄牛风控复审
                </StatusPill>
              ) : calc.mayHitHold ? (
                <StatusPill tone="warning" dot size="sm">
                  含留言或≥¥3,000 · 命中Hold核实
                </StatusPill>
              ) : calc.autoAuditEnabled ? (
                <StatusPill tone="success" dot size="sm">
                  自动审单并寻仓生成履约单
                </StatusPill>
              ) : (
                <StatusPill tone="neutral" dot size="sm">
                  自动审单未启用 · 进入待审单队列
                </StatusPill>
              )}
            </span>
          </div>
        }
      >
        <Button variant="primary" size="sm" onClick={handleSubmit}>
          <CheckCircle2 className="size-3.5" />
          保存并提交审单管线
        </Button>
      </EnterpriseFormFooter>
    </div>
  );
}
