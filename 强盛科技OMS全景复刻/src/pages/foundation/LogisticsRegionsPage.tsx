import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Globe,
  MapPin,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  SearchInput,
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
import { formatCents } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { AdminRegionNode, ChannelPlatform, LogisticsCarrier } from '@/types';
import {
  AuditLogList,
  CARRIER_SERVICE_LABEL,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  PLATFORM_LABEL_MAP,
  updateAuxiliaryMaster,
  useFoundationDispatch,
} from './foundationUtils';

interface CarrierFormState {
  id?: string;
  code: string;
  name: string;
  serviceType: LogisticsCarrier['serviceType'];
  tmallCode: string;
  jdCode: string;
  douyinCode: string;
  wxCode: string;
  b2bCode: string;
  supportedWarehouseIds: string[];
  suspendedProvincesText: string;
  baseFreightYuan: string;
  extraKgFreightYuan: string;
  status: LogisticsCarrier['status'];
}

interface RegionNodeForm {
  code: string;
  name: string;
  level: AdminRegionNode['level'];
  parentCode: string | null;
  sortOrder: string;
  enabled: boolean;
}

const LEVEL_META: Record<
  AdminRegionNode['level'],
  { label: string; tone: 'special' | 'info' | 'neutral' | 'success' }
> = {
  PROVINCE: { label: '省/直辖市', tone: 'special' },
  CITY: { label: '地级市', tone: 'info' },
  DISTRICT: { label: '区/县', tone: 'neutral' },
  STREET: { label: '街道/镇', tone: 'success' },
};

export default function LogisticsRegionsPage() {
  const carriers = useOmsStore((s) => s.master.carriers);
  const regions = useOmsStore((s) => s.master.regions);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'carriers' | 'regions'>('carriers');

  // Tab1 物流筛选
  const [carrierSearch, setCarrierSearch] = useState('');
  const [carrierFilters, setCarrierFilters] = useState<Record<string, unknown>>({});
  const [drawerCarrierId, setDrawerCarrierId] = useState<string | null>(null);

  // Tab2 行政地区树状态
  const [regionSearch, setRegionSearch] = useState('');
  const [expandedCodes, setExpandedCodes] = useState<Set<string>>(
    () => new Set(['310000', '310100', '110000', '440000', '440300', '540000']),
  );
  const [selectedRegionCode, setSelectedRegionCode] = useState<string>('440000');

  // 物流弹窗
  const [carrierDialogOpen, setCarrierDialogOpen] = useState(false);
  const [carrierForm, setCarrierForm] = useState<CarrierFormState>({
    code: '',
    name: '',
    serviceType: 'EXPRESS',
    tmallCode: '',
    jdCode: '',
    douyinCode: '',
    wxCode: '',
    b2bCode: '',
    supportedWarehouseIds: ['WH-EC-SH', 'WH-NC-BJ', 'WH-SC-SZ'],
    suspendedProvincesText: '',
    baseFreightYuan: '10',
    extraKgFreightYuan: '3',
    status: 'ACTIVE',
  });

  // 行政地区新增弹窗
  const [regionDialogOpen, setRegionDialogOpen] = useState(false);
  const [regionForm, setRegionForm] = useState<RegionNodeForm>({
    code: '',
    name: '',
    level: 'DISTRICT',
    parentCode: '440300',
    sortOrder: '10',
    enabled: true,
  });

  const whNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );

  // 哪些省份当前被任意承运商列入停运黑名单
  const suspendedProvinceCarriers = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of carriers) {
      for (const pv of c.suspendedProvinces) {
        const list = map.get(pv) ?? [];
        list.push(c.name.split('（')[0]);
        map.set(pv, list);
      }
    }
    return map;
  }, [carriers]);

  const filteredCarriers = useMemo(() => {
    const kw = carrierSearch.trim().toLowerCase();
    return carriers.filter((c) => {
      if (
        kw &&
        !c.code.toLowerCase().includes(kw) &&
        !c.name.toLowerCase().includes(kw) &&
        !c.suspendedProvinces.some((p) => p.includes(kw))
      ) {
        return false;
      }
      if (carrierFilters.serviceType && c.serviceType !== carrierFilters.serviceType) return false;
      if (carrierFilters.status && c.status !== carrierFilters.status) return false;
      if (carrierFilters.hasSuspend === 'YES' && c.suspendedProvinces.length === 0) return false;
      return true;
    });
  }, [carrierFilters, carrierSearch, carriers]);

  // ============== 物流公司操作 ==============

  const openCreateCarrier = () => {
    setCarrierForm({
      code: `CAR-${carriers.length + 1}`,
      name: '',
      serviceType: 'EXPRESS',
      tmallCode: 'YTO',
      jdCode: 'YTO',
      douyinCode: 'yuantong',
      wxCode: 'YTO',
      b2bCode: 'YTO',
      supportedWarehouseIds: ['WH-EC-SH', 'WH-NC-BJ', 'WH-SC-SZ'],
      suspendedProvincesText: '',
      baseFreightYuan: '8',
      extraKgFreightYuan: '2.5',
      status: 'ACTIVE',
    });
    setCarrierDialogOpen(true);
  };

  const openEditCarrier = (c: LogisticsCarrier) => {
    setCarrierForm({
      id: c.id,
      code: c.code,
      name: c.name,
      serviceType: c.serviceType,
      tmallCode: c.platformCodeMap.TMALL ?? '',
      jdCode: c.platformCodeMap.JD ?? '',
      douyinCode: c.platformCodeMap.DOUYIN ?? '',
      wxCode: c.platformCodeMap.WECHAT_MINI ?? '',
      b2bCode: c.platformCodeMap.B2B_DEALER ?? '',
      supportedWarehouseIds: [...c.supportedWarehouseIds],
      suspendedProvincesText: c.suspendedProvinces.join(', '),
      baseFreightYuan: String(c.baseFreightCents / 100),
      extraKgFreightYuan: String(c.extraKgFreightCents / 100),
      status: c.status,
    });
    setCarrierDialogOpen(true);
  };

  const handleSaveCarrier = () => {
    if (!carrierForm.code.trim() || !carrierForm.name.trim()) return;
    const platformCodeMap: Partial<Record<ChannelPlatform, string>> = {};
    if (carrierForm.tmallCode.trim()) platformCodeMap.TMALL = carrierForm.tmallCode.trim();
    if (carrierForm.jdCode.trim()) platformCodeMap.JD = carrierForm.jdCode.trim();
    if (carrierForm.douyinCode.trim()) platformCodeMap.DOUYIN = carrierForm.douyinCode.trim();
    if (carrierForm.wxCode.trim()) platformCodeMap.WECHAT_MINI = carrierForm.wxCode.trim();
    if (carrierForm.b2bCode.trim()) platformCodeMap.B2B_DEALER = carrierForm.b2bCode.trim();

    const suspendedProvinces = carrierForm.suspendedProvincesText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const record: LogisticsCarrier = {
      id: carrierForm.id ?? `CAR-${carrierForm.code.trim().toUpperCase()}`,
      code: carrierForm.code.trim().toUpperCase(),
      name: carrierForm.name.trim(),
      serviceType: carrierForm.serviceType,
      platformCodeMap,
      supportedWarehouseIds: carrierForm.supportedWarehouseIds,
      suspendedProvinces,
      baseFreightCents: Math.max(0, Math.round((Number(carrierForm.baseFreightYuan) || 0) * 100)),
      extraKgFreightCents: Math.max(
        0,
        Math.round((Number(carrierForm.extraKgFreightYuan) || 0) * 100),
      ),
      status: carrierForm.status,
    };

    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'carrier',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: carrierForm.id
          ? `物流公司「${record.name}」配置已更新`
          : `已新增物流公司「${record.name}」`,
      },
    );
    if (res.ok) setCarrierDialogOpen(false);
  };

  const handleToggleCarrierStatus = (c: LogisticsCarrier) => {
    const nextStatus: LogisticsCarrier['status'] = c.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'carrier',
        record: { ...c, status: nextStatus } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextStatus === 'ACTIVE'
            ? `已恢复承运商「${c.name}」`
            : `已停用承运商「${c.name}」（物流匹配自动降级备选）`,
      },
    );
  };

  // ============== 行政地区树操作 ==============

  const selectedRegion = regions.find((r) => r.code === selectedRegionCode) ?? regions[0] ?? null;

  const childRegions = useMemo(() => {
    if (!selectedRegion) return [];
    return regions
      .filter((r) => r.parentCode === selectedRegion.code)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [regions, selectedRegion]);

  const openAddChildRegion = (parent: AdminRegionNode | null) => {
    const nextLevel: AdminRegionNode['level'] = !parent
      ? 'PROVINCE'
      : parent.level === 'PROVINCE'
        ? 'CITY'
        : parent.level === 'CITY'
          ? 'DISTRICT'
          : 'STREET';
    const baseCode = parent ? `${parent.code.slice(0, 4)}${String(regions.length + 1).padStart(2, '0')}` : '610000';
    setRegionForm({
      code: baseCode,
      name: '',
      level: nextLevel,
      parentCode: parent?.code ?? null,
      sortOrder: String(
        regions.filter((r) => r.parentCode === (parent?.code ?? null)).length + 1,
      ),
      enabled: true,
    });
    setRegionDialogOpen(true);
  };

  const handleSaveRegion = () => {
    if (!regionForm.code.trim() || !regionForm.name.trim()) return;
    const code = regionForm.code.trim();
    if (regions.some((r) => r.code === code)) {
      pushToast({
        tone: 'error',
        title: '行政区划编码重复',
        description: `编码 ${code} 已存在，请更换唯一行政编码`,
      });
      return;
    }
    const newNode: AdminRegionNode = {
      code,
      name: regionForm.name.trim(),
      level: regionForm.level,
      parentCode: regionForm.parentCode,
      sortOrder: Math.max(1, Number(regionForm.sortOrder) || 1),
      enabled: regionForm.enabled,
    };
    updateAuxiliaryMaster(
      (m) => ({ ...m, regions: [...m.regions, newNode] }),
      {
        action: 'MASTER_CREATE_REGION_NODE',
        summary: `新增行政区划节点 ${newNode.name}（${newNode.code} / ${newNode.level}）`,
      },
    );
    if (newNode.parentCode) {
      setExpandedCodes((prev) => new Set([...prev, newNode.parentCode!]));
    }
    pushToast({
      tone: 'success',
      title: '行政区划节点已添加',
      description: `${newNode.name}（${newNode.code}）已写入地区库`,
    });
    setRegionDialogOpen(false);
  };

  const handleToggleRegionEnabled = (node: AdminRegionNode) => {
    const nextVal = !node.enabled;
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regions: m.regions.map((r) => (r.code === node.code ? { ...r, enabled: nextVal } : r)),
      }),
      {
        action: 'MASTER_TOGGLE_REGION_NODE',
        summary: `${nextVal ? '启用' : '停用'}行政地区节点 ${node.name}（${node.code}）`,
      },
    );
    pushToast({
      tone: 'info',
      title: nextVal ? `已启用「${node.name}」` : `已停用「${node.name}」`,
    });
  };

  const handleDeleteRegion = (node: AdminRegionNode) => {
    const hasKids = regions.some((r) => r.parentCode === node.code);
    if (hasKids) {
      pushToast({
        tone: 'error',
        title: '存在下级区划节点',
        description: `「${node.name}」下存在子区划，请先删除全部下级节点`,
      });
      return;
    }
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regions: m.regions.filter((r) => r.code !== node.code),
      }),
      {
        action: 'MASTER_DELETE_REGION_NODE',
        summary: `删除行政地区节点 ${node.name}（${node.code}）`,
      },
    );
    pushToast({
      tone: 'success',
      title: `已删除「${node.name}」`,
    });
  };

  const renderRegionTree = (parentCode: string | null, depth = 0) => {
    const kw = regionSearch.trim().toLowerCase();
    const list = regions
      .filter((r) => r.parentCode === parentCode)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (list.length === 0) return null;

    return (
      <div className={depth > 0 ? 'ml-3.5 border-l border-slate-200/80 pl-2' : 'space-y-0.5'}>
        {list.map((node) => {
          const children = regions.filter((r) => r.parentCode === node.code);
          const hasChildren = children.length > 0;
          const matchesSelf =
            !kw ||
            node.name.toLowerCase().includes(kw) ||
            node.code.includes(kw);
          const matchesDescendant =
            kw.length > 0 &&
            regions.some(
              (r) =>
                (r.parentCode === node.code || r.code.startsWith(node.code.slice(0, 2))) &&
                (r.name.toLowerCase().includes(kw) || r.code.includes(kw)),
            );
          if (kw && !matchesSelf && !matchesDescendant) return null;

          const isExpanded = kw.length > 0 || expandedCodes.has(node.code);
          const isSelected = selectedRegion?.code === node.code;
          const suspendedBy = suspendedProvinceCarriers.get(node.name);

          return (
            <div key={node.code}>
              <div
                className={
                  isSelected
                    ? 'flex items-center justify-between gap-1 rounded-md bg-[#EEF4FF] px-2 py-1.5 text-xs font-medium text-[#1664FF]'
                    : 'flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-100/80'
                }
              >
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCodes((prev) => {
                          const next = new Set(prev);
                          if (next.has(node.code)) next.delete(node.code);
                          else next.add(node.code);
                          return next;
                        })
                      }
                      className="inline-flex size-4 shrink-0 items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {isExpanded ? (
                        <ChevronDown className="size-3" />
                      ) : (
                        <ChevronRight className="size-3" />
                      )}
                    </button>
                  ) : (
                    <span className="inline-block size-4 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedRegionCode(node.code)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className={!node.enabled ? 'line-through text-slate-400' : 'truncate'}>
                      {node.name}
                    </span>
                    <span className="font-mono text-[11.5px] text-slate-400">{node.code}</span>
                  </button>
                </div>
                {suspendedBy && suspendedBy.length > 0 && (
                  <StatusPill tone="danger" size="sm">
                    停运预警
                  </StatusPill>
                )}
              </div>
              {hasChildren && isExpanded && renderRegionTree(node.code, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  // ============== 物流列定义 ==============

  const carrierColumns = useMemo<ColumnDef<LogisticsCarrier>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '物流编码',
        size: 118,
        meta: { mono: true, headerLabel: '物流编码' },
      },
      {
        accessorKey: 'name',
        header: '物流服务商名称',
        size: 195,
        meta: { headerLabel: '物流名称' },
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        accessorKey: 'serviceType',
        header: '服务类型',
        size: 108,
        meta: { headerLabel: '服务类型' },
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.serviceType === 'INTRA_CITY' ? 'special' : 'info'}
            size="sm"
          >
            {CARRIER_SERVICE_LABEL[row.original.serviceType]}
          </StatusPill>
        ),
      },
      {
        id: 'platformMap',
        header: '平台物流代码映射',
        size: 245,
        meta: {
          headerLabel: '平台代码映射',
          csvFormatter: (r: LogisticsCarrier) =>
            Object.entries(r.platformCodeMap)
              .map(([k, v]) => `${k}:${v}`)
              .join('; '),
        },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {(Object.entries(row.original.platformCodeMap) as Array<[ChannelPlatform, string]>).map(
              ([plat, code]) => (
                <span
                  key={plat}
                  className="inline-flex items-center gap-1 rounded border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[11px]"
                >
                  <span className="text-slate-400">{PLATFORM_LABEL_MAP[plat]?.slice(0, 2)}</span>
                  <span className="font-mono font-medium text-slate-800">{code}</span>
                </span>
              ),
            )}
          </div>
        ),
      },
      {
        id: 'suspended',
        header: '停运区域黑名单',
        size: 165,
        meta: {
          headerLabel: '停运区域',
          csvFormatter: (r: LogisticsCarrier) => r.suspendedProvinces.join('、') || '全境通达',
        },
        cell: ({ row }) =>
          row.original.suspendedProvinces.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {row.original.suspendedProvinces.map((pv) => (
                <StatusPill key={pv} tone="danger" size="sm" dot>
                  停运：{pv}
                </StatusPill>
              ))}
            </div>
          ) : (
            <StatusPill tone="success" size="sm">
              全境正常通达
            </StatusPill>
          ),
      },
      {
        accessorKey: 'baseFreightCents',
        header: '首重 / 续重(kg)',
        size: 135,
        meta: { numeric: true, headerLabel: '首重续重运费' },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums">
            {formatCents(row.original.baseFreightCents)} / +
            {formatCents(row.original.extraKgFreightCents)}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 108,
        meta: { headerLabel: '启用状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleToggleCarrierStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '合作中' : '停用'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 120,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={2}
            items={[
              {
                key: 'edit',
                label: '编辑',
                tone: 'primary',
                onClick: () => openEditCarrier(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerCarrierId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const carrierFilterFields: FilterFieldConfig[] = [
    {
      key: 'serviceType',
      label: '服务类型',
      type: 'select',
      options: (Object.keys(CARRIER_SERVICE_LABEL) as LogisticsCarrier['serviceType'][]).map((k) => ({
        label: CARRIER_SERVICE_LABEL[k],
        value: k,
      })),
    },
    {
      key: 'hasSuspend',
      label: '停运状态',
      type: 'select',
      options: [{ label: '仅看含停运黑名单', value: 'YES' }],
    },
    {
      key: 'status',
      label: '合作状态',
      type: 'select',
      options: [
        { label: '合作中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const drawerCarrier = carriers.find((c) => c.id === drawerCarrierId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="物流公司与行政地区库"
        actions={
          activeTab === 'carriers' ? (
            <Button variant="primary" size="sm" onClick={openCreateCarrier}>
              <Plus className="size-3.5" />
              新增物流公司
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => openAddChildRegion(selectedRegion)}>
              <Plus className="size-3.5" />
              新增下级地区节点
            </Button>
          )
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'carriers' | 'regions')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="carriers" icon={<Truck />} badge={carriers.length}>
            物流公司与平台代码映射
          </TabsTrigger>
          <TabsTrigger value="regions" icon={<Globe />} badge={regions.length}>
            省市区行政地区树
          </TabsTrigger>
        </TabsList>

        <TabsContent value="carriers">
          <ProTable
            tableId="foundation-carriers"
            data={filteredCarriers}
            columns={carrierColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索物流编码、承运商名称或停运省份..."
            searchValue={carrierSearch}
            onSearchChange={setCarrierSearch}
            filterFields={carrierFilterFields}
            filterValues={carrierFilters}
            onFilterChange={setCarrierFilters}
            onResetFilters={() => {
              setCarrierSearch('');
              setCarrierFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_物流公司档案.csv"
            onRowClick={(row) => setDrawerCarrierId(row.id)}
          />
        </TabsContent>

        <TabsContent value="regions">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧可展开省市区行政地区树 */}
            <Card className="lg:col-span-4">
              <CardHeader
                bordered
                title="标准行政区划树"
                description={`共 ${regions.length} 个省/市/区县节点，支持逐级展开`}
                extra={
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-[#1664FF]"
                    onClick={() => openAddChildRegion(null)}
                  >
                    <Plus className="size-3.5" />
                    加省份
                  </Button>
                }
              />
              <CardContent className="pt-3 space-y-2.5">
                <SearchInput
                  inputSize="sm"
                  value={regionSearch}
                  onChange={(e) => setRegionSearch(e.target.value)}
                  onClear={() => setRegionSearch('')}
                  placeholder="快速检索省市区名称或6位国标码..."
                />
                <div className="max-h-[480px] overflow-y-auto pr-1">{renderRegionTree(null)}</div>
              </CardContent>
            </Card>

            {/* 右侧选中节点详情与下级区划表 */}
            <div className="lg:col-span-8 space-y-4">
              {selectedRegion && (
                <Card>
                  <CardHeader
                    bordered
                    title={
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="size-4 text-[#1664FF]" />
                        {selectedRegion.name}
                        <span className="font-mono text-xs text-slate-400">
                          {selectedRegion.code}
                        </span>
                      </span>
                    }
                    extra={
                      <div className="flex items-center gap-2">
                        <StatusPill tone={LEVEL_META[selectedRegion.level].tone} size="sm">
                          {LEVEL_META[selectedRegion.level].label}
                        </StatusPill>
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() => openAddChildRegion(selectedRegion)}
                        >
                          <Plus className="size-3" />
                          添加下级区划
                        </Button>
                      </div>
                    }
                  />
                  <CardContent className="pt-3.5 space-y-3">
                    {suspendedProvinceCarriers.get(selectedRegion.name) && (
                      <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/75 px-3 py-2.5 text-xs text-rose-800">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                        <div>
                          <strong>物流停运提示：</strong>
                          承运商「{suspendedProvinceCarriers.get(selectedRegion.name)?.join('、')}」当前已将该地区纳入停运黑名单，发往此地的订单将自动触发物流降级策略改派顺丰/京东。
                        </div>
                      </div>
                    )}

                    <DrawerKvGrid
                      cols={3}
                      items={[
                        { label: '国标区划代码', value: selectedRegion.code, mono: true },
                        { label: '行政层级', value: LEVEL_META[selectedRegion.level].label },
                        { label: '上级代码', value: selectedRegion.parentCode ?? '国家级根节点', mono: true },
                        { label: '同级排序', value: selectedRegion.sortOrder, mono: true },
                        { label: '下级节点数', value: `${childRegions.length} 个`, mono: true },
                        {
                          label: '启用状态',
                          value: (
                            <div className="flex items-center gap-2">
                              <Switch
                                size="sm"
                                checked={selectedRegion.enabled}
                                onCheckedChange={() => handleToggleRegionEnabled(selectedRegion)}
                              />
                              <span className="text-xs">
                                {selectedRegion.enabled ? '正常启用' : '已停用'}
                              </span>
                            </div>
                          ),
                        },
                      ]}
                    />
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader
                  bordered
                  title={`下级行政区划列表（${childRegions.length}）`}
                  description="用于订单地址解析、就近寻仓匹配与物流停运区域校核"
                />
                <CardContent className="pt-3">
                  {childRegions.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                      当前节点为末级区划，可点击右上角「添加下级区划」继续向下扩展街道/镇。
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/80 bg-slate-50/90 text-left text-[11px] font-medium text-slate-500">
                            <th className="px-3 py-2">国标代码</th>
                            <th className="px-3 py-2">地区名称</th>
                            <th className="px-3 py-2">层级</th>
                            <th className="px-3 py-2 text-right">排序</th>
                            <th className="px-3 py-2">启用</th>
                            <th className="px-3 py-2 text-left">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {childRegions.map((child) => (
                            <tr key={child.code} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono tabular-nums text-slate-600">
                                {child.code}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-900">
                                <button
                                  type="button"
                                  onClick={() => setSelectedRegionCode(child.code)}
                                  className="hover:text-[#1664FF] hover:underline"
                                >
                                  {child.name}
                                </button>
                              </td>
                              <td className="px-3 py-2">
                                <StatusPill tone={LEVEL_META[child.level].tone} size="sm">
                                  {LEVEL_META[child.level].label}
                                </StatusPill>
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">
                                {child.sortOrder}
                              </td>
                              <td className="px-3 py-2">
                                <Switch
                                  size="sm"
                                  checked={child.enabled}
                                  onCheckedChange={() => handleToggleRegionEnabled(child)}
                                />
                              </td>
                              <td className="px-3 py-2 text-left">
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="text-rose-600 hover:bg-rose-50"
                                  onClick={() => handleDeleteRegion(child)}
                                >
                                  <Trash2 className="size-3" />
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* 物流公司详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerCarrier)}
        onOpenChange={(open) => {
          if (!open) setDrawerCarrierId(null);
        }}
        size="md"
        title={drawerCarrier?.name ?? '物流公司详情'}
        docNo={drawerCarrier?.code}
        status={
          drawerCarrier && (
            <StatusPill tone={drawerCarrier.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
              {drawerCarrier.status === 'ACTIVE' ? '合作中' : '已停用'}
            </StatusPill>
          )
        }
        footer={
          drawerCarrier && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerCarrierId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditCarrier(drawerCarrier);
                  setDrawerCarrierId(null);
                }}
              >
                编辑物流与停运配置
              </Button>
            </div>
          )
        }
      >
        {drawerCarrier && (
          <Tabs defaultValue="basic">
            <TabsList variant="underline">
              <TabsTrigger value="basic">基础与运费</TabsTrigger>
              <TabsTrigger
                value="mapping"
                badge={Object.keys(drawerCarrier.platformCodeMap).length}
              >
                平台代码映射
              </TabsTrigger>
              <TabsTrigger value="warehouses" badge={drawerCarrier.supportedWarehouseIds.length}>
                合作仓与停运预警
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="basic">
              <DrawerSection title="物流基础档案">
                <DrawerKvGrid
                  items={[
                    { label: '内部编码', value: drawerCarrier.code, mono: true },
                    { label: '服务类型', value: CARRIER_SERVICE_LABEL[drawerCarrier.serviceType] },
                    { label: '首重运费(1kg)', value: formatCents(drawerCarrier.baseFreightCents), mono: true },
                    { label: '续重运费(/kg)', value: formatCents(drawerCarrier.extraKgFreightCents), mono: true },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="mapping">
              <DrawerSection title="各电商平台发货回传标准代码">
                <div className="divide-y divide-slate-100">
                  {(
                    Object.entries(drawerCarrier.platformCodeMap) as Array<[ChannelPlatform, string]>
                  ).map(([plat, code]) => (
                    <div key={plat} className="flex items-center justify-between py-2 text-xs">
                      <span className="text-slate-600">{PLATFORM_LABEL_MAP[plat]}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-900">
                        {code}
                      </span>
                    </div>
                  ))}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="warehouses" className="space-y-3.5">
              <DrawerSection title="停运黑名单省份（命中自动降级备选承运商）">
                {drawerCarrier.suspendedProvinces.length === 0 ? (
                  <p className="text-xs text-emerald-700">当前全境通达，无停运黑名单省份。</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {drawerCarrier.suspendedProvinces.map((pv) => (
                      <StatusPill key={pv} tone="danger" dot>
                        {pv}
                      </StatusPill>
                    ))}
                  </div>
                )}
              </DrawerSection>
              <DrawerSection title="合作揽收实体仓">
                <div className="flex flex-wrap gap-1.5">
                  {drawerCarrier.supportedWarehouseIds.map((wid) => (
                    <StatusPill key={wid} tone="info" size="sm">
                      {whNameMap.get(wid) ?? wid}
                    </StatusPill>
                  ))}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <AuditLogList logs={foundationLogs} />
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>

      {/* 新增/编辑物流公司弹窗 */}
      <Dialog open={carrierDialogOpen} onOpenChange={setCarrierDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{carrierForm.id ? '编辑物流公司' : '新增物流公司'}</DialogTitle>
            <DialogDescription>
              更新停运黑名单省份或平台代码映射后，策略中心「分物流匹配」将即刻生效并自动降级。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <FormField label="物流编码" required>
                <Input
                  mono
                  value={carrierForm.code}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FormField>
              <FormField label="服务商名称" required>
                <Input
                  value={carrierForm.name}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 圆通速递（标准件）"
                />
              </FormField>
              <FormField label="服务类型">
                <Select
                  value={carrierForm.serviceType}
                  onValueChange={(v) =>
                    setCarrierForm((p) => ({
                      ...p,
                      serviceType: v as LogisticsCarrier['serviceType'],
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CARRIER_SERVICE_LABEL) as LogisticsCarrier['serviceType'][]).map(
                      (k) => (
                        <SelectItem key={k} value={k}>
                          {CARRIER_SERVICE_LABEL[k]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <FormField label="天猫代码">
                <Input
                  mono
                  value={carrierForm.tmallCode}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, tmallCode: e.target.value }))}
                />
              </FormField>
              <FormField label="京东代码">
                <Input
                  mono
                  value={carrierForm.jdCode}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, jdCode: e.target.value }))}
                />
              </FormField>
              <FormField label="抖音代码">
                <Input
                  mono
                  value={carrierForm.douyinCode}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, douyinCode: e.target.value }))}
                />
              </FormField>
              <FormField label="小程序代码">
                <Input
                  mono
                  value={carrierForm.wxCode}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, wxCode: e.target.value }))}
                />
              </FormField>
              <FormField label="代发代码">
                <Input
                  mono
                  value={carrierForm.b2bCode}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, b2bCode: e.target.value }))}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <FormField label="首重运费（元）">
                <Input
                  type="number"
                  step="0.5"
                  mono
                  value={carrierForm.baseFreightYuan}
                  onChange={(e) => setCarrierForm((p) => ({ ...p, baseFreightYuan: e.target.value }))}
                />
              </FormField>
              <FormField label="续重运费（元/kg）">
                <Input
                  type="number"
                  step="0.5"
                  mono
                  value={carrierForm.extraKgFreightYuan}
                  onChange={(e) =>
                    setCarrierForm((p) => ({ ...p, extraKgFreightYuan: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="停运黑名单省份（逗号分隔）">
                <Input
                  value={carrierForm.suspendedProvincesText}
                  onChange={(e) =>
                    setCarrierForm((p) => ({ ...p, suspendedProvincesText: e.target.value }))
                  }
                  placeholder="例如 西藏自治区, 青海省"
                />
              </FormField>
            </div>

            <FormField label="支持揽收的实体仓">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                {physicalWarehouses.map((wh) => {
                  const checked = carrierForm.supportedWarehouseIds.includes(wh.id);
                  return (
                    <label key={wh.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) =>
                          setCarrierForm((p) => ({
                            ...p,
                            supportedWarehouseIds: c
                              ? [...p.supportedWarehouseIds, wh.id]
                              : p.supportedWarehouseIds.filter((id) => id !== wh.id),
                          }))
                        }
                      />
                      <span className="truncate">{wh.name}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCarrierDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!carrierForm.code.trim() || !carrierForm.name.trim()}
              onClick={handleSaveCarrier}
            >
              保存物流档案
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增行政区划节点弹窗 */}
      <Dialog open={regionDialogOpen} onOpenChange={setRegionDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>新增行政区划节点</DialogTitle>
            <DialogDescription>
              上级节点：{regionForm.parentCode ?? '国家级根节点（新增省级行政区）'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FormField label="国标6位行政代码" required>
              <Input
                mono
                value={regionForm.code}
                onChange={(e) => setRegionForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="行政区划名称" required>
              <Input
                value={regionForm.name}
                onChange={(e) => setRegionForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如 福田区 / 粤海街道"
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="行政层级">
                <Select
                  value={regionForm.level}
                  onValueChange={(v) =>
                    setRegionForm((p) => ({ ...p, level: v as AdminRegionNode['level'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(LEVEL_META) as AdminRegionNode['level'][]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {LEVEL_META[k].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="排序号">
                <Input
                  type="number"
                  mono
                  value={regionForm.sortOrder}
                  onChange={(e) => setRegionForm((p) => ({ ...p, sortOrder: e.target.value }))}
                />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRegionDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!regionForm.code.trim() || !regionForm.name.trim()}
              onClick={handleSaveRegion}
            >
              确认添加
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
