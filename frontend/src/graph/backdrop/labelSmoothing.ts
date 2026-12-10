import type { BackdropViewport } from '../pathogenBackdrop'

/**
 * Time constant of the exponential easing applied to label positions, in
 * milliseconds: after `easeMs` a moving label has closed ~63% of the gap to its
 * target, so a settling layout glides instead of teleporting.
 */
export const BACKDROP_LABEL_EASE_MS = 150
/**
 * Dead-zone radius in CSS pixels: a label target that moved less than this from the
 * painted position does not move the label at all, so small layout wobble between
 * frames never jitters the text.
 */
export const BACKDROP_LABEL_JITTER_PX = 3

/**
 * Per-frame label smoothing shared by the backdrop painters. Keeps a painted
 * position and alpha per label id and moves them toward freshly placed targets
 * only when it is worth painting: never during viewport motion (the whole world
 * moves together), never inside the dead zone, and eased otherwise.
 */
export interface BackdropLabelSmoother {
  /**
   * Starts one paint frame. When the viewport (zoom, pan, or size) changed since the
   * previous frame, every label snaps to its target this frame — during pan and zoom
   * the label target moves with the world, and easing would trail behind the graph.
   */
  beginFrame(viewport: BackdropViewport, now: number): void
  /**
   * Resolves where to paint one label this frame: the target itself on the label's
   * first paint or on a snapping frame, the previous position inside the dead zone,
   * and an exponentially eased position otherwise.
   */
  place(id: string, targetX: number, targetY: number): { x: number; y: number }
  /**
   * Resolves the painted alpha multiplier for one label this frame: the target
   * itself on the label's first paint or on a snapping frame, and an
   * exponentially eased value otherwise. Overlap fades therefore glide over
   * ~`easeMs` instead of flickering between extremes while the layout settles.
   */
  alpha(id: string, target: number): number
  /** Marks the next frame as snapping: every label jumps to its target (graph change). */
  reset(): void
}

/** Optional tuning knobs for `createLabelSmoother`; both default to the module constants. */
export interface LabelSmootherOptions {
  /** Exponential easing time constant in milliseconds. Default `BACKDROP_LABEL_EASE_MS`. */
  easeMs?: number
  /** Dead-zone radius in CSS pixels. Default `BACKDROP_LABEL_JITTER_PX`. */
  jitterPx?: number
}

interface LabelState {
  x: number
  y: number
  /** `performance.now()` (ms) of the last frame that moved (or held) this label. */
  time: number
}

/** Eased alpha state for one label, tracked independently of its position. */
interface AlphaState {
  /** Last painted alpha multiplier (0–1). */
  value: number
  /** `performance.now()` (ms) of the last frame that eased (or snapped) this alpha. */
  time: number
}

/** Viewport fields whose change means the whole world moved under the labels. */
type ViewportKey = Pick<BackdropViewport, 'zoom' | 'panX' | 'panY' | 'width' | 'height'>

function viewportKey(viewport: BackdropViewport): ViewportKey {
  return {
    zoom: viewport.zoom,
    panX: viewport.panX,
    panY: viewport.panY,
    width: viewport.width,
    height: viewport.height,
  }
}

/**
 * Creates the smoother used by the backdrop painters. Stateless per frame, stateful
 * across frames: everything lives behind the returned closures, so no React state is
 * involved and paints stay imperative.
 */
export function createLabelSmoother(options: LabelSmootherOptions = {}): BackdropLabelSmoother {
  const easeMs = options.easeMs ?? BACKDROP_LABEL_EASE_MS
  const jitterPx = options.jitterPx ?? BACKDROP_LABEL_JITTER_PX

  let states = new Map<string, LabelState>()
  let alphaStates = new Map<string, AlphaState>()
  let snapNextFrame = true
  let frameTime = 0
  let previousViewport: ViewportKey | null = null

  return {
    beginFrame(viewport, now) {
      frameTime = now
      const previous = previousViewport
      const viewportMoved =
        previous === null ||
        previous.zoom !== viewport.zoom ||
        previous.panX !== viewport.panX ||
        previous.panY !== viewport.panY ||
        previous.width !== viewport.width ||
        previous.height !== viewport.height
      previousViewport = viewportKey(viewport)

      if (snapNextFrame || viewportMoved) {
        // Drop the eased positions: labels snap to their targets this frame. The
        // eased alphas snap with them — during pan and zoom the true coverage
        // changes every frame and a trailing fade would read as flicker.
        states = new Map()
        alphaStates = new Map()
      }
      snapNextFrame = false
    },

    place(id, targetX, targetY) {
      const previous = states.get(id)
      if (previous === undefined) {
        states.set(id, { x: targetX, y: targetY, time: frameTime })
        return { x: targetX, y: targetY }
      }

      const deltaX = targetX - previous.x
      const deltaY = targetY - previous.y
      if (Math.hypot(deltaX, deltaY) <= jitterPx) {
        // Dead zone: hold the painted position (but keep the clock running so a later
        // easing step starts from a fresh frame instead of snapping).
        previous.time = frameTime
        return { x: previous.x, y: previous.y }
      }

      // Exponential easing toward the target: a frame after `easeMs` of layout time
      // closes ~63% of the gap, and a long pause between paints snaps (factor -> 1).
      const elapsed = Math.max(0, frameTime - previous.time)
      const factor = 1 - Math.exp(-elapsed / easeMs)
      const x = previous.x + deltaX * factor
      const y = previous.y + deltaY * factor
      states.set(id, { x, y, time: frameTime })
      return { x, y }
    },

    alpha(id, target) {
      const previous = alphaStates.get(id)
      if (previous === undefined) {
        alphaStates.set(id, { value: target, time: frameTime })
        return target
      }

      // Same exponential easing as positions: a frame after `easeMs` closes ~63%
      // of the gap to the target alpha, and a long pause between paints snaps.
      const elapsed = Math.max(0, frameTime - previous.time)
      const factor = 1 - Math.exp(-elapsed / easeMs)
      const value = previous.value + (target - previous.value) * factor
      alphaStates.set(id, { value, time: frameTime })
      return value
    },

    reset() {
      snapNextFrame = true
    },
  }
}
