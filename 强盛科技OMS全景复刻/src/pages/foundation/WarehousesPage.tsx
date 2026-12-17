import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Boxes,
  Plus,
  Server,
  Share2,
  ShieldAlert,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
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
import { formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type {
  LogicalWarehouse,
  LogicalWarehouseType,
  PhysicalWarehouse,
  WarehouseType,
} from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  LOGICAL_TYPE_META,
  REGION_GROUP_LABEL,
  useFoundationDispatch,
  WAREHOUSE_TYPE_META,
} from './foundationUtils';

interface PhysicalWhForm {
  id?: string;
  code: string;
  externalWmsWarehouseCode: string;
  platformWarehouseCode: string;
  name: string;
  type: WarehouseType;
  regionGroup: PhysicalWarehouse['regionGroup'];
  province: string;
  city: string;
  address: string;
  zipCode: string;
  contactName: string;
  contactPhone: string;
  returnReceiverName: string;
  returnPhone: string;
  returnAddress: string;
  wmsEnabled: boolean;
  wmsVendorCode: string;
  dailyOutboundPalletCapacity: string;
  maxDailyOrderCapacity: string;
  defaultCarrierCode: string;
  status: PhysicalWarehouse['status'];
}

interface LogicalWhForm {
  id?: string;
  code: string;
  name: string;
  physicalWarehouseId: string;
  logicalType: LogicalWarehouseType;
  sellable: boolean;
  priority: string;
  dispatchPoolEnabled: boolean;
  status: LogicalWarehouse['status'];
}

export default function WarehousesPage() {
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const carriers = useOmsStore((s) => s.master.carriers);
  const logicalInventories = useOmsStore((s) => s.inventory.logicalInventories);
  const dispatchPools = useOmsStore((s) => s.inventory.dispatchPools);
  const externalSystems = useOmsStore((s) => s.ops.externalSystems);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'physical' | 'logical' | 'dispatch'>('physical');

  // Tab1 筛选
  const [pwSearch, setPwSearch] = useState('');
  const [pwFilters, setPwFilters] = useState<Record<string, unknown>>({});

  // Tab2 筛选
  const [lwTypeTab, setLwTypeTab] = useState<string>('ALL');
  const [lwSearch, setLwSearch] = useState('');
  const [lwFilters, setLwFilters] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [drawerPwId, setDrawerPwId] = useState<string | null>(null);

  // 实体仓弹窗
  const [pwDialogOpen, setPwDialogOpen] = useState(false);
  const [pwForm, setPwForm] = useState<PhysicalWhForm>({
    code: '',
    externalWmsWarehouseCode: '',
    platformWarehouseCode: '',
    name: '',
    type: 'REGIONAL_WAREHOUSE',
    regionGroup: 'EAST_CHINA',
    province: '浙江省',
    city: '杭州市',
    address: '',
    zipCode: '310000',
    contactName: '',
    contactPhone: '',
    returnReceiverName: '',
    returnPhone: '',
    returnAddress: '',
    wmsEnabled: true,
    wmsVendorCode: 'QS-WMS-NEW',
    dailyOutboundPalletCapacity: '25',
    maxDailyOrderCapacity: '8000',
    defaultCarrierCode: 'SF',
    status: 'ACTIVE',
  });

  // 逻辑仓弹窗（内置同实体仓单残次仓强校验报错展示）
  const [lwDialogOpen, setLwDialogOpen] = useState(false);
  const [lwErrorMsg, setLwErrorMsg] = useState<string | null>(null);
  const [lwForm, setLwForm] = useState<LogicalWhForm>({
    code: '',
    name: '',
    physicalWarehouseId: 'WH-EC-SH',
    logicalType: 'GOOD_SUPPLY',
    sellable: true,
    priority: '15',
    dispatchPoolEnabled: true,
    status: 'ACTIVE',
  });

  const pwNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );
  const carrierNameMap = useMemo(
    () => new Map(carriers.map((c) => [c.code, c.name])),
    [carriers],
  );

  // 汇总每个逻辑仓当前实时在库件数与可用件数
  const lwStockStatMap = useMemo(() => {
    const map = new Map<string, { onHand: number; available: number }>();
    for (const li of logicalInventories) {
      const cur = map.get(li.logicalWarehouseId) ?? { onHand: 0, available: 0 };
      cur.onHand += li.onHandQty;
      cur.available += li.availableQty;
      map.set(li.logicalWarehouseId, cur);
    }
    return map;
  }, [logicalInventories]);

  const filteredPhysical = useMemo(() => {
    const kw = pwSearch.trim().toLowerCase();
    return physicalWarehouses.filter((w) => {
      if (
        kw &&
        !w.code.toLowerCase().includes(kw) &&
        !w.name.toLowerCase().includes(kw) &&
        !w.city.toLowerCase().includes(kw) &&
        !w.contactName.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (pwFilters.type && w.type !== pwFilters.type) return false;
      if (pwFilters.regionGroup && w.regionGroup !== pwFilters.regionGroup) return false;
      if (pwFilters.wmsEnabled === 'ON' && !w.wmsEnabled) return false;
      if (pwFilters.wmsEnabled === 'OFF' && w.wmsEnabled) return false;
      return true;
    });
  }, [physicalWarehouses, pwFilters, pwSearch]);

  const filteredLogical = useMemo(() => {
    const kw = lwSearch.trim().toLowerCase();
    return logicalWarehouses.filter((lw) => {
      if (lwTypeTab !== 'ALL' && lw.logicalType !== lwTypeTab) return false;
      if (
        kw &&
        !lw.code.toLowerCase().includes(kw) &&
        !lw.name.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (lwFilters.physicalWarehouseId && lw.physicalWarehouseId !== lwFilters.physicalWarehouseId) {
        return false;
      }
      if (lwFilters.status && lw.status !== lwFilters.status) return false;
      return true;
    });
  }, [logicalWarehouses, lwFilters, lwSearch, lwTypeTab]);

  // 检测当前选中的实体仓是否已存在残次仓（用于表单内提前提醒，但提交仍实测走 engine 强校验！）
  const existingDefectiveInSelectedPw = useMemo(() => {
    return logicalWarehouses.find(
      (lw) =>
        lw.physicalWarehouseId === lwForm.physicalWarehouseId &&
        lw.logicalType === 'DEFECTIVE' &&
        lw.id !== lwForm.id,
    );
  }, [logicalWarehouses, lwForm.id, lwForm.physicalWarehouseId]);

  // ============== 实体仓操作 ==============

  const openCreatePhysical = () => {
    setPwForm({
      code: `WH-REG-${String(physicalWarehouses.length + 1).padStart(2, '0')}`,
      externalWmsWarehouseCode: `FLUX-HZ-0${physicalWarehouses.length + 1}`,
      platformWarehouseCode: `CN-HZ-0${physicalWarehouses.length + 1}`,
      name: '',
      type: 'REGIONAL_WAREHOUSE',
      regionGroup: 'EAST_CHINA',
      province: '浙江省',
      city: '杭州市',
      address: '',
      zipCode: '310051',
      contactName: '周致远',
      contactPhone: '0571-88901234',
      returnReceiverName: '强盛区域退货组',
      returnPhone: '0571-88901239',
      returnAddress: '',
      wmsEnabled: true,
      wmsVendorCode: `QS-WMS-0${physicalWarehouses.length + 1}`,
      dailyOutboundPalletCapacity: '20',
      maxDailyOrderCapacity: '8000',
      defaultCarrierCode: 'SF',
      status: 'ACTIVE',
    });
    setPwDialogOpen(true);
  };

  const openEditPhysical = (w: PhysicalWarehouse) => {
    setPwForm({
      id: w.id,
      code: w.code,
      externalWmsWarehouseCode: w.externalWmsWarehouseCode ?? '',
      platformWarehouseCode: w.platformWarehouseCode ?? '',
      name: w.name,
      type: w.type,
      regionGroup: w.regionGroup,
      province: w.province,
      city: w.city,
      address: w.address,
      zipCode: w.zipCode ?? '',
      contactName: w.contactName,
      contactPhone: w.contactPhone ?? '',
      returnReceiverName: w.returnReceiverName ?? '',
      returnPhone: w.returnPhone ?? '',
      returnAddress: w.returnAddress ?? w.address,
      wmsEnabled: w.wmsEnabled,
      wmsVendorCode: w.wmsVendorCode ?? '',
      dailyOutboundPalletCapacity: String(w.dailyOutboundPalletCapacity),
      maxDailyOrderCapacity: String(w.maxDailyOrderCapacity ?? 10000),
      defaultCarrierCode: w.defaultCarrierCode,
      status: w.status,
    });
    setPwDialogOpen(true);
  };

  const handleSavePhysical = () => {
    if (!pwForm.code.trim() || !pwForm.name.trim()) return;
    const existing = pwForm.id
      ? physicalWarehouses.find((w) => w.id === pwForm.id)
      : undefined;
    const record: PhysicalWarehouse = {
      id: pwForm.id ?? pwForm.code.trim().toUpperCase(),
      code: pwForm.code.trim().toUpperCase(),
      externalWmsWarehouseCode: pwForm.externalWmsWarehouseCode.trim() || undefined,
      platformWarehouseCode: pwForm.platformWarehouseCode.trim() || undefined,
      name: pwForm.name.trim(),
      type: pwForm.type,
      regionGroup: pwForm.regionGroup,
      province: pwForm.province.trim() || '上海市',
      city: pwForm.city.trim() || '上海市',
      address: pwForm.address.trim() || `${pwForm.province}${pwForm.city}`,
      zipCode: pwForm.zipCode.trim() || undefined,
      contactName: pwForm.contactName.trim() || '仓库主管',
      contactPhone: pwForm.contactPhone.trim() || undefined,
      returnReceiverName: pwForm.returnReceiverName.trim() || undefined,
      returnPhone: pwForm.returnPhone.trim() || undefined,
      returnAddress: pwForm.returnAddress.trim() || undefined,
      storeOutletId: existing?.storeOutletId,
      wmsEnabled: pwForm.wmsEnabled,
      wmsVendorCode: pwForm.wmsEnabled ? pwForm.wmsVendorCode.trim() || 'QS-WMS' : undefined,
      dailyOutboundPalletCapacity: Math.max(1, Number(pwForm.dailyOutboundPalletCapacity) || 20),
      maxDailyOrderCapacity: Math.max(100, Number(pwForm.maxDailyOrderCapacity) || 5000),
      maxConcurrentOrders: existing?.maxConcurrentOrders,
      acceptSlaMinutes: existing?.acceptSlaMinutes,
      defaultCarrierCode: pwForm.defaultCarrierCode,
      status: pwForm.status,
    };
    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'physicalWarehouse',
        record: record as unknown as Record<string, unknown>,
      },
      { successTitle: pwForm.id ? `实体仓「${record.name}」已更新` : `已新增实体仓「${record.name}」` },
    );
    if (res.ok) setPwDialogOpen(false);
  };

  const handleToggleWms = (w: PhysicalWarehouse) => {
    const nextVal = !w.wmsEnabled;
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'physicalWarehouse',
        record: { ...w, wmsEnabled: nextVal } as unknown as Record<string, unknown>,
      },
      {
        successTitle: nextVal
          ? `已开启「${w.name}」WMS自动对接`
          : `已关闭「${w.name}」WMS对接（切换为人工/POS作业）`,
      },
    );
  };

  const handleTogglePwStatus = (w: PhysicalWarehouse) => {
    const nextStatus: PhysicalWarehouse['status'] =
      w.status === 'ACTIVE' ? 'MAINTENANCE' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'physicalWarehouse',
        record: { ...w, status: nextStatus } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextStatus === 'ACTIVE'
            ? `实体仓「${w.name}」已恢复正常作业`
            : `实体仓「${w.name}」已切换为维护中（寻仓自动跳过）`,
      },
    );
  };

  // ============== 逻辑仓操作（含同实体仓单残次仓强校验） ==============

  const openCreateLogical = (presetType: LogicalWarehouseType = 'PROMO_RESERVE') => {
    setLwErrorMsg(null);
    setLwForm({
      code: `LW-CUSTOM-${String(logicalWarehouses.length + 1).padStart(2, '0')}`,
      name: '',
      physicalWarehouseId: physicalWarehouses[0]?.id ?? 'WH-EC-SH',
      logicalType: presetType,
      sellable: presetType !== 'DEFECTIVE',
      priority: presetType === 'DEFECTIVE' ? '99' : '25',
      dispatchPoolEnabled: presetType !== 'DEFECTIVE',
      status: 'ACTIVE',
    });
    setLwDialogOpen(true);
  };

  const openEditLogical = (lw: LogicalWarehouse) => {
    setLwErrorMsg(null);
    setLwForm({
      id: lw.id,
      code: lw.code,
      name: lw.name,
      physicalWarehouseId: lw.physicalWarehouseId,
      logicalType: lw.logicalType,
      sellable: lw.sellable,
      priority: String(lw.priority),
      dispatchPoolEnabled: Boolean(lw.dispatchPoolEnabled),
      status: lw.status,
    });
    setLwDialogOpen(true);
  };

  const handleSaveLogical = () => {
    setLwErrorMsg(null);
    if (!lwForm.code.trim() || !lwForm.name.trim()) {
      setLwErrorMsg('请填写逻辑仓编码与名称');
      return;
    }

    const record: LogicalWarehouse = {
      id: lwForm.id ?? lwForm.code.trim().toUpperCase(),
      code: lwForm.code.trim().toUpperCase(),
      name: lwForm.name.trim(),
      physicalWarehouseId: lwForm.physicalWarehouseId,
      logicalType: lwForm.logicalType,
      sellable: lwForm.logicalType === 'DEFECTIVE' ? false : lwForm.sellable,
      priority: Math.max(1, Number(lwForm.priority) || 20),
      dispatchPoolEnabled: lwForm.logicalType === 'DEFECTIVE' ? false : lwForm.dispatchPoolEnabled,
      status: lwForm.status,
    };

    // 真实调用 crudEngine 强校验：同实体仓严禁配置第 2 个 DEFECTIVE 残次仓！
    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'logicalWarehouse',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: lwForm.id ? `逻辑仓「${record.name}」已更新` : `已新增逻辑仓「${record.name}」`,
        errorTitle: '逻辑仓强校验拦截',
      },
    );

    if (!res.ok) {
      setLwErrorMsg(res.message);
      return;
    }
    setLwDialogOpen(false);
  };

  const handleToggleDispatchPool = (lw: LogicalWarehouse) => {
    const nextVal = !lw.dispatchPoolEnabled;
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'logicalWarehouse',
        record: { ...lw, dispatchPoolEnabled: nextVal } as unknown as Record<string, unknown>,
      },
      {
        successTitle: nextVal
          ? `已将「${lw.name}」纳入跨渠道调度共享池`
          : `已将「${lw.name}」移出调度共享池`,
      },
    );
  };

  // ============== 列定义 ==============

  const physicalColumns = useMemo<ColumnDef<PhysicalWarehouse>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '实体仓编码',
        size: 112,
        meta: { mono: true, headerLabel: '实体仓编码' },
      },
      {
        accessorKey: 'name',
        header: '实体仓名称 / 地区',
        size: 210,
        meta: { headerLabel: '实体仓名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">
              {row.original.province} {row.original.city} · 负责人 {row.original.contactName}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'type',
        header: '仓库类型',
        size: 112,
        meta: { headerLabel: '仓库类型' },
        cell: ({ row }) => {
          const meta = WAREHOUSE_TYPE_META[row.original.type];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'dailyOutboundPalletCapacity',
        header: '日出库托数上限',
        size: 132,
        meta: { numeric: true, headerLabel: '日出库上限(托)' },
        cell: ({ row }) => (
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {formatNumber(row.original.dailyOutboundPalletCapacity)} 托/日
          </span>
        ),
      },
      {
        accessorKey: 'wmsEnabled',
        header: 'WMS自动对接',
        size: 145,
        meta: { headerLabel: 'WMS对接' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.wmsEnabled}
              onCheckedChange={() => handleToggleWms(row.original)}
            />
            <div className="text-xs">
              <div className="font-medium text-slate-700">
                {row.original.wmsEnabled ? '已对接WMS' : 'POS/手工'}
              </div>
              {row.original.wmsVendorCode && (
                <div className="font-mono text-[11.5px] text-slate-400">
                  {row.original.wmsVendorCode}
                </div>
              )}
            </div>
          </div>
        ),
      },
      {
        id: 'logicalBreakdown',
        header: '逻辑仓切分（正/备/次）',
        size: 160,
        meta: { headerLabel: '下属逻辑仓' },
        cell: ({ row }) => {
          const subs = logicalWarehouses.filter((l) => l.physicalWarehouseId === row.original.id);
          const good = subs.filter((l) => l.logicalType === 'GOOD_SUPPLY').length;
          const promo = subs.filter((l) => l.logicalType === 'PROMO_RESERVE').length;
          const def = subs.filter((l) => l.logicalType === 'DEFECTIVE').length;
          return (
            <div className="flex items-center gap-1 text-[11px] tabular-nums">
              <StatusPill tone="success" size="sm">正 {good}</StatusPill>
              <StatusPill tone="special" size="sm">备 {promo}</StatusPill>
              <StatusPill tone="danger" size="sm">次 {def}</StatusPill>
            </div>
          );
        },
      },
      {
        accessorKey: 'defaultCarrierCode',
        header: '默认物流',
        size: 118,
        meta: { headerLabel: '默认承运商' },
        cell: ({ row }) =>
          carrierNameMap.get(row.original.defaultCarrierCode)?.split('（')[0] ??
          row.original.defaultCarrierCode,
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 112,
        meta: { headerLabel: '仓库状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleTogglePwStatus(row.original)}
            />
            <StatusPill
              tone={row.original.status === 'ACTIVE' ? 'success' : 'warning'}
              size="sm"
              dot
            >
              {row.original.status === 'ACTIVE' ? '作业中' : '维护中'}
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
                onClick: () => openEditPhysical(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerPwId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [carrierNameMap, logicalWarehouses],
  );

  const logicalColumns = useMemo<ColumnDef<LogicalWarehouse>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '逻辑仓编码',
        size: 145,
        meta: { mono: true, headerLabel: '逻辑仓编码' },
      },
      {
        accessorKey: 'name',
        header: '逻辑仓名称',
        size: 195,
        meta: { headerLabel: '逻辑仓名称' },
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        accessorKey: 'physicalWarehouseId',
        header: '所属实体仓',
        size: 175,
        meta: { headerLabel: '所属实体仓' },
        cell: ({ row }) =>
          pwNameMap.get(row.original.physicalWarehouseId) ?? row.original.physicalWarehouseId,
      },
      {
        accessorKey: 'logicalType',
        header: '逻辑仓类型',
        size: 118,
        meta: { headerLabel: '逻辑仓类型' },
        cell: ({ row }) => {
          const meta = LOGICAL_TYPE_META[row.original.logicalType];
          return (
            <StatusPill tone={meta.tone} size="sm" dot>
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'sellable',
        header: '参与线上可售',
        size: 108,
        meta: { align: 'center', headerLabel: '是否可售' },
        cell: ({ row }) => (
          <StatusPill tone={row.original.sellable ? 'success' : 'neutral'} size="sm">
            {row.original.sellable ? '可售' : '隔离不可售'}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'priority',
        header: '寻仓优先级',
        size: 102,
        meta: { numeric: true, headerLabel: '寻仓优先级' },
        cell: ({ row }) => (
          <span className="font-mono font-semibold tabular-nums text-slate-800">
            P{row.original.priority}
          </span>
        ),
      },
      {
        id: 'stockStat',
        header: '实物 / 可用件数',
        size: 138,
        meta: { numeric: true, headerLabel: '实时库存件数' },
        cell: ({ row }) => {
          const stat = lwStockStatMap.get(row.original.id) ?? { onHand: 0, available: 0 };
          return (
            <span className="font-mono text-xs tabular-nums">
              <strong className="text-[#1D2129]">{formatNumber(stat.onHand)}</strong>
              <span className="mx-1 text-[#C9CDD4]">/</span>
              <span className="text-[#1664FF]">{formatNumber(stat.available)}</span>
            </span>
          );
        },
      },
      {
        accessorKey: 'dispatchPoolEnabled',
        header: '调度共享池',
        size: 108,
        meta: { headerLabel: '调度共享池' },
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5" data-stop-row-click="true">
            <Switch
              size="sm"
              disabled={row.original.logicalType === 'DEFECTIVE'}
              checked={Boolean(row.original.dispatchPoolEnabled)}
              onCheckedChange={() => handleToggleDispatchPool(row.original)}
            />
            <span className="text-xs text-slate-500">
              {row.original.dispatchPoolEnabled ? '开启' : '关闭'}
            </span>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 96,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <TableActions
            maxVisible={1}
            items={[
              {
                key: 'edit',
                label: '编辑',
                tone: 'primary',
                onClick: () => openEditLogical(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [lwStockStatMap, pwNameMap],
  );

  const pwFilterFields: FilterFieldConfig[] = [
    {
      key: 'type',
      label: '仓库类型',
      type: 'select',
      options: (Object.keys(WAREHOUSE_TYPE_META) as WarehouseType[]).map((k) => ({
        label: WAREHOUSE_TYPE_META[k].label,
        value: k,
      })),
    },
    {
      key: 'regionGroup',
      label: '所属大区',
      type: 'select',
      options: (
        Object.keys(REGION_GROUP_LABEL) as Array<keyof typeof REGION_GROUP_LABEL>
      ).map((k) => ({ label: REGION_GROUP_LABEL[k], value: k })),
    },
    {
      key: 'wmsEnabled',
      label: 'WMS对接',
      type: 'select',
      options: [
        { label: '已对接WMS', value: 'ON' },
        { label: 'POS/未对接', value: 'OFF' },
      ],
    },
  ];

  const lwStatusTabs: StatusTabItem[] = [
    { key: 'ALL', label: '全部逻辑仓', count: logicalWarehouses.length },
    {
      key: 'GOOD_SUPPLY',
      label: '正品供货仓',
      count: logicalWarehouses.filter((l) => l.logicalType === 'GOOD_SUPPLY').length,
      tone: 'success',
    },
    {
      key: 'PROMO_RESERVE',
      label: '大促备货仓',
      count: logicalWarehouses.filter((l) => l.logicalType === 'PROMO_RESERVE').length,
      tone: 'special',
    },
    {
      key: 'DEFECTIVE',
      label: '残次品仓（单实体仓限1个）',
      count: logicalWarehouses.filter((l) => l.logicalType === 'DEFECTIVE').length,
      tone: 'danger',
    },
  ];

  const lwFilterFields: FilterFieldConfig[] = [
    {
      key: 'physicalWarehouseId',
      label: '所属实体仓',
      type: 'select',
      options: physicalWarehouses.map((w) => ({ label: w.name, value: w.id })),
    },
    {
      key: 'status',
      label: '状态',
      type: 'select',
      options: [
        { label: '启用中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const drawerPw = physicalWarehouses.find((w) => w.id === drawerPwId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="实体仓与逻辑仓档案"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => openCreateLogical('DEFECTIVE')}>
              <ShieldAlert className="size-3.5 text-rose-500" />
              新增逻辑仓（含强校验）
            </Button>
            <Button variant="primary" size="sm" onClick={openCreatePhysical}>
              <Plus className="size-3.5" />
              新增实体仓
            </Button>
          </>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'physical' | 'logical' | 'dispatch')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="physical" icon={<Warehouse />} badge={physicalWarehouses.length}>
            实体仓档案
          </TabsTrigger>
          <TabsTrigger value="logical" icon={<Boxes />} badge={logicalWarehouses.length} badgeTone="special">
            逻辑仓档案（正/备/次）
          </TabsTrigger>
          <TabsTrigger value="dispatch" icon={<Share2 />} badge={dispatchPools.length}>
            调度共享池与外仓协同
          </TabsTrigger>
        </TabsList>

        <TabsContent value="physical">
          <ProTable
            tableId="foundation-physical-warehouses"
            data={filteredPhysical}
            columns={physicalColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索实体仓编码、名称、城市或负责人..."
            searchValue={pwSearch}
            onSearchChange={setPwSearch}
            filterFields={pwFilterFields}
            filterValues={pwFilters}
            onFilterChange={setPwFilters}
            onResetFilters={() => {
              setPwSearch('');
              setPwFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_实体仓档案.csv"
            onRowClick={(row) => setDrawerPwId(row.id)}
          />
        </TabsContent>

        <TabsContent value="logical">
          <ProTable
            tableId="foundation-logical-warehouses"
            data={filteredLogical}
            columns={logicalColumns}
            getRowId={(r) => r.id}
            statusTabs={lwStatusTabs}
            activeStatusTab={lwTypeTab}
            onStatusTabChange={setLwTypeTab}
            searchPlaceholder="搜索逻辑仓编码或名称..."
            searchValue={lwSearch}
            onSearchChange={setLwSearch}
            filterFields={lwFilterFields}
            filterValues={lwFilters}
            onFilterChange={setLwFilters}
            onResetFilters={() => {
              setLwSearch('');
              setLwFilters({});
              setLwTypeTab('ALL');
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_逻辑仓档案.csv"
            toolbarExtra={
              <Button size="xs" variant="primary" onClick={() => openCreateLogical('PROMO_RESERVE')}>
                <Plus className="size-3" />
                新增逻辑仓
              </Button>
            }
          />
        </TabsContent>

        <TabsContent value="dispatch" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                bordered
                title="跨渠道调度共享池账本"
                description="纳入调度共享池的正品/备货逻辑仓可按渠道比例动态切分给公私域店铺"
              />
              <CardContent className="pt-3">
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80">
                  {dispatchPools.map((pool) => (
                    <div
                      key={pool.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{pool.poolName}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {pool.baseMaterialCode} · 来源 {pool.sourceLogicalWarehouseIds.join(', ')}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-[#1664FF]">
                          总池 {formatNumber(pool.dispatchableQty)} 件
                        </div>
                        <div className="text-[11px] text-slate-500">
                          已分配 {formatNumber(pool.allocatedQty)} · 剩余{' '}
                          {formatNumber(Math.max(0, pool.dispatchableQty - pool.allocatedQty))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                bordered
                title="外仓 WMS 与外部履约系统绑定"
                description="实时展示已绑定的区域大仓 WMS 接口连通性与心跳延迟"
              />
              <CardContent className="pt-3 space-y-2.5">
                {externalSystems.map((sys) => (
                  <div
                    key={sys.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                        <Server className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{sys.name}</div>
                        <div className="font-mono text-[11px] text-slate-400 truncate">
                          {sys.systemType} · {sys.endpointUrl}
                        </div>
                      </div>
                    </div>
                    <StatusPill
                      tone={
                        sys.authStatus === 'CONNECTED'
                          ? 'success'
                          : sys.authStatus === 'EXPIRING'
                            ? 'warning'
                            : 'danger'
                      }
                      size="sm"
                      dot
                    >
                      {sys.authStatus === 'CONNECTED'
                        ? `授权在线 · ${sys.codeMappingsCount}项映射`
                        : sys.authStatus === 'EXPIRING'
                          ? '令牌临期'
                          : '已断开'}
                    </StatusPill>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* 实体仓详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerPw)}
        onOpenChange={(open) => {
          if (!open) setDrawerPwId(null);
        }}
        size="md"
        title={drawerPw?.name ?? '实体仓档案详情'}
        docNo={drawerPw?.code}
        status={
          drawerPw && (
            <StatusPill tone={WAREHOUSE_TYPE_META[drawerPw.type].tone}>
              {WAREHOUSE_TYPE_META[drawerPw.type].label}
            </StatusPill>
          )
        }
        footer={
          drawerPw && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerPwId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditPhysical(drawerPw);
                  setDrawerPwId(null);
                }}
              >
                编辑实体仓
              </Button>
            </div>
          )
        }
      >
        {drawerPw && (
          <Tabs defaultValue="basic">
            <TabsList variant="underline">
              <TabsTrigger value="basic">基础地址与WMS</TabsTrigger>
              <TabsTrigger
                value="logicals"
                badge={
                  logicalWarehouses.filter((l) => l.physicalWarehouseId === drawerPw.id).length
                }
              >
                下属逻辑仓
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="space-y-3.5">
              <DrawerSection title="仓库地址与负载能力">
                <DrawerKvGrid
                  items={[
                    { label: '实体仓编码', value: drawerPw.code, mono: true },
                    { label: '区域大区', value: REGION_GROUP_LABEL[drawerPw.regionGroup] },
                    { label: '省市', value: `${drawerPw.province} ${drawerPw.city}` },
                    { label: '仓库负责人', value: drawerPw.contactName },
                    { label: '详细地址', value: drawerPw.address },
                    {
                      label: '日出库托数上限',
                      value: `${formatNumber(drawerPw.dailyOutboundPalletCapacity)} 托/日`,
                      mono: true,
                    },
                    {
                      label: 'WMS对接',
                      value: drawerPw.wmsEnabled
                        ? `已开启（${drawerPw.wmsVendorCode ?? 'QS-WMS'}）`
                        : '未对接WMS（POS作业）',
                    },
                    {
                      label: '默认承运商',
                      value: carrierNameMap.get(drawerPw.defaultCarrierCode) ?? drawerPw.defaultCarrierCode,
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logicals" className="space-y-3">
              <DrawerSection title="已切分L2逻辑仓">
                <div className="space-y-2">
                  {logicalWarehouses
                    .filter((l) => l.physicalWarehouseId === drawerPw.id)
                    .map((lw) => {
                      const stat = lwStockStatMap.get(lw.id) ?? { onHand: 0, available: 0 };
                      return (
                        <div
                          key={lw.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-400">{lw.code}</span>
                            <span className="font-medium text-slate-800">{lw.name}</span>
                            <StatusPill tone={LOGICAL_TYPE_META[lw.logicalType].tone} size="sm">
                              {LOGICAL_TYPE_META[lw.logicalType].label}
                            </StatusPill>
                          </div>
                          <span className="font-mono tabular-nums text-slate-600">
                            实物 {formatNumber(stat.onHand)} / 可用 {formatNumber(stat.available)}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <AuditLogList logs={foundationLogs} />
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>

      {/* 新增/编辑实体仓弹窗 */}
      <Dialog open={pwDialogOpen} onOpenChange={setPwDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{pwForm.id ? '编辑实体仓档案' : '新增实体仓档案'}</DialogTitle>
            <DialogDescription>
              实体仓日出库托数上限将实时作用于「智能调拨中心 - 排车三方强校验」的仓日产能校核。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="实体仓编码" required>
              <Input
                mono
                value={pwForm.code}
                onChange={(e) => setPwForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="外部WMS仓库编码">
              <Input
                mono
                value={pwForm.externalWmsWarehouseCode}
                onChange={(e) =>
                  setPwForm((p) => ({ ...p, externalWmsWarehouseCode: e.target.value }))
                }
                placeholder="如 FLUX-SH-JD01"
              />
            </FormField>
            <FormField label="实体仓名称" required>
              <Input
                value={pwForm.name}
                onChange={(e) => setPwForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如 西南区域仓（成都双流）"
              />
            </FormField>
            <FormField label="平台协同仓编码">
              <Input
                mono
                value={pwForm.platformWarehouseCode}
                onChange={(e) =>
                  setPwForm((p) => ({ ...p, platformWarehouseCode: e.target.value }))
                }
                placeholder="如菜鸟/京配协同仓号"
              />
            </FormField>
            <FormField label="仓库类型">
              <Select
                value={pwForm.type}
                onValueChange={(v) => setPwForm((p) => ({ ...p, type: v as WarehouseType }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(WAREHOUSE_TYPE_META) as WarehouseType[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {WAREHOUSE_TYPE_META[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="日出库托数上限（托/日）" required>
              <Input
                type="number"
                mono
                min={1}
                value={pwForm.dailyOutboundPalletCapacity}
                onChange={(e) =>
                  setPwForm((p) => ({ ...p, dailyOutboundPalletCapacity: e.target.value }))
                }
              />
            </FormField>
            <FormField label="单日最大接单产能（单/日）">
              <Input
                type="number"
                mono
                min={100}
                value={pwForm.maxDailyOrderCapacity}
                onChange={(e) =>
                  setPwForm((p) => ({ ...p, maxDailyOrderCapacity: e.target.value }))
                }
              />
            </FormField>
            <FormField label="发货联系人 / 电话">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={pwForm.contactName}
                  onChange={(e) => setPwForm((p) => ({ ...p, contactName: e.target.value }))}
                  placeholder="联系人"
                />
                <Input
                  mono
                  value={pwForm.contactPhone}
                  onChange={(e) => setPwForm((p) => ({ ...p, contactPhone: e.target.value }))}
                  placeholder="发货电话"
                />
              </div>
            </FormField>
            <FormField label="省份">
              <Input
                value={pwForm.province}
                onChange={(e) => setPwForm((p) => ({ ...p, province: e.target.value }))}
              />
            </FormField>
            <FormField label="城市">
              <Input
                value={pwForm.city}
                onChange={(e) => setPwForm((p) => ({ ...p, city: e.target.value }))}
              />
            </FormField>
            <FormField label="仓库邮编">
              <Input
                value={pwForm.zipCode}
                onChange={(e) => setPwForm((p) => ({ ...p, zipCode: e.target.value }))}
              />
            </FormField>
            <FormField label="默认承运商">
              <Select
                value={pwForm.defaultCarrierCode}
                onValueChange={(v) => setPwForm((p) => ({ ...p, defaultCarrierCode: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {carriers.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="发货详细地址">
                <Input
                  value={pwForm.address}
                  onChange={(e) => setPwForm((p) => ({ ...p, address: e.target.value }))}
                />
              </FormField>
            </div>
            <div className="sm:col-span-2 grid grid-cols-1 gap-2 rounded-lg border border-[#E8ECF2] bg-[#FAFBFD] p-3 sm:grid-cols-3">
              <FormField label="售后退货收件人">
                <Input
                  inputSize="sm"
                  value={pwForm.returnReceiverName}
                  onChange={(e) =>
                    setPwForm((p) => ({ ...p, returnReceiverName: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="退货联系电话">
                <Input
                  inputSize="sm"
                  value={pwForm.returnPhone}
                  onChange={(e) => setPwForm((p) => ({ ...p, returnPhone: e.target.value }))}
                />
              </FormField>
              <FormField label="售后退货地址">
                <Input
                  inputSize="sm"
                  value={pwForm.returnAddress}
                  onChange={(e) => setPwForm((p) => ({ ...p, returnAddress: e.target.value }))}
                />
              </FormField>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">开启 WMS 系统自动对接</div>
                <div className="text-[11px] text-slate-500">开启后发货单寻仓完成将走 WMS 出库接口轨</div>
              </div>
              <Switch
                checked={pwForm.wmsEnabled}
                onCheckedChange={(c) => setPwForm((p) => ({ ...p, wmsEnabled: c }))}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setPwDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!pwForm.code.trim() || !pwForm.name.trim()}
              onClick={handleSavePhysical}
            >
              保存实体仓
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑逻辑仓弹窗（强校验：同实体仓仅允许1个残次品仓） */}
      <Dialog
        open={lwDialogOpen}
        onOpenChange={(open) => {
          setLwDialogOpen(open);
          if (!open) setLwErrorMsg(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{lwForm.id ? '编辑逻辑仓档案' : '新增逻辑仓档案'}</DialogTitle>
            <DialogDescription>
              按正品供货、大促备货、残次品隔离切分实体仓库存。同实体仓严格限制仅允许 1 个残次品仓（DEFECTIVE）。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            {lwErrorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>
                  <div className="font-semibold">强校验拦截（SINGLE_DEFECTIVE_WAREHOUSE_VIOLATION）</div>
                  <div className="mt-0.5 leading-5">{lwErrorMsg}</div>
                </div>
              </div>
            )}

            {!lwErrorMsg && lwForm.logicalType === 'DEFECTIVE' && existingDefectiveInSelectedPw && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <div>
                  当前实体仓已存在唯一残次仓{' '}
                  <strong className="font-mono">{existingDefectiveInSelectedPw.code}</strong>（
                  {existingDefectiveInSelectedPw.name}）。点击保存将实时触发引擎强校验拦截演示。
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FormField label="逻辑仓编码" required>
                <Input
                  mono
                  value={lwForm.code}
                  onChange={(e) => {
                    setLwErrorMsg(null);
                    setLwForm((p) => ({ ...p, code: e.target.value }));
                  }}
                />
              </FormField>
              <FormField label="逻辑仓名称" required>
                <Input
                  value={lwForm.name}
                  onChange={(e) => {
                    setLwErrorMsg(null);
                    setLwForm((p) => ({ ...p, name: e.target.value }));
                  }}
                  placeholder="例如 华东中心仓-双12专属备货仓"
                />
              </FormField>
              <FormField label="所属实体仓" required>
                <Select
                  value={lwForm.physicalWarehouseId}
                  onValueChange={(v) => {
                    setLwErrorMsg(null);
                    setLwForm((p) => ({ ...p, physicalWarehouseId: v }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {physicalWarehouses.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="逻辑仓类型" required>
                <Select
                  value={lwForm.logicalType}
                  onValueChange={(v) => {
                    const nextType = v as LogicalWarehouseType;
                    setLwErrorMsg(null);
                    setLwForm((p) => ({
                      ...p,
                      logicalType: nextType,
                      sellable: nextType !== 'DEFECTIVE',
                      dispatchPoolEnabled: nextType !== 'DEFECTIVE',
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(LOGICAL_TYPE_META) as LogicalWarehouseType[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {LOGICAL_TYPE_META[k].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="寻仓优先级（越小越优先）">
                <Input
                  type="number"
                  mono
                  min={1}
                  value={lwForm.priority}
                  onChange={(e) => setLwForm((p) => ({ ...p, priority: e.target.value }))}
                />
              </FormField>
              <FormField label="启停状态">
                <Select
                  value={lwForm.status}
                  onValueChange={(v) =>
                    setLwForm((p) => ({ ...p, status: v as LogicalWarehouse['status'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">启用中</SelectItem>
                    <SelectItem value="DISABLED">已停用</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setLwDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveLogical}>
              校验并保存逻辑仓
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
