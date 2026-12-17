import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftRight,
  CheckCircle2,
  GitMerge,
  Gift,
  MoreHorizontal,
  PauseCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Split,
  Store,
  Tag,
  Trash2,
  Truck,
  Undo2,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  type BulkActionItem,
  type DateRangeValue,
  type FilterFieldConfig,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
} from '@/components/ui';
import { formatCents, formatDate, formatNumber, maskAddress } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  AfterSalesType,
  FulfillmentOrder,
  SalesOrder,
} from '@/types';
import { ManualOrderFormView } from './ManualOrderDialog';
import {
  commitOrderMetadataPatch,
  formatRemainingDuration,
  FULFILLMENT_STATUS_META,
  ORDER_STATUS_META,
  OrderItemsSummary,
  OrderTagBadges,
  SellerFlagBadge,
  useOrderDispatch,
} from './shared';

interface WorkbenchRow {
  order: SalesOrder;
  activeFulfillments: FulfillmentOrder[];
  primaryFo?: FulfillmentOrder;
  warehouseId?: string;
  logicalWarehouseId?: string;
  carrierCode?: string;
  totalQty: number;
}

const AFTER_SALES_TYPE_OPTIONS: Array<{ value: AfterSalesType; label: string }> = [
  { value: 'REFUND_ONLY', label: '仅退款（未发秒撤 / 已推仓自动WMS拦截）' },
  { value: 'RETURN_REFUND', label: '退货退款（分配退货仓与SN防调包质检）' },
  { value: 'EXCHANGE', label: '退回换货（质检通过自动生成换出单）' },
  { value: 'RESHIP', label: '售后补寄（受累计补寄额≤实付额守卫）' },
  { value: 'COMPENSATE', label: '额外直赔（直接下发财务应退结算）' },
];

const REPLACE_REASON_PRESETS = [
  '缺货同价升级替换',
  '客服与买家协商更换规格/颜色',
  '旧批次停产改发新款替代物料',
  '赠品断货平替发放',
];

export function FulfillmentOrdersWorkbenchPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const shops = useOmsStore((s) => s.master.shops);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const tags = useOmsStore((s) => s.master.tags);
  const reasonDicts = useOmsStore((s) => s.master.reasonDicts);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  // 页面视图模式：审单列表 / 全宽手工建单
  const [viewMode, setViewMode] = useState<'list' | 'create'>('list');

  // 状态 Tab 与筛选
  const [activeTab, setActiveTab] = useState<string>('ALL');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 1. 改派发货仓/改物流/强派门店O2O 弹窗
  const [rerouteOrders, setRerouteOrders] = useState<SalesOrder[]>([]);
  const [rerouteMode, setRerouteMode] = useState<'WAREHOUSE' | 'STORE_O2O'>('WAREHOUSE');
  const [targetWhId, setTargetWhId] = useState<string>('WH-EC-SH');
  const [targetCarrier, setTargetCarrier] = useState<string>('SF');

  // 2. 人工拆单弹窗
  const [splitTarget, setSplitTarget] = useState<SalesOrder | null>(null);
  const [splitLineIds, setSplitLineIds] = useState<string[]>([]);

  // 3. 人工合单弹窗
  const [mergeTargets, setMergeTargets] = useState<SalesOrder[]>([]);

  // 4. 加减标签弹窗
  const [tagTargets, setTagTargets] = useState<SalesOrder[]>([]);
  const [tagMode, setTagMode] = useState<'ADD' | 'REMOVE'>('ADD');
  const [selectedTagCode, setSelectedTagCode] = useState<string>('TAG_PRIORITY_SHIP');

  // 5. 加减赠品弹窗
  const [giftTarget, setGiftTarget] = useState<SalesOrder | null>(null);
  const [giftMaterialCode, setGiftMaterialCode] = useState<string>('QS-GIFT-BAG');
  const [giftQty, setGiftQty] = useState<number>(1);

  // 6. 审单商品替换弹窗（调用 ORDER_REPLACE_ITEM）
  const [replaceTarget, setReplaceTarget] = useState<SalesOrder | null>(null);
  const [replaceLineId, setReplaceLineId] = useState<string>('');
  const [replaceNewMaterialCode, setReplaceNewMaterialCode] = useState<string>('');
  const [replaceReason, setReplaceReason] = useState<string>(REPLACE_REASON_PRESETS[0]);

  // 7. 一键发起售后申请弹窗
  const [afterSalesTarget, setAfterSalesTarget] = useState<SalesOrder | null>(null);
  const [asType, setAsType] = useState<AfterSalesType>('REFUND_ONLY');
  const [asReasonCode, setAsReasonCode] = useState<string>('AS_BUYER_CANCEL');
  const [asRefundYuan, setAsRefundYuan] = useState<string>('0');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);
  const whMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((w) => [w.id, w])),
    [logicalWarehouses],
  );
  const carrierMap = useMemo(() => new Map(carriers.map((c) => [c.code, c])), [carriers]);

  const asReasons = useMemo(
    () => reasonDicts.filter((r) => r.category === 'AFTERSALES' && r.enabled),
    [reasonDicts],
  );

  // 全仓可售基础物料库存映射（用于商品替换时实时展示目标物料库存）
  const materialSellableQtyMap = useMemo(() => {
    const sellableLwIds = new Set(
      logicalWarehouses.filter((lw) => lw.sellable && lw.status === 'ACTIVE').map((lw) => lw.id),
    );
    const map = new Map<string, number>();
    for (const inv of logicalInventories) {
      if (!sellableLwIds.has(inv.logicalWarehouseId)) continue;
      map.set(
        inv.baseMaterialCode,
        (map.get(inv.baseMaterialCode) ?? 0) + Math.max(0, inv.availableQty),
      );
    }
    return map;
  }, [logicalWarehouses, logicalInventories]);

  // 组合每个订单对应的审单工作台行模型
  const workbenchRows = useMemo<WorkbenchRow[]>(() => {
    return salesOrders
      .filter((o) => o.status !== 'CANCELLED')
      .map((order) => {
        const activeFos = fulfillments.filter(
          (f) => f.orderId === order.id && f.status !== 'REROUTED_CLOSED' && f.status !== 'CANCELLED',
        );
        const primaryFo = activeFos[0];
        const firstLwId = primaryFo?.logicalWarehouseId ?? order.items[0]?.assignedLogicalWarehouseId;
        const firstLw = firstLwId ? lwMap.get(firstLwId) : undefined;
        const warehouseId = primaryFo?.physicalWarehouseId ?? firstLw?.physicalWarehouseId;
        const carrierCode = primaryFo?.carrierCode ?? order.specifiedCarrierCode;
        const totalQty = order.items.reduce((s, i) => s + i.qty, 0);
        return {
          order,
          activeFulfillments: activeFos,
          primaryFo,
          warehouseId,
          logicalWarehouseId: firstLwId,
          carrierCode,
          totalQty,
        };
      });
  }, [salesOrders, fulfillments, lwMap]);

  // 状态 Tab 计数
  const statusTabs = useMemo<StatusTabItem[]>(() => {
    const cnt = (pred: (r: WorkbenchRow) => boolean) => workbenchRows.filter(pred).length;
    return [
      { key: 'ALL', label: '全部作业单', count: workbenchRows.length, tone: 'neutral' },
      {
        key: 'PENDING_AUDIT',
        label: '待审单',
        count: cnt((r) => r.order.status === 'PENDING_AUDIT'),
        tone: 'info',
      },
      {
        key: 'HOLD_REAUDIT',
        label: 'Hold/复审',
        count: cnt((r) => r.order.status === 'HOLD' || r.order.status === 'REAUDIT'),
        tone: 'warning',
      },
      {
        key: 'EXCEPTION_OOS',
        label: '异常/缺货',
        count: cnt((r) => r.order.status === 'EXCEPTION' || r.order.status === 'OUT_OF_STOCK'),
        tone: 'danger',
      },
      {
        key: 'READY_DISPATCH',
        label: '已审待下发',
        count: cnt(
          (r) =>
            ['AUDITED', 'PENDING_ROUTING', 'ROUTED'].includes(r.order.status) ||
            r.activeFulfillments.some((f) => f.status === 'CREATED'),
        ),
        tone: 'info',
      },
      {
        key: 'DISPATCHED',
        label: '已下发待出库',
        count: cnt(
          (r) =>
            (r.order.status === 'PENDING_SHIPMENT' || r.order.status === 'PARTIALLY_SHIPPED') &&
            !r.activeFulfillments.every((f) => f.status === 'CREATED'),
        ),
        tone: 'special',
      },
      {
        key: 'SHIPPED_DONE',
        label: '已发货/完成',
        count: cnt((r) => r.order.status === 'SHIPPED' || r.order.status === 'COMPLETED'),
        tone: 'success',
      },
    ];
  }, [workbenchRows]);

  // 4列筛选字段配置
  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'shopId',
        label: '销售店铺',
        type: 'select',
        options: shops.map((s) => ({ label: s.name, value: s.id })),
      },
      {
        key: 'warehouseId',
        label: '发货仓库',
        type: 'select',
        options: physicalWarehouses.map((w) => ({
          label: `${w.name}${w.type === 'STORE_WAREHOUSE' ? '(门店O2O)' : ''}`,
          value: w.id,
        })),
      },
      {
        key: 'carrierCode',
        label: '物流承运商',
        type: 'select',
        options: carriers.map((c) => ({ label: c.name, value: c.code })),
      },
      {
        key: 'tags',
        label: '订单标签',
        type: 'multi-select',
        advanced: true,
        options: tags.map((t) => ({ label: t.name, value: t.code })),
      },
      {
        key: 'exceptionFlag',
        label: '作业场景',
        type: 'select',
        advanced: true,
        options: [
          { label: '仅看异常/缺货/复审/Hold', value: 'ABNORMAL_ONLY' },
          { label: '仅看门店O2O履约单', value: 'O2O_ONLY' },
          { label: '含赠品/组合套装单', value: 'GIFT_OR_BUNDLE' },
        ],
      },
      {
        key: 'createdDateRange',
        label: '下单日期',
        type: 'date-range',
        advanced: true,
      },
    ],
    [shops, physicalWarehouses, carriers, tags],
  );

  // 过滤后数据（支持空格/逗号/换行多单号批量检索）
  const filteredRows = useMemo(() => {
    const rawQ = searchValue.trim().toLowerCase();
    const qTokens = rawQ ? rawQ.split(/[\s,，;；\n]+/).filter(Boolean) : [];
    const shopId = filterValues.shopId as string | undefined;
    const warehouseId = filterValues.warehouseId as string | undefined;
    const carrierCode = filterValues.carrierCode as string | undefined;
    const selectedTags = filterValues.tags as string[] | undefined;
    const exceptionFlag = filterValues.exceptionFlag as string | undefined;
    const dateRange = filterValues.createdDateRange as DateRangeValue | undefined;

    return workbenchRows.filter((r) => {
      const { order, activeFulfillments } = r;

      if (activeTab === 'PENDING_AUDIT' && order.status !== 'PENDING_AUDIT') return false;
      if (activeTab === 'HOLD_REAUDIT' && !['HOLD', 'REAUDIT'].includes(order.status)) return false;
      if (activeTab === 'EXCEPTION_OOS' && !['EXCEPTION', 'OUT_OF_STOCK'].includes(order.status)) return false;
      if (
        activeTab === 'READY_DISPATCH' &&
        !(
          ['AUDITED', 'PENDING_ROUTING', 'ROUTED'].includes(order.status) ||
          activeFulfillments.some((f) => f.status === 'CREATED')
        )
      ) {
        return false;
      }
      if (
        activeTab === 'DISPATCHED' &&
        !(
          (order.status === 'PENDING_SHIPMENT' || order.status === 'PARTIALLY_SHIPPED') &&
          !activeFulfillments.every((f) => f.status === 'CREATED')
        )
      ) {
        return false;
      }
      if (activeTab === 'SHIPPED_DONE' && !['SHIPPED', 'COMPLETED'].includes(order.status)) return false;

      if (qTokens.length > 0) {
        const hay = [
          order.orderNo,
          order.platformOrderNo,
          order.receiverName,
          order.receiverAddress,
          ...activeFulfillments.map((f) => `${f.fulfillmentNo} ${f.waybillNo ?? ''}`),
          ...order.items.map((i) => `${i.baseMaterialCode} ${i.materialName}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!qTokens.some((tok) => hay.includes(tok))) return false;
      }

      if (shopId && order.shopId !== shopId) return false;
      if (warehouseId && r.warehouseId !== warehouseId) return false;
      if (carrierCode && r.carrierCode !== carrierCode) return false;
      if (selectedTags && selectedTags.length > 0) {
        if (!selectedTags.some((code) => order.tags.includes(code))) return false;
      }
      if (exceptionFlag === 'ABNORMAL_ONLY') {
        if (!['HOLD', 'REAUDIT', 'EXCEPTION', 'OUT_OF_STOCK'].includes(order.status)) return false;
      } else if (exceptionFlag === 'O2O_ONLY') {
        if (!activeFulfillments.some((f) => f.fulfillmentNodeType === 'STORE_O2O')) return false;
      } else if (exceptionFlag === 'GIFT_OR_BUNDLE') {
        if (!order.items.some((i) => i.isGift || i.isFromBundle)) return false;
      }

      if (dateRange) {
        const day = formatDate(order.createdAt);
        if (dateRange.from && day < dateRange.from) return false;
        if (dateRange.to && day > dateRange.to) return false;
      }

      return true;
    });
  }, [workbenchRows, activeTab, searchValue, filterValues]);

  // 下发WMS
  const dispatchOrderToWms = (row: WorkbenchRow) => {
    const createdFos = row.activeFulfillments.filter((f) => f.status === 'CREATED');
    if (createdFos.length > 0) {
      runBatch(
        createdFos.map((f) => ({
          label: f.fulfillmentNo,
          action: { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: f.id, operator: '审单主管' },
        })),
        '下发WMS执行',
      );
      return;
    }

    if (row.order.status === 'AUDITED' || row.order.status === 'PENDING_ROUTING') {
      const rev = runAction(
        { type: 'ORDER_REVERSE_AUDIT', orderId: row.order.id, reason: '审单台触发寻仓并下发WMS' },
        { silent: true },
      );
      if (!rev.ok) {
        pushToast({ tone: 'error', title: '寻仓下发受阻', description: rev.message });
        return;
      }
      runAction(
        { type: 'ORDER_AUDIT_APPROVE', orderId: row.order.id, operator: '审单主管' },
        { successTitle: '已寻仓生成履约单并下发WMS' },
      );
      return;
    }

    pushToast({
      tone: 'warning',
      title: '当前单据无需重复下发WMS',
      description: `订单 ${row.order.orderNo} 当前状态为 ${ORDER_STATUS_META[row.order.status].label}`,
    });
  };

  // 打开改仓/改物流/强派门店O2O弹窗
  const openRerouteDialog = (orders: SalesOrder[], mode: 'WAREHOUSE' | 'STORE_O2O') => {
    setRerouteOrders(orders);
    setRerouteMode(mode);
    if (mode === 'STORE_O2O') {
      const firstStore = physicalWarehouses.find((w) => w.type === 'STORE_WAREHOUSE');
      setTargetWhId(firstStore?.id ?? 'WH-ST-SH');
      setTargetCarrier('DADA_O2O');
    } else {
      const firstWh = physicalWarehouses.find((w) => w.type !== 'STORE_WAREHOUSE');
      setTargetWhId(firstWh?.id ?? 'WH-EC-SH');
      setTargetCarrier('SF');
    }
  };

  // 打开审单商品替换弹窗
  const openReplaceDialog = (order: SalesOrder) => {
    if (['SHIPPED', 'PARTIALLY_SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status)) {
      pushToast({
        tone: 'warning',
        title: '已发货或完结订单不可替换商品',
        description: '商品替换仅适用于未出库订单（待审/Hold/缺货/异常/待复审）。',
      });
      return;
    }
    const firstLine = order.items[0];
    if (!firstLine) return;
    const altMaterial =
      baseMaterials.find(
        (m) => m.code !== firstLine.baseMaterialCode && m.materialType !== 'VIRTUAL_CARD',
      ) ?? baseMaterials[0];
    setReplaceTarget(order);
    setReplaceLineId(firstLine.lineId);
    setReplaceNewMaterialCode(altMaterial?.code ?? firstLine.baseMaterialCode);
    setReplaceReason(REPLACE_REASON_PRESETS[0]);
  };

  const handleConfirmReplace = () => {
    if (!replaceTarget || !replaceLineId || !replaceNewMaterialCode) return;
    const res = runAction(
      {
        type: 'ORDER_REPLACE_ITEM',
        orderId: replaceTarget.id,
        lineId: replaceLineId,
        newBaseMaterialCode: replaceNewMaterialCode,
        reason: replaceReason.trim() || '审单台人工替换商品',
        operator: '审单主管',
      },
      { successTitle: '订单商品已替换并记录替换日志' },
    );
    if (res.ok) {
      setReplaceTarget(null);
    }
  };

  // 计算所选订单在每个候选仓库的实时库存充足性
  const warehouseCheckMap = useMemo(() => {
    const map = new Map<string, { enough: boolean; detail: string }>();
    if (rerouteOrders.length === 0) return map;

    for (const wh of physicalWarehouses) {
      const goodLw = logicalWarehouses.find(
        (lw) => lw.physicalWarehouseId === wh.id && lw.logicalType === 'GOOD_SUPPLY',
      );
      if (!goodLw) {
        map.set(wh.id, { enough: false, detail: '无正品逻辑仓' });
        continue;
      }
      const needMap = new Map<string, number>();
      for (const ord of rerouteOrders) {
        for (const it of ord.items) {
          if (it.materialType === 'VIRTUAL_CARD') continue;
          needMap.set(it.baseMaterialCode, (needMap.get(it.baseMaterialCode) ?? 0) + it.qty);
        }
      }
      const shortages: string[] = [];
      for (const [code, qty] of needMap.entries()) {
        const inv = logicalInventories.find(
          (li) => li.logicalWarehouseId === goodLw.id && li.baseMaterialCode === code,
        );
        const avail = inv?.availableQty ?? 0;
        if (avail < qty) {
          shortages.push(`${code}(可用${avail}/需${qty})`);
        }
      }
      map.set(wh.id, {
        enough: shortages.length === 0,
        detail: shortages.length === 0 ? '库存充足' : `缺口：${shortages.join('、')}`,
      });
    }
    return map;
  }, [rerouteOrders, physicalWarehouses, logicalWarehouses, logicalInventories]);

  const handleConfirmReroute = () => {
    if (rerouteOrders.length === 0) return;
    const actions: Array<{ label: string; action: Parameters<typeof runAction>[0] }> = [];
    for (const ord of rerouteOrders) {
      actions.push({
        label: ord.orderNo,
        action: {
          type: 'ORDER_CHANGE_WAREHOUSE_CARRIER',
          orderId: ord.id,
          physicalWarehouseId: targetWhId,
          carrierCode: targetCarrier,
          operator: '审单主管',
        },
      });
    }
    const res = runBatch(
      actions,
      rerouteMode === 'STORE_O2O' ? '强制指派门店O2O' : '改派发货仓/承运商',
    );
    if (rerouteMode === 'STORE_O2O' && res.succeededIndices.length > 0) {
      // 仅对实际改派成功的订单补打门店履约标签，禁止给失败单误打标
      for (const idx of res.succeededIndices) {
        const ord = rerouteOrders[idx];
        if (!ord) continue;
        runAction(
          { type: 'ORDER_ADD_TAG', orderId: ord.id, tagCode: 'TAG_O2O_STORE' },
          { silent: true },
        );
      }
    }
    if (res.okCount > 0) {
      setRerouteOrders([]);
    }
  };

  // 打开人工拆单弹窗
  const openManualSplit = (order: SalesOrder) => {
    if (order.items.length < 2) {
      pushToast({
        tone: 'warning',
        title: '无法人工拆单',
        description: `订单 ${order.orderNo} 仅包含1行物料，至少需要2行物料方可按行拆单。`,
      });
      return;
    }
    setSplitTarget(order);
    setSplitLineIds([order.items[order.items.length - 1].lineId]);
  };

  const handleConfirmSplit = () => {
    if (!splitTarget) return;
    const res = runAction(
      {
        type: 'ORDER_MANUAL_SPLIT',
        orderId: splitTarget.id,
        splitLineIds,
        operator: '审单员',
      },
      { successTitle: '人工拆单成功' },
    );
    if (res.ok) setSplitTarget(null);
  };

  // 确认人工同址合单
  const handleConfirmMerge = () => {
    if (mergeTargets.length < 2) return;
    const res = runAction(
      {
        type: 'ORDER_MERGE',
        orderIds: mergeTargets.map((o) => o.id),
        operator: '审单主管',
      },
      { successTitle: '人工同址合单成功' },
    );
    if (res.ok) setMergeTargets([]);
  };

  // 确认加减标签
  const handleConfirmTag = () => {
    if (tagTargets.length === 0 || !selectedTagCode) return;
    runBatch(
      tagTargets.map((ord) => ({
        label: ord.orderNo,
        action:
          tagMode === 'ADD'
            ? { type: 'ORDER_ADD_TAG', orderId: ord.id, tagCode: selectedTagCode }
            : { type: 'ORDER_REMOVE_TAG', orderId: ord.id, tagCode: selectedTagCode },
      })),
      tagMode === 'ADD' ? '批量添加标签' : '批量移除标签',
    );
    setTagTargets([]);
  };

  // 加减赠品操作
  const handleAddGiftLine = () => {
    if (!giftTarget) return;
    if (!['PENDING_AUDIT', 'HOLD', 'AUDITED'].includes(giftTarget.status)) {
      pushToast({
        tone: 'error',
        title: '已推仓/出库订单不可直接加赠',
        description: '请先对该订单执行「反审核撤回」，回到待审状态后再调整赠品。',
      });
      return;
    }
    const mat = baseMaterials.find((m) => m.code === giftMaterialCode);
    if (!mat) return;
    const res = commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === giftTarget.id);
      if (!target) return { ok: false, message: '未找到订单' };
      target.items.push({
        lineId: `gift-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        salesProductSkuCode: mat.code,
        salesProductName: `【人工赠品】${mat.name}`,
        baseMaterialCode: mat.code,
        materialName: mat.name,
        materialType: mat.materialType,
        qty: Math.max(1, giftQty),
        shippedQty: 0,
        refundedQty: 0,
        isGift: true,
        isFromBundle: false,
        unitStandardPriceCents: mat.standardPriceCents,
        apportionedAmountCents: 0,
        assignedSns: [],
      });
      if (!target.tags.includes('TAG_GWP_GIFT')) {
        target.tags.push('TAG_GWP_GIFT');
      }
      return {
        ok: true,
        message: `已为订单 ${target.orderNo} 追加赠品 ${mat.name} × ${giftQty}`,
        auditSummary: `审单台人工追加赠品 ${mat.code}×${giftQty} 至 ${target.orderNo}`,
        orderId: target.id,
        orderNo: target.orderNo,
      };
    }, '审单员');
    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? '已追加赠品行' : '加赠失败',
      description: res.message,
    });
    if (res.ok) {
      const latest = useOmsStore.getState().orders.salesOrders.find((o) => o.id === giftTarget.id);
      setGiftTarget(latest ?? null);
    }
  };

  const handleRemoveGiftLine = (lineId: string) => {
    if (!giftTarget) return;
    if (!['PENDING_AUDIT', 'HOLD', 'AUDITED'].includes(giftTarget.status)) {
      pushToast({
        tone: 'error',
        title: '已推仓/出库订单不可直接删赠品',
        description: '请先执行反审核撤回原履约单后再移除赠品行。',
      });
      return;
    }
    const res = commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === giftTarget.id);
      if (!target) return { ok: false, message: '未找到订单' };
      const targetLine = target.items.find((l) => l.lineId === lineId);
      if (!targetLine || !targetLine.isGift) {
        return { ok: false, message: '仅允许移除赠品行' };
      }
      if (targetLine.assignedLogicalWarehouseId) {
        return { ok: false, message: '该赠品行已锁定仓库预占，请先反审核释放预占后再移除' };
      }
      target.items = target.items.filter((l) => l.lineId !== lineId);
      return {
        ok: true,
        message: `已从订单 ${target.orderNo} 移除赠品 ${targetLine.materialName}`,
        auditSummary: `审单台移除赠品 ${targetLine.baseMaterialCode}（订单 ${target.orderNo}）`,
        orderId: target.id,
        orderNo: target.orderNo,
      };
    }, '审单员');
    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? '已移除赠品' : '移除拦截',
      description: res.message,
    });
    if (res.ok) {
      const latest = useOmsStore.getState().orders.salesOrders.find((o) => o.id === giftTarget.id);
      setGiftTarget(latest ?? null);
    }
  };

  // 打开一键发起售后申请弹窗
  const openAfterSalesDialog = (order: SalesOrder) => {
    setAfterSalesTarget(order);
    setAsType(['SHIPPED', 'COMPLETED'].includes(order.status) ? 'RETURN_REFUND' : 'REFUND_ONLY');
    setAsReasonCode(asReasons[0]?.code ?? 'AS_BUYER_CANCEL');
    setAsRefundYuan((order.paidAmountCents / 100).toFixed(2));
  };

  const handleSubmitAfterSales = () => {
    if (!afterSalesTarget) return;
    const refundCents = Math.max(0, Math.round(Number(asRefundYuan || 0) * 100));
    const reasonLabel =
      asReasons.find((r) => r.code === asReasonCode)?.label ?? '审单台发起售后申请';

    const res = runAction(
      {
        type: 'AFTERSALES_CREATE',
        payload: {
          orderId: afterSalesTarget.id,
          afterSalesType: asType,
          reasonCode: asReasonCode,
          reasonText: reasonLabel,
          refundAmountCents: refundCents,
          items: afterSalesTarget.items
            .filter((i) => !i.isGift)
            .map((i) => ({
              lineId: i.lineId,
              baseMaterialCode: i.baseMaterialCode,
              qty: i.qty,
              expectedSn: i.assignedSns[0],
            })),
        },
        operator: '审单台客服',
      },
      { successTitle: '售后申请单已创建并触发自审策略' },
    );
    if (res.ok) setAfterSalesTarget(null);
  };

  // 高密度单行审单列定义（FO/SO单号完整不截断）
  const columns = useMemo<ColumnDef<WorkbenchRow, unknown>[]>(
    () => [
      {
        id: 'fulfillmentNo',
        header: '履约单号',
        size: 185,
        meta: {
          headerLabel: '履约单号',
          mono: true,
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) =>
            r.activeFulfillments.map((f) => f.fulfillmentNo).join(';') || '待寻仓生成',
        },
        cell: ({ row }) => {
          const { activeFulfillments } = row.original;
          if (activeFulfillments.length === 0) {
            return <span className="text-xs text-[#6B7785]">待寻仓生成</span>;
          }
          const first = activeFulfillments[0];
          const extra = activeFulfillments.length - 1;
          return (
            <div className="inline-flex items-center gap-1 whitespace-nowrap">
              <DocLink
                docNo={first.fulfillmentNo}
                docType="FULFILLMENT"
                docId={first.id}
                label="履约发货单"
              />
              {extra > 0 && (
                <span className="rounded-md border border-[#E8ECF2] bg-[#F5F7FA] px-1 text-[11.5px] tabular-nums text-[#4E5969]">
                  +{extra}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'orderNo',
        accessorFn: (r) => r.order.orderNo,
        header: '关联主订单号',
        size: 175,
        meta: {
          headerLabel: '关联主订单号',
          mono: true,
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) => r.order.orderNo,
        },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.order.orderNo}
            docType="SALES_ORDER"
            docId={row.original.order.id}
            label="销售订单"
          />
        ),
      },
      {
        id: 'shopAndNode',
        header: '销售店铺 / 履约轨',
        size: 185,
        meta: {
          headerLabel: '销售店铺与履约轨',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) => shopMap.get(r.order.shopId)?.name ?? r.order.shopId,
        },
        cell: ({ row }) => {
          const { order, primaryFo } = row.original;
          const shop = shopMap.get(order.shopId);
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-xs">
              <span className="max-w-[115px] truncate text-[#333333]" title={shop?.name}>
                {shop?.name ?? order.shopId}
              </span>
              {primaryFo && primaryFo.fulfillmentNodeType === 'STORE_O2O' && (
                <StatusPill size="sm" tone="special">
                  O2O门店
                </StatusPill>
              )}
              {primaryFo && primaryFo.fulfillmentNodeType === 'VIRTUAL' && (
                <StatusPill size="sm" tone="info">
                  虚拟发码
                </StatusPill>
              )}
            </div>
          );
        },
      },
      {
        id: 'statusAndTags',
        header: '审单态 / 履约态',
        size: 185,
        meta: {
          headerLabel: '审单与履约状态',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) => ORDER_STATUS_META[r.order.status].label,
        },
        cell: ({ row }) => {
          const { order, primaryFo } = row.original;
          const orderMeta = ORDER_STATUS_META[order.status];
          const foMeta = primaryFo ? FULFILLMENT_STATUS_META[primaryFo.status] : undefined;
          return (
            <div className="inline-flex items-center gap-2 whitespace-nowrap">
              <StatusPill tone={orderMeta.tone} dot size="sm">
                {orderMeta.label}
              </StatusPill>
              {foMeta && (
                <>
                  <span className="text-[#E5E8EF]">/</span>
                  <StatusPill tone={foMeta.tone} size="sm">
                    {foMeta.label}
                  </StatusPill>
                </>
              )}
            </div>
          );
        },
      },
      {
        id: 'tagsAndFlag',
        header: '标签 / 旗标',
        enableSorting: false,
        size: 175,
        meta: {
          headerLabel: '订单标签与旗标',
          cellClassName: 'whitespace-nowrap',
        },
        cell: ({ row }) => {
          const { order } = row.original;
          return (
            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {order.sellerFlagColor && (
                <SellerFlagBadge color={order.sellerFlagColor} remark={order.sellerRemark} />
              )}
              {order.tags.length > 0 ? (
                <OrderTagBadges tagCodes={order.tags} tagDefs={tags} maxVisible={2} />
              ) : !order.sellerFlagColor ? (
                <span className="text-[11px] text-[#BFBFBF]">-</span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'warehouseAndCarrier',
        header: '发货仓 / 承运商',
        size: 215,
        meta: {
          headerLabel: '发货仓与承运商',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) =>
            `${r.warehouseId ? whMap.get(r.warehouseId)?.name ?? r.warehouseId : '-'} / ${r.carrierCode ?? '-'}`,
        },
        cell: ({ row }) => {
          const { warehouseId, carrierCode, primaryFo } = row.original;
          const wh = warehouseId ? whMap.get(warehouseId) : undefined;
          const car = carrierCode ? carrierMap.get(carrierCode) : undefined;
          return (
            <div
              className="flex max-w-[205px] items-center gap-1.5 whitespace-nowrap text-xs"
              title={`${wh?.name ?? '待寻仓'} / ${car?.name ?? '-'} ${primaryFo?.waybillNo ?? ''}`}
            >
              <span className="truncate text-[#262626]">
                {wh ? wh.name : <span className="text-[#6B7785]">待寻仓分配</span>}
              </span>
              {car && (
                <>
                  <span className="text-[#E5E8EF]">·</span>
                  <span className="shrink-0 text-[#1664FF]">{car.name.split('（')[0]}</span>
                </>
              )}
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '商品 / 赠品摘要',
        size: 245,
        meta: {
          headerLabel: '商品明细',
          csvFormatter: (r: WorkbenchRow) =>
            r.order.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('; '),
        },
        cell: ({ row }) => <OrderItemsSummary order={row.original.order} />,
      },
      {
        id: 'totalQty',
        accessorKey: 'totalQty',
        header: '件数',
        size: 64,
        meta: { headerLabel: '件数', numeric: true, align: 'right' },
        cell: ({ row }) => (
          <span className="tabular-nums text-xs text-[#262626]">
            {formatNumber(row.original.totalQty)}
          </span>
        ),
      },
      {
        id: 'paidAmountCents',
        accessorFn: (r) => r.order.paidAmountCents,
        header: '实付金额',
        size: 105,
        meta: {
          headerLabel: '实付金额',
          numeric: true,
          align: 'right',
          cellClassName: 'whitespace-nowrap',
          csvFormatter: (r: WorkbenchRow) => (r.order.paidAmountCents / 100).toFixed(2),
        },
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-xs text-[#1D2129]">
            {formatCents(row.original.order.paidAmountCents)}
          </span>
        ),
      },
      {
        id: 'latestShipAt',
        accessorFn: (r) => r.order.latestShipAt ?? '',
        header: '最晚发货SLA',
        size: 118,
        meta: { headerLabel: '最晚发货时效', cellClassName: 'whitespace-nowrap' },
        cell: ({ row }) => {
          const { order } = row.original;
          if (order.status === 'SHIPPED' || order.status === 'COMPLETED') {
            return (
              <StatusPill tone="success" dot size="sm">
                已出库
              </StatusPill>
            );
          }
          const sla = formatRemainingDuration(order.latestShipAt);
          return (
            <StatusPill tone={sla.tone} size="sm">
              {sla.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '审单操作',
        enableSorting: false,
        size: 144,
        meta: { headerLabel: '审单操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const item = row.original;
          const { order, activeFulfillments } = item;
          const canAudit = order.status === 'PENDING_AUDIT' || order.status === 'REAUDIT';
          const canDispatchWms =
            activeFulfillments.some((f) => f.status === 'CREATED') ||
            order.status === 'AUDITED' ||
            order.status === 'PENDING_ROUTING';
          const canReverse = ['AUDITED', 'PENDING_ROUTING', 'ROUTED', 'PENDING_SHIPMENT'].includes(
            order.status,
          );
          const canChangeWh = !['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status);
          const canReplace = !['SHIPPED', 'PARTIALLY_SHIPPED', 'COMPLETED', 'CANCELLED'].includes(
            order.status,
          );

          return (
            <div
              className="flex items-center justify-start gap-1 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
            >
              {canAudit ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      { type: 'ORDER_AUDIT_APPROVE', orderId: order.id, operator: '审单员' },
                      { successTitle: '审核通过并完成寻仓' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  审核
                </button>
              ) : canDispatchWms ? (
                <button
                  type="button"
                  onClick={() => dispatchOrderToWms(item)}
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  下发WMS
                </button>
              ) : canReverse ? (
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      {
                        type: 'ORDER_REVERSE_AUDIT',
                        orderId: order.id,
                        reason: '主审单台人工反审核',
                        operator: '审单主管',
                      },
                      { successTitle: '反审核撤回成功' },
                    )
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#4E5969] transition-colors hover:bg-[#F2F4F8] hover:text-[#1664FF]"
                >
                  反审
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    pushDrawer({
                      docType: 'SALES_ORDER',
                      docId: order.id,
                      docNo: order.orderNo,
                      label: '销售订单',
                    })
                  }
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                >
                  详情
                </button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant="ghost" aria-label="更多审单操作">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {canReverse && (
                    <DropdownMenuItem
                      onSelect={() =>
                        runAction(
                          {
                            type: 'ORDER_REVERSE_AUDIT',
                            orderId: order.id,
                            reason: '主审单台人工反审核',
                            operator: '审单主管',
                          },
                          { successTitle: '反审核撤回成功' },
                        )
                      }
                    >
                      <RotateCcw />
                      反审核撤回（已出库阻断）
                    </DropdownMenuItem>
                  )}
                  {order.status === 'HOLD' && (
                    <DropdownMenuItem
                      onSelect={() =>
                        runAction(
                          { type: 'ORDER_RELEASE_HOLD', orderId: order.id, operator: '审单员' },
                          { successTitle: '已解除Hold并重推履约' },
                        )
                      }
                    >
                      <RefreshCw />
                      解除 Hold 并重路由
                    </DropdownMenuItem>
                  )}
                  {['PENDING_AUDIT', 'OUT_OF_STOCK', 'EXCEPTION'].includes(order.status) && (
                    <DropdownMenuItem
                      onSelect={() =>
                        runAction(
                          { type: 'ORDER_RERUN_PIPELINE', orderId: order.id, operator: '审单员' },
                          { successTitle: '已按最新策略重算' },
                        )
                      }
                    >
                      <RefreshCw />
                      重跑策略管线
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    disabled={!canChangeWh}
                    onSelect={() => openRerouteDialog([order], 'WAREHOUSE')}
                  >
                    <Warehouse />
                    改派发货仓 / 改物流
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!canChangeWh}
                    onSelect={() => openRerouteDialog([order], 'STORE_O2O')}
                  >
                    <Store />
                    强制指派门店 O2O
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!canReplace}
                    onSelect={() => openReplaceDialog(order)}
                  >
                    <ArrowLeftRight />
                    审单替换商品物料
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => openManualSplit(order)}>
                    <Split />
                    人工拆单（按商品行）
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => {
                      setTagTargets([order]);
                      setTagMode('ADD');
                    }}
                  >
                    <Tag />
                    加减订单标签
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setGiftTarget(order)}>
                    <Gift />
                    加减赠品行
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => openAfterSalesDialog(order)}>
                    <Undo2 />
                    一键发起售后申请
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [shopMap, whMap, carrierMap, tags, runAction, pushDrawer],
  );

  // 顶部操作工具栏常驻动作按钮组
  const bulkActions = useMemo<BulkActionItem<WorkbenchRow>[]>(
    () => [
      {
        key: 'bulk-approve',
        label: '批量审核',
        icon: <CheckCircle2 />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: { type: 'ORDER_AUDIT_APPROVE', orderId: r.order.id, operator: '审单主管' },
            })),
            '批量审核通过',
          );
          clear();
        },
      },
      {
        key: 'bulk-wms',
        label: '批量下发WMS',
        icon: <Send />,
        onClick: (rows, clear) => {
          const actions: Array<{ label: string; action: Parameters<typeof runAction>[0] }> = [];
          for (const r of rows) {
            const createdFos = r.activeFulfillments.filter((f) => f.status === 'CREATED');
            if (createdFos.length > 0) {
              for (const f of createdFos) {
                actions.push({
                  label: f.fulfillmentNo,
                  action: { type: 'FULFILLMENT_DISPATCH_WMS', fulfillmentId: f.id, operator: '审单主管' },
                });
              }
            } else if (r.order.status === 'PENDING_AUDIT') {
              actions.push({
                label: r.order.orderNo,
                action: { type: 'ORDER_AUDIT_APPROVE', orderId: r.order.id, operator: '审单主管' },
              });
            } else {
              actions.push({
                label: r.order.orderNo,
                action: {
                  type: 'FULFILLMENT_DISPATCH_WMS',
                  fulfillmentId: r.primaryFo?.id ?? r.order.id,
                  operator: '审单主管',
                },
              });
            }
          }
          runBatch(actions, '批量下发WMS');
          clear();
        },
      },
      {
        key: 'bulk-reverse',
        label: '批量反审',
        icon: <RotateCcw />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: {
                type: 'ORDER_REVERSE_AUDIT',
                orderId: r.order.id,
                reason: '主审单台批量反审核',
                operator: '审单主管',
              },
            })),
            '批量反审核',
          );
          clear();
        },
      },
      {
        key: 'bulk-reroute',
        label: '改派仓&物流',
        icon: <Truck />,
        onClick: (rows) => openRerouteDialog(rows.map((r) => r.order), 'WAREHOUSE'),
      },
      {
        key: 'bulk-store-o2o',
        label: '强派门店O2O',
        icon: <Store />,
        onClick: (rows) => openRerouteDialog(rows.map((r) => r.order), 'STORE_O2O'),
      },
      {
        key: 'bulk-replace',
        label: '替换商品',
        icon: <ArrowLeftRight />,
        disabled: (rows) => rows.length !== 1,
        disabledReason: '请勾选单笔未发货订单执行商品替换',
        onClick: (rows) => {
          if (rows[0]) openReplaceDialog(rows[0].order);
        },
      },
      {
        key: 'bulk-merge',
        label: '同址合单',
        icon: <GitMerge />,
        disabled: (rows) => rows.length < 2,
        disabledReason: '请至少勾选2笔同店同址未推仓订单',
        onClick: (rows) => setMergeTargets(rows.map((r) => r.order)),
      },
      {
        key: 'bulk-tag',
        label: '加减标签',
        icon: <Tag />,
        onClick: (rows) => {
          setTagTargets(rows.map((r) => r.order));
          setTagMode('ADD');
        },
      },
      {
        key: 'bulk-hold',
        label: '批量Hold',
        icon: <PauseCircle />,
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.order.orderNo,
              action: {
                type: 'ORDER_HOLD',
                orderId: r.order.id,
                holdReasonCode: 'MANUAL_HOLD',
                holdReasonLabel: '审单工作台批量Hold暂存',
                durationMinutes: 60,
              },
            })),
            '批量Hold暂存',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // 拆单预览汇总
  const splitPreview = useMemo(() => {
    if (!splitTarget) return null;
    const sel = new Set(splitLineIds);
    const outLines = splitTarget.items.filter((i) => sel.has(i.lineId));
    const keepLines = splitTarget.items.filter((i) => !sel.has(i.lineId));
    return {
      outCount: outLines.length,
      keepCount: keepLines.length,
      outCents: outLines.reduce((s, i) => s + i.apportionedAmountCents, 0),
      keepCents: keepLines.reduce((s, i) => s + i.apportionedAmountCents, 0),
    };
  }, [splitTarget, splitLineIds]);

  const candidateWarehouses = useMemo(
    () =>
      physicalWarehouses.filter((w) =>
        rerouteMode === 'STORE_O2O'
          ? w.type === 'STORE_WAREHOUSE'
          : w.type !== 'STORE_WAREHOUSE',
      ),
    [physicalWarehouses, rerouteMode],
  );

  // 全宽手工建单模式
  if (viewMode === 'create') {
    return (
      <ManualOrderFormView
        onBack={() => setViewMode('list')}
        onCreated={() => setViewMode('list')}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      <PageHeader title="零售履约单（主审单台）" />

      <ProTable
        tableId="orders-fulfillment-workbench"
        data={filteredRows}
        columns={columns}
        getRowId={(r) => r.order.id}
        statusTabs={statusTabs}
        activeStatusTab={activeTab}
        onStatusTabChange={setActiveTab}
        searchPlaceholder="履约单号、销售单号、运单号或SKU"
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
          setActiveTab('ALL');
        }}
        toolbarExtra={
          <Button size="xs" variant="primary" onClick={() => setViewMode('create')}>
            <Plus />
            新建订单
          </Button>
        }
        pinnedLeft={['fulfillmentNo']}
        pinnedRight={['actions']}
        defaultHiddenColumnIds={['items', 'totalQty', 'latestShipAt', 'tagsAndFlag']}
        enableRowSelection
        bulkActions={bulkActions}
        enableCsvExport
        csvFileName="强盛科技_主审单台履约作业"
        defaultPageSize={20}
        onRowClick={(r) =>
          pushDrawer({
            docType: 'SALES_ORDER',
            docId: r.order.id,
            docNo: r.order.orderNo,
            label: '销售订单',
          })
        }
        emptyTitle="当前筛选视图下暂无待处理审单作业"
        emptyDescription="可切换上方状态页签，或点击「新建订单」/ 顶栏「业务演练模拟器」快速创建多场景订单。"
      />

      {/* 弹窗1：改派发货仓 / 改物流 / 强制指派门店O2O */}
      <Dialog
        open={rerouteOrders.length > 0}
        onOpenChange={(open) => {
          if (!open) setRerouteOrders([]);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {rerouteMode === 'STORE_O2O'
                ? '强制指派线下体验店 O2O 履约'
                : '改派发货仓库与物流承运商'}
            </DialogTitle>
            <DialogDescription>
              已选中 {rerouteOrders.length} 笔订单。若已有未出库履约单，将实时校验目标仓可用库存，原子释放原仓预占并重锁目标仓预占。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#333333]">
                {rerouteMode === 'STORE_O2O' ? '选择强盛智联体验店仓 *' : '选择目标实体仓 *'}
              </label>
              <div className="space-y-2">
                {candidateWarehouses.map((wh) => {
                  const check = warehouseCheckMap.get(wh.id);
                  const selected = targetWhId === wh.id;
                  return (
                    <button
                      key={wh.id}
                      type="button"
                      onClick={() => setTargetWhId(wh.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'border-[#1664FF] bg-[#EEF4FF]'
                          : 'border-[#E8ECF2] bg-white hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-[#1D2129]">{wh.name}</div>
                        <div className="mt-0.5 text-[11px] text-[#4E5969]">
                          {wh.province} {wh.city} · 编码 <span>{wh.code}</span>
                        </div>
                      </div>
                      {check && (
                        <StatusPill tone={check.enough ? 'success' : 'danger'} size="sm">
                          {check.detail}
                        </StatusPill>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">指定承运商 *</label>
              <Select value={targetCarrier} onValueChange={setTargetCarrier}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carriers.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}（{c.code}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRerouteOrders([])}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmReroute}>
              确认改派并切换库存预占
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗2：审单替换商品物料（ORDER_REPLACE_ITEM） */}
      <Dialog
        open={Boolean(replaceTarget)}
        onOpenChange={(open) => {
          if (!open) setReplaceTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              审单替换商品物料 ·{' '}
              <span className="text-[#1664FF]">{replaceTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              替换未出库商品行时，系统自动释放原物料仓库预占、保持原行分摊实付金额不变，并记入订单详情「替换记录」审计留痕。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">选择待替换的原订单物料行 *</label>
              <Select value={replaceLineId} onValueChange={setReplaceLineId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {replaceTarget?.items.map((line) => (
                    <SelectItem key={line.lineId} value={line.lineId}>
                      [{line.baseMaterialCode}] {line.materialName} × {line.qty}（分摊{' '}
                      {formatCents(line.apportionedAmountCents)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">替换为目标基础物料 *</label>
              <Select
                value={replaceNewMaterialCode}
                onValueChange={setReplaceNewMaterialCode}
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {baseMaterials
                    .filter((m) => m.materialType !== 'VIRTUAL_CARD')
                    .map((m) => {
                      const avail = materialSellableQtyMap.get(m.code) ?? 0;
                      return (
                        <SelectItem key={m.code} value={m.code}>
                          [{m.code}] {m.name}（全仓可售 {formatNumber(avail)} · 标准价{' '}
                          {formatCents(m.standardPriceCents)}）
                        </SelectItem>
                      );
                    })}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">替换原因说明 *</label>
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {REPLACE_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReplaceReason(preset)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] ${
                      replaceReason === preset
                        ? 'border-[#1664FF] bg-[#EEF4FF] text-[#1664FF]'
                        : 'border-[#E8ECF2] bg-[#FAFBFD] text-[#4E5969]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <Input
                inputSize="sm"
                value={replaceReason}
                onChange={(e) => setReplaceReason(e.target.value)}
                placeholder="填写审单替换原因..."
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReplaceTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmReplace}>
              <ArrowLeftRight />
              确认替换物料
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗3：人工拆单 */}
      <Dialog
        open={Boolean(splitTarget)}
        onOpenChange={(open) => {
          if (!open) setSplitTarget(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              人工按行拆单 · <span className="text-[#1664FF]">{splitTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              勾选需要拆分到新子订单的商品行（需同时保留至少1行在原单），分摊实付金额将自动按整数分精确拆分。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="overflow-hidden rounded-lg border border-[#E8ECF2]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E8ECF2] bg-[#F5F7FA] text-[12px] font-medium text-[#4E5969]">
                    <th className="w-12 px-3 py-2 text-center">拆出</th>
                    <th className="px-3 py-2 text-left">基础物料</th>
                    <th className="px-3 py-2 text-right">数量</th>
                    <th className="px-3 py-2 text-right">分摊实付</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEEF5]">
                  {splitTarget?.items.map((line) => {
                    const checked = splitLineIds.includes(line.lineId);
                    return (
                      <tr key={line.lineId} className={checked ? 'bg-[#EEF4FF]/60' : ''}>
                        <td className="px-3 py-2 text-center">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(val) => {
                              setSplitLineIds((prev) =>
                                val
                                  ? [...prev, line.lineId]
                                  : prev.filter((id) => id !== line.lineId),
                              );
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-[#1D2129]">
                            {line.baseMaterialCode}
                          </div>
                          <div className="text-[11px] text-[#4E5969]">{line.materialName}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatNumber(line.qty)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-[#1D2129]">
                          {formatCents(line.apportionedAmountCents)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {splitPreview && (
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3 text-xs">
                <div>
                  <div className="text-[#4E5969]">原单保留（{splitPreview.keepCount} 行）</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#1D2129]">
                    {formatCents(splitPreview.keepCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[#1664FF]">拆出新子单（{splitPreview.outCount} 行）</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#1664FF]">
                    {formatCents(splitPreview.outCents)}
                  </div>
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSplitTarget(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!splitPreview || splitPreview.outCount === 0 || splitPreview.keepCount === 0}
              onClick={handleConfirmSplit}
            >
              <Split />
              确认拆分生成子订单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗4：人工同址合单 */}
      <Dialog
        open={mergeTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) setMergeTargets([]);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>人工同址合单确认</DialogTitle>
            <DialogDescription>
              系统将严格校验所选订单是否属于同一店铺、同一收货地址且均未推仓（仅待审/Hold/已审允许合并）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            {mergeTargets.map((ord, idx) => (
              <div
                key={ord.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <StatusPill tone={idx === 0 ? 'info' : 'neutral'} size="sm">
                      {idx === 0 ? '保留主单' : '并入关闭'}
                    </StatusPill>
                    <span className="font-semibold text-[#1D2129]">{ord.orderNo}</span>
                    <StatusPill tone={ORDER_STATUS_META[ord.status].tone} dot size="sm">
                      {ORDER_STATUS_META[ord.status].label}
                    </StatusPill>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#4E5969]">
                    {shopMap.get(ord.shopId)?.name} ·{' '}
                    {maskAddress(
                      ord.receiverAddress,
                      settings.maskCustomerName || settings.maskCustomerPhone,
                    )}
                  </div>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-[#1D2129]">
                  {formatCents(ord.paidAmountCents)}
                </span>
              </div>
            ))}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMergeTargets([])}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmMerge}>
              <GitMerge />
              执行合单校验并合并
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗5：加减标签 */}
      <Dialog
        open={tagTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) setTagTargets([]);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>订单标签管理（已选 {tagTargets.length} 笔）</DialogTitle>
            <DialogDescription>
              操作将同步更新订单标签，并参与下游物流/打单与筛选。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={tagMode === 'ADD' ? 'primary' : 'secondary'}
                className="flex-1"
                onClick={() => setTagMode('ADD')}
              >
                添加标签
              </Button>
              <Button
                size="sm"
                variant={tagMode === 'REMOVE' ? 'danger' : 'secondary'}
                className="flex-1"
                onClick={() => setTagMode('REMOVE')}
              >
                移除标签
              </Button>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">选择全局标签</label>
              <Select value={selectedTagCode} onValueChange={setSelectedTagCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tags.map((t) => (
                    <SelectItem key={t.code} value={t.code}>
                      {t.name}（{t.code}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setTagTargets([])}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmTag}>
              确认应用
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗6：加减赠品 */}
      <Dialog
        open={Boolean(giftTarget)}
        onOpenChange={(open) => {
          if (!open) setGiftTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              加减赠品明细 · <span className="text-[#1664FF]">{giftTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              未推仓订单（待审/Hold/已审）可直接追加或移除赠品行，审核寻仓时将同步锁库；已推仓订单需先反审核撤回。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#1D2129]">当前已有赠品行</div>
              {giftTarget && giftTarget.items.filter((i) => i.isGift).length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E8ECF2] px-3 py-4 text-center text-xs text-[#6B7785]">
                  该订单当前暂无赠品行
                </div>
              ) : (
                <div className="space-y-1.5">
                  {giftTarget?.items
                    .filter((i) => i.isGift)
                    .map((g) => (
                      <div
                        key={g.lineId}
                        className="flex items-center justify-between rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium text-[#1664FF]">{g.baseMaterialCode}</span>{' '}
                          <span className="text-[#333333]">{g.materialName}</span>
                          <span className="ml-2 tabular-nums text-[#4E5969]">× {g.qty}</span>
                        </div>
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-[#F53F3F] hover:bg-[#FFF1F0]"
                          onClick={() => handleRemoveGiftLine(g.lineId)}
                        >
                          <Trash2 />
                          移除
                        </Button>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3">
              <div className="text-xs font-semibold text-[#1D2129]">追加新赠品</div>
              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-8">
                  <Select value={giftMaterialCode} onValueChange={setGiftMaterialCode}>
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {baseMaterials
                        .filter((m) => m.materialType !== 'VIRTUAL_CARD')
                        .map((m) => (
                          <SelectItem key={m.code} value={m.code}>
                            [{m.code}] {m.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    inputSize="sm"
                    mono
                    className="text-right"
                    value={giftQty}
                    onChange={(e) => setGiftQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </div>
                <div className="col-span-2">
                  <Button size="sm" variant="primary" className="w-full" onClick={handleAddGiftLine}>
                    <Plus />
                    添加
                  </Button>
                </div>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setGiftTarget(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗7：一键发起售后申请 */}
      <Dialog
        open={Boolean(afterSalesTarget)}
        onOpenChange={(open) => {
          if (!open) setAfterSalesTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              一键发起售后申请 ·{' '}
              <span className="text-[#1664FF]">{afterSalesTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              创建后立即经过售后自动审核策略：未推仓秒撤释库、已推WMS自动下发拦截撤单、已出库拦截失败则自动阻断退款并建包裹追回单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">售后类型 *</label>
              <Select value={asType} onValueChange={(v) => setAsType(v as AfterSalesType)}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AFTER_SALES_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">售后原因 *</label>
              <Select value={asReasonCode} onValueChange={setAsReasonCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {asReasons.map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#333333]">
                申请退款/补寄金额（元，原单实付 {formatCents(afterSalesTarget?.paidAmountCents)}）
              </label>
              <Input
                type="number"
                step="0.01"
                min={0}
                inputSize="sm"
                mono
                className="text-right"
                value={asRefundYuan}
                onChange={(e) => setAsRefundYuan(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAfterSalesTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSubmitAfterSales}>
              提交售后并执行自审策略
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
