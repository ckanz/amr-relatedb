import { useCallback, useMemo } from 'react'
import type { LayoutOptions, NvlOptions, Renderer } from '@neo4j-nvl/base'
import { CANVAS_NODE_LIMIT, HIERARCHICAL_NODE_LIMIT } from '../graph/layoutConstants'
import type { GraphNode, LayoutMode } from '../types/amr'

/**
 * Viewport zoom level above which large graphs switch to the WebGL renderer.
 * At or below this threshold (zoom <= 1x) the canvas renderer is always used,
 * keeping captions visible at the default zoom.
 */
export const WEBGL_ZOOM_THRESHOLD = 1

// NVL compares option identity. Reusing one frozen object prevents unrelated graph
// replacements from retriggering layout when no hierarchical options are needed.
const EMPTY_LAYOUT_OPTIONS: LayoutOptions = Object.freeze({})

/**
 * Derives renderer and layout configuration for NVL. Gene-family clustering uses
 * stable domain node IDs and returns undefined for non-genes or blank families;
 * memoized callbacks/options preserve identity unless layout or clustering inputs change.
 *
 * The renderer stays on `'canvas'` (captions visible) while the graph has at most
 * {@link CANVAS_NODE_LIMIT} nodes or the viewport is at/below {@link WEBGL_ZOOM_THRESHOLD}
 * (1x). Only graphs above {@link CANVAS_NODE_LIMIT} that are zoomed in beyond 1x use
 * `'webgl'`. Switching renderers does not reset node positions (`retainPositions = true`);
 * layout is left untouched.
 *
 * When `groupByGeneFamily` is on, `forceDirected` receives `{ clustering: { clusterBy } }` and
 * `hierarchical` receives `{ direction: 'right', packing: 'bin', clusterBy }`; `circular` never
 * clusters. `clusterSourceNodes` supplies the gene families (defaults to `nodes`); pass the
 * unprojected graph so toggling display layers does not change `clusterBy` identity and re-run
 * the layout.
 */
export function useGraphLayout(
  nodes: ReadonlyMap<string, GraphNode>,
  layout: LayoutMode,
  groupByGeneFamily: boolean,
  zoom = 1,
  clusterSourceNodes: ReadonlyMap<string, GraphNode> = nodes,
) {
  const renderer: Renderer =
    nodes.size <= CANVAS_NODE_LIMIT ? 'canvas' : zoom <= WEBGL_ZOOM_THRESHOLD ? 'canvas' : 'webgl'
  const useWebGL = renderer === 'webgl'
  const isHierarchicalLimited = layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT
  const effectiveLayout = isHierarchicalLimited ? 'forceDirected' : layout

  const geneFamilyByNodeId = useMemo(() => {
    const families = new Map<string, string>()

    for (const node of clusterSourceNodes.values()) {
      const geneFamily = node.properties.geneFamily
      if (
        node.label === 'ResistanceGene' &&
        typeof geneFamily === 'string' &&
        geneFamily.trim().length > 0
      ) {
        families.set(node.id, geneFamily)
      }
    }

    return families
  }, [clusterSourceNodes])

  const clusterBy = useCallback(
    (nodeId: string) => geneFamilyByNodeId.get(nodeId),
    [geneFamilyByNodeId],
  )
  const activeClusterBy = groupByGeneFamily ? clusterBy : null

  const layoutOptions = useMemo<LayoutOptions>(() => {
    if (effectiveLayout === 'forceDirected') {
      return activeClusterBy === null
        ? EMPTY_LAYOUT_OPTIONS
        : { clustering: { clusterBy: activeClusterBy } }
    }

    if (effectiveLayout !== 'hierarchical') {
      return EMPTY_LAYOUT_OPTIONS
    }

    return {
      direction: 'right',
      packing: 'bin',
      ...(activeClusterBy === null ? {} : { clusterBy: activeClusterBy }),
    }
  }, [activeClusterBy, effectiveLayout])

  const nvlOptions = useMemo<NvlOptions>(
    () => ({
      layout: effectiveLayout,
      layoutOptions,
      renderer,
      disableWebWorkers: true,
      disableTelemetry: true,
    }),
    [effectiveLayout, renderer, layoutOptions],
  )

  return {
    effectiveLayout,
    geneFamilyByNodeId,
    clusterBy,
    layoutOptions,
    nvlOptions,
    useWebGL,
    isHierarchicalLimited,
  }
}
