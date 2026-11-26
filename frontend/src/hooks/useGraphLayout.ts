import { useCallback, useMemo } from 'react'
import type { LayoutOptions, NvlOptions } from '@neo4j-nvl/base'
import { CANVAS_NODE_LIMIT, HIERARCHICAL_NODE_LIMIT } from '../graph/layoutConstants'
import type { GraphNode, LayoutMode } from '../types/amr'

// NVL compares option identity. Reusing one frozen object prevents unrelated graph
// replacements from retriggering layout when no hierarchical options are needed.
const EMPTY_LAYOUT_OPTIONS: LayoutOptions = Object.freeze({})

/**
 * Derives renderer and layout configuration for NVL. Gene-family clustering uses
 * stable domain node IDs and returns undefined for non-genes or blank families;
 * memoized callbacks/options preserve identity unless layout or clustering inputs change.
 */
export function useGraphLayout(
  nodes: ReadonlyMap<string, GraphNode>,
  layout: LayoutMode,
  groupByGeneFamily: boolean,
) {
  const useWebGL = nodes.size > CANVAS_NODE_LIMIT
  const isHierarchicalLimited = layout === 'hierarchical' && nodes.size > HIERARCHICAL_NODE_LIMIT
  const effectiveLayout = isHierarchicalLimited ? 'forceDirected' : layout

  const geneFamilyByNodeId = useMemo(() => {
    const families = new Map<string, string>()

    for (const node of nodes.values()) {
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
  }, [nodes])

  const clusterBy = useCallback(
    (nodeId: string) => geneFamilyByNodeId.get(nodeId),
    [geneFamilyByNodeId],
  )
  const activeClusterBy = groupByGeneFamily ? clusterBy : null

  const layoutOptions = useMemo<LayoutOptions>(() => {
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
      renderer: useWebGL ? 'webgl' : 'canvas',
      disableWebWorkers: true,
      disableTelemetry: true,
    }),
    [effectiveLayout, useWebGL, layoutOptions],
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
