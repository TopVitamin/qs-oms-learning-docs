import { useEffect } from 'react';
import { useUiStore } from '@/store/useUiStore';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

/**
 * 全局键盘快捷键 Hook：
 * - Cmd/Ctrl + K：切换全局 CommandPalette 搜索弹窗（在输入框内同样可用，符合现代 SaaS 习惯）
 * - Escape：优先关闭 CommandPalette / AI抽屉 / 模拟器，其次逐级退出 DetailDrawer 栈
 *   （当焦点位于可编辑输入框且没有打开的全局弹层时不误拦截）
 */
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const key = event.key.toLowerCase();

      if ((event.metaKey || event.ctrlKey) && key === 'k') {
        event.preventDefault();
        const ui = useUiStore.getState();
        ui.setCommandPaletteOpen(!ui.commandPaletteOpen);
        return;
      }

      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        const ui = useUiStore.getState();
        if (ui.commandPaletteOpen) {
          event.preventDefault();
          ui.setCommandPaletteOpen(false);
          return;
        }
        if (ui.simulatorOpen) {
          event.preventDefault();
          ui.setSimulatorOpen(false);
          return;
        }
        if (ui.aiDrawerOpen) {
          event.preventDefault();
          ui.setAiDrawerOpen(false);
          return;
        }
        if (ui.drawerStack.length > 0 && !isEditableElement(event.target)) {
          event.preventDefault();
          ui.popDrawer();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
