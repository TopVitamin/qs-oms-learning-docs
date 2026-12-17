import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Info,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Warehouse,
} from 'lucide-react';
import { PageHeader } from '@/components/layout';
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
import { SEED_SYSTEM_SETTINGS } from '@/data/seedSettings';
import {
  formatDateTime,
  maskAddress,
  maskName,
  maskPhone,
  SANDBOX_DISCLAIMER,
} from '@/lib/format';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type { SystemSettings } from '@/types';

const SETTING_FIELD_LABELS: Record<keyof SystemSettings, string> = {
  storeReverseAuditCutoffNode: '门店O2O反审核截止节点',
  autoReportShortageOnStoreReject: '门店拒单自动上报缺货',
  defaultStoreAcceptSlaMinutes: '门店默认接单SLA(分钟)',
  nearExpiryAutoDefectiveDays: '临期自动转残预警阈值(天)',
  enforceStrictSnUniqueness: 'SN唯一码防重出强校验',
  allowNegativeStockAudit: '允许负库存审单放行',
  invoiceAutoIssueDelayDays: '签收后延迟开票天数',
  reconcileToleranceCents: '业财自动核销容差(分)',
  maskCustomerPhone: '全局手机号脱敏',
  maskCustomerName: '全局收货人姓名脱敏',
  decryptValidMinutes: '明文解密有效时长(分钟)',
  enableAiAssistantMock: '启用AI智能运营助手沙箱',
  aiWriteTokenTtlSeconds: 'AI写操作确认令牌有效期(秒)',
};

function formatSettingValue(key: keyof SystemSettings, val: unknown): string {
  if (typeof val === 'boolean') return val ? '已开启' : '已关闭';
  if (key === 'storeReverseAuditCutoffNode') {
    return val === 'BEFORE_ACCEPT' ? '门店接单前（BEFORE_ACCEPT）' : '门店发货前（BEFORE_SHIP）';
  }
  if (key === 'reconcileToleranceCents') return `${Number(val ?? 0)} 分 (¥${(Number(val ?? 0) / 100).toFixed(2)})`;
  return String(val ?? '-');
}

interface LocalChangeDiff {
  id: string;
  at: string;
  operator: string;
  diffs: Array<{ key: keyof SystemSettings; label: string; before: string; after: string }>;
}

export default function BusinessParamsPage() {
  const navigate = useNavigate();
  const settings = useOmsStore((s) => s.ops.settings);
  const auditLogs = useOmsStore((s) => s.ops.auditLogs);
  const sampleOrder = useOmsStore((s) => s.orders.salesOrders[0]);
  const dispatch = useOmsStore((s) => s.dispatch);
  const exportSnapshotJson = useOmsStore((s) => s.exportSnapshotJson);
  const pushToast = useUiStore((s) => s.pushToast);

  const [form, setForm] = useState<SystemSettings>(() => ({ ...settings }));
  const [activeTab, setActiveTab] = useState('order-o2o');
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [sessionDiffs, setSessionDiffs] = useState<LocalChangeDiff[]>([]);

  // Store 重置或跨页更新时同步表单
  useEffect(() => {
    setForm({ ...settings });
  }, [settings]);

  // 检测未保存字段
  const changedKeys = useMemo(() => {
    const keys = Object.keys(SETTING_FIELD_LABELS) as Array<keyof SystemSettings>;
    return keys.filter((k) => form[k] !== settings[k]);
  }, [form, settings]);

  const diffFromRecommended = useMemo(() => {
    const keys = Object.keys(SETTING_FIELD_LABELS) as Array<keyof SystemSettings>;
    return keys.filter((k) => form[k] !== SEED_SYSTEM_SETTINGS[k]);
  }, [form]);

  const settingsAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.action === 'SETTINGS_UPDATE'),
    [auditLogs],
  );

  const handleSave = () => {
    if (changedKeys.length === 0) {
      pushToast({ tone: 'info', title: '当前参数无改动', description: '所有配置项均已与运行态一致。' });
      return;
    }

    const patch: Partial<SystemSettings> = {};
    const diffs: LocalChangeDiff['diffs'] = [];
    for (const k of changedKeys) {
      (patch as Record<string, unknown>)[k] = form[k];
      diffs.push({
        key: k,
        label: SETTING_FIELD_LABELS[k],
        before: formatSettingValue(k, settings[k]),
        after: formatSettingValue(k, form[k]),
      });
    }

    const res = dispatch({
      type: 'SETTINGS_UPDATE',
      patch,
      operator: '系统管理员',
    });

    if (res.ok) {
      setSessionDiffs((prev) => [
        {
          id: `diff-${Date.now()}`,
          at: new Date().toISOString(),
          operator: '系统管理员',
          diffs,
        },
        ...prev,
      ]);
      const touchedMask = changedKeys.includes('maskCustomerPhone') || changedKeys.includes('maskCustomerName');
      pushToast({
        tone: 'success',
        title: `已保存 ${changedKeys.length} 项全局参数并热生效`,
        description: touchedMask
          ? '隐私脱敏策略已实时广播至全站订单列表与详情抽屉。'
          : res.message,
      });
    } else {
      pushToast({ tone: 'error', title: '保存失败', description: res.message });
    }
  };

  const handleRestoreDefaults = () => {
    const keys = Object.keys(SETTING_FIELD_LABELS) as Array<keyof SystemSettings>;
    const diffs: LocalChangeDiff['diffs'] = keys
      .filter((k) => settings[k] !== SEED_SYSTEM_SETTINGS[k])
      .map((k) => ({
        key: k,
        label: SETTING_FIELD_LABELS[k],
        before: formatSettingValue(k, settings[k]),
        after: formatSettingValue(k, SEED_SYSTEM_SETTINGS[k]),
      }));

    const res = dispatch({
      type: 'SETTINGS_UPDATE',
      patch: { ...SEED_SYSTEM_SETTINGS },
      operator: '系统管理员(恢复推荐值)',
    });
    setResetDialogOpen(false);
    if (res.ok) {
      if (diffs.length > 0) {
        setSessionDiffs((prev) => [
          {
            id: `diff-reset-${Date.now()}`,
            at: new Date().toISOString(),
            operator: '系统管理员(恢复推荐值)',
            diffs,
          },
          ...prev,
        ]);
      }
      pushToast({
        tone: 'success',
        title: '已恢复强盛科技推荐默认值',
        description: '门店接单SLA=15分钟、临期阈值=90天、全局脱敏=开启、AI令牌=300秒。',
      });
    }
  };

  const handleExportSnapshot = () => {
    const json = exportSnapshotJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qiangsheng_oms_snapshot_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ tone: 'success', title: '沙箱状态 JSON 快照已下载' });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="全局业务参数与安全策略"
        badge={
          changedKeys.length > 0 ? (
            <StatusPill tone="warning" dot>
              有 {changedKeys.length} 项待保存变更
            </StatusPill>
          ) : (
            <StatusPill tone="success" dot>
              全站热生效同步中
            </StatusPill>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setHistoryDrawerOpen(true)}>
              <History className="size-3.5" />
              <span>变更历史对比 ({settingsAuditLogs.length})</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={diffFromRecommended.length === 0}
              onClick={() => setResetDialogOpen(true)}
            >
              <RotateCcw className="size-3.5" />
              <span>恢复推荐默认值</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={changedKeys.length === 0}
              onClick={handleSave}
            >
              <Save className="size-3.5" />
              <span>保存并热生效</span>
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="underline">
          <TabsTrigger value="order-o2o" icon={<Sliders className="size-3.5" />}>
            订单与门店O2O
          </TabsTrigger>
          <TabsTrigger value="inventory-sn" icon={<Warehouse className="size-3.5" />}>
            库存效期与SN策略
          </TabsTrigger>
          <TabsTrigger value="general-disclaimer" icon={<Info className="size-3.5" />}>
            通用与免责声明说明
          </TabsTrigger>
          <TabsTrigger
            value="security-mask"
            icon={<Shield className="size-3.5" />}
            badge={form.maskCustomerPhone && form.maskCustomerName ? '已脱敏' : '明文可见'}
            badgeTone={form.maskCustomerPhone && form.maskCustomerName ? 'success' : 'warning'}
          >
            安全脱敏策略
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: 订单与 O2O */}
        <TabsContent value="order-o2o">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="门店 O2O 履约与反审核控制"
                description="约束线下体验店接单时效、缺货拒单联动与订单反审核拦截节点"
                bordered
              />
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    门店履约单反审核截止节点
                  </label>
                  <Select
                    value={form.storeReverseAuditCutoffNode}
                    onValueChange={(val) =>
                      setForm((prev) => ({
                        ...prev,
                        storeReverseAuditCutoffNode: val as SystemSettings['storeReverseAuditCutoffNode'],
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BEFORE_ACCEPT">
                        门店接单前允许反审核（推荐 · BEFORE_ACCEPT）
                      </SelectItem>
                      <SelectItem value="BEFORE_SHIP">
                        门店核销发货前允许反审核（BEFORE_SHIP）
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-slate-400">
                    大仓履约单统一在 WMS 称重出库前允许发起撤单反审核；门店单按本配置控制截止节点。
                  </p>
                </div>

                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      门店缺货拒单自动触发逻辑仓报缺
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      开启后，门店以「库存不足」拒单熔断重派大仓时，自动在门店仓生成活跃实物报缺记录，避免重复派单。
                    </p>
                  </div>
                  <Switch
                    checked={form.autoReportShortageOnStoreReject}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, autoReportShortageOnStoreReject: checked }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    门店默认接单 SLA 倒计时（分钟）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={5}
                      max={120}
                      value={form.defaultStoreAcceptSlaMinutes}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          defaultStoreAcceptSlaMinutes: Math.max(5, Number(e.target.value) || 15),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">分钟（权威默认：15 分钟，超时自动熔断重派大仓）</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="业财联动与数电发票默认阈值"
                description="配合策略中心与财务自动核销引擎统一控制开票节奏与差异容差"
                bordered
              />
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    确认收货后自动开具数电蓝票延迟（天）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={30}
                      value={form.invoiceAutoIssueDelayDays}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          invoiceAutoIssueDelayDays: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">天（0 = 签收即刻开票，推荐 1 天规避秒退红冲）</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    业财自动核销差异容差（整数分）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={500}
                      value={form.reconcileToleranceCents}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          reconcileToleranceCents: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500 tabular-nums">
                      分（当前折合 ¥{(form.reconcileToleranceCents / 100).toFixed(2)}，推荐 0 分零容差精确勾稽）
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 2: 库存效期与 SN */}
        <TabsContent value="inventory-sn">
          <Card>
            <CardHeader
              title="库存六口径守恒、FEFO效期与SN唯一码强校验"
              description="保障 3C 高值数码产品（氮化镓快充、USB4扩展坞）SN 防调包与锂电批次临期合规"
              bordered
            />
            <CardContent className="space-y-4 pt-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    锂电/效期物料临期预警与自动转残阈值（天）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={7}
                      max={365}
                      value={form.nearExpiryAutoDefectiveDays}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          nearExpiryAutoDefectiveDays: Math.max(7, Number(e.target.value) || 90),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">天（剩余效期低于此天数触发临期预警）</span>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      强校验 SN 唯一码不可重复出库与退货防调包
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      开启后，WMS 出库必须绑定在库可用 SN 码；逆向退货质检若实扫 SN 与原出库不符将强制阻断自动退款。
                    </p>
                  </div>
                  <Switch
                    checked={form.enforceStrictSnUniqueness}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, enforceStrictSnUniqueness: checked }))
                    }
                  />
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 rounded-lg border border-rose-200/80 bg-rose-50/45 p-3.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <div>
                    <div className="text-xs font-semibold text-rose-900">
                      允许负库存强行审单放行（高风险开关）
                    </div>
                    <p className="mt-0.5 text-[11px] text-rose-700/90">
                      强烈建议保持关闭。关闭状态下，任何可用库存不足的订单将精准进入「缺货拦截池」并支持一键缺货转采购，100% 守住六口径数学守恒。
                    </p>
                  </div>
                </div>
                <Switch
                  checked={form.allowNegativeStockAudit}
                  onCheckedChange={(checked) =>
                    setForm((prev) => ({ ...prev, allowNegativeStockAudit: checked }))
                  }
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: 通用与免责声明说明 */}
        <TabsContent value="general-disclaimer">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="AI 智能运营助手安全配置"
                description="控制 #79 工作台与顶栏 AI 抽屉的运行开关与一次性令牌确认窗口"
                bordered
              />
              <CardContent className="space-y-4 pt-4">
                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                  <div>
                    <div className="text-xs font-medium text-slate-900">
                      启用强盛 AI 智能运营助手（本地纯前端无头引擎）
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      支持自然语言实时查询全站业务单据、五层库存与写操作 Prepare→Confirm 双重确认。
                    </p>
                  </div>
                  <Switch
                    checked={form.enableAiAssistantMock}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, enableAiAssistantMock: checked }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    AI 写操作一次性确认令牌有效期（秒）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={30}
                      max={900}
                      value={form.aiWriteTokenTtlSeconds}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          aiWriteTokenTtlSeconds: Math.max(30, Number(e.target.value) || 300),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">秒（默认 300 秒，超时自动失效需重新预演）</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="教学演示沙箱合规与免责声明"
                description="权威声明落位核验与本地状态快照归档"
                bordered
              />
              <CardContent className="space-y-3.5 pt-4">
                <div className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] p-3.5 text-xs leading-5 text-[#1D2129]">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-[#1664FF]">
                    <CheckCircle2 className="size-4" />
                    <span>全站统一固定免责声明文案</span>
                  </div>
                  <p>{SANDBOX_DISCLAIMER}</p>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                    <span>1. 首次进入欢迎与演示说明弹窗</span>
                    <StatusPill tone="success" size="sm">已落位</StatusPill>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                    <span>2. 顶栏右侧「演示说明」快捷入口</span>
                    <StatusPill tone="success" size="sm">已落位</StatusPill>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                    <span>3. 主工作区底部 34px 常驻免责状态条</span>
                    <StatusPill tone="success" size="sm">已落位</StatusPill>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2.5 text-xs">
                  <div>
                    <div className="font-medium text-slate-800">沙箱本地持久化状态快照</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      localStorage key: qs_oms_sandbox_state_v1
                    </div>
                  </div>
                  <Button size="xs" variant="secondary" onClick={handleExportSnapshot}>
                    <Download className="size-3.5" />
                    <span>导出JSON快照</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 4: 安全脱敏策略 */}
        <TabsContent value="security-mask">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader
                title="全站个人敏感隐私脱敏总控"
                description="切换后点击右上角「保存并热生效」，立即作用于零售主订单、审单台、售后与凭证列表"
                bordered
              />
              <CardContent className="space-y-4 pt-4">
                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      全局收货人/买家手机号脱敏（maskCustomerPhone）
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      开启时订单列表与抽屉默认将手机号隐藏为 <code className="font-mono">138****8821</code>；关闭后全站直接展示明文手机号。
                    </p>
                  </div>
                  <Switch
                    checked={form.maskCustomerPhone}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, maskCustomerPhone: checked }))
                    }
                  />
                </div>

                <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      全局买家/收货人姓名脱敏（maskCustomerName）
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      开启时姓名自动遮掩中间字（如「张*远」），兼顾审单核对与消费者个人信息保护合规要求。
                    </p>
                  </div>
                  <Switch
                    checked={form.maskCustomerName}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, maskCustomerName: checked }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">
                    单笔订单人工明文解密授权有效时长（分钟）
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={120}
                      value={form.decryptValidMinutes}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          decryptValidMinutes: Math.max(1, Number(e.target.value) || 15),
                        }))
                      }
                      className="w-32 font-mono tabular-nums"
                    />
                    <span className="text-xs text-slate-500">分钟（超时后自动恢复脱敏掩码并写入审计日志）</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader
                title="实时脱敏展示效果预览"
                description="引用当前 Store 真实首笔销售订单动态渲染对照"
                extra={
                  form.maskCustomerPhone || form.maskCustomerName ? (
                    <StatusPill tone="success" size="sm">
                      <EyeOff className="mr-1 inline size-3" />
                      脱敏保护中
                    </StatusPill>
                  ) : (
                    <StatusPill tone="warning" size="sm">
                      <Eye className="mr-1 inline size-3" />
                      明文模式
                    </StatusPill>
                  )
                }
                bordered
              />
              <CardContent className="space-y-3 pt-4 text-xs">
                {sampleOrder ? (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">样例单号</span>
                      <span className="font-mono font-semibold text-[#1664FF]">{sampleOrder.orderNo}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">收货人姓名</span>
                      <span className="font-medium text-slate-900">
                        {maskName(sampleOrder.receiverName, form.maskCustomerName)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">买家联系电话</span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {maskPhone(sampleOrder.buyerPhonePlain ?? sampleOrder.buyerPhoneMasked, form.maskCustomerPhone)}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-slate-400">收货地址</span>
                      <span className="text-right text-slate-700">
                        {maskAddress(sampleOrder.receiverAddress, form.maskCustomerPhone && form.maskCustomerName)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-slate-400">暂无订单样本</div>
                )}

                <div className="flex items-center justify-between rounded-lg border border-[#BFD5FF] bg-[#EEF4FF] px-3 py-2.5">
                  <span className="text-[11px] text-[#1D2129]">
                    保存设置后可前往零售主订单实时查验脱敏效果
                  </span>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => navigate('/orders/retail')}
                  >
                    <span>前往订单列表</span>
                    <ExternalLink className="size-3" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* 恢复推荐默认值确认弹窗 */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>恢复强盛科技推荐默认值？</DialogTitle>
            <DialogDescription>
              将重置以下 {diffFromRecommended.length} 项偏离推荐值的业务参数并立即写入全局生效状态。
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2 text-xs">
            {diffFromRecommended.map((k) => (
              <div
                key={k}
                className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2"
              >
                <span className="font-medium text-slate-700">{SETTING_FIELD_LABELS[k]}</span>
                <span className="font-mono text-[#1664FF]">
                  → {formatSettingValue(k, SEED_SYSTEM_SETTINGS[k])}
                </span>
              </div>
            ))}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setResetDialogOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleRestoreDefaults}>
              确认恢复并生效
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 参数变更历史对比抽屉 */}
      <DetailDrawer
        open={historyDrawerOpen}
        onOpenChange={setHistoryDrawerOpen}
        size="md"
        title="全局参数变更历史与前后对比"
        subtitle="记录每次参数热生效的字段前后值对照与系统审计留痕"
      >
        <div className="space-y-4">
          {sessionDiffs.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold text-[#1664FF]">本次会话实时变更对照</h4>
              {sessionDiffs.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-[#BFD5FF] bg-[#EEF4FF] p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-medium text-slate-800">{entry.operator}</span>
                    <span className="font-mono tabular-nums">{formatDateTime(entry.at, true)}</span>
                  </div>
                  <div className="space-y-1.5">
                    {entry.diffs.map((d) => (
                      <div key={d.key} className="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200/70">
                        <div className="font-medium text-slate-700">{d.label}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through">
                            {d.before}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                            {d.after}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-slate-700">
              系统审计留痕（共 {settingsAuditLogs.length} 条）
            </h4>
            {settingsAuditLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                暂无参数变更留痕，修改任意参数并点击「保存并热生效」即可实时生成对比日志。
              </div>
            ) : (
              settingsAuditLogs.map((log) => (
                <div key={log.id} className="rounded-xl border border-slate-200/85 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-900">{log.operator}</span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">
                      {formatDateTime(log.createdAt, true)}
                    </span>
                  </div>
                  <div className="text-slate-600">{log.summary}</div>
                  {log.afterSnapshot && (
                    <pre className="overflow-x-auto rounded-lg bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
                      {JSON.stringify(log.afterSnapshot, null, 2)}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </DetailDrawer>
    </div>
  );
}
