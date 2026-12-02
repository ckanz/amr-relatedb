export interface Pathogen {
  id: string
  name: string
  isPriority: boolean
  geneCount: number
}

export interface GeneModel {
  modelId: string
  modelName: string
  modelType: string | null
}

export interface ResistanceGene {
  id: string
  aroAccession: string
  name: string
  geneFamily: string
  cvtermId: string
  shortName: string
  models: GeneModel[]
}

export interface DrugClass {
  id: string
  name: string
}

export interface Mechanism {
  id: string
  name: string
}

export interface HarborsEdge {
  from: string
  to: string
  perfectPct: number | null
  perfectSource: string | null
  perfectChromosomePct: number | null
  perfectPlasmidPct: number | null
  perfectWgsPct: number | null
  perfectGenomicIslandPct: number | null
  strictVariantPct: number | null
  strictVariantSource: string | null
  strictVariantChromosomePct: number | null
  strictVariantPlasmidPct: number | null
  strictVariantWgsPct: number | null
  strictVariantGenomicIslandPct: number | null
}

export interface ConfersResistanceEdge {
  from: string
  to: string
}

export interface UsesMechanismEdge {
  from: string
  to: string
}

export interface SeedCounts {
  pathogens: number
  genes: number
  drugClasses: number
  mechanisms: number
  harbors: number
  confersResistance: number
  usesMechanism: number
}

export interface SeedMetadata {
  cardVersion: string
  prevalenceVersion: string
  retrievedAt: string
  priorityPathogens: string[]
  counts: SeedCounts
  skippedPrevalenceAccessions: string[]
}

export interface AmrSeed {
  metadata: SeedMetadata
  pathogens: Pathogen[]
  genes: ResistanceGene[]
  drugClasses: DrugClass[]
  mechanisms: Mechanism[]
  harbors: HarborsEdge[]
  confersResistance: ConfersResistanceEdge[]
  usesMechanism: UsesMechanismEdge[]
}

export type LayoutMode = 'forceDirected' | 'hierarchical' | 'circular'

/** Selectable graph-size tier; `'max'` removes the practical row caps. */
export type MaxNodesOption = 100 | 250 | 500 | 1000 | 'max'

export const MAX_NODES_OPTIONS = [100, 250, 500, 1000, 'max'] as const

export const DEFAULT_MAX_NODES: MaxNodesOption = 100

export interface GraphDisplayOptions {
  /** Shows `:DrugClass` nodes and `:CONFERS_RESISTANCE_TO` edges. */
  showDrugClasses: boolean
  /** Shows `:Mechanism` nodes and `:USES_MECHANISM` edges. */
  showMechanisms: boolean
  /** Restricts `:HARBORS` edges to plasmid-borne measurements under the active filters. */
  plasmidOnly: boolean
  /** Clusters resistance genes by `geneFamily` in supported layouts. */
  groupByGeneFamily: boolean
  /** Pins pathogens to deterministic anchor positions in the force-directed layout. */
  pinPathogens: boolean
}

export const DEFAULT_GRAPH_DISPLAY_OPTIONS: GraphDisplayOptions = {
  showDrugClasses: true,
  showMechanisms: false,
  plasmidOnly: false,
  groupByGeneFamily: false,
  pinPathogens: true,
}

export interface QueryFilters {
  priorityOnly: boolean
  minPrevalence: number
  includeStrictVariants: boolean
  maxNodes: MaxNodesOption
}

export const DEFAULT_QUERY_FILTERS: QueryFilters = {
  priorityOnly: true,
  minPrevalence: 0.25,
  includeStrictVariants: false,
  maxNodes: DEFAULT_MAX_NODES,
}

export const MIN_PREVALENCE_OPTIONS = [0, 0.25, 1, 5] as const

export type NodeLabel = 'Pathogen' | 'ResistanceGene' | 'DrugClass' | 'Mechanism'

export const LABEL_COLORS: Record<NodeLabel, string> = {
  Pathogen: '#E53935',
  ResistanceGene: '#FB8C00',
  DrugClass: '#1E88E5',
  Mechanism: '#00897B',
}

export interface RelateWireNode {
  id: number
  kind: 'node'
  labels: string[]
  properties: Record<string, unknown>
}

export interface RelateWireRelationship {
  id: number
  kind: 'relationship'
  type?: string
  start_node: number
  end_node: number
  properties: Record<string, unknown>
}

export interface RelateEnvelope<Row> {
  columns: string[]
  rows: Row[]
  stats: Record<string, unknown>
  error: string | null
  elapsed_ms: number
}

export type RelateQueryResult<Row> = Omit<RelateEnvelope<Row>, 'error'> & {
  error: null
}

export interface GraphNode {
  id: string
  label: NodeLabel
  properties: Record<string, unknown>
}

export interface GraphRel {
  id: string
  from: string
  to: string
  type: string
  properties: Record<string, unknown>
}

export interface GraphData {
  nodes: GraphNode[]
  rels: GraphRel[]
}
