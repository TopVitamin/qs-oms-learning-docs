import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/cn';
import { inferDocTypeFromNo } from '@/hooks/useDocDrawerSync';
import { useUiStore } from '@/store/useUiStore';
import type { DocType, DocumentRef } from '@/types';

export interface DocLinkProps {
  docNo: string;
  docType?: DocType;
  docId?: string;
  label?: string;
  activeTab?: string;
  docRef?: DocumentRef;
  onOpen?: (ref: DocumentRef) => void;
  showCopy?: boolean;
  stopPropagation?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}

export function DocLink({
  docNo,
  docType,
  docId,
  label,
  activeTab,
  docRef,
  onOpen,
  showCopy = true,
  stopPropagation = true,
  size = 'sm',
  className,
}: DocLinkProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const resolvedDocNo = docRef?.docNo ?? docNo;
  const resolvedDocType = docRef?.docType ?? docType ?? inferDocTypeFromNo(resolvedDocNo);
  const resolvedDocId = docRef?.docId ?? docId ?? resolvedDocNo;
  const resolvedLabel = docRef?.label ?? label ?? resolvedDocNo;

  const handleOpen = (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) e.stopPropagation();
    const refPayload: DocumentRef = {
      docType: resolvedDocType,
      docId: resolvedDocId,
      docNo: resolvedDocNo,
      label: resolvedLabel,
      statusText: docRef?.statusText,
    };
    if (onOpen) {
      onOpen(refPayload);
      return;
    }
    useUiStore.getState().pushDrawer({
      docType: refPayload.docType,
      docId: refPayload.docId,
      docNo: refPayload.docNo,
      label: refPayload.label,
      activeTab,
    });
  };

  const handleCopy = async (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) e.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(resolvedDocNo);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1400);
    } catch {
      // 忽略无剪贴板权限时的错误
    }
  };

  return (
    <span
      className={cn(
        'group/doc inline-flex items-center gap-1 whitespace-nowrap',
        className,
      )}
    >
      <button
        type="button"
        onClick={handleOpen}
        title={`点击查看单据详情 ${resolvedDocNo}`}
        className={cn(
          'tabular-nums whitespace-nowrap font-medium text-[#1664FF] hover:text-[#0E52DB] hover:underline underline-offset-2 text-left transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1664FF]/50 rounded-lg',
          size === 'xs' ? 'text-xs leading-4' : 'text-[12.5px] leading-[18px]',
        )}
      >
        {resolvedDocNo}
      </button>
      {showCopy && (
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`复制单号 ${resolvedDocNo}`}
          title={copied ? '已复制' : '复制单号'}
          className={cn(
            'inline-flex size-4 shrink-0 items-center justify-center rounded transition-opacity',
            copied
              ? 'opacity-100 text-[#00B42A]'
              : 'opacity-0 text-[#86909C] hover:bg-[#EBF3FF] hover:text-[#1664FF] group-hover/doc:opacity-100 focus-visible:opacity-100',
          )}
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-2.5" />}
        </button>
      )}
    </span>
  );
}
