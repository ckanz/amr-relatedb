import { useCallback, useReducer } from 'react'
import type { GraphData, GraphNode, GraphRel } from '../types/amr'

/** Domain entities indexed by stable ID, plus the currently selected node. */
export interface GraphState {
  nodes: Map<string, GraphNode>
  relationships: Map<string, GraphRel>
  selectedNodeId: string | null
}

/** State transitions for replacing query results, merging expansions, clearing, and selection. */
export type GraphStateAction =
  | { type: 'replace'; data: GraphData }
  | { type: 'merge'; data: GraphData }
  | { type: 'clear' }
  | { type: 'select'; nodeId: string | null }

/** Creates fresh maps so separate reducer initializations never share mutable state. */
export function createInitialGraphState(): GraphState {
  return {
    nodes: new Map(),
    relationships: new Map(),
    selectedNodeId: null,
  }
}

/**
 * Applies graph transitions immutably. Replacement drops selection when its node is
 * absent; merges retain existing entity snapshots and the current selection.
 */
export function graphStateReducer(state: GraphState, action: GraphStateAction): GraphState {
  switch (action.type) {
    case 'replace': {
      const nodes = new Map(action.data.nodes.map((node) => [node.id, node]))
      const relationships = new Map(action.data.rels.map((rel) => [rel.id, rel]))
      const selectedNodeId =
        state.selectedNodeId !== null && nodes.has(state.selectedNodeId)
          ? state.selectedNodeId
          : null

      return { nodes, relationships, selectedNodeId }
    }
    case 'merge': {
      const nodes = new Map(state.nodes)
      const relationships = new Map(state.relationships)

      for (const node of action.data.nodes) {
        if (!nodes.has(node.id)) {
          nodes.set(node.id, node)
        }
      }
      for (const rel of action.data.rels) {
        if (!relationships.has(rel.id)) {
          relationships.set(rel.id, rel)
        }
      }

      return { ...state, nodes, relationships }
    }
    case 'clear':
      return createInitialGraphState()
    case 'select':
      return { ...state, selectedNodeId: action.nodeId }
  }
}

/** Provides graph state with stable callbacks for replacement, expansion, clearing, and selection. */
export function useGraphState() {
  const [state, dispatch] = useReducer(graphStateReducer, undefined, createInitialGraphState)

  const replace = useCallback((data: GraphData) => {
    dispatch({ type: 'replace', data })
  }, [])
  const merge = useCallback((data: GraphData) => {
    dispatch({ type: 'merge', data })
  }, [])
  const clear = useCallback(() => {
    dispatch({ type: 'clear' })
  }, [])
  const setSelectedNodeId = useCallback((nodeId: string | null) => {
    dispatch({ type: 'select', nodeId })
  }, [])

  return { ...state, replace, merge, clear, setSelectedNodeId }
}

/** Public state and stable callbacks returned by `useGraphState`. */
export type GraphStateApi = ReturnType<typeof useGraphState>
