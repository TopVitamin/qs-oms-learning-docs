import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowUpRight,
  FolderKanban,
  Lock,
  Plus,
  ShieldAlert,
  Sparkles,
  Tag,
  Tags,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { ProTable, TableActions, type FilterFieldConfig, type StatusTabItem } from '@/components/oms';
import {
  Button,
  Checkbox,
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
import { formatCents } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { TagDefinition, TagGroup } from '@/types';
import {
  AuditLogList,
  DrawerKvGrid,
  DrawerSection,
  FormField,
  STATUS_TONE_OPTIONS,
  TAG_TARGET_LABEL,
  updateAuxiliaryMaster,
  useFoundationDispatch,
} from './foundationUtils';

interface TagFormState {
  id?: string;
  code: string;
  name: string;
  groupId: string;
  tone: StatusTone;
  tagType: TagDefinition['tagType'];
  isExceptionTag: boolean;
  applyTargets: TagDefinition['applyTargets'];
  builtIn: boolean;
  enabled: boolean;
}

interface TagGroupFormState {
  id?: string;
  code: string;
  name: string;
  description: string;
  sortOrder: string;
}

const ALL_APPLY_TARGETS: TagDefinition['applyTargets'] = [
  'SALES_ORDER',
  'FULFILLMENT',
  'AFTER_SALES',
  'CUSTOMER',
];

export default function TagsPage() {
  const navigate = useNavigate();
  const tags = useOmsStore((s) => s.master.tags);
  const tagGroups = useOmsStore((s) => s.master.tagGroups);
  const strategies = useOmsStore((s) => s.strategies);
  const salesOrders = useOmsStore((s) => s.orders.salesOrders);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);
  const dispatchAction = useFoundationDispatch();

  const [activeTab, setActiveTab] = useState<'tags' | 'groups'>('tags');
  const [statusTab, setStatusTab] = useState<string>('ALL');
  const [tagSearch, setTagSearch] = useState('');
  const [tagFilters, setTagFilters] = useState<Record<string, unknown>>({});

  const [groupSearch, setGroupSearch] = useState('');
  const [drawerTagId, setDrawerTagId] = useState<string | null>(null);

  // 标签新增/编辑弹窗
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [tagForm, setTagForm] = useState<TagFormState>({
    code: '',
    name: '',
    groupId: tagGroups[0]?.id ?? 'TG-PROMO',
    tone: 'special',
    tagType: 'DYNAMIC',
    isExceptionTag: false,
    applyTargets: ['SALES_ORDER', 'FULFILLMENT'],
    builtIn: false,
    enabled: true,
  });

  // 分组新增/编辑弹窗
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [groupForm, setGroupForm] = useState<TagGroupFormState>({
    code: '',
    name: '',
    description: '',
    sortOrder: '5',
  });

  const groupNameMap = useMemo(
    () => new Map(tagGroups.map((g) => [g.id, g.name])),
    [tagGroups],
  );

  // 反查每个标签被多少策略规则引用 & 命中多少订单
  const tagUsageMap = useMemo(() => {
    const map = new Map<string, { ruleCount: number; orderCount: number }>();
    for (const tag of tags) {
      const ruleCount = strategies.filter((r) =>
        JSON.stringify(r).includes(tag.code),
      ).length;
      const orderCount = salesOrders.filter((o) => o.tags.includes(tag.code)).length;
      map.set(tag.code, { ruleCount, orderCount });
    }
    return map;
  }, [salesOrders, strategies, tags]);

  const filteredTags = useMemo(() => {
    const kw = tagSearch.trim().toLowerCase();
    return tags.filter((t) => {
      if (statusTab === 'DYNAMIC' && t.tagType !== 'DYNAMIC') return false;
      if (statusTab === 'STATIC' && t.tagType !== 'STATIC') return false;
      if (statusTab === 'EXCEPTION' && !t.isExceptionTag) return false;
      if (
        kw &&
        !t.code.toLowerCase().includes(kw) &&
        !t.name.toLowerCase().includes(kw)
      ) {
        return false;
      }
      if (tagFilters.groupId && t.groupId !== tagFilters.groupId) return false;
      if (tagFilters.tone && t.tone !== tagFilters.tone) return false;
      if (tagFilters.applyTarget && !t.applyTargets.includes(tagFilters.applyTarget as TagDefinition['applyTargets'][number])) {
        return false;
      }
      if (tagFilters.enabled === 'ON' && !t.enabled) return false;
      if (tagFilters.enabled === 'OFF' && t.enabled) return false;
      return true;
    });
  }, [statusTab, tagFilters, tagSearch, tags]);

  const filteredGroups = useMemo(() => {
    const kw = groupSearch.trim().toLowerCase();
    return [...tagGroups]
      .filter(
        (g) =>
          !kw ||
          g.code.toLowerCase().includes(kw) ||
          g.name.toLowerCase().includes(kw) ||
          g.description.toLowerCase().includes(kw),
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [groupSearch, tagGroups]);

  // ============== 标签 CRUD（全部走真实 dispatch） ==============

  const openCreateTag = () => {
    setTagForm({
      code: `TAG_CUSTOM_${String(tags.length + 1).padStart(2, '0')}`,
      name: '',
      groupId: tagGroups[0]?.id ?? 'TG-PROMO',
      tone: 'special',
      tagType: 'DYNAMIC',
      isExceptionTag: false,
      applyTargets: ['SALES_ORDER', 'FULFILLMENT'],
      builtIn: false,
      enabled: true,
    });
    setTagDialogOpen(true);
  };

  const openEditTag = (t: TagDefinition) => {
    setTagForm({
      id: t.id,
      code: t.code,
      name: t.name,
      groupId: t.groupId,
      tone: t.tone,
      tagType: t.tagType,
      isExceptionTag: t.isExceptionTag,
      applyTargets: [...t.applyTargets],
      builtIn: t.builtIn,
      enabled: t.enabled,
    });
    setTagDialogOpen(true);
  };

  const handleSaveTag = () => {
    if (!tagForm.code.trim() || !tagForm.name.trim()) return;
    const record: TagDefinition = {
      id: tagForm.id ?? `TAG-${Date.now()}`,
      code: tagForm.code.trim().toUpperCase(),
      name: tagForm.name.trim(),
      groupId: tagForm.groupId,
      tone: tagForm.tone,
      tagType: tagForm.tagType,
      isExceptionTag: tagForm.isExceptionTag,
      applyTargets:
        tagForm.applyTargets.length > 0 ? tagForm.applyTargets : ['SALES_ORDER'],
      builtIn: tagForm.builtIn,
      enabled: tagForm.enabled,
    };

    const res = dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'tag',
        record: record as unknown as Record<string, unknown>,
      },
      {
        successTitle: tagForm.id
          ? `标签「${record.name}」已更新并同步全站`
          : `已新增标签「${record.name}」（立即可用于订单与打标策略）`,
      },
    );
    if (res.ok) setTagDialogOpen(false);
  };

  const handleToggleTagEnabled = (t: TagDefinition) => {
    const nextVal = !t.enabled;
    dispatchAction(
      {
        type: 'MASTER_UPSERT_ENTITY',
        entity: 'tag',
        record: { ...t, enabled: nextVal } as unknown as Record<string, unknown>,
      },
      {
        successTitle: nextVal ? `已启用标签「${t.name}」` : `已停用标签「${t.name}」`,
      },
    );
  };

  const handleDeleteTag = (t: TagDefinition) => {
    dispatchAction(
      { type: 'MASTER_DELETE_ENTITY', entity: 'tag', id: t.id },
      {
        successTitle: `已删除自定义标签「${t.name}」`,
        errorTitle: '内置标签删除受保护',
      },
    );
  };

  // ============== 标签分组 CRUD ==============

  const openCreateGroup = () => {
    setGroupForm({
      code: `GROUP_CUSTOM_${tagGroups.length + 1}`,
      name: '',
      description: '',
      sortOrder: String(tagGroups.length + 1),
    });
    setGroupDialogOpen(true);
  };

  const openEditGroup = (g: TagGroup) => {
    setGroupForm({
      id: g.id,
      code: g.code,
      name: g.name,
      description: g.description,
      sortOrder: String(g.sortOrder),
    });
    setGroupDialogOpen(true);
  };

  const handleSaveGroup = () => {
    if (!groupForm.code.trim() || !groupForm.name.trim()) return;
    const record: TagGroup = {
      id: groupForm.id ?? `TG-${Date.now()}`,
      code: groupForm.code.trim().toUpperCase(),
      name: groupForm.name.trim(),
      description: groupForm.description.trim() || '自定义业务标签分组',
      sortOrder: Math.max(1, Number(groupForm.sortOrder) || 1),
    };
    updateAuxiliaryMaster(
      (m) => {
        const exists = m.tagGroups.some((g) => g.id === record.id);
        return {
          ...m,
          tagGroups: exists
            ? m.tagGroups.map((g) => (g.id === record.id ? record : g))
            : [...m.tagGroups, record],
        };
      },
      {
        action: 'MASTER_UPSERT_TAG_GROUP',
        summary: `${groupForm.id ? '更新' : '新增'}标签分组「${record.name}」`,
      },
    );
    pushToast({
      tone: 'success',
      title: groupForm.id ? '标签分组已更新' : '已新增标签分组',
      description: `分组「${record.name}」已保存`,
    });
    setGroupDialogOpen(false);
  };

  const handleDeleteGroup = (g: TagGroup) => {
    const inUseCount = tags.filter((t) => t.groupId === g.id).length;
    if (inUseCount > 0) {
      pushToast({
        tone: 'error',
        title: '无法删除非空分组',
        description: `分组「${g.name}」下仍包含 ${inUseCount} 个标签定义，请先迁移标签`,
      });
      return;
    }
    updateAuxiliaryMaster(
      (m) => ({
        ...m,
        tagGroups: m.tagGroups.filter((item) => item.id !== g.id),
      }),
      {
        action: 'MASTER_DELETE_TAG_GROUP',
        summary: `删除空标签分组「${g.name}」`,
      },
    );
    pushToast({ tone: 'success', title: `已删除分组「${g.name}」` });
  };

  // ============== 列定义 ==============

  const tagColumns = useMemo<ColumnDef<TagDefinition>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '标签编码',
        size: 165,
        meta: { mono: true, headerLabel: '标签编码' },
      },
      {
        id: 'preview',
        header: '胶囊实时预览',
        size: 155,
        meta: {
          headerLabel: '标签名称',
          csvFormatter: (r: TagDefinition) => r.name,
        },
        cell: ({ row }) => (
          <StatusPill tone={row.original.tone} dot={row.original.isExceptionTag}>
            {row.original.name}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'groupId',
        header: '所属分组',
        size: 138,
        meta: { headerLabel: '所属分组' },
        cell: ({ row }) => groupNameMap.get(row.original.groupId) ?? row.original.groupId,
      },
      {
        accessorKey: 'tagType',
        header: '动静态类型',
        size: 108,
        meta: { headerLabel: '类型' },
        cell: ({ row }) => (
          <StatusPill tone={row.original.tagType === 'DYNAMIC' ? 'info' : 'neutral'} size="sm">
            {row.original.tagType === 'DYNAMIC' ? '动态规则打标' : '静态手工标签'}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'isExceptionTag',
        header: '异常标识',
        size: 98,
        meta: { align: 'center', headerLabel: '异常标识' },
        cell: ({ row }) =>
          row.original.isExceptionTag ? (
            <StatusPill tone="danger" size="sm" icon={<ShieldAlert />}>
              异常
            </StatusPill>
          ) : (
            <span className="text-xs text-slate-400">常规</span>
          ),
      },
      {
        id: 'applyTargets',
        header: '应用对象',
        size: 195,
        meta: {
          headerLabel: '应用对象',
          csvFormatter: (r: TagDefinition) => r.applyTargets.map((t) => TAG_TARGET_LABEL[t]).join('、'),
        },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.applyTargets.map((t) => (
              <span
                key={t}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600"
              >
                {TAG_TARGET_LABEL[t]}
              </span>
            ))}
          </div>
        ),
      },
      {
        id: 'usage',
        header: '策略 / 订单引用',
        size: 122,
        meta: { numeric: true, headerLabel: '策略与订单引用' },
        cell: ({ row }) => {
          const u = tagUsageMap.get(row.original.code) ?? { ruleCount: 0, orderCount: 0 };
          return (
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {u.ruleCount} 规则 / {u.orderCount} 单
            </span>
          );
        },
      },
      {
        accessorKey: 'builtIn',
        header: '保护',
        size: 86,
        meta: { align: 'center', headerLabel: '系统内置' },
        cell: ({ row }) =>
          row.original.builtIn ? (
            <StatusPill tone="neutral" size="sm" icon={<Lock />}>
              内置
            </StatusPill>
          ) : (
            <span className="text-xs text-slate-400">自定义</span>
          ),
      },
      {
        accessorKey: 'enabled',
        header: '启用',
        size: 82,
        meta: { headerLabel: '启用状态' },
        cell: ({ row }) => (
          <div data-stop-row-click="true">
            <Switch
              size="sm"
              checked={row.original.enabled}
              onCheckedChange={() => handleToggleTagEnabled(row.original)}
            />
          </div>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 138,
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
                onClick: () => openEditTag(row.original),
              },
              {
                key: 'delete',
                label: row.original.builtIn ? '受保护' : '删除',
                tone: row.original.builtIn ? 'secondary' : 'danger',
                onClick: () => handleDeleteTag(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [groupNameMap, tagUsageMap],
  );

  const groupColumns = useMemo<ColumnDef<TagGroup>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '分组编码',
        size: 150,
        meta: { mono: true, headerLabel: '分组编码' },
      },
      {
        accessorKey: 'name',
        header: '分组名称',
        size: 165,
        meta: { headerLabel: '分组名称' },
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        accessorKey: 'description',
        header: '用途说明',
        size: 240,
        meta: { headerLabel: '用途说明' },
      },
      {
        id: 'previewTags',
        header: '组内标签胶囊预览',
        size: 260,
        meta: { headerLabel: '组内标签' },
        cell: ({ row }) => {
          const list = tags.filter((t) => t.groupId === row.original.id);
          return list.length === 0 ? (
            <span className="text-xs text-slate-400">暂无标签</span>
          ) : (
            <div className="flex flex-wrap gap-1">
              {list.map((t) => (
                <StatusPill key={t.id} tone={t.tone} size="sm" dot={t.isExceptionTag}>
                  {t.name}
                </StatusPill>
              ))}
            </div>
          );
        },
      },
      {
        accessorKey: 'sortOrder',
        header: '排序',
        size: 80,
        meta: { numeric: true, headerLabel: '排序' },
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
                onClick: () => openEditGroup(row.original),
              },
              {
                key: 'delete',
                label: '删除',
                tone: 'danger',
                onClick: () => handleDeleteGroup(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [tags],
  );

  const tagStatusTabs: StatusTabItem[] = [
    { key: 'ALL', label: '全部标签', count: tags.length },
    {
      key: 'DYNAMIC',
      label: '动态规则标签',
      count: tags.filter((t) => t.tagType === 'DYNAMIC').length,
      tone: 'info',
    },
    {
      key: 'STATIC',
      label: '静态手工标签',
      count: tags.filter((t) => t.tagType === 'STATIC').length,
      tone: 'neutral',
    },
    {
      key: 'EXCEPTION',
      label: '异常风控标识',
      count: tags.filter((t) => t.isExceptionTag).length,
      tone: 'danger',
    },
  ];

  const tagFilterFields: FilterFieldConfig[] = [
    {
      key: 'groupId',
      label: '标签分组',
      type: 'select',
      options: tagGroups.map((g) => ({ label: g.name, value: g.id })),
    },
    {
      key: 'tone',
      label: '胶囊语义色',
      type: 'select',
      options: STATUS_TONE_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
    },
    {
      key: 'applyTarget',
      label: '应用对象',
      type: 'select',
      options: ALL_APPLY_TARGETS.map((t) => ({ label: TAG_TARGET_LABEL[t], value: t })),
    },
    {
      key: 'enabled',
      label: '启用态',
      type: 'select',
      advanced: true,
      options: [
        { label: '启用中', value: 'ON' },
        { label: '已停用', value: 'OFF' },
      ],
    },
  ];

  const drawerTag = tags.find((t) => t.id === drawerTagId) ?? null;
  const drawerRelatedRules = useMemo(() => {
    if (!drawerTag) return [];
    return strategies.filter((r) => JSON.stringify(r).includes(drawerTag.code));
  }, [drawerTag, strategies]);
  const drawerTaggedOrders = useMemo(() => {
    if (!drawerTag) return [];
    return salesOrders.filter((o) => o.tags.includes(drawerTag.code));
  }, [drawerTag, salesOrders]);
  const foundationLogs = auditLogs.filter((l) => l.module === 'foundation');

  return (
    <div className="space-y-4">
      <PageHeader
        title="全局标签管理"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/strategy/tagging')}
            >
              <Tag className="size-3.5" />
              自动打标策略
              <ArrowUpRight className="size-3" />
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={activeTab === 'tags' ? openCreateTag : openCreateGroup}
            >
              <Plus className="size-3.5" />
              {activeTab === 'tags' ? '新增标签定义' : '新增标签分组'}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] px-4 py-2.5 text-xs text-[#1D2129]">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-[#1664FF]" />
          <span>
            <strong>跨中心同步机制：</strong>
            本页维护的自定义标签会立即出现在「#35 自动打标策略」动作下拉选项与「#37 零售主订单」加标菜单中；内置风控标签受引擎保护禁止删除。
          </span>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'tags' | 'groups')}
      >
        <TabsList variant="underline">
          <TabsTrigger value="tags" icon={<Tags />} badge={tags.length}>
            全局标签定义
          </TabsTrigger>
          <TabsTrigger value="groups" icon={<FolderKanban />} badge={tagGroups.length}>
            标签分组管理
          </TabsTrigger>
        </TabsList>

        <TabsContent value="tags">
          <ProTable
            tableId="foundation-tags"
            data={filteredTags}
            columns={tagColumns}
            getRowId={(r) => r.id}
            statusTabs={tagStatusTabs}
            activeStatusTab={statusTab}
            onStatusTabChange={setStatusTab}
            searchPlaceholder="搜索标签编码（如 TAG_HIGH_VALUE）或名称..."
            searchValue={tagSearch}
            onSearchChange={setTagSearch}
            filterFields={tagFilterFields}
            filterValues={tagFilters}
            onFilterChange={setTagFilters}
            onResetFilters={() => {
              setTagSearch('');
              setTagFilters({});
              setStatusTab('ALL');
            }}
            pinnedRight={['actions']}
            csvFileName="强盛科技_全局标签定义.csv"
            onRowClick={(row) => setDrawerTagId(row.id)}
          />
        </TabsContent>

        <TabsContent value="groups">
          <ProTable
            tableId="foundation-tag-groups"
            data={filteredGroups}
            columns={groupColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索分组编码、名称或描述..."
            searchValue={groupSearch}
            onSearchChange={setGroupSearch}
            pinnedRight={['actions']}
            csvFileName="强盛科技_标签分组.csv"
          />
        </TabsContent>
      </Tabs>

      {/* 标签详情抽屉 */}
      <DetailDrawer
        open={Boolean(drawerTag)}
        onOpenChange={(open) => {
          if (!open) setDrawerTagId(null);
        }}
        size="md"
        title={drawerTag?.name ?? '标签配置详情'}
        docNo={drawerTag?.code}
        status={
          drawerTag && (
            <StatusPill tone={drawerTag.tone} dot={drawerTag.isExceptionTag}>
              {drawerTag.name}
            </StatusPill>
          )
        }
        footer={
          drawerTag && (
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDrawerTagId(null)}>
                关闭
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  openEditTag(drawerTag);
                  setDrawerTagId(null);
                }}
              >
                编辑标签配置
              </Button>
            </div>
          )
        }
      >
        {drawerTag && (
          <Tabs defaultValue="config">
            <TabsList variant="underline">
              <TabsTrigger value="config">标签配置</TabsTrigger>
              <TabsTrigger
                value="relations"
                badge={drawerRelatedRules.length + drawerTaggedOrders.length}
              >
                关联策略与命中订单
              </TabsTrigger>
              <TabsTrigger value="logs" badge={foundationLogs.length}>
                操作日志
              </TabsTrigger>
            </TabsList>

            <TabsContent value="config" className="space-y-3.5">
              <DrawerSection title="胶囊样式与规则属性">
                <div className="mb-3 flex items-center gap-3 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                  <span className="text-xs text-slate-500">渲染预览：</span>
                  <StatusPill tone={drawerTag.tone} dot={drawerTag.isExceptionTag}>
                    {drawerTag.name}
                  </StatusPill>
                  <StatusPill tone={drawerTag.tone} size="sm" dot={drawerTag.isExceptionTag}>
                    {drawerTag.name} (紧凑)
                  </StatusPill>
                </div>
                <DrawerKvGrid
                  items={[
                    { label: '标签编码', value: drawerTag.code, mono: true },
                    { label: '所属分组', value: groupNameMap.get(drawerTag.groupId) ?? drawerTag.groupId },
                    {
                      label: '动静态类型',
                      value: drawerTag.tagType === 'DYNAMIC' ? '动态规则自动打标' : '静态手工标',
                    },
                    { label: '异常风控标识', value: drawerTag.isExceptionTag ? '是（高亮预警）' : '否' },
                    { label: '内置保护', value: drawerTag.builtIn ? '系统内置（禁删）' : '自定义可删' },
                    {
                      label: '适用业务单据',
                      value: drawerTag.applyTargets.map((t) => TAG_TARGET_LABEL[t]).join('、'),
                    },
                  ]}
                />
              </DrawerSection>
            </TabsContent>

            <TabsContent value="relations" className="space-y-3.5">
              <DrawerSection
                title={`关联策略规则（${drawerRelatedRules.length}）`}
                extra={
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerTagId(null);
                      navigate('/strategy/tagging');
                    }}
                    className="text-xs font-medium text-[#1664FF] hover:underline"
                  >
                    前往自动打标策略 →
                  </button>
                }
              >
                {drawerRelatedRules.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无策略规则直接引用该标签编码。</p>
                ) : (
                  <div className="space-y-2">
                    {drawerRelatedRules.map((rule) => (
                      <div
                        key={rule.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono text-slate-400 mr-2">{rule.code}</span>
                          <span className="font-medium text-slate-800">{rule.name}</span>
                        </div>
                        <StatusPill tone={rule.enabled ? 'success' : 'neutral'} size="sm" dot>
                          {rule.enabled ? `已命中 ${rule.hitCount} 次` : '已关闭'}
                        </StatusPill>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>

              <DrawerSection title={`当前携带该标签的销售订单（${drawerTaggedOrders.length}）`}>
                {drawerTaggedOrders.length === 0 ? (
                  <p className="text-xs text-slate-400">当前暂无销售订单挂载该标签。</p>
                ) : (
                  <div className="space-y-2">
                    {drawerTaggedOrders.slice(0, 10).map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <DocLink docNo={o.orderNo} docType="SALES_ORDER" docId={o.id} />
                          <StatusPill tone="info" size="sm">
                            {o.status}
                          </StatusPill>
                        </div>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatCents(o.paidAmountCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
            </TabsContent>

            <TabsContent value="logs">
              <AuditLogList logs={foundationLogs} />
            </TabsContent>
          </Tabs>
        )}
      </DetailDrawer>

      {/* 新增/编辑标签弹窗（含实时胶囊预览） */}
      <Dialog open={tagDialogOpen} onOpenChange={setTagDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{tagForm.id ? '编辑标签定义' : '新增全局标签定义'}</DialogTitle>
            <DialogDescription>
              保存后实时写入全局标签字典，立即可用于订单打标与策略编排器动作配置。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {/* 实时 StatusPill 胶囊预览卡 */}
            <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3">
              <div>
                <div className="text-[11px] font-medium text-slate-400">StatusPill 胶囊实时预览</div>
                <div className="mt-1.5 flex items-center gap-2">
                  <StatusPill tone={tagForm.tone} dot={tagForm.isExceptionTag}>
                    {tagForm.name.trim() || '自定义标签预览'}
                  </StatusPill>
                  <StatusPill tone={tagForm.tone} size="sm" dot={tagForm.isExceptionTag}>
                    {tagForm.name.trim() || '紧凑样式'}
                  </StatusPill>
                </div>
              </div>
              <span className="font-mono text-xs text-slate-400">
                {tagForm.code.trim().toUpperCase() || 'TAG_CODE'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <FormField label="标签编码" required>
                <Input
                  mono
                  disabled={tagForm.builtIn}
                  value={tagForm.code}
                  onChange={(e) => setTagForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="例如 TAG_CORP_GIFT"
                />
              </FormField>
              <FormField label="标签显示名称" required>
                <Input
                  value={tagForm.name}
                  onChange={(e) => setTagForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="例如 企业大客户礼赠"
                />
              </FormField>
              <FormField label="所属标签分组">
                <Select
                  value={tagForm.groupId}
                  onValueChange={(v) => setTagForm((p) => ({ ...p, groupId: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tagGroups.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="胶囊语义配色">
                <Select
                  value={tagForm.tone}
                  onValueChange={(v) => setTagForm((p) => ({ ...p, tone: v as StatusTone }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_TONE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="打标方式">
                <Select
                  value={tagForm.tagType}
                  onValueChange={(v) =>
                    setTagForm((p) => ({ ...p, tagType: v as TagDefinition['tagType'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DYNAMIC">动态规则打标 (DYNAMIC)</SelectItem>
                    <SelectItem value="STATIC">静态手工打标 (STATIC)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2">
                <div>
                  <div className="text-xs font-medium text-slate-800">异常风控标识</div>
                  <div className="text-[11px] text-slate-400">开启后带前置状态圆点</div>
                </div>
                <Switch
                  checked={tagForm.isExceptionTag}
                  onCheckedChange={(c) => setTagForm((p) => ({ ...p, isExceptionTag: c }))}
                />
              </div>
            </div>

            <FormField label="适用业务单据对象">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                {ALL_APPLY_TARGETS.map((target) => {
                  const checked = tagForm.applyTargets.includes(target);
                  return (
                    <label key={target} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) =>
                          setTagForm((p) => ({
                            ...p,
                            applyTargets: c
                              ? [...p.applyTargets, target]
                              : p.applyTargets.filter((t) => t !== target),
                          }))
                        }
                      />
                      <span>{TAG_TARGET_LABEL[target]}</span>
                    </label>
                  );
                })}
              </div>
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setTagDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!tagForm.code.trim() || !tagForm.name.trim()}
              onClick={handleSaveTag}
            >
              保存并全局同步
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新增/编辑标签分组弹窗 */}
      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{groupForm.id ? '编辑标签分组' : '新增标签分组'}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FormField label="分组编码" required>
              <Input
                mono
                value={groupForm.code}
                onChange={(e) => setGroupForm((p) => ({ ...p, code: e.target.value }))}
              />
            </FormField>
            <FormField label="分组名称" required>
              <Input
                value={groupForm.name}
                onChange={(e) => setGroupForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如 大客户定制服务"
              />
            </FormField>
            <FormField label="用途描述">
              <Input
                value={groupForm.description}
                onChange={(e) => setGroupForm((p) => ({ ...p, description: e.target.value }))}
              />
            </FormField>
            <FormField label="显示排序">
              <Input
                type="number"
                mono
                value={groupForm.sortOrder}
                onChange={(e) => setGroupForm((p) => ({ ...p, sortOrder: e.target.value }))}
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setGroupDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!groupForm.code.trim() || !groupForm.name.trim()}
              onClick={handleSaveGroup}
            >
              保存分组
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
