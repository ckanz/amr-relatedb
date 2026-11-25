import { render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { vi } from 'vitest'
import type { GraphStateApi } from '../hooks/useGraphState'
import type { NodeExpansionApi } from '../hooks/useNodeExpansion'
import {
  DEFAULT_QUERY_FILTERS,
  type GraphNode,
  type QueryFilters,
} from '../types/amr'

export interface Deferred<Value> {
  promise: Promise<Value>
  resolve: (value: Value) => void
  reject: (reason?: unknown) => void
}

export function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<Value>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })

  return { promise, resolve, reject }
}

export function makeDefaultFilters(overrides: Partial<QueryFilters> = {}): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, ...overrides }
}

export function makeGraphState(
  nodes: GraphNode[] = [],
  overrides: Partial<GraphStateApi> = {},
): GraphStateApi {
  return {
    nodes: new Map(nodes.map((node) => [node.id, node])),
    relationships: new Map(),
    selectedNodeId: null,
    replace: vi.fn(),
    merge: vi.fn(),
    clear: vi.fn(),
    setSelectedNodeId: vi.fn(),
    ...overrides,
  }
}

export function makeExpansion(
  overrides: Partial<NodeExpansionApi> = {},
): NodeExpansionApi {
  return {
    expand: vi.fn(),
    invalidate: vi.fn(),
    expandingIds: new Set(),
    error: null,
    truncationNotice: null,
    dismissError: vi.fn(),
    dismissTruncationNotice: vi.fn(),
    ...overrides,
  }
}

/** Render a component while retaining the exact props used for assertions/rerenders. */
export function renderWithProps<Props extends object>(
  Component: ComponentType<Props>,
  props: Props,
) {
  return { props, ...render(<Component {...props} />) }
}
