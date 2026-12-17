import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  FileCode2,
  PackageCheck,
  Plus,
  Printer,
  Scale,
  ScanBarcode,
  ShieldCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type BulkActionItem } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
  EmptyState,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatWeightGrams } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type { FulfillmentOrder, WaybillTemplate } from '@/types';
import {
  commitFulfillmentMetadataPatch,
  FULFILLMENT_STATUS_META,
  ThermalWaybillPreview,
  useFulfillmentDispatch,
  WAYBILL_SOURCE_LABELS,
} from './shared';

interface VerifyProgressState {
  scannedQtyByLine: Record<string, number>;
  scannedSnsByLine: Record<string, string[]>;
  verifiedBatchByLine: Record<string, string>;
}

export function WaybillVerifyPage() {
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const waybillTemplates = useOmsStore((s) => s.orders.waybillTemplates);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const snItems = useOmsStore((s) => s.inventory.snItems);
  const batches = useOmsStore((s) => s.inventory.batches);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const settings = useOmsStore((s) => s.ops.settings);
  const { runAction, runBatch, pushToast } = useFulfillmentDispatch();

  const [activeTab, setActiveTab] = useState<'PRINT_BATCH' | 'SCAN_VERIFY' | 'TEMPLATES'>(
    'SCAN_VERIFY',
  );

  // Tab1 打单与换物流状态
  const [printSubFilter, setPrintSubFilter] = useState<'ALL' | 'TO_PRINT' | 'SINGLE' | 'MULTI' | 'PRINTED'>('ALL');
  const [printSearch, setPrintSearch] = useState('');
  const [carrierModalRows, setCarrierModalRows] = useState<FulfillmentOrder[]>([]);
  const [targetCarrierCode, setTargetCarrierCode] = useState('SF');
  const [previewFo, setPreviewFo] = useState<FulfillmentOrder | null>(null);

  // Tab2 逐单扫码验货台状态
  const [waybillQuery, setWaybillQuery] = useState('');
  const [selectedFoId, setSelectedFoId] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [verifyState, setVerifyState] = useState<VerifyProgressState>({
    scannedQtyByLine: {},
    scannedSnsByLine: {},
    verifiedBatchByLine: {},
  });
  const [measuredWeightInput, setMeasuredWeightInput] = useState<string>('');
  const [weightOverrideConfirmed, setWeightOverrideConfirmed] = useState(false);

  // Tab3 模板预览与新增状态
  const [selectedTplId, setSelectedTplId] = useState<string>(waybillTemplates[0]?.id ?? '');
  const globalPrivacy = settings.maskCustomerName || settings.maskCustomerPhone;
  const [previewPrivacy, setPreviewPrivacy] = useState(globalPrivacy);
  useEffect(() => {
    setPreviewPrivacy(globalPrivacy);
  }, [globalPrivacy]);
  const [newTplOpen, setNewTplOpen] = useState(false);
  const [newTplForm, setNewTplForm] = useState({
    code: 'TPL-SF-100X180',
    name: '顺丰定制3C防震大联单',
    carrierCode: 'SF',
    sourceChannel: 'SF_DIRECT' as WaybillTemplate['sourceChannel'],
    paperSize: '100x180mm' as WaybillTemplate['paperSize'],
  });

  const orderMap = useMemo(() => new Map(salesOrders.map((o) => [o.id, o])), [salesOrders]);
  const materialMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const pwMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const carrierMap = useMemo(() => new Map(carriers.map((c) => [c.code, c])), [carriers]);

  // 大仓可打单/待验货队列
  const warehousePendingFos = useMemo(
    () =>
      fulfillments.filter(
        (f) =>
          f.fulfillmentNodeType === 'WAREHOUSE' &&
          ['CREATED', 'DISPATCHED_WMS', 'PICKING_PACKING', 'LABEL_PRINTED'].includes(f.status),
      ),
    [fulfillments],
  );

  // 自动选中优先已打单（LABEL_PRINTED）的履约单，例如 fo-07
  useEffect(() => {
    if (selectedFoId && warehousePendingFos.some((f) => f.id === selectedFoId)) return;
    const printed = warehousePendingFos.find((f) => f.status === 'LABEL_PRINTED');
    const first = printed ?? warehousePendingFos[0];
    if (first) setSelectedFoId(first.id);
  }, [warehousePendingFos, selectedFoId]);

  const currentFo = useMemo(
    () => fulfillments.find((f) => f.id === selectedFoId),
    [fulfillments, selectedFoId],
  );
  const currentOrder = currentFo ? orderMap.get(currentFo.orderId) : undefined;

  // 切换验货单时重置扫码进度与称重读数
  useEffect(() => {
    setVerifyState({
      scannedQtyByLine: {},
      scannedSnsByLine: {},
      verifiedBatchByLine: {},
    });
    setBarcodeInput('');
    setWeightOverrideConfirmed(false);
    setMeasuredWeightInput(String(currentFo?.estimatedWeightGrams ?? 540));
  }, [currentFo?.id]);

  // 当前验货单每行可用的候选SN与最早FEFO批次
  const lineCandidateResources = useMemo(() => {
    if (!currentFo) return new Map<string, { availableSns: string[]; earliestBatch?: string }>();
    const map = new Map<string, { availableSns: string[]; earliestBatch?: string }>();
    for (const item of currentFo.items) {
      const availableSns = snItems
        .filter(
          (s) =>
            s.physicalWarehouseId === currentFo.physicalWarehouseId &&
            s.baseMaterialCode === item.baseMaterialCode &&
            s.status === 'IN_STOCK',
        )
        .map((s) => s.snCode);

      const fefoBatches = batches
        .filter(
          (b) =>
            b.physicalWarehouseId === currentFo.physicalWarehouseId &&
            b.baseMaterialCode === item.baseMaterialCode &&
            b.qty - b.allocatedQty - b.detainedQty > 0,
        )
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

      map.set(item.lineId, {
        availableSns,
        earliestBatch: fefoBatches[0]?.batchNo,
      });
    }
    return map;
  }, [currentFo, snItems, batches]);

  // 扫码定位运单/发货单
  const handleLookupWaybill = () => {
    const q = waybillQuery.trim().toLowerCase();
    if (!q) return;
    const hit = warehousePendingFos.find(
      (f) =>
        (f.waybillNo && f.waybillNo.toLowerCase().includes(q)) ||
        f.fulfillmentNo.toLowerCase().includes(q) ||
        f.orderNo.toLowerCase().includes(q),
    );
    if (!hit) {
      pushToast({
        tone: 'warning',
        title: '未找到待验货发货单',
        description: `未在待出库队列匹配到「${waybillQuery.trim()}」`,
      });
      return;
    }
    setSelectedFoId(hit.id);
    pushToast({
      tone: 'info',
      title: '已加载扫码验货单',
      description: `${hit.fulfillmentNo}（运单 ${hit.waybillNo ?? '未打单'}）`,
    });
  };

  // 处理扫描商品条码 / SN唯一码 / 物料编码
  const handleScanCode = (overrideCode?: string) => {
    if (!currentFo) return;
    const code = (overrideCode ?? barcodeInput).trim();
    if (!code) return;

    // 1. 先检查是否为 SN 码
    const matchedSnObj = snItems.find((s) => s.snCode.toLowerCase() === code.toLowerCase());
    if (matchedSnObj) {
      const targetLine = currentFo.items.find(
        (it) =>
          it.baseMaterialCode === matchedSnObj.baseMaterialCode &&
          (verifyState.scannedQtyByLine[it.lineId] ?? 0) < it.qty,
      );
      if (!targetLine) {
        pushToast({
          tone: 'error',
          title: 'SN 校验失败',
          description: `SN ${matchedSnObj.snCode} 对应物料 ${matchedSnObj.baseMaterialCode} 不在当前待验清单或已扫满`,
        });
        return;
      }
      if (
        matchedSnObj.status !== 'IN_STOCK' ||
        matchedSnObj.physicalWarehouseId !== currentFo.physicalWarehouseId
      ) {
        pushToast({
          tone: 'error',
          title: 'SN 仓位/状态异常拦截',
          description: `SN ${matchedSnObj.snCode} 当前不在 ${currentFo.physicalWarehouseId} 可售在库态 (${matchedSnObj.status})`,
        });
        return;
      }
      const existingSns = verifyState.scannedSnsByLine[targetLine.lineId] ?? [];
      if (existingSns.includes(matchedSnObj.snCode)) {
        pushToast({
          tone: 'warning',
          title: '重复扫码拦截',
          description: `SN ${matchedSnObj.snCode} 已扫描登记，禁止重复扫描`,
        });
        return;
      }
      const resInfo = lineCandidateResources.get(targetLine.lineId);
      setVerifyState((prev) => ({
        scannedQtyByLine: {
          ...prev.scannedQtyByLine,
          [targetLine.lineId]: (prev.scannedQtyByLine[targetLine.lineId] ?? 0) + 1,
        },
        scannedSnsByLine: {
          ...prev.scannedSnsByLine,
          [targetLine.lineId]: [...existingSns, matchedSnObj.snCode],
        },
        verifiedBatchByLine: {
          ...prev.verifiedBatchByLine,
          ...(resInfo?.earliestBatch ? { [targetLine.lineId]: resInfo.earliestBatch } : {}),
        },
      }));
      setBarcodeInput('');
      pushToast({
        tone: 'success',
        title: 'SN唯一码核验通过',
        description: `${targetLine.baseMaterialCode} 已绑定 ${matchedSnObj.snCode}`,
      });
      return;
    }

    // 2. 检查商品条码或基础物料编码
    const targetLine = currentFo.items.find((it) => {
      const mat = materialMap.get(it.baseMaterialCode);
      const codeMatch =
        it.baseMaterialCode.toLowerCase() === code.toLowerCase() ||
        mat?.barcode.toLowerCase() === code.toLowerCase();
      return codeMatch && (verifyState.scannedQtyByLine[it.lineId] ?? 0) < it.qty;
    });

    if (!targetLine) {
      pushToast({
        tone: 'error',
        title: '条码不匹配报警！',
        description: `扫码「${code}」不属于本单应发商品（或该商品已扫满），请立即复核防错发！`,
      });
      return;
    }

    const mat = materialMap.get(targetLine.baseMaterialCode);
    if (mat?.snManaged) {
      pushToast({
        tone: 'warning',
        title: 'SN 强管控商品请扫描机身唯一码',
        description: `${targetLine.baseMaterialCode} 开启了 SN 管控，请点击右侧候选 SN 或扫描 SN-* 唯一码`,
      });
      return;
    }

    const resInfo = lineCandidateResources.get(targetLine.lineId);
    setVerifyState((prev) => ({
      ...prev,
      scannedQtyByLine: {
        ...prev.scannedQtyByLine,
        [targetLine.lineId]: (prev.scannedQtyByLine[targetLine.lineId] ?? 0) + 1,
      },
      verifiedBatchByLine: {
        ...prev.verifiedBatchByLine,
        ...(resInfo?.earliestBatch ? { [targetLine.lineId]: resInfo.earliestBatch } : {}),
      },
    }));
    setBarcodeInput('');
  };

  // 一键模拟全品扫码通过
  const handleAutoScanAll = () => {
    if (!currentFo) return;
    const nextQty: Record<string, number> = {};
    const nextSns: Record<string, string[]> = {};
    const nextBatch: Record<string, string> = {};

    for (const item of currentFo.items) {
      const mat = materialMap.get(item.baseMaterialCode);
      const resInfo = lineCandidateResources.get(item.lineId);
      nextQty[item.lineId] = item.qty;
      if (mat?.snManaged && resInfo) {
        nextSns[item.lineId] = resInfo.availableSns.slice(0, item.qty);
      }
      if (resInfo?.earliestBatch) {
        nextBatch[item.lineId] = resInfo.earliestBatch;
      }
    }
    setVerifyState({
      scannedQtyByLine: nextQty,
      scannedSnsByLine: nextSns,
      verifiedBatchByLine: nextBatch,
    });
    setMeasuredWeightInput(String((currentFo.estimatedWeightGrams ?? 540) + 12));
    setWeightOverrideConfirmed(false);
    pushToast({
      tone: 'success',
      title: '全品扫码与FEFO批次校验通过',
      description: `已自动绑定本仓有效 SN 唯一码与最早效期批次，请复核称重后一键出库`,
    });
  };

  // 称重偏差计算与报警判定（容差 ±15% 且 ≥ 120g）
  const estWeight = currentFo?.estimatedWeightGrams ?? 500;
  const measuredWeight = Math.max(0, Number(measuredWeightInput) || 0);
  const weightDiff = measuredWeight - estWeight;
  const weightTolerance = Math.max(120, Math.round(estWeight * 0.15));
  const isWeightAlarm = Math.abs(weightDiff) > weightTolerance;

  const allItemsVerified = useMemo(() => {
    if (!currentFo || currentFo.items.length === 0) return false;
    return currentFo.items.every(
      (item) => (verifyState.scannedQtyByLine[item.lineId] ?? 0) >= item.qty,
    );
  }, [currentFo, verifyState]);

  const handlePackAndShip = () => {
    if (!currentFo) return;
    if (!allItemsVerified) {
      pushToast({
        tone: 'error',
        title: '扫码验货尚未完成',
        description: '请完成全部应发商品的条码与 SN 唯一码扫描，再执行打包出库。',
      });
      return;
    }
    if (isWeightAlarm && !weightOverrideConfirmed) {
      pushToast({
        tone: 'error',
        title: '电子秤称重异常拦截！',
        description: `实测重量 ${measuredWeight}g 与系统预估 ${estWeight}g 偏差 ${weightDiff > 0 ? '+' : ''}${weightDiff}g（容差 ±${weightTolerance}g），疑似漏装或多装！`,
      });
      return;
    }

    const orderedSns = currentFo.items.flatMap(
      (item) => verifyState.scannedSnsByLine[item.lineId] ?? [],
    );
    const res = runAction(
      {
        type: 'FULFILLMENT_WMS_OUTBOUND',
        fulfillmentId: currentFo.id,
        waybillNo: currentFo.waybillNo,
        snCodes: orderedSns.length > 0 ? orderedSns : undefined,
        operator: '复核打包台',
      },
      { successTitle: '扫码验货打包出库成功（已绑定SN并生AR单）' },
    );
    if (res.ok) {
      setSelectedFoId('');
    }
  };

  // Tab1 批量换物流确认
  const handleConfirmBatchCarrier = () => {
    if (carrierModalRows.length === 0) return;
    const carrierObj = carrierMap.get(targetCarrierCode);
    const blockedOrders = carrierModalRows.filter((fo) => {
      const ord = orderMap.get(fo.orderId);
      return ord && carrierObj?.suspendedProvinces.includes(ord.receiverProvince);
    });
    if (blockedOrders.length > 0) {
      pushToast({
        tone: 'error',
        title: '停运黑名单拦截',
        description: `${carrierObj?.name} 对 ${orderMap.get(blockedOrders[0].orderId)?.receiverProvince} 停运，请改选顺丰或京东物流`,
      });
      return;
    }

    const out = commitFulfillmentMetadataPatch(
      (draft) => {
        for (const row of carrierModalRows) {
          const fo = draft.orders.fulfillments.find((f) => f.id === row.id);
          if (fo && fo.status !== 'SHIPPED') {
            fo.carrierCode = targetCarrierCode;
            fo.waybillNo = undefined;
            if (fo.status === 'LABEL_PRINTED') {
              fo.status = 'PICKING_PACKING';
            }
          }
        }
        return {
          ok: true,
          message: `已将 ${carrierModalRows.length} 张履约单承运商批量更换为 ${carrierObj?.name ?? targetCarrierCode}，请重新获取电子面单`,
          auditSummary: `批量更换 ${carrierModalRows.length} 张履约单承运商为 ${targetCarrierCode}`,
        };
      },
      '打单复核主管',
    );
    pushToast({
      tone: out.ok ? 'success' : 'error',
      title: out.ok ? '批量换物流成功' : '更换失败',
      description: out.message,
    });
    if (out.ok) setCarrierModalRows([]);
  };

  // Tab3 模板启停 / 设默认 / 新增
  const handleToggleTpl = (tpl: WaybillTemplate, enabled: boolean) => {
    commitFulfillmentMetadataPatch((draft) => {
      const t = draft.orders.waybillTemplates.find((x) => x.id === tpl.id);
      if (!t) return { ok: false, message: '未找到模板' };
      t.status = enabled ? 'ACTIVE' : 'DISABLED';
      return { ok: true, message: `已${enabled ? '启用' : '停用'}面单模板 ${t.name}` };
    }, '打单管理员');
  };

  const handleSetDefaultTpl = (tpl: WaybillTemplate) => {
    const res = commitFulfillmentMetadataPatch((draft) => {
      for (const t of draft.orders.waybillTemplates) {
        if (t.carrierCode === tpl.carrierCode) {
          t.isDefault = t.id === tpl.id;
        }
      }
      return {
        ok: true,
        message: `已将 ${tpl.name} 设为 ${tpl.carrierCode} 默认热敏面单模板`,
      };
    }, '打单管理员');
    pushToast({ tone: 'success', title: '默认模板已更新', description: res.message });
  };

  const handleCreateTemplate = () => {
    if (!newTplForm.code.trim() || !newTplForm.name.trim()) return;
    const res = commitFulfillmentMetadataPatch((draft) => {
      const id = `WBT-${Date.now().toString().slice(-5)}`;
      draft.orders.waybillTemplates.unshift({
        id,
        code: newTplForm.code.trim(),
        name: newTplForm.name.trim(),
        carrierCode: newTplForm.carrierCode,
        sourceChannel: newTplForm.sourceChannel,
        paperSize: newTplForm.paperSize,
        isDefault: false,
        status: 'ACTIVE',
      });
      return {
        ok: true,
        message: `已新增热敏面单模板 ${newTplForm.name.trim()}`,
        auditSummary: `新增电子面单模板 ${newTplForm.code.trim()}`,
      };
    }, '打单管理员');
    if (res.ok) {
      pushToast({ tone: 'success', title: '模板已创建', description: res.message });
      setNewTplOpen(false);
    }
  };

  // Tab1 列表数据过滤
  const printFilteredFos = useMemo(() => {
    const q = printSearch.trim().toLowerCase();
    return warehousePendingFos.filter((f) => {
      const totalQty = f.items.reduce((s, i) => s + i.qty, 0);
      if (printSubFilter === 'TO_PRINT' && f.status === 'LABEL_PRINTED') return false;
      if (printSubFilter === 'PRINTED' && f.status !== 'LABEL_PRINTED') return false;
      if (printSubFilter === 'SINGLE' && !(f.items.length === 1 && totalQty === 1)) return false;
      if (printSubFilter === 'MULTI' && f.items.length === 1 && totalQty === 1) return false;
      if (q) {
        const hay = `${f.fulfillmentNo} ${f.orderNo} ${f.waybillNo ?? ''} ${f.carrierCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [warehousePendingFos, printSubFilter, printSearch]);

  const printBulkActions = useMemo<BulkActionItem<FulfillmentOrder>[]>(
    () => [
      {
        key: 'batch-print',
        label: '批量获取电子面单并打单',
        icon: <Printer className="size-3.5" />,
        variant: 'primary',
        onClick: (rows, clear) => {
          runBatch(
            rows.map((r) => ({
              label: r.fulfillmentNo,
              action: { type: 'FULFILLMENT_PRINT_WAYBILL', fulfillmentId: r.id, operator: '打单工作台' },
            })),
            '批量获取电子面单',
          );
          clear();
        },
      },
      {
        key: 'batch-carrier',
        label: '批量换物流',
        icon: <ArrowRightLeft className="size-3.5" />,
        onClick: (rows) => {
          setCarrierModalRows(rows);
          setTargetCarrierCode('SF');
        },
      },
    ],
    [runBatch],
  );

  const printColumns = useMemo<ColumnDef<FulfillmentOrder>[]>(
    () => [
      {
        id: 'fulfillmentNo',
        accessorKey: 'fulfillmentNo',
        header: '发货单号 / 原订单',
        size: 185,
        meta: { mono: true, headerLabel: '发货单号' },
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <DocLink
              docNo={row.original.fulfillmentNo}
              docType="FULFILLMENT"
              docId={row.original.id}
            />
            <div>
              <DocLink
                docNo={row.original.orderNo}
                docType="SALES_ORDER"
                docId={row.original.orderId}
                size="xs"
              />
            </div>
          </div>
        ),
      },
      {
        id: 'warehouse',
        header: '发货实体仓',
        size: 162,
        meta: { headerLabel: '发货仓' },
        cell: ({ row }) => (
          <span className="text-xs font-medium text-slate-700">
            {pwMap.get(row.original.physicalWarehouseId)?.name ?? row.original.physicalWarehouseId}
          </span>
        ),
      },
      {
        id: 'carrierCode',
        accessorKey: 'carrierCode',
        header: '承运商与面单号',
        size: 176,
        meta: { mono: true, headerLabel: '承运商与面单号' },
        cell: ({ row }) => (
          <div className="space-y-0.5 text-xs">
            <div className="font-medium text-slate-800">
              {carrierMap.get(row.original.carrierCode)?.name ?? row.original.carrierCode}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-[#1664FF]">
              {row.original.waybillNo ?? '尚未获取面单'}
            </div>
          </div>
        ),
      },
      {
        id: 'packSpec',
        header: '单多品 / 预估重量',
        size: 155,
        meta: { numeric: true, headerLabel: '件数重量' },
        cell: ({ row }) => {
          const total = row.original.items.reduce((s, i) => s + i.qty, 0);
          const isSingle = row.original.items.length === 1 && total === 1;
          return (
            <div className="flex flex-col items-end gap-0.5 text-xs tabular-nums">
              <StatusPill tone={isSingle ? 'info' : 'special'} size="sm">
                {isSingle ? '单品单件' : `多品共 ${total} 件`}
              </StatusPill>
              <span className="text-[11px] text-slate-400">
                {formatWeightGrams(row.original.estimatedWeightGrams ?? 0)}
              </span>
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '打单状态',
        size: 132,
        meta: { headerLabel: '打单状态' },
        cell: ({ row }) => {
          const m = FULFILLMENT_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot>
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 215,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const f = row.original;
          return (
            <TableActions
              maxVisible={2}
              items={[
                {
                  key: 'print',
                  label: '取号打单',
                  tone: 'primary',
                  hidden: f.status === 'LABEL_PRINTED',
                  onClick: () =>
                    runAction(
                      { type: 'FULFILLMENT_PRINT_WAYBILL', fulfillmentId: f.id, operator: '打单员' },
                      { successTitle: '电子面单获取成功' },
                    ),
                },
                {
                  key: 'preview',
                  label: '面单预览',
                  hidden: f.status !== 'LABEL_PRINTED',
                  onClick: () => setPreviewFo(f),
                },
                {
                  key: 'verify',
                  label: '去验货',
                  onClick: () => {
                    setSelectedFoId(f.id);
                    setActiveTab('SCAN_VERIFY');
                  },
                },
              ]}
            />
          );
        },
      },
    ],
    [pwMap, carrierMap, runAction],
  );

  const activeTemplate =
    waybillTemplates.find((t) => t.id === selectedTplId) ?? waybillTemplates[0];
  const samplePreviewFo =
    fulfillments.find((f) => f.carrierCode === activeTemplate?.carrierCode) ?? fulfillments[0];
  const samplePreviewOrder = samplePreviewFo ? orderMap.get(samplePreviewFo.orderId) : undefined;

  return (
    <div className="space-y-4">
      <PageHeader title="电子面单打单与扫码校验台" />

      {/* 3 Tab */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'PRINT_BATCH' | 'SCAN_VERIFY' | 'TEMPLATES')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="PRINT_BATCH" badge={warehousePendingFos.length} icon={<Printer />}>
            打单与批量换物流
          </TabsTrigger>
          <TabsTrigger
            value="SCAN_VERIFY"
            badge={warehousePendingFos.filter((f) => f.status === 'LABEL_PRINTED').length}
            badgeTone="special"
            icon={<ScanBarcode />}
          >
            逐单扫码验货台
          </TabsTrigger>
          <TabsTrigger value="TEMPLATES" badge={waybillTemplates.length} icon={<FileCode2 />}>
            面单来源与热敏模板预览
          </TabsTrigger>
        </TabsList>

        {/* Tab1: 打单与批量换物流 */}
        <TabsContent value="PRINT_BATCH" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: `全部待发 (${warehousePendingFos.length})` },
                {
                  key: 'TO_PRINT',
                  label: `待打单 (${warehousePendingFos.filter((f) => f.status !== 'LABEL_PRINTED').length})`,
                },
                {
                  key: 'SINGLE',
                  label: `单品单件 (${warehousePendingFos.filter((f) => f.items.length === 1 && f.items[0].qty === 1).length})`,
                },
                {
                  key: 'MULTI',
                  label: `多品组合 (${warehousePendingFos.filter((f) => !(f.items.length === 1 && f.items[0].qty === 1)).length})`,
                },
                {
                  key: 'PRINTED',
                  label: `已打单 (${warehousePendingFos.filter((f) => f.status === 'LABEL_PRINTED').length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setPrintSubFilter(chip.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  printSubFilter === chip.key
                    ? 'bg-[#1664FF] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <ProTable
            tableId="fulfillment-waybill-print"
            data={printFilteredFos}
            columns={printColumns}
            getRowId={(f) => f.id}
            searchPlaceholder="搜索发货单号、订单号、运单号或承运商..."
            searchValue={printSearch}
            onSearchChange={setPrintSearch}
            enableRowSelection
            bulkActions={printBulkActions}
            pinnedLeft={['fulfillmentNo']}
            pinnedRight={['actions']}
            csvFileName="qiangsheng_waybill_print"
          />
        </TabsContent>

        {/* Tab2: 逐单扫码验货台 */}
        <TabsContent value="SCAN_VERIFY" className="space-y-4">
          {/* 顶部运单扫码条 */}
          <Card padding="sm">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
                <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#1664FF]">
                  <ScanBarcode className="size-4" />
                </span>
                <span>Step 1 · 扫描运单号 / 发货单号</span>
              </div>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={waybillQuery}
                  onChange={(e) => setWaybillQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLookupWaybill();
                  }}
                  placeholder="扫描电子面单号（如 JDL9910203040）或 FO-* 单号回车加载..."
                  className="font-mono tabular-nums"
                />
                <Button variant="primary" size="sm" onClick={handleLookupWaybill}>
                  加载验货单
                </Button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧待验货单列表 */}
            <div className="lg:col-span-4">
              <Card>
                <CardHeader
                  bordered
                  title={`待验货打包队列 (${warehousePendingFos.length})`}
                  description="优先展示已打单 (LABEL_PRINTED) 单据"
                />
                <CardContent className="p-2.5 space-y-2 max-h-[540px] overflow-y-auto">
                  {warehousePendingFos.length === 0 ? (
                    <EmptyState
                      compact
                      title="待验货队列为空"
                      description="所有大仓发货单均已出库，可通过顶栏模拟器生成新单"
                    />
                  ) : (
                    warehousePendingFos.map((fo) => {
                      const active = fo.id === selectedFoId;
                      const st = FULFILLMENT_STATUS_META[fo.status];
                      return (
                        <button
                          key={fo.id}
                          type="button"
                          onClick={() => setSelectedFoId(fo.id)}
                          className={`w-full rounded-lg border p-3 text-left transition-all ${
                            active
                              ? 'border-[#1664FF] bg-[#EEF4FF] ring-2 ring-[#1664FF]/25'
                              : 'border-slate-200/80 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {fo.fulfillmentNo}
                            </span>
                            <StatusPill tone={st.tone} dot size="sm">
                              {st.label}
                            </StatusPill>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">
                              {fo.waybillNo ?? '未打单（出库自动取号）'}
                            </span>
                            <span className="tabular-nums">
                              {formatWeightGrams(fo.estimatedWeightGrams ?? 0)}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600 truncate">
                            {fo.items.map((i) => `${i.baseMaterialCode}×${i.qty}`).join('、')}
                          </div>
                        </button>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>

            {/* 右侧扫码验货与称重打包台 */}
            <div className="lg:col-span-8 space-y-4">
              {!currentFo ? (
                <Card padding="lg">
                  <EmptyState title="暂无待验货大仓发货单" description="请先从左侧选择单据或通过模拟器下单" />
                </Card>
              ) : (
                <Card>
                  <CardHeader
                    bordered
                    title={
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums">{currentFo.fulfillmentNo}</span>
                        <StatusPill tone={FULFILLMENT_STATUS_META[currentFo.status].tone} dot>
                          {FULFILLMENT_STATUS_META[currentFo.status].label}
                        </StatusPill>
                      </div>
                    }
                    description={`${pwMap.get(currentFo.physicalWarehouseId)?.name ?? currentFo.physicalWarehouseId} · ${carrierMap.get(currentFo.carrierCode)?.name ?? currentFo.carrierCode} · 运单 ${currentFo.waybillNo ?? '打包自动取号'}`}
                    extra={
                      <Button size="xs" variant="secondary" onClick={handleAutoScanAll}>
                        <ShieldCheck />
                        一键模拟全品扫码通过
                      </Button>
                    }
                  />
                  <CardContent className="pt-4 space-y-4">
                    {/* 商品/SN 扫码枪录入 */}
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] p-3">
                      <span className="text-xs font-semibold text-[#1D2129] shrink-0">
                        Step 2 · 扫描商品条码 / SN唯一码：
                      </span>
                      <Input
                        inputSize="sm"
                        value={barcodeInput}
                        onChange={(e) => setBarcodeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleScanCode();
                        }}
                        placeholder="扫描69条码、物料码或机身SN-*码按回车核验..."
                        className="flex-1 min-w-[220px] font-mono bg-white"
                      />
                      <Button size="sm" variant="primary" onClick={() => handleScanCode()}>
                        扫码校验
                      </Button>
                    </div>

                    {/* 应发商品逐行核验进度 */}
                    <div className="space-y-2.5">
                      {currentFo.items.map((item) => {
                        const mat = materialMap.get(item.baseMaterialCode);
                        const scannedQty = verifyState.scannedQtyByLine[item.lineId] ?? 0;
                        const scannedSns = verifyState.scannedSnsByLine[item.lineId] ?? [];
                        const verifiedBatch = verifyState.verifiedBatchByLine[item.lineId];
                        const resInfo = lineCandidateResources.get(item.lineId);
                        const done = scannedQty >= item.qty;

                        return (
                          <div
                            key={item.lineId}
                            className={`rounded-xl border p-3.5 transition-colors ${
                              done
                                ? 'border-emerald-200 bg-emerald-50/40'
                                : 'border-slate-200/80 bg-white'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-xs font-semibold text-slate-900">
                                    {item.baseMaterialCode}
                                  </span>
                                  <span className="text-xs text-slate-600">{item.materialName}</span>
                                  {mat?.snManaged && (
                                    <StatusPill tone="special" size="sm">
                                      SN唯一码必扫
                                    </StatusPill>
                                  )}
                                  {mat?.batchManaged && (
                                    <StatusPill tone="warning" size="sm">
                                      FEFO最早效期
                                    </StatusPill>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono">
                                  <span>条码: {mat?.barcode ?? '-'}</span>
                                  {resInfo?.earliestBatch && (
                                    <span>
                                      推荐FEFO批次:{' '}
                                      <strong className="text-[#1664FF]">
                                        {verifiedBatch ?? resInfo.earliestBatch}
                                      </strong>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`font-mono text-sm font-bold tabular-nums ${
                                    done ? 'text-emerald-700' : 'text-amber-600'
                                  }`}
                                >
                                  {scannedQty} / {item.qty}
                                </span>
                                {done && <CheckCircle2 className="size-4 text-emerald-600" />}
                              </div>
                            </div>

                            {/* 快捷点击模拟扫码按钮（SN管控显示本仓实时可用SN，非SN显示一键扫条码） */}
                            {!done && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                                <span className="text-[11px] text-slate-400">快捷模拟扫码：</span>
                                {mat?.snManaged ? (
                                  (resInfo?.availableSns ?? []).slice(0, 4).map((sn) => {
                                    const used = scannedSns.includes(sn);
                                    return (
                                      <button
                                        key={sn}
                                        type="button"
                                        disabled={used}
                                        onClick={() => handleScanCode(sn)}
                                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                                          used
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-600 opacity-60'
                                            : 'border-[#BFD5FF] bg-white text-[#1664FF] hover:bg-[#1664FF] hover:text-white'
                                        }`}
                                      >
                                        <ScanBarcode className="size-3" />
                                        {sn}
                                      </button>
                                    );
                                  })
                                ) : (
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    onClick={() => handleScanCode(mat?.barcode ?? item.baseMaterialCode)}
                                  >
                                    <ScanBarcode />
                                    扫描条码 {mat?.barcode ?? item.baseMaterialCode}
                                  </Button>
                                )}
                              </div>
                            )}

                            {scannedSns.length > 0 && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-700">
                                <span>已绑定出库SN：</span>
                                {scannedSns.map((sn) => (
                                  <span
                                    key={sn}
                                    className="rounded bg-emerald-100/80 px-1.5 py-0.5 font-mono font-medium tabular-nums"
                                  >
                                    {sn}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Step 3: 电子秤称重校验与异常报警模拟 */}
                    <div
                      className={`rounded-xl border p-4 space-y-3 ${
                        isWeightAlarm
                          ? 'border-rose-300 bg-rose-50/75'
                          : 'border-slate-200/80 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                          <Scale
                            className={`size-4 ${isWeightAlarm ? 'text-rose-600' : 'text-[#1664FF]'}`}
                          />
                          <span>Step 3 · 电子秤复核称重与异常报警拦截</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => {
                              setMeasuredWeightInput(String(estWeight + 15));
                              setWeightOverrideConfirmed(false);
                            }}
                          >
                            模拟正常称重
                          </Button>
                          <Button
                            size="xs"
                            variant="danger"
                            onClick={() => {
                              setMeasuredWeightInput(String(estWeight + weightTolerance + 240));
                              setWeightOverrideConfirmed(false);
                            }}
                          >
                            模拟超重异常报警
                          </Button>
                          <Button
                            size="xs"
                            variant="secondary"
                            className="border-rose-200 text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              setMeasuredWeightInput(
                                String(Math.max(40, estWeight - weightTolerance - 160)),
                              );
                              setWeightOverrideConfirmed(false);
                            }}
                          >
                            模拟少件失重报警
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                        <div className="rounded-lg bg-white border border-slate-200/80 px-3 py-2">
                          <div className="text-[11px] text-slate-400">系统预估毛重（含包材）</div>
                          <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-800">
                            {estWeight} g{' '}
                            <span className="text-[11px] font-normal text-slate-400">
                              ({formatWeightGrams(estWeight)})
                            </span>
                          </div>
                        </div>

                        <div className="rounded-lg bg-white border border-slate-200/80 px-3 py-2">
                          <div className="text-[11px] text-slate-400">电子秤实测重量 (g)</div>
                          <Input
                            type="number"
                            inputSize="sm"
                            value={measuredWeightInput}
                            error={isWeightAlarm}
                            onChange={(e) => {
                              setMeasuredWeightInput(e.target.value);
                              setWeightOverrideConfirmed(false);
                            }}
                            className="mt-0.5 font-mono font-semibold tabular-nums"
                          />
                        </div>

                        <div className="rounded-lg bg-white border border-slate-200/80 px-3 py-2">
                          <div className="text-[11px] text-slate-400">
                            偏差值（容差 ±{weightTolerance}g）
                          </div>
                          <div
                            className={`mt-1 font-mono text-base font-bold tabular-nums ${
                              isWeightAlarm ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          >
                            {weightDiff > 0 ? `+${weightDiff}` : weightDiff} g
                          </div>
                        </div>
                      </div>

                      {isWeightAlarm && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs text-rose-800">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="size-4 shrink-0 text-rose-600" />
                            <span>
                              <strong>称重异常报警！</strong>
                              {weightDiff > 0
                                ? '实测重量显著超重，疑似多装赠品或错放高值主机！'
                                : '实测重量显著偏轻，疑似漏装配件或空箱！'}
                            </span>
                          </div>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setWeightOverrideConfirmed(true)}
                          >
                            {weightOverrideConfirmed ? '主管已授权放行' : '开箱复核无误·主管放行'}
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* 一键打包出库按钮 */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-slate-500">
                        {currentOrder && (
                          <span>
                            收件人：{currentOrder.receiverProvince} {currentOrder.receiverCity} ·{' '}
                            <DocLink
                              docNo={currentOrder.orderNo}
                              docType="SALES_ORDER"
                              docId={currentOrder.id}
                              size="xs"
                            />
                          </span>
                        )}
                      </div>
                      <Button
                        variant="primary"
                        size="md"
                        disabled={!allItemsVerified || (isWeightAlarm && !weightOverrideConfirmed)}
                        onClick={handlePackAndShip}
                      >
                        <PackageCheck className="size-4" />
                        校验通过 · 一键打包称重出库
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>

        {/* Tab3: 电子面单来源与仿真热敏面单模板实时排版预览 */}
        <TabsContent value="TEMPLATES">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧面单模板台账 */}
            <div className="lg:col-span-7">
              <Card>
                <CardHeader
                  bordered
                  title={`电子面单来源与模板配置 (${waybillTemplates.length})`}
                  description="点击任意模板在右侧实时渲染热敏面单排版效果"
                  extra={
                    <Button size="xs" variant="primary" onClick={() => setNewTplOpen(true)}>
                      <Plus />
                      新增模板
                    </Button>
                  }
                />
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                        <th className="px-3.5 py-2.5">模板编码 / 名称</th>
                        <th className="px-3.5 py-2.5">电子面单来源</th>
                        <th className="px-3.5 py-2.5">承运商 / 尺寸</th>
                        <th className="px-3.5 py-2.5 text-center">启用</th>
                        <th className="px-3.5 py-2.5 text-left">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {waybillTemplates.map((tpl) => {
                        const selected = tpl.id === activeTemplate?.id;
                        return (
                          <tr
                            key={tpl.id}
                            onClick={() => setSelectedTplId(tpl.id)}
                            className={`cursor-pointer transition-colors ${
                              selected ? 'bg-[#EEF4FF]' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="px-3.5 py-3">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium text-slate-900">{tpl.name}</span>
                                {tpl.isDefault && (
                                  <StatusPill tone="success" size="sm">
                                    默认
                                  </StatusPill>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-slate-400">{tpl.code}</div>
                            </td>
                            <td className="px-3.5 py-3">
                              <StatusPill tone="info" size="sm">
                                {WAYBILL_SOURCE_LABELS[tpl.sourceChannel]}
                              </StatusPill>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="font-medium text-slate-700">{tpl.carrierCode}</div>
                              <div className="font-mono text-[11px] tabular-nums text-slate-400">
                                {tpl.paperSize}
                              </div>
                            </td>
                            <td
                              className="px-3.5 py-3 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Switch
                                checked={tpl.status === 'ACTIVE'}
                                onCheckedChange={(c) => handleToggleTpl(tpl, c)}
                              />
                            </td>
                            <td
                              className="px-3.5 py-3 text-left"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!tpl.isDefault && (
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  onClick={() => handleSetDefaultTpl(tpl)}
                                >
                                  设为默认
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </div>

            {/* 右侧仿真热敏面单实时排版预览 */}
            <div className="lg:col-span-5">
              <Card>
                <CardHeader
                  bordered
                  title="仿真热敏面单实时排版预览"
                  description={
                    activeTemplate
                      ? `${activeTemplate.name} (${activeTemplate.paperSize})`
                      : '请选择左侧模板'
                  }
                  extra={
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <span>隐私脱敏</span>
                      <Switch checked={previewPrivacy} onCheckedChange={setPreviewPrivacy} />
                    </label>
                  }
                />
                <CardContent className="pt-4 pb-5 bg-slate-50/70">
                  <ThermalWaybillPreview
                    template={activeTemplate}
                    fulfillment={samplePreviewFo}
                    order={samplePreviewOrder}
                    warehouseName={
                      samplePreviewFo
                        ? pwMap.get(samplePreviewFo.physicalWarehouseId)?.name
                        : undefined
                    }
                    carrierName={
                      activeTemplate
                        ? carrierMap.get(activeTemplate.carrierCode)?.name
                        : undefined
                    }
                    privacyMode={previewPrivacy || globalPrivacy}
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* 批量换物流弹窗 */}
      <Dialog
        open={carrierModalRows.length > 0}
        onOpenChange={(o) => !o && setCarrierModalRows([])}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>批量更换承运商 ({carrierModalRows.length} 单)</DialogTitle>
            <DialogDescription>
              换物流时将自动校验停运黑名单省份（如中通对西藏自治区停运），已打印的旧面单号将清空重取。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">目标承运商</label>
              <Select value={targetCarrierCode} onValueChange={setTargetCarrierCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carriers
                    .filter((c) => c.serviceType === 'EXPRESS')
                    .map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name}
                        {c.suspendedProvinces.length > 0
                          ? `（停运: ${c.suspendedProvinces.join(',')}）`
                          : ''}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCarrierModalRows([])}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmBatchCarrier}>
              确认更换物流
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tab1 单据面单预览弹窗 */}
      <Dialog open={Boolean(previewFo)} onOpenChange={(o) => !o && setPreviewFo(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>面单排版预览 · {previewFo?.fulfillmentNo}</DialogTitle>
            <DialogDescription>运单号：{previewFo?.waybillNo ?? '-'}</DialogDescription>
          </DialogHeader>
          <DialogBody className="bg-slate-50/70">
            {previewFo && (
              <ThermalWaybillPreview
                template={
                  waybillTemplates.find(
                    (t) => t.carrierCode === previewFo.carrierCode && t.isDefault,
                  ) ?? waybillTemplates[0]
                }
                fulfillment={previewFo}
                order={orderMap.get(previewFo.orderId)}
                warehouseName={pwMap.get(previewFo.physicalWarehouseId)?.name}
                carrierName={carrierMap.get(previewFo.carrierCode)?.name}
                privacyMode={globalPrivacy}
              />
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPreviewFo(null)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增面单模板弹窗 */}
      <Dialog open={newTplOpen} onOpenChange={setNewTplOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>新增电子面单模板</DialogTitle>
            <DialogDescription>支持菜鸟、京东无界、顺丰直连与抖音隐私加密面单。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">模板编码</label>
              <Input
                value={newTplForm.code}
                onChange={(e) => setNewTplForm((p) => ({ ...p, code: e.target.value }))}
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">模板名称</label>
              <Input
                value={newTplForm.name}
                onChange={(e) => setNewTplForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">承运商</label>
                <Select
                  value={newTplForm.carrierCode}
                  onValueChange={(v) => setNewTplForm((p) => ({ ...p, carrierCode: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {carriers
                      .filter((c) => c.serviceType === 'EXPRESS')
                      .map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">面单尺寸</label>
                <Select
                  value={newTplForm.paperSize}
                  onValueChange={(v) =>
                    setNewTplForm((p) => ({ ...p, paperSize: v as WaybillTemplate['paperSize'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="76x130mm">76x130mm 一联单</SelectItem>
                    <SelectItem value="100x180mm">100x180mm 大联单</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">面单渠道来源</label>
              <Select
                value={newTplForm.sourceChannel}
                onValueChange={(v) =>
                  setNewTplForm((p) => ({
                    ...p,
                    sourceChannel: v as WaybillTemplate['sourceChannel'],
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(WAYBILL_SOURCE_LABELS).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setNewTplOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateTemplate}>
              保存模板
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
