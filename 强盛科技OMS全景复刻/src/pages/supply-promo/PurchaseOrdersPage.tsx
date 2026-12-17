import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Plus,
  Receipt,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type BulkActionItem, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
import {
  Button,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatCents, formatDateTime, formatNumber, maskName } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { PurchaseOrder, PurchaseReceiptOrder } from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  MeterBar,
  mutateSupplyPromoStore,
  PO_SOURCE_META,
  PO_STATUS_META,
  RECEIPT_WMS_STATUS_META,
  useSupplyPromoDispatch,
} from './supplyPromoUtils';

interface ReplenishRow {
  id: string;
  logicalWarehouseId: string;
  physicalWarehouseId: string;
  warehouseName: string;
  baseMaterialCode: string;
  materialName: string;
  snManaged: boolean;
  batchManaged: boolean;
  onHandQty: number;
  availableQty: number;
  reservedQty: number;
  inTransitQty: number;
  safetyStockQty: number;
  shortfallQty: number;
  suggestedOrderQty: number;
  unitCostCents: number;
  defaultSupplierId: string;
  defaultSupplierName: string;
  severity: 'CRITICAL' | 'WARNING';
  relatedShortageOrders: Array<{ id: string; orderNo: string }>;
}

interface NewPoLineDraft {
  key: string;
  baseMaterialCode: string;
  orderQty: number;
  unitCostCents: number;
  expectedBatchNo: string;
  expiryDate: string;
}

interface ReceiveLineInput {
  baseMaterialCode: string;
  materialName: string;
  remainQty: number;
  snManaged: boolean;
  batchManaged: boolean;
  batchNo: string;
  expiryDate: string;
}

export default function PurchaseOrdersPage() {
  const purchaseOrders = useOmsStore((s) => s.supplyPromo.purchaseOrders);
  const purchaseReceipts = useOmsStore((s) => s.supplyPromo.purchaseReceipts);
  const purchaseSettlements = useOmsStore((s) => s.finance.purchaseSettlements);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const partners = useOmsStore((s) => s.master.partners);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const settings = useOmsStore((s) => s.ops.settings);

  const dispatchAction = useSupplyPromoDispatch();
  const pushToast = useUiStore((s) => s.pushToast);

  const [mainTab, setMainTab] = useState<'orders' | 'receipts' | 'replenish'>('orders');

  // Tab1 筛选状态
  const [poStatusTab, setPoStatusTab] = useState('ALL');
  const [poSearch, setPoSearch] = useState('');
  const [poFilters, setPoFilters] = useState<Record<string, unknown>>({});

  // Tab2 筛选状态
  const [rcptStatusTab, setRcptStatusTab] = useState('ALL');
  const [rcptSearch, setRcptSearch] = useState('');

  // Tab3 筛选状态
  const [repSearch, setRepSearch] = useState('');
  const [repWarehouseFilter, setRepWarehouseFilter] = useState('ALL');

  // 详情抽屉
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState('overview');

  // 新建采购单弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newSupplierId, setNewSupplierId] = useState('');
  const [newWarehouseId, setNewWarehouseId] = useState('WH-EC-SH');
  const [newLines, setNewLines] = useState<NewPoLineDraft[]>([]);

  // 模拟 WMS 收货入库弹窗（录入批次与自动生成SN预览）
  const [receivePoId, setReceivePoId] = useState<string | null>(null);
  const [receiveInputs, setReceiveInputs] = useState<ReceiveLineInput[]>([]);

  const suppliers = useMemo(
    () => partners.filter((p) => p.partnerType === 'SUPPLIER'),
    [partners],
  );
  const centralWarehouses = useMemo(
    () => physicalWarehouses.filter((w) => w.type !== 'STORE_WAREHOUSE'),
    [physicalWarehouses],
  );

  const whNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const orderByIdMap = useMemo(
    () => new Map(salesOrders.map((o) => [o.id, o])),
    [salesOrders],
  );

  // 动态扫描低安全库存物料（Tab3）
  const replenishRows = useMemo<ReplenishRow[]>(() => {
    const outOfStockOrders = salesOrders.filter((o) => o.status === 'OUT_OF_STOCK');
    const rows: ReplenishRow[] = [];

    for (const inv of logicalInventories) {
      if (inv.logicalType !== 'GOOD_SUPPLY') continue;
      const mat = materialMap.get(inv.baseMaterialCode);
      if (!mat || mat.materialType === 'VIRTUAL_CARD') continue;

      const linkedShortage = outOfStockOrders
        .filter((o) => o.items.some((it) => it.baseMaterialCode === inv.baseMaterialCode))
        .map((o) => ({ id: o.id, orderNo: o.orderNo }));

      // 触发补货条件：可用库存 <= 安全库存 * 1.5，或该物料在全渠道存在缺货滞留单
      const threshold = Math.max(inv.safetyStockQty, Math.ceil(inv.safetyStockQty * 1.5));
      const isLow = inv.availableQty <= threshold || (inv.availableQty <= 20 && linkedShortage.length > 0);
      if (!isLow) continue;

      const shortfallQty = Math.max(0, inv.safetyStockQty - inv.availableQty);
      const effectiveShortfall = Math.max(
        0,
        inv.safetyStockQty * 2 - (inv.availableQty + inv.inTransitQty),
      );
      const suggestedOrderQty = Math.max(
        mat.unitsPerCarton || 20,
        effectiveShortfall + (linkedShortage.length > 0 ? 50 : 0),
      );

      // 按物料品类智能推荐默认主供应商
      const defaultSup =
        inv.baseMaterialCode === 'QS-PB-20K' || inv.baseMaterialCode === 'QS-MAG-QI2'
          ? suppliers.find((s) => s.id === 'PART-SUP-02') ?? suppliers[0]
          : inv.baseMaterialCode === 'QS-DOCK-USB4' || inv.baseMaterialCode === 'QS-HUB-MINI'
            ? suppliers.find((s) => s.id === 'PART-SUP-03') ?? suppliers[0]
            : inv.baseMaterialCode === 'QS-GIFT-BAG' || inv.baseMaterialCode === 'QS-CBL-240W'
              ? suppliers.find((s) => s.id === 'PART-SUP-04') ?? suppliers[0]
              : suppliers[0];

      rows.push({
        id: inv.id,
        logicalWarehouseId: inv.logicalWarehouseId,
        physicalWarehouseId: inv.physicalWarehouseId,
        warehouseName: whNameMap.get(inv.physicalWarehouseId) ?? inv.physicalWarehouseId,
        baseMaterialCode: inv.baseMaterialCode,
        materialName: mat.name,
        snManaged: mat.snManaged,
        batchManaged: mat.batchManaged,
        onHandQty: inv.onHandQty,
        availableQty: inv.availableQty,
        reservedQty: inv.reservedQty,
        inTransitQty: inv.inTransitQty,
        safetyStockQty: inv.safetyStockQty,
        shortfallQty,
        suggestedOrderQty,
        unitCostCents: mat.costPriceCents,
        defaultSupplierId: defaultSup?.id ?? 'PART-SUP-01',
        defaultSupplierName: defaultSup?.name ?? '深圳硅能微电子科技有限公司',
        severity: inv.availableQty < inv.safetyStockQty || linkedShortage.length > 0 ? 'CRITICAL' : 'WARNING',
        relatedShortageOrders: linkedShortage,
      });
    }

    return rows.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'CRITICAL' ? -1 : 1;
      return b.shortfallQty - a.shortfallQty;
    });
  }, [logicalInventories, materialMap, salesOrders, suppliers, whNameMap]);

  // 顶部 KPI 聚合
  const kpi = useMemo(() => {
    const activePos = purchaseOrders.filter((p) =>
      ['APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(p.status),
    );
    const inTransitQty = activePos.reduce(
      (sum, po) =>
        sum + po.lines.reduce((ls, l) => ls + Math.max(0, l.orderQty - l.receivedQty), 0),
      0,
    );
    const inTransitAmountCents = activePos.reduce((sum, po) => sum + po.totalAmountCents, 0);
    const shortageConvertCount = purchaseOrders.filter(
      (p) => p.source === 'SHORTAGE_CONVERT' && p.status !== 'COMPLETED' && p.status !== 'CANCELLED',
    ).length;
    const pendingReceipts = purchaseReceipts.filter((r) => r.wmsStatus === 'PENDING_WMS').length;
    const criticalLowCount = replenishRows.filter((r) => r.severity === 'CRITICAL').length;
    return {
      inTransitQty,
      inTransitAmountCents,
      activePoCount: activePos.length,
      shortageConvertCount,
      pendingReceipts,
      criticalLowCount,
      totalLowCount: replenishRows.length,
    };
  }, [purchaseOrders, purchaseReceipts, replenishRows]);

  // Tab1 状态 Tabs & 过滤数据
  const poStatusTabs = useMemo<StatusTabItem[]>(() => {
    const count = (fn: (p: PurchaseOrder) => boolean) => purchaseOrders.filter(fn).length;
    return [
      { key: 'ALL', label: '全部采购单', count: purchaseOrders.length },
      { key: 'SHORTAGE', label: '缺货转采', count: count((p) => p.source === 'SHORTAGE_CONVERT'), tone: 'special' },
      { key: 'DRAFT', label: '草稿待审', count: count((p) => p.status === 'DRAFT'), tone: 'neutral' },
      { key: 'APPROVED', label: '已审核', count: count((p) => p.status === 'APPROVED'), tone: 'info' },
      { key: 'IN_TRANSIT', label: '采购在途', count: count((p) => p.status === 'IN_TRANSIT' || p.status === 'PARTIAL_RECEIVED'), tone: 'warning' },
      { key: 'COMPLETED', label: '已入库完成', count: count((p) => p.status === 'COMPLETED'), tone: 'success' },
      { key: 'CANCELLED', label: '已撤销', count: count((p) => p.status === 'CANCELLED'), tone: 'neutral' },
    ];
  }, [purchaseOrders]);

  const filteredPos = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    const sourceFilter = poFilters.source as string | undefined;
    const whFilter = poFilters.warehouseId as string | undefined;
    return purchaseOrders.filter((po) => {
      if (poStatusTab === 'SHORTAGE' && po.source !== 'SHORTAGE_CONVERT') return false;
      if (poStatusTab === 'IN_TRANSIT' && po.status !== 'IN_TRANSIT' && po.status !== 'PARTIAL_RECEIVED') return false;
      if (
        poStatusTab !== 'ALL' &&
        poStatusTab !== 'SHORTAGE' &&
        poStatusTab !== 'IN_TRANSIT' &&
        po.status !== poStatusTab
      ) {
        return false;
      }
      if (sourceFilter && sourceFilter !== 'ALL' && po.source !== sourceFilter) return false;
      if (whFilter && whFilter !== 'ALL' && po.targetWarehouseId !== whFilter) return false;
      if (!q) return true;
      return (
        po.poNo.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.lines.some(
          (l) =>
            l.baseMaterialCode.toLowerCase().includes(q) ||
            (l.materialName ?? '').toLowerCase().includes(q),
        )
      );
    });
  }, [purchaseOrders, poStatusTab, poSearch, poFilters]);

  const poFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'source',
        label: '采购来源',
        type: 'select',
        options: [
          { label: '手工采购', value: 'MANUAL' },
          { label: '缺货转采', value: 'SHORTAGE_CONVERT' },
          { label: '补货建议', value: 'REPLENISH_SUGGEST' },
        ],
      },
      {
        key: 'warehouseId',
        label: '入库目标仓',
        type: 'select',
        options: centralWarehouses.map((w) => ({ label: w.name, value: w.id })),
      },
    ],
    [centralWarehouses],
  );

  // 打开新建采购单弹窗
  const openCreateModal = (prefill?: {
    supplierId?: string;
    warehouseId?: string;
    lines?: NewPoLineDraft[];
  }) => {
    const defaultMat = baseMaterials.find((m) => m.materialType !== 'VIRTUAL_CARD') ?? baseMaterials[0];
    setNewSupplierId(prefill?.supplierId ?? suppliers[0]?.id ?? 'PART-SUP-01');
    setNewWarehouseId(prefill?.warehouseId ?? 'WH-EC-SH');
    setNewLines(
      prefill?.lines ?? [
        {
          key: `line-${Date.now()}`,
          baseMaterialCode: defaultMat?.code ?? 'QS-GAN-140W',
          orderQty: 40,
          unitCostCents: defaultMat?.costPriceCents ?? 18500,
          expectedBatchNo: defaultMat?.batchManaged
            ? `LOT-${defaultMat.code.slice(-4)}-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`
            : '',
          expiryDate: defaultMat?.batchManaged ? '2027-12-31' : '',
        },
      ],
    );
    setCreateOpen(true);
  };

  const handleCreatePo = () => {
    const validLines = newLines.filter((l) => l.baseMaterialCode && l.orderQty > 0);
    if (validLines.length === 0) {
      pushToast({ tone: 'error', title: '明细不能为空', description: '请至少填写 1 条有效采购物料及正整数数量' });
      return;
    }
    const sup = suppliers.find((s) => s.id === newSupplierId);
    const res = dispatchAction<PurchaseOrder>(
      {
        type: 'PURCHASE_CREATE_ORDER',
        payload: {
          supplierId: sup?.id ?? newSupplierId,
          supplierName: sup?.name ?? '深圳硅能微电子科技有限公司',
          targetWarehouseId: newWarehouseId,
          lines: validLines.map((l) => ({
            baseMaterialCode: l.baseMaterialCode,
            orderQty: Math.max(1, Math.round(l.orderQty)),
            unitCostCents: Math.max(100, Math.round(l.unitCostCents)),
          })),
        },
        operator: '赵海峰',
      },
      { successTitle: '采购订单创建成功' },
    );

    // 若录入了预期批次或效期，补充写回该 PO 明细
    if (res.ok && res.data?.id) {
      const hasMeta = validLines.some((l) => l.expectedBatchNo.trim() || l.expiryDate.trim());
      if (hasMeta) {
        const createdId = res.data.id;
        mutateSupplyPromoStore(
          (prev) => ({
            supplyPromo: {
              ...prev.supplyPromo,
              purchaseOrders: prev.supplyPromo.purchaseOrders.map((po) =>
                po.id !== createdId
                  ? po
                  : {
                      ...po,
                      lines: po.lines.map((line, idx) => ({
                        ...line,
                        expectedBatchNo: validLines[idx]?.expectedBatchNo.trim() || line.expectedBatchNo,
                        expiryDate: validLines[idx]?.expiryDate.trim() || line.expiryDate,
                      })),
                    },
              ),
            },
          }),
          {
            action: 'PURCHASE_SET_EXPECTED_BATCH',
            summary: `设置采购单 ${res.data.poNo} 预期收货批次与效期信息`,
            operator: '赵海峰',
          },
        );
      }
      setCreateOpen(false);
      setMainTab('orders');
    }
  };

  // 撤销草稿/已审未入库采购单
  const handleCancelPo = (po: PurchaseOrder) => {
    if (po.status !== 'DRAFT') {
      pushToast({
        tone: 'warning',
        title: '无法直接撤销',
        description: `采购单 ${po.poNo} 已记入在途库存，仅草稿状态支持直接撤销。`,
      });
      return;
    }
    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          purchaseOrders: prev.supplyPromo.purchaseOrders.map((p) =>
            p.id === po.id ? { ...p, status: 'CANCELLED' } : p,
          ),
        },
      }),
      {
        action: 'PURCHASE_CANCEL_ORDER',
        summary: `撤销草稿采购订单 ${po.poNo}`,
        operator: '赵海峰',
        refDoc: { docType: 'PURCHASE_ORDER', docId: po.id, docNo: po.poNo, label: '采购订单' },
      },
    );
    pushToast({ tone: 'info', title: '采购单已撤销', description: `采购订单 ${po.poNo} 状态已更新为已撤销` });
  };

  // 打开模拟 WMS 收货入库弹窗
  const openReceiveModal = (po: PurchaseOrder) => {
    const todayStamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const inputs: ReceiveLineInput[] = po.lines
      .map((l) => {
        const remain = Math.max(0, l.orderQty - l.receivedQty);
        const mat = materialMap.get(l.baseMaterialCode);
        const defaultExp = new Date(Date.now() + (mat?.shelfLifeDays ?? 365) * 86400_000)
          .toISOString()
          .slice(0, 10);
        return {
          baseMaterialCode: l.baseMaterialCode,
          materialName: l.materialName ?? mat?.name ?? l.baseMaterialCode,
          remainQty: remain,
          snManaged: Boolean(mat?.snManaged),
          batchManaged: Boolean(mat?.batchManaged),
          batchNo: l.expectedBatchNo || `LOT-${l.baseMaterialCode.replace('QS-', '')}-${todayStamp}`,
          expiryDate: l.expiryDate || defaultExp,
        };
      })
      .filter((x) => x.remainQty > 0);

    setReceiveInputs(inputs);
    setReceivePoId(po.id);
  };

  // 执行模拟 WMS 收货入库（先更新录入批次，再确保有收货/应付单并调用核心引擎 PURCHASE_RECEIVE_INBOUND）
  const handleConfirmReceiveInbound = () => {
    if (!receivePoId) return;
    const po = purchaseOrders.find((p) => p.id === receivePoId);
    if (!po) return;

    // 1. 将用户弹窗里确认的批次与效期写回采购单行
    mutateSupplyPromoStore(
      (prev) => ({
        supplyPromo: {
          ...prev.supplyPromo,
          purchaseOrders: prev.supplyPromo.purchaseOrders.map((p) =>
            p.id !== po.id
              ? p
              : {
                  ...p,
                  lines: p.lines.map((line) => {
                    const inp = receiveInputs.find((i) => i.baseMaterialCode === line.baseMaterialCode);
                    if (!inp) return line;
                    return {
                      ...line,
                      expectedBatchNo: inp.batchNo.trim() || line.expectedBatchNo,
                      expiryDate: inp.expiryDate.trim() || line.expiryDate,
                    };
                  }),
                },
          ),
        },
      }),
      {
        action: 'PURCHASE_CONFIRM_RECEIPT_BATCH',
        summary: `WMS收货前录入采购单 ${po.poNo} 到货批次与效期参数`,
        operator: 'WMS收货作业员',
      },
    );

    // 2. 若 PO 处于 APPROVED（尚未通过 PURCHASE_APPROVE_ORDER 生成收货单和采购应付单），先补齐审核转在途以确保应付付款单与收货单齐全
    if (po.status === 'APPROVED') {
      dispatchAction(
        { type: 'PURCHASE_APPROVE_ORDER', poId: po.id, operator: '采购主管' },
        { silent: true },
      );
    }

    // 3. 调用无头引擎真实收货入库：实增 onHandQty、扣 inTransitQty、生成 SN 码与批次台账、自动重算解锁缺货销售单
    const res = dispatchAction(
      { type: 'PURCHASE_RECEIVE_INBOUND', poId: po.id, operator: 'WMS收货回传' },
      { successTitle: 'WMS收货入库成功' },
    );

    if (res.ok) {
      // 确保财务中心一定存在对应采购应付付款单（针对种子里初始即为 IN_TRANSIT 且未挂结算单的场景）
      const latestState = useOmsStore.getState();
      const hasPayable = latestState.finance.purchaseSettlements.some(
        (s) => s.relatedPoNo === po.poNo && s.billType === 'PURCHASE_PAYABLE',
      );
      if (!hasPayable) {
        const now = new Date().toISOString();
        mutateSupplyPromoStore(
          (prev) => ({
            finance: {
              ...prev.finance,
              purchaseSettlements: [
                {
                  id: `PSB-${Date.now()}`,
                  settlementNo: `PSB-${now.slice(0, 10).replace(/-/g, '')}-${String(
                    prev.finance.purchaseSettlements.length + 1,
                  ).padStart(4, '0')}`,
                  billType: 'PURCHASE_PAYABLE',
                  supplierName: po.supplierName,
                  relatedPoNo: po.poNo,
                  paymentType: 'CREDIT',
                  totalAmountCents: po.totalAmountCents,
                  settledAmountCents: 0,
                  unsettledAmountCents: po.totalAmountCents,
                  status: 'UNSETTLED',
                  createdAt: now,
                },
                ...prev.finance.purchaseSettlements,
              ],
            },
          }),
          {
            action: 'PURCHASE_PAYABLE_GENERATED',
            summary: `采购单 ${po.poNo} 入库自动生成采购应付付款单（${formatCents(po.totalAmountCents)}）`,
            operator: '业财协同引擎',
          },
        );
      }
      setReceivePoId(null);
    }
  };

  // Tab3 低库存一键生采购单（单行）
  const handleQuickReplenishOne = (row: ReplenishRow) => {
    const res = dispatchAction<PurchaseOrder>(
      {
        type: 'PURCHASE_CREATE_ORDER',
        payload: {
          supplierId: row.defaultSupplierId,
          supplierName: row.defaultSupplierName,
          targetWarehouseId: row.physicalWarehouseId,
          lines: [
            {
              baseMaterialCode: row.baseMaterialCode,
              orderQty: row.suggestedOrderQty,
              unitCostCents: row.unitCostCents,
            },
          ],
          sourceShortageOrderIds: row.relatedShortageOrders.map((o) => o.id),
        },
        operator: '低库存补货助手',
      },
      { successTitle: '已一键生成补货采购单' },
    );
    if (res.ok && res.data?.id) {
      setMainTab('orders');
      setSelectedPoId(res.data.id);
    }
  };

  // Tab3 批量按仓库生成补货采购单
  const replenishBulkActions = useMemo<BulkActionItem<ReplenishRow>[]>(
    () => [
      {
        key: 'batch-create-po',
        label: '一键合并生成补货采购单',
        icon: <Plus className="size-3.5" />,
        variant: 'primary',
        onClick: (rows, clearSelection) => {
          const groupedByWh = new Map<string, ReplenishRow[]>();
          for (const r of rows) {
            const arr = groupedByWh.get(r.physicalWarehouseId) ?? [];
            arr.push(r);
            groupedByWh.set(r.physicalWarehouseId, arr);
          }
          let created = 0;
          for (const [whId, group] of groupedByWh.entries()) {
            const first = group[0];
            const shortageIds = Array.from(
              new Set(group.flatMap((g) => g.relatedShortageOrders.map((o) => o.id))),
            );
            const res = dispatchAction(
              {
                type: 'PURCHASE_CREATE_ORDER',
                payload: {
                  supplierId: first.defaultSupplierId,
                  supplierName: first.defaultSupplierName,
                  targetWarehouseId: whId,
                  lines: group.map((g) => ({
                    baseMaterialCode: g.baseMaterialCode,
                    orderQty: g.suggestedOrderQty,
                    unitCostCents: g.unitCostCents,
                  })),
                  sourceShortageOrderIds: shortageIds,
                },
                operator: '低库存补货助手',
              },
              { silent: true },
            );
            if (res.ok) created += 1;
          }
          clearSelection();
          pushToast({
            tone: 'success',
            title: `已按仓合并生成 ${created} 张补货采购单`,
            description: '请前往「采购订单」Tab 审核下单并跟进到货入库。',
          });
          setMainTab('orders');
        },
      },
    ],
    [dispatchAction, pushToast],
  );

  // ==================== Tab1 列定义 ====================
  const poColumns = useMemo<ColumnDef<PurchaseOrder, unknown>[]>(
    () => [
      {
        id: 'poNo',
        accessorKey: 'poNo',
        header: '采购单号',
        size: 180,
        meta: { mono: true, headerLabel: '采购单号' },
        cell: ({ row }) => {
          const po = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={po.poNo} docType="PURCHASE_ORDER" docId={po.id} label="采购订单" />
              <div className="text-[11px] text-slate-400">制单：{po.operator}</div>
            </div>
          );
        },
      },
      {
        id: 'source',
        accessorKey: 'source',
        header: '来源 / 缺货联查',
        size: 195,
        meta: {
          headerLabel: '采购来源',
          csvFormatter: (r: PurchaseOrder) => PO_SOURCE_META[r.source].label,
        },
        cell: ({ row }) => {
          const po = row.original;
          const meta = PO_SOURCE_META[po.source];
          return (
            <div className="space-y-1">
              <StatusPill tone={meta.tone} dot size="sm">
                {meta.label}
              </StatusPill>
              {po.sourceShortageOrderIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {po.sourceShortageOrderIds.map((ordId) => {
                    const ord = orderByIdMap.get(ordId);
                    return (
                      <DocLink
                        key={ordId}
                        docNo={ord?.orderNo ?? ordId}
                        docType="SALES_ORDER"
                        docId={ord?.id ?? ordId}
                        size="xs"
                      />
                    );
                  })}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'supplierName',
        accessorKey: 'supplierName',
        header: '供应商与目标仓',
        size: 220,
        meta: { headerLabel: '供应商与目标仓' },
        cell: ({ row }) => {
          const po = row.original;
          return (
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-800">{po.supplierName}</div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500">
                {whNameMap.get(po.targetWarehouseId) ?? po.targetWarehouseId} ·{' '}
                <span className="font-mono text-slate-400">{po.targetLogicalWarehouseId}</span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'skuSummary',
        header: '采购物料明细',
        size: 230,
        meta: {
          headerLabel: '采购物料明细',
          csvFormatter: (r: PurchaseOrder) =>
            r.lines.map((l) => `${l.baseMaterialCode}×${l.orderQty}`).join('; '),
        },
        cell: ({ row }) => {
          const lines = row.original.lines;
          return (
            <div className="space-y-0.5 text-xs">
              {lines.slice(0, 2).map((l) => (
                <div key={l.baseMaterialCode} className="flex items-center gap-1.5 truncate">
                  <span className="font-mono font-medium text-slate-700">{l.baseMaterialCode}</span>
                  <span className="truncate text-slate-500">{l.materialName}</span>
                  <span className="ml-auto shrink-0 font-mono tabular-nums text-slate-800">
                    ×{l.orderQty}
                  </span>
                </div>
              ))}
              {lines.length > 2 && (
                <div className="text-[11px] text-slate-400">等共 {lines.length} 种物料</div>
              )}
            </div>
          );
        },
      },
      {
        id: 'qtyProgress',
        header: '实入 / 采数',
        size: 130,
        meta: { align: 'right', numeric: true, headerLabel: '实入/采购数' },
        cell: ({ row }) => {
          const ordered = row.original.lines.reduce((s, l) => s + l.orderQty, 0);
          const received = row.original.lines.reduce((s, l) => s + l.receivedQty, 0);
          const pct = ordered > 0 ? Math.round((received / ordered) * 100) : 0;
          return (
            <div className="space-y-1 text-right">
              <div className="font-mono text-xs tabular-nums">
                <span className="font-semibold text-[#1D2129]">{formatNumber(received)}</span>
                <span className="text-slate-400"> / {formatNumber(ordered)}</span>
              </div>
              <MeterBar percent={pct} tone={pct === 100 ? 'success' : 'info'} />
            </div>
          );
        },
      },
      {
        id: 'totalAmountCents',
        accessorKey: 'totalAmountCents',
        header: '采购总额',
        size: 120,
        meta: {
          numeric: true,
          headerLabel: '采购总额',
          csvFormatter: (r: PurchaseOrder) => (r.totalAmountCents / 100).toFixed(2),
        },
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums text-slate-900">
            {formatCents(row.original.totalAmountCents)}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '单据状态',
        size: 118,
        meta: {
          headerLabel: '单据状态',
          csvFormatter: (r: PurchaseOrder) => PO_STATUS_META[r.status].label,
        },
        cell: ({ row }) => {
          const meta = PO_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} dot size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '制单时间',
        size: 140,
        meta: { mono: true, headerLabel: '制单时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '协同操作',
        size: 210,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const po = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'approve',
                  label: '审核下单',
                  tone: 'primary',
                  hidden: po.status !== 'DRAFT',
                  onClick: () =>
                    dispatchAction(
                      { type: 'PURCHASE_APPROVE_ORDER', poId: po.id, operator: '采购主管' },
                      { successTitle: '采购单已审核并记入在途' },
                    ),
                },
                {
                  key: 'receive',
                  label: '模拟WMS入库',
                  tone: 'primary',
                  hidden: !['APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(po.status),
                  onClick: () => openReceiveModal(po),
                },
                {
                  key: 'cancel',
                  label: '撤销',
                  tone: 'danger',
                  hidden: po.status !== 'DRAFT',
                  onClick: () => handleCancelPo(po),
                },
                {
                  key: 'detail',
                  label: '详情',
                  onClick: () => setSelectedPoId(po.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [dispatchAction, orderByIdMap, whNameMap],
  );

  // ==================== Tab2 采购收货单 ====================
  const rcptStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部收货单', count: purchaseReceipts.length },
      {
        key: 'PENDING_WMS',
        label: '待WMS收货',
        count: purchaseReceipts.filter((r) => r.wmsStatus === 'PENDING_WMS').length,
        tone: 'warning',
      },
      {
        key: 'RECEIVED_WMS',
        label: 'WMS已入库',
        count: purchaseReceipts.filter((r) => r.wmsStatus === 'RECEIVED_WMS').length,
        tone: 'success',
      },
    ],
    [purchaseReceipts],
  );

  const filteredReceipts = useMemo(() => {
    const q = rcptSearch.trim().toLowerCase();
    return purchaseReceipts.filter((r) => {
      if (rcptStatusTab !== 'ALL' && r.wmsStatus !== rcptStatusTab) return false;
      if (!q) return true;
      return (
        r.receiptNo.toLowerCase().includes(q) ||
        r.poNo.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        r.lines.some((l) => l.baseMaterialCode.toLowerCase().includes(q))
      );
    });
  }, [purchaseReceipts, rcptStatusTab, rcptSearch]);

  const receiptColumns = useMemo<ColumnDef<PurchaseReceiptOrder, unknown>[]>(
    () => [
      {
        id: 'receiptNo',
        accessorKey: 'receiptNo',
        header: '收货单号',
        size: 170,
        meta: { mono: true, headerLabel: '收货单号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
            {row.original.receiptNo}
          </span>
        ),
      },
      {
        id: 'poNo',
        accessorKey: 'poNo',
        header: '关联采购单',
        size: 165,
        meta: { mono: true, headerLabel: '关联采购单' },
        cell: ({ row }) => (
          <DocLink
            docNo={row.original.poNo}
            docType="PURCHASE_ORDER"
            docId={row.original.poId}
            label="采购订单"
          />
        ),
      },
      {
        id: 'supplierName',
        accessorKey: 'supplierName',
        header: '供应商与收货仓',
        size: 210,
        meta: { headerLabel: '供应商与收货仓' },
        cell: ({ row }) => (
          <div>
            <div className="truncate font-medium text-slate-800">{row.original.supplierName}</div>
            <div className="text-[11px] text-slate-500">
              {whNameMap.get(row.original.targetWarehouseId) ?? row.original.targetWarehouseId}
            </div>
          </div>
        ),
      },
      {
        id: 'lines',
        header: '到货批次与生成SN',
        size: 260,
        meta: { headerLabel: '到货批次与SN' },
        cell: ({ row }) => (
          <div className="space-y-1 text-xs">
            {row.original.lines.map((l) => (
              <div key={l.baseMaterialCode} className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-medium text-slate-800">{l.baseMaterialCode}</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {l.receivedQty}/{l.expectedQty}
                </span>
                {l.batchNo && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11.5px] text-slate-600">
                    {l.batchNo}
                  </span>
                )}
                {l.generatedSns && l.generatedSns.length > 0 && (
                  <DocLink
                    docNo={l.generatedSns[0]}
                    docType="SN_ITEM"
                    docId={l.generatedSns[0]}
                    size="xs"
                  />
                )}
                {l.generatedSns && l.generatedSns.length > 1 && (
                  <span className="text-[11.5px] text-[#1664FF]">
                    +{l.generatedSns.length - 1}个SN
                  </span>
                )}
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'wmsStatus',
        accessorKey: 'wmsStatus',
        header: 'WMS收货状态',
        size: 135,
        meta: { headerLabel: 'WMS收货状态' },
        cell: ({ row }) => {
          const meta = RECEIPT_WMS_STATUS_META[row.original.wmsStatus];
          return (
            <StatusPill tone={meta.tone} dot size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'receivedAt',
        header: '入库确认时间',
        size: 145,
        meta: { mono: true, headerLabel: '入库确认时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {row.original.receivedAt ? formatDateTime(row.original.receivedAt) : '等待WMS回传'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 150,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => {
          const rcpt = row.original;
          const po = purchaseOrders.find((p) => p.id === rcpt.poId);
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'receive',
                  label: '确认入库',
                  tone: 'primary',
                  hidden: !(rcpt.wmsStatus === 'PENDING_WMS' && po),
                  onClick: () => po && openReceiveModal(po),
                },
                {
                  key: 'view-po',
                  label: '查看PO',
                  hidden: !po,
                  onClick: () => po && setSelectedPoId(po.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [purchaseOrders, whNameMap],
  );

  // ==================== Tab3 低库存补货提醒 ====================
  const filteredReplenish = useMemo(() => {
    const q = repSearch.trim().toLowerCase();
    return replenishRows.filter((r) => {
      if (repWarehouseFilter !== 'ALL' && r.physicalWarehouseId !== repWarehouseFilter) return false;
      if (!q) return true;
      return (
        r.baseMaterialCode.toLowerCase().includes(q) ||
        r.materialName.toLowerCase().includes(q) ||
        r.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [replenishRows, repSearch, repWarehouseFilter]);

  const replenishColumns = useMemo<ColumnDef<ReplenishRow, unknown>[]>(
    () => [
      {
        id: 'material',
        accessorKey: 'baseMaterialCode',
        header: '基础物料 / 管控属性',
        size: 240,
        meta: { headerLabel: '基础物料' },
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-slate-900">
                {row.original.baseMaterialCode}
              </span>
              {row.original.snManaged && (
                <StatusPill tone="special" size="sm">
                  SN
                </StatusPill>
              )}
              {row.original.batchManaged && (
                <StatusPill tone="warning" size="sm">
                  FEFO
                </StatusPill>
              )}
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-500">{row.original.materialName}</div>
          </div>
        ),
      },
      {
        id: 'warehouseName',
        accessorKey: 'warehouseName',
        header: '告急正品逻辑仓',
        size: 185,
        meta: { headerLabel: '告急仓库' },
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-800">{row.original.warehouseName}</div>
            <div className="font-mono text-[11px] text-slate-400">
              {row.original.logicalWarehouseId}
            </div>
          </div>
        ),
      },
      {
        id: 'availableQty',
        accessorKey: 'availableQty',
        header: '可用 / 安全水位',
        size: 135,
        meta: { numeric: true, headerLabel: '可用/安全库存' },
        cell: ({ row }) => {
          const r = row.original;
          const isBelow = r.availableQty < r.safetyStockQty;
          return (
            <div className="font-mono text-xs tabular-nums">
              <span className={isBelow ? 'font-semibold text-[#CB2634]' : 'font-semibold text-[#4E5969]'}>
                {formatNumber(r.availableQty)}
              </span>
              <span className="text-slate-400"> / {formatNumber(r.safetyStockQty)}</span>
            </div>
          );
        },
      },
      {
        id: 'inTransitQty',
        accessorKey: 'inTransitQty',
        header: '当前在途',
        size: 95,
        meta: { numeric: true, headerLabel: '当前在途' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-[#4E5969]">
            {formatNumber(row.original.inTransitQty)}
          </span>
        ),
      },
      {
        id: 'shortageLinks',
        header: '关联缺货订单',
        size: 170,
        meta: { headerLabel: '关联缺货订单' },
        cell: ({ row }) =>
          row.original.relatedShortageOrders.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {row.original.relatedShortageOrders.map((o) => (
                <DocLink
                  key={o.id}
                  docNo={o.orderNo}
                  docType="SALES_ORDER"
                  docId={o.id}
                  size="xs"
                />
              ))}
            </div>
          ) : (
            <span className="text-xs text-slate-400">暂无积压缺货单</span>
          ),
      },
      {
        id: 'suggestedOrderQty',
        accessorKey: 'suggestedOrderQty',
        header: '建议补货量',
        size: 120,
        meta: { numeric: true, headerLabel: '建议补货量' },
        cell: ({ row }) => (
          <div className="text-right">
            <span className="font-mono text-xs font-semibold tabular-nums text-[#1664FF]">
              +{formatNumber(row.original.suggestedOrderQty)} 件
            </span>
            <div className="text-[11px] tabular-nums text-slate-400">
              约 {formatCents(row.original.suggestedOrderQty * row.original.unitCostCents)}
            </div>
          </div>
        ),
      },
      {
        id: 'severity',
        accessorKey: 'severity',
        header: '预警级别',
        size: 110,
        meta: { headerLabel: '预警级别' },
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.severity === 'CRITICAL' ? 'danger' : 'warning'}
            dot
            pulse={row.original.severity === 'CRITICAL'}
            size="sm"
          >
            {row.original.severity === 'CRITICAL' ? '急需补货' : '水位偏低'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '一键转采',
        size: 135,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'quick-po',
                label: '一键生采购单',
                tone: 'primary',
                onClick: () => handleQuickReplenishOne(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [handleQuickReplenishOne],
  );

  // 当前选中的 PO 抽屉数据
  const selectedPo = useMemo(
    () => purchaseOrders.find((p) => p.id === selectedPoId) ?? null,
    [purchaseOrders, selectedPoId],
  );
  const selectedPoReceipts = useMemo(
    () => (selectedPo ? purchaseReceipts.filter((r) => r.poId === selectedPo.id) : []),
    [purchaseReceipts, selectedPo],
  );
  const selectedPoSettlements = useMemo(
    () => (selectedPo ? purchaseSettlements.filter((s) => s.relatedPoNo === selectedPo.poNo) : []),
    [purchaseSettlements, selectedPo],
  );
  const selectedPoLogs = useMemo(
    () =>
      selectedPo
        ? auditLogs.filter(
            (l) =>
              l.refDoc?.docId === selectedPo.id ||
              l.refDoc?.docNo === selectedPo.poNo ||
              l.summary.includes(selectedPo.poNo),
          )
        : [],
    [auditLogs, selectedPo],
  );

  const receivingPo = useMemo(
    () => purchaseOrders.find((p) => p.id === receivePoId) ?? null,
    [purchaseOrders, receivePoId],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="采购订单与收货入库"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMainTab('replenish')}
            >
              <AlertTriangle className="text-amber-500" />
              低库存补货扫描 ({kpi.totalLowCount})
            </Button>
            <Button variant="primary" size="sm" onClick={() => openCreateModal()}>
              <Plus />
              新建采购订单
            </Button>
          </>
        }
      />

      {/* 3 Tab 主工作台 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as typeof mainTab)}>
          <TabsList variant="underline">
            <TabsTrigger value="orders" icon={<ClipboardList />} badge={purchaseOrders.length}>
              采购订单 (PO)
            </TabsTrigger>
            <TabsTrigger
              value="receipts"
              icon={<PackageCheck />}
              badge={purchaseReceipts.length}
              badgeTone={kpi.pendingReceipts > 0 ? 'warning' : 'neutral'}
            >
              采购收货单 (GRN)
            </TabsTrigger>
            <TabsTrigger
              value="replenish"
              icon={<AlertTriangle />}
              badge={replenishRows.length}
              badgeTone={kpi.criticalLowCount > 0 ? 'danger' : 'warning'}
            >
              低库存补货提醒
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: 采购订单 */}
          <TabsContent value="orders">
            <ProTable
              tableId="supply-promo-purchase-orders"
              data={filteredPos}
              columns={poColumns}
              getRowId={(r) => r.id}
              statusTabs={poStatusTabs}
              activeStatusTab={poStatusTab}
              onStatusTabChange={setPoStatusTab}
              searchPlaceholder="搜索采购单号、供应商或基础物料编码..."
              searchValue={poSearch}
              onSearchChange={setPoSearch}
              filterFields={poFilterFields}
              filterValues={poFilters}
              onFilterChange={setPoFilters}
              onResetFilters={() => {
                setPoFilters({});
                setPoSearch('');
                setPoStatusTab('ALL');
              }}
              pinnedLeft={['poNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_采购订单台账"
              onRowClick={(po) => {
                setSelectedPoId(po.id);
                setDrawerTab('overview');
              }}
              emptyTitle="暂无符合条件的采购订单"
              emptyDescription="您可以新建手工采购单，或在「低库存补货提醒」页一键生成补货采购单。"
            />
          </TabsContent>

          {/* Tab 2: 采购收货单 */}
          <TabsContent value="receipts">
            <ProTable
              tableId="supply-promo-purchase-receipts"
              data={filteredReceipts}
              columns={receiptColumns}
              getRowId={(r) => r.id}
              statusTabs={rcptStatusTabs}
              activeStatusTab={rcptStatusTab}
              onStatusTabChange={setRcptStatusTab}
              searchPlaceholder="搜索收货单号、关联PO单号、供应商或物料编码..."
              searchValue={rcptSearch}
              onSearchChange={setRcptSearch}
              pinnedLeft={['receiptNo']}
              pinnedRight={['actions']}
              csvFileName="强盛科技_采购收货入库单"
              emptyTitle="暂无采购收货单"
              emptyDescription="采购订单审核下单后会自动生成采购收货单并推送WMS等待到货。"
            />
          </TabsContent>

          {/* Tab 3: 低库存补货提醒 */}
          <TabsContent value="replenish" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                <span>
                  实时动态扫描全部 <strong>GOOD_SUPPLY 正品供货逻辑仓</strong>：当可用库存逼近安全水位或关联存在缺货销售单时自动触发补货建议，勾选多行可按目标仓一键合并生成采购订单。
                </span>
              </div>
              <div className="w-52 shrink-0">
                <Select value={repWarehouseFilter} onValueChange={setRepWarehouseFilter}>
                  <SelectTrigger size="sm">
                    <SelectValue placeholder="按实体仓筛选" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">不限实体仓</SelectItem>
                    {physicalWarehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <ProTable
              tableId="supply-promo-low-stock-replenish"
              data={filteredReplenish}
              columns={replenishColumns}
              getRowId={(r) => r.id}
              enableRowSelection
              bulkActions={replenishBulkActions}
              searchPlaceholder="搜索低水位物料编码、名称或仓库..."
              searchValue={repSearch}
              onSearchChange={setRepSearch}
              csvFileName="强盛科技_低库存补货建议"
              emptyTitle="全网正品逻辑仓水位充足"
              emptyDescription="当前所有实体仓的正品可用库存均高于安全补货水位线。"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 采购单详情抽屉 */}
      <DetailDrawer
        open={Boolean(selectedPo)}
        onOpenChange={(open) => {
          if (!open) setSelectedPoId(null);
        }}
        size="lg"
        title="采购订单详情"
        docNo={selectedPo?.poNo}
        status={
          selectedPo ? (
            <StatusPill tone={PO_STATUS_META[selectedPo.status].tone} dot size="sm">
              {PO_STATUS_META[selectedPo.status].label}
            </StatusPill>
          ) : undefined
        }
        subtitle={
          selectedPo
            ? `${selectedPo.supplierName} · 入库仓 ${whNameMap.get(selectedPo.targetWarehouseId) ?? selectedPo.targetWarehouseId}`
            : undefined
        }
      >
        {selectedPo && (
          <div className="space-y-4">
            {/* 快捷协同动作条 */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
              <span className="mr-1 text-xs font-medium text-slate-500">单据流转：</span>
              {selectedPo.status === 'DRAFT' && (
                <>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() =>
                      dispatchAction(
                        { type: 'PURCHASE_APPROVE_ORDER', poId: selectedPo.id, operator: '采购主管' },
                        { successTitle: '采购单已审核转在途' },
                      )
                    }
                  >
                    <CheckCircle2 />
                    审核下单（增在途库存）
                  </Button>
                  <Button size="xs" variant="danger" onClick={() => handleCancelPo(selectedPo)}>
                    <XCircle />
                    撤销草稿
                  </Button>
                </>
              )}
              {['APPROVED', 'IN_TRANSIT', 'PARTIAL_RECEIVED'].includes(selectedPo.status) && (
                <Button size="xs" variant="primary" onClick={() => openReceiveModal(selectedPo)}>
                  <ArrowDownToLine />
                  一键模拟WMS收货入库（录批次与SN）
                </Button>
              )}
              {selectedPo.status === 'COMPLETED' && (
                <StatusPill tone="success" dot size="sm">
                  已全部实增入库并触发缺货重算
                </StatusPill>
              )}
            </div>

            <Tabs value={drawerTab} onValueChange={setDrawerTab}>
              <TabsList variant="underline">
                <TabsTrigger value="overview">合同与缺货溯源</TabsTrigger>
                <TabsTrigger value="lines" badge={selectedPo.lines.length}>
                  采购与批次SN明细
                </TabsTrigger>
                <TabsTrigger
                  value="linked"
                  badge={selectedPoReceipts.length + selectedPoSettlements.length}
                >
                  关联收货与应付单
                </TabsTrigger>
                <TabsTrigger value="logs" badge={selectedPoLogs.length}>
                  操作日志
                </TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-3.5">
                <DrawerSection title="采购合同与仓储基础信息">
                  <DrawerKvGrid
                    cols={3}
                    items={[
                      { label: '采购单号', value: selectedPo.poNo, mono: true },
                      {
                        label: '采购来源',
                        value: (
                          <StatusPill tone={PO_SOURCE_META[selectedPo.source].tone} dot size="sm">
                            {PO_SOURCE_META[selectedPo.source].label}
                          </StatusPill>
                        ),
                      },
                      { label: '采购总额', value: formatCents(selectedPo.totalAmountCents), mono: true },
                      { label: '供应商', value: selectedPo.supplierName },
                      {
                        label: '目标实体仓',
                        value: whNameMap.get(selectedPo.targetWarehouseId) ?? selectedPo.targetWarehouseId,
                      },
                      { label: '入库逻辑仓', value: selectedPo.targetLogicalWarehouseId, mono: true },
                      { label: '制单人', value: selectedPo.operator },
                      { label: '创建时间', value: formatDateTime(selectedPo.createdAt), mono: true },
                      {
                        label: '入库完成时间',
                        value: selectedPo.completedAt ? formatDateTime(selectedPo.completedAt) : '尚未入库',
                        mono: true,
                      },
                    ]}
                  />
                </DrawerSection>

                {selectedPo.sourceShortageOrderIds.length > 0 && (
                  <DrawerSection title="关联缺货销售单（入库后自动重算释放）">
                    <div className="space-y-2">
                      {selectedPo.sourceShortageOrderIds.map((ordId) => {
                        const ord = orderByIdMap.get(ordId);
                        return (
                          <div
                            key={ordId}
                            className="flex items-center justify-between rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <DocLink
                                docNo={ord?.orderNo ?? ordId}
                                docType="SALES_ORDER"
                                docId={ord?.id ?? ordId}
                              />
                              <span className="text-slate-600">
                                {ord
                                  ? `${maskName(ord.buyerName, settings.maskCustomerName)} · 实付 ${formatCents(ord.paidAmountCents)}`
                                  : '关联销售订单'}
                              </span>
                            </div>
                            {ord && (
                              <StatusPill
                                tone={ord.status === 'OUT_OF_STOCK' ? 'danger' : 'success'}
                                dot
                                size="sm"
                              >
                                {ord.status === 'OUT_OF_STOCK' ? '缺货待解锁' : `已释放 (${ord.status})`}
                              </StatusPill>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </DrawerSection>
                )}
              </TabsContent>

              <TabsContent value="lines" className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-3 py-2">基础物料</th>
                        <th className="px-3 py-2 text-right">采购数</th>
                        <th className="px-3 py-2 text-right">实入数</th>
                        <th className="px-3 py-2 text-right">含税单价</th>
                        <th className="px-3 py-2 text-right">行小计</th>
                        <th className="px-3 py-2">预期批次 / 效期</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedPo.lines.map((line) => {
                        const mat = materialMap.get(line.baseMaterialCode);
                        return (
                          <tr key={line.baseMaterialCode}>
                            <td className="px-3 py-2.5">
                              <div className="font-mono font-semibold text-slate-900">
                                {line.baseMaterialCode}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {line.materialName ?? mat?.name}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatNumber(line.orderQty)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[#1D2129]">
                              {formatNumber(line.receivedQty)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatCents(line.unitCostCents)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatCents(line.orderQty * line.unitCostCents)}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                              <div>{line.expectedBatchNo ?? '系统自动生成'}</div>
                              {line.expiryDate && (
                                <div className="text-slate-400">效期至 {line.expiryDate}</div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </TabsContent>

              <TabsContent value="linked" className="space-y-3.5">
                <DrawerSection title={`采购收货入库单 (${selectedPoReceipts.length})`}>
                  {selectedPoReceipts.length === 0 ? (
                    <p className="text-xs text-slate-400">审核下单后将自动生成待收货单据。</p>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedPoReceipts.map((r) => (
                        <div
                          key={r.id}
                          className="rounded-lg border border-slate-200/80 p-3 text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-semibold text-slate-900">{r.receiptNo}</span>
                            <StatusPill tone={RECEIPT_WMS_STATUS_META[r.wmsStatus].tone} dot size="sm">
                              {RECEIPT_WMS_STATUS_META[r.wmsStatus].label}
                            </StatusPill>
                          </div>
                          {r.lines.map((rl) => (
                            <div
                              key={rl.baseMaterialCode}
                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5"
                            >
                              <span className="font-mono text-slate-700">{rl.baseMaterialCode}</span>
                              <span className="font-mono tabular-nums text-slate-600">
                                实收 {rl.receivedQty} / 应收 {rl.expectedQty}
                                {rl.batchNo ? ` · 批次 ${rl.batchNo}` : ''}
                              </span>
                              {rl.generatedSns && rl.generatedSns.length > 0 && (
                                <div className="flex w-full flex-wrap gap-1.5 pt-1">
                                  <span className="text-[11px] text-slate-400">入库生成SN：</span>
                                  {rl.generatedSns.slice(0, 6).map((sn) => (
                                    <DocLink key={sn} docNo={sn} docType="SN_ITEM" docId={sn} size="xs" />
                                  ))}
                                  {rl.generatedSns.length > 6 && (
                                    <span className="text-[11px] text-slate-400">
                                      等共 {rl.generatedSns.length} 个唯一码
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </DrawerSection>

                <DrawerSection title={`财务采购应付付款单 (${selectedPoSettlements.length})`}>
                  {selectedPoSettlements.length === 0 ? (
                    <p className="text-xs text-slate-400">审核下单或入库完成后将自动推送至财务采购应付结算台账。</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedPoSettlements.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <Receipt className="size-3.5 text-[#1664FF]" />
                            <span className="font-mono font-semibold text-slate-800">{s.settlementNo}</span>
                            <StatusPill tone={s.status === 'SETTLED' ? 'success' : 'warning'} size="sm">
                              {s.status === 'SETTLED' ? '已结清' : '待付款结算'}
                            </StatusPill>
                          </div>
                          <div className="font-mono tabular-nums text-slate-700">
                            应付 <strong>{formatCents(s.totalAmountCents)}</strong> · 未结{' '}
                            <span className="text-amber-700">{formatCents(s.unsettledAmountCents)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </DrawerSection>
              </TabsContent>

              <TabsContent value="logs">
                <AuditLogList logs={selectedPoLogs} />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DetailDrawer>

      {/* 新建采购订单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>新建采购订单</DialogTitle>
            <DialogDescription>
              创建草稿态采购订单；后续点击「审核下单」将增加目标逻辑仓在途库存（inTransitQty）并生成待收货单与应付付款单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="供货供应商" required>
                <Select value={newSupplierId} onValueChange={setNewSupplierId}>
                  <SelectTrigger>
                    <SelectValue placeholder="请选择供应商" />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              <FormField label="目标入库实体仓" required hint="默认入库至对应正品供货逻辑仓 (GOOD_SUPPLY)">
                <Select value={newWarehouseId} onValueChange={setNewWarehouseId}>
                  <SelectTrigger>
                    <SelectValue placeholder="请选择目标仓" />
                  </SelectTrigger>
                  <SelectContent>
                    {centralWarehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">采购基础物料明细</span>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    const mat = baseMaterials.find((m) => m.materialType !== 'VIRTUAL_CARD') ?? baseMaterials[0];
                    setNewLines((prev) => [
                      ...prev,
                      {
                        key: `line-${Date.now()}-${prev.length}`,
                        baseMaterialCode: mat?.code ?? 'QS-CBL-240W',
                        orderQty: 50,
                        unitCostCents: mat?.costPriceCents ?? 2200,
                        expectedBatchNo: '',
                        expiryDate: '',
                      },
                    ]);
                  }}
                >
                  <Plus />
                  添加物料行
                </Button>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
                {newLines.map((line, idx) => {
                  const mat = materialMap.get(line.baseMaterialCode);
                  return (
                    <div
                      key={line.key}
                      className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200/70 bg-white p-2.5"
                    >
                      <div className="col-span-5">
                        <FormField label={idx === 0 ? '基础物料' : ''}>
                          <Select
                            value={line.baseMaterialCode}
                            onValueChange={(code) => {
                              const target = materialMap.get(code);
                              setNewLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? {
                                        ...item,
                                        baseMaterialCode: code,
                                        unitCostCents: target?.costPriceCents ?? item.unitCostCents,
                                      }
                                    : item,
                                ),
                              );
                            }}
                          >
                            <SelectTrigger size="sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {baseMaterials
                                .filter((m) => m.materialType !== 'VIRTUAL_CARD')
                                .map((m) => (
                                  <SelectItem key={m.code} value={m.code}>
                                    {m.code} · {m.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </FormField>
                      </div>
                      <div className="col-span-2">
                        <FormField label={idx === 0 ? '采购数' : ''}>
                          <Input
                            inputSize="sm"
                            type="number"
                            min={1}
                            mono
                            value={line.orderQty}
                            onChange={(e) =>
                              setNewLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, orderQty: Math.max(1, Number(e.target.value) || 0) }
                                    : item,
                                ),
                              )
                            }
                          />
                        </FormField>
                      </div>
                      <div className="col-span-2">
                        <FormField label={idx === 0 ? '单价(元)' : ''}>
                          <Input
                            inputSize="sm"
                            type="number"
                            step="0.01"
                            min={1}
                            mono
                            value={(line.unitCostCents / 100).toFixed(2)}
                            onChange={(e) =>
                              setNewLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, unitCostCents: Math.round((Number(e.target.value) || 0) * 100) }
                                    : item,
                                ),
                              )
                            }
                          />
                        </FormField>
                      </div>
                      <div className="col-span-2">
                        <FormField label={idx === 0 ? (mat?.batchManaged ? '预计批次' : '批次(可选)') : ''}>
                          <Input
                            inputSize="sm"
                            mono
                            placeholder="自动生成"
                            value={line.expectedBatchNo}
                            onChange={(e) =>
                              setNewLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, expectedBatchNo: e.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                        </FormField>
                      </div>
                      <div className="col-span-1 flex justify-end pb-0.5">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={newLines.length <= 1}
                          onClick={() =>
                            setNewLines((prev) => prev.filter((item) => item.key !== line.key))
                          }
                          aria-label="删除行"
                        >
                          <Trash2 className="text-slate-400" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3.5 py-2 text-xs">
                <span className="text-slate-500">
                  合计 {newLines.reduce((s, l) => s + l.orderQty, 0)} 件
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#1664FF]">
                  预计采购总额：
                  {formatCents(newLines.reduce((s, l) => s + l.orderQty * l.unitCostCents, 0))}
                </span>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreatePo}>
              确认创建采购单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 一键模拟 WMS 收货入库弹窗 */}
      <Dialog
        open={Boolean(receivingPo)}
        onOpenChange={(open) => {
          if (!open) setReceivePoId(null);
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>模拟 WMS 扫码收货入库 · {receivingPo?.poNo}</DialogTitle>
            <DialogDescription>
              确认入库后将原子实增逻辑仓实物与可用库存、扣减在途库存、自动为 SN 管控物料生成唯一码并登记 FEFO 效期批次，同时触发缺货销售单自动重算解锁与采购应付单入账。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {receivingPo && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2 text-xs text-[#1D2129]">
                  <span>
                    目标入库仓：
                    <strong>
                      {whNameMap.get(receivingPo.targetWarehouseId) ?? receivingPo.targetWarehouseId}
                    </strong>{' '}
                    ({receivingPo.targetLogicalWarehouseId})
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    应付总额：{formatCents(receivingPo.totalAmountCents)}
                  </span>
                </div>

                {receivingPo.sourceShortageOrderIds.length > 0 && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3.5 py-2 text-xs text-[#1D2129]">
                    <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
                    <span>
                      本单关联 {receivingPo.sourceShortageOrderIds.length} 笔缺货订单，入库瞬间将自动重跑库存预占与审单路由流水线！
                    </span>
                  </div>
                )}

                <div className="space-y-2.5">
                  {receiveInputs.map((item) => (
                    <div
                      key={item.baseMaterialCode}
                      className="rounded-xl border border-slate-200/80 p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {item.baseMaterialCode}
                          </span>
                          <span className="text-xs text-slate-600">{item.materialName}</span>
                          {item.snManaged && (
                            <StatusPill tone="special" size="sm">
                              自动生成 SN 唯一码 ({Math.min(item.remainQty, 20)}条明细)
                            </StatusPill>
                          )}
                          {item.batchManaged && (
                            <StatusPill tone="warning" size="sm">
                              FEFO 效期批次管控
                            </StatusPill>
                          )}
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
                          本次入库 +{formatNumber(item.remainQty)} 件
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <FormField label="到货批次号 (LOT)">
                          <Input
                            inputSize="sm"
                            mono
                            value={item.batchNo}
                            onChange={(e) =>
                              setReceiveInputs((prev) =>
                                prev.map((x) =>
                                  x.baseMaterialCode === item.baseMaterialCode
                                    ? { ...x, batchNo: e.target.value }
                                    : x,
                                ),
                              )
                            }
                          />
                        </FormField>
                        <FormField label={item.batchManaged ? '效期到期日 (FEFO)' : '效期到期日（非效期品可留空）'}>
                          <Input
                            inputSize="sm"
                            type="date"
                            mono
                            value={item.expiryDate}
                            disabled={!item.batchManaged}
                            onChange={(e) =>
                              setReceiveInputs((prev) =>
                                prev.map((x) =>
                                  x.baseMaterialCode === item.baseMaterialCode
                                    ? { ...x, expiryDate: e.target.value }
                                    : x,
                                ),
                              )
                            }
                          />
                        </FormField>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setReceivePoId(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmReceiveInbound}>
              <ArrowDownToLine />
              确认WMS收货入库
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
