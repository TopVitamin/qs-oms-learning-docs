import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  StatusPill,
} from '@/components/ui';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  ActivityStockPool,
  DocType,
  DocumentRef,
  InventoryEventType,
  LogicalWarehouseType,
  OmsAction,
  PhysicalStockoutAlert,
  ShopInventoryMirror,
  SnStatus,
  StatusTone,
  StockDocument,
  StockDocumentType,
  TransferOrder,
  WmsStockReconcileRecord,
} from '@/types';

// ==================== 语义化标签与状态色盘映射 ====================

export const LOGICAL_TYPE_META: Record<
  LogicalWarehouseType,
  { label: string; shortLabel: string; tone: StatusTone }
> = {
  GOOD_SUPPLY: { label: '正品供货仓', shortLabel: '正品仓', tone: 'success' },
  PROMO_RESERVE: { label: '大促备货仓', shortLabel: '备货仓', tone: 'special' },
  DEFECTIVE: { label: '残次品仓', shortLabel: '残次仓', tone: 'danger' },
};

export const WAREHOUSE_TYPE_LABEL: Record<string, string> = {
  CENTRAL_WAREHOUSE: '中心大仓',
  REGIONAL_WAREHOUSE: '区域大仓',
  STORE_WAREHOUSE: '门店微仓',
};

export const REGION_GROUP_LABEL: Record<string, string> = {
  EAST_CHINA: '华东大区',
  NORTH_CHINA: '华北大区',
  SOUTH_CHINA: '华南大区',
  STORE_O2O: '体验店O2O',
};

export const PLATFORM_LABEL: Record<string, string> = {
  TMALL: '天猫',
  JD: '京东',
  DOUYIN: '抖音',
  WECHAT_MINI: '微信小店',
  OFFLINE_STORE: '线下体验店',
  B2B_DEALER: '经销商B2B',
};

export const INVENTORY_EVENT_META: Record<
  InventoryEventType,
  { label: string; tone: StatusTone }
> = {
  ORDER_RESERVE: { label: '订单/赠品预占', tone: 'info' },
  RESERVE_RELEASE: { label: '撤单/拒单释库', tone: 'success' },
  SALE_OUTBOUND: { label: '销售出库实扣', tone: 'neutral' },
  PURCHASE_IN_TRANSIT: { label: '采购发货在途', tone: 'info' },
  PURCHASE_INBOUND: { label: '采购收货入库', tone: 'success' },
  RETURN_GOOD_INBOUND: { label: '退货良品入库', tone: 'success' },
  RETURN_DEFECT_INBOUND: { label: '退货残次入库', tone: 'danger' },
  GOOD_TO_DEFECTIVE: { label: '正转次报残', tone: 'warning' },
  MANUAL_FREEZE: { label: '人工/活动冻结', tone: 'special' },
  FREEZE_RELEASE: { label: '冻结释放', tone: 'success' },
  TRANSFER_OUT: { label: '调拨出库在途', tone: 'info' },
  TRANSFER_IN: { label: '调拨入库上架', tone: 'success' },
  STOCKTAKE_ADJUST: { label: '盘点差异调整', tone: 'warning' },
};

export const STOCK_DOC_TYPE_META: Record<
  StockDocumentType,
  { label: string; tone: StatusTone }
> = {
  PURCHASE_IN: { label: '采购入库单', tone: 'success' },
  TRANSFER_OUT: { label: '调拨出库单', tone: 'info' },
  TRANSFER_IN: { label: '调拨入库单', tone: 'success' },
  GOOD_TO_DEFECTIVE: { label: '正转次调整单', tone: 'warning' },
  STOCKTAKE: { label: '盘点/实盘调整单', tone: 'info' },
  MANUAL_RESERVE: { label: '人工库存预占单', tone: 'special' },
  BATCH_DETAIN: { label: '批次质量扣留单', tone: 'danger' },
  OTHER_IN: { label: '其他入库单', tone: 'success' },
  OTHER_OUT: { label: '其他出库单', tone: 'warning' },
};

export const STOCK_DOC_STATUS_META: Record<
  StockDocument['status'],
  { label: string; tone: StatusTone }
> = {
  DRAFT: { label: '待审核', tone: 'warning' },
  APPROVED: { label: '已生效', tone: 'info' },
  COMPLETED: { label: '已过账', tone: 'success' },
  CANCELLED: { label: '已释放/取消', tone: 'neutral' },
};

export const RECONCILE_STATUS_META: Record<
  WmsStockReconcileRecord['status'],
  { label: string; tone: StatusTone }
> = {
  MATCHED: { label: '账实一致', tone: 'success' },
  DIFF_PENDING: { label: '差异待处理', tone: 'danger' },
  ADJUSTED: { label: '已调账平账', tone: 'info' },
};

export const STOCKOUT_STATUS_META: Record<
  PhysicalStockoutAlert['status'],
  { label: string; tone: StatusTone }
> = {
  ACTIVE: { label: '报缺生效中', tone: 'danger' },
  RELEASED: { label: '已人工释放', tone: 'neutral' },
  RESOLVED: { label: '已重派/解决', tone: 'success' },
};

export const MIRROR_STATUS_META: Record<
  ShopInventoryMirror['syncStatus'],
  { label: string; tone: StatusTone }
> = {
  SYNCED: { label: '已同步', tone: 'success' },
  PENDING: { label: '待推送', tone: 'info' },
  FAILED: { label: '同步失败', tone: 'danger' },
};

export const POOL_STATUS_META: Record<
  ActivityStockPool['status'],
  { label: string; tone: StatusTone }
> = {
  ACTIVE: { label: '锁定生效中', tone: 'special' },
  ENDED: { label: '活动已结束', tone: 'neutral' },
  RELEASED: { label: '余量已释放', tone: 'success' },
};

export const TRANSFER_SOURCE_META: Record<
  TransferOrder['source'],
  { label: string; tone: StatusTone }
> = {
  INTELLIGENT_DISPATCH: { label: '智能调拨排车', tone: 'special' },
  MANUAL: { label: '手工调拨', tone: 'neutral' },
  REVERSE_SLOW_MOVING: { label: '滞销反向调拨', tone: 'warning' },
};

export const TRANSFER_STATUS_META: Record<
  TransferOrder['status'],
  { label: string; tone: StatusTone }
> = {
  CREATED: { label: '待审/待出库', tone: 'warning' },
  APPROVED: { label: '已审待出库', tone: 'info' },
  OUTBOUND_IN_TRANSIT: { label: '已出库在途', tone: 'info' },
  INBOUND_COMPLETED: { label: '已入库完成', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

export const SN_STATUS_META: Record<SnStatus, { label: string; tone: StatusTone }> = {
  IN_STOCK: { label: '在库可用', tone: 'success' },
  ALLOCATED: { label: '已预占分配', tone: 'info' },
  SHIPPED: { label: '已销售出库', tone: 'neutral' },
  RETURNED_QC: { label: '退货待质检', tone: 'warning' },
  DEFECTIVE: { label: '残次品在库', tone: 'danger' },
  VOID: { label: '异常锁死(VOID)', tone: 'danger' },
};

// ==================== 共享 Dispatch + Toast 与单据抽屉辅助 ====================

export function openDocDrawer(ref: DocumentRef, activeTab?: string): void {
  useUiStore.getState().pushDrawer({
    docType: ref.docType,
    docId: ref.docId,
    docNo: ref.docNo,
    label: ref.label,
    activeTab,
  });
}

export function openDocById(
  docType: DocType,
  docId: string,
  docNo: string,
  label?: string,
): void {
  useUiStore.getState().pushDrawer({
    docType,
    docId,
    docNo,
    label: label ?? docNo,
  });
}

export function useInventoryDispatch() {
  const dispatch = useOmsStore((s) => s.dispatch);
  const pushToast = useUiStore((s) => s.pushToast);

  return useCallback(
    <T = unknown,>(action: OmsAction, successTitle?: string): ActionResult<T> => {
      const res = dispatch<T>(action);
      if (res.ok) {
        pushToast({
          tone: 'success',
          title: successTitle ?? '操作执行成功',
          description: res.message,
          actionDoc: res.primaryDoc,
        });
      } else {
        pushToast({
          tone: 'error',
          title: '操作被拦截',
          description: res.message,
        });
      }
      return res;
    },
    [dispatch, pushToast],
  );
}

/** 库存增减数值渲染（严格 tabular-nums 右对齐） */
export function DeltaBadge({ value }: { value: number }) {
  if (value === 0) {
    return <span className="font-mono text-xs tabular-nums text-slate-300">0</span>;
  }
  const positive = value > 0;
  return (
    <span
      className={cn(
        'font-mono text-xs font-semibold tabular-nums',
        positive ? 'text-emerald-600' : 'text-rose-600',
      )}
    >
      {positive ? `+${formatNumber(value)}` : formatNumber(value)}
    </span>
  );
}

// ==================== 公共弹窗：编辑全渠道 100% 分配比例 ====================

export interface ChannelRatioEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shops: Array<{ id: string; name: string; platform: string; ratioPercent: number }>;
  onSave: (ratioBpMap: Record<string, number>) => void;
}

export function ChannelRatioEditDialog({
  open,
  onOpenChange,
  shops,
  onSave,
}: ChannelRatioEditDialogProps) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      const next: Record<string, string> = {};
      for (const s of shops) {
        next[s.id] = String(Number(s.ratioPercent.toFixed(2)));
      }
      setDraft(next);
    }
  }, [open, shops]);

  const sumBP = shops.reduce((acc, s) => {
    const val = Number(draft[s.id]);
    return acc + (Number.isFinite(val) ? Math.round(val * 100) : 0);
  }, 0);

  const hasInvalid = shops.some((s) => {
    const val = Number(draft[s.id]);
    return !Number.isFinite(val) || val < 0 || val > 100;
  });

  const isValid = sumBP === 10000 && !hasInvalid;
  const diffPercent = ((sumBP - 10000) / 100).toFixed(2);

  const handleAutoBalance = () => {
    if (shops.length === 0) return;
    const next = { ...draft };
    let usedBP = 0;
    for (let i = 0; i < shops.length - 1; i += 1) {
      const num = Number(next[shops[i].id]);
      const safe = Number.isFinite(num) && num >= 0 ? Math.min(100, num) : 0;
      next[shops[i].id] = String(safe);
      usedBP += Math.round(safe * 100);
    }
    const remainder = Math.max(0, 10000 - usedBP) / 100;
    next[shops[shops.length - 1].id] = String(remainder);
    setDraft(next);
  };

  const handleConfirm = () => {
    if (!isValid) return;
    const bpMap: Record<string, number> = {};
    for (const s of shops) {
      bpMap[s.id] = Math.round(Number(draft[s.id]) * 100);
    }
    onSave(bpMap);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>编辑全渠道共享池分配比例</DialogTitle>
          <DialogDescription>
            共享池各渠道分配比例之和必须严格等于 100.00%（10000bp），保存后立即重算全部店铺可售镜像。
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div
            className={cn(
              'flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium tabular-nums',
              isValid
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-700'
                : 'border-rose-300 bg-rose-50/80 text-rose-700',
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              {isValid ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <AlertCircle className="size-3.5 text-rose-600" />
              )}
              <span>当前合计：{(sumBP / 100).toFixed(2)}%（{sumBP} bp）</span>
            </span>
            <span>
              {isValid
                ? '100% 校验通过'
                : Number(diffPercent) > 0
                  ? `超出 +${diffPercent}%`
                  : `缺少 ${diffPercent}%`}
            </span>
          </div>

          <div className="space-y-2">
            {shops.map((shop) => (
              <div
                key={shop.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-slate-900">
                    {shop.name}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="font-mono text-[11px] text-slate-400">{shop.id}</span>
                    <StatusPill tone="neutral" size="sm">
                      {PLATFORM_LABEL[shop.platform] ?? shop.platform}
                    </StatusPill>
                  </div>
                </div>
                <div className="w-28 shrink-0">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    mono
                    inputSize="sm"
                    error={!isValid}
                    value={draft[shop.id] ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, [shop.id]: e.target.value }))
                    }
                    rightSlot={<span className="text-xs text-slate-400">%</span>}
                    className="text-right tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>

          {!isValid && (
            <button
              type="button"
              onClick={handleAutoBalance}
              className="w-full rounded-lg border border-dashed border-rose-300 bg-rose-50/40 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors"
            >
              自动补齐末项店铺比例使合计严格等于 100.00%
            </button>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button variant="primary" size="sm" disabled={!isValid} onClick={handleConfirm}>
            <Check className="size-3.5" />
            保存并重算店铺镜像
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
