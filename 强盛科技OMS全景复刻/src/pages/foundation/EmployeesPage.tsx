import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Building2,
  Eye,
  EyeOff,
  Plus,
  Shield,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type BulkActionItem, type FilterFieldConfig } from '@/components/oms';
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
import { maskPhone } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { Employee } from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  useFoundationDispatch,
} from './foundationUtils';

interface EmployeeFormState {
  id?: string;
  employeeNo: string;
  name: string;
  phonePlain: string;
  email: string;
  companyId: string;
  orgIds: string[];
  position: string;
  auditGroupName: string;
  roleIds: string[];
  joinedAt: string;
  employmentStatus: Employee['employmentStatus'];
  accountStatus: Employee['accountStatus'];
}

const NO_AUDIT_GROUP = '__NONE__';

export default function EmployeesPage() {
  const companies = useOmsStore((s) => s.master.companies);
  const orgNodes = useOmsStore((s) => s.master.orgNodes);
  const employees = useOmsStore((s) => s.master.employees);
  const roles = useOmsStore((s) => s.ops.roles);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);
  const dispatchAction = useFoundationDispatch();

  const [selectedScope, setSelectedScope] = useState<{ type: 'ALL' | 'COMPANY' | 'ORG'; id: string }>({
    type: 'ALL',
    id: 'ALL',
  });
  const [searchValue, setSearchValue] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});
  const [revealPhones, setRevealPhones] = useState(false);

  const [drawerEmpId, setDrawerEmpId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [empForm, setEmpForm] = useState<EmployeeFormState>({
    employeeNo: '',
    name: '',
    phonePlain: '',
    email: '',
    companyId: companies[0]?.id ?? 'COMP-QS-HQ',
    orgIds: ['ORG-DEPT-EC'],
    position: '',
    auditGroupName: NO_AUDIT_GROUP,
    roleIds: ['ROLE-ORDER-AUDITOR'],
    joinedAt: new Date().toISOString().slice(0, 10),
    employmentStatus: 'ON_JOB',
    accountStatus: 'ENABLED',
  });

  // 批量分配审单组弹窗
  const [batchAuditOpen, setBatchAuditOpen] = useState(false);
  const [batchAuditRows, setBatchAuditRows] = useState<Employee[]>([]);
  const [batchAuditTarget, setBatchAuditTarget] = useState<string>('华东高值订单审单组');
  const [batchClearFn, setBatchClearFn] = useState<(() => void) | null>(null);

  const companyNameMap = useMemo(
    () => new Map(companies.map((c) => [c.id, c.shortName])),
    [companies],
  );
  const orgNameMap = useMemo(
    () => new Map(orgNodes.map((o) => [o.id, o.name])),
    [orgNodes],
  );
  const roleNameMap = useMemo(
    () => new Map(roles.map((r) => [r.id, r.name])),
    [roles],
  );

  const auditGroupOptions = useMemo(() => {
    const names = new Set<string>(['华东高值订单审单组', '直播大促极速审单组', '华南售后专项审单组']);
    for (const o of orgNodes) {
      if (o.orgType === 'AUDIT_GROUP') names.add(o.name);
    }
    for (const e of employees) {
      if (e.auditGroupName) names.add(e.auditGroupName);
    }
    return Array.from(names);
  }, [employees, orgNodes]);

  const filteredEmployees = useMemo(() => {
    const kw = searchValue.trim().toLowerCase();
    return employees.filter((emp) => {
      if (selectedScope.type === 'COMPANY' && emp.companyId !== selectedScope.id) {
        return false;
      }
      if (selectedScope.type === 'ORG' && !emp.orgIds.includes(selectedScope.id)) {
        return false;
      }
      if (
        kw &&
        !emp.employeeNo.toLowerCase().includes(kw) &&
        !emp.name.toLowerCase().includes(kw) &&
        !emp.phoneMasked.includes(kw) &&
        !(emp.phonePlain ?? '').includes(kw) &&
        !emp.email.toLowerCase().includes(kw) &&
        !emp.position.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (filterValues.employmentStatus && emp.employmentStatus !== filterValues.employmentStatus) {
        return false;
      }
      if (filterValues.accountStatus && emp.accountStatus !== filterValues.accountStatus) {
        return false;
      }
      if (filterValues.auditGroupName && emp.auditGroupName !== filterValues.auditGroupName) {
        return false;
      }
      return true;
    });
  }, [employees, filterValues, searchValue, selectedScope]);

  const openCreateEmployee = () => {
    setEmpForm({
      employeeNo: `QS${10001 + employees.length}`,
      name: '',
      phonePlain: '13800138000',
      email: '',
      companyId: selectedScope.type === 'COMPANY' ? selectedScope.id : companies[0]?.id ?? 'COMP-QS-HQ',
      orgIds: selectedScope.type === 'ORG' ? [selectedScope.id] : ['ORG-DEPT-EC'],
      position: '订单审核专员',
      auditGroupName: NO_AUDIT_GROUP,
      roleIds: ['ROLE-ORDER-AUDITOR'],
      joinedAt: new Date().toISOString().slice(0, 10),
      employmentStatus: 'ON_JOB',
      accountStatus: 'ENABLED',
    });
    setDialogOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    setEmpForm({
      id: emp.id,
      employeeNo: emp.employeeNo,
      name: emp.name,
      phonePlain: emp.phonePlain ?? emp.phoneMasked,
      email: emp.email,
      companyId: emp.companyId,
      orgIds: [...emp.orgIds],
      position: emp.position,
      auditGroupName: emp.auditGroupName ?? NO_AUDIT_GROUP,
      roleIds: [...emp.roleIds],
      joinedAt: emp.joinedAt,
      employmentStatus: emp.employmentStatus,
      accountStatus: emp.accountStatus,
    });
    setDialogOpen(true);
  };

  const handleSaveEmployee = () => {
    if (!empForm.employeeNo.trim() || !empForm.name.trim()) return;
    const phoneRaw = empForm.phonePlain.trim();
    const record: Employee = {
      id: empForm.id ?? `EMP-${Date.now()}`,
      employeeNo: empForm.employeeNo.trim().toUpperCase(),
      name: empForm.name.trim(),
      phonePlain: phoneRaw.includes('****') ? undefined : phoneRaw,
      phoneMasked: maskPhone(phoneRaw, true),
      email: empForm.email.trim() || `${empForm.employeeNo.trim().toLowerCase()}@qiangshengtech.cn`,
      companyId: empForm.companyId,
      orgIds: empForm.orgIds.length > 0 ? empForm.orgIds : ['ORG-GRP-01'],
      position: empForm.position.trim() || '运营专员',
      auditGroupName:
        empForm.auditGroupName === NO_AUDIT_GROUP ? undefined : empForm.auditGroupName,
      roleIds: empForm.roleIds.length > 0 ? empForm.roleIds : ['ROLE-ORDER-AUDITOR'],
      joinedAt: empForm.joinedAt || new Date().toISOString().slice(0, 10),
      employmentStatus: empForm.employmentStatus,
      accountStatus: empForm.accountStatus,
    };

    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'employee',
        record: record as unknown as Record<string, unknown>,
      },
      { successTitle: empForm.id ? `员工「${record.name}」档案已更新` : `已新增员工「${record.name}」` },
    );
    if (res.ok) setDialogOpen(false);
  };

  const handleToggleEmployment = (emp: Employee) => {
    const nextEmployment: Employee['employmentStatus'] =
      emp.employmentStatus === 'ON_JOB' ? 'RESIGNED' : 'ON_JOB';
    const nextAccount: Employee['accountStatus'] =
      nextEmployment === 'RESIGNED' ? 'LOCKED' : 'ENABLED';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'employee',
        record: {
          ...emp,
          employmentStatus: nextEmployment,
          accountStatus: nextAccount,
        } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextEmployment === 'ON_JOB'
            ? `已恢复「${emp.name}」在职状态`
            : `已将「${emp.name}」设为离职并锁定账号`,
      },
    );
  };

  const handleToggleAccount = (emp: Employee) => {
    const nextAccount: Employee['accountStatus'] =
      emp.accountStatus === 'ENABLED' ? 'LOCKED' : 'ENABLED';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'employee',
        record: { ...emp, accountStatus: nextAccount } as unknown as Record<string, unknown>,
      },
      {
        successTitle:
          nextAccount === 'ENABLED' ? `已解锁「${emp.name}」账号` : `已锁定「${emp.name}」账号`,
      },
    );
  };

  const handleConfirmBatchAudit = () => {
    if (batchAuditRows.length === 0) return;
    const targetName = batchAuditTarget === NO_AUDIT_GROUP ? undefined : batchAuditTarget;
    for (const emp of batchAuditRows) {
      dispatchAction(
        {
          type: 'MASTER_UPSERT_ENTITY',
          entity: 'employee',
          record: {
            ...emp,
            auditGroupName: targetName,
          } as unknown as Record<string, unknown>,
        },
        { silent: true },
      );
    }
    pushToast({
      tone: 'success',
      title: `已为 ${batchAuditRows.length} 名员工分配审单组`,
      description: targetName ? `目标审单组：${targetName}` : '已清空选中员工的审单组分配',
    });
    batchClearFn?.();
    setBatchAuditOpen(false);
  };

  const columns = useMemo<ColumnDef<Employee>[]>(
    () => [
      {
        accessorKey: 'employeeNo',
        header: '工号',
        size: 96,
        meta: { mono: true, headerLabel: '工号' },
      },
      {
        accessorKey: 'name',
        header: '姓名 / 职位',
        size: 150,
        meta: { headerLabel: '姓名' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">{row.original.position}</div>
          </div>
        ),
      },
      {
        accessorKey: 'phoneMasked',
        header: '联系电话',
        size: 132,
        meta: { mono: true, headerLabel: '联系电话' },
        cell: ({ row }) =>
          revealPhones
            ? row.original.phonePlain ?? row.original.phoneMasked
            : row.original.phoneMasked,
      },
      {
        accessorKey: 'companyId',
        header: '所属公司',
        size: 130,
        meta: { headerLabel: '所属公司' },
        cell: ({ row }) => companyNameMap.get(row.original.companyId) ?? row.original.companyId,
      },
      {
        id: 'orgs',
        header: '所属组织',
        size: 200,
        meta: {
          headerLabel: '所属组织',
          csvFormatter: (r: Employee) => r.orgIds.map((id) => orgNameMap.get(id) ?? id).join(' / '),
        },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.orgIds.map((id) => (
              <StatusPill key={id} tone="neutral" size="sm">
                {orgNameMap.get(id) ?? id}
              </StatusPill>
            ))}
          </div>
        ),
      },
      {
        accessorKey: 'auditGroupName',
        header: '分配审单组',
        size: 150,
        meta: { headerLabel: '审单组' },
        cell: ({ row }) =>
          row.original.auditGroupName ? (
            <StatusPill tone="special" size="sm">
              {row.original.auditGroupName}
            </StatusPill>
          ) : (
            <span className="text-xs text-slate-400">未分配</span>
          ),
      },
      {
        accessorKey: 'joinedAt',
        header: '入职日期',
        size: 108,
        meta: { mono: true, headerLabel: '入职日期' },
      },
      {
        accessorKey: 'employmentStatus',
        header: '在职状态',
        size: 112,
        meta: { headerLabel: '在职状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.employmentStatus === 'ON_JOB'}
              onCheckedChange={() => handleToggleEmployment(row.original)}
            />
            <StatusPill
              tone={row.original.employmentStatus === 'ON_JOB' ? 'success' : 'neutral'}
              size="sm"
              dot
            >
              {row.original.employmentStatus === 'ON_JOB' ? '在职' : '离职'}
            </StatusPill>
          </div>
        ),
      },
      {
        accessorKey: 'accountStatus',
        header: '账号态',
        size: 92,
        meta: { headerLabel: '账号状态' },
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.accountStatus === 'ENABLED' ? 'info' : 'danger'}
            size="sm"
          >
            {row.original.accountStatus === 'ENABLED' ? '正常' : '已锁定'}
          </StatusPill>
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
                onClick: () => openEditEmployee(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerEmpId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [companyNameMap, orgNameMap, revealPhones],
  );

  const filterFields: FilterFieldConfig[] = [
    {
      key: 'employmentStatus',
      label: '在职状态',
      type: 'select',
      options: [
        { label: '在职', value: 'ON_JOB' },
        { label: '已离职', value: 'RESIGNED' },
      ],
    },
    {
      key: 'accountStatus',
      label: '账号状态',
      type: 'select',
      options: [
        { label: '正常启用', value: 'ENABLED' },
        { label: '已锁定', value: 'LOCKED' },
      ],
    },
    {
      key: 'auditGroupName',
      label: '审单组',
      type: 'select',
      options: auditGroupOptions.map((g) => ({ label: g, value: g })),
    },
  ];

  const bulkActions: BulkActionItem<Employee>[] = [
    {
      key: 'assign-audit-group',
      label: '批量分配审单组',
      variant: 'primary',
      icon: <UserCheck />,
      onClick: (rows, clearSelection) => {
        setBatchAuditRows(rows);
        setBatchClearFn(() => clearSelection);
        setBatchAuditOpen(true);
      },
    },
    {
      key: 'mark-resigned',
      label: '批量变更为离职',
      variant: 'danger',
      icon: <UserMinus />,
      onClick: (rows, clearSelection) => {
        if (rows.length === 0) return;
        for (const emp of rows) {
          dispatchAction(
            {
              type: 'MASTER_UPSERT_ENTITY',
              entity: 'employee',
              record: {
                ...emp,
                employmentStatus: 'RESIGNED',
                accountStatus: 'LOCKED',
              } as unknown as Record<string, unknown>,
            },
            { silent: true },
          );
        }
        pushToast({
          tone: 'success',
          title: `已将 ${rows.length} 名员工置为离职并锁定账号`,
          description: '相关操作已写入操作审计日志',
        });
        clearSelection();
      },
    },
  ];

  const drawerEmp = employees.find((e) => e.id === drawerEmpId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="员工档案"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRevealPhones((v) => !v)}
            >
              {revealPhones ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              {revealPhones ? '隐藏手机号' : '明文查看手机'}
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateEmployee}>
              <Plus className="size-3.5" />
              新增员工
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左侧公司/组织树筛选 */}
        <Card className="lg:col-span-3">
          <CardHeader bordered title="公司与组织筛选" description="点击任意公司或部门即时联动筛选" />
          <CardContent className="pt-3 space-y-2">
            <button
              type="button"
              onClick={() => setSelectedScope({ type: 'ALL', id: 'ALL' })}
              className={
                selectedScope.type === 'ALL'
                  ? 'flex w-full items-center justify-between rounded-md bg-[#EEF4FF] px-2.5 py-1.5 text-xs font-semibold text-[#1664FF]'
                  : 'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100'
              }
            >
              <span className="inline-flex items-center gap-1.5">
                <Users className="size-3.5" />
                全部员工
              </span>
              <span className="font-mono text-[11px] tabular-nums">{employees.length}</span>
            </button>

            <div className="space-y-2 pt-1">
              {companies.map((comp) => {
                const compEmps = employees.filter((e) => e.companyId === comp.id);
                const compOrgs = orgNodes.filter((o) => o.companyId === comp.id);
                const isCompSelected =
                  selectedScope.type === 'COMPANY' && selectedScope.id === comp.id;

                return (
                  <div key={comp.id} className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedScope({ type: 'COMPANY', id: comp.id })}
                      className={
                        isCompSelected
                          ? 'flex w-full items-center justify-between rounded-md bg-[#EEF4FF] px-2 py-1.5 text-xs font-semibold text-[#1664FF]'
                          : 'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100'
                      }
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                        <Building2 className="size-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{comp.shortName}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                        {compEmps.length}
                      </span>
                    </button>
                    <div className="ml-3.5 space-y-0.5 border-l border-slate-200/80 pl-2">
                      {compOrgs.map((org) => {
                        const count = employees.filter((e) => e.orgIds.includes(org.id)).length;
                        const isOrgSelected =
                          selectedScope.type === 'ORG' && selectedScope.id === org.id;
                        return (
                          <button
                            key={org.id}
                            type="button"
                            onClick={() => setSelectedScope({ type: 'ORG', id: org.id })}
                            className={
                              isOrgSelected
                                ? 'flex w-full items-center justify-between rounded-md bg-[#EEF4FF] px-2 py-1 text-xs font-medium text-[#1664FF]'
                                : 'flex w-full items-center justify-between rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100'
                            }
                          >
                            <span className="truncate">{org.name}</span>
                            <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-slate-400">
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* 右侧 ProTable */}
        <div className="lg:col-span-9">
          <ProTable
            tableId="foundation-employees"
            data={filteredEmployees}
            columns={columns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索工号、姓名、手机号、邮箱或职位..."
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            filterFields={filterFields}
            filterValues={filterValues}
            onFilterChange={setFilterValues}
            onResetFilters={() => {
              setSearchValue('');
              setFilterValues({});
              setSelectedScope({ type: 'ALL', id: 'ALL' });
            }}
            enableRowSelection
            bulkActions={bulkActions}
            pinnedRight={['actions']}
            csvFileName="强盛科技_员工档案.csv"
            toolbarExtra={
              selectedScope.type !== 'ALL' ? (
                <StatusPill tone="info" size="sm">
                  筛选范围：
                  {selectedScope.type === 'COMPANY'
                    ? companyNameMap.get(selectedScope.id)
                    : orgNameMap.get(selectedScope.id)}
                </StatusPill>
              ) : null
            }
            onRowClick={(row) => setDrawerEmpId(row.id)}
          />
        </div>
      </div>

      {/* 员工详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerEmp)}
        onOpenChange={(open) => {
          if (!open) setDrawerEmpId(null);
        }}
        size="md"
        title={drawerEmp?.name ?? '员工档案详情'}
        docNo={drawerEmp?.employeeNo}
        subtitle={drawerEmp ? `${drawerEmp.position} · ${drawerEmp.email}` : undefined}
        status={
          drawerEmp && (
            <StatusPill
              tone={drawerEmp.employmentStatus === 'ON_JOB' ? 'success' : 'neutral'}
              dot
            >
              {drawerEmp.employmentStatus === 'ON_JOB' ? '在职' : '已离职'}
            </StatusPill>
          )
        }
        footer={
          drawerEmp && (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleToggleAccount(drawerEmp)}
              >
                {drawerEmp.accountStatus === 'ENABLED' ? '锁定登录账号' : '解锁登录账号'}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditEmployee(drawerEmp);
                  setDrawerEmpId(null);
                }}
              >
                编辑员工
              </Button>
            </div>
          )
        }
      >
        {drawerEmp && (
          <Tabs defaultValue="profile">
            <TabsList variant="underline">
              <TabsTrigger value="profile">基础档案</TabsTrigger>
              <TabsTrigger value="orgRole" badge={drawerEmp.orgIds.length + drawerEmp.roleIds.length}>
                所属组织与角色
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="profile" className="space-y-3.5">
              <DrawerSection title="个人与在职信息">
                <DrawerKvGrid
                  items={[
                    { label: '工号', value: drawerEmp.employeeNo, mono: true },
                    { label: '姓名', value: drawerEmp.name },
                    {
                      label: '联系电话',
                      value: revealPhones
                        ? drawerEmp.phonePlain ?? drawerEmp.phoneMasked
                        : drawerEmp.phoneMasked,
                      mono: true,
                    },
                    { label: '企业邮箱', value: drawerEmp.email, mono: true },
                    { label: '所属公司', value: companyNameMap.get(drawerEmp.companyId) ?? drawerEmp.companyId },
                    { label: '职位', value: drawerEmp.position },
                    { label: '分配审单组', value: drawerEmp.auditGroupName ?? '未分配' },
                    { label: '入职日期', value: drawerEmp.joinedAt, mono: true },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="orgRole" className="space-y-3.5">
              <DrawerSection title="所属组织列表">
                <div className="flex flex-wrap gap-2">
                  {drawerEmp.orgIds.map((id) => (
                    <StatusPill key={id} tone="info">
                      {orgNameMap.get(id) ?? id}
                    </StatusPill>
                  ))}
                </div>
              </DrawerSection>
              <DrawerSection title="RBAC 权限角色">
                <div className="space-y-2">
                  {drawerEmp.roleIds.map((roleId) => {
                    const role = roles.find((r) => r.id === roleId);
                    return (
                      <div
                        key={roleId}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Shield className="size-3.5 text-[#1664FF]" />
                          <span className="font-medium text-slate-900">
                            {role?.name ?? roleNameMap.get(roleId) ?? roleId}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {role?.dataScope ?? 'ALL'}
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

      {/* 新增/编辑员工弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{empForm.id ? '编辑员工档案' : '新增员工档案'}</DialogTitle>
            <DialogDescription>
              维护员工所属公司、多组织归属、审单组分配及RBAC角色权限。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FormField label="员工工号" required>
                <Input
                  mono
                  value={empForm.employeeNo}
                  onChange={(e) => setEmpForm((p) => ({ ...p, employeeNo: e.target.value }))}
                />
              </FormField>
              <FormField label="员工姓名" required>
                <Input
                  value={empForm.name}
                  onChange={(e) => setEmpForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 林晓峰"
                />
              </FormField>
              <FormField label="手机号">
                <Input
                  mono
                  value={empForm.phonePlain}
                  onChange={(e) => setEmpForm((p) => ({ ...p, phonePlain: e.target.value }))}
                />
              </FormField>
              <FormField label="企业邮箱">
                <Input
                  mono
                  value={empForm.email}
                  onChange={(e) => setEmpForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="name@qiangshengtech.cn"
                />
              </FormField>
              <FormField label="所属公司">
                <Select
                  value={empForm.companyId}
                  onValueChange={(v) => setEmpForm((p) => ({ ...p, companyId: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.shortName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="职位">
                <Input
                  value={empForm.position}
                  onChange={(e) => setEmpForm((p) => ({ ...p, position: e.target.value }))}
                />
              </FormField>
              <FormField label="分配审单组">
                <Select
                  value={empForm.auditGroupName}
                  onValueChange={(v) => setEmpForm((p) => ({ ...p, auditGroupName: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_AUDIT_GROUP}>不分配审单组</SelectItem>
                    {auditGroupOptions.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="入职日期">
                <Input
                  type="date"
                  mono
                  value={empForm.joinedAt}
                  onChange={(e) => setEmpForm((p) => ({ ...p, joinedAt: e.target.value }))}
                />
              </FormField>
            </div>

            <FormField label="所属组织（可多选）">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                {orgNodes.map((org) => {
                  const checked = empForm.orgIds.includes(org.id);
                  return (
                    <label
                      key={org.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) => {
                          setEmpForm((p) => ({
                            ...p,
                            orgIds: c
                              ? [...p.orgIds, org.id]
                              : p.orgIds.filter((id) => id !== org.id),
                          }));
                        }}
                      />
                      <span className="truncate">{org.name}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>

            <FormField label="RBAC 权限角色（可多选）">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                {roles.map((role) => {
                  const checked = empForm.roleIds.includes(role.id);
                  return (
                    <label
                      key={role.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) => {
                          setEmpForm((p) => ({
                            ...p,
                            roleIds: c
                              ? [...p.roleIds, role.id]
                              : p.roleIds.filter((id) => id !== role.id),
                          }));
                        }}
                      />
                      <span className="truncate">{role.name}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!empForm.employeeNo.trim() || !empForm.name.trim()}
              onClick={handleSaveEmployee}
            >
              保存员工档案
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 批量分配审单组弹窗 */}
      <Dialog open={batchAuditOpen} onOpenChange={setBatchAuditOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>批量分配审单组</DialogTitle>
            <DialogDescription>
              已选中 {batchAuditRows.length} 名员工，请选择目标审单小组并即时生效。
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <FormField label="目标审单组">
              <Select value={batchAuditTarget} onValueChange={setBatchAuditTarget}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_AUDIT_GROUP}>清空审单组</SelectItem>
                  {auditGroupOptions.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBatchAuditOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleConfirmBatchAudit}>
              确认分配
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
