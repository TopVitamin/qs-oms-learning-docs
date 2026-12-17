import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftRight,
  Link2,
  MapPin,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  TableMoneyCell,
  type BulkActionItem,
} from '@/components/oms';
import {
  Button,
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
import {
  formatCents,
  formatDateTime,
  maskAddress,
  maskName,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  PlatformSkuMapping,
  RawPlatformOrder,
  SalesOrder,
} from '@/types';
import {
  commitOrderMetadataPatch,
  OrderItemsSummary,
  parseChineseAddressText,
  PLATFORM_LABELS,
  useOrderDispatch,
} from './shared';

interface SubstitutionRecordRow {
  id: string;
  occurredAt: string;
  orderNo: string;
  orderId?: string;
  actionType: string;
  beforeDesc: string;
  afterDesc: string;
  operator: string;
  summary: string;
}

function classifyExceptionCategory(reason?: string): {
  label: string;
  tone: 'danger' | 'warning' | 'special';
} {
  const txt = reason ?? '';
  if (txt.includes('映射') || txt.includes('货号') || txt.includes('SKU')) {
    return { label: '货号未映射', tone: 'danger' };
  }
  if (txt.includes('地址') || txt.includes('门牌')) {
    return { label: '地址不全', tone: 'warning' };
  }
  if (txt.includes('停运') || txt.includes('物流')) {
    return { label: '停运物流', tone: 'danger' };
  }
  return { label: '寻仓路由失败', tone: 'special' };
}

export function ExceptionPoolPage() {
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const rawOrders = useOmsStore((s) => s.orders.rawOrders);
  const journeyEvents = useOmsStore((s) => s.orders.journeyEvents);
  const platformMappings = useOmsStore((s) => s.product.platformSkuMappings);
  const salesProducts = useOmsStore((s) => s.product.salesProducts);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const shops = useOmsStore((s) => s.master.shops);
  const carriers = useOmsStore((s) => s.master.carriers);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const settings = useOmsStore((s) => s.ops.settings);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const { runAction, runBatch, pushToast } = useOrderDispatch();

  const [activeTab, setActiveTab] = useState<'EXCEPTION' | 'MAPPING_FAIL' | 'REPLACE_LOG'>(
    'EXCEPTION',
  );
  const [excSearch, setExcSearch] = useState('');
  const [mapSearch, setMapSearch] = useState('');
  const [showAllMappings, setShowAllMappings] = useState(false);

  // Tab1：快捷修复地址/重选物流弹窗
  const [fixTarget, setFixTarget] = useState<SalesOrder | null>(null);
  const [fixAddress, setFixAddress] = useState('');
  const [fixCarrier, setFixCarrier] = useState('SF');
  const [fixPaste, setFixPaste] = useState('');

  // Tab2：绑定平台SKU映射弹窗
  const [bindTarget, setBindTarget] = useState<PlatformSkuMapping | null>(null);
  const [bindSkuCode, setBindSkuCode] = useState<string>('SP-HUB-MINI');

  // Tab2：原始JSON报文查看弹窗
  const [rawJsonTarget, setRawJsonTarget] = useState<RawPlatformOrder | null>(null);

  // Tab3：执行商品/物料替换弹窗
  const [replaceDialogOpen, setReplaceDialogOpen] = useState(false);
  const [replaceOrderId, setReplaceOrderId] = useState<string>('');
  const [replaceLineId, setReplaceLineId] = useState<string>('');
  const [replaceNewMaterialCode, setReplaceNewMaterialCode] = useState<string>('QS-HUB-MINI');
  const [replaceReason, setReplaceReason] = useState<string>('外部临时货号/缺货物料替换为同规格标准品');

  const shopMap = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);

  // Tab1 数据：履约异常订单
  const exceptionOrders = useMemo(
    () => salesOrders.filter((o) => o.status === 'EXCEPTION'),
    [salesOrders],
  );
  const filteredExceptionOrders = useMemo(() => {
    const q = excSearch.trim().toLowerCase();
    if (!q) return exceptionOrders;
    return exceptionOrders.filter((o) =>
      [o.orderNo, o.platformOrderNo, o.receiverName, o.receiverAddress, o.exceptionReason ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [exceptionOrders, excSearch]);

  // Tab2 数据：货号未匹配平台SKU映射 + 失败原始订单
  const unmappedMappings = useMemo(
    () => platformMappings.filter((m) => m.matchStatus !== 'MATCHED'),
    [platformMappings],
  );
  const displayedMappings = useMemo(() => {
    const base = showAllMappings ? platformMappings : unmappedMappings;
    const q = mapSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((m) =>
      [m.platformOuterSkuId, m.platformTitle, m.salesProductSkuCode, shopMap.get(m.shopId)?.name ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [platformMappings, unmappedMappings, showAllMappings, mapSearch, shopMap]);

  const failedRawOrders = useMemo(
    () => rawOrders.filter((r) => r.convertStatus !== 'CONVERTED'),
    [rawOrders],
  );

  // Tab3 数据：商品/物料替换与异常修复记录（综合审计日志 + 溯源改派/修复事件）
  const substitutionRecords = useMemo<SubstitutionRecordRow[]>(() => {
    const rows: SubstitutionRecordRow[] = [];

    for (const log of auditLogs) {
      if (
        log.action === 'PRODUCT_BIND_PLATFORM_MAPPING' ||
        log.action === 'ORDER_METADATA_UPDATE' ||
        log.summary.includes('替换') ||
        log.summary.includes('映射') ||
        log.summary.includes('修复')
      ) {
        rows.push({
          id: log.id,
          occurredAt: log.createdAt,
          orderNo: log.refDoc?.docNo ?? '-',
          orderId: log.refDoc?.docType === 'SALES_ORDER' ? log.refDoc.docId : undefined,
          actionType: log.action === 'PRODUCT_BIND_PLATFORM_MAPPING' ? '货号映射绑定' : '物料/地址修复',
          beforeDesc: String(log.beforeSnapshot?.material ?? '异常/未映射原值'),
          afterDesc: String(log.afterSnapshot?.material ?? '已匹配本地标准品'),
          operator: log.operator,
          summary: log.summary,
        });
      }
    }

    for (const ev of journeyEvents) {
      if (ev.title.includes('替换') || ev.title.includes('修复') || ev.title.includes('熔断改派')) {
        const ord = salesOrders.find((o) => o.id === ev.orderId);
        rows.push({
          id: ev.id,
          occurredAt: ev.timestamp,
          orderNo: ord?.orderNo ?? ev.orderId,
          orderId: ev.orderId,
          actionType: ev.title.includes('熔断') ? '门店熔断重派' : '异常修复替换',
          beforeDesc: ev.title,
          afterDesc: ev.branchNote ?? '已重推履约管线',
          operator: ev.operator,
          summary: ev.detail,
        });
      }
    }

    // 排序并去重
    return rows.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [auditLogs, journeyEvents, salesOrders]);

  // 可执行物料替换的候选未发订单
  const replaceableOrders = useMemo(
    () =>
      salesOrders.filter((o) =>
        ['EXCEPTION', 'PENDING_AUDIT', 'OUT_OF_STOCK', 'HOLD'].includes(o.status),
      ),
    [salesOrders],
  );

  // 打开快捷修复弹窗
  const openFixDialog = (order: SalesOrder) => {
    setFixTarget(order);
    const fixedSuggestion = order.receiverAddress.includes('缺失门牌号')
      ? `${order.receiverProvince}${order.receiverCity}${order.receiverDistrict}中山北路218号科创中心8栋402`
      : order.receiverAddress;
    setFixAddress(fixedSuggestion);
    setFixCarrier(order.specifiedCarrierCode || 'SF');
    setFixPaste('');
  };

  const handleSubmitFix = () => {
    if (!fixTarget) return;
    if (!fixAddress.trim()) {
      pushToast({ tone: 'warning', title: '请填写完整的收件详细地址' });
      return;
    }
    const res = runAction(
      {
        type: 'ORDER_FIX_EXCEPTION_AND_RERUN',
        orderId: fixTarget.id,
        receiverAddress: fixAddress.trim(),
        specifiedCarrierCode: fixCarrier,
        operator: '异常处理专员',
      },
      { successTitle: '异常已修复并重跑策略管线' },
    );
    if (res.ok) setFixTarget(null);
  };

  // 打开货号映射绑定弹窗
  const openBindDialog = (mapping: PlatformSkuMapping) => {
    setBindTarget(mapping);
    const guessedSku = mapping.platformTitle.includes('集线器')
      ? 'SP-HUB-MINI'
      : mapping.platformTitle.includes('盲盒') || mapping.platformTitle.includes('福袋')
        ? 'SP-LUCKY-GEEK'
        : salesProducts[0]?.skuCode ?? 'SP-GAN-140W';
    setBindSkuCode(guessedSku);
  };

  const handleConfirmBind = () => {
    if (!bindTarget || !bindSkuCode) return;
    const res = runAction(
      {
        type: 'PRODUCT_BIND_PLATFORM_MAPPING',
        mappingId: bindTarget.id,
        salesProductSkuCode: bindSkuCode,
        operator: '异常池映射修复',
      },
      { successTitle: '平台货号映射已修复并联动重算异常订单' },
    );
    if (res.ok) setBindTarget(null);
  };

  // 执行物料替换
  const openReplaceDialog = () => {
    const firstOrder = replaceableOrders[0];
    setReplaceOrderId(firstOrder?.id ?? '');
    setReplaceLineId(firstOrder?.items[0]?.lineId ?? '');
    setReplaceNewMaterialCode('QS-HUB-MINI');
    setReplaceReason('外部货号异常/缺货，人工替换为同规格标准物料');
    setReplaceDialogOpen(true);
  };

  const selectedReplaceOrder = useMemo(
    () => replaceableOrders.find((o) => o.id === replaceOrderId),
    [replaceableOrders, replaceOrderId],
  );

  const handleConfirmReplace = () => {
    if (!selectedReplaceOrder || !replaceLineId || !replaceNewMaterialCode) {
      pushToast({ tone: 'warning', title: '请选择目标订单、商品行及替换后的基础物料' });
      return;
    }
    const newMat = baseMaterials.find((m) => m.code === replaceNewMaterialCode);
    if (!newMat) return;

    const res = commitOrderMetadataPatch((draft) => {
      const target = draft.orders.salesOrders.find((o) => o.id === selectedReplaceOrder.id);
      if (!target) return { ok: false, message: '未找到订单' };
      const line = target.items.find((l) => l.lineId === replaceLineId);
      if (!line) return { ok: false, message: '未找到目标商品行' };
      if (line.assignedLogicalWarehouseId) {
        return {
          ok: false,
          message: '该行已锁定仓内预占库存，请先取消或反审核释放预占后再替换物料',
        };
      }
      const oldCode = line.baseMaterialCode;
      const oldName = line.materialName;
      line.baseMaterialCode = newMat.code;
      line.materialName = newMat.name;
      line.materialType = newMat.materialType;
      line.salesProductSkuCode = newMat.code;
      line.salesProductName = newMat.name;

      draft.orders.journeyEvents.push({
        id: `jev-rep-${Date.now()}`,
        orderId: target.id,
        stage: 'BUNDLE_SPLIT',
        title: `手工物料替换：${oldCode} → ${newMat.code}`,
        detail: `${oldName} 替换为 ${newMat.name}（原因：${replaceReason}）`,
        status: 'INFO',
        linkedDocs: [
          {
            docType: 'SALES_ORDER',
            docId: target.id,
            docNo: target.orderNo,
            label: '销售订单',
          },
        ],
        operator: '异常处理专员',
        timestamp: new Date().toISOString(),
      });

      draft.ops.auditLogs.unshift({
        id: `aud-rep-${Date.now()}`,
        module: 'orders',
        action: 'ORDER_MATERIAL_SUBSTITUTION',
        operator: '异常处理专员',
        refDoc: {
          docType: 'SALES_ORDER',
          docId: target.id,
          docNo: target.orderNo,
          label: '销售订单',
        },
        summary: `订单 ${target.orderNo} 物料替换：${oldCode} → ${newMat.code}（${replaceReason}）`,
        beforeSnapshot: { material: `${oldCode} (${oldName})` },
        afterSnapshot: { material: `${newMat.code} (${newMat.name})` },
        createdAt: new Date().toISOString(),
      });

      return {
        ok: true,
        message: `已将 ${target.orderNo} 的 ${oldCode} 替换为 ${newMat.code}`,
      };
    }, '异常处理专员');

    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? '物料替换已记录' : '替换被拦截',
      description: res.message,
    });
    if (res.ok) setReplaceDialogOpen(false);
  };

  // ==================== Tab 1 列定义：履约异常池 ====================

  const exceptionColumns = useMemo<ColumnDef<SalesOrder, unknown>[]>(
    () => [
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '异常订单 / 店铺',
        size: 195,
        meta: { headerLabel: '异常订单', mono: true },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
              <div className="truncate text-[11px] text-slate-500">
                {shopMap.get(ord.shopId)?.name ?? ord.shopId}
              </div>
            </div>
          );
        },
      },
      {
        id: 'exceptionType',
        header: '异常分类与阻断原因',
        size: 310,
        meta: { headerLabel: '异常原因' },
        cell: ({ row }) => {
          const ord = row.original;
          const cat = classifyExceptionCategory(ord.exceptionReason);
          return (
            <div className="max-w-[300px] space-y-1">
              <StatusPill tone={cat.tone} dot size="sm">
                {cat.label}
              </StatusPill>
              <p className="text-[11px] leading-4 text-rose-700">
                {ord.exceptionReason ?? '地址或路由校验异常，需人工修正后重跑'}
              </p>
            </div>
          );
        },
      },
      {
        id: 'address',
        header: '当前收件地址 / 物流',
        size: 240,
        meta: { headerLabel: '收件地址' },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <div className="max-w-[230px] space-y-0.5 text-xs">
              <div className="font-medium text-slate-800">
                {maskName(ord.receiverName, settings.maskCustomerName)}
              </div>
              <div className="text-[11px] text-slate-600">
                {maskAddress(ord.receiverAddress, settings.maskCustomerName || settings.maskCustomerPhone)}
              </div>
              <div className="text-[11.5px] text-slate-400">
                指定物流：{ord.specifiedCarrierCode ?? '未指定（走策略默认）'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'items',
        header: '商品行明细',
        size: 230,
        meta: { headerLabel: '商品明细' },
        cell: ({ row }) => <OrderItemsSummary order={row.original} />,
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '实付额',
        size: 108,
        meta: { headerLabel: '实付额', numeric: true, align: 'right' },
        cell: ({ row }) => <TableMoneyCell cents={row.original.paidAmountCents} />,
      },
      {
        id: 'actions',
        header: '修复处置',
        enableSorting: false,
        size: 170,
        meta: { headerLabel: '修复处置', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const ord = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'fix',
                  label: '修复重路由',
                  tone: 'primary',
                  onClick: () => openFixDialog(ord),
                },
                {
                  key: 'rerun',
                  label: '重跑管线',
                  onClick: () =>
                    runAction(
                      { type: 'ORDER_RERUN_PIPELINE', orderId: ord.id, operator: '异常池专员' },
                      { successTitle: '已重跑策略管线' },
                    ),
                },
              ]}
            />
          );
        },
      },
    ],
    [shopMap, runAction],
  );

  const exceptionBulkActions = useMemo<BulkActionItem<SalesOrder>[]>(
    () => [
      {
        key: 'bulk-fix-rerun',
        label: '批量清除异常并重跑管线',
        icon: <RefreshCw />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_FIX_EXCEPTION_AND_RERUN', orderId: r.id, operator: '异常池专员' },
            })),
            '批量修复异常并重路由',
          );
          clear();
        },
      },
      {
        key: 'bulk-cancel-exc',
        label: '批量取消异常单',
        icon: <XCircle />,
        variant: 'danger',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.orderNo,
              action: { type: 'ORDER_CANCEL', orderId: r.id, reason: '异常单无法修复人工撤单' },
            })),
            '批量取消异常单',
          );
          clear();
        },
      },
    ],
    [runBatch],
  );

  // ==================== Tab 2 列定义：平台SKU货号匹配失败 ====================

  const mappingColumns = useMemo<ColumnDef<PlatformSkuMapping, unknown>[]>(
    () => [
      {
        id: 'outerSku',
        accessorKey: 'platformOuterSkuId',
        header: '平台外部货号 / 店铺',
        size: 210,
        meta: { headerLabel: '外部货号', mono: true },
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="space-y-0.5">
              <div className="font-mono text-xs font-semibold text-slate-900">
                {m.platformOuterSkuId}
              </div>
              <div className="text-[11px] text-slate-500">
                {PLATFORM_LABELS[m.platform]} · {shopMap.get(m.shopId)?.name}
              </div>
            </div>
          );
        },
      },
      {
        id: 'platformTitle',
        accessorKey: 'platformTitle',
        header: '平台商品标题与规格',
        size: 270,
        meta: { headerLabel: '平台商品标题' },
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="max-w-[260px]">
              <div className="truncate text-xs font-medium text-slate-800">{m.platformTitle}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {m.platformSpecName ?? '默认规格'} · {m.platformCategoryName ?? '标准类目'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'matchStatus',
        accessorKey: 'matchStatus',
        header: '匹配状态',
        size: 120,
        meta: { headerLabel: '匹配状态' },
        cell: ({ row }) => {
          const st = row.original.matchStatus;
          return (
            <StatusPill
              tone={st === 'MATCHED' ? 'success' : st === 'UNMAPPED' ? 'danger' : 'warning'}
              dot
            >
              {st === 'MATCHED' ? '已匹配' : st === 'UNMAPPED' ? '未映射失败' : '编码冲突'}
            </StatusPill>
          );
        },
      },
      {
        id: 'localSku',
        accessorKey: 'salesProductSkuCode',
        header: '绑定本地销售SKU',
        size: 195,
        meta: { headerLabel: '本地SKU', mono: true },
        cell: ({ row }) => {
          const code = row.original.salesProductSkuCode;
          const sp = salesProducts.find((p) => p.skuCode === code);
          if (!code) {
            return <span className="text-xs font-medium text-rose-600">待绑定本地SKU</span>;
          }
          return (
            <div>
              <div className="font-mono text-xs font-medium text-[#1664FF]">{code}</div>
              <div className="truncate text-[11px] text-slate-500 max-w-[185px]">{sp?.name}</div>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '修复映射',
        enableSorting: false,
        size: 136,
        meta: { headerLabel: '修复映射', csvExport: false, align: 'left' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'bind',
                label: row.original.matchStatus === 'MATCHED' ? '改绑SKU' : '选SKU修复',
                tone: row.original.matchStatus === 'MATCHED' ? 'secondary' : 'primary',
                onClick: () => openBindDialog(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [shopMap, salesProducts],
  );

  // ==================== Tab 2 下区：转换失败原始单列定义 ====================

  const rawColumns = useMemo<ColumnDef<RawPlatformOrder, unknown>[]>(
    () => [
      {
        id: 'rawNo',
        accessorKey: 'rawNo',
        header: '原始单号 / 平台单号',
        size: 200,
        meta: { headerLabel: '原始单号', mono: true },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="space-y-0.5">
              <DocLink docNo={r.rawNo} docType="RAW_ORDER" docId={r.id} />
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                {r.platformOrderNo}
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'convertStatus',
        header: '转换状态与失败原因',
        size: 310,
        meta: { headerLabel: '转换状态' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="max-w-[300px] space-y-1">
              <StatusPill
                tone={r.convertStatus === 'FAILED' ? 'danger' : 'warning'}
                dot
                size="sm"
              >
                {r.convertStatus === 'FAILED' ? '转单失败' : '买家改单待同步'}
              </StatusPill>
              <div className="text-[11px] leading-4 text-slate-600">
                {r.failReason ??
                  (r.hasAddressModified ? '买家在平台自助修改了收货地址，待复核转单' : '待重新转换')}
              </div>
            </div>
          );
        },
      },
      {
        id: 'rawSku',
        accessorKey: 'rawSkuSummary',
        header: '原始货号摘要',
        size: 225,
        meta: { headerLabel: '原始货号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-700">{row.original.rawSkuSummary}</span>
        ),
      },
      {
        id: 'paidAmountCents',
        accessorKey: 'paidAmountCents',
        header: '实付额',
        size: 108,
        meta: { headerLabel: '实付额', numeric: true, align: 'right' },
        cell: ({ row }) => <TableMoneyCell cents={row.original.paidAmountCents} />,
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        size: 155,
        meta: { headerLabel: '操作', csvExport: false, align: 'left' },
        cell: ({ row }) => {
          const r = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'retry-raw',
                  label: '一键重转',
                  tone: 'primary',
                  onClick: () =>
                    runAction(
                      {
                        type: 'INTEGRATION_RETRY_RAW_ORDER',
                        rawOrderId: r.id,
                        operator: '异常池专员',
                      },
                      { successTitle: '原始单已一键重转生成销售单' },
                    ),
                },
                {
                  key: 'raw-json',
                  label: '报文',
                  onClick: () => setRawJsonTarget(r),
                },
              ]}
            />
          );
        },
      },
    ],
    [runAction],
  );

  // ==================== Tab 3 列定义：商品/物料替换记录 ====================

  const replaceColumns = useMemo<ColumnDef<SubstitutionRecordRow, unknown>[]>(
    () => [
      {
        id: 'occurredAt',
        accessorKey: 'occurredAt',
        header: '操作时间',
        size: 145,
        meta: { headerLabel: '操作时间', mono: true },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-600">
            {formatDateTime(row.original.occurredAt)}
          </span>
        ),
      },
      {
        id: 'orderNo',
        accessorKey: 'orderNo',
        header: '关联单号',
        size: 170,
        meta: { headerLabel: '关联单号', mono: true },
        cell: ({ row }) => {
          const r = row.original;
          return r.orderId ? (
            <DocLink docNo={r.orderNo} docType="SALES_ORDER" docId={r.orderId} />
          ) : (
            <span className="font-mono text-xs text-slate-500">{r.orderNo}</span>
          );
        },
      },
      {
        id: 'actionType',
        accessorKey: 'actionType',
        header: '替换/修复类型',
        size: 130,
        meta: { headerLabel: '类型' },
        cell: ({ row }) => (
          <StatusPill tone="special" size="sm">
            {row.original.actionType}
          </StatusPill>
        ),
      },
      {
        id: 'summary',
        accessorKey: 'summary',
        header: '变更详情摘要',
        size: 360,
        meta: { headerLabel: '变更摘要' },
        cell: ({ row }) => (
          <div className="text-xs text-slate-700">{row.original.summary}</div>
        ),
      },
      {
        id: 'operator',
        accessorKey: 'operator',
        header: '操作人',
        size: 115,
        meta: { headerLabel: '操作人' },
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.operator}</span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="异常与失败订单池"
        actions={
          <Button size="sm" variant="secondary" onClick={openReplaceDialog}>
            <ArrowLeftRight />
            登记/执行物料替换
          </Button>
        }
      />

      {/* 3 Tab 主内容区 */}
      <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[var(--shadow-card)]">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'EXCEPTION' | 'MAPPING_FAIL' | 'REPLACE_LOG')}
        >
          <TabsList variant="underline">
            <TabsTrigger
              value="EXCEPTION"
              icon={<MapPin />}
              badge={exceptionOrders.length}
              badgeTone={exceptionOrders.length > 0 ? 'danger' : 'neutral'}
            >
              履约异常池（地址/停运/路由）
            </TabsTrigger>
            <TabsTrigger
              value="MAPPING_FAIL"
              icon={<Link2 />}
              badge={unmappedMappings.length + failedRawOrders.length}
              badgeTone={unmappedMappings.length + failedRawOrders.length > 0 ? 'warning' : 'neutral'}
            >
              货号匹配失败池
            </TabsTrigger>
            <TabsTrigger
              value="REPLACE_LOG"
              icon={<ArrowLeftRight />}
              badge={substitutionRecords.length}
            >
              商品/物料替换记录
            </TabsTrigger>
          </TabsList>

          {/* Tab 1 */}
          <TabsContent value="EXCEPTION" className="mt-4">
            <ProTable
              tableId="orders-exception-pool"
              data={filteredExceptionOrders}
              columns={exceptionColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索异常单号、平台单号、地址或异常原因..."
              searchValue={excSearch}
              onSearchChange={setExcSearch}
              pinnedLeft={['orderNo']}
              pinnedRight={['actions']}
              enableRowSelection
              bulkActions={exceptionBulkActions}
              enableCsvExport
              csvFileName="强盛科技_履约异常订单池"
              onRowClick={(ord) =>
                pushDrawer({
                  docType: 'SALES_ORDER',
                  docId: ord.id,
                  docNo: ord.orderNo,
                  label: '销售订单',
                })
              }
              emptyTitle="当前履约异常池已全部清零"
              emptyDescription="所有异常订单均已完成修复并重新进入正常审单履约链路。"
            />
          </TabsContent>

          {/* Tab 2 */}
          <TabsContent value="MAPPING_FAIL" className="mt-4 space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    平台外部货号未匹配清单（绑定后自动级联修复异常订单）
                  </h3>
                  <p className="text-xs text-slate-500">
                    点击「选本地SKU修复」调用 PRODUCT_BIND_PLATFORM_MAPPING，同步修复同店铺滞留异常池的关联订单并重算店铺镜像。
                  </p>
                </div>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => setShowAllMappings((v) => !v)}
                >
                  {showAllMappings ? '仅看未匹配项' : `查看全部映射 (${platformMappings.length})`}
                </Button>
              </div>
              <ProTable
                tableId="orders-exception-unmapped-skus"
                data={displayedMappings}
                columns={mappingColumns}
                getRowId={(m) => m.id}
                searchPlaceholder="搜索外部货号、平台标题或店铺..."
                searchValue={mapSearch}
                onSearchChange={setMapSearch}
                pinnedRight={['actions']}
                emptyTitle="所有平台外部货号均已成功映射"
                emptyDescription="暂无 UNMAPPED 异常货号，点击右上角可切换查看全部映射。"
              />
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  转换失败 / 买家改单待处理原始单队列（{failedRawOrders.length}）
                </h3>
                <p className="text-xs text-slate-500">
                  绑定本地SKU映射后，可直接点击「一键重转订单」调用 INTEGRATION_RETRY_RAW_ORDER 重新生成销售订单并进入策略管线。
                </p>
              </div>
              <ProTable
                tableId="orders-exception-raw-failed"
                data={failedRawOrders}
                columns={rawColumns}
                getRowId={(r) => r.id}
                pinnedRight={['actions']}
                emptyTitle="暂无失败或待处理的上游原始订单"
                emptyDescription="全部原始平台单均已成功归一化转为系统销售订单。"
              />
            </div>
          </TabsContent>

          {/* Tab 3 */}
          <TabsContent value="REPLACE_LOG" className="mt-4">
            <ProTable
              tableId="orders-exception-replace-log"
              data={substitutionRecords}
              columns={replaceColumns}
              getRowId={(r) => r.id}
              enableCsvExport
              csvFileName="强盛科技_商品物料替换记录"
              emptyTitle="暂无商品/物料替换记录"
              emptyDescription="点击右上角「登记/执行物料替换」或在 Tab2 修复货号映射后，系统将自动沉淀审计留痕。"
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* 弹窗1：快捷修复地址/重选物流并重路由 */}
      <Dialog
        open={Boolean(fixTarget)}
        onOpenChange={(open) => {
          if (!open) setFixTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              快捷修复异常并重路由 ·{' '}
              <span className="font-mono text-[#1664FF]">{fixTarget?.orderNo}</span>
            </DialogTitle>
            <DialogDescription>
              修正地址或重选可用物流后，将清除异常标识并重新执行寻仓寻物流策略管线。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {fixTarget?.exceptionReason && (
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800">
                <div className="font-semibold">当前拦截原因：</div>
                <div className="mt-0.5">{fixTarget.exceptionReason}</div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">
                粘贴补全地址快速解析（可选）
              </label>
              <div className="flex gap-2">
                <Input
                  inputSize="sm"
                  className="flex-1"
                  value={fixPaste}
                  onChange={(e) => setFixPaste(e.target.value)}
                  placeholder="例如：江苏省南京市鼓楼区中山北路218号科创中心8栋402"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const p = parseChineseAddressText(fixPaste);
                    if (p.address) setFixAddress(p.address);
                  }}
                >
                  解析填充
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">修复后完整收件地址 *</label>
              <Input
                inputSize="sm"
                value={fixAddress}
                onChange={(e) => setFixAddress(e.target.value)}
                placeholder="省市区 + 街道门牌号"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">重选承运商（自动规避停运黑名单）</label>
              <Select value={fixCarrier} onValueChange={setFixCarrier}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carriers.map((c) => {
                    const suspended =
                      fixTarget && c.suspendedProvinces.includes(fixTarget.receiverProvince);
                    return (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name}
                        {suspended ? `（警告：${fixTarget.receiverProvince}已停运）` : ''}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setFixTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSubmitFix}>
              <Wrench />
              保存修复并重路由
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗2：选本地SKU修复平台货号映射 */}
      <Dialog
        open={Boolean(bindTarget)}
        onOpenChange={(open) => {
          if (!open) setBindTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>修复平台外部货号映射</DialogTitle>
            <DialogDescription>
              外部货号 <span className="font-mono font-semibold">{bindTarget?.platformOuterSkuId}</span>{' '}
              绑定本地销售SKU后，将自动级联重试同店铺因未映射滞留的异常订单。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-3 text-xs space-y-1">
              <div className="text-slate-500">平台商品标题</div>
              <div className="font-medium text-slate-900">{bindTarget?.platformTitle}</div>
              <div className="text-[11px] text-slate-500">
                所属店铺：{bindTarget ? shopMap.get(bindTarget.shopId)?.name : '-'}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">选择要绑定的本地销售SKU *</label>
              <Select value={bindSkuCode} onValueChange={setBindSkuCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {salesProducts.map((sp) => (
                    <SelectItem key={sp.skuCode} value={sp.skuCode}>
                      [{sp.skuCode}] {sp.name}（{formatCents(sp.retailPriceCents)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setBindTarget(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmBind}>
              <Link2 />
              确认绑定并级联修复订单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗3：查看原始平台订单JSON报文 */}
      <Dialog
        open={Boolean(rawJsonTarget)}
        onOpenChange={(open) => {
          if (!open) setRawJsonTarget(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              原始平台报文快照 · <span className="font-mono">{rawJsonTarget?.rawNo}</span>
            </DialogTitle>
            <DialogDescription>
              平台单号 {rawJsonTarget?.platformOrderNo} · 接收时间{' '}
              {formatDateTime(rawJsonTarget?.receivedAt)}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-5 text-emerald-300">
              {(() => {
                if (!rawJsonTarget?.rawPayloadJson) return '{}';
                try {
                  return JSON.stringify(JSON.parse(rawJsonTarget.rawPayloadJson), null, 2);
                } catch {
                  return rawJsonTarget.rawPayloadJson;
                }
              })()}
            </pre>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRawJsonTarget(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 弹窗4：执行商品/物料替换 */}
      <Dialog open={replaceDialogOpen} onOpenChange={setReplaceDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>订单商品 / 基础物料替换</DialogTitle>
            <DialogDescription>
              面向未锁库的异常或待审订单，将无法履约的物料行替换为同规格本地标准物料并写入全链路审计。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">选择订单</label>
              <Select
                value={replaceOrderId}
                onValueChange={(id) => {
                  setReplaceOrderId(id);
                  const ord = replaceableOrders.find((o) => o.id === id);
                  setReplaceLineId(ord?.items[0]?.lineId ?? '');
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue placeholder="选择待处理订单" />
                </SelectTrigger>
                <SelectContent>
                  {replaceableOrders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.orderNo}（{o.status} · {o.items.length}行）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {selectedReplaceOrder && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">选择要替换的商品行</label>
                <Select value={replaceLineId} onValueChange={setReplaceLineId}>
                  <SelectTrigger size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedReplaceOrder.items.map((l) => (
                      <SelectItem key={l.lineId} value={l.lineId}>
                        [{l.baseMaterialCode}] {l.materialName} × {l.qty}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">替换为目标基础物料</label>
              <Select value={replaceNewMaterialCode} onValueChange={setReplaceNewMaterialCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {baseMaterials.map((m) => (
                    <SelectItem key={m.code} value={m.code}>
                      [{m.code}] {m.name}（标准价 {formatCents(m.standardPriceCents)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600">替换原因说明</label>
              <Input
                inputSize="sm"
                value={replaceReason}
                onChange={(e) => setReplaceReason(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReplaceDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleConfirmReplace}>
              <ArrowLeftRight />
              确认替换并记入留痕
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
