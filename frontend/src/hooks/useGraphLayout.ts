import { useMemo } from 'react'
import type { LayoutOptions, NvlOptions, Renderer } from '@neo4j-nvl/base'
import type { LayoutMode } from '../types/amr'

/**
 * Viewport zoom level above which graphs switch to the canvas renderer so captions stay
 * legible. At or below this threshold (zoom <= 1x) the WebGL renderer is used.
 */
export const WEBGL_ZOOM_THRESHOLD = 1

// NVL compares option identity. Reusing one frozen object prevents unrelated graph
// replacements from retriggering layout when no layout-specific options are needed.
const EMPTY_LAYOUT_OPTIONS: LayoutOptions = Object.freeze({})

/**
 * Derives the renderer and layout configuration for NVL.
 *
 * The renderer stays on `'webgl'` at or below {@link WEBGL_ZOOM_THRESHOLD} (1x) and switches to
 * `'canvas'` above 1x. Switching renderers does not reset node positions
 * (`retainPositions = true`); layout is left untouched.
 *
 * The hierarchical layout flows top-to-bottom and is available for graphs of any size.
 */
export function useGraphLayout(layout: LayoutMode, zoom = 1) {
  const renderer: Renderer = zoom > WEBGL_ZOOM_THRESHOLD ? 'canvas' : 'webgl'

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
      renderer,
      disableWebWorkers: true,
      disableTelemetry: true,
    }),
    [layout, renderer, layoutOptions],
  )

  return {
    layoutOptions,
    nvlOptions,
  }
}
