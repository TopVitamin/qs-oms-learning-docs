import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useUiStore } from '@/store/useUiStore';
import type { DocType } from '@/types';

const DOC_PREFIX_TO_TYPE: Array<[RegExp, DocType]> = [
  [/^SO-/i, 'SALES_ORDER'],
  [/^FO-/i, 'FULFILLMENT'],
  [/^AS-/i, 'AFTER_SALES'],
  [/^RMA-/i, 'RETURN_QC'],
  [/^RC-/i, 'RECALL'],
  [/^TR-/i, 'TRANSFER_ORDER'],
  [/^PO-/i, 'PURCHASE_ORDER'],
  [/^(AR|AP)-/i, 'RECEIVABLE_BILL'],
  [/^ST-/i, 'STATEMENT_BILL'],
  [/^REC-/i, 'RECONCILIATION'],
  [/^INV-/i, 'EINVOICE'],
  [/^SN-/i, 'SN_ITEM'],
  [/^(VD|AL)-/i, 'ALLOCATION_PLAN'],
  [/^STR-/i, 'STRATEGY_RULE'],
  [/^RAW-/i, 'RAW_ORDER'],
  [/^(STK|DK|ADJ|RES|PR)-/i, 'STOCK_DOC'],
  [/^(SF|JDL|JD|ZTO|YTO|DD)\d/i, 'PACKAGE'],
];

const VALID_DOC_TYPES = new Set<DocType>([
  'RAW_ORDER',
  'SALES_ORDER',
  'FULFILLMENT',
  'PACKAGE',
  'AFTER_SALES',
  'RETURN_QC',
  'RECALL',
  'STOCK_DOC',
  'TRANSFER_ORDER',
  'PURCHASE_ORDER',
  'RECEIVABLE_BILL',
  'STATEMENT_BILL',
  'RECONCILIATION',
  'EINVOICE',
  'SN_ITEM',
  'ALLOCATION_PLAN',
  'STRATEGY_RULE',
]);

function normalizeDocTypeParam(raw: string | null): DocType | undefined {
  if (!raw) return undefined;
  return VALID_DOC_TYPES.has(raw as DocType) ? (raw as DocType) : undefined;
}

function normalizeTabParam(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{1,32}$/.test(trimmed) ? trimmed : undefined;
}

/**
 * 按标准连字符单号前缀推断 DocType（权威裁定5）
 */
export function inferDocTypeFromNo(docNo: string): DocType {
  const trimmed = docNo.trim();
  for (const [regex, docType] of DOC_PREFIX_TO_TYPE) {
    if (regex.test(trimmed)) return docType;
  }
  return 'SALES_ORDER';
}

export interface UseDocDrawerSyncOptions {
  /** 可选自定义解析器（例如由调用方从主 Store 将 docNo 解析为精确 docId 与 docType） */
  resolveDoc?: (
    docNo: string,
    explicitType?: DocType,
  ) => { docType: DocType; docId: string; docNo: string; label?: string } | null;
}

/**
 * URL 查询参数 (?doc=&docType=&tab=) 与 useUiStore.drawerStack 的单次消费稳态同步 Hook
 * 消费完毕后主动清除 URL 中的 doc/docType/tab 参数，避免关闭抽屉后重复弹出
 */
export function useDocDrawerSync(options?: UseDocDrawerSyncOptions): void {
  const [searchParams, setSearchParams] = useSearchParams();
  const pushDrawer = useUiStore((s) => s.pushDrawer);
  const lastConsumedKeyRef = useRef<string | null>(null);

  const docParam = searchParams.get('doc');
  const docTypeParam = normalizeDocTypeParam(searchParams.get('docType'));
  const tabParam = normalizeTabParam(searchParams.get('tab'));

  useEffect(() => {
    if (!docParam) {
      lastConsumedKeyRef.current = null;
      return;
    }

    const consumeKey = `${docParam}|${docTypeParam ?? ''}|${tabParam ?? ''}`;
    if (lastConsumedKeyRef.current === consumeKey) return;
    lastConsumedKeyRef.current = consumeKey;

    const resolved = options?.resolveDoc?.(docParam, docTypeParam);
    const entry = resolved ?? {
      docType: docTypeParam ?? inferDocTypeFromNo(docParam),
      docId: docParam,
      docNo: docParam,
    };

    pushDrawer({
      ...entry,
      activeTab: tabParam,
    });

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('doc');
    nextParams.delete('docType');
    nextParams.delete('tab');
    setSearchParams(nextParams, { replace: true });
  }, [docParam, docTypeParam, tabParam, options, pushDrawer, searchParams, setSearchParams]);
}
