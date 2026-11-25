// @vitest-environment jsdom
import '../../test/setupDom'

import { ReadOnlyTag } from '@neo4j-ndl/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(cleanup)

describe('jsdom component testing', () => {
  it('renders a Needle ReadOnlyTag and an accessible button', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()

    render(
      <div>
        <ReadOnlyTag size="small">CARD</ReadOnlyTag>
        <button type="button" onClick={onClick}>
          Expand node
        </button>
      </div>,
    )

    const tag = screen.getByText('CARD')
    const button = screen.getByRole('button', { name: 'Expand node' })

    expect(tag.ownerDocument).toBe(document)
    expect(document.body.contains(tag)).toBe(true)
    expect(document.body.contains(button)).toBe(true)

    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
