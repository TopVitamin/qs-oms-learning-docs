import { useCallback } from 'react';
import { QrCode } from 'lucide-react';
import type { StatusTone } from '@/components/ui';
import { formatWeightGrams, maskAddress, maskName, maskPhone } from '@/lib/format';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  DocumentRef,
  FulfillmentNodeType,
  FulfillmentOrder,
  FulfillmentStatus,
  OmsAction,
  OmsStoreState,
  SalesOrder,
  StoreRejectReasonCode,
  StoreReturnOrder,
  WaybillTemplate,
} from '@/types';

// ==================== 履约与门店O2O元数据字典 ====================

export const FULFILLMENT_STATUS_META: Record<
  FulfillmentStatus,
  { label: string; tone: StatusTone }
> = {
  CREATED: { label: '待下发WMS', tone: 'info' },
  DISPATCHED_WMS: { label: '已下发WMS', tone: 'info' },
  PICKING_PACKING: { label: '拣货打包中', tone: 'info' },
  LABEL_PRINTED: { label: '已打单待称重', tone: 'special' },
  STORE_PENDING_ACCEPT: { label: '待门店接单', tone: 'warning' },
  STORE_ACCEPTED: { label: '门店已接单', tone: 'info' },
  STORE_READY_PICKUP: { label: '待到店自提', tone: 'special' },
  STORE_REJECTED: { label: '门店已拒单', tone: 'danger' },
  STORE_TIMEOUT: { label: '门店超时熔断', tone: 'danger' },
  REROUTED_CLOSED: { label: '熔断已改派', tone: 'neutral' },
  VIRTUAL_ISSUED: { label: '卡券已发码', tone: 'special' },
  SHIPPED: { label: '已出库发货', tone: 'success' },
  CANCEL_REQUESTED: { label: '撤单拦截中', tone: 'warning' },
  CANCELLED: { label: '已撤销', tone: 'neutral' },
  INTERCEPT_FAILED_SHIPPED: { label: '拦截失败转追回', tone: 'danger' },
};

export const NODE_TYPE_META: Record<
  FulfillmentNodeType,
  { label: string; shortLabel: string; tone: StatusTone }
> = {
  WAREHOUSE: { label: '大仓WMS轨', shortLabel: '大仓WMS', tone: 'info' },
  STORE_O2O: { label: '门店O2O轨', shortLabel: '门店O2O', tone: 'special' },
  VIRTUAL: { label: '虚拟发码轨', shortLabel: '虚拟卡券', tone: 'success' },
};

export const DELIVERY_MODE_LABELS: Record<
  NonNullable<FulfillmentOrder['deliveryMode']>,
  string
> = {
  EXPRESS: '标准快递',
  INTRA_CITY: '同城小时达',
  STORE_PICKUP: '到店自提',
  VIRTUAL_CODE: '电子发码',
};

export const WMS_SYNC_META: Record<
  NonNullable<FulfillmentOrder['wmsSyncStatus']>,
  { label: string; tone: StatusTone }
> = {
  NOT_SENT: { label: '未下发', tone: 'neutral' },
  SENT: { label: '已下发WMS', tone: 'info' },
  CANCEL_SENT: { label: '已发送撤回', tone: 'warning' },
  CALLBACK_OK: { label: '回传出库成功', tone: 'success' },
  FAILED: { label: '下发失败', tone: 'danger' },
};

export const STORE_REJECT_REASON_META: Record<
  StoreRejectReasonCode,
  { label: string; tone: StatusTone }
> = {
  OUT_OF_STOCK: { label: '门店实物缺货拒单', tone: 'danger' },
  CAPACITY_FULL: { label: '门店产能满载拒单', tone: 'warning' },
  DAMAGED_DISPLAY: { label: '仅剩展机无法发货', tone: 'warning' },
  ACCEPT_TIMEOUT: { label: '15分钟超时自动熔断', tone: 'danger' },
};

export const STORE_RETURN_TYPE_META: Record<
  StoreReturnOrder['docType'],
  { label: string; tone: StatusTone }
> = {
  STORE_CUSTOMER_RETURN: { label: '门店顾客退货单', tone: 'info' },
  STORE_STOCKTAKE: { label: '门店POS盘点单', tone: 'special' },
  STORE_RETURN_TO_CENTRAL: { label: '门店退仓返中心仓', tone: 'warning' },
};

export const STORE_RETURN_STATUS_META: Record<
  StoreReturnOrder['status'],
  { label: string; tone: StatusTone }
> = {
  PENDING: { label: '待扫码确认', tone: 'warning' },
  CONFIRMED: { label: '已复核待入账', tone: 'info' },
  COMPLETED: { label: '已入账完成', tone: 'success' },
};

export const WAYBILL_SOURCE_LABELS: Record<WaybillTemplate['sourceChannel'], string> = {
  CAINIAO: '菜鸟电子面单',
  JD_ALPHA: '京东无界电子面单',
  SF_DIRECT: '顺丰直连面单',
  DOUYIN_WAYBILL: '抖音隐私加密面单',
};

// ==================== 履约统一动作分发 Hook ====================

export function useFulfillmentDispatch() {
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  const runAction = useCallback(
    <T = unknown,>(
      action: OmsAction,
      options?: {
        successTitle?: string;
        errorTitle?: string;
        silent?: boolean;
      },
    ): ActionResult<T> => {
      const res = dispatch<T>(action);
      if (!options?.silent) {
        if (res.ok) {
          pushToast({
            tone: res.warnings && res.warnings.length > 0 ? 'warning' : 'success',
            title: options?.successTitle ?? '履约操作已完成',
            description: res.message,
            actionLabel: res.primaryDoc ? '查看单据' : undefined,
            actionDoc: res.primaryDoc,
          });
        } else {
          pushToast({
            tone: 'error',
            title: options?.errorTitle ?? '履约操作被拦截',
            description: res.message,
            durationMs: 6000,
          });
        }
      }
      return res;
    },
    [dispatch, pushToast],
  );

  const runBatch = useCallback(
    (
      actions: Array<{ label: string; action: OmsAction }>,
      title: string,
    ): { okCount: number; failCount: number } => {
      let okCount = 0;
      const errors: string[] = [];
      let lastDoc: DocumentRef | undefined;

      for (const item of actions) {
        const res = dispatch(item.action);
        if (res.ok) {
          okCount += 1;
          if (res.primaryDoc) lastDoc = res.primaryDoc;
        } else {
          errors.push(`${item.label}：${res.message}`);
        }
      }

      if (errors.length === 0) {
        pushToast({
          tone: 'success',
          title: `${title}成功`,
          description: `共成功处理 ${okCount} 笔履约单`,
          actionLabel: okCount === 1 && lastDoc ? '查看单据' : undefined,
          actionDoc: okCount === 1 ? lastDoc : undefined,
        });
      } else if (okCount > 0) {
        pushToast({
          tone: 'warning',
          title: `${title}部分完成（成功 ${okCount} / 拦截 ${errors.length}）`,
          description: errors.slice(0, 2).join('；'),
          durationMs: 6500,
        });
      } else {
        pushToast({
          tone: 'error',
          title: `${title}全部被拦截`,
          description: errors.slice(0, 2).join('；'),
          durationMs: 6500,
        });
      }

      return { okCount, failCount: errors.length };
    },
    [dispatch, pushToast],
  );

  return { runAction, runBatch, pushToast };
}

/**
 * 持久化更新履约辅助元数据（面单模板管理、VAS定制码标注、新增门店逆向草稿单等）
 * 严禁触碰库存六口径与核心状态机流转
 */
export function commitFulfillmentMetadataPatch(
  mutator: (draft: OmsStoreState) => {
    ok: boolean;
    message: string;
    auditSummary?: string;
    refDoc?: DocumentRef;
  },
  operator = '履约作业主管',
): { ok: boolean; message: string } {
  const store = useOmsStore.getState();
  const snapshot = structuredClone(extractOmsState(store));
  const outcome = mutator(snapshot);
  if (!outcome.ok) {
    return { ok: false, message: outcome.message };
  }
  if (outcome.auditSummary) {
    snapshot.ops.auditLogs.unshift({
      id: `aud-ful-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      module: 'fulfillment',
      action: 'FULFILLMENT_METADATA_UPDATE',
      operator,
      refDoc: outcome.refDoc,
      summary: outcome.auditSummary,
      createdAt: new Date().toISOString(),
    });
  }
  const importRes = store.importSnapshotJson(JSON.stringify({ data: snapshot }));
  if (!importRes.ok) {
    return { ok: false, message: importRes.message };
  }
  return { ok: true, message: outcome.message };
}

// ==================== 仿真热敏电子面单预览组件 ====================

interface ThermalWaybillPreviewProps {
  template?: WaybillTemplate;
  fulfillment?: FulfillmentOrder;
  order?: SalesOrder;
  warehouseName?: string;
  carrierName?: string;
  privacyMode?: boolean;
}

/** 根据单号确定性生成条形码柱宽数组 */
function buildBarcodeBars(code: string): number[] {
  const seed = code || 'SF149820394810';
  const bars: number[] = [];
  for (let i = 0; i < 42; i += 1) {
    const ch = seed.charCodeAt(i % seed.length);
    bars.push(((ch + i * 7) % 3) + 1);
  }
  return bars;
}

export function ThermalWaybillPreview({
  template,
  fulfillment,
  order,
  warehouseName = '华东中心仓（上海嘉定）',
  carrierName = '顺丰速运（保价标快）',
  privacyMode = true,
}: ThermalWaybillPreviewProps) {
  const waybillNo = fulfillment?.waybillNo || 'SF16261216010088';
  const routingCode =
    order?.receiverCity === '北京市'
      ? '010-CY-05'
      : order?.receiverCity === '深圳市'
        ? '0755-NS-12'
        : order?.receiverCity === '杭州市'
          ? '0571-XH-03'
          : '021-PD-08';
  const isLarge = template?.paperSize === '100x180mm';
  const isPrivacy = privacyMode || template?.sourceChannel === 'DOUYIN_WAYBILL';
  const bars = buildBarcodeBars(waybillNo);

  return (
    <div
      className={`mx-auto rounded-lg border-2 border-slate-800 bg-white text-slate-900 shadow-sm font-sans select-none ${
        isLarge ? 'max-w-[360px]' : 'max-w-[310px]'
      }`}
    >
      {/* 顶栏：承运商 + 面单规格 */}
      <div className="flex items-center justify-between border-b-2 border-slate-800 px-3 py-2">
        <div>
          <div className="text-sm font-bold tracking-tight">{carrierName.split('（')[0]}</div>
          <div className="text-[11.5px] text-slate-500">
            {template ? WAYBILL_SOURCE_LABELS[template.sourceChannel] : '直连电子面单'} ·{' '}
            {template?.paperSize ?? '76x130mm'}
          </div>
        </div>
        <div className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
          {fulfillment?.carrierCode === 'SF' ? '保价标快' : '标准快递'}
        </div>
      </div>

      {/* 三段码大头笔 */}
      <div className="border-b-2 border-slate-800 px-3 py-2 text-center">
        <div className="font-mono text-2xl font-extrabold tracking-widest tabular-nums text-slate-950">
          {routingCode}
        </div>
        <div className="mt-0.5 text-[11.5px] font-medium text-slate-500">
          {order?.receiverProvince ?? '上海市'} {order?.receiverCity ?? '上海市'}{' '}
          {order?.receiverDistrict ?? '浦东新区'} 集包直发
        </div>
      </div>

      {/* 主条码区 */}
      <div className="border-b border-dashed border-slate-400 px-3 py-2.5 text-center">
        <div className="mx-auto flex h-11 items-stretch justify-center gap-[1.5px] overflow-hidden">
          {bars.map((w, idx) => (
            <span
              key={idx}
              style={{ width: `${w * 1.4}px` }}
              className={idx % 2 === 0 ? 'bg-slate-950' : 'bg-white'}
            />
          ))}
        </div>
        <div className="mt-1 font-mono text-xs font-bold tracking-wider tabular-nums">
          {waybillNo}
        </div>
      </div>

      {/* 收件人信息（支持隐私号加密样式） */}
      <div className="grid grid-cols-12 border-b border-slate-800 text-[11px]">
        <div className="col-span-2 flex items-center justify-center border-r border-slate-800 bg-slate-900 font-bold text-white">
          收
        </div>
        <div className="col-span-10 p-2 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">
              {maskName(order?.receiverName ?? '张明远', isPrivacy)}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-800">
              {isPrivacy
                ? maskPhone(order?.buyerPhoneMasked ?? '138****8821', true)
                : order?.buyerPhonePlain ?? order?.buyerPhoneMasked ?? '13812348821'}
            </span>
          </div>
          <div className="text-[11.5px] leading-4 text-slate-700">
            {maskAddress(
              order?.receiverAddress ?? '上海市浦东新区张江高科技园区科苑路88号3号楼',
              isPrivacy,
            )}
          </div>
          {isPrivacy && (
            <div className="text-[11px] font-medium text-[#1664FF]">
              [隐私安全面单 · 虚拟转接号保护]
            </div>
          )}
        </div>
      </div>

      {/* 寄件仓信息 + 二维码 */}
      <div className="grid grid-cols-12 border-b border-dashed border-slate-400 text-[11.5px]">
        <div className="col-span-9 border-r border-slate-200 p-2 space-y-0.5">
          <div className="font-semibold text-slate-800">寄：深圳强盛科技股份有限公司</div>
          <div className="text-slate-600">发货仓：{warehouseName}</div>
          <div className="font-mono tabular-nums text-slate-500">
            单号：{fulfillment?.fulfillmentNo ?? 'FO-20261216-0001'}
          </div>
          <div className="font-mono tabular-nums text-slate-500">
            复核重：{formatWeightGrams(fulfillment?.measuredWeightGrams ?? fulfillment?.estimatedWeightGrams ?? 540)}
          </div>
        </div>
        <div className="col-span-3 flex flex-col items-center justify-center p-1.5 text-slate-700">
          <QrCode className="size-10 stroke-[1.6]" />
          <span className="mt-0.5 text-[11px] text-slate-400">强盛溯源</span>
        </div>
      </div>

      {/* 自定义拣货明细与 VAS 区 */}
      <div className="p-2.5 text-[11.5px] space-y-1 bg-slate-50/70">
        <div className="flex items-center justify-between font-semibold text-slate-800">
          <span>3C数码装箱清单</span>
          {fulfillment?.vasCode && (
            <span className="rounded border border-slate-800 px-1 py-0 text-[11px] font-bold">
              VAS: {fulfillment.vasCode}
            </span>
          )}
        </div>
        {(fulfillment?.items ?? [
          { baseMaterialCode: 'QS-GAN-140W', materialName: '强盛140W氮化镓三口快充头', qty: 1 },
        ]).map((it, idx) => (
          <div key={idx} className="flex items-center justify-between gap-2 text-slate-600">
            <span className="truncate font-mono">
              {it.baseMaterialCode} {it.materialName ?? ''}
            </span>
            <span className="shrink-0 font-mono font-bold tabular-nums">×{it.qty}</span>
          </div>
        ))}
        <div className="pt-1 border-t border-slate-200 text-[11px] text-slate-400 flex justify-between">
          <span>强盛科技全渠道OMS</span>
          <span>防拆封条·高值SN绑定</span>
        </div>
      </div>
    </div>
  );
}
