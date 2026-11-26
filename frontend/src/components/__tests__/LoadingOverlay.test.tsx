// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HydrationErrorOverlay } from '../HydrationErrorOverlay'
import { LoadingOverlay } from '../LoadingOverlay'

afterEach(cleanup)

describe('LoadingOverlay', () => {
  it('shows the current stage, rounded progress value, and precise percentage', () => {
    render(<LoadingOverlay stage="Loading genes…" pct={42.56} />)

    expect(screen.getByRole('status')).toBeDefined()
    expect(screen.getByText('Loading genes…')).toBeDefined()
    expect(screen.getByText('42.6%')).toBeDefined()
    expect(screen.getByRole('progressbar', { name: 'progress bar' })).toHaveProperty(
      'ariaValueNow',
      '43',
    )
  })

  it.each([
    { pct: -4.2, displayed: '0.0%', value: '0' },
    { pct: 108.9, displayed: '100.0%', value: '100' },
  ])('clamps $pct before presenting progress', ({ pct, displayed, value }) => {
    render(<LoadingOverlay stage="Hydrating relationships…" pct={pct} />)

    expect(screen.getByText(displayed)).toBeDefined()
    expect(screen.getByRole('progressbar', { name: 'progress bar' })).toHaveProperty(
      'ariaValueNow',
      value,
    )
  })
})

describe('HydrationErrorOverlay', () => {
  it('presents the hydration error and invokes retry', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(<HydrationErrorOverlay error={new Error('Database setup unavailable')} onRetry={onRetry} />)

    expect(screen.getByText('Unable to prepare the graph')).toBeDefined()
    expect(screen.getByText('Database setup unavailable')).toBeDefined()

    await user.click(screen.getByRole('button', { name: 'Retry database setup' }))

    expect(onRetry).toHaveBeenCalledOnce()
  })
})
