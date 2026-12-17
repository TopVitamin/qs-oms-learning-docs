import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cloneElement,
  Component,
  isValidElement,
  Suspense,
  type ErrorInfo,
  type ReactElement,
  type ReactNode,
} from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui';
import App from '@/App';
import { NAV_CENTERS, NAV_ITEMS } from '@/data/navigation';
import { SimulatorTimerRegistry } from '@/engine';
import { ALL_CENTER_ROUTES, OmsRouterView } from '@/pages/router';
import { useOmsStore } from '@/store/useOmsStore';
import { useUiStore } from '@/store/useUiStore';

// Recharts ResponsiveContainer 在 jsdom 中默认尺寸为 0/-1，注入确定宽高以确保真实图表组件可无警告渲染
vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('recharts')>();
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
      width,
      height,
    }: {
      children?: ReactNode;
      width?: number | string;
      height?: number | string;
    }) => {
      const resolvedWidth = typeof width === 'number' && width > 0 ? width : 800;
      const resolvedHeight = typeof height === 'number' && height > 0 ? height : 300;
      const sizedChild = isValidElement(children)
        ? cloneElement(children as ReactElement<{ width?: number; height?: number }>, {
            width: resolvedWidth,
            height: resolvedHeight,
          })
        : children;
      return (
        <div
          data-testid="mock-responsive-container"
          style={{ width: resolvedWidth, height: resolvedHeight }}
        >
          {sizedChild}
        </div>
      );
    },
  };
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SRC_ROOT = path.join(PROJECT_ROOT, 'src');

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, acc);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      acc.push(fullPath);
    }
  }
  return acc;
}

interface BoundaryProps {
  onError: (error: Error, info: ErrorInfo) => void;
  children: ReactNode;
}

interface BoundaryState {
  error: Error | null;
}

class SmokeErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError(error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div data-testid="smoke-error-boundary">
          RENDER_ERROR: {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

const PLACEHOLDER_FORBIDDEN_RE = /占位|PhasePlaceholder|Coming Soon|敬请期待|建设中/i;

describe('79路由全量导航一致性、静态红线与真实页面冒烟测试', () => {
  beforeAll(() => {
    // 跳过首次欢迎弹窗，保持渲染环境纯净
    useUiStore.setState({ welcomeDismissed: true });
    useOmsStore.getState().resetAll();
  });

  afterEach(() => {
    cleanup();
    SimulatorTimerRegistry.clearAll();
  });

  describe('1. NAV_ITEMS 与 ALL_CENTER_ROUTES 1:1 双向完备性', () => {
    it('NAV_ITEMS 与 ALL_CENTER_ROUTES 精确包含 79 条路径，零死链、零孤儿、零重复', () => {
      expect(NAV_ITEMS).toHaveLength(79);
      expect(ALL_CENTER_ROUTES).toHaveLength(79);

      // 校验导航编号 1..79 连续无重复
      const navIds = NAV_ITEMS.map((item) => item.id);
      expect(new Set(navIds).size).toBe(79);
      expect(navIds[0]).toBe(1);
      expect(navIds[navIds.length - 1]).toBe(79);

      // 校验 13 个一级中心全覆盖且页面总数 === 79
      expect(NAV_CENTERS).toHaveLength(13);
      const centerPageTotal = NAV_CENTERS.reduce((sum, center) => {
        const count = NAV_ITEMS.filter((item) => item.centerKey === center.key).length;
        expect(count, `中心 ${center.title}(${center.key}) 至少包含 1 个页面`).toBeGreaterThan(0);
        return sum + count;
      }, 0);
      expect(centerPageTotal).toBe(79);

      const navPaths = NAV_ITEMS.map((item) => item.path);
      const routePaths = ALL_CENTER_ROUTES.map((route) => route.path ?? '');

      // 零空路径、零重复路径
      expect(routePaths.every((p) => p.startsWith('/'))).toBe(true);
      expect(new Set(navPaths).size).toBe(79);
      expect(new Set(routePaths).size).toBe(79);

      const navPathSet = new Set(navPaths);
      const routePathSet = new Set(routePaths);

      // 零死链：NAV_ITEMS 中每条路径必须在 ALL_CENTER_ROUTES 注册
      const deadLinks = navPaths.filter((p) => !routePathSet.has(p));
      expect(deadLinks, `发现死链路由: ${deadLinks.join(', ')}`).toEqual([]);

      // 零孤儿路由：ALL_CENTER_ROUTES 中每条路径必须在 NAV_ITEMS 登记
      const orphanRoutes = routePaths.filter((p) => !navPathSet.has(p));
      expect(orphanRoutes, `发现孤儿路由: ${orphanRoutes.join(', ')}`).toEqual([]);
    });
  });

  describe('2. 全局静态门禁：零占位组件残留 & SelectItem 空值扫描为 0', () => {
    it('已彻底删除 PhasePlaceholderPage 且全仓 0 引用', () => {
      const placeholderPath = path.join(SRC_ROOT, 'pages', 'PhasePlaceholderPage.tsx');
      expect(fs.existsSync(placeholderPath)).toBe(false);

      const files = collectSourceFiles(SRC_ROOT);
      const hits: string[] = [];
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes('PhasePlaceholderPage')) {
          hits.push(path.relative(PROJECT_ROOT, file));
        }
      }
      expect(hits, `检测到残留 PhasePlaceholderPage 引用: ${hits.join(', ')}`).toEqual([]);
    });

    it('全仓 Radix <SelectItem> 空字符串 value 静态扫描严格为 0', () => {
      const files = collectSourceFiles(SRC_ROOT);
      const emptyValueHits: string[] = [];
      const selectItemTagRe = /<SelectItem\b[\s\S]*?>/g;
      const emptyValueAttrRe = /\bvalue\s*=\s*(?:""|''|\{\s*(?:""|''|``)\s*\})/;

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        let match: RegExpExecArray | null;
        selectItemTagRe.lastIndex = 0;
        while ((match = selectItemTagRe.exec(content)) !== null) {
          if (emptyValueAttrRe.test(match[0])) {
            const lineNo = content.slice(0, match.index).split(/\r?\n/).length;
            emptyValueHits.push(`${path.relative(PROJECT_ROOT, file)}:${lineNo}`);
          }
        }
      }

      expect(
        emptyValueHits,
        `检测到空值 SelectItem（Radix Select 运行时将抛出异常）: ${emptyValueHits.join(', ')}`,
      ).toEqual([]);
    });

    it('整壳 <App /> 打开带策略徽标的订单抽屉（SO-20261216-0016）具备 TooltipProvider 不崩溃', async () => {
      const targetOrder = useOmsStore
        .getState()
        .orders.salesOrders.find((o) => o.orderNo === 'SO-20261216-0016');
      expect(targetOrder).toBeDefined();

      const caughtErrors: Error[] = [];
      useUiStore.setState({ welcomeDismissed: true, drawerStack: [] });

      const { container } = render(
        <SmokeErrorBoundary
          onError={(err) => {
            caughtErrors.push(err);
          }}
        >
          <MemoryRouter initialEntries={['/dashboard']}>
            <App />
          </MemoryRouter>
        </SmokeErrorBoundary>,
      );

      act(() => {
        useUiStore.getState().pushDrawer({
          docType: 'SALES_ORDER',
          docId: targetOrder!.id,
          docNo: targetOrder!.orderNo,
          label: '销售订单',
        });
      });

      await waitFor(
        () => {
          const bodyText = document.body.textContent ?? '';
          expect(bodyText).toContain('SO-20261216-0016');
          expect(bodyText).toContain('商品与货品明细');
          expect(bodyText).toContain('优惠与费用信息');
        },
        { timeout: 8000 },
      );

      expect(caughtErrors.map((e) => e.message)).toEqual([]);
      expect(container.querySelector('[data-testid="smoke-error-boundary"]')).toBeNull();
      act(() => {
        useUiStore.setState({ drawerStack: [] });
      });
    });
  });

  describe('3. 全部 79 个业务路由真实渲染防崩冒烟', () => {
    const routeCases = NAV_ITEMS.map(
      (item) => [item.id, item.path, item.title] as const,
    );

    it.each(routeCases)(
      '#%i %s (%s) 真实渲染零崩溃、零白屏且呈现有效主标题',
      async (_id, routePath, expectedTitle) => {
        const caughtErrors: Error[] = [];
        const onWindowError = (event: ErrorEvent) => {
          caughtErrors.push(event.error instanceof Error ? event.error : new Error(event.message));
        };
        window.addEventListener('error', onWindowError);

        try {
          const { container } = render(
            <SmokeErrorBoundary
              onError={(err) => {
                caughtErrors.push(err);
              }}
            >
              <MemoryRouter initialEntries={[routePath]}>
                <TooltipProvider delayDuration={0}>
                  <Suspense fallback={<div data-testid="outer-suspense">LOADING</div>}>
                    <OmsRouterView />
                  </Suspense>
                </TooltipProvider>
              </MemoryRouter>
            </SmokeErrorBoundary>,
          );

          await waitFor(
            () => {
              expect(container.querySelector('[data-testid="outer-suspense"]')).toBeNull();
              expect(container.textContent ?? '').not.toContain('正在加载业务工作台模块...');
              const heading = container.querySelector('h1, h2');
              expect(heading, `页面 ${routePath} (${expectedTitle}) 未渲染主标题`).not.toBeNull();
            },
            { timeout: 10000 },
          );

          // 1. 零未捕获异常、未进入 ErrorBoundary
          expect(
            caughtErrors.map((e) => e.message),
            `页面 ${routePath} 抛出渲染异常`,
          ).toEqual([]);
          expect(container.querySelector('[data-testid="smoke-error-boundary"]')).toBeNull();

          // 2. 未误落 404 兜底页，且零白屏
          const fullText = (container.textContent ?? '').replace(/\s+/g, ' ').trim();
          expect(fullText).not.toContain('未找到对应业务页面 (404)');
          expect(fullText.length, `页面 ${routePath} 内容疑似白屏`).toBeGreaterThan(20);

          // 3. 明确存在 h1 主标题，且主标题与正文均无占位文案
          const h1 = container.querySelector('h1');
          const headingText = (h1?.textContent ?? container.querySelector('h2')?.textContent ?? '').trim();
          expect(h1, `页面 ${routePath} (${expectedTitle}) 缺少 <h1> 主标题`).not.toBeNull();
          expect(headingText.length, `页面 ${routePath} 主标题为空`).toBeGreaterThan(0);
          expect(
            PLACEHOLDER_FORBIDDEN_RE.test(headingText),
            `页面 ${routePath} 主标题含占位文案: ${headingText}`,
          ).toBe(false);
          expect(
            PLACEHOLDER_FORBIDDEN_RE.test(fullText),
            `页面 ${routePath} 正文含占位文案`,
          ).toBe(false);
        } finally {
          window.removeEventListener('error', onWindowError);
        }
      },
      15000,
    );
  });
});
