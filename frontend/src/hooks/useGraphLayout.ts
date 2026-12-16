import { useMemo } from 'react'
import type { LayoutOptions, NvlOptions } from '@neo4j-nvl/base'
import type { LayoutMode } from '../types/amr'

/** Maximum NVL zoom level, shared by wheel/pinch interactions and toolbar controls. */
export const GRAPH_MAX_ZOOM = 2

// NVL compares option identity. Reusing one frozen object prevents unrelated graph
// replacements from retriggering layout when no layout-specific options are needed.
const EMPTY_LAYOUT_OPTIONS: LayoutOptions = Object.freeze({})

/**
 * Derives the layout configuration for NVL.
 *
 * The WebGL renderer is always used for performance and stability; zoom level has no
 * influence on renderer selection.
 *
 * The hierarchical layout flows top-to-bottom and is available for graphs of any size.
 * An optional minimap container is passed through as a creation-time NVL option.
 */
export function useGraphLayout(
  layout: LayoutMode,
  minimapContainer: HTMLElement | null = null,
) {
  const layoutOptions = useMemo<LayoutOptions>(() => {
    if (layout !== 'hierarchical') {
      return EMPTY_LAYOUT_OPTIONS
    }

    return { direction: 'down', packing: 'bin' }
  }, [layout])

  const nvlOptions = useMemo<NvlOptions>(
    () => ({
      layout,
      layoutOptions,
      renderer: 'webgl' as const,
      maxZoom: GRAPH_MAX_ZOOM,
      disableWebWorkers: true,
      disableTelemetry: true,
      // NVL defers creation until this callback-ref element exists.
      minimapContainer,
    }),
    [layout, layoutOptions, minimapContainer],
  )

  return {
    layoutOptions,
    nvlOptions,
  }
}
