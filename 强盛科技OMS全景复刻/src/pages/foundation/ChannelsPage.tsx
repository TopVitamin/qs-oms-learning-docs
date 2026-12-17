import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
import {
  Button,
  Card,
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
import {
  formatBasisPoints,
  formatDate,
  formatNumber,
  formatRatioPercent,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type { ChannelPlatform, ChannelType, Shop, StoreOutlet } from '@/types';
import {
  AuditLogList,
  BUSINESS_MODE_LABEL_MAP,
  CHANNEL_TYPE_LABEL_MAP,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  PLATFORM_LABEL_MAP,
  PLATFORM_TONE_MAP,
  useFoundationDispatch,
} from './foundationUtils';

interface ShopFormState {
  id?: string;
  code: string;
  externalShopCode: string;
  name: string;
  platform: ChannelPlatform;
  channelType: ChannelType;
  businessMode: Shop['businessMode'];
  companyId: string;
  defaultPhysicalWarehouseId: string;
  defaultReturnWarehouseId: string;
  boundLogicalWarehouseIds: string[];
  channelRatioPercent: string;
  commissionRatePercent: string;
  cutoffTime: string;
  orderSyncEnabled: boolean;
  orderSyncStartAt: string;
  contactName: string;
  authStatus: Shop['authStatus'];
  authExpireAt: string;
  status: Shop['status'];
}

interface StoreFormState {
  id?: string;
  code: string;
  name: string;
  shopId: string;
  physicalWarehouseId: string;
  province: string;
  city: string;
  district: string;
  address: string;
  managerName: string;
  contactPhone: string;
  businessHours: string;
  o2oEnabled: boolean;
  pickupEnabled: boolean;
  acceptSlaMinutes: string;
  maxConcurrentOrders: string;
  fallbackCentralWarehouseId: string;
  terminalCode: string;
  status: StoreOutlet['status'];
}

const AUTH_STATUS_META: Record<
  Shop['authStatus'],
  { label: string; tone: 'success' | 'warning' | 'danger' }
> = {
  AUTHORIZED: { label: '授权有效', tone: 'success' },
  EXPIRING_SOON: { label: '即将到期', tone: 'warning' },
  EXPIRED: { label: '已过期', tone: 'danger' },
};

export default function ChannelsPage() {
  const navigate = useNavigate();
  const shops = useOmsStore((s) => s.master.shops);
  const storeOutlets = useOmsStore((s) => s.master.storeOutlets);
  const companies = useOmsStore((s) => s.master.companies);
  const physicalWarehouses = useOmsStore((s) => s.master.physicalWarehouses);
  const logicalWarehouses = useOmsStore((s) => s.master.logicalWarehouses);
  const fulfillments = useOmsStore((s) => s.orders.fulfillments);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'shops' | 'stores'>('shops');
  const [shopSearch, setShopSearch] = useState('');
  const [shopFilters, setShopFilters] = useState<Record<string, unknown>>({});
  const [storeSearch, setStoreSearch] = useState('');
  const [storeFilters, setStoreFilters] = useState<Record<string, unknown>>({});

  const [drawerShopId, setDrawerShopId] = useState<string | null>(null);
  const [drawerStoreId, setDrawerStoreId] = useState<string | null>(null);

  const [shopDialogOpen, setShopDialogOpen] = useState(false);
  const [shopForm, setShopForm] = useState<ShopFormState>({
    code: '',
    externalShopCode: '',
    name: '',
    platform: 'TMALL',
    channelType: 'PUBLIC',
    businessMode: 'POP_FLAGSHIP',
    companyId: companies[0]?.id ?? 'COMP-QS-HQ',
    defaultPhysicalWarehouseId: 'WH-EC-SH',
    defaultReturnWarehouseId: 'WH-EC-SH',
    boundLogicalWarehouseIds: ['LW-EC-SH-GOOD'],
    channelRatioPercent: '20',
    commissionRatePercent: '2.5',
    cutoffTime: '17:00',
    orderSyncEnabled: true,
    orderSyncStartAt: '2025-01-01',
    contactName: '陈思琪',
    authStatus: 'AUTHORIZED',
    authExpireAt: '2028-12-31',
    status: 'ACTIVE',
  });

  const [storeDialogOpen, setStoreDialogOpen] = useState(false);
  const [storeForm, setStoreForm] = useState<StoreFormState>({
    code: '',
    name: '',
    shopId: 'SHOP-O2O-SH',
    physicalWarehouseId: 'WH-ST-SH',
    province: '上海市',
    city: '上海市',
    district: '静安区',
    address: '',
    managerName: '',
    contactPhone: '',
    businessHours: '10:00-22:00',
    o2oEnabled: true,
    pickupEnabled: true,
    acceptSlaMinutes: '15',
    maxConcurrentOrders: '30',
    fallbackCentralWarehouseId: 'WH-EC-SH',
    terminalCode: '',
    status: 'OPEN',
  });

  const whNameMap = useMemo(
    () => new Map(physicalWarehouses.map((w) => [w.id, w.name])),
    [physicalWarehouses],
  );
  const lwNameMap = useMemo(
    () => new Map(logicalWarehouses.map((lw) => [lw.id, lw.name])),
    [logicalWarehouses],
  );
  const companyNameMap = useMemo(
    () => new Map(companies.map((c) => [c.id, c.shortName])),
    [companies],
  );

  // 实时计算每家门店当前待接单/处理中的 O2O 并发负载
  const storeActiveLoadMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of fulfillments) {
      if (
        f.fulfillmentNodeType === 'STORE_O2O' &&
        (f.status === 'STORE_PENDING_ACCEPT' || f.status === 'STORE_ACCEPTED')
      ) {
        map.set(f.physicalWarehouseId, (map.get(f.physicalWarehouseId) ?? 0) + 1);
      }
    }
    return map;
  }, [fulfillments]);

  const filteredShops = useMemo(() => {
    const kw = shopSearch.trim().toLowerCase();
    return shops.filter((s) => {
      if (
        kw &&
        !s.code.toLowerCase().includes(kw) &&
        !s.name.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (shopFilters.platform && s.platform !== shopFilters.platform) return false;
      if (shopFilters.businessMode && s.businessMode !== shopFilters.businessMode) return false;
      if (shopFilters.authStatus && s.authStatus !== shopFilters.authStatus) return false;
      if (shopFilters.status && s.status !== shopFilters.status) return false;
      return true;
    });
  }, [shopFilters, shopSearch, shops]);

  const filteredStores = useMemo(() => {
    const kw = storeSearch.trim().toLowerCase();
    return storeOutlets.filter((st) => {
      if (
        kw &&
        !st.code.toLowerCase().includes(kw) &&
        !st.name.toLowerCase().includes(kw) &&
        !st.city.toLowerCase().includes(kw) &&
        !st.managerName.toLowerCase().includes(kw) &&
        !st.terminalCode.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (storeFilters.o2oEnabled === 'ON' && !st.o2oEnabled) return false;
      if (storeFilters.o2oEnabled === 'OFF' && st.o2oEnabled) return false;
      if (storeFilters.status && st.status !== storeFilters.status) return false;
      return true;
    });
  }, [storeFilters, storeOutlets, storeSearch]);

  // ============== 店铺实时操作（真实 dispatch） ==============

  const handleToggleShopStatus = (shop: Shop) => {
    const nextStatus: Shop['status'] = shop.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'shop',
        record: { ...shop, status: nextStatus } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextStatus === 'ACTIVE'
            ? `已恢复「${shop.name}」正常接单并刷新库存镜像`
            : `已暂停「${shop.name}」接单并同步镜像`,
      },
    );
  };

  const handleSimulateReauth = (shop: Shop) => {
    const nextExpire = '2028-12-31T23:59:59+08:00';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'shop',
        record: {
          ...shop,
          authStatus: 'AUTHORIZED',
          authExpireAt: nextExpire,
        } as unknown as Record<string, unknown>,
      },
      {
        successTitle: `「${shop.name}」OAuth令牌重授权成功`,
      },
    );
  };

  const openCreateShop = () => {
    setShopForm({
      code: `SHOP-NEW-${String(shops.length + 1).padStart(2, '0')}`,
      externalShopCode: `EXT-SELLER-${8900 + shops.length}`,
      name: '',
      platform: 'DOUYIN',
      channelType: 'PUBLIC',
      businessMode: 'LIVE_COMMERCE',
      companyId: companies[0]?.id ?? 'COMP-QS-HQ',
      defaultPhysicalWarehouseId: 'WH-EC-SH',
      defaultReturnWarehouseId: 'WH-EC-SH',
      boundLogicalWarehouseIds: ['LW-EC-SH-GOOD', 'LW-SC-SZ-GOOD'],
      channelRatioPercent: '15',
      commissionRatePercent: '3.0',
      cutoffTime: '17:00',
      orderSyncEnabled: true,
      orderSyncStartAt: '2026-01-01',
      contactName: '陈思琪',
      authStatus: 'AUTHORIZED',
      authExpireAt: '2028-12-31',
      status: 'ACTIVE',
    });
    setShopDialogOpen(true);
  };

  const openEditShop = (shop: Shop) => {
    setShopForm({
      id: shop.id,
      code: shop.code,
      externalShopCode: shop.externalShopCode ?? '',
      name: shop.name,
      platform: shop.platform,
      channelType: shop.channelType,
      businessMode: shop.businessMode,
      companyId: shop.companyId,
      defaultPhysicalWarehouseId: shop.defaultPhysicalWarehouseId,
      defaultReturnWarehouseId: shop.defaultReturnWarehouseId ?? shop.defaultPhysicalWarehouseId,
      boundLogicalWarehouseIds: [...shop.boundLogicalWarehouseIds],
      channelRatioPercent: String(Math.round(shop.channelRatio * 100)),
      commissionRatePercent: String(shop.commissionRateBP / 100),
      cutoffTime: shop.cutoffTime,
      orderSyncEnabled: shop.orderSyncEnabled ?? true,
      orderSyncStartAt: (shop.orderSyncStartAt ?? '2024-04-01').slice(0, 10),
      contactName: shop.contactName ?? '陈思琪',
      authStatus: shop.authStatus,
      authExpireAt: shop.authExpireAt.slice(0, 10),
      status: shop.status,
    });
    setShopDialogOpen(true);
  };

  const handleSaveShop = () => {
    if (!shopForm.code.trim() || !shopForm.name.trim()) return;
    const ratioNum = Math.min(100, Math.max(0, Number(shopForm.channelRatioPercent) || 0));
    const commNum = Math.max(0, Number(shopForm.commissionRatePercent) || 0);
    const record: Shop = {
      id: shopForm.id ?? shopForm.code.trim().toUpperCase(),
      code: shopForm.code.trim().toUpperCase(),
      externalShopCode: shopForm.externalShopCode.trim() || undefined,
      name: shopForm.name.trim(),
      platform: shopForm.platform,
      channelType: shopForm.channelType,
      businessMode: shopForm.businessMode,
      companyId: shopForm.companyId,
      defaultPhysicalWarehouseId: shopForm.defaultPhysicalWarehouseId,
      defaultReturnWarehouseId: shopForm.defaultReturnWarehouseId,
      boundLogicalWarehouseIds:
        shopForm.boundLogicalWarehouseIds.length > 0
          ? shopForm.boundLogicalWarehouseIds
          : ['LW-EC-SH-GOOD'],
      channelRatio: Math.round(ratioNum) / 100,
      commissionRateBP: Math.round(commNum * 100),
      cutoffTime: shopForm.cutoffTime || '17:00',
      orderSyncEnabled: shopForm.orderSyncEnabled,
      orderSyncStartAt: `${shopForm.orderSyncStartAt || '2025-01-01'}T00:00:00+08:00`,
      contactName: shopForm.contactName.trim() || undefined,
      authStatus: shopForm.authStatus,
      authExpireAt: `${shopForm.authExpireAt || '2028-12-31'}T23:59:59+08:00`,
      status: shopForm.status,
    };

    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'shop',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: shopForm.id
          ? `店铺「${record.name}」已更新并重算店铺镜像`
          : `已新增店铺「${record.name}」`,
      },
    );
    if (res.ok) setShopDialogOpen(false);
  };

  // ============== 门店实时操作（真实 dispatch，直接影响寻仓引擎与O2O看板） ==============

  const handleToggleStoreO2o = (outlet: StoreOutlet) => {
    const nextVal = !outlet.o2oEnabled;
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'storeOutlet',
        record: { ...outlet, o2oEnabled: nextVal } as unknown as Record<string, unknown>,
      },
      {
        successTitle: nextVal
          ? `已开启「${outlet.name}」O2O接单（同城订单优先寻店）`
          : `已关闭「${outlet.name}」O2O接单（同城订单自动回落中心大仓）`,
      },
    );
  };

  const handleToggleStorePickup = (outlet: StoreOutlet) => {
    const nextVal = !outlet.pickupEnabled;
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'storeOutlet',
        record: { ...outlet, pickupEnabled: nextVal } as unknown as Record<string, unknown>,
      },
      {
        successTitle: nextVal
          ? `已开启「${outlet.name}」到店自提核销`
          : `已暂停「${outlet.name}」到店自提`,
      },
    );
  };

  const handleToggleStoreOpenStatus = (outlet: StoreOutlet) => {
    const nextStatus: StoreOutlet['status'] = outlet.status === 'OPEN' ? 'CLOSED_TEMP' : 'OPEN';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'storeOutlet',
        record: { ...outlet, status: nextStatus } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextStatus === 'OPEN'
            ? `「${outlet.name}」已恢复营业`
            : `「${outlet.name}」已临时闭店（寻仓引擎即时剔除）`,
      },
    );
  };

  const openCreateStore = () => {
    setStoreForm({
      code: `ST-NEW-${String(storeOutlets.length + 1).padStart(2, '0')}`,
      name: '',
      shopId: shops.find((s) => s.platform === 'OFFLINE_STORE')?.id ?? shops[0]?.id ?? 'SHOP-O2O-SH',
      physicalWarehouseId:
        physicalWarehouses.find((w) => w.type === 'STORE_WAREHOUSE')?.id ?? 'WH-ST-SH',
      province: '浙江省',
      city: '杭州市',
      district: '西湖区',
      address: '',
      managerName: '',
      contactPhone: '0571-88001234',
      businessHours: '10:00-22:00',
      o2oEnabled: true,
      pickupEnabled: true,
      acceptSlaMinutes: '15',
      maxConcurrentOrders: '30',
      fallbackCentralWarehouseId: 'WH-EC-SH',
      terminalCode: `POS-HZ-0${storeOutlets.length + 1}`,
      status: 'OPEN',
    });
    setStoreDialogOpen(true);
  };

  const openEditStore = (outlet: StoreOutlet) => {
    setStoreForm({
      id: outlet.id,
      code: outlet.code,
      name: outlet.name,
      shopId: outlet.shopId,
      physicalWarehouseId: outlet.physicalWarehouseId,
      province: outlet.province,
      city: outlet.city,
      district: outlet.district,
      address: outlet.address,
      managerName: outlet.managerName,
      contactPhone: outlet.contactPhone,
      businessHours: outlet.businessHours,
      o2oEnabled: outlet.o2oEnabled,
      pickupEnabled: outlet.pickupEnabled,
      acceptSlaMinutes: String(outlet.acceptSlaMinutes),
      maxConcurrentOrders: String(outlet.maxConcurrentOrders),
      fallbackCentralWarehouseId: outlet.fallbackCentralWarehouseId,
      terminalCode: outlet.terminalCode,
      status: outlet.status,
    });
    setStoreDialogOpen(true);
  };

  const handleSaveStore = () => {
    if (!storeForm.code.trim() || !storeForm.name.trim()) return;
    const record: StoreOutlet = {
      id: storeForm.id ?? `STORE-${Date.now()}`,
      code: storeForm.code.trim().toUpperCase(),
      name: storeForm.name.trim(),
      shopId: storeForm.shopId,
      physicalWarehouseId: storeForm.physicalWarehouseId,
      province: storeForm.province.trim() || '上海市',
      city: storeForm.city.trim() || '上海市',
      district: storeForm.district.trim() || '核心区',
      address: storeForm.address.trim() || `${storeForm.province}${storeForm.city}`,
      managerName: storeForm.managerName.trim() || '门店店长',
      contactPhone: storeForm.contactPhone.trim() || '400-880-0000',
      businessHours: storeForm.businessHours.trim() || '10:00-22:00',
      o2oEnabled: storeForm.o2oEnabled,
      pickupEnabled: storeForm.pickupEnabled,
      acceptSlaMinutes: Math.max(5, Number(storeForm.acceptSlaMinutes) || 15),
      maxConcurrentOrders: Math.max(1, Number(storeForm.maxConcurrentOrders) || 30),
      fallbackCentralWarehouseId: storeForm.fallbackCentralWarehouseId,
      terminalCode: storeForm.terminalCode.trim() || 'POS-NEW-01',
      status: storeForm.status,
    };
    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'storeOutlet',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: storeForm.id
          ? `门店「${record.name}」配置已更新并热生效`
          : `已新增体验店「${record.name}」`,
      },
    );
    if (res.ok) setStoreDialogOpen(false);
  };

  // ============== 表格列定义 ==============

  const shopColumns = useMemo<ColumnDef<Shop>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '店铺编码',
        size: 106,
        meta: { mono: true, headerLabel: '店铺编码' },
      },
      {
        accessorKey: 'name',
        header: '店铺名称 / 主体',
        size: 185,
        meta: { headerLabel: '店铺名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">
              {companyNameMap.get(row.original.companyId) ?? row.original.companyId} ·{' '}
              {CHANNEL_TYPE_LABEL_MAP[row.original.channelType]}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'platform',
        header: '所属平台',
        size: 96,
        meta: { headerLabel: '平台' },
        cell: ({ row }) => (
          <StatusPill tone={PLATFORM_TONE_MAP[row.original.platform]} size="sm">
            {PLATFORM_LABEL_MAP[row.original.platform]}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'businessMode',
        header: '经营模式',
        size: 104,
        meta: { headerLabel: '经营模式' },
        cell: ({ row }) => BUSINESS_MODE_LABEL_MAP[row.original.businessMode],
      },
      {
        accessorKey: 'channelRatio',
        header: '库存共享比',
        size: 90,
        meta: { numeric: true, headerLabel: '库存共享比例' },
        cell: ({ row }) => formatRatioPercent(row.original.channelRatio, 0),
      },
      {
        accessorKey: 'commissionRateBP',
        header: '协议扣点',
        size: 82,
        meta: { numeric: true, headerLabel: '平台扣点' },
        cell: ({ row }) => formatBasisPoints(row.original.commissionRateBP, 2),
      },
      {
        accessorKey: 'cutoffTime',
        header: '截单 / 默认仓',
        size: 138,
        meta: { headerLabel: '截单与默认仓' },
        cell: ({ row }) => (
          <div className="text-xs">
            <div className="font-mono tabular-nums text-slate-800">{row.original.cutoffTime} 截单</div>
            <div className="text-[11px] text-slate-400 truncate max-w-[125px]">
              {whNameMap.get(row.original.defaultPhysicalWarehouseId) ??
                row.original.defaultPhysicalWarehouseId}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'authStatus',
        header: '平台授权态',
        size: 146,
        meta: { headerLabel: '授权状态' },
        cell: ({ row }) => {
          const meta = AUTH_STATUS_META[row.original.authStatus];
          return (
            <div className="flex items-center gap-1.5" data-stop-row-click="true">
              <div>
                <StatusPill tone={meta.tone} size="sm" dot>
                  {meta.label}
                </StatusPill>
                <div className="mt-0.5 font-mono text-[11.5px] tabular-nums text-slate-400">
                  至 {formatDate(row.original.authExpireAt)}
                </div>
              </div>
              {row.original.authStatus !== 'AUTHORIZED' && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => handleSimulateReauth(row.original)}
                >
                  <RefreshCw className="size-3" />
                  重授权
                </Button>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '接单营业',
        size: 100,
        meta: { headerLabel: '营业状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleToggleShopStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '营业' : '暂停'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 168,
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
                onClick: () => openEditShop(row.original),
              },
              {
                key: 'reauth',
                label: '重授权',
                onClick: () => handleSimulateReauth(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [companyNameMap, whNameMap],
  );

  const storeColumns = useMemo<ColumnDef<StoreOutlet>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '门店编码',
        size: 108,
        meta: { mono: true, headerLabel: '门店编码' },
      },
      {
        accessorKey: 'name',
        header: '体验店名称 / 地区',
        size: 215,
        meta: { headerLabel: '体验店名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">
              {row.original.city} · {row.original.district} · 店长 {row.original.managerName}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'businessHours',
        header: '营业时间 / POS终端',
        size: 155,
        meta: { mono: true, headerLabel: '营业时间' },
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs tabular-nums text-slate-800">
              {row.original.businessHours}
            </div>
            <div className="font-mono text-[11px] text-slate-400">{row.original.terminalCode}</div>
          </div>
        ),
      },
      {
        accessorKey: 'o2oEnabled',
        header: 'O2O接单开关',
        size: 128,
        meta: { headerLabel: 'O2O接单开关' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.o2oEnabled}
              onCheckedChange={() => handleToggleStoreO2o(row.original)}
              aria-label={`切换 ${row.original.name} O2O接单`}
            />
            <StatusPill tone={row.original.o2oEnabled ? 'special' : 'neutral'} size="sm" dot>
              {row.original.o2oEnabled ? '已开启' : '已关闭'}
            </StatusPill>
          </div>
        ),
      },
      {
        accessorKey: 'pickupEnabled',
        header: '到店自提',
        size: 106,
        meta: { headerLabel: '到店自提' },
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.pickupEnabled}
              onCheckedChange={() => handleToggleStorePickup(row.original)}
            />
            <span className="text-xs text-slate-600">
              {row.original.pickupEnabled ? '支持' : '关闭'}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'acceptSlaMinutes',
        header: '接单SLA / 并发上限',
        size: 152,
        meta: { numeric: true, headerLabel: 'SLA与并发上限' },
        cell: ({ row }) => {
          const load = storeActiveLoadMap.get(row.original.physicalWarehouseId) ?? 0;
          return (
            <div className="text-right tabular-nums">
              <div className="text-xs font-medium text-slate-900">
                {row.original.acceptSlaMinutes}分钟 · {load}/{row.original.maxConcurrentOrders}单
              </div>
              <div className="text-[11px] text-slate-400">
                兜底：{whNameMap.get(row.original.fallbackCentralWarehouseId) ?? row.original.fallbackCentralWarehouseId}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '开业状态',
        size: 112,
        meta: { headerLabel: '开业状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'OPEN'}
              onCheckedChange={() => handleToggleStoreOpenStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'OPEN' ? 'success' : 'warning'} size="sm" dot>
              {row.original.status === 'OPEN' ? '营业中' : '暂闭店'}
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
                onClick: () => openEditStore(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerStoreId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [storeActiveLoadMap, whNameMap],
  );

  const shopFilterFields: FilterFieldConfig[] = [
    {
      key: 'platform',
      label: '所属平台',
      type: 'select',
      options: (Object.keys(PLATFORM_LABEL_MAP) as ChannelPlatform[]).map((p) => ({
        label: PLATFORM_LABEL_MAP[p],
        value: p,
      })),
    },
    {
      key: 'businessMode',
      label: '经营模式',
      type: 'select',
      options: (Object.keys(BUSINESS_MODE_LABEL_MAP) as Shop['businessMode'][]).map((m) => ({
        label: BUSINESS_MODE_LABEL_MAP[m],
        value: m,
      })),
    },
    {
      key: 'authStatus',
      label: '授权状态',
      type: 'select',
      options: [
        { label: '授权有效', value: 'AUTHORIZED' },
        { label: '即将到期', value: 'EXPIRING_SOON' },
        { label: '已过期', value: 'EXPIRED' },
      ],
    },
    {
      key: 'status',
      label: '营业状态',
      type: 'select',
      advanced: true,
      options: [
        { label: '营业中', value: 'ACTIVE' },
        { label: '已暂停', value: 'PAUSED' },
      ],
    },
  ];

  const storeFilterFields: FilterFieldConfig[] = [
    {
      key: 'o2oEnabled',
      label: 'O2O接单开关',
      type: 'select',
      options: [
        { label: '已开启O2O', value: 'ON' },
        { label: '已关闭O2O', value: 'OFF' },
      ],
    },
    {
      key: 'status',
      label: '开业状态',
      type: 'select',
      options: [
        { label: '正常营业', value: 'OPEN' },
        { label: '临时闭店', value: 'CLOSED_TEMP' },
      ],
    },
  ];

  const drawerShop = shops.find((s) => s.id === drawerShopId) ?? null;
  const drawerStore = storeOutlets.find((st) => st.id === drawerStoreId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="店铺与门店档案"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/fulfillment/store-o2o')}
            >
              <Store className="size-3.5" />
              门店O2O看板
              <ArrowUpRight className="size-3" />
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={activeTab === 'shops' ? openCreateShop : openCreateStore}
            >
              <Plus className="size-3.5" />
              {activeTab === 'shops' ? '新增线上店铺' : '新增体验店'}
            </Button>
          </>
        }
      />

      {/* P0 实时联动说明条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-2.5 text-xs text-[#1D2129]">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
          <span>
            <strong>实时引擎热生效：</strong>
            调整店铺库存共享比例将立即重算「五层库存镜像」；关闭体验店「O2O接单开关」或调低最大并发单量，下一次同城模拟下单将自动跳过该店并回落至区域中心大仓。
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/strategy/warehouse-routing')}
          className="shrink-0 font-medium text-[#1664FF] hover:underline"
        >
          查看寻仓策略 →
        </button>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'shops' | 'stores')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="shops" icon={<ShoppingBag />} badge={shops.length}>
            线上店铺档案
          </TabsTrigger>
          <TabsTrigger
            value="stores"
            icon={<Store />}
            badge={storeOutlets.length}
            badgeTone="special"
          >
            线下强盛智联体验店（O2O）
          </TabsTrigger>
        </TabsList>

        <TabsContent value="shops">
          <ProTable
            tableId="foundation-shops"
            data={filteredShops}
            columns={shopColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索店铺编码或店铺名称..."
            searchValue={shopSearch}
            onSearchChange={setShopSearch}
            filterFields={shopFilterFields}
            filterValues={shopFilters}
            onFilterChange={setShopFilters}
            onResetFilters={() => {
              setShopSearch('');
              setShopFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_线上店铺档案.csv"
            onRowClick={(row) => setDrawerShopId(row.id)}
          />
        </TabsContent>

        <TabsContent value="stores" className="space-y-4">
          {/* 3家智联体验店实时 O2O 状态卡 */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {storeOutlets.map((st) => {
              const activeLoad = storeActiveLoadMap.get(st.physicalWarehouseId) ?? 0;
              const loadPct = Math.min(
                100,
                Math.round((activeLoad / Math.max(1, st.maxConcurrentOrders)) * 100),
              );
              return (
                <Card key={st.id} padding="md" hoverable className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[14px] text-slate-900 truncate">
                          {st.name}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {st.city} · {st.district} · 店长 {st.managerName}
                      </div>
                    </div>
                    <StatusPill tone={st.status === 'OPEN' ? 'success' : 'warning'} size="sm" dot>
                      {st.status === 'OPEN' ? '营业中' : '暂闭店'}
                    </StatusPill>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50/80 p-2.5 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400">O2O 接单开关</span>
                      <div className="mt-1 flex items-center gap-2">
                        <Switch
                          size="sm"
                          checked={st.o2oEnabled}
                          onCheckedChange={() => handleToggleStoreO2o(st)}
                        />
                        <span
                          className={
                            st.o2oEnabled
                              ? 'font-medium text-[#1664FF]'
                              : 'font-medium text-slate-400'
                          }
                        >
                          {st.o2oEnabled ? '实时接单' : '已熔断关闭'}
                        </span>
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">SLA与并发负载</span>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-800">
                        <Clock className="mr-1 inline size-3 text-slate-400" />
                        {st.acceptSlaMinutes}m · {activeLoad}/{st.maxConcurrentOrders}单
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>当前门店O2O负载占比</span>
                      <span className="font-mono tabular-nums">{loadPct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={
                          loadPct >= 80
                            ? 'h-full bg-[#CB2634] transition-all'
                            : 'h-full bg-[#1664FF] transition-all'
                        }
                        style={{ width: `${Math.max(loadPct, activeLoad > 0 ? 8 : 0)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                    <span className="font-mono text-[11px] text-slate-400">
                      {st.businessHours} · {st.terminalCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditStore(st)}
                      className="font-medium text-[#1664FF] hover:text-[#0E52DB]"
                    >
                      调整SLA/并发 →
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>

          <ProTable
            tableId="foundation-store-outlets"
            data={filteredStores}
            columns={storeColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索门店编码、体验店名称、城市、店长或POS终端..."
            searchValue={storeSearch}
            onSearchChange={setStoreSearch}
            filterFields={storeFilterFields}
            filterValues={storeFilters}
            onFilterChange={setStoreFilters}
            onResetFilters={() => {
              setStoreSearch('');
              setStoreFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_线下智联体验店档案.csv"
            onRowClick={(row) => setDrawerStoreId(row.id)}
          />
        </TabsContent>
      </Tabs>

      {/* 店铺详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerShop)}
        onOpenChange={(open) => {
          if (!open) setDrawerShopId(null);
        }}
        size="md"
        title={drawerShop?.name ?? '店铺档案详情'}
        docNo={drawerShop?.code}
        status={
          drawerShop && (
            <StatusPill tone={drawerShop.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
              {drawerShop.status === 'ACTIVE' ? '正常营业' : '暂停接单'}
            </StatusPill>
          )
        }
        footer={
          drawerShop && (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSimulateReauth(drawerShop)}
              >
                <KeyRound className="size-3.5" />
                模拟平台重授权
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditShop(drawerShop);
                  setDrawerShopId(null);
                }}
              >
                编辑店铺配置
              </Button>
            </div>
          )
        }
      >
        {drawerShop && (
          <Tabs defaultValue="basic">
            <TabsList variant="underline">
              <TabsTrigger value="basic">基础与授权</TabsTrigger>
              <TabsTrigger value="warehouses" badge={drawerShop.boundLogicalWarehouseIds.length}>
                绑定仓库与履约
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="basic" className="space-y-3.5">
              <DrawerSection title="店铺渠道与平台授权">
                <DrawerKvGrid
                  items={[
                    { label: '店铺编码', value: drawerShop.code, mono: true },
                    { label: '所属平台', value: PLATFORM_LABEL_MAP[drawerShop.platform] },
                    { label: '渠道属性', value: CHANNEL_TYPE_LABEL_MAP[drawerShop.channelType] },
                    { label: '经营模式', value: BUSINESS_MODE_LABEL_MAP[drawerShop.businessMode] },
                    {
                      label: '法人核算主体',
                      value: companyNameMap.get(drawerShop.companyId) ?? drawerShop.companyId,
                    },
                    {
                      label: '渠道库存共享比例',
                      value: formatRatioPercent(drawerShop.channelRatio, 0),
                      mono: true,
                    },
                    {
                      label: '协议扣点',
                      value: formatBasisPoints(drawerShop.commissionRateBP, 2),
                      mono: true,
                    },
                    { label: '当日截单时点', value: drawerShop.cutoffTime, mono: true },
                    {
                      label: '平台授权状态',
                      value: (
                        <StatusPill tone={AUTH_STATUS_META[drawerShop.authStatus].tone} size="sm" dot>
                          {AUTH_STATUS_META[drawerShop.authStatus].label}（至 {formatDate(drawerShop.authExpireAt)}）
                        </StatusPill>
                      ),
                    },
                    {
                      label: '实时订单数',
                      value: `${formatNumber(
                        salesOrders.filter((o) => o.shopId === drawerShop.id).length,
                      )} 单`,
                      mono: true,
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="warehouses" className="space-y-3.5">
              <DrawerSection title="默认发货实体仓">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">
                    {whNameMap.get(drawerShop.defaultPhysicalWarehouseId) ??
                      drawerShop.defaultPhysicalWarehouseId}
                  </span>
                  <span className="font-mono text-slate-400">
                    {drawerShop.defaultPhysicalWarehouseId}
                  </span>
                </div>
              </DrawerSection>
              <DrawerSection title="绑定供货逻辑仓清单">
                <div className="space-y-2">
                  {drawerShop.boundLogicalWarehouseIds.map((lwId) => (
                    <div
                      key={lwId}
                      className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-800">
                        {lwNameMap.get(lwId) ?? lwId}
                      </span>
                      <span className="font-mono text-slate-400">{lwId}</span>
                    </div>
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

      {/* 体验店详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerStore)}
        onOpenChange={(open) => {
          if (!open) setDrawerStoreId(null);
        }}
        size="md"
        title={drawerStore?.name ?? '体验店详情'}
        docNo={drawerStore?.code}
        status={
          drawerStore && (
            <StatusPill tone={drawerStore.o2oEnabled ? 'special' : 'neutral'} dot>
              {drawerStore.o2oEnabled ? 'O2O接单开启' : 'O2O接单关闭'}
            </StatusPill>
          )
        }
        footer={
          drawerStore && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerStoreId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditStore(drawerStore);
                  setDrawerStoreId(null);
                }}
              >
                编辑门店配置
              </Button>
            </div>
          )
        }
      >
        {drawerStore && (
          <div className="space-y-4">
            <DrawerSection title="门店营业与O2O履约参数">
              <DrawerKvGrid
                items={[
                  { label: '门店编码', value: drawerStore.code, mono: true },
                  { label: 'POS终端编号', value: drawerStore.terminalCode, mono: true },
                  { label: '所在省市区', value: `${drawerStore.province} ${drawerStore.city} ${drawerStore.district}` },
                  { label: '详细地址', value: drawerStore.address },
                  { label: '门店店长', value: drawerStore.managerName },
                  { label: '联系电话', value: drawerStore.contactPhone, mono: true },
                  { label: '营业时间', value: drawerStore.businessHours, mono: true },
                  { label: '接单SLA超时线', value: `${drawerStore.acceptSlaMinutes} 分钟`, mono: true },
                  { label: '最大并发单量', value: `${drawerStore.maxConcurrentOrders} 单`, mono: true },
                  {
                    label: '熔断兜底中心仓',
                    value:
                      whNameMap.get(drawerStore.fallbackCentralWarehouseId) ??
                      drawerStore.fallbackCentralWarehouseId,
                  },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="实时开关状态（点击即刻生效）">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-slate-800">O2O 同城发货接单</div>
                    <div className="text-[11px] text-slate-500">关闭后同城单不再分配至本门店仓</div>
                  </div>
                  <Switch
                    checked={drawerStore.o2oEnabled}
                    onCheckedChange={() => handleToggleStoreO2o(drawerStore)}
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-slate-800">线上买门店自提</div>
                    <div className="text-[11px] text-slate-500">支持核销提货码完成履约</div>
                  </div>
                  <Switch
                    checked={drawerStore.pickupEnabled}
                    onCheckedChange={() => handleToggleStorePickup(drawerStore)}
                  />
                </div>
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>

      {/* 新增/编辑店铺弹窗 */}
      <Dialog open={shopDialogOpen} onOpenChange={setShopDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{shopForm.id ? '编辑线上店铺档案' : '新增线上店铺档案'}</DialogTitle>
            <DialogDescription>
              保存后将通过无头引擎实时刷新该店铺的 L4 店铺同步镜像与寻仓供货范围。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FormField label="店铺编码" required>
                <Input
                  mono
                  value={shopForm.code}
                  onChange={(e) => setShopForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FormField>
              <FormField label="外部平台店铺号 (SellerId)">
                <Input
                  mono
                  value={shopForm.externalShopCode}
                  onChange={(e) =>
                    setShopForm((p) => ({ ...p, externalShopCode: e.target.value }))
                  }
                  placeholder="如 TMALL-SELLER-8810201"
                />
              </FormField>
              <FormField label="店铺名称" required>
                <Input
                  value={shopForm.name}
                  onChange={(e) => setShopForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 小红书强盛数码官方旗舰店"
                />
              </FormField>
              <FormField label="店铺运营负责人">
                <Input
                  value={shopForm.contactName}
                  onChange={(e) => setShopForm((p) => ({ ...p, contactName: e.target.value }))}
                />
              </FormField>
              <FormField label="所属平台">
                <Select
                  value={shopForm.platform}
                  onValueChange={(v) =>
                    setShopForm((p) => ({ ...p, platform: v as ChannelPlatform }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PLATFORM_LABEL_MAP) as ChannelPlatform[]).map((p) => (
                      <SelectItem key={p} value={p}>
                        {PLATFORM_LABEL_MAP[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="经营模式">
                <Select
                  value={shopForm.businessMode}
                  onValueChange={(v) =>
                    setShopForm((p) => ({ ...p, businessMode: v as Shop['businessMode'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(BUSINESS_MODE_LABEL_MAP) as Shop['businessMode'][]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {BUSINESS_MODE_LABEL_MAP[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="默认发货实体仓">
                <Select
                  value={shopForm.defaultPhysicalWarehouseId}
                  onValueChange={(v) =>
                    setShopForm((p) => ({ ...p, defaultPhysicalWarehouseId: v }))
                  }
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
              <FormField label="渠道库存共享比例 (%)">
                <Input
                  type="number"
                  mono
                  min={0}
                  max={100}
                  value={shopForm.channelRatioPercent}
                  onChange={(e) =>
                    setShopForm((p) => ({ ...p, channelRatioPercent: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="平台协议扣点 (%)">
                <Input
                  type="number"
                  step="0.1"
                  mono
                  value={shopForm.commissionRatePercent}
                  onChange={(e) =>
                    setShopForm((p) => ({ ...p, commissionRatePercent: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="当日截单时间">
                <Input
                  mono
                  value={shopForm.cutoffTime}
                  onChange={(e) => setShopForm((p) => ({ ...p, cutoffTime: e.target.value }))}
                  placeholder="16:00"
                />
              </FormField>
              <FormField label="默认售后退货仓">
                <Select
                  value={shopForm.defaultReturnWarehouseId}
                  onValueChange={(v) =>
                    setShopForm((p) => ({ ...p, defaultReturnWarehouseId: v }))
                  }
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
              <FormField label="拉单同步起始日期">
                <Input
                  type="date"
                  value={shopForm.orderSyncStartAt}
                  onChange={(e) =>
                    setShopForm((p) => ({ ...p, orderSyncStartAt: e.target.value }))
                  }
                />
              </FormField>
            </div>

            <FormField label="绑定供货逻辑仓（仅展示可售逻辑仓）">
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 sm:grid-cols-2">
                {logicalWarehouses
                  .filter((lw) => lw.sellable)
                  .map((lw) => {
                    const checked = shopForm.boundLogicalWarehouseIds.includes(lw.id);
                    return (
                      <label
                        key={lw.id}
                        className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(c) =>
                            setShopForm((p) => ({
                              ...p,
                              boundLogicalWarehouseIds: c
                                ? [...p.boundLogicalWarehouseIds, lw.id]
                                : p.boundLogicalWarehouseIds.filter((id) => id !== lw.id),
                            }))
                          }
                        />
                        <span className="truncate">{lw.name}</span>
                      </label>
                    );
                  })}
              </div>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setShopDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!shopForm.code.trim() || !shopForm.name.trim()}
              onClick={handleSaveShop}
            >
              <CheckCircle2 className="size-3.5" />
              保存并同步镜像
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑体验店弹窗 */}
      <Dialog open={storeDialogOpen} onOpenChange={setStoreDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{storeForm.id ? '编辑强盛智联体验店' : '新增线下智联体验店'}</DialogTitle>
            <DialogDescription>
              修改O2O开关、接单SLA或最大并发单量上限后，即刻影响同城智能寻仓路由与门店熔断逻辑。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="门店编码" required>
              <Input
                mono
                value={storeForm.code}
                onChange={(e) => setStoreForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="体验店名称" required>
              <Input
                value={storeForm.name}
                onChange={(e) => setStoreForm((p) => ({ ...p, name: e.target.value }))}
              />
            </FormField>
            <FormField label="营业时间">
              <Input
                mono
                value={storeForm.businessHours}
                onChange={(e) => setStoreForm((p) => ({ ...p, businessHours: e.target.value }))}
                placeholder="10:00-22:00"
              />
            </FormField>
            <FormField label="POS 终端编号">
              <Input
                mono
                value={storeForm.terminalCode}
                onChange={(e) => setStoreForm((p) => ({ ...p, terminalCode: e.target.value }))}
              />
            </FormField>
            <FormField label="接单超时SLA（分钟）" hint="默认15分钟，超时触发熔断重派大仓">
              <Input
                type="number"
                mono
                min={5}
                value={storeForm.acceptSlaMinutes}
                onChange={(e) => setStoreForm((p) => ({ ...p, acceptSlaMinutes: e.target.value }))}
              />
            </FormField>
            <FormField label="最大并发接单上限（单）" hint="达到上限后寻仓自动跳过该门店">
              <Input
                type="number"
                mono
                min={1}
                value={storeForm.maxConcurrentOrders}
                onChange={(e) =>
                  setStoreForm((p) => ({ ...p, maxConcurrentOrders: e.target.value }))
                }
              />
            </FormField>
            <FormField label="兜底中心大仓">
              <Select
                value={storeForm.fallbackCentralWarehouseId}
                onValueChange={(v) =>
                  setStoreForm((p) => ({ ...p, fallbackCentralWarehouseId: v }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {physicalWarehouses
                    .filter((w) => w.type !== 'STORE_WAREHOUSE')
                    .map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="门店店长 / 电话">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={storeForm.managerName}
                  onChange={(e) => setStoreForm((p) => ({ ...p, managerName: e.target.value }))}
                  placeholder="店长姓名"
                />
                <Input
                  mono
                  value={storeForm.contactPhone}
                  onChange={(e) => setStoreForm((p) => ({ ...p, contactPhone: e.target.value }))}
                  placeholder="联系电话"
                />
              </div>
            </FormField>
            <div className="sm:col-span-2 grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-800">开启 O2O 接单</div>
                  <div className="text-[11px] text-slate-500">允许承接同城即时发货订单</div>
                </div>
                <Switch
                  checked={storeForm.o2oEnabled}
                  onCheckedChange={(c) => setStoreForm((p) => ({ ...p, o2oEnabled: c }))}
                />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-800">开启到店自提</div>
                  <div className="text-[11px] text-slate-500">允许买家到店核销提货码</div>
                </div>
                <Switch
                  checked={storeForm.pickupEnabled}
                  onCheckedChange={(c) => setStoreForm((p) => ({ ...p, pickupEnabled: c }))}
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setStoreDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!storeForm.code.trim() || !storeForm.name.trim()}
              onClick={handleSaveStore}
            >
              保存门店配置
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
