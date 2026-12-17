import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  BookOpen,
  Lock,
  Plus,
  Store,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type ProColumnMeta } from '@/components/oms';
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
  type StatusTone,
} from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { DocumentRef, ReasonDictCategory, ReasonDictionary } from '@/types';

const CATEGORY_META: Record<ReasonDictCategory, { label: string; tone: StatusTone; tab: string }> = {
  HOLD: { label: '订单Hold原因', tone: 'warning', tab: 'order-reasons' },
  CANCEL: { label: '订单取消原因', tone: 'neutral', tab: 'order-reasons' },
  STORE_REJECT: { label: '门店拒单原因', tone: 'danger', tab: 'order-reasons' },
  AFTERSALES: { label: '售后退款原因', tone: 'info', tab: 'aftersales-scrap' },
  SCRAP: { label: '报废销毁原因', tone: 'danger', tab: 'aftersales-scrap' },
  DEFECT_GRADE: { label: '次品等级定义', tone: 'special', tab: 'status-defect' },
  INTERCEPT: { label: '物流拦截原因', tone: 'warning', tab: 'intercept-store' },
};

const SYSTEM_ORDER_STATUS_DICT: Array<{
  code: string;
  label: string;
  tone: StatusTone;
  desc: string;
}> = [
  { code: 'PENDING_AUDIT', label: '待审单', tone: 'info', desc: '平台拉单并完成套装拆解后的入口状态' },
  { code: 'HOLD', label: 'Hold暂存', tone: 'warning', desc: '命中Hold策略或人工挂起，支持定时/人工释放' },
  { code: 'EXCEPTION', label: '异常订单', tone: 'danger', desc: 'SKU未映射、地址不全或停运物流拦截' },
  { code: 'REAUDIT', label: '风控复审', tone: 'danger', desc: '价格异常或疑似黄牛限购拦截待人工核验' },
  { code: 'OUT_OF_STOCK', label: '缺货拦截', tone: 'danger', desc: '候选仓可用不足，支持拆单先发或一键转采购' },
  { code: 'AUDITED', label: '已审核', tone: 'success', desc: '审单通过并已完成仓内库存预占' },
  { code: 'ROUTED', label: '已寻仓', tone: 'info', desc: '完成仓店协同路由与物流商匹配' },
  { code: 'PENDING_SHIPMENT', label: '待发货', tone: 'info', desc: '已下发WMS或推送至线下体验店POS' },
  { code: 'PARTIALLY_SHIPPED', label: '部分发货', tone: 'warning', desc: '拆单/多仓场景下部分子单已出库' },
  { code: 'SHIPPED', label: '已发货', tone: 'success', desc: '全部实物完成扫描出库并绑定SN/运单' },
  { code: 'COMPLETED', label: '已完成', tone: 'success', desc: '客户确认签收完成履约闭环' },
  { code: 'CANCELLED', label: '已取消', tone: 'neutral', desc: '审前取消、拦截撤单或全退关闭' },
];

interface DictFormDraft {
  id?: string;
  category: ReasonDictCategory;
  code: string;
  label: string;
  autoReportShortage: boolean;
  requiresNote: boolean;
  builtIn: boolean;
  enabled: boolean;
  sortOrder: number;
}

export default function DictionariesPage() {
  const reasonDicts = useOmsStore((s) => s.master.reasonDicts);
  const storeOutlets = useOmsStore((s) => s.master.storeOutlets);
  const carriers = useOmsStore((s) => s.master.carriers);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const afterSales = useOmsStore((s) => s.orders.afterSales);
  const storeRejectRecords = useOmsStore((s) => s.orders.storeRejectRecords);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState('order-reasons');
  const [orderSubCat, setOrderSubCat] = useState<string>('ALL');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<DictFormDraft | null>(null);
  const [selectedDict, setSelectedDict] = useState<ReasonDictionary | null>(null);

  // 动态计算每条字典被真实单据引用的次数与关联单据列表
  const refDocsByCode = useMemo(() => {
    const map = new Map<string, DocumentRef[]>();
    const add = (code: string | undefined, doc: DocumentRef) => {
      if (!code) return;
      const list = map.get(code) ?? [];
      list.push(doc);
      map.set(code, list);
    };

    for (const o of salesOrders) {
      if (o.holdReasonCode) {
        add(o.holdReasonCode, {
          docType: 'SALES_ORDER',
          docId: o.id,
          docNo: o.orderNo,
          label: 'Hold订单',
          statusText: o.status,
        });
      }
    }
    for (const r of storeRejectRecords) {
      add(r.reasonCode, {
        docType: 'FULFILLMENT',
        docId: r.fulfillmentId,
        docNo: r.fulfillmentNo,
        label: '门店拒单记录',
      });
    }
    for (const a of afterSales) {
      add(a.reasonCode, {
        docType: 'AFTER_SALES',
        docId: a.id,
        docNo: a.afterSalesNo,
        label: '售后单',
        statusText: a.status,
      });
    }
    return map;
  }, [salesOrders, storeRejectRecords, afterSales]);

  const orderReasonRows = useMemo(() => {
    const base = reasonDicts.filter((d) => ['HOLD', 'CANCEL', 'STORE_REJECT'].includes(d.category));
    const filtered = orderSubCat === 'ALL' ? base : base.filter((d) => d.category === orderSubCat);
    return [...filtered].sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder);
  }, [reasonDicts, orderSubCat]);

  const aftersalesScrapRows = useMemo(
    () =>
      reasonDicts
        .filter((d) => ['AFTERSALES', 'SCRAP'].includes(d.category))
        .sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder),
    [reasonDicts],
  );

  const defectGradeRows = useMemo(
    () =>
      reasonDicts
        .filter((d) => d.category === 'DEFECT_GRADE')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [reasonDicts],
  );

  const interceptRows = useMemo(
    () =>
      reasonDicts
        .filter((d) => d.category === 'INTERCEPT')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [reasonDicts],
  );

  const openCreateDialog = (defaultCategory: ReasonDictCategory) => {
    const sameCat = reasonDicts.filter((d) => d.category === defaultCategory);
    setEditingDraft({
      category: defaultCategory,
      code: `${defaultCategory}_CUSTOM_${String(sameCat.length + 1).padStart(2, '0')}`,
      label: '',
      autoReportShortage: defaultCategory === 'STORE_REJECT',
      requiresNote: false,
      builtIn: false,
      enabled: true,
      sortOrder: sameCat.length + 1,
    });
    setDialogOpen(true);
  };

  const openEditDialog = (dict: ReasonDictionary) => {
    setEditingDraft({
      id: dict.id,
      category: dict.category,
      code: dict.code,
      label: dict.label,
      autoReportShortage: Boolean(dict.autoReportShortage),
      requiresNote: Boolean(dict.requiresNote),
      builtIn: dict.builtIn,
      enabled: dict.enabled,
      sortOrder: dict.sortOrder,
    });
    setDialogOpen(true);
  };

  const handleSaveDraft = () => {
    if (!editingDraft) return;
    const code = editingDraft.code.trim().toUpperCase();
    const label = editingDraft.label.trim();
    if (!code || !label) {
      pushToast({ tone: 'warning', title: '请填写完整的字典编码与显示名称' });
      return;
    }

    const duplicate = reasonDicts.find(
      (d) => d.code.toUpperCase() === code && d.id !== editingDraft.id,
    );
    if (duplicate) {
      pushToast({ tone: 'error', title: '字典编码重复', description: `编码 ${code} 已存在。` });
      return;
    }

    const record: Record<string, unknown> = {
      ...(editingDraft.id ? { id: editingDraft.id } : {}),
      category: editingDraft.category,
      code,
      label,
      autoReportShortage:
        editingDraft.category === 'STORE_REJECT' ? editingDraft.autoReportShortage : undefined,
      requiresNote: editingDraft.requiresNote,
      builtIn: editingDraft.builtIn,
      enabled: editingDraft.enabled,
      sortOrder: editingDraft.sortOrder,
    };

    const res = dispatch({
      type: 'MASTER_UPSERT_ENTITY',
      entity: 'reasonDict',
      record,
      operator: '配置管理员',
    });

    if (res.ok) {
      setDialogOpen(false);
      setEditingDraft(null);
      pushToast({
        tone: 'success',
        title: `字典项「${label}」已保存`,
        description: '已实时同步至全站 Hold / 门店拒单 / 售后操作弹窗下拉项。',
      });
    } else {
      pushToast({ tone: 'error', title: '保存失败', description: res.message });
    }
  };

  const handleToggleEnabled = (dict: ReasonDictionary, enabled: boolean) => {
    const res = dispatch({
      type: 'MASTER_UPSERT_ENTITY',
      entity: 'reasonDict',
      record: { ...dict, enabled },
      operator: '配置管理员',
    });
    if (res.ok) {
      pushToast({
        tone: 'info',
        title: `已${enabled ? '启用' : '停用'}字典项「${dict.label}」`,
      });
    }
  };

  const handleToggleAutoShortage = (dict: ReasonDictionary, autoReportShortage: boolean) => {
    const res = dispatch({
      type: 'MASTER_UPSERT_ENTITY',
      entity: 'reasonDict',
      record: { ...dict, autoReportShortage },
      operator: '配置管理员',
    });
    if (res.ok) {
      pushToast({
        tone: 'success',
        title: `拒单原因「${dict.label}」自动报缺已${autoReportShortage ? '开启' : '关闭'}`,
      });
    }
  };

  const handleDelete = (dict: ReasonDictionary) => {
    const res = dispatch({
      type: 'MASTER_DELETE_ENTITY',
      entity: 'reasonDict',
      id: dict.id,
      operator: '配置管理员',
    });
    pushToast({
      tone: res.ok ? 'success' : 'error',
      title: res.ok ? '已删除自定义字典项' : '删除被拦截',
      description: res.message,
    });
  };

  const buildDictColumns = (showAutoShortage: boolean): ColumnDef<ReasonDictionary, unknown>[] => {
    const cols: ColumnDef<ReasonDictionary, unknown>[] = [
      {
        accessorKey: 'code',
        header: '字典编码',
        size: 185,
        meta: { mono: true } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-[#1664FF]">
              {row.original.code}
            </span>
            {row.original.builtIn && (
              <span
                title="系统内置字典项（不可删除）"
                className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1 py-0.5 text-[11.5px] text-slate-500"
              >
                <Lock className="size-2.5" />
                内置
              </span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'category',
        header: '字典分类',
        size: 120,
        cell: ({ row }) => {
          const meta = CATEGORY_META[row.original.category];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'label',
        header: '中文显示文案',
        size: 240,
        cell: ({ row }) => <span className="font-medium text-slate-800">{row.original.label}</span>,
      },
      {
        accessorKey: 'requiresNote',
        header: '必填备注',
        size: 85,
        meta: { align: 'center' } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) =>
          row.original.requiresNote ? (
            <StatusPill tone="warning" size="sm">必填</StatusPill>
          ) : (
            <span className="text-xs text-slate-400">可选</span>
          ),
      },
    ];

    if (showAutoShortage) {
      cols.push({
        id: 'autoReportShortage',
        header: '拒单自动报缺',
        size: 115,
        meta: { align: 'center', csvFormatter: (r) => (r.autoReportShortage ? '是' : '否') } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) =>
          row.original.category === 'STORE_REJECT' ? (
            <div className="flex justify-center" data-stop-row-click="true">
              <Switch
                size="sm"
                checked={Boolean(row.original.autoReportShortage)}
                onCheckedChange={(checked) => handleToggleAutoShortage(row.original, checked)}
              />
            </div>
          ) : (
            <span className="text-xs text-slate-300">-</span>
          ),
      });
    }

    cols.push(
      {
        id: 'refCount',
        header: '引用单据数',
        size: 95,
        meta: { numeric: true } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) => {
          const count = refDocsByCode.get(row.original.code)?.length ?? 0;
          return (
            <span className={count > 0 ? 'font-semibold text-[#1664FF]' : 'text-slate-400'}>
              {count} 单
            </span>
          );
        },
      },
      {
        accessorKey: 'sortOrder',
        header: '排序',
        size: 68,
        meta: { numeric: true } satisfies ProColumnMeta<ReasonDictionary>,
      },
      {
        accessorKey: 'enabled',
        header: '启用状态',
        size: 92,
        meta: { align: 'center', csvFormatter: (r) => (r.enabled ? '启用' : '停用') } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) => (
          <div className="flex justify-center" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.enabled}
              onCheckedChange={(checked) => handleToggleEnabled(row.original, checked)}
            />
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 120,
        enableSorting: false,
        meta: { align: 'left', csvExport: false } satisfies ProColumnMeta<ReasonDictionary>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'edit',
                label: '编辑',
                tone: 'primary',
                onClick: () => openEditDialog(row.original),
              },
              {
                key: 'delete',
                label: row.original.builtIn ? '受保护' : '删除',
                tone: row.original.builtIn ? 'secondary' : 'danger',
                disabled: row.original.builtIn,
                disabledReason: '系统内置字典不可删除',
                onClick: () => handleDelete(row.original),
              },
            ]}
          />
        ),
      },
    );

    return cols;
  };

  const orderColumns = useMemo(() => buildDictColumns(true), [refDocsByCode]);
  const standardColumns = useMemo(() => buildDictColumns(false), [refDocsByCode]);

  const defaultCategoryForActiveTab: ReasonDictCategory =
    activeTab === 'aftersales-scrap'
      ? 'AFTERSALES'
      : activeTab === 'status-defect'
        ? 'DEFECT_GRADE'
        : activeTab === 'intercept-store'
          ? 'INTERCEPT'
          : 'HOLD';

  return (
    <div className="space-y-4">
      <PageHeader
        title="业务原因与单据状态字典"
        badge={
          <StatusPill tone="info" dot>
            共 {reasonDicts.length} 条字典项 · 启用 {reasonDicts.filter((d) => d.enabled).length} 条
          </StatusPill>
        }
        actions={
          <Button
            size="sm"
            variant="primary"
            onClick={() => openCreateDialog(defaultCategoryForActiveTab)}
          >
            <Plus className="size-3.5" />
            <span>新增自定义字典</span>
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="order-reasons" badge={orderReasonRows.length}>
            订单Hold / 取消 / 门店拒单
          </TabsTrigger>
          <TabsTrigger value="aftersales-scrap" badge={aftersalesScrapRows.length}>
            售后与报废原因
          </TabsTrigger>
          <TabsTrigger value="status-defect" badge={defectGradeRows.length}>
            自定义单据与次品态
          </TabsTrigger>
          <TabsTrigger value="intercept-store" badge={interceptRows.length}>
            物流拦截与门店编码
          </TabsTrigger>
        </TabsList>

        {/* Tab 1 */}
        <TabsContent value="order-reasons" className="space-y-3">
          <ProTable
            tableId="settings-dict-order-reasons"
            data={orderReasonRows}
            columns={orderColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索字典编码或原因描述..."
            csvFileName="qiangsheng_order_reason_dicts.csv"
            onRowClick={(r) => setSelectedDict(r)}
            toolbarExtra={
              <Select value={orderSubCat} onValueChange={setOrderSubCat}>
                <SelectTrigger size="sm" className="w-[152px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">不限订单原因</SelectItem>
                  <SelectItem value="HOLD">仅 Hold 暂存原因</SelectItem>
                  <SelectItem value="CANCEL">仅订单取消原因</SelectItem>
                  <SelectItem value="STORE_REJECT">仅门店拒单原因</SelectItem>
                </SelectContent>
              </Select>
            }
          />
        </TabsContent>

        {/* Tab 2 */}
        <TabsContent value="aftersales-scrap">
          <ProTable
            tableId="settings-dict-aftersales"
            data={aftersalesScrapRows}
            columns={standardColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索售后或报废原因..."
            csvFileName="qiangsheng_aftersales_reason_dicts.csv"
            onRowClick={(r) => setSelectedDict(r)}
          />
        </TabsContent>

        {/* Tab 3 */}
        <TabsContent value="status-defect" className="space-y-4">
          <ProTable
            tableId="settings-dict-defect-grade"
            data={defectGradeRows}
            columns={standardColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索次品等级编码或说明..."
            csvFileName="qiangsheng_defect_grades.csv"
            onRowClick={(r) => setSelectedDict(r)}
          />

          <Card>
            <CardHeader
              title="权威系统 13 态销售订单状态字典（只读规范对照）"
              description="全站 StatusPill 六大语义色盘与状态机流转编码标准"
              extra={<BookOpen className="size-4 text-slate-400" />}
              bordered
            />
            <CardContent className="grid grid-cols-1 gap-2.5 pt-4 sm:grid-cols-2 lg:grid-cols-3">
              {SYSTEM_ORDER_STATUS_DICT.map((st) => (
                <div
                  key={st.code}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-700">{st.code}</span>
                    <StatusPill tone={st.tone} dot size="sm">
                      {st.label}
                    </StatusPill>
                  </div>
                  <p className="text-[11px] text-slate-500">{st.desc}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 4 */}
        <TabsContent value="intercept-store" className="space-y-4">
          <ProTable
            tableId="settings-dict-intercept"
            data={interceptRows}
            columns={standardColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索物流拦截原因..."
            csvFileName="qiangsheng_intercept_dicts.csv"
            onRowClick={(r) => setSelectedDict(r)}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="线下体验店与 POS 终端编码对照字典"
                description="实时同步基础中心 3 家体验店 O2O 编码与默认回退大仓"
                extra={<Store className="size-4 text-[#1664FF]" />}
                bordered
              />
              <CardContent className="space-y-2.5 pt-3.5 text-xs">
                {storeOutlets.map((st) => (
                  <div
                    key={st.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 p-2.5"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{st.name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        门店码 {st.code} · 终端 {st.terminalCode} · 店仓 {st.physicalWarehouseId}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill tone="special" size="sm">回退 {st.fallbackCentralWarehouseId}</StatusPill>
                      <StatusPill tone={st.o2oEnabled ? 'success' : 'neutral'} size="sm">
                        {st.o2oEnabled ? 'O2O开启' : '暂停'}
                      </StatusPill>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="物流承运商外部平台编码映射"
                description="用于向天猫/京东/抖音回传标准物流编码与拦截指令路由"
                extra={<Truck className="size-4 text-[#1664FF]" />}
                bordered
              />
              <CardContent className="space-y-2.5 pt-3.5 text-xs">
                {carriers.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-slate-200/80 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-900">
                        {c.name} <span className="font-mono text-slate-400">({c.code})</span>
                      </span>
                      <StatusPill tone={c.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm">
                        {c.status === 'ACTIVE' ? '合作中' : '停用'}
                      </StatusPill>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {Object.entries(c.platformCodeMap).map(([plat, extCode]) => (
                        <span
                          key={plat}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600"
                        >
                          {plat}: {extCode}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* 新增 / 编辑字典弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingDraft?.id ? '编辑业务字典项' : '新增自定义业务字典项'}</DialogTitle>
            <DialogDescription>
              保存后实时写入主数据字典，立即在订单 Hold、门店拒单与售后创建弹窗下拉框中生效。
            </DialogDescription>
          </DialogHeader>
          {editingDraft && (
            <DialogBody className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">字典分类</label>
                  <Select
                    value={editingDraft.category}
                    disabled={editingDraft.builtIn}
                    onValueChange={(val) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, category: val as ReasonDictCategory } : prev,
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(CATEGORY_META) as ReasonDictCategory[]).map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {CATEGORY_META[cat].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">字典编码（大写唯一）</label>
                  <Input
                    value={editingDraft.code}
                    disabled={editingDraft.builtIn}
                    onChange={(e) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, code: e.target.value.toUpperCase() } : prev,
                      )
                    }
                    placeholder="如 HOLD_VIP_CUSTOM"
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">中文显示名称</label>
                <Input
                  value={editingDraft.label}
                  onChange={(e) =>
                    setEditingDraft((prev) => (prev ? { ...prev, label: e.target.value } : prev))
                  }
                  placeholder="请输入下拉列表展示给运营人员的清晰文案"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">显示排序号</label>
                  <Input
                    type="number"
                    min={1}
                    value={editingDraft.sortOrder}
                    onChange={(e) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, sortOrder: Math.max(1, Number(e.target.value) || 1) } : prev,
                      )
                    }
                    className="font-mono tabular-nums"
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2">
                  <span className="text-xs font-medium text-slate-700">操作时强制填写备注</span>
                  <Switch
                    checked={editingDraft.requiresNote}
                    onCheckedChange={(checked) =>
                      setEditingDraft((prev) => (prev ? { ...prev, requiresNote: checked } : prev))
                    }
                  />
                </div>
              </div>

              {editingDraft.category === 'STORE_REJECT' && (
                <div className="flex items-center justify-between rounded-lg border border-amber-200/80 bg-amber-50/50 px-3 py-2.5">
                  <div>
                    <div className="text-xs font-semibold text-amber-900">
                      命中该拒单原因时自动上报门店实物报缺
                    </div>
                    <div className="text-[11px] text-amber-700">
                      联动库存中心生成 PhysicalStockoutAlert 防止后续重复路由至该门店
                    </div>
                  </div>
                  <Switch
                    checked={editingDraft.autoReportShortage}
                    onCheckedChange={(checked) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, autoReportShortage: checked } : prev,
                      )
                    }
                  />
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2">
                <span className="text-xs font-medium text-slate-700">启用状态</span>
                <Switch
                  checked={editingDraft.enabled}
                  onCheckedChange={(checked) =>
                    setEditingDraft((prev) => (prev ? { ...prev, enabled: checked } : prev))
                  }
                />
              </div>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveDraft}>
              保存字典项
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 字典详情与引用单据抽屉 */}
      <DetailDrawer
        open={Boolean(selectedDict)}
        onOpenChange={(open) => {
          if (!open) setSelectedDict(null);
        }}
        size="md"
        title={selectedDict?.label ?? '字典详情'}
        docNo={selectedDict?.code}
        status={
          selectedDict ? (
            <StatusPill tone={selectedDict.enabled ? 'success' : 'neutral'} size="sm">
              {selectedDict.enabled ? '启用中' : '已停用'}
            </StatusPill>
          ) : undefined
        }
      >
        {selectedDict && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
              <div>
                <div className="text-slate-400">字典分类</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {CATEGORY_META[selectedDict.category].label}
                </div>
              </div>
              <div>
                <div className="text-slate-400">内置属性</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {selectedDict.builtIn ? '系统内置（不可删除）' : '用户自定义'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">必填备注</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {selectedDict.requiresNote ? '是' : '否'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">自动报缺联动</div>
                <div className="mt-0.5 font-medium text-slate-900">
                  {selectedDict.category === 'STORE_REJECT'
                    ? selectedDict.autoReportShortage
                      ? '自动触发报缺'
                      : '不触发报缺'
                    : '不适用'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-slate-700">
                当前引用该字典的业务单据（{refDocsByCode.get(selectedDict.code)?.length ?? 0} 笔）
              </h4>
              {(refDocsByCode.get(selectedDict.code) ?? []).length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-slate-400">
                  当前暂无业务单据引用该字典项
                </div>
              ) : (
                <div className="space-y-1.5">
                  {(refDocsByCode.get(selectedDict.code) ?? []).map((doc) => (
                    <div
                      key={`${doc.docType}-${doc.docId}`}
                      className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2"
                    >
                      <DocLink
                        docNo={doc.docNo}
                        docRef={doc}
                        onOpen={(ref) => {
                          setSelectedDict(null);
                          pushDrawer({ ...ref });
                        }}
                      />
                      <span className="text-slate-500">{doc.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-slate-700">近期字典操作日志</h4>
              {auditLogs
                .filter((l) => l.action.includes('REASONDICT'))
                .slice(0, 5)
                .map((log) => (
                  <div key={log.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                    <div className="flex justify-between text-slate-500">
                      <span>{log.operator}</span>
                      <span className="font-mono tabular-nums">{formatDateTime(log.createdAt)}</span>
                    </div>
                    <div className="mt-1 text-slate-700">{log.summary}</div>
                  </div>
                ))}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
