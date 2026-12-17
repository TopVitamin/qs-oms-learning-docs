/**
 * 策略中心共享 Hook：封装 RuleBuilder 全量 Store dispatch 回调、实时 Dry-Run 与单据联查抽屉
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { dryRunCategoryRules } from '@/engine/strategyEngine';
import { extractOmsState, useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';
import type {
  AnyStrategyAction,
  NewStrategyRuleDraft,
  RuleDryRunResult,
  StrategyCategory,
  StrategyRule,
} from '@/components/oms';
import type { ActionResult, DocumentRef, OmsAction } from '@/types';
import { buildStrategyCategoryBundle } from './strategySchemas';

export function useStrategyCenterContext() {
  const store = useOmsStore();
  const pushToast = useUiStore((s) => s.pushToast);
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const setSimulatorOpen = useUiStore((s) => s.setSimulatorOpen);
  const [searchParams] = useSearchParams();

  const omsState = useMemo(() => extractOmsState(store), [store]);

  const highlightRuleId =
    searchParams.get('ruleId') ?? searchParams.get('rule') ?? undefined;

  const shopOptions = useMemo(
    () =>
      omsState.master.shops.map((s) => ({
        value: s.id,
        label: s.name,
      })),
    [omsState.master.shops],
  );

  const dispatchWithToast = useCallback(
    (action: OmsAction, successTitle?: string): ActionResult => {
      const res = store.dispatch(action);
      pushToast({
        tone: res.ok ? 'success' : 'error',
        title: res.ok ? successTitle ?? '策略已更新并热生效' : '操作执行受阻',
        description: res.message,
        actionDoc: res.primaryDoc,
        actionLabel: res.primaryDoc ? '联查单据' : undefined,
      });
      return res;
    },
    [store, pushToast],
  );

  const openDoc = useCallback(
    (doc: DocumentRef) => {
      pushDrawer({
        docType: doc.docType,
        docId: doc.docId,
        docNo: doc.docNo,
        label: doc.label,
      });
    },
    [pushDrawer],
  );

  const openOrderDrawer = useCallback(
    (orderId: string, orderNo: string) => {
      pushDrawer({
        docType: 'SALES_ORDER',
        docId: orderId,
        docNo: orderNo,
        label: '销售订单详情',
      });
    },
    [pushDrawer],
  );

  const getCategoryBuilderProps = useCallback(
    (category: StrategyCategory) => {
      const bundle = buildStrategyCategoryBundle(category, omsState);
      const rules = omsState.strategies
        .filter((r) => r.category === category)
        .sort((a, b) => a.priority - b.priority);

      return {
        category,
        rules,
        fieldSchemas: bundle.fieldSchemas,
        actionSchemas: bundle.actionSchemas,
        samplePresets: bundle.samplePresets,
        defaultAction: bundle.defaultAction,
        shopOptions,
        highlightRuleId,
        onToggleRule: (ruleId: string, enabled: boolean) => {
          dispatchWithToast(
            { type: 'STRATEGY_TOGGLE', ruleId, enabled },
            enabled ? '规则已启用并热生效' : '规则已停用',
          );
        },
        onMovePriority: (ruleId: string, direction: 'up' | 'down') => {
          dispatchWithToast(
            { type: 'STRATEGY_MOVE_PRIORITY', ruleId, direction },
            direction === 'up' ? '优先级已上移' : '优先级已下移',
          );
        },
        onSaveRule: (rule: StrategyRule<AnyStrategyAction>) => {
          dispatchWithToast(
            { type: 'STRATEGY_SAVE_RULE', rule },
            '策略规则已保存并热生效',
          );
        },
        onCreateRule: (draft: NewStrategyRuleDraft<AnyStrategyAction>) => {
          dispatchWithToast(
            { type: 'STRATEGY_CREATE_RULE', draft },
            '已创建新策略规则',
          );
        },
        onDeleteRule: (ruleId: string) => {
          dispatchWithToast(
            { type: 'STRATEGY_DELETE_RULE', ruleId },
            '已删除策略规则',
          );
        },
        onDryRun: (
          sampleInput: Record<string, unknown>,
          snapshot: StrategyRule<AnyStrategyAction>[],
        ): RuleDryRunResult =>
          dryRunCategoryRules(category, sampleInput, snapshot, omsState),
      };
    },
    [omsState, shopOptions, highlightRuleId, dispatchWithToast],
  );

  return {
    omsState,
    shopOptions,
    highlightRuleId,
    dispatchWithToast,
    openDoc,
    openOrderDrawer,
    openSimulator: () => setSimulatorOpen(true),
    getCategoryBuilderProps,
  };
}
