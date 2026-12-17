import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import { clearAllSandboxStorage } from '@/lib/storage';
import './styles/tokens.css';
import './styles/globals.css';
import App from './App';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class GlobalErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '发生了未知的界面渲染异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[OMS GlobalErrorBoundary]', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetSandboxAndReload = () => {
    clearAllSandboxStorage();
    window.location.hash = '#/dashboard';
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-slate-900">
              页面渲染遇到异常
            </h1>
            <p className="text-xs leading-5 text-slate-500">
              强盛科技全渠道OMS中台捕获到未预期的运行时错误。您可以尝试刷新页面，或清除本地演示缓存恢复初始种子态。
            </p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 font-mono text-xs text-rose-700 break-all">
            {this.state.errorMessage}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={this.handleResetSandboxAndReload}
              className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              清空沙箱缓存并重置
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-8 items-center rounded-md bg-[#1664FF] px-3 text-xs font-medium text-white hover:bg-[#0E52DB]"
            >
              重新加载页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('未找到挂载容器 #root');
}

createRoot(rootElement).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </GlobalErrorBoundary>
  </StrictMode>,
);
