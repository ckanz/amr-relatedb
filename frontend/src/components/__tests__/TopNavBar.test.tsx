// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TopNavBar, { type TopNavBarProps } from '../TopNavBar'

afterEach(cleanup)

function renderTopNavBar(overrides: Partial<TopNavBarProps> = {}) {
  const props: TopNavBarProps = {
    disabled: false,
    elapsedMs: null,
    isQuerying: false,
    queryError: null,
    noResults: false,
    theme: 'light',
    onQueryChange: vi.fn(),
    onThemeChange: vi.fn(),
    onDismissQueryError: vi.fn(),
    ...overrides,
  }

  return { ...render(<TopNavBar {...props} />), props }
}

describe('TopNavBar', () => {
  it('does not render view switching tabs', () => {
    renderTopNavBar()

    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.getByRole('textbox', { name: /Search pathogens/ })).toBeDefined()
  })

  it('names search with the same prompt shown to users', () => {
    renderTopNavBar()

    expect(
      screen.getByRole('textbox', {
        name: 'Search pathogens, resistance genes, or drug classes…',
      }),
    ).toBeDefined()
  })

  it('announces informational no-results separately from query failures', () => {
    renderTopNavBar({ noResults: true })

    expect(screen.getByRole('status').textContent).toContain(
      'No results match the current search and filters.',
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps query failures assertive', () => {
    renderTopNavBar({ queryError: 'Database unavailable' })

    expect(screen.getByRole('alert').textContent).toContain('Database unavailable')
    expect(screen.queryByRole('status')).toBeNull()
  })
})
