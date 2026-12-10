// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
    viewMode: 'canvas',
    onQueryChange: vi.fn(),
    onThemeChange: vi.fn(),
    onViewModeChange: vi.fn(),
    onDismissQueryError: vi.fn(),
    ...overrides,
  }

  return { ...render(<TopNavBar {...props} />), props }
}

describe('TopNavBar view switcher', () => {
  it('renders Canvas and Atlas tabs with Canvas active by default', () => {
    renderTopNavBar()

    expect(screen.getByRole('tab', { name: 'Canvas' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Atlas' }).getAttribute('aria-selected')).toBe('false')
  })

  it('can hide the view tabs while preserving the view-mode API', () => {
    renderTopNavBar({ showViewSwitcher: false })

    expect(screen.queryByRole('tab', { name: 'Canvas' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Atlas' })).toBeNull()
    expect(screen.getByRole('textbox', { name: /Search pathogens/ })).toBeDefined()
  })

  it('marks Atlas active when it is the selected view', () => {
    renderTopNavBar({ viewMode: 'atlas' })

    expect(screen.getByRole('tab', { name: 'Canvas' }).getAttribute('aria-selected')).toBe('false')
    expect(screen.getByRole('tab', { name: 'Atlas' }).getAttribute('aria-selected')).toBe('true')
  })

  it('invokes the view mode callback with the selected tab', async () => {
    const user = userEvent.setup()
    const onViewModeChange = vi.fn()
    const { props, rerender } = renderTopNavBar({ onViewModeChange })

    await user.click(screen.getByRole('tab', { name: 'Atlas' }))
    expect(onViewModeChange).toHaveBeenCalledWith('atlas')

    rerender(<TopNavBar {...props} viewMode="atlas" />)
    await user.click(screen.getByRole('tab', { name: 'Canvas' }))
    expect(onViewModeChange).toHaveBeenCalledWith('canvas')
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

  it('disables both view tabs while the app is disabled', async () => {
    const user = userEvent.setup()
    const onViewModeChange = vi.fn()
    renderTopNavBar({ disabled: true, onViewModeChange })

    const canvasTab = screen.getByRole('tab', { name: 'Canvas' })
    const atlasTab = screen.getByRole('tab', { name: 'Atlas' })
    expect(canvasTab.getAttribute('aria-disabled')).toBe('true')
    expect(atlasTab.getAttribute('aria-disabled')).toBe('true')

    await user.click(atlasTab)
    expect(onViewModeChange).not.toHaveBeenCalled()
  })
})
