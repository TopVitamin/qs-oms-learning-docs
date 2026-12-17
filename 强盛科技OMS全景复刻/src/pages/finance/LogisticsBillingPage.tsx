import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CloudUpload,
  Scale,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout';
import {
  ProTable,
  TableActions,
  type ProColumnMeta,
  type StatusTabItem,
} from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DocLink,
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
import { formatCents, formatDateTime, formatNumber, formatWeightGrams } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import type { LogisticsReconciliationBill } from '@/types';
import {
  AmountText,
  FinanceFormField,
  FinanceKvGrid,
  FinanceSection,
  LOGISTICS_BILL_STATUS_META,
  notifyFinanceResult,
  PERIOD_MONTH_OPTIONS,
  pushFinanceToast,
  updateFinanceSlice,
} from './financeUtils';

type LogisticsTab = 'reconcile' | 'margin';

const CARRIER_PRESETS = [
  { code: 'SF', name: '顺丰速运（保价标快）', baseCents: 1800, overCents: 450 },
  { code: 'ZTO', name: '中通快递（标准电商件）', baseCents: 600, overCents: 350 },
  { code: 'JD_LOGISTICS', name: '京东物流（特快送）', baseCents: 1200, overCents: 600 },
  { code: 'YTO', name: '圆通速递（华南干线）', baseCents: 550, overCents: 250 },
];

export default function LogisticsBillingPage() {
  const store = useOmsStore();
  const omsState = useMemo(() => extractOmsState(store), [store]);

  const [mainTab, setMainTab] = useState<LogisticsTab>('reconcile');
  const [statusTab, setStatusTab] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  // 模拟导入物流月结账单弹窗
  const [importOpen, setImportOpen] = useState(false);
  const [importCarrierCode, setImportCarrierCode] = useState('SF');
  const [importWarehouseId, setImportWarehouseId] = useState('WH-SC-SZ');
  const [importPeriod, setImportPeriod] = useState('2026-12');
  const [simulateOverweight, setSimulateOverweight] = useState(true);

  // 运单对账明细抽屉
  const [inspectedBillId, setInspectedBillId] = useState<string | null>(null);

  const whMap = useMemo(
    () => new Map(omsState.master.physicalWarehouses.map((w) => [w.id, w])),
    [omsState.master.physicalWarehouses],
  );

  const bills = omsState.finance.logisticsBills;

  // Tab1 状态计数
  const statusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部月结单', count: bills.length },
      {
        key: 'PENDING',
        label: '待核对',
        count: bills.filter((b) => b.status === 'PENDING').length,
        tone: 'info',
      },
      {
        key: 'DISPUTED',
        label: '超重复议中',
        count: bills.filter((b) => b.status === 'DISPUTED').length,
        tone: 'danger',
      },
      {
        key: 'MATCHED',
        label: '无差异待结',
        count: bills.filter((b) => b.status === 'MATCHED').length,
        tone: 'success',
      },
      {
        key: 'SETTLED',
        label: '已核销结算',
        count: bills.filter((b) => b.status === 'SETTLED').length,
        tone: 'neutral',
      },
    ],
    [bills],
  );

  const filteredBills = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return bills.filter((b) => {
      if (statusTab !== 'ALL' && b.status !== statusTab) return false;
      if (q) {
        const whName = whMap.get(b.warehouseId)?.name ?? b.warehouseId;
        const text = [
          b.billNo,
          b.carrierName,
          b.carrierCode,
          whName,
          b.periodMonth,
          ...b.waybillDetails.map((w) => `${w.waybillNo} ${w.orderNo}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [bills, searchText, statusTab, whMap]);

  // Tab2：按承运商聚合快递收支毛利分析数据
  const carrierMarginRows = useMemo(() => {
    const map = new Map<
      string,
      {
        carrierCode: string;
        carrierName: string;
        billCount: number;
        packageCount: number;
        overweightCount: number;
        buyerPaidCents: number;
        estimatedCents: number;
        actualBilledCents: number;
        diffCents: number;
        marginCents: number;
      }
    >();

    for (const b of bills) {
      const existing = map.get(b.carrierCode) ?? {
        carrierCode: b.carrierCode,
        carrierName: b.carrierName,
        billCount: 0,
        packageCount: 0,
        overweightCount: 0,
        buyerPaidCents: 0,
        estimatedCents: 0,
        actualBilledCents: 0,
        diffCents: 0,
        marginCents: 0,
      };
      existing.billCount += 1;
      existing.packageCount += b.packageCount;
      existing.overweightCount += b.waybillDetails.filter((w) => w.overweightFlag).length;
      existing.buyerPaidCents += b.buyerPaidFreightCents;
      existing.estimatedCents += b.estimatedFreightCents;
      existing.actualBilledCents += b.actualBilledFreightCents;
      existing.diffCents += b.diffCents;
      existing.marginCents = existing.buyerPaidCents - existing.actualBilledCents;
      map.set(b.carrierCode, existing);
    }

    return Array.from(map.values()).map((row) => ({
      ...row,
      shortName: row.carrierName.split('（')[0],
      buyerPaidYuan: Math.round((row.buyerPaidCents / 100) * 100) / 100,
      estimatedYuan: Math.round((row.estimatedCents / 100) * 100) / 100,
      actualBilledYuan: Math.round((row.actualBilledCents / 100) * 100) / 100,
      avgCostCents: row.packageCount > 0 ? Math.round(row.actualBilledCents / row.packageCount) : 0,
    }));
  }, [bills]);

  // ==================== 业务操作 ====================

  const handleSettleBill = (bill: LogisticsReconciliationBill) => {
    const res = store.dispatch({
      type: 'FINANCE_SETTLE_LOGISTICS_BILL',
      billId: bill.id,
      operator: '沈佳宜',
    });
    notifyFinanceResult(res, `物流对账单 ${bill.billNo} 已完成核销结算`);
  };

  const handleMarkOverweightDispute = (bill: LogisticsReconciliationBill) => {
    if (bill.status === 'SETTLED') {
      pushFinanceToast('error', '已结算账单不可再发起超重复议');
      return;
    }
    updateFinanceSlice(
      (prev) => ({
        ...prev,
        logisticsBills: prev.logisticsBills.map((item) =>
          item.id === bill.id ? { ...item, status: 'DISPUTED' } : item,
        ),
      }),
      {
        audit: {
          action: 'FINANCE_DISPUTE_LOGISTICS_BILL',
          summary: `对 ${bill.carrierName} 账单 ${bill.billNo} 标记超重运费复议（差异 ${formatCents(bill.diffCents)}）`,
        },
      },
    );
    pushFinanceToast(
      'warning',
      `已标记超重复议：${bill.billNo}`,
      `超重差额 ${formatCents(bill.diffCents)} 已提交承运商月结复议。`,
    );
  };

  const handleImportLogisticsBill = () => {
    const preset = CARRIER_PRESETS.find((c) => c.code === importCarrierCode) ?? CARRIER_PRESETS[0];
    const ts = new Date().toISOString();
    const seq = bills.length + 1;
    const periodTag = importPeriod.replace('-', '');
    const billNo = `LB-${periodTag}-${preset.code}${String(seq).padStart(2, '0')}`;

    // 从现有订单池中选取 2 笔订单生成模拟运单明细
    const sampleOrders = omsState.orders.salesOrders.slice(0, 2);
    const waybillDetails = [0, 1].map((idx) => {
      const ord = sampleOrders[idx];
      const isOver = simulateOverweight && idx === 0;
      const sysWeight = idx === 0 ? 820 : 560;
      const billedWeight = isOver ? sysWeight + 480 : sysWeight + 15;
      const estCents = preset.baseCents;
      const billedCents = isOver ? estCents + preset.overCents : estCents;
      return {
        waybillNo: `${preset.code}${Date.now().toString().slice(-8)}${idx}`,
        orderNo: ord?.orderNo ?? `SO-20261216-00${10 + idx}`,
        systemWeightGrams: sysWeight,
        billedWeightGrams: billedWeight,
        estimatedCents: estCents,
        billedCents,
        diffCents: billedCents - estCents,
        overweightFlag: isOver,
      };
    });

    const estTotal = waybillDetails.reduce((s, w) => s + w.estimatedCents, 0);
    const billedTotal = waybillDetails.reduce((s, w) => s + w.billedCents, 0);
    const diffTotal = billedTotal - estTotal;
    const buyerPaid = sampleOrders.reduce((s, o) => s + (o?.freightCents ?? 0), 0) || 1200;

    const newBill: LogisticsReconciliationBill = {
      id: `lb-imp-${Date.now()}`,
      billNo,
      periodMonth: importPeriod,
      carrierCode: preset.code,
      carrierName: preset.name,
      warehouseId: importWarehouseId,
      packageCount: waybillDetails.length,
      buyerPaidFreightCents: buyerPaid,
      estimatedFreightCents: estTotal,
      actualBilledFreightCents: billedTotal,
      diffCents: diffTotal,
      status: diffTotal > 0 ? 'PENDING' : 'MATCHED',
      waybillDetails,
      createdAt: ts,
    };

    updateFinanceSlice(
      (prev) => ({
        ...prev,
        logisticsBills: [newBill, ...prev.logisticsBills],
      }),
      {
        audit: {
          action: 'FINANCE_IMPORT_LOGISTICS_BILL',
          summary: `导入 ${preset.name} 月结账单 ${billNo}（${waybillDetails.length} 个包裹，实收 ${formatCents(billedTotal)}，差异 ${formatCents(diffTotal)}）`,
        },
      },
    );

    pushFinanceToast(
      diffTotal > 0 ? 'warning' : 'success',
      `已导入物流月结账单 ${billNo}`,
      diffTotal > 0
        ? `自动检出 1 个超重包裹（差异 +${formatCents(diffTotal)}），可点击详情核对称重或标记超重复议。`
        : '所有包裹计重运费与预估完全一致，可直接一键核销结算。',
    );
    setImportOpen(false);
  };

  // Tab1 列定义
  const columns = useMemo<ColumnDef<LogisticsReconciliationBill>[]>(
    () => [
      {
        id: 'billNo',
        accessorKey: 'billNo',
        header: '物流对账单号',
        size: 158,
        meta: { mono: true, headerLabel: '物流对账单号' } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setInspectedBillId(row.original.id)}
            className="font-mono text-xs font-semibold text-[#1664FF] hover:underline"
          >
            {row.original.billNo}
          </button>
        ),
      },
      {
        id: 'carrierName',
        accessorKey: 'carrierName',
        header: '物流承运商',
        size: 185,
        meta: { headerLabel: '物流承运商' } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-slate-900">{row.original.carrierName}</div>
            <div className="font-mono text-[11px] text-slate-400">
              {row.original.carrierCode} · 账期 {row.original.periodMonth}
            </div>
          </div>
        ),
      },
      {
        id: 'warehouseId',
        accessorKey: 'warehouseId',
        header: '发货实体仓',
        size: 165,
        meta: {
          headerLabel: '发货实体仓',
          csvFormatter: (r) => whMap.get(r.warehouseId)?.name ?? r.warehouseId,
        } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => (
          <span className="text-xs text-slate-700">
            {whMap.get(row.original.warehouseId)?.name ?? row.original.warehouseId}
          </span>
        ),
      },
      {
        id: 'packageCount',
        accessorKey: 'packageCount',
        header: '包裹数 / 超重件',
        size: 120,
        meta: { numeric: true, align: 'right', headerLabel: '包裹数' } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => {
          const overCount = row.original.waybillDetails.filter((w) => w.overweightFlag).length;
          return (
            <div className="text-right tabular-nums">
              <span className="font-medium text-slate-900">
                {formatNumber(row.original.packageCount)} 件
              </span>
              {overCount > 0 && (
                <div className="text-[11px] font-medium text-rose-600">
                  含超重 {overCount} 件
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'estimatedFreightCents',
        accessorKey: 'estimatedFreightCents',
        header: '系统预估运费',
        size: 118,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '系统预估运费',
          csvFormatter: (r) => (r.estimatedFreightCents / 100).toFixed(2),
        } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => <AmountText cents={row.original.estimatedFreightCents} />,
      },
      {
        id: 'actualBilledFreightCents',
        accessorKey: 'actualBilledFreightCents',
        header: '账单实收运费',
        size: 118,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '账单实收运费',
          csvFormatter: (r) => (r.actualBilledFreightCents / 100).toFixed(2),
        } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => (
          <AmountText cents={row.original.actualBilledFreightCents} className="font-semibold" />
        ),
      },
      {
        id: 'diffCents',
        accessorKey: 'diffCents',
        header: '超重/计费差异',
        size: 120,
        meta: {
          numeric: true,
          align: 'right',
          headerLabel: '运费差异',
          csvFormatter: (r) => (r.diffCents / 100).toFixed(2),
        } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) =>
          row.original.diffCents === 0 ? (
            <span className="font-mono text-xs tabular-nums text-[#4E5969]">¥0.00</span>
          ) : (
            <span className="font-mono text-xs font-semibold tabular-nums text-[#CB2634]">
              +{formatCents(row.original.diffCents)}
            </span>
          ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: '对账状态',
        size: 114,
        meta: { headerLabel: '对账状态' } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => {
          const meta = LOGISTICS_BILL_STATUS_META[row.original.status];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 205,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<LogisticsReconciliationBill>,
        cell: ({ row }) => {
          const b = row.original;
          return (
            <TableActions
              maxVisible={3}
              items={[
                {
                  key: 'settle',
                  label: '一键核销',
                  tone: 'primary',
                  hidden: b.status === 'SETTLED',
                  onClick: () => handleSettleBill(b),
                },
                {
                  key: 'dispute',
                  label: '超重复议',
                  tone: 'danger',
                  hidden: !(b.status !== 'SETTLED' && b.diffCents > 0 && b.status !== 'DISPUTED'),
                  onClick: () => handleMarkOverweightDispute(b),
                },
                {
                  key: 'detail',
                  label: '运单明细',
                  onClick: () => setInspectedBillId(b.id),
                },
              ]}
            />
          );
        },
      },
    ],
    [whMap],
  );

  const inspectedBill = useMemo(
    () => bills.find((b) => b.id === inspectedBillId) ?? null,
    [bills, inspectedBillId],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="物流账单与运费对账"
        actions={
          <Button variant="primary" size="sm" onClick={() => setImportOpen(true)}>
            <CloudUpload className="size-3.5" />
            模拟导入物流月结账单
          </Button>
        }
      />

      <Tabs value={mainTab} onValueChange={(v) => setMainTab(v as LogisticsTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="reconcile" badge={bills.length}>
            物流运费对账
          </TabsTrigger>
          <TabsTrigger value="margin" icon={<Scale />}>
            快递收支毛利分析
          </TabsTrigger>
        </TabsList>

        {/* Tab 1：物流运费对账 */}
        <TabsContent value="reconcile">
          <ProTable
            tableId="finance-logistics-billing"
            data={filteredBills}
            columns={columns}
            getRowId={(r) => r.id}
            statusTabs={statusTabs}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            searchPlaceholder="搜索对账单号、物流商、运单号或关联销售订单号..."
            searchValue={searchText}
            onSearchChange={setSearchText}
            pinnedLeft={['billNo']}
            pinnedRight={['actions']}
            csvFileName="强盛OMS_物流月结运费对账单"
            onRowClick={(r) => setInspectedBillId(r.id)}
          />
        </TabsContent>

        {/* Tab 2：快递收支毛利分析 */}
        <TabsContent value="margin" className="space-y-4">
          <Card>
            <CardHeader
              bordered
              title="各承运商买家实付运费 vs 物流结算成本对比"
              description="实时对比客户承担运费收入、OMS理论预估运费与物流月结实际结算成本（单位：元）"
            />
            <CardContent className="pt-4">
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                  <BarChart
                    data={carrierMarginRows}
                    margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fontSize: 12, fill: '#475569' }}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `¥${v}`}
                    />
                    <RechartsTooltip
                      formatter={(val: unknown) => `¥${Number(val ?? 0).toFixed(2)}`}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="buyerPaidYuan"
                      name="买家实付运费"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={34}
                    />
                    <Bar
                      dataKey="estimatedYuan"
                      name="系统预估成本"
                      fill="#6366f1"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={34}
                    />
                    <Bar
                      dataKey="actualBilledYuan"
                      name="物流实结成本"
                      fill="#e11d48"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={34}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              bordered
              title="承运商快递收支毛利与单均成本透视表"
            />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                    <th className="px-4 py-2.5 text-left">承运商</th>
                    <th className="px-4 py-2.5 text-right">月结单数</th>
                    <th className="px-4 py-2.5 text-right">总包裹数</th>
                    <th className="px-4 py-2.5 text-right">单均实结成本</th>
                    <th className="px-4 py-2.5 text-right">买家实付运费</th>
                    <th className="px-4 py-2.5 text-right">物流实结成本</th>
                    <th className="px-4 py-2.5 text-right">超重计费差异</th>
                    <th className="px-4 py-2.5 text-right">快递收支毛利</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {carrierMarginRows.map((row) => (
                    <tr key={row.carrierCode} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {row.carrierName}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                        {row.billCount}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-slate-800">
                        {formatNumber(row.packageCount)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AmountText cents={row.avgCostCents} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AmountText cents={row.buyerPaidCents} positiveEmerald />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AmountText cents={-Math.abs(row.actualBilledCents)} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {row.diffCents > 0 ? (
                          <span className="font-mono font-semibold tabular-nums text-rose-600">
                            +{formatCents(row.diffCents)}
                          </span>
                        ) : (
                          <span className="font-mono tabular-nums text-[#4E5969]">¥0.00</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <AmountText
                          cents={row.marginCents}
                          showPlus
                          positiveEmerald
                          className="font-semibold"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 模拟导入物流月结账单弹窗 */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>模拟导入物流承运商月结账单</DialogTitle>
            <DialogDescription>
              自动按运单匹配OMS系统打包称重与账单计费重，检出超重续重差异。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FinanceFormField label="承运商" required>
              <Select value={importCarrierCode} onValueChange={setImportCarrierCode}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CARRIER_PRESETS.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FinanceFormField>

            <FinanceFormField label="发货实体仓" required>
              <Select value={importWarehouseId} onValueChange={setImportWarehouseId}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {omsState.master.physicalWarehouses
                    .filter((w) => w.type !== 'STORE_WAREHOUSE')
                    .map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FinanceFormField>

            <FinanceFormField label="对账账期" required>
              <Select value={importPeriod} onValueChange={setImportPeriod}>
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_MONTH_OPTIONS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FinanceFormField>

            <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/75 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">模拟包含超重续重异常运单</div>
                <div className="text-[11px] text-slate-500">
                  自动生成 1 个计费重高于系统核重 480g 的异常包裹供复议演练
                </div>
              </div>
              <Switch checked={simulateOverweight} onCheckedChange={setSimulateOverweight} />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleImportLogisticsBill}>
              <CloudUpload className="size-3.5" />
              立即导入并比对
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 820px 物流运单计重与差异明细抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedBill)}
        onOpenChange={(open) => {
          if (!open) setInspectedBillId(null);
        }}
        size="lg"
        title="物流账单运单级称重与运费比对"
        docNo={inspectedBill?.billNo}
        status={
          inspectedBill && (
            <StatusPill tone={LOGISTICS_BILL_STATUS_META[inspectedBill.status].tone} dot size="sm">
              {LOGISTICS_BILL_STATUS_META[inspectedBill.status].label}
            </StatusPill>
          )
        }
        headerActions={
          inspectedBill && inspectedBill.status !== 'SETTLED' && (
            <Button size="xs" variant="primary" onClick={() => handleSettleBill(inspectedBill)}>
              确认核销结算
            </Button>
          )
        }
      >
        {inspectedBill && (
          <div className="space-y-4">
            <FinanceSection title="月结账单概况">
              <FinanceKvGrid
                cols={3}
                items={[
                  { label: '承运商', value: inspectedBill.carrierName },
                  {
                    label: '发货实体仓',
                    value: whMap.get(inspectedBill.warehouseId)?.name ?? inspectedBill.warehouseId,
                  },
                  { label: '结算账期', value: inspectedBill.periodMonth, mono: true },
                  { label: '总包裹数', value: `${inspectedBill.packageCount} 件`, mono: true },
                  {
                    label: '系统预估运费',
                    value: formatCents(inspectedBill.estimatedFreightCents),
                    mono: true,
                  },
                  {
                    label: '账单实收运费',
                    value: formatCents(inspectedBill.actualBilledFreightCents),
                    mono: true,
                  },
                  {
                    label: '买家实付运费',
                    value: formatCents(inspectedBill.buyerPaidFreightCents),
                    mono: true,
                  },
                  {
                    label: '超重计费差异',
                    value: (
                      <span
                        className={
                          inspectedBill.diffCents > 0
                            ? 'font-semibold text-rose-600'
                            : 'text-emerald-600'
                        }
                      >
                        {inspectedBill.diffCents > 0
                          ? `+${formatCents(inspectedBill.diffCents)}`
                          : '¥0.00'}
                      </span>
                    ),
                    mono: true,
                  },
                  { label: '导入时间', value: formatDateTime(inspectedBill.createdAt), mono: true },
                ]}
              />
            </FinanceSection>

            <FinanceSection title={`逐运单系统核重 vs 承运商计费重明细 (${inspectedBill.waybillDetails.length})`}>
              <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-medium text-slate-500">
                      <th className="px-3 py-2 text-left">运单号</th>
                      <th className="px-3 py-2 text-left">关联销售单</th>
                      <th className="px-3 py-2 text-right">系统核重</th>
                      <th className="px-3 py-2 text-right">账单计费重</th>
                      <th className="px-3 py-2 text-right">预估运费</th>
                      <th className="px-3 py-2 text-right">实收运费</th>
                      <th className="px-3 py-2 text-right">差额</th>
                      <th className="px-3 py-2 text-left">判定</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inspectedBill.waybillDetails.map((w) => (
                      <tr key={w.waybillNo} className={w.overweightFlag ? 'bg-rose-50/40' : undefined}>
                        <td className="px-3 py-2 font-mono text-slate-800">{w.waybillNo}</td>
                        <td className="px-3 py-2">
                          <DocLink docNo={w.orderNo} docType="SALES_ORDER" docId={w.orderNo} size="xs" />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {formatWeightGrams(w.systemWeightGrams)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums ${
                            w.overweightFlag ? 'font-semibold text-rose-600' : 'text-slate-700'
                          }`}
                        >
                          {formatWeightGrams(w.billedWeightGrams)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {formatCents(w.estimatedCents)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatCents(w.billedCents)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {w.diffCents > 0 ? (
                            <span className="font-semibold text-rose-600">
                              +{formatCents(w.diffCents)}
                            </span>
                          ) : (
                            <span className="text-[#4E5969]">¥0.00</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {w.overweightFlag ? (
                            <StatusPill tone="danger" size="sm" dot>
                              超重续重
                            </StatusPill>
                          ) : (
                            <StatusPill tone="success" size="sm">
                              正常
                            </StatusPill>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FinanceSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
