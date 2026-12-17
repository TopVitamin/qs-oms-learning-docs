import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Grid2X2,
  List,
  MapPinned,
  Plus,
  Trash2,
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
  SegmentedControl,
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
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { RegionalWarehouse, RegionWarehouseRule } from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  updateAuxiliaryMaster,
} from './foundationUtils';

interface RegionalWhForm {
  id?: string;
  code: string;
  name: string;
  shopIds: string[];
  coveredProvincesText: string;
  judgeMode: RegionalWarehouse['judgeMode'];
  status: RegionalWarehouse['status'];
}

interface MappingRuleForm {
  id?: string;
  regionalWarehouseId: string;
  shopId: string;
  province: string;
  city: string;
  logicalWarehouseId: string;
  priority: string;
  estimatedTransitHours: string;
  judgeMode: RegionWarehouseRule['judgeMode'];
}

const ALL_SHOP_VALUE = '__ALL_SHOPS__';

const JUDGE_MODE_META: Record<
  RegionalWarehouse['judgeMode'],
  { label: string; short: string; tone: 'info' | 'special' }
> = {
  PRIORITY_FIRST: { label: '优先级优先 (PRIORITY_FIRST)', short: '优先级优先', tone: 'info' },
  DEPTH_FIRST: { label: '库存深度优先 (DEPTH_FIRST)', short: '深度优先', tone: 'special' },
};

export default function RegionalWarehousesPage() {
  const regionalWarehouses = useOmsStore((s) => s.master.regionalWarehouses);
  const regionWarehouseRules = useOmsStore((s) => s.master.regionWarehouseRules);
  const shops = useOmsStore((s) => s.master.shops);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<'regional' | 'matrix'>('regional');
  const [matrixView, setMatrixView] = useState<'table' | 'cards'>('table');

  // 筛选态
  const [rwSearch, setRwSearch] = useState('');
  const [rwFilters, setRwFilters] = useState<Record<string, unknown>>({});
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleFilters, setRuleFilters] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [drawerRwId, setDrawerRwId] = useState<string | null>(null);

  // 区域仓弹窗
  const [rwDialogOpen, setRwDialogOpen] = useState(false);
  const [rwForm, setRwForm] = useState<RegionalWhForm>({
    code: '',
    name: '',
    shopIds: ['SHOP-TM-01', 'SHOP-JD-01'],
    coveredProvincesText: '浙江省, 江苏省, 上海市',
    judgeMode: 'PRIORITY_FIRST',
    status: 'ACTIVE',
  });

  // 对照规则弹窗
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState<MappingRuleForm>({
    regionalWarehouseId: regionalWarehouses[0]?.id ?? 'RW-EC',
    shopId: ALL_SHOP_VALUE,
    province: '浙江省',
    city: '',
    logicalWarehouseId: 'LW-EC-SH-GOOD',
    priority: '1',
    estimatedTransitHours: '18',
    judgeMode: 'PRIORITY_FIRST',
  });

  const shopNameMap = useMemo(
    () => new Map(shops.map((s) => [s.id, s.name])),
    [shops],
  );
  const lwMap = useMemo(
    () => new Map(logicalWarehouses.map((l) => [l.id, l])),
    [logicalWarehouses],
  );
  const pwNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );
  const rwNameMap = useMemo(
    () => new Map(regionalWarehouses.map((r) => [r.id, r.name])),
    [regionalWarehouses],
  );

  const sellableLogicals = useMemo(
    () => logicalWarehouses.filter((l) => l.sellable),
    [logicalWarehouses],
  );

  const filteredRegional = useMemo(() => {
    const kw = rwSearch.trim().toLowerCase();
    return regionalWarehouses.filter((rw) => {
      if (
        kw &&
        !rw.code.toLowerCase().includes(kw) &&
        !rw.name.toLowerCase().includes(kw) &&
        !rw.coveredProvinces.some((p) => p.includes(kw))
      ) {
        return false;
      }
      if (rwFilters.judgeMode && rw.judgeMode !== rwFilters.judgeMode) return false;
      if (rwFilters.status && rw.status !== rwFilters.status) return false;
      return true;
    });
  }, [regionalWarehouses, rwFilters, rwSearch]);

  const filteredRules = useMemo(() => {
    const kw = ruleSearch.trim().toLowerCase();
    return [...regionWarehouseRules]
      .filter((r) => {
        if (
          kw &&
          !r.province.toLowerCase().includes(kw) &&
          !(r.city ?? '').toLowerCase().includes(kw) &&
          !(lwMap.get(r.logicalWarehouseId)?.name ?? r.logicalWarehouseId)
            .toLowerCase()
            .includes(kw)
        ) {
          return false;
        }
        if (ruleFilters.regionalWarehouseId && r.regionalWarehouseId !== ruleFilters.regionalWarehouseId) {
          return false;
        }
        if (ruleFilters.physicalWarehouseId && r.physicalWarehouseId !== ruleFilters.physicalWarehouseId) {
          return false;
        }
        if (ruleFilters.judgeMode && r.judgeMode !== ruleFilters.judgeMode) return false;
        return true;
      })
      .sort((a, b) => a.province.localeCompare(b.province, 'zh-CN') || a.priority - b.priority);
  }, [lwMap, regionWarehouseRules, ruleFilters, ruleSearch]);

  // 省份分组矩阵视图数据
  const provinceMatrixGroups = useMemo(() => {
    const map = new Map<string, RegionWarehouseRule[]>();
    for (const r of filteredRules) {
      const key = r.city ? `${r.province} · ${r.city}` : r.province;
      const list = map.get(key) ?? [];
      list.push(r);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([area, list]) => ({
      area,
      rules: list.sort((a, b) => a.priority - b.priority),
    }));
  }, [filteredRules]);

  // ============== 区域仓 CRUD ==============

  const openCreateRw = () => {
    setRwForm({
      code: `RW-CUSTOM-${String(regionalWarehouses.length + 1).padStart(2, '0')}`,
      name: '',
      shopIds: ['SHOP-TM-01', 'SHOP-JD-01', 'SHOP-DY-01'],
      coveredProvincesText: '四川省, 重庆市, 云南省, 贵州省',
      judgeMode: 'PRIORITY_FIRST',
      status: 'ACTIVE',
    });
    setRwDialogOpen(true);
  };

  const openEditRw = (rw: RegionalWarehouse) => {
    setRwForm({
      id: rw.id,
      code: rw.code,
      name: rw.name,
      shopIds: [...rw.shopIds],
      coveredProvincesText: rw.coveredProvinces.join(', '),
      judgeMode: rw.judgeMode,
      status: rw.status,
    });
    setRwDialogOpen(true);
  };

  const handleSaveRw = () => {
    if (!rwForm.code.trim() || !rwForm.name.trim()) return;
    const provinces = rwForm.coveredProvincesText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const record: RegionalWarehouse = {
      id: rwForm.id ?? `RW-${Date.now()}`,
      code: rwForm.code.trim().toUpperCase(),
      name: rwForm.name.trim(),
      shopIds: rwForm.shopIds.length > 0 ? rwForm.shopIds : ['SHOP-TM-01'],
      coveredProvinces: provinces.length > 0 ? provinces : ['上海市'],
      judgeMode: rwForm.judgeMode,
      status: rwForm.status,
    };

    updateAuxiliaryMaster(
      (m) => {
        const exists = m.regionalWarehouses.some((item) => item.id === record.id);
        return {
          ...m,
          regionalWarehouses: exists
            ? m.regionalWarehouses.map((item) => (item.id === record.id ? record : item))
            : [record, ...m.regionalWarehouses],
        };
      },
      {
        action: 'MASTER_UPSERT_REGIONAL_WAREHOUSE',
        summary: `${rwForm.id ? '更新' : '新增'}区域仓 ${record.name}（覆盖 ${record.coveredProvinces.length} 省）`,
      },
    );
    pushToast({
      tone: 'success',
      title: rwForm.id ? '区域仓已更新' : '已新增区域仓',
      description: `${record.name}（${JUDGE_MODE_META[record.judgeMode].short}）已保存并持久化`,
    });
    setRwDialogOpen(false);
  };

  const handleToggleRwMode = (rw: RegionalWarehouse) => {
    const nextMode: RegionalWarehouse['judgeMode'] =
      rw.judgeMode === 'PRIORITY_FIRST' ? 'DEPTH_FIRST' : 'PRIORITY_FIRST';
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regionalWarehouses: m.regionalWarehouses.map((item) =>
          item.id === rw.id ? { ...item, judgeMode: nextMode } : item,
        ),
        regionWarehouseRules: m.regionWarehouseRules.map((rule) =>
          rule.regionalWarehouseId === rw.id ? { ...rule, judgeMode: nextMode } : rule,
        ),
      }),
      {
        action: 'MASTER_SWITCH_REGIONAL_MODE',
        summary: `切换区域仓「${rw.name}」判定模式为 ${nextMode}`,
      },
    );
    pushToast({
      tone: 'success',
      title: '判定模式已切换',
      description: `「${rw.name}」及其下属对照规则已同步切换为「${JUDGE_MODE_META[nextMode].short}」`,
    });
  };

  const handleToggleRwStatus = (rw: RegionalWarehouse) => {
    const nextStatus: RegionalWarehouse['status'] = rw.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regionalWarehouses: m.regionalWarehouses.map((item) =>
          item.id === rw.id ? { ...item, status: nextStatus } : item,
        ),
      }),
      {
        action: 'MASTER_TOGGLE_REGIONAL_WAREHOUSE',
        summary: `${nextStatus === 'ACTIVE' ? '启用' : '停用'}区域仓「${rw.name}」`,
      },
    );
    pushToast({
      tone: 'success',
      title: nextStatus === 'ACTIVE' ? `已启用「${rw.name}」` : `已停用「${rw.name}」`,
    });
  };

  // ============== 对照映射规则 CRUD ==============

  const openCreateRule = () => {
    setRuleForm({
      regionalWarehouseId: regionalWarehouses[0]?.id ?? 'RW-EC',
      shopId: ALL_SHOP_VALUE,
      province: '浙江省',
      city: '',
      logicalWarehouseId: sellableLogicals[0]?.id ?? 'LW-EC-SH-GOOD',
      priority: '1',
      estimatedTransitHours: '18',
      judgeMode: 'PRIORITY_FIRST',
    });
    setRuleDialogOpen(true);
  };

  const handleSaveRule = () => {
    if (!ruleForm.province.trim() || !ruleForm.logicalWarehouseId) return;
    const lw = lwMap.get(ruleForm.logicalWarehouseId);
    const record: RegionWarehouseRule = {
      id: ruleForm.id ?? `RWR-${Date.now()}`,
      regionalWarehouseId: ruleForm.regionalWarehouseId,
      shopId: ruleForm.shopId === ALL_SHOP_VALUE ? undefined : ruleForm.shopId,
      province: ruleForm.province.trim(),
      city: ruleForm.city.trim() || undefined,
      logicalWarehouseId: ruleForm.logicalWarehouseId,
      physicalWarehouseId: lw?.physicalWarehouseId ?? 'WH-EC-SH',
      priority: Math.max(1, Number(ruleForm.priority) || 1),
      estimatedTransitHours: Math.max(1, Number(ruleForm.estimatedTransitHours) || 18),
      judgeMode: ruleForm.judgeMode,
    };

    updateAuxiliaryMaster(
      (m) => {
        const exists = m.regionWarehouseRules.some((r) => r.id === record.id);
        return {
          ...m,
          regionWarehouseRules: exists
            ? m.regionWarehouseRules.map((r) => (r.id === record.id ? record : r))
            : [record, ...m.regionWarehouseRules],
        };
      },
      {
        action: 'MASTER_UPSERT_REGION_RULE',
        summary: `配置区域仓对照：${record.province}${record.city ?? ''} → ${lw?.name ?? record.logicalWarehouseId}（P${record.priority}）`,
      },
    );
    pushToast({
      tone: 'success',
      title: '区域对照映射已生效',
      description: `寻仓引擎已实时读取 ${record.province} 的最新优先级配置（P${record.priority}）`,
    });
    setRuleDialogOpen(false);
  };

  const handleAdjustRulePriority = (rule: RegionWarehouseRule, delta: number) => {
    const nextPriority = Math.max(1, rule.priority + delta);
    if (nextPriority === rule.priority) return;
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regionWarehouseRules: m.regionWarehouseRules.map((r) =>
          r.id === rule.id ? { ...r, priority: nextPriority } : r,
        ),
      }),
      {
        action: 'MASTER_ADJUST_RULE_PRIORITY',
        summary: `调整 ${rule.province} → ${rule.logicalWarehouseId} 优先级为 P${nextPriority}`,
      },
    );
    pushToast({
      tone: 'success',
      title: `优先级已更新为 P${nextPriority}`,
      description: `${rule.province}（${lwMap.get(rule.logicalWarehouseId)?.name ?? rule.logicalWarehouseId}）实时生效`,
    });
  };

  const handleToggleRuleMode = (rule: RegionWarehouseRule) => {
    const nextMode: RegionWarehouseRule['judgeMode'] =
      rule.judgeMode === 'PRIORITY_FIRST' ? 'DEPTH_FIRST' : 'PRIORITY_FIRST';
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regionWarehouseRules: m.regionWarehouseRules.map((r) =>
          r.id === rule.id ? { ...r, judgeMode: nextMode } : r,
        ),
      }),
      {
        action: 'MASTER_SWITCH_RULE_MODE',
        summary: `切换对照规则 ${rule.id} 判定模式为 ${nextMode}`,
      },
    );
    pushToast({
      tone: 'info',
      title: `已切换为${JUDGE_MODE_META[nextMode].short}`,
    });
  };

  const handleDeleteRule = (rule: RegionWarehouseRule) => {
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        regionWarehouseRules: m.regionWarehouseRules.filter((r) => r.id !== rule.id),
      }),
      {
        action: 'MASTER_DELETE_REGION_RULE',
        summary: `解绑区域对照规则 ${rule.province} → ${rule.logicalWarehouseId}`,
      },
    );
    pushToast({
      tone: 'success',
      title: '已解绑对照规则',
      description: `${rule.province} → ${lwMap.get(rule.logicalWarehouseId)?.name ?? rule.logicalWarehouseId}`,
    });
  };

  // ============== 列定义 ==============

  const regionalColumns = useMemo<ColumnDef<RegionalWarehouse>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '区域仓编码',
        size: 138,
        meta: { mono: true, headerLabel: '区域仓编码' },
      },
      {
        accessorKey: 'name',
        header: '区域仓群名称',
        size: 210,
        meta: { headerLabel: '区域仓名称' },
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        id: 'coveredProvinces',
        header: '覆盖省份',
        size: 260,
        meta: {
          headerLabel: '覆盖省份',
          csvFormatter: (r: RegionalWarehouse) => r.coveredProvinces.join('、'),
        },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.coveredProvinces.slice(0, 5).map((pv) => (
              <StatusPill key={pv} tone="neutral" size="sm">
                {pv}
              </StatusPill>
            ))}
            {row.original.coveredProvinces.length > 5 && (
              <StatusPill tone="info" size="sm">
                +{row.original.coveredProvinces.length - 5} 省
              </StatusPill>
            )}
          </div>
        ),
      },
      {
        id: 'shopCount',
        header: '适用店铺数',
        size: 108,
        meta: { numeric: true, headerLabel: '适用店铺数' },
        accessorFn: (r) => r.shopIds.length,
        cell: ({ row }) => `${row.original.shopIds.length} 家店铺`,
      },
      {
        accessorKey: 'judgeMode',
        header: '寻仓判定模式',
        size: 158,
        meta: { headerLabel: '判定模式' },
        cell: ({ row }) => {
          const meta = JUDGE_MODE_META[row.original.judgeMode];
          return (
            <div className="flex items-center gap-1.5" data-stop-row-click="true">
              <StatusPill tone={meta.tone} size="sm">
                {meta.short}
              </StatusPill>
              <button
                type="button"
                title="切换判定模式"
                onClick={() => handleToggleRwMode(row.original)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
              >
                <ArrowLeftRight className="size-3" />
              </button>
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 108,
        meta: { headerLabel: '状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleToggleRwStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '生效中' : '已停用'}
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
                onClick: () => openEditRw(row.original),
              },
              {
                key: 'matrix',
                label: '矩阵',
                onClick: () => setDrawerRwId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const ruleColumns = useMemo<ColumnDef<RegionWarehouseRule>[]>(
    () => [
      {
        accessorKey: 'province',
        header: '覆盖省市',
        size: 140,
        meta: { headerLabel: '覆盖省市' },
        cell: ({ row }) => (
          <div>
            <span className="font-medium text-slate-900">{row.original.province}</span>
            {row.original.city && (
              <span className="ml-1.5 text-xs text-[#1664FF]">{row.original.city}</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'regionalWarehouseId',
        header: '归属区域仓群',
        size: 175,
        meta: { headerLabel: '区域仓群' },
        cell: ({ row }) =>
          (row.original.regionalWarehouseId && rwNameMap.get(row.original.regionalWarehouseId)) ||
          '全局兜底',
      },
      {
        accessorKey: 'shopId',
        header: '限定店铺',
        size: 145,
        meta: { headerLabel: '限定店铺' },
        cell: ({ row }) =>
          row.original.shopId ? (
            shopNameMap.get(row.original.shopId) ?? row.original.shopId
          ) : (
            <StatusPill tone="neutral" size="sm">全部店铺通用</StatusPill>
          ),
      },
      {
        accessorKey: 'logicalWarehouseId',
        header: '目标逻辑仓 / 实体仓',
        size: 215,
        meta: { headerLabel: '目标逻辑仓' },
        cell: ({ row }) => {
          const lw = lwMap.get(row.original.logicalWarehouseId);
          return (
            <div>
              <div className="font-medium text-slate-900">
                {lw?.name ?? row.original.logicalWarehouseId}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                {pwNameMap.get(row.original.physicalWarehouseId) ?? row.original.physicalWarehouseId}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'priority',
        header: '发货优先级',
        size: 124,
        meta: { align: 'center', headerLabel: '发货优先级' },
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1" data-stop-row-click="true">
            <StatusPill
              tone={row.original.priority === 1 ? 'success' : 'info'}
              size="sm"
            >
              P{row.original.priority}
            </StatusPill>
            <button
              type="button"
              aria-label="提高优先级"
              onClick={() => handleAdjustRulePriority(row.original, -1)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
            >
              <ArrowUp className="size-3" />
            </button>
            <button
              type="button"
              aria-label="降低优先级"
              onClick={() => handleAdjustRulePriority(row.original, 1)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
            >
              <ArrowDown className="size-3" />
            </button>
          </div>
        ),
      },
      {
        accessorKey: 'estimatedTransitHours',
        header: '预计送达时效',
        size: 112,
        meta: { numeric: true, headerLabel: '预计时效(h)' },
        cell: ({ row }) => `${row.original.estimatedTransitHours} 小时`,
      },
      {
        accessorKey: 'judgeMode',
        header: '判定模式',
        size: 142,
        meta: { headerLabel: '判定模式' },
        cell: ({ row }) => {
          const meta = JUDGE_MODE_META[row.original.judgeMode];
          return (
            <button
              type="button"
              onClick={() => handleToggleRuleMode(row.original)}
              title="点击切换判定模式"
              className="inline-flex items-center gap-1"
              data-stop-row-click="true"
            >
              <StatusPill tone={meta.tone} size="sm">
                {meta.short}
              </StatusPill>
              <ArrowLeftRight className="size-3 text-slate-400" />
            </button>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        size: 80,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <div className="flex justify-start" data-stop-row-click="true">
            <Button
              size="xs"
              variant="ghost"
              className="text-rose-600 hover:bg-rose-50"
              onClick={() => handleDeleteRule(row.original)}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ),
      },
    ],
    [lwMap, pwNameMap, rwNameMap, shopNameMap],
  );

  const rwFilterFields: FilterFieldConfig[] = [
    {
      key: 'judgeMode',
      label: '判定模式',
      type: 'select',
      options: [
        { label: '优先级优先', value: 'PRIORITY_FIRST' },
        { label: '库存深度优先', value: 'DEPTH_FIRST' },
      ],
    },
    {
      key: 'status',
      label: '状态',
      type: 'select',
      options: [
        { label: '生效中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const ruleFilterFields: FilterFieldConfig[] = [
    {
      key: 'regionalWarehouseId',
      label: '区域仓群',
      type: 'select',
      options: regionalWarehouses.map((r) => ({ label: r.name, value: r.id })),
    },
    {
      key: 'physicalWarehouseId',
      label: '发货实体仓',
      type: 'select',
      options: physicalWarehouses.map((w) => ({ label: w.name, value: w.id })),
    },
    {
      key: 'judgeMode',
      label: '判定模式',
      type: 'select',
      options: [
        { label: '优先级优先', value: 'PRIORITY_FIRST' },
        { label: '库存深度优先', value: 'DEPTH_FIRST' },
      ],
    },
  ];

  const drawerRw = regionalWarehouses.find((r) => r.id === drawerRwId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="区域仓与对照映射"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={openCreateRule}>
              <Plus className="size-3.5" />
              新增对照映射
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateRw}>
              <Plus className="size-3.5" />
              新增区域仓群
            </Button>
          </>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'regional' | 'matrix')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="regional" icon={<MapPinned />} badge={regionalWarehouses.length}>
            区域仓群覆盖省份
          </TabsTrigger>
          <TabsTrigger value="matrix" icon={<Grid2X2 />} badge={regionWarehouseRules.length}>
            店铺与逻辑仓优先级矩阵对照
          </TabsTrigger>
        </TabsList>

        <TabsContent value="regional">
          <ProTable
            tableId="foundation-regional-warehouses"
            data={filteredRegional}
            columns={regionalColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索区域仓编码、名称或覆盖省份..."
            searchValue={rwSearch}
            onSearchChange={setRwSearch}
            filterFields={rwFilterFields}
            filterValues={rwFilters}
            onFilterChange={setRwFilters}
            onResetFilters={() => {
              setRwSearch('');
              setRwFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_区域仓群档案.csv"
            onRowClick={(row) => setDrawerRwId(row.id)}
          />
        </TabsContent>

        <TabsContent value="matrix" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              调整同省市仓优先级（P1优先于P2）或切换判定模式后，寻仓引擎下次跑单即刻读取最新排序。
            </span>
            <SegmentedControl
              size="sm"
              ariaLabel="区域仓群视图切换"
              value={matrixView}
              onChange={setMatrixView}
              options={[
                { value: 'table', label: '规则台账视图', icon: <List /> },
                { value: 'cards', label: '省市优先级矩阵', icon: <Grid2X2 /> },
              ]}
            />
          </div>

          {matrixView === 'table' ? (
            <ProTable
              tableId="foundation-region-warehouse-rules"
              data={filteredRules}
              columns={ruleColumns}
              getRowId={(r) => r.id}
              searchPlaceholder="搜索覆盖省市或目标逻辑仓..."
              searchValue={ruleSearch}
              onSearchChange={setRuleSearch}
              filterFields={ruleFilterFields}
              filterValues={ruleFilters}
              onFilterChange={setRuleFilters}
              onResetFilters={() => {
                setRuleSearch('');
                setRuleFilters({});
              }}
              pinnedRight={['actions']}
              csvFileName="强盛科技_区域仓优先级对照矩阵.csv"
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {provinceMatrixGroups.map((group) => (
                <Card key={group.area}>
                  <CardHeader
                    bordered
                    title={group.area}
                    description={`共配置 ${group.rules.length} 级发货逻辑仓`}
                  />
                  <CardContent className="pt-3 space-y-2">
                    {group.rules.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <StatusPill tone={r.priority === 1 ? 'success' : 'info'} size="sm">
                              P{r.priority}
                            </StatusPill>
                            <span className="font-medium text-slate-800 truncate">
                              {lwMap.get(r.logicalWarehouseId)?.name ?? r.logicalWarehouseId}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            预计 {r.estimatedTransitHours}h · {JUDGE_MODE_META[r.judgeMode].short}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleAdjustRulePriority(r, -1)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
                            title="提高优先级"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustRulePriority(r, 1)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
                            title="降低优先级"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* 区域仓详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerRw)}
        onOpenChange={(open) => {
          if (!open) setDrawerRwId(null);
        }}
        size="md"
        title={drawerRw?.name ?? '区域仓详情'}
        docNo={drawerRw?.code}
        status={
          drawerRw && (
            <StatusPill tone={JUDGE_MODE_META[drawerRw.judgeMode].tone}>
              {JUDGE_MODE_META[drawerRw.judgeMode].short}
            </StatusPill>
          )
        }
      >
        {drawerRw && (
          <Tabs defaultValue="info">
            <TabsList variant="underline">
              <TabsTrigger value="info">区域仓信息</TabsTrigger>
              <TabsTrigger
                value="matrix"
                badge={
                  regionWarehouseRules.filter((r) => r.regionalWarehouseId === drawerRw.id).length
                }
              >
                逻辑仓优先级矩阵
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="info" className="space-y-3.5">
              <DrawerSection title="覆盖省市与适用店铺">
                <DrawerKvGrid
                  items={[
                    { label: '区域仓编码', value: drawerRw.code, mono: true },
                    { label: '判定模式', value: JUDGE_MODE_META[drawerRw.judgeMode].label },
                  ]}
                />
                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-400">覆盖省份</div>
                  <div className="flex flex-wrap gap-1.5">
                    {drawerRw.coveredProvinces.map((p) => (
                      <StatusPill key={p} tone="info" size="sm">
                        {p}
                      </StatusPill>
                    ))}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-400">绑定适用店铺</div>
                  <div className="flex flex-wrap gap-1.5">
                    {drawerRw.shopIds.map((sid) => (
                      <StatusPill key={sid} tone="neutral" size="sm">
                        {shopNameMap.get(sid) ?? sid}
                      </StatusPill>
                    ))}
                  </div>
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="matrix">
              <div className="space-y-2">
                {regionWarehouseRules
                  .filter((r) => r.regionalWarehouseId === drawerRw.id)
                  .sort((a, b) => a.province.localeCompare(b.province, 'zh-CN') || a.priority - b.priority)
                  .map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-900">
                          {rule.province}
                          {rule.city ? ` · ${rule.city}` : ''}
                        </span>
                        <span className="mx-2 text-slate-300">→</span>
                        <span className="text-slate-700">
                          {lwMap.get(rule.logicalWarehouseId)?.name ?? rule.logicalWarehouseId}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill tone={rule.priority === 1 ? 'success' : 'info'} size="sm">
                          P{rule.priority}
                        </StatusPill>
                        <span className="font-mono text-[11px] text-slate-400">
                          {rule.estimatedTransitHours}h
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </TabsContent>

            <TabsContent value="logs">
              <AuditLogList logs={foundationLogs} />
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>

      {/* 新增/编辑区域仓弹窗 */}
      <Dialog open={rwDialogOpen} onOpenChange={setRwDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{rwForm.id ? '编辑区域仓群' : '新增区域仓群'}</DialogTitle>
            <DialogDescription>定义大区履约覆盖省份、适用店铺范围与寻仓判定模式。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FormField label="区域仓编码" required>
                <Input
                  mono
                  value={rwForm.code}
                  onChange={(e) => setRwForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FormField>
              <FormField label="区域仓名称" required>
                <Input
                  value={rwForm.name}
                  onChange={(e) => setRwForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 西南川渝云贵履约区域仓群"
                />
              </FormField>
            </div>
            <FormField label="覆盖省份（用逗号分隔）" required>
              <Input
                value={rwForm.coveredProvincesText}
                onChange={(e) => setRwForm((p) => ({ ...p, coveredProvincesText: e.target.value }))}
                placeholder="例如 上海市, 浙江省, 江苏省"
              />
            </FormField>
            <FormField label="寻仓判定模式">
              <Select
                value={rwForm.judgeMode}
                onValueChange={(v) =>
                  setRwForm((p) => ({ ...p, judgeMode: v as RegionalWarehouse['judgeMode'] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PRIORITY_FIRST">优先级优先 (PRIORITY_FIRST)</SelectItem>
                  <SelectItem value="DEPTH_FIRST">库存深度优先 (DEPTH_FIRST)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="适用店铺范围">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                {shops.map((shop) => {
                  const checked = rwForm.shopIds.includes(shop.id);
                  return (
                    <label key={shop.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) =>
                          setRwForm((p) => ({
                            ...p,
                            shopIds: c
                              ? [...p.shopIds, shop.id]
                              : p.shopIds.filter((id) => id !== shop.id),
                          }))
                        }
                      />
                      <span className="truncate">{shop.name}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRwDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!rwForm.code.trim() || !rwForm.name.trim()}
              onClick={handleSaveRw}
            >
              保存区域仓
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增对照规则弹窗 */}
      <Dialog open={ruleDialogOpen} onOpenChange={setRuleDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>新增区域-逻辑仓对照映射</DialogTitle>
            <DialogDescription>
              为指定省市配置目标发货逻辑仓与优先级，实时介入智能寻仓就近评分。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="归属区域仓群">
              <Select
                value={ruleForm.regionalWarehouseId}
                onValueChange={(v) => setRuleForm((p) => ({ ...p, regionalWarehouseId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {regionalWarehouses.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="限定店铺（可选）">
              <Select
                value={ruleForm.shopId}
                onValueChange={(v) => setRuleForm((p) => ({ ...p, shopId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_SHOP_VALUE}>不限店铺（通用）</SelectItem>
                  {shops.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="覆盖省份" required>
              <Input
                value={ruleForm.province}
                onChange={(e) => setRuleForm((p) => ({ ...p, province: e.target.value }))}
                placeholder="例如 浙江省"
              />
            </FormField>
            <FormField label="覆盖城市（选填，留空匹配全省）">
              <Input
                value={ruleForm.city}
                onChange={(e) => setRuleForm((p) => ({ ...p, city: e.target.value }))}
                placeholder="例如 杭州市"
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="目标可售逻辑仓" required>
                <Select
                  value={ruleForm.logicalWarehouseId}
                  onValueChange={(v) => setRuleForm((p) => ({ ...p, logicalWarehouseId: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sellableLogicals.map((lw) => (
                      <SelectItem key={lw.id} value={lw.id}>
                        {lw.name}（{lw.code}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <FormField label="发货优先级（1最高）">
              <Input
                type="number"
                mono
                min={1}
                value={ruleForm.priority}
                onChange={(e) => setRuleForm((p) => ({ ...p, priority: e.target.value }))}
              />
            </FormField>
            <FormField label="预计履约时效（小时）">
              <Input
                type="number"
                mono
                min={1}
                value={ruleForm.estimatedTransitHours}
                onChange={(e) =>
                  setRuleForm((p) => ({ ...p, estimatedTransitHours: e.target.value }))
                }
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setRuleDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!ruleForm.province.trim()}
              onClick={handleSaveRule}
            >
              保存对照规则
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
