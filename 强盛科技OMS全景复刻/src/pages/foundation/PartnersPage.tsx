import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Handshake,
  Plus,
  ShieldAlert,
  Truck,
  Upload,
  UserCircle2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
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
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { formatCents, formatDateTime, formatNumber, maskPhone } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { BusinessPartner, ChannelPlatform, CustomerProfile } from '@/types';
import {
  AuditLogList,
  COOPERATION_MODE_LABEL,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  MEMBER_LEVEL_META,
  PLATFORM_LABEL_MAP,
  PLATFORM_TONE_MAP,
  SETTLEMENT_TERMS_LABEL,
  updateAuxiliaryMaster,
  useFoundationDispatch,
} from './foundationUtils';

interface PartnerFormState {
  id?: string;
  code: string;
  name: string;
  shortName: string;
  partnerType: BusinessPartner['partnerType'];
  cooperationMode: BusinessPartner['cooperationMode'];
  province: string;
  city: string;
  address: string;
  contactName: string;
  contactPhone: string;
  settlementTerms: BusinessPartner['settlementTerms'];
  relatedSkuCount: string;
  status: BusinessPartner['status'];
}

export default function PartnersPage() {
  const partners = useOmsStore((s) => s.master.partners);
  const customers = useOmsStore((s) => s.master.customers);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const purchaseOrders = useOmsStore((s) => s.supplyPromo.purchaseOrders);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'SUPPLIER' | 'DEALER' | 'CUSTOMER'>('SUPPLIER');
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});

  const [drawerPartnerId, setDrawerPartnerId] = useState<string | null>(null);
  const [drawerCustomerId, setDrawerCustomerId] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<PartnerFormState>({
    code: '',
    name: '',
    shortName: '',
    partnerType: 'SUPPLIER',
    cooperationMode: 'DIRECT_PURCHASE',
    province: '广东省',
    city: '深圳市',
    address: '',
    contactName: '',
    contactPhone: '',
    settlementTerms: 'MONTHLY_30',
    relatedSkuCount: '2',
    status: 'ACTIVE',
  });

  const suppliers = useMemo(
    () => partners.filter((p) => p.partnerType === 'SUPPLIER'),
    [partners],
  );
  const dealers = useMemo(
    () => partners.filter((p) => p.partnerType === 'DEALER'),
    [partners],
  );

  const provinceOptions = useMemo(() => {
    const set = new Set<string>(['广东省', '江苏省', '浙江省', '上海市', '北京市']);
    for (const p of partners) set.add(p.province);
    return Array.from(set).map((pv) => ({ label: pv, value: pv }));
  }, [partners]);

  const filteredPartners = useMemo(() => {
    if (activeTab === 'CUSTOMER') return [];
    const base = activeTab === 'SUPPLIER' ? suppliers : dealers;
    const kw = searchValue.trim().toLowerCase();
    return base.filter((p) => {
      if (
        kw &&
        !p.code.toLowerCase().includes(kw) &&
        !p.name.toLowerCase().includes(kw) &&
        !p.shortName.toLowerCase().includes(kw) &&
        !p.contactName.toLowerCase().includes(kw) &&
        !p.city.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (filterValues.cooperationMode && p.cooperationMode !== filterValues.cooperationMode) {
        return false;
      }
      if (filterValues.province && p.province !== filterValues.province) return false;
      if (filterValues.settlementTerms && p.settlementTerms !== filterValues.settlementTerms) {
        return false;
      }
      if (filterValues.status && p.status !== filterValues.status) return false;
      return true;
    });
  }, [activeTab, dealers, filterValues, searchValue, suppliers]);

  const filteredCustomers = useMemo(() => {
    const kw = searchValue.trim().toLowerCase();
    return customers.filter((c) => {
      if (
        kw &&
        !c.customerNo.toLowerCase().includes(kw) &&
        !c.nickname.toLowerCase().includes(kw) &&
        !c.name.toLowerCase().includes(kw) &&
        !c.phoneMasked.includes(kw)
      ) {
        return false;
      }
      if (filterValues.platform && c.platform !== filterValues.platform) return false;
      if (filterValues.memberLevel && c.memberLevel !== filterValues.memberLevel) return false;
      if (filterValues.riskOnly === 'RISK' && !c.isRiskListed) return false;
      if (filterValues.riskOnly === 'NORMAL' && c.isRiskListed) return false;
      return true;
    });
  }, [customers, filterValues, searchValue]);

  const openCreatePartner = (type: BusinessPartner['partnerType']) => {
    const prefix = type === 'SUPPLIER' ? 'SUP' : 'DLR';
    const seq = String(partners.length + 1).padStart(2, '0');
    setForm({
      code: `${prefix}-QS-${seq}`,
      name: '',
      shortName: '',
      partnerType: type,
      cooperationMode: type === 'SUPPLIER' ? 'DIRECT_PURCHASE' : 'DROPSHIP',
      province: '广东省',
      city: '深圳市',
      address: '',
      contactName: '',
      contactPhone: '13800138999',
      settlementTerms: type === 'SUPPLIER' ? 'MONTHLY_30' : 'PREPAID',
      relatedSkuCount: '2',
      status: 'ACTIVE',
    });
    setDialogOpen(true);
  };

  const openEditPartner = (p: BusinessPartner) => {
    setForm({
      id: p.id,
      code: p.code,
      name: p.name,
      shortName: p.shortName,
      partnerType: p.partnerType,
      cooperationMode: p.cooperationMode,
      province: p.province,
      city: p.city,
      address: p.address,
      contactName: p.contactName,
      contactPhone: p.contactPhoneMasked,
      settlementTerms: p.settlementTerms,
      relatedSkuCount: String(p.relatedSkuCount),
      status: p.status,
    });
    setDialogOpen(true);
  };

  const handleSavePartner = () => {
    if (!form.code.trim() || !form.name.trim()) return;
    const record: BusinessPartner = {
      id: form.id ?? `PART-${Date.now()}`,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      shortName: form.shortName.trim() || form.name.trim(),
      partnerType: form.partnerType,
      cooperationMode: form.cooperationMode,
      province: form.province.trim() || '广东省',
      city: form.city.trim() || '深圳市',
      address: form.address.trim() || `${form.province}${form.city}`,
      contactName: form.contactName.trim() || '商务联系人',
      contactPhoneMasked: maskPhone(form.contactPhone.trim(), true),
      settlementTerms: form.settlementTerms,
      relatedSkuCount: Math.max(0, Number(form.relatedSkuCount) || 0),
      status: form.status,
    };

    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'partner',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: form.id
          ? `伙伴「${record.shortName}」已更新`
          : `已新增${record.partnerType === 'SUPPLIER' ? '供应商' : '经销商'}「${record.shortName}」`,
      },
    );
    if (res.ok) setDialogOpen(false);
  };

  const handleTogglePartnerStatus = (p: BusinessPartner) => {
    const nextStatus: BusinessPartner['status'] = p.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'partner',
        record: { ...p, status: nextStatus } as unknown as Record<string, unknown>,
      },
      { successTitle: nextStatus === 'ACTIVE' ? `已启用「${p.shortName}」` : `已停用「${p.shortName}」` },
    );
  };

  const handleMockImportPartner = () => {
    const isDealer = activeTab === 'DEALER';
    const seq = partners.length + 1;
    const record: BusinessPartner = isDealer
      ? {
          id: `PART-DLR-IMP-${Date.now()}`,
          code: `DLR-SW-${String(seq).padStart(2, '0')}`,
          name: '成都极速数码渠道分销有限公司',
          shortName: '成都极速数码',
          partnerType: 'DEALER',
          cooperationMode: 'DROPSHIP',
          province: '四川省',
          city: '成都市',
          address: '成都市高新区天府软件园C区7栋',
          contactName: '唐志远',
          contactPhoneMasked: '185****6608',
          settlementTerms: 'PREPAID',
          relatedSkuCount: 5,
          status: 'ACTIVE',
        }
      : {
          id: `PART-SUP-IMP-${Date.now()}`,
          code: `SUP-CBL-${String(seq).padStart(2, '0')}`,
          name: '惠州精工快充线材制造有限公司',
          shortName: '惠州精工线材',
          partnerType: 'SUPPLIER',
          cooperationMode: 'DIRECT_PURCHASE',
          province: '广东省',
          city: '惠州市',
          address: '惠州市仲恺高新区陈江智造园5栋',
          contactName: '叶明涛',
          contactPhoneMasked: '136****4820',
          settlementTerms: 'MONTHLY_30',
          relatedSkuCount: 2,
          status: 'ACTIVE',
        };
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'partner',
        record: record as unknown as Record<string, unknown>,
      },
      { successTitle: `模拟批量导入成功：新增「${record.shortName}」` },
    );
  };

  const handleToggleCustomerRisk = (cust: CustomerProfile) => {
    const nextRisk = !cust.isRiskListed;
    updateAuxiliaryMaster(
      (master) => ({
        ...master,
        customers: master.customers.map((c) =>
          c.id === cust.id ? { ...c, isRiskListed: nextRisk } : c,
        ),
      }),
      {
        action: 'MASTER_TOGGLE_CUSTOMER_RISK',
        summary: `${nextRisk ? '加入' : '移出'}风控名单：客户 ${cust.customerNo}（${cust.nickname}）`,
      },
    );
    pushToast({
      tone: nextRisk ? 'warning' : 'success',
      title: nextRisk ? '已加入风控观察名单' : '已移出风控名单',
      description: `客户 ${cust.nickname}（${cust.customerNo}）风控标记已实时同步`,
    });
  };

  const partnerColumns = useMemo<ColumnDef<BusinessPartner>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '伙伴编码',
        size: 118,
        meta: { mono: true, headerLabel: '编码' },
      },
      {
        accessorKey: 'name',
        header: '名称 / 简称',
        size: 220,
        meta: { headerLabel: '伙伴名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">{row.original.shortName}</div>
          </div>
        ),
      },
      {
        accessorKey: 'cooperationMode',
        header: '合作类型',
        size: 112,
        meta: { headerLabel: '合作类型' },
        cell: ({ row }) => (
          <StatusPill
            tone={
              row.original.cooperationMode === 'DIRECT_PURCHASE'
                ? 'info'
                : row.original.cooperationMode === 'DROPSHIP'
                  ? 'special'
                  : 'neutral'
            }
            size="sm"
          >
            {COOPERATION_MODE_LABEL[row.original.cooperationMode]}
          </StatusPill>
        ),
      },
      {
        id: 'region',
        header: '所在地区',
        size: 130,
        accessorFn: (p) => `${p.province} ${p.city}`,
        meta: { headerLabel: '地区' },
      },
      {
        accessorKey: 'contactName',
        header: '联系人 / 电话',
        size: 148,
        meta: { headerLabel: '联系人' },
        cell: ({ row }) => (
          <div>
            <div className="text-slate-800">{row.original.contactName}</div>
            <div className="font-mono text-[11px] tabular-nums text-slate-400">
              {row.original.contactPhoneMasked}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'settlementTerms',
        header: '结算周期',
        size: 112,
        meta: { headerLabel: '结算周期' },
        cell: ({ row }) => SETTLEMENT_TERMS_LABEL[row.original.settlementTerms],
      },
      {
        accessorKey: 'relatedSkuCount',
        header: '关联SKU数',
        size: 100,
        meta: { numeric: true, headerLabel: '关联SKU数' },
        cell: ({ row }) => `${formatNumber(row.original.relatedSkuCount)} 款`,
      },
      {
        accessorKey: 'status',
        header: '合作状态',
        size: 110,
        meta: { headerLabel: '合作状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleTogglePartnerStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '合作中' : '已停用'}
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
                onClick: () => openEditPartner(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerPartnerId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [],
  );

  const customerColumns = useMemo<ColumnDef<CustomerProfile>[]>(
    () => [
      {
        accessorKey: 'customerNo',
        header: '客户编号',
        size: 110,
        meta: { mono: true, headerLabel: '客户编号' },
      },
      {
        accessorKey: 'nickname',
        header: '买家昵称 / 姓名',
        size: 170,
        meta: { headerLabel: '昵称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.nickname}</div>
            <div className="text-[11px] text-slate-400">{row.original.name}</div>
          </div>
        ),
      },
      {
        accessorKey: 'phoneMasked',
        header: '脱敏手机号',
        size: 120,
        meta: { mono: true, headerLabel: '手机号' },
      },
      {
        accessorKey: 'platform',
        header: '主购平台',
        size: 112,
        meta: { headerLabel: '主购平台' },
        cell: ({ row }) => (
          <StatusPill tone={PLATFORM_TONE_MAP[row.original.platform]} size="sm">
            {PLATFORM_LABEL_MAP[row.original.platform]}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'memberLevel',
        header: '会员等级',
        size: 108,
        meta: { headerLabel: '会员等级' },
        cell: ({ row }) => {
          const meta = MEMBER_LEVEL_META[row.original.memberLevel];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'totalOrderCount',
        header: '累计单量',
        size: 96,
        meta: { numeric: true, headerLabel: '累计单量' },
        cell: ({ row }) => `${formatNumber(row.original.totalOrderCount)} 单`,
      },
      {
        accessorKey: 'totalSpentCents',
        header: '累计消费额',
        size: 124,
        meta: { numeric: true, headerLabel: '累计消费额' },
        cell: ({ row }) => formatCents(row.original.totalSpentCents),
      },
      {
        accessorKey: 'isRiskListed',
        header: '风控标记',
        size: 120,
        meta: { headerLabel: '风控状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.isRiskListed}
              onCheckedChange={() => handleToggleCustomerRisk(row.original)}
            />
            {row.original.isRiskListed ? (
              <StatusPill tone="danger" size="sm" dot>
                疑似黄牛
              </StatusPill>
            ) : (
              <StatusPill tone="success" size="sm">
                正常买家
              </StatusPill>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'lastOrderAt',
        header: '最近下单时间',
        size: 148,
        meta: { mono: true, headerLabel: '最近下单时间' },
        cell: ({ row }) => formatDateTime(row.original.lastOrderAt),
      },
    ],
    [],
  );

  const partnerFilterFields: FilterFieldConfig[] = [
    {
      key: 'cooperationMode',
      label: '合作类型',
      type: 'select',
      options: (Object.keys(COOPERATION_MODE_LABEL) as BusinessPartner['cooperationMode'][]).map(
        (k) => ({ label: COOPERATION_MODE_LABEL[k], value: k }),
      ),
    },
    {
      key: 'province',
      label: '省份地区',
      type: 'select',
      options: provinceOptions,
    },
    {
      key: 'settlementTerms',
      label: '结算周期',
      type: 'select',
      options: (Object.keys(SETTLEMENT_TERMS_LABEL) as BusinessPartner['settlementTerms'][]).map(
        (k) => ({ label: SETTLEMENT_TERMS_LABEL[k], value: k }),
      ),
    },
    {
      key: 'status',
      label: '状态',
      type: 'select',
      advanced: true,
      options: [
        { label: '合作中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const customerFilterFields: FilterFieldConfig[] = [
    {
      key: 'platform',
      label: '来源平台',
      type: 'select',
      options: (Object.keys(PLATFORM_LABEL_MAP) as ChannelPlatform[]).map((p) => ({
        label: PLATFORM_LABEL_MAP[p],
        value: p,
      })),
    },
    {
      key: 'memberLevel',
      label: '会员等级',
      type: 'select',
      options: (Object.keys(MEMBER_LEVEL_META) as CustomerProfile['memberLevel'][]).map((k) => ({
        label: MEMBER_LEVEL_META[k].label,
        value: k,
      })),
    },
    {
      key: 'riskOnly',
      label: '风控状态',
      type: 'select',
      options: [
        { label: '仅看风控名单', value: 'RISK' },
        { label: '仅看正常买家', value: 'NORMAL' },
      ],
    },
  ];

  const drawerPartner = partners.find((p) => p.id === drawerPartnerId) ?? null;
  const drawerCustomer = customers.find((c) => c.id === drawerCustomerId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="供应商与经销商档案"
        actions={
          activeTab !== 'CUSTOMER' ? (
            <>
              <Button variant="secondary" size="sm" onClick={handleMockImportPartner}>
                <Upload className="size-3.5" />
                模拟批量导入
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => openCreatePartner(activeTab)}
              >
                <Plus className="size-3.5" />
                新增{activeTab === 'SUPPLIER' ? '供应商' : '经销商'}
              </Button>
            </>
          ) : null
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          setActiveTab(v as 'SUPPLIER' | 'DEALER' | 'CUSTOMER');
          setSearchValue('');
          setFilterValues({});
        }}
      >
        <TabsList variant="underline">
          <TabsTrigger value="SUPPLIER" icon={<Truck />} badge={suppliers.length}>
            供应商档案
          </TabsTrigger>
          <TabsTrigger value="DEALER" icon={<Handshake />} badge={dealers.length}>
            经销商档案
          </TabsTrigger>
          <TabsTrigger value="CUSTOMER" icon={<UserCircle2 />} badge={customers.length}>
            全渠道客户档案
          </TabsTrigger>
        </TabsList>

        <TabsContent value="SUPPLIER">
          <ProTable
            tableId="foundation-suppliers"
            data={filteredPartners}
            columns={partnerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索供应商编码、名称、城市或联系人..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            filterFields={partnerFilterFields}
            filterValues={filterValues}
            onFilterChange={setFilterValues}
            onResetFilters={() => {
              setSearchValue('');
              setFilterValues({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_供应商档案.csv"
            onRowClick={(row) => setDrawerPartnerId(row.id)}
          />
        </TabsContent>

        <TabsContent value="DEALER">
          <ProTable
            tableId="foundation-dealers"
            data={filteredPartners}
            columns={partnerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索经销商编码、名称、城市或联系人..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            filterFields={partnerFilterFields}
            filterValues={filterValues}
            onFilterChange={setFilterValues}
            onResetFilters={() => {
              setSearchValue('');
              setFilterValues({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_经销商档案.csv"
            onRowClick={(row) => setDrawerPartnerId(row.id)}
          />
        </TabsContent>

        <TabsContent value="CUSTOMER">
          <ProTable
            tableId="foundation-customers"
            data={filteredCustomers}
            columns={customerColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索客户编号、买家昵称、姓名或手机号..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            filterFields={customerFilterFields}
            filterValues={filterValues}
            onFilterChange={setFilterValues}
            onResetFilters={() => {
              setSearchValue('');
              setFilterValues({});
            }}
            csvFileName="强盛科技_客户档案.csv"
            onRowClick={(row) => setDrawerCustomerId(row.id)}
          />
        </TabsContent>
      </Tabs>

      {/* 供应商/经销商详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerPartner)}
        onOpenChange={(open) => {
          if (!open) setDrawerPartnerId(null);
        }}
        size="md"
        title={drawerPartner?.name ?? '伙伴档案详情'}
        docNo={drawerPartner?.code}
        subtitle={
          drawerPartner
            ? `${drawerPartner.partnerType === 'SUPPLIER' ? '核心供应商' : '签约经销商'} · ${drawerPartner.province}${drawerPartner.city}`
            : undefined
        }
        status={
          drawerPartner && (
            <StatusPill tone={drawerPartner.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
              {drawerPartner.status === 'ACTIVE' ? '合作中' : '已停用'}
            </StatusPill>
          )
        }
        footer={
          drawerPartner && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerPartnerId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditPartner(drawerPartner);
                  setDrawerPartnerId(null);
                }}
              >
                编辑伙伴信息
              </Button>
            </div>
          )
        }
      >
        {drawerPartner && (
          <Tabs defaultValue="contact">
            <TabsList variant="underline">
              <TabsTrigger value="contact">联系地址与结算</TabsTrigger>
              <TabsTrigger value="skus" badge={drawerPartner.relatedSkuCount}>
                关联SKU与往来单据
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="contact" className="space-y-3.5">
              <DrawerSection title="联系与合作信息">
                <DrawerKvGrid
                  items={[
                    { label: '伙伴编码', value: drawerPartner.code, mono: true },
                    { label: '简称', value: drawerPartner.shortName },
                    { label: '合作模式', value: COOPERATION_MODE_LABEL[drawerPartner.cooperationMode] },
                    { label: '结算条款', value: SETTLEMENT_TERMS_LABEL[drawerPartner.settlementTerms] },
                    { label: '商务联系人', value: drawerPartner.contactName },
                    { label: '联系电话', value: drawerPartner.contactPhoneMasked, mono: true },
                    { label: '所在地区', value: `${drawerPartner.province} ${drawerPartner.city}` },
                    { label: '详细地址', value: drawerPartner.address },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="skus" className="space-y-3.5">
              <DrawerSection title="关联供货/代发基础物料">
                <div className="space-y-2">
                  {baseMaterials.slice(0, Math.max(1, drawerPartner.relatedSkuCount)).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium text-slate-800 mr-2">{m.code}</span>
                        <span className="text-slate-600">{m.name}</span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500">
                        成本 {formatCents(m.costPriceCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </DrawerSection>

              {drawerPartner.partnerType === 'SUPPLIER' && (
                <DrawerSection title="近期采购订单">
                  {purchaseOrders.filter((po) => po.supplierId === drawerPartner.id).length === 0 ? (
                    <p className="text-xs text-slate-400">暂无关联采购订单。</p>
                  ) : (
                    <div className="space-y-2">
                      {purchaseOrders
                        .filter((po) => po.supplierId === drawerPartner.id)
                        .map((po) => (
                          <div
                            key={po.id}
                            className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                          >
                            <DocLink docNo={po.poNo} docType="PURCHASE_ORDER" docId={po.id} />
                            <span className="tabular-nums font-medium text-slate-800">
                              {formatCents(po.totalAmountCents)}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </DrawerSection>
              )}
            </TabsContent>

            <TabsContent value="logs">
              <AuditLogList logs={foundationLogs} />
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>

      {/* 客户详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerCustomer)}
        onOpenChange={(open) => {
          if (!open) setDrawerCustomerId(null);
        }}
        size="md"
        title={drawerCustomer?.nickname ?? '客户档案详情'}
        docNo={drawerCustomer?.customerNo}
        status={
          drawerCustomer && (
            <StatusPill
              tone={drawerCustomer.isRiskListed ? 'danger' : MEMBER_LEVEL_META[drawerCustomer.memberLevel].tone}
              dot
            >
              {drawerCustomer.isRiskListed
                ? '风控拦截名单'
                : MEMBER_LEVEL_META[drawerCustomer.memberLevel].label}
            </StatusPill>
          )
        }
      >
        {drawerCustomer && (
          <div className="space-y-4">
            {drawerCustomer.isRiskListed && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-xs text-rose-800">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <div>该客户位于黄牛与高频风控观察名单中，下单触发大额或高件数将自动拦截进复审池。</div>
              </div>
            )}
            <DrawerSection title="客户画像与消费汇总">
              <DrawerKvGrid
                items={[
                  { label: '客户编号', value: drawerCustomer.customerNo, mono: true },
                  { label: '买家姓名', value: drawerCustomer.name },
                  { label: '脱敏手机号', value: drawerCustomer.phoneMasked, mono: true },
                  { label: '主要平台', value: PLATFORM_LABEL_MAP[drawerCustomer.platform] },
                  { label: '累计下单次数', value: `${formatNumber(drawerCustomer.totalOrderCount)} 单`, mono: true },
                  { label: '累计实付金额', value: formatCents(drawerCustomer.totalSpentCents), mono: true },
                  { label: '最近下单时间', value: formatDateTime(drawerCustomer.lastOrderAt), mono: true },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="历史关联销售单（点击单号联查OrderJourney）">
              {salesOrders.filter((o) => o.buyerId === drawerCustomer.id).length === 0 ? (
                <p className="text-xs text-slate-400">暂无近期销售订单记录。</p>
              ) : (
                <div className="space-y-2">
                  {salesOrders
                    .filter((o) => o.buyerId === drawerCustomer.id)
                    .map((ord) => (
                      <div
                        key={ord.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <DocLink docNo={ord.orderNo} docType="SALES_ORDER" docId={ord.id} />
                          <StatusPill tone="info" size="sm">
                            {ord.status}
                          </StatusPill>
                        </div>
                        <span className="tabular-nums font-medium text-slate-800">
                          {formatCents(ord.paidAmountCents)}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>

      {/* 新增/编辑供应商或经销商弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {form.id ? '编辑' : '新增'}
              {form.partnerType === 'SUPPLIER' ? '供应商' : '经销商'}档案
            </DialogTitle>
            <DialogDescription>
              维护合作模式、地区、联系信息与结算周期，保存后可供采购协同与B2B代发单直接选用。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="伙伴编码" required>
              <Input
                mono
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="简称" required>
              <Input
                value={form.shortName}
                onChange={(e) => setForm((p) => ({ ...p, shortName: e.target.value }))}
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="企业全称" required>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 深圳智联精密电子有限公司"
                />
              </FormField>
            </div>
            <FormField label="合作模式">
              <Select
                value={form.cooperationMode}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, cooperationMode: v as BusinessPartner['cooperationMode'] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(COOPERATION_MODE_LABEL) as BusinessPartner['cooperationMode'][]).map(
                    (k) => (
                      <SelectItem key={k} value={k}>
                        {COOPERATION_MODE_LABEL[k]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="结算条款">
              <Select
                value={form.settlementTerms}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, settlementTerms: v as BusinessPartner['settlementTerms'] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SETTLEMENT_TERMS_LABEL) as BusinessPartner['settlementTerms'][]).map(
                    (k) => (
                      <SelectItem key={k} value={k}>
                        {SETTLEMENT_TERMS_LABEL[k]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="省份">
              <Input
                value={form.province}
                onChange={(e) => setForm((p) => ({ ...p, province: e.target.value }))}
              />
            </FormField>
            <FormField label="城市">
              <Input
                value={form.city}
                onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="详细地址">
                <Input
                  value={form.address}
                  onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                />
              </FormField>
            </div>
            <FormField label="联系人">
              <Input
                value={form.contactName}
                onChange={(e) => setForm((p) => ({ ...p, contactName: e.target.value }))}
              />
            </FormField>
            <FormField label="联系电话">
              <Input
                mono
                value={form.contactPhone}
                onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!form.code.trim() || !form.name.trim()}
              onClick={handleSavePartner}
            >
              保存伙伴档案
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
