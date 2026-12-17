import { useCallback } from 'react';
import type { StatusTone } from '@/components/ui';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  ActionResult,
  AfterSalesStatus,
  AfterSalesType,
  DocumentRef,
  LogisticsPackage,
  OmsAction,
  OmsStoreState,
  RecallOrder,
} from '@/types';

// ==================== 售后逆向状态与类型元数据 ====================

export const AFTERSALES_TYPE_META: Record<
  AfterSalesType,
  { label: string; shortLabel: string; tone: StatusTone }
> = {
  REFUND_ONLY: { label: '仅退款', shortLabel: '仅退', tone: 'warning' },
  RETURN_REFUND: { label: '退货退款', shortLabel: '退货', tone: 'info' },
  EXCHANGE: { label: '换货', shortLabel: '换货', tone: 'special' },
  RESHIP: { label: '售后补寄', shortLabel: '补寄', tone: 'info' },
  COMPENSATE: { label: '额外直赔', shortLabel: '直赔', tone: 'danger' },
};

export const AFTERSALES_STATUS_META: Record<
  AfterSalesStatus,
  { label: string; tone: StatusTone }
> = {
  SUBMITTED: { label: '已提交待审', tone: 'info' },
  AUTO_APPROVED: { label: '系统自动通过', tone: 'info' },
  PENDING_MANUAL_AUDIT: { label: '待人工审核', tone: 'warning' },
  MANUAL_APPROVED: { label: '人工审核通过', tone: 'info' },
  AUDIT_REJECTED: { label: '审核驳回', tone: 'danger' },
  INTERCEPTING: { label: 'WMS拦截中', tone: 'warning' },
  RECALL_IN_TRANSIT: { label: '快递追回在途', tone: 'danger' },
  RECALLED_PENDING_QC: { label: '追回待质检', tone: 'warning' },
  WAITING_BUYER_RETURN: { label: '待买家寄回', tone: 'info' },
  RETURN_IN_TRANSIT: { label: '退货在途', tone: 'info' },
  PENDING_QC: { label: '待逐单质检', tone: 'warning' },
  QC_PASSED_GOOD: { label: '质检良品入正品仓', tone: 'success' },
  QC_PASSED_DEFECTIVE: { label: '质检次品待核算', tone: 'warning' },
  QC_SN_MISMATCH: { label: 'SN不符阻断退款', tone: 'danger' },
  RETURN_TO_SENDER: { label: '已原样寄回', tone: 'neutral' },
  RESHIP_FULFILLING: { label: '补寄履约中', tone: 'special' },
  EXCHANGE_ORDER_CREATED: { label: '已生换出单', tone: 'special' },
  REFUND_PROCESSING: { label: '退款结算中', tone: 'info' },
  COMPLETED: { label: '已完成', tone: 'success' },
  CLOSED: { label: '已关闭', tone: 'neutral' },
};

export const QC_GRADE_META: Record<
  'GOOD' | 'DEFECTIVE' | 'SN_MISMATCH',
  { label: string; tone: StatusTone }
> = {
  GOOD: { label: 'SN一致·良品', tone: 'success' },
  DEFECTIVE: { label: 'SN一致·外损次品', tone: 'warning' },
  SN_MISMATCH: { label: 'SN不匹配·疑似调包', tone: 'danger' },
};

export const RECALL_STATUS_META: Record<
  RecallOrder['status'],
  { label: string; tone: StatusTone }
> = {
  INTERCEPTING: { label: 'WMS拦截中', tone: 'warning' },
  INTERCEPT_SUCCESS: { label: 'WMS截停成功', tone: 'success' },
  RECALL_IN_TRANSIT: { label: '已出库转快递追回', tone: 'danger' },
  RECALLED_AT_WAREHOUSE: { label: '已截回中心仓待检', tone: 'warning' },
  QC_RESTOCKED: { label: '追回入库完成', tone: 'success' },
  FAILED_SIGNED: { label: '追回失败已签收', tone: 'danger' },
};

export const RECALL_INITIATOR_LABELS: Record<RecallOrder['initiator'], string> = {
  BUYER_REFUND: '买家仅退款触发',
  OMS_OPERATOR: 'OMS运营人工发起',
  SYSTEM_AUTO: '系统风控自动拦截',
};

export const PACKAGE_STATUS_META: Record<
  LogisticsPackage['status'],
  { label: string; tone: StatusTone }
> = {
  PICKED_UP: { label: '已揽收', tone: 'info' },
  IN_TRANSIT: { label: '干线运输中', tone: 'info' },
  OUT_FOR_DELIVERY: { label: '派送中', tone: 'special' },
  SIGNED: { label: '已签收', tone: 'success' },
  EXCEPTION: { label: '物流异常件', tone: 'danger' },
  RECALL_RETURNING: { label: '拦截退回中', tone: 'warning' },
  RECALLED: { label: '已截回入库', tone: 'neutral' },
};

// ==================== 统一动作分发与提示 Hook ====================

export function useReverseDispatch() {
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
            title: options?.successTitle ?? '业务操作已执行',
            description: res.message,
            actionLabel: res.primaryDoc ? '查看单据' : undefined,
            actionDoc: res.primaryDoc,
          });
        } else {
          pushToast({
            tone: 'error',
            title: options?.errorTitle ?? '操作被引擎守卫拦截',
            description: res.message,
            durationMs: 6000,
          });
        }
      }
      return res;
    },
    [dispatch, pushToast],
  );

  return { runAction, pushToast };
}

/**
 * 安全写入非状态机辅助字段（如刷新物流仿真轨迹、处理问题件标注、改退货收货仓）
 * 严禁修改库存六口径与核心状态机流转，仅用于展示与运营辅助留痕
 */
export function commitReverseMetadataPatch(
  mutator: (draft: OmsStoreState) => {
    ok: boolean;
    message: string;
    auditSummary?: string;
    refDoc?: DocumentRef;
  },
  operator = '逆向售后专员',
): { ok: boolean; message: string } {
  const store = useOmsStore.getState();
  const snapshot = structuredClone(extractOmsState(store));
  const outcome = mutator(snapshot);
  if (!outcome.ok) {
    return { ok: false, message: outcome.message };
  }
  if (outcome.auditSummary) {
    snapshot.ops.auditLogs.unshift({
      id: `aud-rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      module: 'orders',
      action: 'REVERSE_METADATA_UPDATE',
      operator,
      refDoc: outcome.refDoc,
      summary: outcome.auditSummary,
      createdAt: new Date().toISOString(),
    });
  }
  const res = store.importSnapshotJson(JSON.stringify({ data: snapshot }));
  if (!res.ok) {
    return { ok: false, message: res.message };
  }
  return { ok: true, message: outcome.message };
}
