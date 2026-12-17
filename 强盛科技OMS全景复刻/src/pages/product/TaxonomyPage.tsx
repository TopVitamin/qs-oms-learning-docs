import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Layers,
  Pencil,
  Plus,
  Save,
  Tag,
  X,
} from 'lucide-react';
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
  Checkbox,
  DetailDrawer,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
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
import { formatCents, formatDateTime, formatNumber } from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { Brand, Category, PackagingUnit, ProductAttribute } from '@/types';
import {
  DrawerKvGrid,
  DrawerSection,
  FormField,
  INPUT_TYPE_LABEL,
  MATERIAL_TYPE_META,
  updateProductSlice,
} from './productUtils';

type TaxonomyTab = 'brands' | 'categories' | 'attributes' | 'units';

interface BrandFormState {
  id?: string;
  code: string;
  name: string;
  englishName: string;
  originCountry: string;
  status: 'ACTIVE' | 'DISABLED';
}

interface CategoryFormState {
  id?: string;
  code: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  status: 'ACTIVE' | 'DISABLED';
}

interface AttributeFormState {
  id?: string;
  code: string;
  name: string;
  attrScope: 'BASE' | 'SALES';
  inputType: 'TEXT' | 'SINGLE_SELECT' | 'MULTI_SELECT' | 'NUMBER';
  required: boolean;
  options: string[];
  optionDraft: string;
  status: 'ACTIVE' | 'DISABLED';
}

interface UnitFormState {
  id?: string;
  code: string;
  name: string;
  baseConversionQty: string;
  status: 'ACTIVE' | 'DISABLED';
}

const ROOT_PARENT_SENTINEL = '__ROOT_CATEGORY__';

export function TaxonomyPage() {
  const brands = useOmsStore((s) => s.product.brands);
  const categories = useOmsStore((s) => s.product.categories);
  const attributes = useOmsStore((s) => s.product.attributes);
  const packagingUnits = useOmsStore((s) => s.product.packagingUnits);
  const baseMaterials = useOmsStore((s) => s.product.baseMaterials);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<TaxonomyTab>('brands');

  // ==================== Tab 1: 品牌管理 ====================
  const [brandSearch, setBrandSearch] = useState('');
  const [brandDialogOpen, setBrandDialogOpen] = useState(false);
  const [brandForm, setBrandForm] = useState<BrandFormState>({
    code: '',
    name: '',
    englishName: '',
    originCountry: '中国',
    status: 'ACTIVE',
  });
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);

  const filteredBrands = useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter(
      (b) =>
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.englishName.toLowerCase().includes(q),
    );
  }, [brands, brandSearch]);

  const openBrandDialog = (brand?: Brand) => {
    if (brand) {
      setBrandForm({
        id: brand.id,
        code: brand.code,
        name: brand.name,
        englishName: brand.englishName,
        originCountry: brand.originCountry,
        status: brand.status,
      });
    } else {
      setBrandForm({
        code: `QS-SUB-${String(brands.length + 1).padStart(2, '0')}`,
        name: '',
        englishName: '',
        originCountry: '中国',
        status: 'ACTIVE',
      });
    }
    setBrandDialogOpen(true);
  };

  const handleSaveBrand = () => {
    const code = brandForm.code.trim().toUpperCase();
    const name = brandForm.name.trim();
    if (!code || !name) {
      pushToast({ tone: 'warning', title: '校验未通过', description: '请填写完整的品牌编码与中文名称' });
      return;
    }
    const isEdit = Boolean(brandForm.id);
    const nextBrand: Brand = {
      id: brandForm.id ?? `BRAND-${Date.now()}`,
      code,
      name,
      englishName: brandForm.englishName.trim() || code,
      originCountry: brandForm.originCountry.trim() || '中国',
      status: brandForm.status,
    };
    updateProductSlice(
      (prev) => ({
        ...prev,
        brands: isEdit
          ? prev.brands.map((b) => (b.id === nextBrand.id ? nextBrand : b))
          : [nextBrand, ...prev.brands],
      }),
      {
        action: isEdit ? 'BRAND_UPDATED' : 'BRAND_CREATED',
        summary: `${isEdit ? '更新' : '新增'}品牌 ${nextBrand.code}（${nextBrand.name}）`,
      },
    );
    setBrandDialogOpen(false);
    pushToast({
      tone: 'success',
      title: isEdit ? '品牌已更新' : '品牌已新增',
      description: `${nextBrand.name}（${nextBrand.code}）已实时写入商品主数据。`,
    });
  };

  const handleToggleBrandStatus = (brand: Brand) => {
    const nextStatus = brand.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    updateProductSlice(
      (prev) => ({
        ...prev,
        brands: prev.brands.map((b) =>
          b.id === brand.id ? { ...b, status: nextStatus } : b,
        ),
      }),
      {
        action: 'BRAND_TOGGLE_STATUS',
        summary: `切换品牌 ${brand.name} 状态为 ${nextStatus === 'ACTIVE' ? '启用' : '停用'}`,
      },
    );
    pushToast({
      tone: 'success',
      title: '品牌状态已切换',
      description: `品牌「${brand.name}」已设为${nextStatus === 'ACTIVE' ? '启用中' : '停用'}。`,
    });
  };

  const brandColumns = useMemo<ColumnDef<Brand>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '品牌编码',
        size: 130,
        meta: { mono: true, headerLabel: '品牌编码' } satisfies ProColumnMeta<Brand>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelectedBrandId(row.original.id)}
            className="font-mono text-xs font-medium text-[#1664FF] hover:text-[#0E52DB] hover:underline"
          >
            {row.original.code}
          </button>
        ),
      },
      {
        accessorKey: 'name',
        header: '品牌名称',
        size: 160,
        cell: ({ row }) => (
          <span className="font-medium text-slate-900">{row.original.name}</span>
        ),
      },
      {
        accessorKey: 'englishName',
        header: '英文名',
        size: 180,
        cell: ({ row }) => (
          <span className="text-slate-600">{row.original.englishName}</span>
        ),
      },
      {
        accessorKey: 'originCountry',
        header: '原产国/地区',
        size: 110,
      },
      {
        id: 'materialCount',
        header: '关联物料数',
        size: 110,
        meta: { numeric: true, headerLabel: '关联物料数' } satisfies ProColumnMeta<Brand>,
        accessorFn: (row) => baseMaterials.filter((m) => m.brandId === row.id).length,
        cell: ({ getValue }) => (
          <span className="font-semibold tabular-nums text-slate-800">
            {formatNumber(getValue<number>())}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 100,
        cell: ({ row }) => (
          <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
            {row.original.status === 'ACTIVE' ? '启用中' : '已停用'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 160,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<Brand>,
        cell: ({ row }) => (
          <TableActions
            maxVisible={3}
            items={[
              {
                key: 'detail',
                label: '详情',
                tone: 'secondary',
                onClick: () => setSelectedBrandId(row.original.id),
              },
              {
                key: 'edit',
                label: '编辑',
                tone: 'primary',
                onClick: () => openBrandDialog(row.original),
              },
              {
                key: 'toggle',
                label: row.original.status === 'ACTIVE' ? '停用' : '启用',
                tone: row.original.status === 'ACTIVE' ? 'danger' : 'secondary',
                onClick: () => handleToggleBrandStatus(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [baseMaterials],
  );

  // ==================== Tab 2: 可展开品类树 + 属性绑定 ====================
  const [expandedCatIds, setExpandedCatIds] = useState<string[]>(() =>
    categories.filter((c) => c.level === 1).map((c) => c.id),
  );
  const [selectedCatId, setSelectedCatId] = useState<string>(
    () => categories.find((c) => c.id === 'CAT-01-01')?.id ?? categories[0]?.id ?? '',
  );
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [catForm, setCatForm] = useState<CategoryFormState>({
    code: '',
    name: '',
    parentId: null,
    sortOrder: 1,
    status: 'ACTIVE',
  });

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCatId) ?? categories[0] ?? null,
    [categories, selectedCatId],
  );

  const [draftBoundAttrIds, setDraftBoundAttrIds] = useState<string[] | null>(null);

  const effectiveBoundAttrIds = useMemo(() => {
    if (draftBoundAttrIds !== null) return draftBoundAttrIds;
    return selectedCategory?.boundAttributeIds ?? [];
  }, [draftBoundAttrIds, selectedCategory]);

  const handleSelectCategory = (catId: string) => {
    setSelectedCatId(catId);
    setDraftBoundAttrIds(null);
  };

  const toggleExpandCat = (catId: string) => {
    setExpandedCatIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Category[]>();
    for (const cat of categories) {
      const key = cat.parentId ?? '__ROOT__';
      const arr = map.get(key) ?? [];
      arr.push(cat);
      map.set(key, arr);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [categories]);

  const openCategoryDialog = (cat?: Category, presetParentId?: string | null) => {
    if (cat) {
      setCatForm({
        id: cat.id,
        code: cat.code,
        name: cat.name,
        parentId: cat.parentId,
        sortOrder: cat.sortOrder,
        status: cat.status,
      });
    } else {
      const pId = presetParentId ?? null;
      const siblings = categories.filter((c) => c.parentId === pId);
      setCatForm({
        code: pId ? `3C-SUB-${String(categories.length + 1).padStart(2, '0')}` : `3C-CAT-${categories.length + 1}`,
        name: '',
        parentId: pId,
        sortOrder: siblings.length + 1,
        status: 'ACTIVE',
      });
    }
    setCatDialogOpen(true);
  };

  // 计算指定节点及其全部后代节点 ID（防止将父品类移入自身子品类引发树环路消失）
  const collectDescendantIds = (rootId?: string): Set<string> => {
    const blocked = new Set<string>();
    if (!rootId) return blocked;
    blocked.add(rootId);
    const queue = [rootId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const c of categories) {
        if (c.parentId === cur && !blocked.has(c.id)) {
          blocked.add(c.id);
          queue.push(c.id);
        }
      }
    }
    return blocked;
  };

  const handleSaveCategory = () => {
    const code = catForm.code.trim().toUpperCase();
    const name = catForm.name.trim();
    if (!code || !name) {
      pushToast({ tone: 'warning', title: '请补全品类信息', description: '品类编码与名称不能为空' });
      return;
    }
    const blockedParentIds = collectDescendantIds(catForm.id);
    if (catForm.parentId && blockedParentIds.has(catForm.parentId)) {
      pushToast({
        tone: 'error',
        title: '非法品类层级',
        description: '不能将上级品类设置为当前节点或其下级子品类，避免产生循环引用。',
      });
      return;
    }
    const parent = catForm.parentId ? categories.find((c) => c.id === catForm.parentId) : null;
    // 校验移动子树后总深度不超过 3 级
    const getSubtreeHeight = (nodeId?: string): number => {
      if (!nodeId) return 1;
      const children = categories.filter((c) => c.parentId === nodeId);
      if (children.length === 0) return 1;
      return 1 + Math.max(...children.map((ch) => getSubtreeHeight(ch.id)));
    };
    const nextRootLevel = parent ? parent.level + 1 : 1;
    const subtreeHeight = getSubtreeHeight(catForm.id);
    if (nextRootLevel + subtreeHeight - 1 > 3) {
      pushToast({
        tone: 'error',
        title: '超出最大 3 级品类层级限制',
        description: `目标父级为 ${parent?.level ?? 0} 级，当前节点子树高度为 ${subtreeHeight} 级，移动后将超过系统允许的 3 级结构。`,
      });
      return;
    }
    const computedLevel = Math.min(3, nextRootLevel) as 1 | 2 | 3;
    const isEdit = Boolean(catForm.id);
    const existing = isEdit ? categories.find((c) => c.id === catForm.id) : undefined;
    const nextCat: Category = {
      id: catForm.id ?? `CAT-${Date.now()}`,
      code,
      name,
      parentId: catForm.parentId,
      level: computedLevel,
      sortOrder: Math.max(1, Number(catForm.sortOrder) || 1),
      boundAttributeIds: existing?.boundAttributeIds ?? (parent?.boundAttributeIds.slice(0, 2) ?? []),
      status: catForm.status,
    };

    updateProductSlice(
      (prev) => {
        const updated = isEdit
          ? prev.categories.map((c) => (c.id === nextCat.id ? nextCat : c))
          : [...prev.categories, nextCat];
        // 重新计算所有节点层级，确保移动子树后后代层级同步正确
        const byId = new Map(updated.map((c) => [c.id, c]));
        const recomputed = updated.map((c) => {
          let depth = 1;
          let pId = c.parentId;
          let guard = 0;
          while (pId && guard < 4) {
            depth += 1;
            pId = byId.get(pId)?.parentId ?? null;
            guard += 1;
          }
          return { ...c, level: Math.min(3, depth) as 1 | 2 | 3 };
        });
        return {
          ...prev,
          categories: recomputed,
        };
      },
      {
        action: isEdit ? 'CATEGORY_UPDATED' : 'CATEGORY_CREATED',
        summary: `${isEdit ? '更新' : '新增'}品类 ${nextCat.code}（${nextCat.name}）`,
      },
    );

    if (nextCat.parentId && !expandedCatIds.includes(nextCat.parentId)) {
      setExpandedCatIds((prev) => [...prev, nextCat.parentId!]);
    }
    handleSelectCategory(nextCat.id);
    setCatDialogOpen(false);
    pushToast({
      tone: 'success',
      title: isEdit ? '品类已更新' : '品类已创建',
      description: `品类「${nextCat.name}」已保存。`,
    });
  };

  const handleMoveCategoryOrder = (cat: Category, dir: 'up' | 'down') => {
    const siblings = [...(childrenByParent.get(cat.parentId ?? '__ROOT__') ?? [])];
    const idx = siblings.findIndex((s) => s.id === cat.id);
    const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
    const other = siblings[swapIdx];
    updateProductSlice(
      (prev) => ({
        ...prev,
        categories: prev.categories.map((c) => {
          if (c.id === cat.id) return { ...c, sortOrder: other.sortOrder };
          if (c.id === other.id) return { ...c, sortOrder: cat.sortOrder };
          return c;
        }),
      }),
      {
        action: 'CATEGORY_REORDERED',
        summary: `调整品类「${cat.name}」排序`,
      },
    );
  };

  const handleToggleDraftAttr = (attrId: string) => {
    const current = effectiveBoundAttrIds;
    const next = current.includes(attrId)
      ? current.filter((id) => id !== attrId)
      : [...current, attrId];
    setDraftBoundAttrIds(next);
  };

  const handleSaveCategoryBindings = () => {
    if (!selectedCategory) return;
    const nextIds = effectiveBoundAttrIds;
    updateProductSlice(
      (prev) => ({
        ...prev,
        categories: prev.categories.map((c) =>
          c.id === selectedCategory.id ? { ...c, boundAttributeIds: nextIds } : c,
        ),
      }),
      {
        action: 'CATEGORY_BIND_ATTRIBUTES',
        summary: `品类「${selectedCategory.name}」绑定 ${nextIds.length} 项属性`,
      },
    );
    setDraftBoundAttrIds(null);
    pushToast({
      tone: 'success',
      title: '品类属性绑定已保存',
      description: `已为「${selectedCategory.name}」绑定 ${nextIds.length} 项基础/销售属性。`,
    });
  };

  const renderCategoryTree = (parentId: string | null, depth = 0) => {
    const list = childrenByParent.get(parentId ?? '__ROOT__') ?? [];
    return list.map((cat, idx) => {
      const children = childrenByParent.get(cat.id) ?? [];
      const hasChildren = children.length > 0;
      const expanded = expandedCatIds.includes(cat.id);
      const isSelected = selectedCategory?.id === cat.id;
      const matCount = baseMaterials.filter((m) => m.categoryId === cat.id).length;

      return (
        <div key={cat.id}>
          <div
            onClick={() => handleSelectCategory(cat.id)}
            style={{ paddingLeft: `${10 + depth * 18}px` }}
            className={[
              'group flex cursor-pointer items-center justify-between gap-2 rounded-lg py-2 pr-2 transition-colors',
              isSelected
                ? 'bg-[#EEF4FF] text-[#1664FF] ring-1 ring-inset ring-[#1664FF]/25'
                : 'text-slate-700 hover:bg-slate-100/70',
            ].join(' ')}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpandCat(cat.id);
                  }}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                </button>
              ) : (
                <span className="inline-block size-5 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-medium">{cat.name}</span>
                  {cat.status === 'DISABLED' && (
                    <StatusPill tone="neutral" size="sm">
                      停用
                    </StatusPill>
                  )}
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <span>{cat.code}</span>
                  <span>· {cat.boundAttributeIds.length}属性</span>
                  {matCount > 0 && <span className="text-[#1664FF]">· {matCount}物料</span>}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              {idx > 0 && (
                <button
                  type="button"
                  title="上移排序"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveCategoryOrder(cat, 'up');
                  }}
                  className="inline-flex size-6 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <ArrowUp className="size-3" />
                </button>
              )}
              {idx < list.length - 1 && (
                <button
                  type="button"
                  title="下移排序"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleMoveCategoryOrder(cat, 'down');
                  }}
                  className="inline-flex size-6 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <ArrowDown className="size-3" />
                </button>
              )}
              {cat.level < 3 && (
                <button
                  type="button"
                  title="新增子品类"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCategoryDialog(undefined, cat.id);
                  }}
                  className="inline-flex size-6 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-[#1664FF]"
                >
                  <Plus className="size-3" />
                </button>
              )}
            </div>
          </div>
          {hasChildren && expanded && <div className="mt-0.5 space-y-0.5">{renderCategoryTree(cat.id, depth + 1)}</div>}
        </div>
      );
    });
  };

  // ==================== Tab 3: 基础与销售属性 ====================
  const [attrScopeTab, setAttrScopeTab] = useState('ALL');
  const [attrSearch, setAttrSearch] = useState('');
  const [attrDialogOpen, setAttrDialogOpen] = useState(false);
  const [selectedAttrId, setSelectedAttrId] = useState<string | null>(null);
  const [attrForm, setAttrForm] = useState<AttributeFormState>({
    code: '',
    name: '',
    attrScope: 'BASE',
    inputType: 'SINGLE_SELECT',
    required: false,
    options: [],
    optionDraft: '',
    status: 'ACTIVE',
  });

  const attrStatusTabs = useMemo<StatusTabItem[]>(
    () => [
      { key: 'ALL', label: '全部属性', count: attributes.length },
      {
        key: 'BASE',
        label: '基础物料属性',
        count: attributes.filter((a) => a.attrScope === 'BASE').length,
        tone: 'info',
      },
      {
        key: 'SALES',
        label: '销售规格属性',
        count: attributes.filter((a) => a.attrScope === 'SALES').length,
        tone: 'special',
      },
      {
        key: 'REQUIRED',
        label: '必填属性',
        count: attributes.filter((a) => a.required).length,
        tone: 'warning',
      },
    ],
    [attributes],
  );

  const filteredAttributes = useMemo(() => {
    const q = attrSearch.trim().toLowerCase();
    return attributes.filter((a) => {
      if (attrScopeTab === 'BASE' && a.attrScope !== 'BASE') return false;
      if (attrScopeTab === 'SALES' && a.attrScope !== 'SALES') return false;
      if (attrScopeTab === 'REQUIRED' && !a.required) return false;
      if (!q) return true;
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.options.some((o) => o.toLowerCase().includes(q))
      );
    });
  }, [attributes, attrScopeTab, attrSearch]);

  const openAttrDialog = (attr?: ProductAttribute) => {
    if (attr) {
      setAttrForm({
        id: attr.id,
        code: attr.code,
        name: attr.name,
        attrScope: attr.attrScope,
        inputType: attr.inputType,
        required: attr.required,
        options: [...attr.options],
        optionDraft: '',
        status: attr.status,
      });
    } else {
      setAttrForm({
        code: `ATTR_CUSTOM_${attributes.length + 1}`,
        name: '',
        attrScope: 'BASE',
        inputType: 'SINGLE_SELECT',
        required: false,
        options: ['标准版', '旗舰版'],
        optionDraft: '',
        status: 'ACTIVE',
      });
    }
    setAttrDialogOpen(true);
  };

  const handleAddAttrOption = () => {
    const val = attrForm.optionDraft.trim();
    if (!val) return;
    if (attrForm.options.includes(val)) {
      setAttrForm((prev) => ({ ...prev, optionDraft: '' }));
      return;
    }
    setAttrForm((prev) => ({
      ...prev,
      options: [...prev.options, val],
      optionDraft: '',
    }));
  };

  const handleSaveAttr = () => {
    const code = attrForm.code.trim().toUpperCase();
    const name = attrForm.name.trim();
    if (!code || !name) {
      pushToast({ tone: 'warning', title: '请完善属性信息', description: '属性编码与名称不能为空' });
      return;
    }
    const isEdit = Boolean(attrForm.id);
    const nextAttr: ProductAttribute = {
      id: attrForm.id ?? `ATTR-${Date.now()}`,
      code,
      name,
      attrScope: attrForm.attrScope,
      inputType: attrForm.inputType,
      required: attrForm.required,
      options:
        attrForm.inputType === 'SINGLE_SELECT' || attrForm.inputType === 'MULTI_SELECT'
          ? attrForm.options
          : [],
      status: attrForm.status,
    };

    updateProductSlice(
      (prev) => ({
        ...prev,
        attributes: isEdit
          ? prev.attributes.map((a) => (a.id === nextAttr.id ? nextAttr : a))
          : [nextAttr, ...prev.attributes],
      }),
      {
        action: isEdit ? 'ATTRIBUTE_UPDATED' : 'ATTRIBUTE_CREATED',
        summary: `${isEdit ? '更新' : '新增'}商品属性 ${nextAttr.code}（${nextAttr.name}）`,
      },
    );
    setAttrDialogOpen(false);
    pushToast({
      tone: 'success',
      title: isEdit ? '属性定义已更新' : '属性定义已新增',
      description: `属性「${nextAttr.name}」已生效，可在品类树中绑定。`,
    });
  };

  const attributeColumns = useMemo<ColumnDef<ProductAttribute>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '属性编码',
        size: 150,
        meta: { mono: true, headerLabel: '属性编码' } satisfies ProColumnMeta<ProductAttribute>,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelectedAttrId(row.original.id)}
            className="font-mono text-xs font-medium text-[#1664FF] hover:underline"
          >
            {row.original.code}
          </button>
        ),
      },
      {
        accessorKey: 'name',
        header: '属性名称',
        size: 160,
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        accessorKey: 'attrScope',
        header: '作用域',
        size: 120,
        cell: ({ row }) => (
          <StatusPill tone={row.original.attrScope === 'BASE' ? 'info' : 'special'}>
            {row.original.attrScope === 'BASE' ? '基础物料属性' : '销售规格属性'}
          </StatusPill>
        ),
      },
      {
        accessorKey: 'inputType',
        header: '录入方式',
        size: 110,
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{INPUT_TYPE_LABEL[row.original.inputType]}</span>
        ),
      },
      {
        accessorKey: 'required',
        header: '是否必填',
        size: 90,
        cell: ({ row }) =>
          row.original.required ? (
            <StatusPill tone="warning" size="sm">
              必填
            </StatusPill>
          ) : (
            <span className="text-xs text-slate-400">选填</span>
          ),
      },
      {
        id: 'options',
        header: '枚举选项',
        size: 260,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.options.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {row.original.options.slice(0, 4).map((opt) => (
                <span
                  key={opt}
                  className="inline-flex rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600"
                >
                  {opt}
                </span>
              ))}
              {row.original.options.length > 4 && (
                <span className="text-[11px] text-slate-400">+{row.original.options.length - 4}</span>
              )}
            </div>
          ) : (
            <span className="text-xs text-slate-400">自由录入</span>
          ),
      },
      {
        id: 'boundCategories',
        header: '已绑品类数',
        size: 100,
        meta: { numeric: true, headerLabel: '已绑品类数' } satisfies ProColumnMeta<ProductAttribute>,
        accessorFn: (row) => categories.filter((c) => c.boundAttributeIds.includes(row.id)).length,
        cell: ({ getValue }) => (
          <span className="font-medium tabular-nums text-slate-700">{getValue<number>()}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 95,
        cell: ({ row }) => (
          <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
            {row.original.status === 'ACTIVE' ? '启用' : '停用'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 120,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<ProductAttribute>,
        cell: ({ row }) => (
          <TableActions
            items={[
              {
                key: 'detail',
                label: '详情',
                tone: 'secondary',
                onClick: () => setSelectedAttrId(row.original.id),
              },
              {
                key: 'edit',
                label: '编辑',
                tone: 'primary',
                onClick: () => openAttrDialog(row.original),
              },
            ]}
          />
        ),
      },
    ],
    [categories],
  );

  // ==================== Tab 4: 包装单位 ====================
  const [unitDialogOpen, setUnitDialogOpen] = useState(false);
  const [unitForm, setUnitForm] = useState<UnitFormState>({
    code: '',
    name: '',
    baseConversionQty: '1',
    status: 'ACTIVE',
  });

  const openUnitDialog = (unit?: PackagingUnit) => {
    if (unit) {
      setUnitForm({
        id: unit.id,
        code: unit.code,
        name: unit.name,
        baseConversionQty: String(unit.baseConversionQty),
        status: unit.status,
      });
    } else {
      setUnitForm({
        code: '',
        name: '',
        baseConversionQty: '10',
        status: 'ACTIVE',
      });
    }
    setUnitDialogOpen(true);
  };

  const handleSaveUnit = () => {
    const code = unitForm.code.trim().toUpperCase();
    const name = unitForm.name.trim();
    const qty = Math.max(1, Math.floor(Number(unitForm.baseConversionQty) || 1));
    if (!code || !name) {
      pushToast({ tone: 'warning', title: '请完善单位信息', description: '单位编码与名称不能为空' });
      return;
    }
    const isEdit = Boolean(unitForm.id);
    const nextUnit: PackagingUnit = {
      id: unitForm.id ?? `UNIT-${Date.now()}`,
      code,
      name,
      baseConversionQty: qty,
      status: unitForm.status,
    };
    updateProductSlice(
      (prev) => ({
        ...prev,
        packagingUnits: isEdit
          ? prev.packagingUnits.map((u) => (u.id === nextUnit.id ? nextUnit : u))
          : [...prev.packagingUnits, nextUnit],
      }),
      {
        action: isEdit ? 'UNIT_UPDATED' : 'UNIT_CREATED',
        summary: `${isEdit ? '更新' : '新增'}包装单位 ${nextUnit.code}（1${nextUnit.name}=${nextUnit.baseConversionQty}件）`,
      },
    );
    setUnitDialogOpen(false);
    pushToast({ tone: 'success', title: '包装单位已保存', description: `1 ${nextUnit.name} = ${nextUnit.baseConversionQty} 基础件` });
  };

  const unitColumns = useMemo<ColumnDef<PackagingUnit>[]>(
    () => [
      {
        accessorKey: 'code',
        header: '单位编码',
        size: 130,
        meta: { mono: true, headerLabel: '单位编码' } satisfies ProColumnMeta<PackagingUnit>,
      },
      {
        accessorKey: 'name',
        header: '包装单位名称',
        size: 140,
        cell: ({ row }) => <span className="font-medium text-slate-900">{row.original.name}</span>,
      },
      {
        accessorKey: 'baseConversionQty',
        header: '基础件换算率',
        size: 150,
        meta: { numeric: true, headerLabel: '基础件换算率' } satisfies ProColumnMeta<PackagingUnit>,
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-slate-800">
            1 {row.original.name} = {formatNumber(row.original.baseConversionQty)} 件
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        size: 110,
        cell: ({ row }) => (
          <StatusPill tone={row.original.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
            {row.original.status === 'ACTIVE' ? '启用中' : '已停用'}
          </StatusPill>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        size: 150,
        enableSorting: false,
        meta: { align: 'left', csvExport: false, headerLabel: '操作' } satisfies ProColumnMeta<PackagingUnit>,
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1">
            <Button size="xs" variant="ghost" onClick={() => openUnitDialog(row.original)}>
              编辑
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                const nextStatus = row.original.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
                updateProductSlice(
                  (prev) => ({
                    ...prev,
                    packagingUnits: prev.packagingUnits.map((u) =>
                      u.id === row.original.id ? { ...u, status: nextStatus } : u,
                    ),
                  }),
                  {
                    action: 'UNIT_TOGGLE_STATUS',
                    summary: `包装单位「${row.original.name}」设为${nextStatus === 'ACTIVE' ? '启用' : '停用'}`,
                  },
                );
              }}
            >
              {row.original.status === 'ACTIVE' ? '停用' : '启用'}
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  // ==================== 详情抽屉实体 ====================
  const inspectedBrand = useMemo(
    () => brands.find((b) => b.id === selectedBrandId) ?? null,
    [brands, selectedBrandId],
  );
  const inspectedAttr = useMemo(
    () => attributes.find((a) => a.id === selectedAttrId) ?? null,
    [attributes, selectedAttrId],
  );
  const taxonomyAuditLogs = useMemo(
    () =>
      auditLogs
        .filter((l) => l.module === 'product')
        .slice(0, 12),
    [auditLogs],
  );

  const selectedCatMaterials = useMemo(() => {
    if (!selectedCategory) return [];
    const subIds = new Set<string>([selectedCategory.id]);
    for (const c of categories) {
      if (c.parentId === selectedCategory.id) subIds.add(c.id);
    }
    return baseMaterials.filter((m) => subIds.has(m.categoryId));
  }, [selectedCategory, categories, baseMaterials]);

  const attrBindingDirty =
    draftBoundAttrIds !== null &&
    selectedCategory !== null &&
    (draftBoundAttrIds.length !== selectedCategory.boundAttributeIds.length ||
      draftBoundAttrIds.some((id) => !selectedCategory.boundAttributeIds.includes(id)));

  return (
    <div className="space-y-4">
      <PageHeader
        title="品牌、品类与属性管理"
        actions={
          <>
            {activeTab === 'brands' && (
              <Button size="sm" onClick={() => openBrandDialog()}>
                <Plus />
                新增品牌
              </Button>
            )}
            {activeTab === 'categories' && (
              <Button size="sm" onClick={() => openCategoryDialog(undefined, null)}>
                <Plus />
                新增一级品类
              </Button>
            )}
            {activeTab === 'attributes' && (
              <Button size="sm" onClick={() => openAttrDialog()}>
                <Plus />
                新增属性定义
              </Button>
            )}
            {activeTab === 'units' && (
              <Button size="sm" onClick={() => openUnitDialog()}>
                <Plus />
                新增包装单位
              </Button>
            )}
          </>
        }
      />

      {/* 4Tab 主工作台 */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TaxonomyTab)}>
        <TabsList variant="underline">
          <TabsTrigger value="brands" badge={brands.length} icon={<Tag />}>
            品牌档案
          </TabsTrigger>
          <TabsTrigger value="categories" badge={categories.length} icon={<FolderTree />}>
            品类树与属性绑定
          </TabsTrigger>
          <TabsTrigger value="attributes" badge={attributes.length} icon={<Layers />}>
            基础与销售属性
          </TabsTrigger>
          <TabsTrigger value="units" badge={packagingUnits.length} icon={<Box />}>
            包装单位
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: 品牌档案 */}
        <TabsContent value="brands">
          <ProTable
            tableId="product-taxonomy-brands"
            data={filteredBrands}
            columns={brandColumns}
            getRowId={(r) => r.id}
            searchPlaceholder="搜索品牌编码、中文名或英文名..."
            searchValue={brandSearch}
            onSearchChange={setBrandSearch}
            onResetFilters={() => setBrandSearch('')}
            csvFileName="强盛科技_品牌档案"
            onRowClick={(row) => setSelectedBrandId(row.id)}
          />
        </TabsContent>

        {/* Tab 2: 可展开品类树与属性绑定 */}
        <TabsContent value="categories">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 左树 */}
            <Card className="lg:col-span-5 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200/70 bg-slate-50/70 px-4 py-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-slate-900">强盛3C品类树</h3>
                  <p className="text-xs text-slate-500">支持展开折叠、排序与新增子品类</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() =>
                      setExpandedCatIds(
                        expandedCatIds.length > 0
                          ? []
                          : categories.filter((c) => c.level < 3).map((c) => c.id),
                      )
                    }
                  >
                    {expandedCatIds.length > 0 ? '全部折叠' : '全部展开'}
                  </Button>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() => openCategoryDialog(undefined, null)}
                  >
                    <Plus />
                    大类
                  </Button>
                </div>
              </div>
              <div className="max-h-[560px] space-y-1 overflow-y-auto p-3">
                {renderCategoryTree(null, 0)}
              </div>
            </Card>

            {/* 右侧品类属性绑定工作区 */}
            <Card className="lg:col-span-7 overflow-hidden">
              {selectedCategory ? (
                <div className="flex h-full flex-col">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 bg-slate-50/70 px-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-slate-900">
                          {selectedCategory.name}
                        </h3>
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                          {selectedCategory.code}
                        </span>
                        <StatusPill tone={selectedCategory.status === 'ACTIVE' ? 'success' : 'neutral'} dot size="sm">
                          {selectedCategory.status === 'ACTIVE' ? '启用中' : '已停用'}
                        </StatusPill>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {selectedCategory.level}级品类 · 排序 {selectedCategory.sortOrder} · 已绑定{' '}
                        {effectiveBoundAttrIds.length} 项属性
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedCategory.level < 3 && (
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => openCategoryDialog(undefined, selectedCategory.id)}
                        >
                          <Plus />
                          新增子品类
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => openCategoryDialog(selectedCategory)}
                      >
                        <Pencil />
                        编辑节点
                      </Button>
                    </div>
                  </div>

                  <div className="flex-1 space-y-4 p-4">
                    {/* 属性绑定面板 */}
                    <div className="rounded-xl border border-slate-200/80 bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-3.5 py-2.5">
                        <div>
                          <div className="text-xs font-semibold text-slate-800">
                            品类绑定属性矩阵（勾选即调整）
                          </div>
                          <div className="text-[11px] text-slate-500">
                            绑定后，该品类下新建基础物料/销售商品将自动带出对应属性录入项
                          </div>
                        </div>
                        <Button
                          size="xs"
                          variant="primary"
                          disabled={!attrBindingDirty}
                          onClick={handleSaveCategoryBindings}
                        >
                          <Save />
                          保存绑定变更
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
                        {attributes.map((attr) => {
                          const checked = effectiveBoundAttrIds.includes(attr.id);
                          return (
                            <label
                              key={attr.id}
                              className={[
                                'flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors',
                                checked
                                  ? 'border-[#BFD5FF] bg-[#EEF4FF]'
                                  : 'border-slate-200/80 bg-white hover:border-slate-300',
                              ].join(' ')}
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => handleToggleDraftAttr(attr.id)}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-medium text-slate-900">
                                    {attr.name}
                                  </span>
                                  <StatusPill
                                    tone={attr.attrScope === 'BASE' ? 'info' : 'special'}
                                    size="sm"
                                  >
                                    {attr.attrScope === 'BASE' ? '基础' : '销售'}
                                  </StatusPill>
                                  {attr.required && (
                                    <span className="text-[11.5px] font-medium text-rose-500">必填</span>
                                  )}
                                </div>
                                <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                                  {attr.code} · {INPUT_TYPE_LABEL[attr.inputType]}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* 该品类下基础物料预览 */}
                    <DrawerSection
                      title={`当前品类关联基础物料 (${selectedCatMaterials.length})`}
                    >
                      {selectedCatMaterials.length === 0 ? (
                        <p className="text-xs text-slate-400">当前品类下暂未归属基础物料</p>
                      ) : (
                        <div className="space-y-2">
                          {selectedCatMaterials.map((mat) => (
                            <div
                              key={mat.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-medium text-[#1664FF]">
                                    {mat.code}
                                  </span>
                                  <StatusPill tone={MATERIAL_TYPE_META[mat.materialType].tone} size="sm">
                                    {MATERIAL_TYPE_META[mat.materialType].label}
                                  </StatusPill>
                                </div>
                                <div className="mt-0.5 truncate text-slate-600">{mat.name}</div>
                              </div>
                              <div className="shrink-0 text-right font-mono tabular-nums text-slate-800">
                                {formatCents(mat.standardPriceCents)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </DrawerSection>
                  </div>
                </div>
              ) : (
                <EmptyState title="请先选择左侧品类节点" />
              )}
            </Card>
          </div>
        </TabsContent>

        {/* Tab 3: 基础与销售属性 */}
        <TabsContent value="attributes">
          <ProTable
            tableId="product-taxonomy-attributes"
            data={filteredAttributes}
            columns={attributeColumns}
            getRowId={(r) => r.id}
            statusTabs={attrStatusTabs}
            activeStatusTab={attrScopeTab}
            onStatusTabChange={setAttrScopeTab}
            searchPlaceholder="搜索属性编码、属性名称或枚举值..."
            searchValue={attrSearch}
            onSearchChange={setAttrSearch}
            onResetFilters={() => {
              setAttrScopeTab('ALL');
              setAttrSearch('');
            }}
            csvFileName="强盛科技_商品属性字典"
            onRowClick={(row) => setSelectedAttrId(row.id)}
          />
        </TabsContent>

        {/* Tab 4: 包装单位 */}
        <TabsContent value="units">
          <ProTable
            tableId="product-taxonomy-units"
            data={packagingUnits}
            columns={unitColumns}
            getRowId={(r) => r.id}
            csvFileName="强盛科技_包装换算单位"
          />
        </TabsContent>
      </Tabs>

      {/* 品牌新增/编辑弹窗 */}
      <Dialog open={brandDialogOpen} onOpenChange={setBrandDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{brandForm.id ? '编辑品牌档案' : '新增品牌档案'}</DialogTitle>
            <DialogDescription>维护强盛科技自有及子品牌档案，供基础物料与店铺商品统一引用</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="品牌编码" required>
                <Input
                  mono
                  value={brandForm.code}
                  onChange={(e) => setBrandForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="如 QS-AUDIO"
                />
              </FormField>
              <FormField label="品牌中文名称" required>
                <Input
                  value={brandForm.name}
                  onChange={(e) => setBrandForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 强盛声学"
                />
              </FormField>
              <FormField label="英文名称">
                <Input
                  value={brandForm.englishName}
                  onChange={(e) => setBrandForm((p) => ({ ...p, englishName: e.target.value }))}
                  placeholder="如 QianSheng Audio"
                />
              </FormField>
              <FormField label="原产国/地区">
                <Input
                  value={brandForm.originCountry}
                  onChange={(e) => setBrandForm((p) => ({ ...p, originCountry: e.target.value }))}
                />
              </FormField>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">启用状态</div>
                <div className="text-[11px] text-slate-500">停用后新建物料将不可选择该品牌</div>
              </div>
              <Switch
                checked={brandForm.status === 'ACTIVE'}
                onCheckedChange={(checked) =>
                  setBrandForm((p) => ({ ...p, status: checked ? 'ACTIVE' : 'DISABLED' }))
                }
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setBrandDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleSaveBrand}>
              保存品牌
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 品类新增/编辑弹窗 */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{catForm.id ? '编辑品类节点' : '新增品类节点'}</DialogTitle>
            <DialogDescription>支持最多3级品类树结构</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <FormField label="上级品类">
              <Select
                value={catForm.parentId ?? ROOT_PARENT_SENTINEL}
                onValueChange={(v) =>
                  setCatForm((p) => ({ ...p, parentId: v === ROOT_PARENT_SENTINEL ? null : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ROOT_PARENT_SENTINEL}>无（作为一级大类）</SelectItem>
                  {(() => {
                    const blockedIds = collectDescendantIds(catForm.id);
                    return categories
                      .filter((c) => c.level < 3 && !blockedIds.has(c.id))
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.level === 2 ? '└─ ' : ''}
                          {c.name}（{c.code}）
                        </SelectItem>
                      ));
                  })()}
                </SelectContent>
              </Select>
            </FormField>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="品类编码" required>
                <Input
                  mono
                  value={catForm.code}
                  onChange={(e) => setCatForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="如 3C-POWER-GAN"
                />
              </FormField>
              <FormField label="品类名称" required>
                <Input
                  value={catForm.name}
                  onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 桌面充电站"
                />
              </FormField>
              <FormField label="同级排序号">
                <Input
                  type="number"
                  min={1}
                  value={String(catForm.sortOrder)}
                  onChange={(e) =>
                    setCatForm((p) => ({ ...p, sortOrder: Number(e.target.value) || 1 }))
                  }
                />
              </FormField>
              <FormField label="状态">
                <Select
                  value={catForm.status}
                  onValueChange={(v) =>
                    setCatForm((p) => ({ ...p, status: v as 'ACTIVE' | 'DISABLED' }))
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
            <Button variant="secondary" size="sm" onClick={() => setCatDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleSaveCategory}>
              保存品类
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 属性新增/编辑弹窗 */}
      <Dialog open={attrDialogOpen} onOpenChange={setAttrDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{attrForm.id ? '编辑属性定义' : '新增属性定义'}</DialogTitle>
            <DialogDescription>区分基础物料属性（物理/管控特征）与销售规格属性（渠道售卖维）</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="属性编码" required>
                <Input
                  mono
                  value={attrForm.code}
                  onChange={(e) => setAttrForm((p) => ({ ...p, code: e.target.value }))}
                />
              </FormField>
              <FormField label="属性名称" required>
                <Input
                  value={attrForm.name}
                  onChange={(e) => setAttrForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 接口数量 / 线缆长度"
                />
              </FormField>
              <FormField label="属性作用域">
                <Select
                  value={attrForm.attrScope}
                  onValueChange={(v) =>
                    setAttrForm((p) => ({ ...p, attrScope: v as 'BASE' | 'SALES' }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BASE">基础物料属性 (BASE)</SelectItem>
                    <SelectItem value="SALES">销售规格属性 (SALES)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="录入方式">
                <Select
                  value={attrForm.inputType}
                  onValueChange={(v) =>
                    setAttrForm((p) => ({
                      ...p,
                      inputType: v as AttributeFormState['inputType'],
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SINGLE_SELECT">单选枚举</SelectItem>
                    <SelectItem value="MULTI_SELECT">多选枚举</SelectItem>
                    <SelectItem value="NUMBER">数值录入</SelectItem>
                    <SelectItem value="TEXT">单行文本</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            {(attrForm.inputType === 'SINGLE_SELECT' || attrForm.inputType === 'MULTI_SELECT') && (
              <FormField label="枚举属性值列表">
                <div className="flex gap-2">
                  <Input
                    inputSize="sm"
                    value={attrForm.optionDraft}
                    onChange={(e) => setAttrForm((p) => ({ ...p, optionDraft: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAttrOption();
                      }
                    }}
                    placeholder="输入枚举选项后按回车或点击添加"
                  />
                  <Button size="sm" variant="secondary" onClick={handleAddAttrOption}>
                    添加
                  </Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {attrForm.options.map((opt) => (
                    <span
                      key={opt}
                      className="inline-flex items-center gap-1 rounded-full border border-[#BFD5FF] bg-[#EEF4FF] px-2 py-0.5 text-xs text-[#1664FF]"
                    >
                      <span>{opt}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttrForm((p) => ({
                            ...p,
                            options: p.options.filter((item) => item !== opt),
                          }))
                        }
                        className="rounded-full p-0.5 hover:bg-[#E8F0FF]"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                  {attrForm.options.length === 0 && (
                    <span className="text-xs text-slate-400">暂无枚举值，请添加</span>
                  )}
                </div>
              </FormField>
            )}

            <div className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">是否必填属性</div>
                <div className="text-[11px] text-slate-500">开启后建档时必须录入该属性</div>
              </div>
              <Switch
                checked={attrForm.required}
                onCheckedChange={(checked) => setAttrForm((p) => ({ ...p, required: checked }))}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setAttrDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleSaveAttr}>
              保存属性
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 包装单位弹窗 */}
      <Dialog open={unitDialogOpen} onOpenChange={setUnitDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{unitForm.id ? '编辑包装单位' : '新增包装单位'}</DialogTitle>
            <DialogDescription>定义与基础计件单位的整数换算关系</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <FormField label="单位编码" required>
              <Input
                mono
                value={unitForm.code}
                onChange={(e) => setUnitForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="如 PACK / PALLET"
              />
            </FormField>
            <FormField label="中文单位名称" required>
              <Input
                value={unitForm.name}
                onChange={(e) => setUnitForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="如 提 / 中箱 / 托"
              />
            </FormField>
            <FormField label="折合基础件数" required>
              <Input
                type="number"
                min={1}
                mono
                value={unitForm.baseConversionQty}
                onChange={(e) => setUnitForm((p) => ({ ...p, baseConversionQty: e.target.value }))}
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setUnitDialogOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={handleSaveUnit}>
              保存单位
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 品牌详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedBrand)}
        onOpenChange={(open) => !open && setSelectedBrandId(null)}
        size="md"
        title={inspectedBrand?.name ?? '品牌详情'}
        docNo={inspectedBrand?.code}
        status={
          inspectedBrand && (
            <StatusPill tone={inspectedBrand.status === 'ACTIVE' ? 'success' : 'neutral'} dot>
              {inspectedBrand.status === 'ACTIVE' ? '启用中' : '已停用'}
            </StatusPill>
          )
        }
        headerActions={
          inspectedBrand && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                setSelectedBrandId(null);
                openBrandDialog(inspectedBrand);
              }}
            >
              编辑
            </Button>
          )
        }
      >
        {inspectedBrand && (
          <div className="space-y-4">
            <DrawerSection title="品牌基础信息">
              <DrawerKvGrid
                items={[
                  { label: '品牌编码', value: inspectedBrand.code, mono: true },
                  { label: '中文名称', value: inspectedBrand.name },
                  { label: '英文名称', value: inspectedBrand.englishName },
                  { label: '原产国/地区', value: inspectedBrand.originCountry },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="关联基础物料清单">
              <div className="space-y-2">
                {baseMaterials
                  .filter((m) => m.brandId === inspectedBrand.id)
                  .map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium text-[#1664FF]">{m.code}</span>
                        <span className="ml-2 text-slate-700">{m.name}</span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatCents(m.standardPriceCents)}
                      </span>
                    </div>
                  ))}
              </div>
            </DrawerSection>
            <DrawerSection title="商品中心近期操作日志">
              <div className="space-y-2">
                {taxonomyAuditLogs.slice(0, 6).map((log) => (
                  <div key={log.id} className="flex items-start justify-between gap-2 text-xs">
                    <span className="text-slate-700">{log.summary}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>

      {/* 属性详情抽屉 */}
      <DetailDrawer
        open={Boolean(inspectedAttr)}
        onOpenChange={(open) => !open && setSelectedAttrId(null)}
        size="md"
        title={inspectedAttr?.name ?? '属性详情'}
        docNo={inspectedAttr?.code}
        status={
          inspectedAttr && (
            <StatusPill tone={inspectedAttr.attrScope === 'BASE' ? 'info' : 'special'}>
              {inspectedAttr.attrScope === 'BASE' ? '基础属性' : '销售属性'}
            </StatusPill>
          )
        }
      >
        {inspectedAttr && (
          <div className="space-y-4">
            <DrawerSection title="属性定义">
              <DrawerKvGrid
                items={[
                  { label: '属性编码', value: inspectedAttr.code, mono: true },
                  { label: '属性名称', value: inspectedAttr.name },
                  { label: '录入方式', value: INPUT_TYPE_LABEL[inspectedAttr.inputType] },
                  { label: '是否必填', value: inspectedAttr.required ? '必填' : '选填' },
                ]}
              />
            </DrawerSection>
            <DrawerSection title="枚举属性值清单">
              {inspectedAttr.options.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {inspectedAttr.options.map((opt) => (
                    <StatusPill key={opt} tone="neutral">
                      {opt}
                    </StatusPill>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">该属性为自由输入类型，无预设枚举值</p>
              )}
            </DrawerSection>
            <DrawerSection title="已绑定的品类列表">
              <div className="flex flex-wrap gap-2">
                {categories
                  .filter((c) => c.boundAttributeIds.includes(inspectedAttr.id))
                  .map((c) => (
                    <StatusPill key={c.id} tone="info">
                      {c.name}（{c.code}）
                    </StatusPill>
                  ))}
              </div>
            </DrawerSection>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
