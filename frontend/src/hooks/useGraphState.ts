import { useCallback, useReducer } from 'react'
import type { GraphData, GraphNode, GraphRel } from '../types/amr'

export interface GraphState {
  nodes: Map<string, GraphNode>
  relationships: Map<string, GraphRel>
  selectedNodeId: string | null
}

export type GraphStateAction =
  | { type: 'replace'; data: GraphData }
  | { type: 'merge'; data: GraphData }
  | { type: 'clear' }
  | { type: 'select'; nodeId: string | null }

export function createInitialGraphState(): GraphState {
  return {
    nodes: new Map(),
    relationships: new Map(),
    selectedNodeId: null,
  }
}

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

export type GraphStateApi = ReturnType<typeof useGraphState>
