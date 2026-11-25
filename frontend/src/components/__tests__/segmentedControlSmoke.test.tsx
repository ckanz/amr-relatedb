// @vitest-environment jsdom
import '../../test/setupDom'

import { SegmentedControl } from '@neo4j-ndl/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(cleanup)

describe('SegmentedControl component testing', () => {
  it('renders a Needle SegmentedControl and an accessible button', async () => {
    const user = userEvent.setup()
    const onViewChange = vi.fn()
    const onClick = vi.fn()

    render(
      <div>
        <SegmentedControl selected="canvas" onChange={onViewChange}>
          <SegmentedControl.Item value="canvas">Canvas</SegmentedControl.Item>
          <SegmentedControl.Item value="atlas">Atlas</SegmentedControl.Item>
        </SegmentedControl>
        <button type="button" onClick={onClick}>
          Expand node
        </button>
      </div>,
    )

    const canvasSegment = screen.getByRole('button', { name: 'Canvas' })
    const button = screen.getByRole('button', { name: 'Expand node' })

    expect(canvasSegment.ownerDocument).toBe(document)
    expect(document.body.contains(canvasSegment)).toBe(true)
    expect(document.body.contains(button)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Atlas' }))
    expect(onViewChange).toHaveBeenCalledWith('atlas')

    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
