export interface Pathogen {
  id: string
  name: string
  isPriority: boolean
  geneCount: number
  drugClassCount: number
  plasmidGeneCount: number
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
  description: string | null
  models: GeneModel[]
}

export interface DrugClass {
  id: string
  name: string
  aroAccession: string | null
  description: string | null
}

export interface Mechanism {
  id: string
  name: string
  aroAccession: string | null
  description: string | null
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

export interface GraphDisplayOptions {
  /** Shows `:Pathogen` nodes. */
  showPathogens: boolean
  /** Shows `:ResistanceGene` nodes. */
  showResistanceGenes: boolean
  /** Shows `:DrugClass` nodes — the "Antibiotics" layer. */
  showDrugClasses: boolean
  /** Shows `:Mechanism` nodes — the "How it resists" layer. */
  showMechanisms: boolean
  /** Shows `:HARBORS` edges between pathogens and genes. */
  showHarbors: boolean
  /** Shows the plasmid-borne `:HARBORS` edges. */
  showPlasmidBorne: boolean
  /** Shows `:CONFERS_RESISTANCE_TO` edges from genes to drug classes. */
  showConfersResistance: boolean
  /** Shows `:USES_MECHANISM` edges from genes to mechanisms. */
  showUsesMechanism: boolean
  /** Restricts `:HARBORS` edges to plasmid-borne measurements under the active filters. */
  plasmidOnly: boolean
}

/**
 * Defaults preserve the long-standing rendering: pathogens, genes, drug classes, and
 * `HARBORS`/`CONFERS_RESISTANCE_TO` relationships visible, with mechanism nodes and
 * their `USES_MECHANISM` relationships hidden until enabled.
 */
export const DEFAULT_GRAPH_DISPLAY_OPTIONS: GraphDisplayOptions = {
  showPathogens: true,
  showResistanceGenes: true,
  showDrugClasses: true,
  showMechanisms: false,
  showHarbors: true,
  showPlasmidBorne: true,
  showConfersResistance: true,
  showUsesMechanism: false,
  plasmidOnly: false,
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
  maxNodes: 100,
}

/**
 * Filters the explorer always uses now that the Refine controls are gone: every
 * relationship, all pathogens (priority and non-priority), strict variants included, and
 * no practical node cap.
 */
export const EXPLORER_QUERY_FILTERS: QueryFilters = {
  priorityOnly: false,
  minPrevalence: 0,
  includeStrictVariants: true,
  maxNodes: 'max',
}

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
