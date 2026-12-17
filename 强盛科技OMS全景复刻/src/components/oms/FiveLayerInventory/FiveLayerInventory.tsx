import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';
import { LayerFlowCanvas } from './LayerFlowCanvas';
import { SixMetricsHeader } from './SixMetricsHeader';
import type {
  FiveLayerInventoryProps,
  InventorySixMetrics,
  SelectedTopologyNode,
} from './types';

export function FiveLayerInventory({
  skuOptions,
  selectedSku,
  onSelectSku,
  totalMetrics,
  physicalWarehouses,
  logicalWarehouses,
  channelRatios,
  shopMirrors,
  onUpdateChannelRatios,
  onRecalcAllMirrors,
  onSyncShopMirror,
  onInspectL0Detail,
  className,
}: FiveLayerInventoryProps) {
  const [selectedNode, setSelectedNode] = useState<SelectedTopologyNode | null>(null);

  // 切换 SKU 时重置已选节点，避免跨 SKU 残留选中态
  useEffect(() => {
    setSelectedNode(null);
  }, [selectedSku]);

  // 动态决定顶部六口径卡片呈现全网汇总还是当前选中节点的口径
  const { activeMetrics, scopeLabel, isScoped } = useMemo<{
    activeMetrics: InventorySixMetrics;
    scopeLabel: string;
    isScoped: boolean;
  }>(() => {
    if (!selectedNode) {
      return {
        activeMetrics: totalMetrics,
        scopeLabel: '全网六口径汇总',
        isScoped: false,
      };
    }

    if (selectedNode.layer === 'L1') {
      const wh = physicalWarehouses.find((w) => w.id === selectedNode.id);
      if (wh) {
        return {
          activeMetrics: wh.metrics,
          scopeLabel: `L1 实体仓 · ${wh.name}`,
          isScoped: true,
        };
      }
    }

    if (selectedNode.layer === 'L2') {
      const lw = logicalWarehouses.find((w) => w.id === selectedNode.id);
      if (lw) {
        return {
          activeMetrics: lw.metrics,
          scopeLabel: `L2 逻辑仓 · ${lw.name}`,
          isScoped: true,
        };
      }
    }

    if (selectedNode.layer === 'L3') {
      const ratio = channelRatios.find((r) => r.id === selectedNode.id);
      if (ratio) {
        const lw = logicalWarehouses.find((w) => w.id === ratio.logicalWarehouseId);
        const factor = Math.max(0, Math.min(1, ratio.ratioPercent / 100));
        const channelAllocated = ratio.allocatedAvailable;
        const scaledReserved = lw ? Math.round(lw.metrics.reservedQty * factor) : 0;
        const scaledFrozen = lw ? Math.round(lw.metrics.frozenQty * factor) : 0;
        const scaledInTransit = lw ? Math.round(lw.metrics.inTransitQty * factor) : 0;
        const scaledSafety = lw ? Math.round(lw.metrics.safetyStockQty * factor) : 0;
        return {
          activeMetrics: {
            onHandQty: channelAllocated + scaledReserved + scaledFrozen,
            availableQty: channelAllocated,
            reservedQty: scaledReserved,
            frozenQty: scaledFrozen,
            inTransitQty: scaledInTransit,
            safetyStockQty: scaledSafety,
          },
          scopeLabel: `L3 渠道分配池 · ${ratio.channelName}（${ratio.ratioPercent}% · 分配可用 ${channelAllocated}）`,
          isScoped: true,
        };
      }
    }

    if (selectedNode.layer === 'L4') {
      const mirror = shopMirrors.find((m) => m.id === selectedNode.id);
      if (mirror) {
        const safety = mirror.safetyStockQty ?? 0;
        return {
          activeMetrics: {
            onHandQty: mirror.mirrorQty,
            availableQty: mirror.mirrorQty,
            reservedQty: 0,
            frozenQty: 0,
            inTransitQty: 0,
            safetyStockQty: safety,
          },
          scopeLabel: `L4 平台可售镜像 · ${mirror.shopName}（可售 ${mirror.mirrorQty}，安全水位 ${safety}）`,
          isScoped: true,
        };
      }
    }

    return {
      activeMetrics: totalMetrics,
      scopeLabel: '全网六口径汇总',
      isScoped: false,
    };
  }, [
    selectedNode,
    totalMetrics,
    physicalWarehouses,
    logicalWarehouses,
    channelRatios,
    shopMirrors,
  ]);

  return (
    <div className={cn('space-y-4', className)}>
      <SixMetricsHeader
        skuOptions={skuOptions}
        selectedSku={selectedSku}
        onSelectSku={onSelectSku}
        metrics={activeMetrics}
        scopeLabel={scopeLabel}
        isScoped={isScoped}
        onResetScope={() => setSelectedNode(null)}
      />

      <LayerFlowCanvas
        selectedSku={selectedSku}
        physicalWarehouses={physicalWarehouses}
        logicalWarehouses={logicalWarehouses}
        channelRatios={channelRatios}
        shopMirrors={shopMirrors}
        selectedNode={selectedNode}
        onSelectNode={setSelectedNode}
        onUpdateChannelRatios={onUpdateChannelRatios}
        onRecalcAllMirrors={onRecalcAllMirrors}
        onSyncShopMirror={onSyncShopMirror}
        onInspectL0Detail={onInspectL0Detail}
      />
    </div>
  );
}
