import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  Plus,
  Store,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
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
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type { StoreReturnOrder } from '@/types';
import {
  commitFulfillmentMetadataPatch,
  STORE_RETURN_STATUS_META,
  STORE_RETURN_TYPE_META,
  useFulfillmentDispatch,
} from './shared';

interface ReceiveLineInput {
  baseMaterialCode: string;
  qty: number;
  goodQty: number;
  defectiveQty: number;
}

export function StoreReturnsPage() {
  const storeReturnOrders = useOmsStore((s) => s.orders.storeReturnOrders);
  const storeOutlets = useOmsStore((s) => s.master.storeOutlets);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const { runAction, pushToast } = useFulfillmentDispatch();

  const [activeTab, setActiveTab] = useState<'CUSTOMER_RETURN' | 'STOCKTAKE_AND_CENTRAL'>(
    'CUSTOMER_RETURN',
  );
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  // 门店退货扫码确认收货弹窗（支持录入正/次品数，联动店仓正/次品库存守恒）
  const [receiveTarget, setReceiveTarget] = useState<StoreReturnOrder | null>(null);
  const [receiveLines, setReceiveLines] = useState<ReceiveLineInput[]>([]);

  // 新建门店逆向单弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newDocType, setNewDocType] = useState<StoreReturnOrder['docType']>('STORE_CUSTOMER_RETURN');
  const [newStoreWhId, setNewStoreWhId] = useState('WH-ST-SH');
  const [newRelatedOrderNo, setNewRelatedOrderNo] = useState('');
  const [newMaterialCode, setNewMaterialCode] = useState('QS-GAN-140W');
  const [newQty, setNewQty] = useState(1);

  const outletByWhMap = useMemo(
    () => new Map(storeOutlets.map((s) => [s.physicalWarehouseId, s])),
    [storeOutlets],
  );
  const pwMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w])),
    [physicalWarehouses],
  );
  const matMap = useMemo(
    () => new Map(baseMaterials.map((m) => [m.code, m])),
    [baseMaterials],
  );
  const orderByNoMap = useMemo(
    () => new Map(salesOrders.map((o) => [o.orderNo, o])),
    [salesOrders],
  );

  const customerReturns = useMemo(
    () => storeReturnOrders.filter((r) => r.docType === 'STORE_CUSTOMER_RETURN'),
    [storeReturnOrders],
  );
  const stocktakeAndCentral = useMemo(
    () =>
      storeReturnOrders.filter(
        (r) => r.docType === 'STORE_STOCKTAKE' || r.docType === 'STORE_RETURN_TO_CENTRAL',
      ),
    [storeReturnOrders],
  );

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'storeWarehouseId',
        label: '所属体验店',
        type: 'select',
        options: storeOutlets.map((st) => ({
          label: st.name,
          value: st.physicalWarehouseId,
        })),
      },
      {
        key: 'status',
        label: '单据状态',
        type: 'select',
        options: Object.entries(STORE_RETURN_STATUS_META).map(([value, m]) => ({
          label: m.label,
          value,
        })),
      },
    ],
    [storeOutlets],
  );

  const currentTabData = activeTab === 'CUSTOMER_RETURN' ? customerReturns : stocktakeAndCentral;

  const filteredData = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const wh = filterValues.storeWarehouseId as string | undefined;
    const st = filterValues.status as string | undefined;
    return currentTabData.filter((r) => {
      if (wh && r.storeWarehouseId !== wh) return false;
      if (st && r.status !== st) return false;
      if (q) {
        const hay = [
          r.docNo,
          r.relatedOrderNo ?? '',
          r.operator,
          ...r.lines.map((l) => `${l.baseMaterialCode} ${matMap.get(l.baseMaterialCode)?.name ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [currentTabData, searchValue, filterValues, matMap]);

  // 打开扫码确认收货弹窗
  const openReceiveModal = (row: StoreReturnOrder) => {
    setReceiveTarget(row);
    setReceiveLines(
      row.lines.map((l) => ({
        baseMaterialCode: l.baseMaterialCode,
        qty: l.qty,
        goodQty: l.goodQty ?? l.qty,
        defectiveQty: l.defectiveQty ?? 0,
      })),
    );
  };

  // 执行门店退货扫码收货（保证店仓正品+残次品严格守恒）
  const handleConfirmCustomerReceive = () => {
    if (!receiveTarget) return;
    const totalEntered = receiveLines.reduce((s, l) => s + l.goodQty + l.defectiveQty, 0);
    if (totalEntered <= 0) {
      pushToast({
        tone: 'error',
        title: '收货数量须大于 0',
        description: '请至少录入 1 件良品或残次品收货数。',
      });
      return;
    }

    // 将精准的 goodQty 与 defectiveQty 写入门店客退单，交由 STORE_RETURN_CONFIRM 一次原子分别入正品仓与残次仓
    const patchRes = commitFulfillmentMetadataPatch((draft) => {
      const target = draft.orders.storeReturnOrders.find((r) => r.id === receiveTarget.id);
      if (!target) return { ok: false, message: '未找到门店退货单' };
      target.lines = receiveLines.map((l) => ({
        baseMaterialCode: l.baseMaterialCode,
        qty: l.goodQty + l.defectiveQty,
        goodQty: l.goodQty,
        defectiveQty: l.defectiveQty,
      }));
      return { ok: true, message: '已记录收货正次品数' };
    }, '门店店长');
    if (!patchRes.ok) {
      pushToast({ tone: 'error', title: '保存收货明细失败', description: patchRes.message });
      return;
    }

    const confirmRes = runAction(
      {
        type: 'STORE_RETURN_CONFIRM',
        storeReturnId: receiveTarget.id,
        operator: outletByWhMap.get(receiveTarget.storeWarehouseId)?.managerName ?? '门店店长',
      },
      { silent: true },
    );
    if (!confirmRes.ok) {
      pushToast({ tone: 'error', title: '收货确认失败', description: confirmRes.message });
      return;
    }

    const defectNotes = receiveLines
      .filter((line) => line.defectiveQty > 0)
      .map((line) => `${line.baseMaterialCode} 次品 ${line.defectiveQty} 件直入残次仓`);

    const totalGood = receiveLines.reduce((s, l) => s + l.goodQty, 0);
    const totalDef = receiveLines.reduce((s, l) => s + l.defectiveQty, 0);
    pushToast({
      tone: 'success',
      title: '门店退货扫码收货完成',
      description: `${receiveTarget.docNo} 已回增店仓正品 ${totalGood} 件${
        totalDef > 0 ? `、残次品 ${totalDef} 件（${defectNotes.join('；')}）` : ''
      }，六口径库存守恒。`,
    });
    setReceiveTarget(null);
  };

  // 执行门店盘点确认入账 / 门店退仓返中心仓
  const handleConfirmStocktakeOrReturn = (row: StoreReturnOrder) => {
    const outlet = outletByWhMap.get(row.storeWarehouseId);
    const operator = outlet?.managerName ?? '门店店长';

    if (row.docType === 'STORE_STOCKTAKE') {
      const storeGoodLw = logicalWarehouses.find(
        (lw) =>
          lw.physicalWarehouseId === row.storeWarehouseId &&
          lw.logicalType === 'GOOD_SUPPLY' &&
          lw.status === 'ACTIVE',
      );
      if (storeGoodLw) {
        for (const line of row.lines) {
          const adjRes = runAction(
            {
              type: 'INVENTORY_STOCKTAKE_ADJUST',
              logicalWarehouseId: storeGoodLw.id,
              baseMaterialCode: line.baseMaterialCode,
              countedQty: line.qty,
              reason: `门店POS盘点单 ${row.docNo} 确认入账`,
              operator,
            },
            { silent: true },
          );
          if (!adjRes.ok) {
            pushToast({ tone: 'error', title: '门店盘点入账拦截', description: adjRes.message });
            return;
          }
        }
      }
      runAction(
        { type: 'STORE_RETURN_CONFIRM', storeReturnId: row.id, operator },
        { successTitle: '门店POS盘点已确认并同步账面库存' },
      );
      return;
    }

    // 门店退仓入中心大仓（引擎执行 TRANSFER_OUT + TRANSFER_IN）
    runAction(
      { type: 'STORE_RETURN_CONFIRM', storeReturnId: row.id, operator },
      { successTitle: '门店退仓入中心大仓已审核入账' },
    );
  };

  // 创建新的门店逆向/盘点/退仓单
  const handleCreateStoreReturn = () => {
    const outlet = outletByWhMap.get(newStoreWhId);
    const qtyVal = Math.max(1, Number(newQty) || 1);
    const storeGoodLw = logicalWarehouses.find(
      (lw) => lw.physicalWarehouseId === newStoreWhId && lw.logicalType === 'GOOD_SUPPLY',
    );
    const currentInv = storeGoodLw
      ? logicalInventories.find(
          (li) =>
            li.logicalWarehouseId === storeGoodLw.id && li.baseMaterialCode === newMaterialCode,
        )
      : undefined;

    if (newDocType === 'STORE_RETURN_TO_CENTRAL' && currentInv && qtyVal > currentInv.availableQty) {
      pushToast({
        tone: 'error',
        title: '门店可用库存不足',
        description: `${outlet?.name ?? newStoreWhId} 当前 ${newMaterialCode} 正品可用仅 ${currentInv.availableQty} 件，无法退仓 ${qtyVal} 件`,
      });
      return;
    }

    const res = commitFulfillmentMetadataPatch(
      (draft) => {
        const seq = (draft.meta.sequenceCounters.SR ?? 10) + 1;
        draft.meta.sequenceCounters.SR = seq;
        const docNo = `SR-20261216-${String(seq).padStart(4, '0')}`;
        const created: StoreReturnOrder = {
          id: `sret-${Date.now().toString().slice(-5)}`,
          docNo,
          docType: newDocType,
          storeWarehouseId: newStoreWhId,
          targetCentralWarehouseId:
            newDocType === 'STORE_RETURN_TO_CENTRAL'
              ? outlet?.fallbackCentralWarehouseId ?? 'WH-EC-SH'
              : undefined,
          relatedOrderNo:
            newDocType === 'STORE_CUSTOMER_RETURN' && newRelatedOrderNo.trim()
              ? newRelatedOrderNo.trim()
              : undefined,
          lines: [
            {
              baseMaterialCode: newMaterialCode,
              qty: qtyVal,
              goodQty: qtyVal,
              defectiveQty: 0,
            },
          ],
          status: 'PENDING',
          operator: outlet?.managerName ?? '门店店长',
          createdAt: new Date().toISOString(),
        };
        draft.orders.storeReturnOrders.unshift(created);
        return {
          ok: true,
          message: `已创建${STORE_RETURN_TYPE_META[newDocType].label} ${docNo}`,
          auditSummary: `新建门店逆向单 ${docNo}（${newMaterialCode}×${qtyVal}）`,
        };
      },
      outlet?.managerName ?? '门店店长',
    );
    if (res.ok) {
      pushToast({ tone: 'success', title: '门店逆向单已新建', description: res.message });
      setCreateOpen(false);
      setActiveTab(
        newDocType === 'STORE_CUSTOMER_RETURN' ? 'CUSTOMER_RETURN' : 'STOCKTAKE_AND_CENTRAL',
      );
    }
  };

  const columns = useMemo<ColumnDef<StoreReturnOrder>[]>(
    () => [
      {
        id: 'docNo',
        accessorKey: 'docNo',
        header: '逆向单据编号',
        size: 168,
        meta: { mono: true, headerLabel: '单据编号' },
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-900">
            {row.original.docNo}
          </span>
        ),
      },
      {
        id: 'docType',
        accessorKey: 'docType',
        header: '业务类型',
        size: 145,
        meta: {
          headerLabel: '业务类型',
          csvFormatter: (r: StoreReturnOrder) => STORE_RETURN_TYPE_META[r.docType].label,
        },
        cell: ({ row }) => {
          const m = STORE_RETURN_TYPE_META[row.original.docType];
          return (
            <StatusPill tone={m.tone} size="sm">
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'storeFlow',
        header: activeTab === 'CUSTOMER_RETURN' ? '退入门店' : '发起门店 → 目标中心仓',
        size: 230,
        meta: { headerLabel: '门店与仓库流向' },
        cell: ({ row }) => {
          const r = row.original;
          const storeName =
            outletByWhMap.get(r.storeWarehouseId)?.name.replace('强盛智联体验店·', '') ??
            r.storeWarehouseId;
          const targetWh = r.targetCentralWarehouseId
            ? pwMap.get(r.targetCentralWarehouseId)?.name ?? r.targetCentralWarehouseId
            : undefined;
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium text-slate-800">{storeName}</span>
              {targetWh && (
                <>
                  <ArrowRight className="size-3 text-[#1664FF]" />
                  <span className="font-medium text-[#1664FF]">{targetWh}</span>
                </>
              )}
            </div>
          );
        },
      },
      {
        id: 'relatedOrderNo',
        accessorKey: 'relatedOrderNo',
        header: '关联销售单',
        size: 162,
        meta: { mono: true, headerLabel: '关联销售单' },
        cell: ({ row }) => {
          const no = row.original.relatedOrderNo;
          if (!no) return <span className="text-xs text-slate-400">-</span>;
          const ord = orderByNoMap.get(no);
          return (
            <DocLink
              docNo={no}
              docType="SALES_ORDER"
              docId={ord?.id ?? no}
            />
          );
        },
      },
      {
        id: 'lines',
        header: 'SKU 明细（总 / 良 / 次）',
        size: 235,
        enableSorting: false,
        meta: {
          headerLabel: 'SKU明细',
          csvFormatter: (r: StoreReturnOrder) =>
            r.lines
              .map(
                (l) =>
                  `${l.baseMaterialCode}×${l.qty}(良${l.goodQty ?? l.qty}/次${l.defectiveQty ?? 0})`,
              )
              .join('; '),
        },
        cell: ({ row }) => (
          <div className="space-y-1">
            {row.original.lines.map((l, idx) => (
              <div key={`${l.baseMaterialCode}-${idx}`} className="text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-slate-900">
                    {l.baseMaterialCode}
                  </span>
                  <span className="font-mono tabular-nums text-[#4E5969]">
                    共 {formatNumber(l.qty)}（
                    <span className="text-[#1D2129]">良{l.goodQty ?? l.qty}</span> /{' '}
                    <span className="text-[#86909C]">次{l.defectiveQty ?? 0}</span>）
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate max-w-[215px]">
                  {matMap.get(l.baseMaterialCode)?.name ?? ''}
                </div>
              </div>
            ))}
          </div>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '入库确认态',
        size: 132,
        meta: { headerLabel: '状态' },
        cell: ({ row }) => {
          const m = STORE_RETURN_STATUS_META[row.original.status];
          return (
            <StatusPill tone={m.tone} dot pulse={row.original.status === 'PENDING'}>
              {m.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'operator',
        accessorKey: 'operator',
        header: '操作店长',
        size: 100,
        meta: { headerLabel: '操作员' },
      },
      {
        id: 'createdAt',
        accessorKey: 'createdAt',
        header: '创建时间',
        size: 142,
        meta: { mono: true, headerLabel: '创建时间' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 195,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', headerLabel: '操作', csvExport: false },
        cell: ({ row }) => {
          const r = row.original;
          if (r.status === 'COMPLETED') {
            return (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4E5969]">
                <CheckCircle2 className="size-3.5 text-[#1664FF]" />
                已入账守恒
              </span>
            );
          }
          if (r.docType === 'STORE_CUSTOMER_RETURN') {
            return (
              <TableActions
                maxVisible={1}
                items={[
                  {
                    key: 'receive',
                    label: '扫码收货回库',
                    tone: 'primary',
                    onClick: () => openReceiveModal(r),
                  },
                ]}
              />
            );
          }
          return (
            <TableActions
              maxVisible={1}
              items={[
                {
                  key: 'confirm',
                  label: r.docType === 'STORE_STOCKTAKE' ? '确认盘点入账' : '审核退仓入库',
                  tone: 'primary',
                  onClick: () => handleConfirmStocktakeOrReturn(r),
                },
              ]}
            />
          );
        },
      },
    ],
    [activeTab, outletByWhMap, pwMap, orderByNoMap, matMap],
  );

  // 当前新建弹窗所选门店+SKU的实时库存
  const selectedNewStoreStock = useMemo(() => {
    const goodLw = logicalWarehouses.find(
      (lw) => lw.physicalWarehouseId === newStoreWhId && lw.logicalType === 'GOOD_SUPPLY',
    );
    if (!goodLw) return null;
    return (
      logicalInventories.find(
        (li) => li.logicalWarehouseId === goodLw.id && li.baseMaterialCode === newMaterialCode,
      ) ?? null
    );
  }, [logicalWarehouses, logicalInventories, newStoreWhId, newMaterialCode]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="门店退货与店仓逆向单"
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            新建门店退货 / 盘点 / 退仓单
          </Button>
        }
      />

      {/* 2 Tab */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'CUSTOMER_RETURN' | 'STOCKTAKE_AND_CENTRAL')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="CUSTOMER_RETURN" badge={customerReturns.length} icon={<Store />}>
            门店退货单（扫码收货回库）
          </TabsTrigger>
          <TabsTrigger
            value="STOCKTAKE_AND_CENTRAL"
            badge={stocktakeAndCentral.length}
            icon={<Warehouse />}
          >
            门店盘点与退仓入中心仓单
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <ProTable
        tableId={`fulfillment-store-returns-${activeTab}`}
        data={filteredData}
        columns={columns}
        getRowId={(r) => r.id}
        searchPlaceholder="搜索单据编号(SR-*)、关联销售单号、物料编码或操作店长..."
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        filterFields={filterFields}
        filterValues={filterValues}
        onFilterChange={setFilterValues}
        onResetFilters={() => {
          setSearchValue('');
          setFilterValues({});
        }}
        pinnedLeft={['docNo']}
        pinnedRight={['actions']}
        csvFileName={`qiangsheng_store_returns_${activeTab}`}
      />

      {/* 门店顾客退货扫码收货确认弹窗 */}
      <Dialog open={Boolean(receiveTarget)} onOpenChange={(o) => !o && setReceiveTarget(null)}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>门店扫码确认收货 · {receiveTarget?.docNo}</DialogTitle>
            <DialogDescription>
              确认收货后，良品回增门店正品仓（GOOD_SUPPLY），外损次品划转门店残次仓（DEFECTIVE，不增可售）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="rounded-lg border border-slate-200/80 overflow-hidden">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50 text-left text-[11px] font-medium text-slate-500">
                    <th className="px-3 py-2">物料编码 / 名称</th>
                    <th className="px-3 py-2 text-right">应退</th>
                    <th className="px-3 py-2 text-right">入正品仓</th>
                    <th className="px-3 py-2 text-right">入残次仓</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {receiveLines.map((line, idx) => (
                    <tr key={`${line.baseMaterialCode}-${idx}`}>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold text-slate-900">
                          {line.baseMaterialCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {matMap.get(line.baseMaterialCode)?.name ?? ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {line.qty}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Input
                          type="number"
                          min={0}
                          max={line.qty}
                          inputSize="sm"
                          value={line.goodQty}
                          onChange={(e) => {
                            const g = Math.max(
                              0,
                              Math.min(line.qty, Number(e.target.value) || 0),
                            );
                            setReceiveLines((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, goodQty: g, defectiveQty: line.qty - g } : it,
                              ),
                            );
                          }}
                          className="ml-auto w-16 text-right tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Input
                          type="number"
                          min={0}
                          max={line.qty}
                          inputSize="sm"
                          value={line.defectiveQty}
                          onChange={(e) => {
                            const d = Math.max(
                              0,
                              Math.min(line.qty, Number(e.target.value) || 0),
                            );
                            setReceiveLines((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, defectiveQty: d, goodQty: line.qty - d } : it,
                              ),
                            );
                          }}
                          className="ml-auto w-16 text-right tabular-nums"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setReceiveTarget(null)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmCustomerReceive}>
              <PackageCheck className="size-3.5" />
              确认扫码入库并记账
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建门店退货 / 盘点 / 退仓单弹窗 */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新建门店退货 / 盘点 / 退仓入中心仓单</DialogTitle>
            <DialogDescription>
              创建后将生成待确认逆向单，可在列表中一键执行扫码收货、盘点入账或退仓返中心大仓。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">逆向单据类型</label>
                <Select
                  value={newDocType}
                  onValueChange={(v) => setNewDocType(v as StoreReturnOrder['docType'])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="STORE_CUSTOMER_RETURN">门店顾客退货单</SelectItem>
                    <SelectItem value="STORE_RETURN_TO_CENTRAL">门店退仓返中心大仓单</SelectItem>
                    <SelectItem value="STORE_STOCKTAKE">门店POS盘点单</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">发起体验店</label>
                <Select value={newStoreWhId} onValueChange={setNewStoreWhId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {storeOutlets.map((st) => (
                      <SelectItem key={st.id} value={st.physicalWarehouseId}>
                        {st.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="text-xs font-medium text-slate-700">商品基础物料</label>
                <Select value={newMaterialCode} onValueChange={setNewMaterialCode}>
                  <SelectTrigger>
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
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  {newDocType === 'STORE_STOCKTAKE' ? '实盘数量' : '退货/退仓数量'}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={newQty}
                  onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            {selectedNewStoreStock && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 flex items-center justify-between">
                <span>
                  门店当前正品账面：实物{' '}
                  <strong className="font-mono tabular-nums">{selectedNewStoreStock.onHandQty}</strong>{' '}
                  / 可用{' '}
                  <strong className="font-mono tabular-nums text-[#1664FF]">
                    {selectedNewStoreStock.availableQty}
                  </strong>
                </span>
                {newDocType === 'STORE_RETURN_TO_CENTRAL' && (
                  <span className="text-[#1664FF]">
                    退入：
                    {pwMap.get(
                      outletByWhMap.get(newStoreWhId)?.fallbackCentralWarehouseId ?? 'WH-EC-SH',
                    )?.name}
                  </span>
                )}
              </div>
            )}

            {newDocType === 'STORE_CUSTOMER_RETURN' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">关联原销售订单号（选填）</label>
                <Input
                  value={newRelatedOrderNo}
                  onChange={(e) => setNewRelatedOrderNo(e.target.value)}
                  placeholder="例如 SO-20261216-0018"
                  className="font-mono tabular-nums"
                />
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateStoreReturn}>
              创建待确认单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
