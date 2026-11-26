// @vitest-environment jsdom
import '../../test/setupDom'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_ACTIVE_QUERY } from '../../queryPresets'
import { WorkspaceHeading } from '../WorkspaceHeading'

afterEach(cleanup)

describe('WorkspaceHeading', () => {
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
})
