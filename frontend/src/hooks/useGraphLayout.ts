import { useMemo } from 'react'
import type { LayoutOptions, NvlOptions } from '@neo4j-nvl/base'
import type { LayoutMode } from '../types/amr'
import type { AppTheme } from '../theme'

/** Maximum NVL zoom level, shared by wheel/pinch interactions and toolbar controls. */
export const GRAPH_MAX_ZOOM = 1.2

/** Minimap viewport outline colour per theme: white on dark canvases, near-black on light. */
export const MINIMAP_VIEWPORT_OUTLINE_COLOR: Record<AppTheme, string> = {
  dark: '#FFFFFF',
  light: '#1A1B1D',
}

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
  theme: AppTheme = 'dark',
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
      styling: {
        overlayLineColor: MINIMAP_VIEWPORT_OUTLINE_COLOR[theme],
      },
      disableWebWorkers: true,
      disableTelemetry: true,
      // NVL defers creation until this callback-ref element exists.
      minimapContainer,
    }),
    [layout, layoutOptions, minimapContainer, theme],
  )

  return {
    layoutOptions,
    nvlOptions,
  }
}
