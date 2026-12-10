// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import { WorkspaceHeading } from '../WorkspaceHeading'

afterEach(cleanup)

describe('WorkspaceHeading', () => {
  it('shows a neutral title while the landing view is still resolving', () => {
    render(
      <WorkspaceHeading activeQuery={null} viewMode="canvas" nodeCount={0} relationshipCount={0} />,
    )

    expect(screen.getByText('Loading view…')).toBeDefined()
    expect(screen.queryByText('Superbug Hubs')).toBeNull()
  })

  it('uses singular graph counts for one node and one relationship', () => {
    render(
      <WorkspaceHeading
        activeQuery={DEFAULT_ACTIVE_QUERY}
        viewMode="canvas"
        nodeCount={1}
        relationshipCount={1}
      />,
    )

    expect(screen.getByText('1 node')).toBeDefined()
    expect(screen.getByText('1 relationship')).toBeDefined()
  })

  it('uses plural graph counts for zero and multiple values', () => {
    render(
      <WorkspaceHeading
        activeQuery={DEFAULT_ACTIVE_QUERY}
        viewMode="canvas"
        nodeCount={2}
        relationshipCount={0}
      />,
    )

    expect(screen.getByText('2 nodes')).toBeDefined()
    expect(screen.getByText('0 relationships')).toBeDefined()
  })

  it('shows visible vs loaded counts when a layer hides elements', () => {
    render(
      <WorkspaceHeading
        activeQuery={DEFAULT_ACTIVE_QUERY}
        viewMode="canvas"
        nodeCount={38}
        relationshipCount={50}
        visibleNodeCount={24}
        visibleRelationshipCount={1}
      />,
    )

    expect(screen.getByText('24 nodes visible · 38 loaded')).toBeDefined()
    expect(screen.getByText('1 relationship visible · 50 loaded')).toBeDefined()
  })

  it('keeps the plain copy when nothing is hidden', () => {
    render(
      <WorkspaceHeading
        activeQuery={DEFAULT_ACTIVE_QUERY}
        viewMode="canvas"
        nodeCount={5}
        relationshipCount={4}
        visibleNodeCount={5}
        visibleRelationshipCount={4}
      />,
    )

    expect(screen.getByText('5 nodes')).toBeDefined()
    expect(screen.getByText('4 relationships')).toBeDefined()
  })

  it('points canvas users to the Inspector instead of double-click', () => {
    render(
      <WorkspaceHeading
        activeQuery={DEFAULT_ACTIVE_QUERY}
        viewMode="canvas"
        nodeCount={3}
        relationshipCount={2}
      />,
    )

    expect(
      screen.getByText('Select a node to inspect it and expand its neighbors.'),
    ).toBeDefined()
    // Double-click no longer does anything on the canvas, so the copy must not hint at it.
    expect(screen.queryByText(/double-click/i)).toBeNull()
  })
})
