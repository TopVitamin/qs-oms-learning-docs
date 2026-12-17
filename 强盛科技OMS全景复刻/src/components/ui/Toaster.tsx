import { ArrowUpRight } from 'lucide-react';
import { useUiStore } from '@/store/useUiStore';
import type { DocumentRef } from '@/types';
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastToneIcon,
  ToastViewport,
} from './Toast';

export interface ToasterProps {
  /** 可选拦截「查看单据」内联按钮；默认直接压入 useUiStore.drawerStack */
  onActionDoc?: (doc: DocumentRef) => void;
}

export function Toaster({ onActionDoc }: ToasterProps) {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const pushDrawer = useUiStore((s) => s.pushDrawer);

  const handleOpenDoc = (toastId: string, doc: DocumentRef) => {
    if (onActionDoc) {
      onActionDoc(doc);
    } else {
      pushDrawer({
        docType: doc.docType,
        docId: doc.docId,
        docNo: doc.docNo,
        label: doc.label,
      });
    }
    dismissToast(toastId);
  };

  return (
    <ToastProvider swipeDirection="right" duration={4500}>
      {toasts.map((item) => (
        <Toast
          key={item.id}
          tone={item.tone}
          duration={item.durationMs ?? 4500}
          open
          onOpenChange={(open) => {
            if (!open) dismissToast(item.id);
          }}
        >
          <ToastToneIcon tone={item.tone} />
          <div className="min-w-0 flex-1">
            <ToastTitle>{item.title}</ToastTitle>
            {item.description && (
              <ToastDescription>{item.description}</ToastDescription>
            )}
            {item.actionDoc && (
              <ToastAction
                altText={item.actionLabel ?? '查看单据'}
                onClick={() => handleOpenDoc(item.id, item.actionDoc!)}
              >
                <span>{item.actionLabel ?? '查看单据'}</span>
                <ArrowUpRight className="ml-1 size-3" />
              </ToastAction>
            )}
          </div>
          <ToastClose />
        </Toast>
      ))}
      <ToastViewport />
    </ToastProvider>
  );
}
