/**
 * 策略中心 11 类 StrategyCategory 统一中文化 Schema 配置（供 RuleBuilder 双向渲染与右侧沙箱试跑）
 * 动态读取全局 master.shops / master.carriers / master.tags / product.baseMaterials，确保零静态割裂
 */

import type { RuleSamplePreset } from '@/components/oms';
import type {
  ActionSchema,
  AfterSalesAutoAuditAction,
  AnyStrategyAction,
  AutoAuditAction,
  FieldSchema,
  GwpPromotionAction,
  HoldRuleAction,
  InventorySyncAction,
  InvoiceDelayAction,
  LogisticsMatchAction,
  MergeSplitAction,
  OmsStoreState,
  OrderTaggingAction,
  ScalperGuardAction,
  StrategyCategory,
  WarehouseRoutingAction,
} from '@/types';

export interface StrategyCategoryBundle {
  fieldSchemas: FieldSchema[];
  actionSchemas: ActionSchema[];
  samplePresets: RuleSamplePreset[];
  defaultAction: AnyStrategyAction;
}

export const ORDER_TYPE_OPTIONS = [
  { value: 'NORMAL', label: '标准零售单 (NORMAL)' },
  { value: 'PRESALE_DEPOSIT', label: '定金预售单 (PRESALE_DEPOSIT)' },
  { value: 'PRESALE_FULL', label: '全款预售单 (PRESALE_FULL)' },
  { value: 'O2O_PICKUP', label: '门店自提单 (O2O_PICKUP)' },
  { value: 'DEALER_DROP', label: '经销商代发 (DEALER_DROP)' },
  { value: 'EXCHANGE', label: '换货订单 (EXCHANGE)' },
  { value: 'RESHIP', label: '补寄订单 (RESHIP)' },
];

export const PLATFORM_OPTIONS = [
  { value: 'TMALL', label: '天猫 (TMALL)' },
  { value: 'JD', label: '京东 (JD)' },
  { value: 'DOUYIN', label: '抖音 (DOUYIN)' },
  { value: 'WECHAT_MINI', label: '官网小程序 (WECHAT_MINI)' },
  { value: 'OFFLINE_STORE', label: '线下体验店 (OFFLINE_STORE)' },
  { value: 'B2B_DEALER', label: '经销商渠道 (B2B_DEALER)' },
];

export const PROVINCE_OPTIONS = [
  { value: '上海市', label: '上海市' },
  { value: '北京市', label: '北京市' },
  { value: '广东省', label: '广东省' },
  { value: '浙江省', label: '浙江省' },
  { value: '江苏省', label: '江苏省' },
  { value: '安徽省', label: '安徽省' },
  { value: '福建省', label: '福建省' },
  { value: '湖北省', label: '湖北省' },
  { value: '四川省', label: '四川省' },
  { value: '天津市', label: '天津市' },
  { value: '河北省', label: '河北省' },
  { value: '山东省', label: '山东省' },
  { value: '西藏自治区', label: '西藏自治区' },
  { value: '新疆维吾尔自治区', label: '新疆维吾尔自治区' },
  { value: '青海省', label: '青海省' },
  { value: '海南省', label: '海南省' },
];

export const CITY_OPTIONS = [
  { value: '上海市', label: '上海市' },
  { value: '北京市', label: '北京市' },
  { value: '深圳市', label: '深圳市' },
  { value: '广州市', label: '广州市' },
  { value: '杭州市', label: '杭州市' },
  { value: '南京市', label: '南京市' },
  { value: '苏州市', label: '苏州市' },
  { value: '武汉市', label: '武汉市' },
  { value: '成都市', label: '成都市' },
  { value: '拉萨市', label: '拉萨市' },
];

export const AFTERSALES_TYPE_OPTIONS = [
  { value: 'REFUND_ONLY', label: '仅退款 (REFUND_ONLY)' },
  { value: 'RETURN_REFUND', label: '退货退款 (RETURN_REFUND)' },
  { value: 'EXCHANGE', label: '换货 (EXCHANGE)' },
  { value: 'RESHIP', label: '补寄 (RESHIP)' },
  { value: 'COMPENSATE', label: '额外直赔 (COMPENSATE)' },
];

export const ORDER_STATUS_OPTIONS = [
  { value: 'PENDING_AUDIT', label: '待审' },
  { value: 'AUDITED', label: '已审' },
  { value: 'PENDING_SHIPMENT', label: '待发货' },
  { value: 'SHIPPED', label: '已发货' },
  { value: 'COMPLETED', label: '已完成' },
];

export const LOGISTICS_SERVICE_OPTIONS = [
  { value: 'SF_EXPRESS_INSURED', label: '顺丰保价标快' },
  { value: 'JD_EXPRESS', label: '京东特快送' },
  { value: 'ZTO_STANDARD', label: '中通标准电商件' },
  { value: 'DADA_INTRA_CITY', label: '达达同城小时达' },
];

export const WAREHOUSE_SCORING_OPTIONS = [
  { value: 'FULL_ORDER_MATCH', label: '整单就全优先' },
  { value: 'NEAREST_REGION', label: '区域就近优先' },
  { value: 'PRIORITY_WEIGHT', label: '仓库权重优先' },
];

export const TAG_TONE_OPTIONS = [
  { value: 'info', label: '信息蓝 (info)' },
  { value: 'warning', label: '警示琥珀 (warning)' },
  { value: 'danger', label: '风险玫红 (danger)' },
  { value: 'success', label: '成功翠绿 (success)' },
  { value: 'special', label: '专属紫罗兰 (special)' },
  { value: 'neutral', label: '中性灰 (neutral)' },
];

/** 动态构建全站 11 类策略的 FieldSchema / ActionSchema / SamplePresets / DefaultAction */
export function buildStrategyCategoryBundle(
  category: StrategyCategory,
  state: OmsStoreState,
): StrategyCategoryBundle {
  const shopOptions = state.master.shops.map((s) => ({
    value: s.id,
    label: s.name,
  }));

  const carrierOptions = state.master.carriers.map((c) => ({
    value: c.code,
    label: `${c.name} (${c.code})`,
  }));

  const tagOptions = state.master.tags.map((t) => ({
    value: t.code,
    label: `${t.name} (${t.code})`,
  }));

  const materialOptions = state.product.baseMaterials.map((m) => ({
    value: m.code,
    label: `${m.name} (${m.code})`,
  }));

  const skuAndMaterialOptions = [
    ...state.product.baseMaterials.map((m) => ({
      value: m.code,
      label: `[物料] ${m.name} (${m.code})`,
    })),
    ...state.product.salesProducts.map((sp) => ({
      value: sp.skuCode,
      label: `[销售SKU] ${sp.name} (${sp.skuCode})`,
    })),
  ];

  const holdReasonOptions = state.master.reasonDicts
    .filter((r) => r.category === 'HOLD' && r.enabled)
    .map((r) => ({ value: r.code, label: `${r.label} (${r.code})` }));

  switch (category) {
    // ==================== 1. AUTO_AUDIT 自动审单放行 ====================
    case 'AUTO_AUDIT':
      return {
        fieldSchemas: [
          {
            key: 'hasBuyerRemark',
            label: '含买家备注',
            valueType: 'boolean',
            operators: ['EQ', 'NEQ'],
          },
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['LTE', 'LT', 'GTE', 'GT', 'EQ'],
            unit: '分',
          },
          {
            key: 'tags',
            label: '已有订单标签',
            valueType: 'string-array',
            operators: ['NOT_CONTAINS', 'CONTAINS', 'IN', 'NOT_IN'],
            options: tagOptions,
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'orderType',
            label: '订单类型',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: ORDER_TYPE_OPTIONS,
          },
          {
            key: 'totalItemQty',
            label: '购买总件数',
            valueType: 'number',
            operators: ['LTE', 'LT', 'GTE', 'GT'],
            unit: '件',
          },
          {
            key: 'buyerRemark',
            label: '买家留言内容',
            valueType: 'string',
            operators: ['CONTAINS', 'NOT_CONTAINS', 'EQ'],
          },
        ],
        actionSchemas: [
          {
            key: 'audit-release',
            label: '自动审单放行',
            tone: 'success',
            paramFields: [
              { key: 'autoApprove', label: '启用免审自动通过', type: 'boolean' },
              { key: 'allowNegativeStock', label: '允许负库存审单', type: 'boolean' },
            ],
          },
          {
            key: 'audit-price',
            label: '价格容差质检',
            tone: 'warning',
            paramFields: [
              { key: 'enforcePriceCheck', label: '开启价格校验', type: 'boolean' },
              { key: 'priceToleranceCents', label: '容差上限', type: 'number', unit: '分' },
            ],
          },
          {
            key: 'audit-remark',
            label: '无害备注自动忽略词',
            tone: 'info',
            paramFields: [
              { key: 'ignoreRemarkKeywords', label: '白名单关键词', type: 'multi-select' },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'audit-normal',
            name: '标准现货单(¥399)',
            description: '京东140W氮化镓单品，无备注，非黄牛',
            payload: {
              shopId: 'SHOP-JD-01',
              orderType: 'NORMAL',
              paidAmountCents: 39900,
              totalItemQty: 1,
              hasBuyerRemark: false,
              buyerRemark: '',
              tags: [],
            },
          },
          {
            id: 'audit-remark-high',
            name: '带备注大额单(¥3,590)',
            description: '天猫大额单且含开票留言，不满足自动放行',
            payload: {
              shopId: 'SHOP-TM-01',
              orderType: 'NORMAL',
              paidAmountCents: 359000,
              totalItemQty: 5,
              hasBuyerRemark: true,
              buyerRemark: '请发顺丰并随箱放企业抬头纸质清单',
              tags: ['TAG_HIGH_VALUE'],
            },
          },
          {
            id: 'audit-scalper-tagged',
            name: '已标黄牛单(阻断)',
            description: '已被前置风控加挂疑似黄牛标，禁止免审放行',
            payload: {
              shopId: 'SHOP-TM-01',
              orderType: 'NORMAL',
              paidAmountCents: 199500,
              totalItemQty: 12,
              hasBuyerRemark: false,
              buyerRemark: '',
              tags: ['TAG_SCALPER_SUSPECT'],
            },
          },
        ],
        defaultAction: {
          autoApprove: true,
          enforcePriceCheck: true,
          priceToleranceCents: 100,
          allowNegativeStock: false,
          ignoreRemarkKeywords: ['请尽快发货', '放快递柜'],
        } satisfies AutoAuditAction,
      };

    // ==================== 2. HOLD_RULE Hold暂存策略 ====================
    case 'HOLD_RULE':
      return {
        fieldSchemas: [
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'LT', 'EQ'],
            unit: '分',
          },
          {
            key: 'hasBuyerRemark',
            label: '含买家备注',
            valueType: 'boolean',
            operators: ['EQ', 'NEQ'],
          },
          {
            key: 'orderType',
            label: '订单类型',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: ORDER_TYPE_OPTIONS,
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'buyerRemark',
            label: '买家留言内容',
            valueType: 'string',
            operators: ['CONTAINS', 'NOT_CONTAINS', 'EQ'],
          },
          {
            key: 'receiverProvince',
            label: '收货省份',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: PROVINCE_OPTIONS,
          },
          {
            key: 'tags',
            label: '订单标签',
            valueType: 'string-array',
            operators: ['CONTAINS', 'NOT_CONTAINS'],
            options: tagOptions,
          },
        ],
        actionSchemas: [
          {
            key: 'hold-mode',
            label: 'Hold暂存模式',
            tone: 'warning',
            paramFields: [
              {
                key: 'holdType',
                label: '释放方式',
                type: 'select',
                options: [
                  { value: 'DURATION_MINUTES', label: '按时长自动释放' },
                  { value: 'MANUAL_RELEASE', label: '人工审核解Hold' },
                  { value: 'PRESALE_WAIT_BALANCE', label: '预售待付尾款释放' },
                ],
              },
              { key: 'durationMinutes', label: '缓冲时长', type: 'number', unit: '分钟' },
            ],
          },
          {
            key: 'hold-reason',
            label: 'Hold原因归类',
            tone: 'info',
            paramFields: [
              {
                key: 'holdReasonCode',
                label: '原因编码',
                type: holdReasonOptions.length > 0 ? 'select' : 'text',
                options: holdReasonOptions,
              },
              { key: 'holdReasonLabel', label: '展示文案', type: 'text' },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'hold-normal-tm',
            name: '天猫普通单(¥499)',
            description: '验证开启15分钟缓冲规则后是否进入Hold池',
            payload: {
              shopId: 'SHOP-TM-01',
              orderType: 'NORMAL',
              paidAmountCents: 49900,
              hasBuyerRemark: false,
              buyerRemark: '',
              receiverProvince: '浙江省',
            },
          },
          {
            id: 'hold-big-remark',
            name: '大额带备注单(¥3,890)',
            description: '实付≥¥3000且含定制留言，触发人工核实Hold',
            payload: {
              shopId: 'SHOP-TM-01',
              orderType: 'NORMAL',
              paidAmountCents: 389000,
              hasBuyerRemark: true,
              buyerRemark: '周五后发货，企业礼品需防震加强包装',
              receiverProvince: '上海市',
            },
          },
          {
            id: 'hold-jd-clean',
            name: '京东无备注常规单',
            description: '不命中大额且非天猫抖音缓冲范围',
            payload: {
              shopId: 'SHOP-JD-01',
              orderType: 'NORMAL',
              paidAmountCents: 39900,
              hasBuyerRemark: false,
              buyerRemark: '',
              receiverProvince: '上海市',
            },
          },
        ],
        defaultAction: {
          holdType: 'DURATION_MINUTES',
          durationMinutes: 15,
          holdReasonCode: 'HOLD_PAY_BUFFER',
          holdReasonLabel: '付款后自助改单缓冲期',
        } satisfies HoldRuleAction,
      };

    // ==================== 3. MERGE_SPLIT 自动合单与拆单 ====================
    case 'MERGE_SPLIT':
      return {
        fieldSchemas: [
          {
            key: 'containsVirtualAndPhysical',
            label: '含实物+虚拟卡券',
            valueType: 'boolean',
            operators: ['EQ', 'NEQ'],
          },
          {
            key: 'hasPartialStockout',
            label: '存在部分缺货',
            valueType: 'boolean',
            operators: ['EQ', 'NEQ'],
          },
          {
            key: 'sameReceiver24hOrderCount',
            label: '24h同址下单数',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'EQ'],
            unit: '单',
          },
          {
            key: 'totalWeightGrams',
            label: '订单总重量',
            valueType: 'number',
            operators: ['LTE', 'LT', 'GTE', 'GT'],
            unit: 'g',
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'LTE', 'GT', 'LT'],
            unit: '分',
          },
        ],
        actionSchemas: [
          {
            key: 'ms-mode',
            label: '拆合模式与维度',
            tone: 'special',
            paramFields: [
              {
                key: 'mode',
                label: '动作类型',
                type: 'select',
                options: [
                  { value: 'SPLIT', label: '自动拆单 (SPLIT)' },
                  { value: 'MERGE', label: '自动合单 (MERGE)' },
                ],
              },
              {
                key: 'splitDimension',
                label: '拆单维度',
                type: 'select',
                options: [
                  { value: 'BY_MATERIAL_CATEGORY', label: '按实物/虚拟品拆分' },
                  { value: 'BY_STOCK_AVAILABILITY', label: '按库存拆现货先发' },
                  { value: 'BY_WEIGHT_LIMIT', label: '按超重包裹拆分' },
                  { value: 'BY_WAREHOUSE', label: '按发货仓拆分' },
                ],
              },
            ],
          },
          {
            key: 'ms-merge-params',
            label: '合单窗口与VAS标识',
            tone: 'info',
            paramFields: [
              { key: 'mergeWindowHours', label: '合单时间窗', type: 'number', unit: '小时' },
              { key: 'maxMergeWeightGrams', label: '合单上限重量', type: 'number', unit: 'g' },
              { key: 'vasCode', label: 'VAS合包服务码', type: 'text' },
            ],
          },
          {
            key: 'ms-guard',
            label: '拆单后合单防护',
            tone: 'neutral',
            paramFields: [
              {
                key: 'allowCrossOrderMergeAfterSplit',
                label: '拆单后允许跨单复合',
                type: 'boolean',
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'ms-virtual-physical',
            name: '充电头+Care+延保卡',
            description: '同时含硬件实物与虚拟延保卡，触发自动拆单',
            payload: {
              shopId: 'SHOP-TM-01',
              containsVirtualAndPhysical: true,
              hasPartialStockout: false,
              sameReceiver24hOrderCount: 1,
              totalWeightGrams: 320,
              paidAmountCents: 59800,
            },
          },
          {
            id: 'ms-partial-stockout',
            name: '部分缺货现货拆单测试',
            description: '模拟剧本①-E：开启STR-MS-002后自动先发现货',
            payload: {
              shopId: 'SHOP-WX-01',
              containsVirtualAndPhysical: false,
              hasPartialStockout: true,
              sameReceiver24hOrderCount: 1,
              totalWeightGrams: 1200,
              paidAmountCents: 149500,
            },
          },
          {
            id: 'ms-same-addr-merge',
            name: '同址24h复购轻件合单',
            description: '24h内同买家同地址第2笔订单，总重1.4kg≤10kg',
            payload: {
              shopId: 'SHOP-TM-01',
              containsVirtualAndPhysical: false,
              hasPartialStockout: false,
              sameReceiver24hOrderCount: 2,
              totalWeightGrams: 1400,
              paidAmountCents: 47800,
            },
          },
        ],
        defaultAction: {
          mode: 'SPLIT',
          splitDimension: 'BY_MATERIAL_CATEGORY',
          allowCrossOrderMergeAfterSplit: false,
          mergeWindowHours: 24,
          maxMergeWeightGrams: 10000,
        } satisfies MergeSplitAction,
      };

    // ==================== 4. WAREHOUSE_ROUTING 智能寻仓与仓店路由 ====================
    case 'WAREHOUSE_ROUTING':
      return {
        fieldSchemas: [
          {
            key: 'receiverCity',
            label: '收货城市',
            valueType: 'enum',
            operators: ['IN', 'NOT_IN', 'EQ', 'NEQ'],
            options: CITY_OPTIONS,
          },
          {
            key: 'receiverProvince',
            label: '收货省份',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: PROVINCE_OPTIONS,
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'orderType',
            label: '订单类型',
            valueType: 'enum',
            operators: ['NEQ', 'EQ', 'IN', 'NOT_IN'],
            options: ORDER_TYPE_OPTIONS,
          },
          {
            key: 'baseMaterialCode',
            label: '试跑物料SKU',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN'],
            options: materialOptions,
          },
          {
            key: 'totalItemQty',
            label: '试跑需求件数',
            valueType: 'number',
            operators: ['GTE', 'LTE', 'GT', 'LT'],
            unit: '件',
          },
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'LTE'],
            unit: '分',
          },
        ],
        actionSchemas: [
          {
            key: 'wr-node-pref',
            label: '仓店履约模式',
            tone: 'special',
            paramFields: [
              {
                key: 'nodePreference',
                label: '寻源优先级',
                type: 'select',
                options: [
                  { value: 'STORE_THEN_WAREHOUSE', label: '门店O2O优先 → 大仓兜底' },
                  { value: 'WAREHOUSE_ONLY', label: '仅电商大仓优先' },
                  { value: 'WAREHOUSE_THEN_STORE', label: '电商大仓优先 → 门店兜底' },
                ],
              },
              { key: 'allowMultiWarehouseSplit', label: '允许跨仓贪心拆单', type: 'boolean' },
            ],
          },
          {
            key: 'wr-scoring',
            label: '寻仓评分序与门店SLA',
            tone: 'info',
            paramFields: [
              {
                key: 'scoringOrder',
                label: '评分维度',
                type: 'multi-select',
                options: WAREHOUSE_SCORING_OPTIONS,
              },
              { key: 'storeAcceptSlaMinutes', label: '门店接单SLA', type: 'number', unit: '分钟' },
              { key: 'storeMaxConcurrentOrders', label: '门店并发上限', type: 'number', unit: '单' },
            ],
          },
          {
            key: 'wr-weights',
            label: '三大中心仓权重',
            tone: 'success',
            paramFields: [
              { key: 'warehousePriorityWeights.0.weight', label: '华东仓(SH)权重', type: 'number' },
              { key: 'warehousePriorityWeights.1.weight', label: '华南仓(SZ)权重', type: 'number' },
              { key: 'warehousePriorityWeights.2.weight', label: '华北仓(BJ)权重', type: 'number' },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'wr-sh-o2o',
            name: '上海静安·氮化镓140W',
            description: '小程序上海同城单，门店优先将分派上海静安体验店',
            payload: {
              shopId: 'SHOP-WX-01',
              orderType: 'NORMAL',
              receiverProvince: '上海市',
              receiverCity: '上海市',
              baseMaterialCode: 'QS-GAN-140W',
              totalItemQty: 1,
              paidAmountCents: 39900,
            },
          },
          {
            id: 'wr-sz-o2o',
            name: '深圳南山·USB4扩展坞',
            description: '天猫深圳单，门店优先匹配深圳万象城店，切大仓走华南仓',
            payload: {
              shopId: 'SHOP-TM-01',
              orderType: 'NORMAL',
              receiverProvince: '广东省',
              receiverCity: '深圳市',
              baseMaterialCode: 'QS-DOCK-USB4',
              totalItemQty: 1,
              paidAmountCents: 69900,
            },
          },
          {
            id: 'wr-hz-central',
            name: '杭州滨江·Qi2无线充',
            description: '非体验店城市，按就全>就近命中华东中心仓',
            payload: {
              shopId: 'SHOP-JD-01',
              orderType: 'NORMAL',
              receiverProvince: '浙江省',
              receiverCity: '杭州市',
              baseMaterialCode: 'QS-MAG-QI2',
              totalItemQty: 2,
              paidAmountCents: 49800,
            },
          },
          {
            id: 'wr-bj-shortage',
            name: '北京朝阳·充电宝50件(缺货)',
            description: '需求超单仓可用，验证跨仓拆分或报缺判定',
            payload: {
              shopId: 'SHOP-WX-01',
              orderType: 'NORMAL',
              receiverProvince: '北京市',
              receiverCity: '北京市',
              baseMaterialCode: 'QS-PB-20K',
              totalItemQty: 50,
              paidAmountCents: 1495000,
            },
          },
        ],
        defaultAction: {
          nodePreference: 'WAREHOUSE_ONLY',
          scoringOrder: ['FULL_ORDER_MATCH', 'NEAREST_REGION', 'PRIORITY_WEIGHT'],
          allowMultiWarehouseSplit: true,
          storeMaxConcurrentOrders: 30,
          storeAcceptSlaMinutes: 15,
          warehousePriorityWeights: [
            { warehouseId: 'WH-EC-SH', weight: 100 },
            { warehouseId: 'WH-SC-SZ', weight: 95 },
            { warehouseId: 'WH-NC-BJ', weight: 90 },
          ],
        } satisfies WarehouseRoutingAction,
      };

    // ==================== 5. LOGISTICS_MATCH 分物流匹配与停运管控 ====================
    case 'LOGISTICS_MATCH':
      return {
        fieldSchemas: [
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'LT', 'EQ'],
            unit: '分',
          },
          {
            key: 'tags',
            label: '订单标签',
            valueType: 'string-array',
            operators: ['CONTAINS', 'NOT_CONTAINS', 'IN'],
            options: tagOptions,
          },
          {
            key: 'receiverProvince',
            label: '收货省份',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: PROVINCE_OPTIONS,
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'totalWeightGrams',
            label: '包裹预估重量',
            valueType: 'number',
            operators: ['GTE', 'LTE', 'GT', 'LT'],
            unit: 'g',
          },
        ],
        actionSchemas: [
          {
            key: 'log-primary',
            label: '首选承运商与保价',
            tone: 'info',
            paramFields: [
              { key: 'carrierCode', label: '首选物流商', type: 'select', options: carrierOptions },
              {
                key: 'serviceType',
                label: '快递服务产品',
                type: 'select',
                options: LOGISTICS_SERVICE_OPTIONS,
              },
              { key: 'insuredRequired', label: '强制顺丰/高值保价', type: 'boolean' },
            ],
          },
          {
            key: 'log-blacklist',
            label: '区域停运黑名单与降级',
            tone: 'danger',
            paramFields: [
              {
                key: 'blacklistProvinces',
                label: '停运黑名单省份',
                type: 'multi-select',
                options: PROVINCE_OPTIONS,
              },
              {
                key: 'fallbackCarrierCode',
                label: '停运降级承运商',
                type: 'select',
                options: carrierOptions,
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'log-high-value',
            name: '高值3C保价单(¥1,299)',
            description: '实付≥¥800且带高值标，强制顺丰保价标快',
            payload: {
              shopId: 'SHOP-TM-01',
              paidAmountCents: 129900,
              receiverProvince: '上海市',
              totalWeightGrams: 780,
              tags: ['TAG_HIGH_VALUE'],
            },
          },
          {
            id: 'log-normal-zto',
            name: '常规配件单(¥199·杭州)',
            description: '实付<¥800，正常匹配中通标快',
            payload: {
              shopId: 'SHOP-TM-01',
              paidAmountCents: 19900,
              receiverProvince: '浙江省',
              totalWeightGrams: 260,
              tags: [],
            },
          },
          {
            id: 'log-tibet-fallback',
            name: '西藏停运自动降级单',
            description: '命中中通规则但西藏处于停运黑名单，自动降级京东物流',
            payload: {
              shopId: 'SHOP-JD-01',
              paidAmountCents: 29900,
              receiverProvince: '西藏自治区',
              totalWeightGrams: 420,
              tags: [],
            },
          },
        ],
        defaultAction: {
          carrierCode: 'SF',
          serviceType: 'SF_EXPRESS_INSURED',
          blacklistProvinces: [],
          fallbackCarrierCode: 'JD_LOGISTICS',
          insuredRequired: true,
        } satisfies LogisticsMatchAction,
      };

    // ==================== 6. INVENTORY_SYNC 库存同步与阶梯分配 ====================
    case 'INVENTORY_SYNC':
      return {
        fieldSchemas: [
          {
            key: 'sellable',
            label: '逻辑仓可售标识',
            valueType: 'boolean',
            operators: ['EQ', 'NEQ'],
          },
          {
            key: 'shopId',
            label: '目标同步店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'baseMaterialCode',
            label: '基础物料编码',
            valueType: 'enum',
            operators: ['EQ', 'IN', 'NOT_IN'],
            options: materialOptions,
          },
          {
            key: 'basePoolAvailableQty',
            label: '可发布共享池余量',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'LT'],
            unit: '件',
          },
        ],
        actionSchemas: [
          {
            key: 'inv-ladder',
            label: '高/中水位阶梯防超卖 λ',
            tone: 'special',
            paramFields: [
              { key: 'highWatermarkQty', label: '高水位阈值', type: 'number', unit: '件' },
              { key: 'highLadderFactor', label: '高水位系数 λ', type: 'number' },
              { key: 'midWatermarkQty', label: '中水位阈值', type: 'number', unit: '件' },
              { key: 'midLadderFactor', label: '中水位系数 λ', type: 'number' },
            ],
          },
          {
            key: 'inv-low-protect',
            label: '低水位保护与安全库存',
            tone: 'warning',
            paramFields: [
              {
                key: 'lowMode',
                label: '低水位策略',
                type: 'select',
                options: [
                  { value: 'PRIMARY_SHOP_ONLY', label: '仅保主店 (关闭多渠共享)' },
                  { value: 'FIXED_QUOTA', label: '各店固定配额上限' },
                ],
              },
              { key: 'primaryShopId', label: '保护主店铺', type: 'select', options: shopOptions },
              { key: 'fixedQuotaQty', label: '低水位固定配额', type: 'number', unit: '件' },
              { key: 'shopSafetyStockQty', label: '店铺默认安全库存', type: 'number', unit: '件' },
            ],
          },
          {
            key: 'inv-ratios',
            label: '公域/私域/经销共享比例',
            tone: 'info',
            paramFields: [
              { key: 'channelRatios.SHOP-TM-01', label: '天猫旗舰店 (0~1)', type: 'number' },
              { key: 'channelRatios.SHOP-JD-01', label: '京东自营店 (0~1)', type: 'number' },
              { key: 'channelRatios.SHOP-DY-01', label: '抖音直播间 (0~1)', type: 'number' },
              { key: 'channelRatios.SHOP-WX-01', label: '官网小程序 (0~1)', type: 'number' },
              { key: 'channelRatios.SHOP-B2B-01', label: '经销商代发 (0~1)', type: 'number' },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'inv-high',
            name: '高水位充裕品(QS-GAN-140W)',
            description: '共享池≥200件，按λ=1.0全额同步',
            payload: {
              sellable: true,
              shopId: 'SHOP-TM-01',
              baseMaterialCode: 'QS-GAN-140W',
              basePoolAvailableQty: 260,
            },
          },
          {
            id: 'inv-mid',
            name: '中水位防超卖(QS-DOCK-USB4)',
            description: '共享池50~199件，按λ=0.5折算防超卖',
            payload: {
              sellable: true,
              shopId: 'SHOP-DY-01',
              baseMaterialCode: 'QS-DOCK-USB4',
              basePoolAvailableQty: 118,
            },
          },
          {
            id: 'inv-low',
            name: '低水位预警(QS-PB-20K)',
            description: '共享池<50件，仅保天猫主店或切固定配额',
            payload: {
              sellable: true,
              shopId: 'SHOP-JD-01',
              baseMaterialCode: 'QS-PB-20K',
              basePoolAvailableQty: 36,
            },
          },
        ],
        defaultAction: {
          highWatermarkQty: 200,
          highLadderFactor: 1.0,
          midWatermarkQty: 50,
          midLadderFactor: 0.5,
          lowMode: 'PRIMARY_SHOP_ONLY',
          primaryShopId: 'SHOP-TM-01',
          fixedQuotaQty: 3,
          channelRatios: {
            'SHOP-TM-01': 0.35,
            'SHOP-JD-01': 0.25,
            'SHOP-DY-01': 0.15,
            'SHOP-WX-01': 0.15,
            'SHOP-B2B-01': 0.1,
          },
          shopSafetyStockQty: 2,
        } satisfies InventorySyncAction,
      };

    // ==================== 7. GWP_PROMOTION GWP赠品与会员礼 ====================
    case 'GWP_PROMOTION':
      return {
        fieldSchemas: [
          {
            key: 'skuCodes',
            label: '订单包含SKU/物料',
            valueType: 'string-array',
            operators: ['CONTAINS', 'NOT_CONTAINS', 'IN', 'NOT_IN'],
            options: skuAndMaterialOptions,
          },
          {
            key: 'paidAmountCents',
            label: '订单实付金额',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'LT'],
            unit: '分',
          },
          {
            key: 'totalItemQty',
            label: '主品购买件数',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE'],
            unit: '件',
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'tags',
            label: '会员/订单标签',
            valueType: 'string-array',
            operators: ['CONTAINS', 'NOT_CONTAINS'],
            options: tagOptions,
          },
        ],
        actionSchemas: [
          {
            key: 'gwp-quota',
            label: '加赠模式与限量名额',
            tone: 'special',
            paramFields: [
              {
                key: 'grantMode',
                label: '激励类型',
                type: 'select',
                options: [
                  { value: 'TOP_M_LIMITED', label: '大促前M名限量赠' },
                  { value: 'AMOUNT_THRESHOLD', label: '单笔满额赠' },
                  { value: 'QTY_THRESHOLD', label: '单笔满件赠' },
                  { value: 'MEMBER_GIFT', label: '黑金会员复购礼' },
                ],
              },
              { key: 'quotaLimit', label: '名额上限 (0不限)', type: 'number', unit: '名' },
              { key: 'grantedCount', label: '已发放名额', type: 'number', unit: '名' },
            ],
          },
          {
            key: 'gwp-gift',
            label: '主赠品与缺货降级备品',
            tone: 'success',
            paramFields: [
              {
                key: 'gifts.0.baseMaterialCode',
                label: '主赠物料',
                type: 'select',
                options: materialOptions,
              },
              { key: 'gifts.0.qty', label: '单单赠件数', type: 'number', unit: '件' },
              {
                key: 'gifts.0.fallbackMaterialCode',
                label: '主赠缺货降级备品',
                type: 'select',
                options: materialOptions,
              },
            ],
          },
          {
            key: 'gwp-guard',
            label: '叠加规则与库存校验',
            tone: 'info',
            paramFields: [
              { key: 'stackable', label: '允许与其他赠品叠加', type: 'boolean' },
              { key: 'multiBuyMultiGrant', label: '多买多赠', type: 'boolean' },
              { key: 'checkGiftStockBeforeGrant', label: '加赠前强校验赠品库存', type: 'boolean' },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'gwp-topm-dock',
            name: '抖音USB4扩展坞(剧本①-C)',
            description: '实付¥699含QS-DOCK-USB4，命中前50名赠收纳包',
            payload: {
              shopId: 'SHOP-DY-01',
              skuCodes: ['QS-DOCK-USB4', 'SP-DOCK-USB4'],
              paidAmountCents: 69900,
              totalItemQty: 1,
              tags: ['TAG_LIVE_URGENT'],
            },
          },
          {
            id: 'gwp-amount-1000',
            name: '天猫满¥1,197高客单',
            description: '满¥1,000命中STR-GWP-002加赠240W数显快充线',
            payload: {
              shopId: 'SHOP-TM-01',
              skuCodes: ['QS-GAN-140W', 'SP-GAN-140W'],
              paidAmountCents: 119700,
              totalItemQty: 3,
              tags: ['TAG_VIP_MEMBER'],
            },
          },
          {
            id: 'gwp-no-hit',
            name: '未达门槛配件单(¥158)',
            description: '实付不足¥500且不含扩展坞，不触发赠品',
            payload: {
              shopId: 'SHOP-TM-01',
              skuCodes: ['QS-CBL-240W'],
              paidAmountCents: 15800,
              totalItemQty: 2,
              tags: [],
            },
          },
        ],
        defaultAction: {
          grantMode: 'TOP_M_LIMITED',
          quotaLimit: 50,
          grantedCount: 0,
          stackable: false,
          multiBuyMultiGrant: false,
          gifts: [
            {
              baseMaterialCode: 'QS-GIFT-BAG',
              qty: 1,
              fallbackMaterialCode: 'QS-CBL-240W',
            },
          ],
          checkGiftStockBeforeGrant: true,
        } satisfies GwpPromotionAction,
      };

    // ==================== 8. SCALPER_GUARD 黄牛防刷拦截 ====================
    case 'SCALPER_GUARD':
      return {
        fieldSchemas: [
          {
            key: 'maxSingleSkuQty',
            label: '单品最高购买件数',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'EQ'],
            unit: '件',
          },
          {
            key: 'sameReceiver24hOrderCount',
            label: '24h同址累计下单',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'EQ'],
            unit: '单',
          },
          {
            key: 'sameBuyer24hOrderCount',
            label: '24h同买家累计下单',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'EQ'],
            unit: '单',
          },
          {
            key: 'totalItemQty',
            label: '整单商品总件数',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE'],
            unit: '件',
          },
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE'],
            unit: '分',
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
        ],
        actionSchemas: [
          {
            key: 'scalp-block',
            label: '防刷拦截处置',
            tone: 'danger',
            paramFields: [
              {
                key: 'targetStatus',
                label: '拦截流转池',
                type: 'select',
                options: [
                  { value: 'REAUDIT', label: '强制入人工复审池 (REAUDIT)' },
                  { value: 'HOLD', label: '强制入Hold暂存池 (HOLD)' },
                ],
              },
              {
                key: 'riskLevel',
                label: '告警风险等级',
                type: 'select',
                options: [
                  { value: 'HIGH', label: '高风险 (HIGH)' },
                  { value: 'MEDIUM', label: '中风险 (MEDIUM)' },
                ],
              },
              { key: 'blockAutoAudit', label: '阻断自动免审放行', type: 'boolean' },
            ],
          },
          {
            key: 'scalp-tags',
            label: '风控自动加标',
            tone: 'warning',
            paramFields: [
              {
                key: 'addTags',
                label: '命中加挂标签',
                type: 'multi-select',
                options: tagOptions,
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'scalp-12pcs',
            name: '爆品扫货12件(剧本①-D)',
            description: '单品140W氮化镓拍12件，超过≥10件红线触发复审拦截',
            payload: {
              shopId: 'SHOP-TM-01',
              maxSingleSkuQty: 12,
              sameReceiver24hOrderCount: 2,
              sameBuyer24hOrderCount: 2,
              totalItemQty: 12,
              paidAmountCents: 478800,
            },
          },
          {
            id: 'scalp-freq-5',
            name: '同址24h刷单5笔',
            description: '拆小单避开件数限制，但24h同址高频5笔触发拦截',
            payload: {
              shopId: 'SHOP-DY-01',
              maxSingleSkuQty: 2,
              sameReceiver24hOrderCount: 5,
              sameBuyer24hOrderCount: 5,
              totalItemQty: 2,
              paidAmountCents: 79800,
            },
          },
          {
            id: 'scalp-normal',
            name: '正常个人购机2件',
            description: '单品2件且24h首单，安全放行',
            payload: {
              shopId: 'SHOP-JD-01',
              maxSingleSkuQty: 2,
              sameReceiver24hOrderCount: 1,
              sameBuyer24hOrderCount: 1,
              totalItemQty: 2,
              paidAmountCents: 79800,
            },
          },
        ],
        defaultAction: {
          targetStatus: 'REAUDIT',
          addTags: ['TAG_SCALPER_SUSPECT'],
          riskLevel: 'HIGH',
          blockAutoAudit: true,
          createAlertType: 'ALERT_SCALPER_DETECTED',
          whitelistBuyerIds: [],
          whitelistPhones: [],
          whitelistAddresses: [],
        } satisfies ScalperGuardAction,
      };

    // ==================== 9. ORDER_TAGGING 订单自动打标 ====================
    case 'ORDER_TAGGING':
      return {
        fieldSchemas: [
          {
            key: 'paidAmountCents',
            label: '实付金额',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE', 'LT', 'EQ'],
            unit: '分',
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'platform',
            label: '所属平台',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: PLATFORM_OPTIONS,
          },
          {
            key: 'orderType',
            label: '订单类型',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN'],
            options: ORDER_TYPE_OPTIONS,
          },
          {
            key: 'skuCodes',
            label: '包含商品SKU',
            valueType: 'string-array',
            operators: ['CONTAINS', 'NOT_CONTAINS', 'IN'],
            options: skuAndMaterialOptions,
          },
          {
            key: 'totalItemQty',
            label: '商品总件数',
            valueType: 'number',
            operators: ['GTE', 'GT', 'LTE'],
            unit: '件',
          },
          {
            key: 'buyerRemark',
            label: '买家留言',
            valueType: 'string',
            operators: ['CONTAINS', 'NOT_CONTAINS'],
          },
          {
            key: 'receiverProvince',
            label: '收货省份',
            valueType: 'enum',
            operators: ['EQ', 'IN', 'NOT_IN'],
            options: PROVINCE_OPTIONS,
          },
        ],
        actionSchemas: [
          {
            key: 'tag-add',
            label: '自动加挂标签胶囊',
            tone: 'special',
            paramFields: [
              {
                key: 'addTags',
                label: '目标标签（同步自全局标签库）',
                type: 'multi-select',
                options: tagOptions,
              },
            ],
          },
          {
            key: 'tag-target',
            label: '应用单据与强调色',
            tone: 'info',
            paramFields: [
              {
                key: 'applyTarget',
                label: '打标对象',
                type: 'select',
                options: [
                  { value: 'SALES_ORDER', label: '销售订单' },
                  { value: 'FULFILLMENT', label: '履约发货单' },
                  { value: 'AFTER_SALES', label: '逆向售后单' },
                ],
              },
              {
                key: 'highlightColor',
                label: '列表胶囊色调',
                type: 'select',
                options: TAG_TONE_OPTIONS,
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'tag-high-dy',
            name: '抖音高值急单(¥1,098)',
            description: '同时满足≥¥800与抖音直播间，级联叠加3个标签',
            payload: {
              shopId: 'SHOP-DY-01',
              platform: 'DOUYIN',
              orderType: 'NORMAL',
              paidAmountCents: 109800,
              totalItemQty: 2,
              skuCodes: ['QS-DOCK-USB4', 'QS-GAN-140W'],
              buyerRemark: '直播间加急',
              receiverProvince: '广东省',
            },
          },
          {
            id: 'tag-high-tm',
            name: '天猫高值保价单(¥998)',
            description: '仅命中高值3C保价与优先发货标',
            payload: {
              shopId: 'SHOP-TM-01',
              platform: 'TMALL',
              orderType: 'NORMAL',
              paidAmountCents: 99800,
              totalItemQty: 2,
              skuCodes: ['SP-BUNDLE-TRAVEL'],
              buyerRemark: '',
              receiverProvince: '上海市',
            },
          },
          {
            id: 'tag-low-jd',
            name: '京东低值配件单(¥158)',
            description: '未命中任何打标门槛',
            payload: {
              shopId: 'SHOP-JD-01',
              platform: 'JD',
              orderType: 'NORMAL',
              paidAmountCents: 15800,
              totalItemQty: 2,
              skuCodes: ['QS-CBL-240W'],
              buyerRemark: '',
              receiverProvince: '北京市',
            },
          },
        ],
        defaultAction: {
          addTags: ['TAG_PRIORITY_SHIP'],
          applyTarget: 'SALES_ORDER',
          highlightColor: 'info',
        } satisfies OrderTaggingAction,
      };

    // ==================== 10. AFTERSALES_AUTO_AUDIT 售后自动审核 ====================
    case 'AFTERSALES_AUTO_AUDIT':
      return {
        fieldSchemas: [
          {
            key: 'refundAmountCents',
            label: '申请退款金额',
            valueType: 'number',
            operators: ['LTE', 'LT', 'GTE', 'GT'],
            unit: '分',
          },
          {
            key: 'afterSalesType',
            label: '售后单类型',
            valueType: 'enum',
            operators: ['IN', 'NOT_IN', 'EQ', 'NEQ'],
            options: AFTERSALES_TYPE_OPTIONS,
          },
          {
            key: 'shopId',
            label: '来源店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'orderStatus',
            label: '原订单履约态',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN'],
            options: ORDER_STATUS_OPTIONS,
          },
          {
            key: 'paidAmountCents',
            label: '原单实付金额',
            valueType: 'number',
            operators: ['LTE', 'GTE'],
            unit: '分',
          },
        ],
        actionSchemas: [
          {
            key: 'as-intercept',
            label: '未发秒撤与已推仓拦截',
            tone: 'danger',
            paramFields: [
              { key: 'autoApproveUnshippedRefund', label: '未发订单仅退秒撤', type: 'boolean' },
              { key: 'autoTriggerWmsIntercept', label: '已推WMS自动下发拦截', type: 'boolean' },
            ],
          },
          {
            key: 'as-return-qc',
            label: '退货分仓与SN质检AG自退',
            tone: 'success',
            paramFields: [
              {
                key: 'defaultReturnWarehouseStrategy',
                label: '默认退货入库仓策略',
                type: 'select',
                options: [
                  { value: 'ORIGINAL_SHIP_WAREHOUSE', label: '退回原发货仓' },
                  { value: 'NEAREST_CENTRAL_WAREHOUSE', label: '就近中心仓退入' },
                  { value: 'FIXED_WAREHOUSE', label: '统一退华东质检总仓' },
                ],
              },
              {
                key: 'autoRefundOnGoodQcAndSnMatch',
                label: '良品+SN匹配直通AG自动退款',
                type: 'boolean',
              },
              {
                key: 'requireManualAuditOnDefective',
                label: '残次品/外观划痕转人工核价',
                type: 'boolean',
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'as-intercept-399',
            name: '已推仓仅退款(¥399·剧本④)',
            description: '金额≤¥1500的仅退款，自动审通过并触发WMS拦截',
            payload: {
              shopId: 'SHOP-TM-01',
              afterSalesType: 'REFUND_ONLY',
              refundAmountCents: 39900,
              orderStatus: 'PENDING_SHIPMENT',
              paidAmountCents: 39900,
            },
          },
          {
            id: 'as-return-699',
            name: '7天无理由退货退款(¥699)',
            description: '自动审批并指定退回原发货仓，良品+SN一致AG自动退',
            payload: {
              shopId: 'SHOP-JD-01',
              afterSalesType: 'RETURN_REFUND',
              refundAmountCents: 69900,
              orderStatus: 'SHIPPED',
              paidAmountCents: 69900,
            },
          },
          {
            id: 'as-over-limit',
            name: '超额高危售后(¥2,400)',
            description: '超过¥1500自动审批红线，强制转人工客服审核',
            payload: {
              shopId: 'SHOP-TM-01',
              afterSalesType: 'RETURN_REFUND',
              refundAmountCents: 240000,
              orderStatus: 'COMPLETED',
              paidAmountCents: 240000,
            },
          },
        ],
        defaultAction: {
          autoApproveUnshippedRefund: true,
          autoTriggerWmsIntercept: true,
          defaultReturnWarehouseStrategy: 'ORIGINAL_SHIP_WAREHOUSE',
          autoRefundOnGoodQcAndSnMatch: true,
          requireManualAuditOnDefective: true,
        } satisfies AfterSalesAutoAuditAction,
      };

    // ==================== 11. INVOICE_DELAY 数电延迟开票与自动红冲 ====================
    case 'INVOICE_DELAY':
      return {
        fieldSchemas: [
          {
            key: 'paidAmountCents',
            label: '可开票实付金额',
            valueType: 'number',
            operators: ['GT', 'GTE', 'LTE', 'LT'],
            unit: '分',
          },
          {
            key: 'shopId',
            label: '开票店铺',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN', 'NOT_IN'],
            options: shopOptions,
          },
          {
            key: 'platform',
            label: '所属平台',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN'],
            options: PLATFORM_OPTIONS,
          },
          {
            key: 'orderType',
            label: '订单类型',
            valueType: 'enum',
            operators: ['EQ', 'NEQ', 'IN'],
            options: ORDER_TYPE_OPTIONS,
          },
        ],
        actionSchemas: [
          {
            key: 'einv-timing',
            label: '蓝票延迟触发策略',
            tone: 'info',
            paramFields: [
              {
                key: 'triggerNode',
                label: '触发业务节点',
                type: 'select',
                options: [
                  { value: 'ON_SHIPPED', label: '出库发货后 (ON_SHIPPED)' },
                  { value: 'ON_SIGNED', label: '物流签收后 (ON_SIGNED)' },
                  { value: 'ON_COMPLETED', label: '确认收货完成后 (ON_COMPLETED)' },
                ],
              },
              { key: 'delayDays', label: '延迟开票天数', type: 'number', unit: '天' },
              {
                key: 'defaultTitleType',
                label: '默认抬头类型',
                type: 'select',
                options: [
                  { value: 'PERSONAL', label: '个人电子普票' },
                  { value: 'ENTERPRISE', label: '企业数电专/普票' },
                ],
              },
            ],
          },
          {
            key: 'einv-tax-red',
            label: '全退自动红冲与税率配置',
            tone: 'danger',
            paramFields: [
              {
                key: 'autoRedReverseOnFullRefund',
                label: '全额退款自动触发数电红冲',
                type: 'boolean',
              },
              { key: 'hardwareTaxRateBP', label: '3C硬件税率', type: 'number', unit: 'bp' },
              {
                key: 'virtualServiceTaxRateBP',
                label: '延保虚拟服务税率',
                type: 'number',
                unit: 'bp',
              },
            ],
          },
        ],
        samplePresets: [
          {
            id: 'einv-tm-std',
            name: '天猫3C硬件单(¥399)',
            description: '确认收货T+1开具13%数电蓝票',
            payload: {
              shopId: 'SHOP-TM-01',
              platform: 'TMALL',
              orderType: 'NORMAL',
              paidAmountCents: 39900,
            },
          },
          {
            id: 'einv-dy-bundle',
            name: '抖音商旅礼盒单(¥499)',
            description: '按延迟策略自动开具蓝票，全退自动红冲',
            payload: {
              shopId: 'SHOP-DY-01',
              platform: 'DOUYIN',
              orderType: 'NORMAL',
              paidAmountCents: 49900,
            },
          },
          {
            id: 'einv-zero',
            name: '0元纯补寄单(不触发)',
            description: '实付金额为0，跳过自动开票',
            payload: {
              shopId: 'SHOP-WX-01',
              platform: 'WECHAT_MINI',
              orderType: 'RESHIP',
              paidAmountCents: 0,
            },
          },
        ],
        defaultAction: {
          triggerNode: 'ON_COMPLETED',
          delayDays: 1,
          autoRedReverseOnFullRefund: true,
          hardwareTaxRateBP: 1300,
          virtualServiceTaxRateBP: 600,
          defaultTitleType: 'PERSONAL',
        } satisfies InvoiceDelayAction,
      };
  }
}
