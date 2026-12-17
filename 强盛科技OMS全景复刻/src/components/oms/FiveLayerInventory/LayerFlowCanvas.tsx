import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Check,
  Layers,
  Pencil,
  RefreshCw,
  ScanBarcode,
  Sliders,
  Store,
  Warehouse,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatNumber, formatShortDateTime } from '@/lib/format';
import type { StatusTone } from '@/types';
import {
  Button,
  Input,
  SimpleTooltip,
  StatusPill,
} from '@/components/ui';
import {
  LOGICAL_WAREHOUSE_TYPE_META,
  type ChannelRatioNode,
  type L0DrilldownTarget,
  type LogicalWarehouseNode,
  type PhysicalWarehouseNode,
  type SelectedTopologyNode,
  type ShopMirrorNode,
  type ShopMirrorSyncStatus,
} from './types';

export interface LayerFlowCanvasProps {
  selectedSku: string;
  physicalWarehouses: PhysicalWarehouseNode[];
  logicalWarehouses: LogicalWarehouseNode[];
  channelRatios: ChannelRatioNode[];
  shopMirrors: ShopMirrorNode[];
  selectedNode: SelectedTopologyNode | null;
  onSelectNode: (node: SelectedTopologyNode | null) => void;
  onUpdateChannelRatios?: (
    logicalWarehouseId: string,
    ratios: Record<string, number>,
  ) => void;
  onRecalcAllMirrors?: () => void;
  onSyncShopMirror?: (shopMirrorId: string) => void;
  onInspectL0Detail?: (target: L0DrilldownTarget) => void;
  className?: string;
}

interface EdgePath {
  id: string;
  fromKey: string;
  toKey: string;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  highlighted: boolean;
  dimmed: boolean;
}

const SYNC_STATUS_META: Record<
  ShopMirrorSyncStatus,
  { label: string; tone: StatusTone }
> = {
  SYNCED: { label: '已同步', tone: 'success' },
  PENDING: { label: '待推送', tone: 'info' },
  WARNING: { label: '水位预警', tone: 'warning' },
  FAILED: { label: '同步失败', tone: 'danger' },
};

export function LayerFlowCanvas({
  selectedSku,
  physicalWarehouses,
  logicalWarehouses,
  channelRatios,
  shopMirrors,
  selectedNode,
  onSelectNode,
  onUpdateChannelRatios,
  onRecalcAllMirrors,
  onSyncShopMirror,
  onInspectL0Detail,
  className,
}: LayerFlowCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const [edges, setEdges] = useState<EdgePath[]>([]);
  const [svgSize, setSvgSize] = useState({ width: 0, height: 0 });

  // 渠道比例编辑态（按 logicalWarehouseId 锁定当前编辑组）
  const [editingLogicalId, setEditingLogicalId] = useState<string | null>(null);
  const [draftRatios, setDraftRatios] = useState<Record<string, string>>({});
  const [syncingMirrorId, setSyncingMirrorId] = useState<string | null>(null);

  const registerNodeRef = useCallback((key: string) => {
    return (el: HTMLElement | null) => {
      if (el) {
        nodeElementsRef.current.set(key, el);
      } else {
        nodeElementsRef.current.delete(key);
      }
    };
  }, []);

  // 构建四层拓扑连接关系，用于点击任一节点时高亮完整上下游链路
  const connectedKeys = useMemo(() => {
    if (!selectedNode) return null;

    const l2ById = new Map(logicalWarehouses.map((n) => [n.id, n]));
    const l3ById = new Map(channelRatios.map((n) => [n.id, n]));
    const l4ById = new Map(shopMirrors.map((n) => [n.id, n]));

    const keys = new Set<string>();
    const l1Ids = new Set<string>();
    const l2Ids = new Set<string>();
    const l3Ids = new Set<string>();
    const l4Ids = new Set<string>();

    if (selectedNode.layer === 'L1') {
      l1Ids.add(selectedNode.id);
      for (const l2 of logicalWarehouses) {
        if (l2.physicalWarehouseId === selectedNode.id) l2Ids.add(l2.id);
      }
      for (const l3 of channelRatios) {
        if (l2Ids.has(l3.logicalWarehouseId)) l3Ids.add(l3.id);
      }
      for (const l4 of shopMirrors) {
        if (l3Ids.has(l4.channelNodeId)) l4Ids.add(l4.id);
      }
    } else if (selectedNode.layer === 'L2') {
      const l2 = l2ById.get(selectedNode.id);
      if (l2) {
        l2Ids.add(l2.id);
        l1Ids.add(l2.physicalWarehouseId);
        for (const l3 of channelRatios) {
          if (l3.logicalWarehouseId === l2.id) l3Ids.add(l3.id);
        }
        for (const l4 of shopMirrors) {
          if (l3Ids.has(l4.channelNodeId)) l4Ids.add(l4.id);
        }
      }
    } else if (selectedNode.layer === 'L3') {
      const l3 = l3ById.get(selectedNode.id);
      if (l3) {
        l3Ids.add(l3.id);
        l2Ids.add(l3.logicalWarehouseId);
        const l2 = l2ById.get(l3.logicalWarehouseId);
        if (l2) l1Ids.add(l2.physicalWarehouseId);
        for (const l4 of shopMirrors) {
          if (l4.channelNodeId === l3.id) l4Ids.add(l4.id);
        }
      }
    } else if (selectedNode.layer === 'L4') {
      const l4 = l4ById.get(selectedNode.id);
      if (l4) {
        l4Ids.add(l4.id);
        l3Ids.add(l4.channelNodeId);
        const l3 = l3ById.get(l4.channelNodeId);
        if (l3) {
          l2Ids.add(l3.logicalWarehouseId);
          const l2 = l2ById.get(l3.logicalWarehouseId);
          if (l2) l1Ids.add(l2.physicalWarehouseId);
        }
      }
    }

    for (const id of l1Ids) keys.add(`L1:${id}`);
    for (const id of l2Ids) keys.add(`L2:${id}`);
    for (const id of l3Ids) keys.add(`L3:${id}`);
    for (const id of l4Ids) keys.add(`L4:${id}`);

    return keys;
  }, [selectedNode, logicalWarehouses, channelRatios, shopMirrors]);

  // 汇总全部拓扑边
  const rawConnections = useMemo(() => {
    const list: Array<{ id: string; fromKey: string; toKey: string }> = [];
    for (const l2 of logicalWarehouses) {
      list.push({
        id: `L1:${l2.physicalWarehouseId}->L2:${l2.id}`,
        fromKey: `L1:${l2.physicalWarehouseId}`,
        toKey: `L2:${l2.id}`,
      });
    }
    for (const l3 of channelRatios) {
      list.push({
        id: `L2:${l3.logicalWarehouseId}->L3:${l3.id}`,
        fromKey: `L2:${l3.logicalWarehouseId}`,
        toKey: `L3:${l3.id}`,
      });
    }
    for (const l4 of shopMirrors) {
      list.push({
        id: `L3:${l4.channelNodeId}->L4:${l4.id}`,
        fromKey: `L3:${l4.channelNodeId}`,
        toKey: `L4:${l4.id}`,
      });
    }
    return list;
  }, [logicalWarehouses, channelRatios, shopMirrors]);

  // 动态测量节点 DOM 坐标，计算 SVG 三次贝塞尔曲线
  const recomputeEdges = useCallback(() => {
    const container = canvasRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const width = container.scrollWidth;
    const height = container.scrollHeight;
    setSvgSize({ width, height });

    const nextEdges: EdgePath[] = [];
    for (const conn of rawConnections) {
      const fromEl = nodeElementsRef.current.get(conn.fromKey);
      const toEl = nodeElementsRef.current.get(conn.toKey);
      if (!fromEl || !toEl) continue;

      const fromRect = fromEl.getBoundingClientRect();
      const toRect = toEl.getBoundingClientRect();

      const x1 = fromRect.right - containerRect.left + container.scrollLeft;
      const y1 =
        fromRect.top - containerRect.top + container.scrollTop + fromRect.height / 2;
      const x2 = toRect.left - containerRect.left + container.scrollLeft;
      const y2 =
        toRect.top - containerRect.top + container.scrollTop + toRect.height / 2;

      const dx = Math.max(24, (x2 - x1) * 0.5);
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

      const highlighted = Boolean(
        connectedKeys &&
          connectedKeys.has(conn.fromKey) &&
          connectedKeys.has(conn.toKey),
      );
      const dimmed = Boolean(connectedKeys && !highlighted);

      nextEdges.push({
        id: conn.id,
        fromKey: conn.fromKey,
        toKey: conn.toKey,
        d,
        x1,
        y1,
        x2,
        y2,
        highlighted,
        dimmed,
      });
    }
    setEdges(nextEdges);
  }, [rawConnections, connectedKeys]);

  useLayoutEffect(() => {
    recomputeEdges();
    const rafId = window.requestAnimationFrame(recomputeEdges);
    return () => window.cancelAnimationFrame(rafId);
  }, [recomputeEdges, editingLogicalId, physicalWarehouses, logicalWarehouses, channelRatios, shopMirrors]);

  useEffect(() => {
    const container = canvasRef.current;
    if (!container) return;
    const handleResize = () => recomputeEdges();
    window.addEventListener('resize', handleResize);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(container);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [recomputeEdges]);

  // 按逻辑仓分组 L3 渠道分配比例
  const channelGroupsByLogical = useMemo(() => {
    const map = new Map<string, ChannelRatioNode[]>();
    for (const item of channelRatios) {
      const list = map.get(item.logicalWarehouseId) ?? [];
      list.push(item);
      map.set(item.logicalWarehouseId, list);
    }
    return Array.from(map.entries()).map(([logicalWarehouseId, nodes]) => {
      const logical = logicalWarehouses.find((lw) => lw.id === logicalWarehouseId);
      return {
        logicalWarehouseId,
        logicalName: logical?.name ?? logicalWarehouseId,
        nodes,
      };
    });
  }, [channelRatios, logicalWarehouses]);

  const handleNodeClick = (layer: SelectedTopologyNode['layer'], id: string) => {
    if (selectedNode?.layer === layer && selectedNode.id === id) {
      onSelectNode(null);
    } else {
      onSelectNode({ layer, id });
    }
  };

  // 进入某逻辑仓的渠道分配比例编辑模式
  const startEditRatios = (logicalWarehouseId: string, nodes: ChannelRatioNode[]) => {
    const initial: Record<string, string> = {};
    for (const n of nodes) {
      initial[n.channelCode] = String(n.ratioPercent);
    }
    setDraftRatios(initial);
    setEditingLogicalId(logicalWarehouseId);
  };

  const cancelEditRatios = () => {
    setEditingLogicalId(null);
    setDraftRatios({});
  };

  const handleSaveRatios = (logicalWarehouseId: string, nodes: ChannelRatioNode[]) => {
    const parsed: Record<string, number> = {};
    let sumCenti = 0;
    for (const n of nodes) {
      const raw = Number(draftRatios[n.channelCode]);
      if (!Number.isFinite(raw) || raw < 0 || raw > 100) return;
      parsed[n.channelCode] = raw;
      sumCenti += Math.round(raw * 100);
    }
    if (sumCenti !== 10000) return;
    onUpdateChannelRatios?.(logicalWarehouseId, parsed);
    setEditingLogicalId(null);
    setDraftRatios({});
  };

  const handleAutoBalanceLast = (nodes: ChannelRatioNode[]) => {
    if (nodes.length === 0) return;
    const next = { ...draftRatios };
    let usedCenti = 0;
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const val = Number(next[nodes[i].channelCode]);
      const safe = Number.isFinite(val) && val >= 0 ? Math.min(100, val) : 0;
      next[nodes[i].channelCode] = String(safe);
      usedCenti += Math.round(safe * 100);
    }
    const lastRemainder = Math.max(0, 10000 - usedCenti) / 100;
    next[nodes[nodes.length - 1].channelCode] = String(lastRemainder);
    setDraftRatios(next);
  };

  const handleSyncSingleMirror = (mirrorId: string) => {
    setSyncingMirrorId(mirrorId);
    onSyncShopMirror?.(mirrorId);
    window.setTimeout(() => {
      setSyncingMirrorId((prev) => (prev === mirrorId ? null : prev));
    }, 550);
  };

  const isNodeDimmed = (key: string) =>
    Boolean(connectedKeys && !connectedKeys.has(key));
  const isNodeHighlighted = (key: string) =>
    Boolean(connectedKeys && connectedKeys.has(key));

  return (
    <div
      className={cn(
        'rounded-xl border border-slate-200/80 bg-white shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {/* 画布工具顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#EEF4FF] text-[#1664FF]">
            <Layers className="size-3.5" />
          </span>
          <h3 className="text-[14px] font-semibold text-slate-900">
            L1 → L4 五层库存实时穿透拓扑
          </h3>
          <span className="hidden md:inline text-xs text-slate-400">
            点击任意节点高亮上下游链路 · 点击实体/逻辑仓下钻 L0 批次效期与 SN 明细
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {selectedNode && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onSelectNode(null)}
            >
              <X className="size-3" />
              <span>清除高亮</span>
            </Button>
          )}
          {onRecalcAllMirrors && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRecalcAllMirrors}
            >
              <RefreshCw className="size-3.5 text-[#1664FF]" />
              <span>一键重算并同步镜像</span>
            </Button>
          )}
        </div>
      </div>

      {/* 四列穿透画布（可水平滚动防窄屏溢出） */}
      <div className="overflow-x-auto bg-slate-50/45 p-4">
        <div
          ref={canvasRef}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSelectNode(null);
          }}
          className="relative min-w-[980px]"
        >
          {/* SVG 贝塞尔连线底层 */}
          <svg
            width={svgSize.width}
            height={svgSize.height}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {/* 先绘制非高亮线，再绘制高亮线确保高亮线永远在最上层 */}
            {edges
              .filter((edge) => !edge.highlighted)
              .map((edge) => (
                <g key={edge.id} style={{ opacity: edge.dimmed ? 0.16 : 0.72 }}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth={1.5}
                    className="transition-opacity duration-200"
                  />
                  <circle cx={edge.x2} cy={edge.y2} r={2.5} fill="#94a3b8" />
                </g>
              ))}
            {edges
              .filter((edge) => edge.highlighted)
              .map((edge) => (
                <g key={edge.id}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke="#1664FF"
                    strokeWidth={2.25}
                    strokeLinecap="round"
                  />
                  <circle cx={edge.x1} cy={edge.y1} r={3} fill="#1664FF" />
                  <circle cx={edge.x2} cy={edge.y2} r={3.5} fill="#1664FF" />
                </g>
              ))}
          </svg>

          {/* 四列网格 */}
          <div className="relative z-[1] grid grid-cols-4 gap-8">
            {/* ==================== L1 实体仓 ==================== */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-white">
                    L1
                  </span>
                  实体仓
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {physicalWarehouses.length} 仓
                </span>
              </div>

              <div className="space-y-2.5">
                {physicalWarehouses.map((wh) => {
                  const key = `L1:${wh.id}`;
                  const active = selectedNode?.layer === 'L1' && selectedNode.id === wh.id;
                  const highlighted = isNodeHighlighted(key);
                  const dimmed = isNodeDimmed(key);

                  return (
                    <div
                      key={wh.id}
                      ref={registerNodeRef(key)}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNodeClick('L1', wh.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNodeClick('L1', wh.id);
                        }
                      }}
                      className={cn(
                        'rounded-xl border bg-white p-3 transition-all duration-150',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1664FF]/30',
                        active
                          ? 'border-[#1664FF] ring-2 ring-[#1664FF]/20 shadow-sm'
                          : highlighted
                            ? 'border-[#93B8FF] bg-[#EEF4FF]/40 shadow-xs'
                            : 'border-slate-200/90 hover:border-slate-300 shadow-[var(--shadow-card)]',
                        dimmed && 'opacity-35',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Warehouse className="size-3.5 shrink-0 text-[#1664FF]" />
                            <span className="truncate text-[13px] font-semibold text-slate-900">
                              {wh.name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-400">
                              {wh.code}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {wh.region}
                            </span>
                          </div>
                        </div>
                        {wh.nearExpiryCount && wh.nearExpiryCount > 0 ? (
                          <SimpleTooltip content={`含 ${wh.nearExpiryCount} 组临期预警批次`}>
                            <span className="inline-flex size-2 shrink-0 rounded-full bg-amber-500 ring-2 ring-amber-200" />
                          </SimpleTooltip>
                        ) : null}
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50/90 px-2 py-1.5 text-[11px]">
                        <div>
                          <div className="text-[11px] text-slate-400">实物</div>
                          <div className="font-semibold tabular-nums text-slate-900">
                            {formatNumber(wh.metrics.onHandQty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">可用</div>
                          <div className="font-semibold tabular-nums text-emerald-700">
                            {formatNumber(wh.metrics.availableQty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">预占</div>
                          <div className="font-semibold tabular-nums text-sky-700">
                            {formatNumber(wh.metrics.reservedQty)}
                          </div>
                        </div>
                      </div>

                      {onInspectL0Detail && (
                        <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
                          <span className="text-[11px] tabular-nums text-slate-400">
                            {wh.snCount !== undefined ? `SN ${wh.snCount}` : ''}
                            {wh.snCount !== undefined && wh.batchCount !== undefined
                              ? ' · '
                              : ''}
                            {wh.batchCount !== undefined ? `批次 ${wh.batchCount}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectL0Detail({
                                level: 'L1_PHYSICAL',
                                warehouseId: wh.id,
                                warehouseName: wh.name,
                                warehouseCode: wh.code,
                                sku: selectedSku,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                          >
                            <ScanBarcode className="size-3" />
                            <span>L0 批次/SN</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ==================== L2 逻辑仓 ==================== */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span className="rounded bg-[#1664FF] px-1.5 py-0.5 font-mono text-[11px] text-white">
                    L2
                  </span>
                  逻辑仓（正品/备货/次品）
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {logicalWarehouses.length} 仓
                </span>
              </div>

              <div className="space-y-2.5">
                {logicalWarehouses.map((lw) => {
                  const key = `L2:${lw.id}`;
                  const active = selectedNode?.layer === 'L2' && selectedNode.id === lw.id;
                  const highlighted = isNodeHighlighted(key);
                  const dimmed = isNodeDimmed(key);
                  const typeMeta = LOGICAL_WAREHOUSE_TYPE_META[lw.logicalType];

                  return (
                    <div
                      key={lw.id}
                      ref={registerNodeRef(key)}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNodeClick('L2', lw.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNodeClick('L2', lw.id);
                        }
                      }}
                      className={cn(
                        'rounded-xl border border-l-[3px] bg-white p-3 transition-all duration-150',
                        typeMeta.borderAccent,
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1664FF]/30',
                        active
                          ? 'border-[#1664FF] ring-2 ring-[#1664FF]/20 shadow-sm'
                          : highlighted
                            ? 'border-[#93B8FF] bg-[#EEF4FF]/40 shadow-xs'
                            : 'border-slate-200/90 hover:border-slate-300 shadow-[var(--shadow-card)]',
                        dimmed && 'opacity-35',
                      )}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-slate-900">
                          {lw.name}
                        </span>
                        <StatusPill tone={typeMeta.tone} size="sm">
                          {typeMeta.label}
                        </StatusPill>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">可用 / 实物</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          <span className="text-emerald-700">
                            {formatNumber(lw.metrics.availableQty)}
                          </span>
                          <span className="mx-1 text-slate-300">/</span>
                          <span>{formatNumber(lw.metrics.onHandQty)}</span>
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                        <span>预占 {formatNumber(lw.metrics.reservedQty)}</span>
                        <span>冻结 {formatNumber(lw.metrics.frozenQty)}</span>
                        <span>在途 {formatNumber(lw.metrics.inTransitQty)}</span>
                      </div>

                      {onInspectL0Detail && (
                        <div className="mt-2 flex justify-end border-t border-slate-100 pt-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectL0Detail({
                                level: 'L2_LOGICAL',
                                warehouseId: lw.id,
                                warehouseName: lw.name,
                                warehouseCode: lw.code,
                                sku: selectedSku,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                          >
                            <ScanBarcode className="size-3" />
                            <span>下钻 L0 明细</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ==================== L3 渠道分配比例与调度池 ==================== */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span className="rounded bg-[#4E5969] px-1.5 py-0.5 font-mono text-[11px] text-white">
                    L3
                  </span>
                  渠道分配比例与调度池
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {channelRatios.length} 池
                </span>
              </div>

              <div className="space-y-3">
                {channelGroupsByLogical.map((group) => {
                  const isEditingGroup = editingLogicalId === group.logicalWarehouseId;
                  const sumCenti = isEditingGroup
                    ? group.nodes.reduce((acc, n) => {
                        const num = Number(draftRatios[n.channelCode]);
                        return acc + (Number.isFinite(num) ? Math.round(num * 100) : 0);
                      }, 0)
                    : group.nodes.reduce(
                        (acc, n) => acc + Math.round(n.ratioPercent * 100),
                        0,
                      );
                  const sumPercent = sumCenti / 100;
                  const hasInvalidItem =
                    isEditingGroup &&
                    group.nodes.some((n) => {
                      const num = Number(draftRatios[n.channelCode]);
                      return !Number.isFinite(num) || num < 0 || num > 100;
                    });
                  const isSumValid = sumCenti === 10000 && !hasInvalidItem;

                  return (
                    <div
                      key={group.logicalWarehouseId}
                      className={cn(
                        'rounded-xl border p-2.5 transition-colors',
                        isEditingGroup && !isSumValid
                          ? 'border-rose-400 bg-rose-50/45 ring-2 ring-rose-500/15'
                          : isEditingGroup
                            ? 'border-[#93B8FF] bg-[#EEF4FF]/50'
                            : 'border-slate-200/75 bg-white/75',
                      )}
                    >
                      {/* 分组头与编辑开关 */}
                      <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5">
                        <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-slate-600">
                          <Sliders className="size-3 shrink-0 text-[#1664FF]" />
                          <span className="truncate">{group.logicalName}</span>
                        </span>
                        {onUpdateChannelRatios && !isEditingGroup && (
                          <button
                            type="button"
                            onClick={() =>
                              startEditRatios(group.logicalWarehouseId, group.nodes)
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#1664FF] hover:bg-[#EEF4FF]"
                          >
                            <Pencil className="size-2.5" />
                            <span>调比例</span>
                          </button>
                        )}
                      </div>

                      {/* 渠道比例卡片列表 */}
                      <div className="space-y-2">
                        {group.nodes.map((node) => {
                          const key = `L3:${node.id}`;
                          const active =
                            selectedNode?.layer === 'L3' && selectedNode.id === node.id;
                          const highlighted = isNodeHighlighted(key);
                          const dimmed = isNodeDimmed(key);

                          return (
                            <div
                              key={node.id}
                              ref={registerNodeRef(key)}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                if (!isEditingGroup) handleNodeClick('L3', node.id);
                              }}
                              onKeyDown={(e) => {
                                if (!isEditingGroup && (e.key === 'Enter' || e.key === ' ')) {
                                  e.preventDefault();
                                  handleNodeClick('L3', node.id);
                                }
                              }}
                              className={cn(
                                'rounded-lg border bg-white p-2.5 transition-all duration-150',
                                active
                                  ? 'border-[#1664FF] ring-2 ring-[#1664FF]/20 shadow-xs'
                                  : highlighted
                                    ? 'border-[#93B8FF] bg-[#EEF4FF]/40'
                                    : 'border-slate-200/85 hover:border-slate-300',
                                dimmed && !isEditingGroup && 'opacity-35',
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-slate-800">
                                  {node.channelName}
                                </span>
                                {isEditingGroup ? (
                                  <div
                                    className="w-[78px] shrink-0"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Input
                                      type="number"
                                      inputSize="sm"
                                      mono
                                      min={0}
                                      max={100}
                                      step={1}
                                      error={!isSumValid}
                                      value={draftRatios[node.channelCode] ?? ''}
                                      onChange={(e) =>
                                        setDraftRatios((prev) => ({
                                          ...prev,
                                          [node.channelCode]: e.target.value,
                                        }))
                                      }
                                      rightSlot={
                                        <span className="text-[11px] text-slate-400">
                                          %
                                        </span>
                                      }
                                      className="px-2 text-right text-xs tabular-nums"
                                    />
                                  </div>
                                ) : (
                                  <span className="shrink-0 rounded-full bg-[#EEF4FF] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#1664FF] ring-1 ring-inset ring-[#BFD5FF]">
                                    {node.ratioPercent}%
                                  </span>
                                )}
                              </div>

                              {/* 比例进度条 */}
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all',
                                    isEditingGroup && !isSumValid
                                      ? 'bg-rose-500'
                                      : 'bg-[#1664FF]',
                                  )}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.max(
                                        0,
                                        isEditingGroup
                                          ? Number(draftRatios[node.channelCode]) || 0
                                          : node.ratioPercent,
                                      ),
                                    )}%`,
                                  }}
                                />
                              </div>

                              <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px]">
                                <span className="truncate text-slate-400">
                                  {node.syncStrategyLabel}
                                </span>
                                <span className="shrink-0 font-mono font-medium tabular-nums text-slate-700">
                                  可分 {formatNumber(node.allocatedAvailable)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* 比例编辑态校验拦截条与提交区 */}
                      {isEditingGroup && (
                        <div className="mt-2.5 space-y-2 border-t border-slate-200/70 pt-2">
                          <div
                            className={cn(
                              'flex items-center justify-between rounded-md px-2 py-1 text-[11px] font-medium tabular-nums',
                              isSumValid
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-100/80 text-rose-700',
                            )}
                          >
                            <span className="inline-flex items-center gap-1">
                              {!isSumValid && <AlertCircle className="size-3 shrink-0" />}
                              <span>
                                合计：{sumPercent.toFixed(sumPercent % 1 === 0 ? 0 : 2)}%
                              </span>
                            </span>
                            <span>{isSumValid ? '校验通过' : '必须等于 100%'}</span>
                          </div>

                          {!isSumValid && (
                            <button
                              type="button"
                              onClick={() => handleAutoBalanceLast(group.nodes)}
                              className="w-full rounded border border-dashed border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                            >
                              自动补齐末项使合计 = 100%
                            </button>
                          )}

                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={cancelEditRatios}
                            >
                              取消
                            </Button>
                            <Button
                              variant="primary"
                              size="xs"
                              disabled={!isSumValid}
                              onClick={() =>
                                handleSaveRatios(group.logicalWarehouseId, group.nodes)
                              }
                            >
                              <Check className="size-3" />
                              保存并重算
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ==================== L4 店铺同步镜像 ==================== */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span className="rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[11px] text-white">
                    L4
                  </span>
                  店铺同步镜像
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {shopMirrors.length} 店
                </span>
              </div>

              <div className="space-y-2.5">
                {shopMirrors.map((mirror) => {
                  const key = `L4:${mirror.id}`;
                  const active =
                    selectedNode?.layer === 'L4' && selectedNode.id === mirror.id;
                  const highlighted = isNodeHighlighted(key);
                  const dimmed = isNodeDimmed(key);
                  const statusMeta = SYNC_STATUS_META[mirror.syncStatus] ?? {
                    label: mirror.syncStatus,
                    tone: 'neutral' as const,
                  };
                  const isSyncing = syncingMirrorId === mirror.id;

                  return (
                    <div
                      key={mirror.id}
                      ref={registerNodeRef(key)}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNodeClick('L4', mirror.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleNodeClick('L4', mirror.id);
                        }
                      }}
                      className={cn(
                        'rounded-xl border bg-white p-3 transition-all duration-150',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1664FF]/30',
                        active
                          ? 'border-[#1664FF] ring-2 ring-[#1664FF]/20 shadow-sm'
                          : highlighted
                            ? 'border-[#93B8FF] bg-[#EEF4FF]/40 shadow-xs'
                            : 'border-slate-200/90 hover:border-slate-300 shadow-[var(--shadow-card)]',
                        dimmed && 'opacity-35',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Store className="size-3.5 shrink-0 text-emerald-600" />
                            <span className="truncate text-[13px] font-semibold text-slate-900">
                              {mirror.shopName}
                            </span>
                          </div>
                          <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                            {mirror.platform}
                          </span>
                        </div>
                        <StatusPill tone={statusMeta.tone} size="sm" dot>
                          {statusMeta.label}
                        </StatusPill>
                      </div>

                      <div className="mt-2.5 flex items-baseline justify-between rounded-lg bg-slate-50/90 px-2.5 py-1.5">
                        <span className="text-[11px] text-slate-500">
                          平台可售镜像
                        </span>
                        <span className="font-mono text-base font-semibold tabular-nums text-slate-900">
                          {formatNumber(mirror.mirrorQty)}
                          <span className="ml-0.5 font-sans text-[11px] font-normal text-slate-400">
                            件
                          </span>
                        </span>
                      </div>

                      {mirror.failReason && (
                        <div className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                          {mirror.failReason}
                        </div>
                      )}

                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="font-mono tabular-nums">
                          {formatShortDateTime(mirror.lastSyncedAt)}
                        </span>
                        {onSyncShopMirror && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSyncSingleMirror(mirror.id);
                            }}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[#1664FF] transition-colors hover:bg-[#EEF4FF]"
                          >
                            <RefreshCw
                              className={cn('size-3', isSyncing && 'animate-spin')}
                            />
                            <span>同步镜像</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
