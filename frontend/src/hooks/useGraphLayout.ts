import { useCallback, useMemo } from 'react'
import type { LayoutOptions, NvlOptions, Renderer } from '@neo4j-nvl/base'
import { HIERARCHICAL_NODE_LIMIT } from '../graph/layoutConstants'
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
 * The renderer stays on `'canvas'` (captions visible) while the viewport is at or below
 * {@link WEBGL_ZOOM_THRESHOLD} (1x), keeping captions readable. Above 1x the canvas renderer
 * is used regardless of graph size. Switching renderers does not reset node positions
 * (`retainPositions = true`); layout is left untouched.
 *
 * When `groupByGeneFamily` is on, `forceDirected` receives `{ clustering: { clusterBy, drawOutline: true } }` so
 * gene-family clusters are drawn with convex-hull overlays; `hierarchical` receives
 * `{ direction: 'right', packing: 'bin', clusterBy }`; `circular` never clusters.
 */
export function useGraphLayout(
  nodes: ReadonlyMap<string, GraphNode>,
  layout: LayoutMode,
  groupByGeneFamily: boolean,
  zoom = 1,
  clusterSourceNodes: ReadonlyMap<string, GraphNode> = nodes,
) {
  const renderer: Renderer =
    zoom > WEBGL_ZOOM_THRESHOLD ? 'canvas' : 'webgl'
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
      // Always include `clustering` (even as undefined) so NVL's setLayoutOptions always
      // routes through applyClusteringOptions, which clears/sets clusterBy and calls setData
      // to trigger a re-layout. Omitting the key leaves a stale clusterBy in place.
      // `drawOutline: true` shows convex-hull overlays around each gene-family cluster.
      return {
        clustering:
          activeClusterBy === null
            ? undefined
            : { clusterBy: activeClusterBy, drawOutline: true },
      }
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
