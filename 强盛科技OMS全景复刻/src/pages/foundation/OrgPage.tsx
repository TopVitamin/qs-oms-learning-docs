import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig } from '@/components/oms';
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
import { formatBasisPoints, formatDate, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import type { Company, CompanyOrgNode } from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  ORG_TYPE_META,
  PROCUREMENT_MODE_LABEL,
  useFoundationDispatch,
} from './foundationUtils';

interface CompanyFormState {
  id?: string;
  code: string;
  name: string;
  shortName: string;
  creditCode: string;
  procurementMode: Company['procurementMode'];
  independentAccounting: boolean;
  legalPerson: string;
  taxRatePercent: string;
  status: Company['status'];
}

interface OrgFormState {
  id?: string;
  code: string;
  name: string;
  companyId: string;
  parentId: string;
  orgType: CompanyOrgNode['orgType'];
  leaderName: string;
  memberCount: string;
  sortOrder: string;
  status: CompanyOrgNode['status'];
}

const ROOT_PARENT_VALUE = '__ROOT__';

export default function OrgPage() {
  const companies = useOmsStore((s) => s.master.companies);
  const orgNodes = useOmsStore((s) => s.master.orgNodes);
  const employees = useOmsStore((s) => s.master.employees);
  const shops = useOmsStore((s) => s.master.shops);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'companies' | 'orgTree'>('companies');

  // Tab1 筛选态
  const [compSearch, setCompSearch] = useState('');
  const [compFilters, setCompFilters] = useState<Record<string, unknown>>({});

  // Tab2 左树右表筛选态
  const [selectedOrgId, setSelectedOrgId] = useState<string>('ALL');
  const [expandedNodeIds, setExpandedNodeIds] = useState<Set<string>>(
    () => new Set(['ORG-GRP-01', 'ORG-DEPT-EC', 'ORG-DEPT-RET']),
  );
  const [orgSearch, setOrgSearch] = useState('');
  const [orgFilters, setOrgFilters] = useState<Record<string, unknown>>({});

  // 详情抽屉
  const [drawerCompanyId, setDrawerCompanyId] = useState<string | null>(null);
  const [drawerOrgId, setDrawerOrgId] = useState<string | null>(null);

  // 新增/编辑弹窗
  const [companyDialogOpen, setCompanyDialogOpen] = useState(false);
  const [companyForm, setCompanyForm] = useState<CompanyFormState>({
    code: '',
    name: '',
    shortName: '',
    creditCode: '',
    procurementMode: 'CENTRALIZED',
    independentAccounting: true,
    legalPerson: '',
    taxRatePercent: '13',
    status: 'ACTIVE',
  });

  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [orgForm, setOrgForm] = useState<OrgFormState>({
    code: '',
    name: '',
    companyId: companies[0]?.id ?? 'COMP-QS-HQ',
    parentId: 'ORG-GRP-01',
    orgType: 'DEPARTMENT',
    leaderName: '',
    memberCount: '8',
    sortOrder: '50',
    status: 'ACTIVE',
  });

  const companyNameMap = useMemo(
    () => new Map(companies.map((c) => [c.id, c.shortName || c.name])),
    [companies],
  );
  const orgNameMap = useMemo(
    () => new Map(orgNodes.map((o) => [o.id, o.name])),
    [orgNodes],
  );

  // 收集某节点及全部子孙节点 ID，用于左树点击联动筛选
  const getDescendantIds = useMemo(() => {
    const childMap = new Map<string, string[]>();
    for (const node of orgNodes) {
      if (node.parentId) {
        const list = childMap.get(node.parentId) ?? [];
        list.push(node.id);
        childMap.set(node.parentId, list);
      }
    }
    return (rootId: string): Set<string> => {
      const result = new Set<string>([rootId]);
      const queue = [rootId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const childId of childMap.get(cur) ?? []) {
          if (!result.has(childId)) {
            result.add(childId);
            queue.push(childId);
          }
        }
      }
      return result;
    };
  }, [orgNodes]);

  // Tab1 过滤后公司数据
  const filteredCompanies = useMemo(() => {
    const kw = compSearch.trim().toLowerCase();
    return companies.filter((c) => {
      if (
        kw &&
        !c.code.toLowerCase().includes(kw) &&
        !c.name.toLowerCase().includes(kw) &&
        !c.shortName.toLowerCase().includes(kw) &&
        !c.creditCode.toLowerCase().includes(kw) &&
        !c.legalPerson.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (compFilters.procurementMode && c.procurementMode !== compFilters.procurementMode) {
        return false;
      }
      if (compFilters.status && c.status !== compFilters.status) {
        return false;
      }
      return true;
    });
  }, [companies, compFilters, compSearch]);

  // Tab2 过滤后组织节点数据
  const filteredOrgNodes = useMemo(() => {
    const kw = orgSearch.trim().toLowerCase();
    const subtree = selectedOrgId === 'ALL' ? null : getDescendantIds(selectedOrgId);
    return [...orgNodes]
      .filter((o) => {
        if (subtree && !subtree.has(o.id)) return false;
        if (
          kw &&
          !o.code.toLowerCase().includes(kw) &&
          !o.name.toLowerCase().includes(kw) &&
          !o.leaderName.toLowerCase().includes(kw)
        ) {
          return false;
        }
        if (orgFilters.companyId && o.companyId !== orgFilters.companyId) return false;
        if (orgFilters.orgType && o.orgType !== orgFilters.orgType) return false;
        if (orgFilters.status && o.status !== orgFilters.status) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [getDescendantIds, orgFilters, orgNodes, orgSearch, selectedOrgId]);

  const openCreateCompany = () => {
    setCompanyForm({
      code: `QS-SUB-${String(companies.length + 1).padStart(2, '0')}`,
      name: '',
      shortName: '',
      creditCode: '91440300MA5QS0000A',
      procurementMode: 'CENTRALIZED',
      independentAccounting: true,
      legalPerson: '',
      taxRatePercent: '13',
      status: 'ACTIVE',
    });
    setCompanyDialogOpen(true);
  };

  const openEditCompany = (comp: Company) => {
    setCompanyForm({
      id: comp.id,
      code: comp.code,
      name: comp.name,
      shortName: comp.shortName,
      creditCode: comp.creditCode,
      procurementMode: comp.procurementMode,
      independentAccounting: comp.independentAccounting,
      legalPerson: comp.legalPerson,
      taxRatePercent: String(comp.taxRateDefaultBP / 100),
      status: comp.status,
    });
    setCompanyDialogOpen(true);
  };

  const handleSaveCompany = () => {
    if (!companyForm.code.trim() || !companyForm.name.trim()) return;
    const taxRateNum = Number(companyForm.taxRatePercent);
    const existing = companyForm.id
      ? companies.find((c) => c.id === companyForm.id)
      : undefined;
    const record: Company = {
      id: companyForm.id ?? `COMP-${Date.now()}`,
      code: companyForm.code.trim().toUpperCase(),
      name: companyForm.name.trim(),
      shortName: companyForm.shortName.trim() || companyForm.name.trim(),
      creditCode: companyForm.creditCode.trim(),
      procurementMode: companyForm.procurementMode,
      independentAccounting: companyForm.independentAccounting,
      legalPerson: companyForm.legalPerson.trim() || '周致远',
      taxRateDefaultBP: Number.isFinite(taxRateNum) ? Math.round(taxRateNum * 100) : 1300,
      status: companyForm.status,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'company',
        record: record as unknown as Record<string, unknown>,
      },
      { successTitle: companyForm.id ? '公司档案已更新' : '已新增公司主体' },
    );
    if (res.ok) setCompanyDialogOpen(false);
  };

  const handleToggleCompanyStatus = (comp: Company) => {
    const nextStatus: Company['status'] = comp.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'company',
        record: { ...comp, status: nextStatus } as unknown as Record<string, unknown>,
      },
      { successTitle: nextStatus === 'ACTIVE' ? `已启用「${comp.shortName}」` : `已停用「${comp.shortName}」` },
    );
  };

  const openCreateOrg = (presetParentId?: string) => {
    setOrgForm({
      code: `QS-ORG-${String(orgNodes.length + 1).padStart(2, '0')}`,
      name: '',
      companyId: companies[0]?.id ?? 'COMP-QS-HQ',
      parentId:
        presetParentId ??
        (selectedOrgId !== 'ALL' ? selectedOrgId : orgNodes[0]?.id ?? ROOT_PARENT_VALUE),
      orgType: 'DEPARTMENT',
      leaderName: '',
      memberCount: '6',
      sortOrder: String((orgNodes.length + 1) * 10),
      status: 'ACTIVE',
    });
    setOrgDialogOpen(true);
  };

  const openEditOrg = (node: CompanyOrgNode) => {
    setOrgForm({
      id: node.id,
      code: node.code,
      name: node.name,
      companyId: node.companyId,
      parentId: node.parentId ?? ROOT_PARENT_VALUE,
      orgType: node.orgType,
      leaderName: node.leaderName,
      memberCount: String(node.memberCount),
      sortOrder: String(node.sortOrder),
      status: node.status,
    });
    setOrgDialogOpen(true);
  };

  const handleSaveOrg = () => {
    if (!orgForm.code.trim() || !orgForm.name.trim()) return;
    const record: CompanyOrgNode = {
      id: orgForm.id ?? `ORG-${Date.now()}`,
      code: orgForm.code.trim().toUpperCase(),
      name: orgForm.name.trim(),
      companyId: orgForm.companyId,
      parentId: orgForm.parentId === ROOT_PARENT_VALUE ? null : orgForm.parentId,
      orgType: orgForm.orgType,
      leaderName: orgForm.leaderName.trim() || '待指派',
      memberCount: Math.max(0, Number(orgForm.memberCount) || 0),
      sortOrder: Math.max(1, Number(orgForm.sortOrder) || 10),
      status: orgForm.status,
    };
    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'orgNode',
        record: record as unknown as Record<string, unknown>,
      },
      { successTitle: orgForm.id ? '组织节点已更新' : '已新增组织节点' },
    );
    if (res.ok) {
      if (record.parentId) {
        setExpandedNodeIds((prev) => new Set([...prev, record.parentId!]));
      }
      setOrgDialogOpen(false);
    }
  };

  const handleToggleOrgStatus = (node: CompanyOrgNode) => {
    const nextStatus: CompanyOrgNode['status'] = node.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'orgNode',
        record: { ...node, status: nextStatus } as unknown as Record<string, unknown>,
      },
      { successTitle: nextStatus === 'ACTIVE' ? `已启用「${node.name}」` : `已停用「${node.name}」` },
    );
  };

  const handleAdjustOrgSort = (node: CompanyOrgNode, delta: number) => {
    const nextSort = Math.max(1, node.sortOrder + delta);
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'orgNode',
        record: { ...node, sortOrder: nextSort } as unknown as Record<string, unknown>,
      },
      { successTitle: `「${node.name}」排序已调整为 ${nextSort}` },
    );
  };

  const handleDeleteOrg = (node: CompanyOrgNode) => {
    dispatchAction(
      { type: 'MASTER_DELETE_ENTITY', entity: 'orgNode', id: node.id },
      { successTitle: `已删除组织「${node.name}」`, errorTitle: '删除组织被拦截' },
    );
  };

  // Tab1 公司列定义
  const companyColumns = useMemo<ColumnDef<Company>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '公司编码',
        size: 110,
        meta: { mono: true, headerLabel: '公司编码' },
      },
      {
        accessorKey: 'name',
        header: '公司全称 / 简称',
        size: 240,
        meta: { headerLabel: '公司全称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">{row.original.shortName}</div>
          </div>
        ),
      },
      {
        accessorKey: 'creditCode',
        header: '统一社会信用代码',
        size: 190,
        meta: { mono: true, headerLabel: '统一社会信用代码' },
      },
      {
        accessorKey: 'procurementMode',
        header: '采购模式',
        size: 120,
        meta: { headerLabel: '采购模式' },
        cell: ({ row }) => (
          <StatusPill
            tone={row.original.procurementMode === 'CENTRALIZED' ? 'info' : 'special'}
            size="sm"
          >
            {PROCUREMENT_MODE_LABEL[row.original.procurementMode]}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'independentAccounting',
        header: '独立核算',
        size: 96,
        meta: { align: 'center', headerLabel: '独立核算' },
        cell: ({ row }) => (
          <StatusPill tone={row.original.independentAccounting ? 'success' : 'neutral'} size="sm">
            {row.original.independentAccounting ? '独立核算' : '合并核算'}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'taxRateDefaultBP',
        header: '默认税率',
        size: 96,
        meta: { numeric: true, headerLabel: '默认税率' },
        cell: ({ row }) => formatBasisPoints(row.original.taxRateDefaultBP, 1),
      },
      {
        accessorKey: 'legalPerson',
        header: '法定代表人',
        size: 100,
        meta: { headerLabel: '法定代表人' },
      },
      {
        id: 'orgCount',
        header: '下属组织/店铺',
        size: 120,
        meta: { numeric: true, headerLabel: '下属组织与店铺' },
        accessorFn: (c) => orgNodes.filter((o) => o.companyId === c.id).length,
        cell: ({ row }) => {
          const oCount = orgNodes.filter((o) => o.companyId === row.original.id).length;
          const sCount = shops.filter((s) => s.companyId === row.original.id).length;
          return (
            <span className="tabular-nums text-xs text-slate-600">
              {oCount} 组织 / {sCount} 店
            </span>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 110,
        meta: { headerLabel: '启用状态' },
        cell: ({ row }) => (
          <div className="flex items-center gap-2" data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.status === 'ACTIVE'}
              onCheckedChange={() => handleToggleCompanyStatus(row.original)}
              aria-label={`切换 ${row.original.shortName} 状态`}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '启用中' : '已停用'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 130,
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
                onClick: () => openEditCompany(row.original),
              },
              {
                key: 'detail',
                label: '详情',
                onClick: () => setDrawerCompanyId(row.original.id),
              },
            ]}
          />
        ),
      },
    ],
    [orgNodes, shops],
  );

  // Tab2 组织列定义
  const orgColumns = useMemo<ColumnDef<CompanyOrgNode>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '组织编码',
        size: 115,
        meta: { mono: true, headerLabel: '组织编码' },
      },
      {
        accessorKey: 'name',
        header: '组织名称',
        size: 185,
        meta: { headerLabel: '组织名称' },
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-900">{row.original.name}</div>
            <div className="text-[11px] text-slate-400">
              上级：{row.original.parentId ? orgNameMap.get(row.original.parentId) ?? row.original.parentId : '集团根节点'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'orgType',
        header: '组织类型',
        size: 115,
        meta: { headerLabel: '组织类型' },
        cell: ({ row }) => {
          const meta = ORG_TYPE_META[row.original.orgType];
          return (
            <StatusPill tone={meta.tone} size="sm">
              {meta.label}
            </StatusPill>
          );
        },
      },
      {
        accessorKey: 'companyId',
        header: '归属公司',
        size: 135,
        meta: { headerLabel: '归属公司' },
        cell: ({ row }) => companyNameMap.get(row.original.companyId) ?? row.original.companyId,
      },
      {
        accessorKey: 'leaderName',
        header: '负责人',
        size: 92,
        meta: { headerLabel: '负责人' },
      },
      {
        accessorKey: 'memberCount',
        header: '编制/在档人数',
        size: 120,
        meta: { numeric: true, headerLabel: '成员数' },
        cell: ({ row }) => {
          const archived = employees.filter((e) => e.orgIds.includes(row.original.id)).length;
          return (
            <span className="tabular-nums text-xs">
              <strong className="text-slate-900">{formatNumber(row.original.memberCount)}</strong>
              <span className="ml-1 text-slate-400">（档案 {archived}）</span>
            </span>
          );
        },
      },
      {
        accessorKey: 'sortOrder',
        header: '排序',
        size: 96,
        meta: { align: 'center', headerLabel: '排序' },
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1" data-stop-row-click="true">
            <span className="w-6 font-mono text-xs tabular-nums text-slate-600">
              {row.original.sortOrder}
            </span>
            <button
              type="button"
              aria-label="上移排序"
              onClick={() => handleAdjustOrgSort(row.original, -5)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
            >
              <ArrowUp className="size-3" />
            </button>
            <button
              type="button"
              aria-label="下移排序"
              onClick={() => handleAdjustOrgSort(row.original, 5)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[#1664FF]"
            >
              <ArrowDown className="size-3" />
            </button>
          </div>
        ),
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
              onCheckedChange={() => handleToggleOrgStatus(row.original)}
            />
            <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
              {row.original.status === 'ACTIVE' ? '启用' : '停用'}
            </StatusPill>
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 150,
        enableSorting: false,
        enableHiding: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' },
        cell: ({ row }) => (
          <div className="flex items-center justify-start gap-1" data-stop-row-click="true">
            <Button size="xs" variant="ghost" onClick={() => openEditOrg(row.original)}>
              编辑
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="text-rose-600 hover:bg-rose-50"
              onClick={() => handleDeleteOrg(row.original)}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ),
      },
    ],
    [companyNameMap, employees, orgNameMap],
  );

  // 递归渲染左侧组织树
  const renderOrgTree = (parentId: string | null, depth = 0) => {
    const children = orgNodes
      .filter((n) => n.parentId === parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (children.length === 0) return null;

    return (
      <div className={depth > 0 ? 'ml-3.5 border-l border-slate-200/80 pl-2' : 'space-y-0.5'}>
        {children.map((node) => {
          const hasChildren = orgNodes.some((n) => n.parentId === node.id);
          const isExpanded = expandedNodeIds.has(node.id);
          const isSelected = selectedOrgId === node.id;

          return (
            <div key={node.id}>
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
                        setExpandedNodeIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(node.id)) next.delete(node.id);
                          else next.add(node.id);
                          return next;
                        })
                      }
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700"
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
                    onClick={() => setSelectedOrgId(node.id)}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {node.name}
                  </button>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[11.5px] tabular-nums text-slate-500">
                  {node.memberCount}
                </span>
              </div>
              {hasChildren && isExpanded && renderOrgTree(node.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  const companyFilterFields: FilterFieldConfig[] = [
    {
      key: 'procurementMode',
      label: '采购模式',
      type: 'select',
      options: [
        { label: '集团统采', value: 'CENTRALIZED' },
        { label: '子公司自采', value: 'INDEPENDENT' },
      ],
    },
    {
      key: 'status',
      label: '启用状态',
      type: 'select',
      options: [
        { label: '启用中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const orgFilterFields: FilterFieldConfig[] = [
    {
      key: 'companyId',
      label: '归属公司',
      type: 'select',
      options: companies.map((c) => ({ label: c.shortName, value: c.id })),
    },
    {
      key: 'orgType',
      label: '组织类型',
      type: 'select',
      options: (Object.keys(ORG_TYPE_META) as CompanyOrgNode['orgType'][]).map((k) => ({
        label: ORG_TYPE_META[k].label,
        value: k,
      })),
    },
    {
      key: 'status',
      label: '启用状态',
      type: 'select',
      options: [
        { label: '启用中', value: 'ACTIVE' },
        { label: '已停用', value: 'DISABLED' },
      ],
    },
  ];

  const drawerCompany = companies.find((c) => c.id === drawerCompanyId) ?? null;
  const drawerOrg = orgNodes.find((o) => o.id === drawerOrgId) ?? null;
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="公司与组织架构"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => openCreateOrg()}>
              <FolderTree className="size-3.5" />
              新增组织节点
            </Button>
            <Button variant="primary" size="sm" onClick={openCreateCompany}>
              <Plus className="size-3.5" />
              新增公司主体
            </Button>
          </>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'companies' | 'orgTree')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="companies" icon={<Building2 />} badge={companies.length}>
            公司法人档案
          </TabsTrigger>
          <TabsTrigger value="orgTree" icon={<FolderTree />} badge={orgNodes.length}>
            组织架构树与成员统计
          </TabsTrigger>
        </TabsList>

        <TabsContent value="companies">
          <ProTable
            tableId="foundation-companies"
            data={filteredCompanies}
            columns={companyColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索公司编码、全称、信用代码或法人..."
            searchValue={compSearch}
            onSearchChange={setCompSearch}
            filterFields={companyFilterFields}
            filterValues={compFilters}
            onFilterChange={setCompFilters}
            onResetFilters={() => {
              setCompSearch('');
              setCompFilters({});
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_公司法人档案.csv"
            onRowClick={(row) => setDrawerCompanyId(row.id)}
          />
        </TabsContent>

        <TabsContent value="orgTree">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左侧组织树 */}
            <Card className="lg:col-span-3 flex flex-col">
              <CardHeader
                bordered
                title="组织架构树"
                description={`共 ${orgNodes.length} 个组织单元`}
                extra={
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-[#1664FF]"
                    onClick={() => openCreateOrg()}
                  >
                    <Plus className="size-3.5" />
                    新增
                  </Button>
                }
              />
              <CardContent className="pt-3 space-y-1">
                <button
                  type="button"
                  onClick={() => setSelectedOrgId('ALL')}
                  className={
                    selectedOrgId === 'ALL'
                      ? 'flex w-full items-center justify-between rounded-md bg-[#EEF4FF] px-2.5 py-1.5 text-xs font-semibold text-[#1664FF]'
                      : 'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100'
                  }
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="size-3.5" />
                    全部组织架构
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">{orgNodes.length}</span>
                </button>
                <div className="pt-1">{renderOrgTree(null)}</div>
              </CardContent>
            </Card>

            {/* 右侧组织与成员统计台账 */}
            <div className="lg:col-span-9">
              <ProTable
                tableId="foundation-org-nodes"
                data={filteredOrgNodes}
                columns={orgColumns}
                getRowId={(r) => r.id}
                searchPlaceholder="搜索组织编码、名称或负责人..."
                searchValue={orgSearch}
                onSearchChange={setOrgSearch}
                filterFields={orgFilterFields}
                filterValues={orgFilters}
                onFilterChange={setOrgFilters}
                onResetFilters={() => {
                  setOrgSearch('');
                  setOrgFilters({});
                  setSelectedOrgId('ALL');
                }}
                pinnedRight={['actions']}
                csvFileName="强盛科技_组织架构明细.csv"
                toolbarExtra={
                  selectedOrgId !== 'ALL' ? (
                    <StatusPill tone="special" size="sm">
                      当前节点：{orgNameMap.get(selectedOrgId) ?? selectedOrgId}
                    </StatusPill>
                  ) : null
                }
                onRowClick={(row) => setDrawerOrgId(row.id)}
              />
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* 公司详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerCompany)}
        onOpenChange={(open) => {
          if (!open) setDrawerCompanyId(null);
        }}
        size="md"
        title={drawerCompany?.name ?? '公司档案详情'}
        docNo={drawerCompany?.code}
        status={
          drawerCompany && (
            <StatusPill tone={drawerCompany.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
              {drawerCompany.status === 'ACTIVE' ? '启用中' : '已停用'}
            </StatusPill>
          )
        }
        footer={
          drawerCompany && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerCompanyId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditCompany(drawerCompany);
                  setDrawerCompanyId(null);
                }}
              >
                编辑公司档案
              </Button>
            </div>
          )
        }
      >
        {drawerCompany && (
          <Tabs defaultValue="info">
            <TabsList variant="underline">
              <TabsTrigger value="info">基础信息</TabsTrigger>
              <TabsTrigger
                value="relations"
                badge={
                  orgNodes.filter((o) => o.companyId === drawerCompany.id).length +
                  shops.filter((s) => s.companyId === drawerCompany.id).length
                }
              >
                下属组织与关联店铺
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="info" className="space-y-3.5">
              <DrawerSection title="法人与财税基础档案">
                <DrawerKvGrid
                  items={[
                    { label: '公司编码', value: drawerCompany.code, mono: true },
                    { label: '公司简称', value: drawerCompany.shortName },
                    { label: '统一社会信用代码', value: drawerCompany.creditCode, mono: true },
                    { label: '法定代表人', value: drawerCompany.legalPerson },
                    { label: '采购模式', value: PROCUREMENT_MODE_LABEL[drawerCompany.procurementMode] },
                    { label: '核算属性', value: drawerCompany.independentAccounting ? '独立财务核算' : '集团合并核算' },
                    { label: '默认销项税率', value: formatBasisPoints(drawerCompany.taxRateDefaultBP, 1), mono: true },
                    { label: '建档日期', value: formatDate(drawerCompany.createdAt), mono: true },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="relations" className="space-y-3.5">
              <DrawerSection title="下属组织单元">
                <div className="space-y-2">
                  {orgNodes
                    .filter((o) => o.companyId === drawerCompany.id)
                    .map((org) => (
                      <div
                        key={org.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slate-400">{org.code}</span>
                          <span className="font-medium text-slate-800">{org.name}</span>
                          <StatusPill tone={ORG_TYPE_META[org.orgType].tone} size="sm">
                            {ORG_TYPE_META[org.orgType].label}
                          </StatusPill>
                        </div>
                        <span className="tabular-nums text-slate-500">
                          负责人 {org.leaderName} · {org.memberCount} 人
                        </span>
                      </div>
                    ))}
                </div>
              </DrawerSection>

              <DrawerSection title="主体归属销售店铺">
                <div className="space-y-2">
                  {shops
                    .filter((s) => s.companyId === drawerCompany.id)
                    .map((shop) => (
                      <div
                        key={shop.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono text-slate-400 mr-2">{shop.code}</span>
                          <span className="font-medium text-slate-800">{shop.name}</span>
                        </div>
                        <StatusPill tone={shop.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm" dot>
                          {shop.status === 'ACTIVE' ? '营业中' : '已暂停'}
                        </StatusPill>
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

      {/* 组织详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerOrg)}
        onOpenChange={(open) => {
          if (!open) setDrawerOrgId(null);
        }}
        size="md"
        title={drawerOrg?.name ?? '组织单元详情'}
        docNo={drawerOrg?.code}
        status={
          drawerOrg && (
            <StatusPill tone={ORG_TYPE_META[drawerOrg.orgType].tone}>
              {ORG_TYPE_META[drawerOrg.orgType].label}
            </StatusPill>
          )
        }
        footer={
          drawerOrg && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerOrgId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditOrg(drawerOrg);
                  setDrawerOrgId(null);
                }}
              >
                编辑组织
              </Button>
            </div>
          )
        }
      >
        {drawerOrg && (
          <div className="space-y-4">
            <DrawerSection title="组织基础属性">
              <DrawerKvGrid
                items={[
                  { label: '组织编码', value: drawerOrg.code, mono: true },
                  { label: '归属公司', value: companyNameMap.get(drawerOrg.companyId) ?? drawerOrg.companyId },
                  {
                    label: '上级组织',
                    value: drawerOrg.parentId ? orgNameMap.get(drawerOrg.parentId) ?? drawerOrg.parentId : '集团根节点',
                  },
                  { label: '负责人', value: drawerOrg.leaderName },
                  { label: '编制人数', value: `${formatNumber(drawerOrg.memberCount)} 人`, mono: true },
                  { label: '显示排序', value: drawerOrg.sortOrder, mono: true },
                ]}
              />
            </DrawerSection>

            <DrawerSection
              title={`在档关联员工（${employees.filter((e) => e.orgIds.includes(drawerOrg.id)).length} 人）`}
            >
              {employees.filter((e) => e.orgIds.includes(drawerOrg.id)).length === 0 ? (
                <p className="text-xs text-slate-400">该组织下暂未分配在档员工记录。</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {employees
                    .filter((e) => e.orgIds.includes(drawerOrg.id))
                    .map((emp) => (
                      <div key={emp.id} className="flex items-center justify-between py-2 text-xs">
                        <div>
                          <span className="font-mono text-slate-400 mr-2">{emp.employeeNo}</span>
                          <span className="font-medium text-slate-800">{emp.name}</span>
                          <span className="ml-2 text-slate-500">{emp.position}</span>
                        </div>
                        <StatusPill
                          tone={emp.employmentStatus === 'ON_JOB' ? 'success' : 'neutral'}
                          size="sm"
                          dot
                        >
                          {emp.employmentStatus === 'ON_JOB' ? '在职' : '离职'}
                        </StatusPill>
                      </div>
                    ))}
                </div>
              )}
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>

      {/* 新增/编辑公司弹窗 */}
      <Dialog open={companyDialogOpen} onOpenChange={setCompanyDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{companyForm.id ? '编辑公司主体' : '新增公司主体'}</DialogTitle>
            <DialogDescription>
              公司法人主体用于绑定店铺开票税率、采购结算主体与财务独立核算口径。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="公司编码" required>
              <Input
                mono
                value={companyForm.code}
                onChange={(e) => setCompanyForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="例如 QS-SC"
              />
            </FormField>
            <FormField label="公司简称" required>
              <Input
                value={companyForm.shortName}
                onChange={(e) => setCompanyForm((p) => ({ ...p, shortName: e.target.value }))}
                placeholder="例如 强盛华南子公司"
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="工商注册全称" required>
                <Input
                  value={companyForm.name}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 广州强盛智联科技有限公司"
                />
              </FormField>
            </div>
            <FormField label="统一社会信用代码" required>
              <Input
                mono
                value={companyForm.creditCode}
                onChange={(e) => setCompanyForm((p) => ({ ...p, creditCode: e.target.value }))}
              />
            </FormField>
            <FormField label="法定代表人">
              <Input
                value={companyForm.legalPerson}
                onChange={(e) => setCompanyForm((p) => ({ ...p, legalPerson: e.target.value }))}
              />
            </FormField>
            <FormField label="采购模式">
              <Select
                value={companyForm.procurementMode}
                onValueChange={(v) =>
                  setCompanyForm((p) => ({ ...p, procurementMode: v as Company['procurementMode'] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CENTRALIZED">集团统采</SelectItem>
                  <SelectItem value="INDEPENDENT">子公司自采</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="默认销项税率 (%)">
              <Input
                type="number"
                mono
                value={companyForm.taxRatePercent}
                onChange={(e) => setCompanyForm((p) => ({ ...p, taxRatePercent: e.target.value }))}
              />
            </FormField>
            <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">开启财务独立核算</div>
                <div className="text-[11px] text-slate-500">开启后应收应退单按本公司维度生成关账账期</div>
              </div>
              <Switch
                checked={companyForm.independentAccounting}
                onCheckedChange={(checked) =>
                  setCompanyForm((p) => ({ ...p, independentAccounting: checked }))
                }
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setCompanyDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!companyForm.code.trim() || !companyForm.name.trim()}
              onClick={handleSaveCompany}
            >
              保存公司档案
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑组织弹窗 */}
      <Dialog open={orgDialogOpen} onOpenChange={setOrgDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{orgForm.id ? '编辑组织节点' : '新增组织节点'}</DialogTitle>
            <DialogDescription>
              新增审单组或门店运营组后，可在「员工档案」中直接将员工分配至对应组织。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <FormField label="组织编码" required>
              <Input
                mono
                value={orgForm.code}
                onChange={(e) => setOrgForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="组织名称" required>
              <Input
                value={orgForm.name}
                onChange={(e) => setOrgForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如 华南大促审单组"
              />
            </FormField>
            <FormField label="归属公司">
              <Select
                value={orgForm.companyId}
                onValueChange={(v) => setOrgForm((p) => ({ ...p, companyId: v }))}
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
            <FormField label="上级组织">
              <Select
                value={orgForm.parentId}
                onValueChange={(v) => setOrgForm((p) => ({ ...p, parentId: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ROOT_PARENT_VALUE}>无（集团根节点）</SelectItem>
                  {orgNodes
                    .filter((o) => o.id !== orgForm.id)
                    .map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="组织类型">
              <Select
                value={orgForm.orgType}
                onValueChange={(v) =>
                  setOrgForm((p) => ({ ...p, orgType: v as CompanyOrgNode['orgType'] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ORG_TYPE_META) as CompanyOrgNode['orgType'][]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {ORG_TYPE_META[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="负责人">
              <Input
                value={orgForm.leaderName}
                onChange={(e) => setOrgForm((p) => ({ ...p, leaderName: e.target.value }))}
                placeholder="例如 王若彤"
              />
            </FormField>
            <FormField label="编制成员数">
              <Input
                type="number"
                mono
                value={orgForm.memberCount}
                onChange={(e) => setOrgForm((p) => ({ ...p, memberCount: e.target.value }))}
              />
            </FormField>
            <FormField label="显示排序">
              <Input
                type="number"
                mono
                value={orgForm.sortOrder}
                onChange={(e) => setOrgForm((p) => ({ ...p, sortOrder: e.target.value }))}
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setOrgDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!orgForm.code.trim() || !orgForm.name.trim()}
              onClick={handleSaveOrg}
            >
              保存组织节点
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
