// @vitest-environment jsdom
import '../../../test/setupDom'

import { describe, expect, it } from 'vitest'
import {
  BACKDROP_DEFAULT_BACKGROUND,
  createBackdropLayers,
  paintBackdropLayers,
  resolveBackdropBackground,
  type BackdropLayer,
  type BackdropPaintContext,
} from '../pipeline'

function context(): BackdropPaintContext {
  return {
    ctx: {} as CanvasRenderingContext2D,
    viewport: { zoom: 1, panX: 0, panY: 0, width: 800, height: 600, devicePixelRatio: 1 },
    ink: '#000000',
    background: '#ffffff',
    landmarks: [],
    nodes: new Map(),
  }
}

describe('createBackdropLayers', () => {
  it('orders the world-space dot grid below the pathogen names', () => {
    expect(createBackdropLayers().map((layer) => layer.id)).toEqual([
      'dot-grid',
      'pathogen-names',
    ])
  })
})

describe('paintBackdropLayers', () => {
  it('paints layers in registration order with the same context', () => {
    const calls: string[] = []
    const makeLayer = (id: string): BackdropLayer => ({
      id,
      paint: () => {
        calls.push(id)
      },
    })
    const layers = [makeLayer('first'), makeLayer('second'), makeLayer('third')]

    paintBackdropLayers(layers, context())

    expect(calls).toEqual(['first', 'second', 'third'])
  })

  it('treats a throwing layer as fatal: the error propagates and later layers do not paint', () => {
    const calls: string[] = []
    const failing: BackdropLayer = {
      id: 'failing',
      paint: () => {
        calls.push('failing')
        throw new Error('layer exploded')
      },
    }
    const after: BackdropLayer = {
      id: 'after',
      paint: () => {
        calls.push('after')
      },
    }

    expect(() => paintBackdropLayers([failing, after], context())).toThrow('layer exploded')
    expect(calls).toEqual(['failing'])
  })
})

describe('resolveBackdropBackground', () => {
  it('walks up to the first ancestor with a background color', () => {
    const container = document.createElement('div')
    container.style.backgroundColor = 'rgb(10, 20, 30)'
    const canvas = document.createElement('canvas')
    container.appendChild(canvas)
    document.body.appendChild(container)

    expect(resolveBackdropBackground(canvas)).toBe('rgb(10, 20, 30)')

    container.remove()
  })

  it('falls back to the default background when nothing declares one', () => {
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)

    expect(resolveBackdropBackground(canvas)).toBe(BACKDROP_DEFAULT_BACKGROUND)
  })
})
