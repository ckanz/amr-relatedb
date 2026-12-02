import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, GraphData, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import {
  expandNodeNeighborhood,
  getNodeDetails,
  getPrevalenceBreakdown,
  getSuperbugHubs,
  searchSubgraph,
} from '../queries'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KPC_GENE = 'gene_aro3002312'
const KLEBSIELLA = 'path_klebsiella_pneumoniae'
const ECOLI = 'path_escherichia_coli'
const CITROBACTER = 'path_citrobacter_freundii'
const LOW_PREVALENCE_EDGE = `${ECOLI}|HARBORS|gene_aro3000002`
const STRICT_ONLY_EDGE = `${ECOLI}|HARBORS|${KPC_GENE}`

function filters(overrides: Partial<QueryFilters>): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, ...overrides }
}

function nodeIds(data: GraphData): string[] {
  return data.nodes.map((node) => node.id)
}

function relIds(data: GraphData): string[] {
  return data.rels.map((rel) => rel.id)
}

function expectUniqueIds(data: GraphData): void {
  expect(new Set(nodeIds(data)).size).toBe(data.nodes.length)
  expect(new Set(relIds(data)).size).toBe(data.rels.length)
}

beforeEach(async () => {
  resetRelateForTests()
  configureRelateInit(initRelateNode)
  await hydrateDatabase(fixture)
})

afterEach(() => {
  resetRelateForTests()
})

describe('searchSubgraph', () => {
  it.each(['klebs', 'KPC'])('returns the KPC-2 pathway for %s', async (term) => {
    const result = await searchSubgraph(term)

    expect(nodeIds(result.data)).toEqual(
      expect.arrayContaining([KLEBSIELLA, KPC_GENE, 'drug_carbapenem']),
    )
    expect(relIds(result.data)).toContain(`${KLEBSIELLA}|HARBORS|${KPC_GENE}`)
    expect(result.truncated).toBe(false)
    expect(result.elapsedMs).toEqual(expect.any(Number))
    expectUniqueIds(result.data)
  })

  it('excludes non-priority pathogens unless priority filtering is disabled', async () => {
    const priorityOnly = await searchSubgraph('citrobacter')
    const allPathogens = await searchSubgraph(
      'citrobacter',
      filters({ priorityOnly: false }),
    )

    expect(priorityOnly.data.nodes).toEqual([])
    expect(priorityOnly.data.rels).toEqual([])
    expect(nodeIds(allPathogens.data)).toContain(CITROBACTER)
  })

  it('excludes low-prevalence edges at 0.25 and includes them at zero', async () => {
    const allAtThreshold = await searchSubgraph('OXA', filters({ priorityOnly: false }))
    const allAtZero = await searchSubgraph(
      'OXA',
      filters({ priorityOnly: false, minPrevalence: 0 }),
    )

    expect(relIds(allAtThreshold.data)).not.toContain(LOW_PREVALENCE_EDGE)
    expect(relIds(allAtZero.data)).toContain(LOW_PREVALENCE_EDGE)
  })

  it('excludes strict-only edges in perfect mode even at zero', async () => {
    const perfect = await searchSubgraph(
      'KPC',
      filters({ priorityOnly: false, minPrevalence: 0 }),
    )
    const strict = await searchSubgraph(
      'KPC',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(relIds(perfect.data)).not.toContain(STRICT_ONLY_EDGE)
    expect(relIds(strict.data)).toContain(STRICT_ONLY_EDGE)
  })

  it('ranks capped results by active prevalence rather than insertion order', async () => {
    const result = await searchSubgraph(
      'OXA',
      filters({ priorityOnly: false, minPrevalence: 0 }),
      1,
    )

    expect(relIds(result.data)).toContain(`${CITROBACTER}|HARBORS|gene_aro3000002`)
    expect(relIds(result.data)).not.toContain(LOW_PREVALENCE_EDGE)
  })

  it('reports truncation when the row count reaches the limit', async () => {
    const result = await searchSubgraph('KPC', DEFAULT_QUERY_FILTERS, 1)

    expect(result.truncated).toBe(true)
    // HARBORS and CONFERS_RESISTANCE_TO for the single pathway, plus its USES_MECHANISM edge.
    expect(result.data.rels).toHaveLength(3)
    expectUniqueIds(result.data)
  })
})

describe('expandNodeNeighborhood', () => {
  it('keeps non-HARBORS neighbors while applying filters to HARBORS', async () => {
    const perfect = await expandNodeNeighborhood(KPC_GENE, 'ResistanceGene')
    const strict = await expandNodeNeighborhood(
      KPC_GENE,
      'ResistanceGene',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(perfect.data.rels.filter((rel) => rel.type === 'CONFERS_RESISTANCE_TO')).toHaveLength(3)
    expect(strict.data.rels.filter((rel) => rel.type === 'CONFERS_RESISTANCE_TO')).toHaveLength(3)
    expect(perfect.data.rels.filter((rel) => rel.type === 'USES_MECHANISM')).toHaveLength(1)
    expect(relIds(perfect.data)).not.toContain(STRICT_ONLY_EDGE)
    expect(relIds(strict.data)).toContain(STRICT_ONLY_EDGE)
    expectUniqueIds(perfect.data)
    expectUniqueIds(strict.data)
  })

  it('returns gene links before HARBORS neighbors ranked by active prevalence', async () => {
    const strictAll = filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true })
    const linksOnly = await expandNodeNeighborhood(KPC_GENE, 'ResistanceGene', strictAll, 4)
    const topPathogen = await expandNodeNeighborhood(KPC_GENE, 'ResistanceGene', strictAll, 5)

    expect(linksOnly.data.rels.map((rel) => rel.type).sort()).toEqual([
      'CONFERS_RESISTANCE_TO',
      'CONFERS_RESISTANCE_TO',
      'CONFERS_RESISTANCE_TO',
      'USES_MECHANISM',
    ])
    expect(relIds(topPathogen.data)).toContain(`${KLEBSIELLA}|HARBORS|${KPC_GENE}`)
    expect(relIds(topPathogen.data)).not.toContain(STRICT_ONLY_EDGE)
  })

  it('ranks a pathogen neighborhood by active prevalence', async () => {
    const result = await expandNodeNeighborhood(
      ECOLI,
      'Pathogen',
      filters({ minPrevalence: 0, includeStrictVariants: true }),
      1,
    )

    expect(relIds(result.data)).toEqual([STRICT_ONLY_EDGE])
    expect(result.truncated).toBe(true)
  })

  it('shows only drug-class genes found in pathogens that pass the filters', async () => {
    const defaults = await expandNodeNeighborhood('drug_carbapenem', 'DrugClass')
    const allPathogens = await expandNodeNeighborhood(
      'drug_carbapenem',
      'DrugClass',
      filters({ priorityOnly: false }),
    )

    expect(nodeIds(defaults.data).sort()).toEqual([KPC_GENE, 'drug_carbapenem'].sort())
    expect(relIds(allPathogens.data)).toEqual([
      `${KPC_GENE}|CONFERS_RESISTANCE_TO|drug_carbapenem`,
      'gene_aro3000002|CONFERS_RESISTANCE_TO|drug_carbapenem',
    ])
    expect(nodeIds(allPathogens.data)).not.toContain('gene_aro3000003')
    expectUniqueIds(allPathogens.data)
  })

  it('makes mechanism expansions respond to the filters', async () => {
    const defaults = await expandNodeNeighborhood('mech_antibiotic_efflux', 'Mechanism')
    const allPathogens = await expandNodeNeighborhood(
      'mech_antibiotic_efflux',
      'Mechanism',
      filters({ priorityOnly: false }),
    )

    expect(defaults.data.nodes).toEqual([])
    expect(nodeIds(allPathogens.data).sort()).toEqual(
      ['gene_aro3000002', 'mech_antibiotic_efflux'].sort(),
    )
  })
})

describe('getSuperbugHubs', () => {
  it('returns filtered pathways for priority hubs', async () => {
    const result = await getSuperbugHubs()

    expect(nodeIds(result.data)).toContain(KLEBSIELLA)
    expect(nodeIds(result.data)).not.toContain(CITROBACTER)
    expect(relIds(result.data)).not.toContain(LOW_PREVALENCE_EDGE)
    expect(relIds(result.data)).not.toContain(STRICT_ONLY_EDGE)
    expectUniqueIds(result.data)
  })

  it('includes all qualifying pathogens when priority filtering is disabled', async () => {
    const result = await getSuperbugHubs(
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(nodeIds(result.data)).toEqual(
      expect.arrayContaining([KLEBSIELLA, ECOLI, CITROBACTER]),
    )
    expect(result.truncated).toBe(false)
    expectUniqueIds(result.data)
  })

  it('splits the pathway budget so every ranked hub appears', async () => {
    const result = await getSuperbugHubs(
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
      3,
    )

    expect(nodeIds(result.data)).toEqual(
      expect.arrayContaining([KLEBSIELLA, ECOLI, CITROBACTER]),
    )
    expect(result.data.rels.filter((rel) => rel.type === 'HARBORS')).toHaveLength(3)
    expect(result.truncated).toBe(true)
    expectUniqueIds(result.data)
  })
})

describe('getNodeDetails', () => {
  it('returns unfiltered neighbor totals and filtered HARBORS counts', async () => {
    const result = await getNodeDetails(KPC_GENE, 'ResistanceGene')

    expect(result.node.id).toBe(KPC_GENE)
    expect(result.node.properties.name).toBe('KPC-2')
    expect(result.neighborCounts).toEqual({
      CONFERS_RESISTANCE_TO: 3,
      USES_MECHANISM: 1,
      HARBORS_in: 2,
    })
    expect(result.harbors).toEqual({ total: 2, matching: 1, plasmidBorne: 1 })
  })

  it('counts threshold and active-mode plasmid matches without changing totals', async () => {
    const atThreshold = await getNodeDetails(
      'gene_aro3000002',
      'ResistanceGene',
      filters({ priorityOnly: false }),
    )
    const allPerfect = await getNodeDetails(
      'gene_aro3000002',
      'ResistanceGene',
      filters({ priorityOnly: false, minPrevalence: 0 }),
    )

    expect(atThreshold.neighborCounts.HARBORS_in).toBe(2)
    expect(atThreshold.harbors).toEqual({ total: 2, matching: 1, plasmidBorne: 0 })
    expect(allPerfect.harbors).toEqual({ total: 2, matching: 2, plasmidBorne: 1 })
  })

  it('counts strict-mode matches separately from perfect matches', async () => {
    const result = await getNodeDetails(
      KPC_GENE,
      'ResistanceGene',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(result.harbors).toEqual({ total: 2, matching: 2, plasmidBorne: 1 })
  })
})

describe('getPrevalenceBreakdown', () => {
  it('returns all prevalence fields for matching KPC-2 pathogens', async () => {
    const result = await getPrevalenceBreakdown(KPC_GENE, 'ResistanceGene')
    const kpc = fixture.harbors.find(
      (edge) => edge.from === KLEBSIELLA && edge.to === KPC_GENE,
    )

    expect(result.totalMatching).toBe(1)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toEqual({
      counterpartId: KLEBSIELLA,
      counterpartName: 'Klebsiella pneumoniae',
      isPriority: true,
      ...Object.fromEntries(
        Object.entries(kpc ?? {}).filter(([key]) => key !== 'from' && key !== 'to'),
      ),
    })
  })

  it('sorts by active prevalence and preserves missing perfect values as null', async () => {
    const result = await getPrevalenceBreakdown(
      KPC_GENE,
      'ResistanceGene',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(result.totalMatching).toBe(2)
    expect(result.rows.map((row) => row.counterpartId)).toEqual([KLEBSIELLA, ECOLI])
    expect(result.rows[1]).toMatchObject({
      counterpartName: 'Escherichia coli',
      perfectPct: null,
      perfectSource: null,
      perfectChromosomePct: null,
      perfectPlasmidPct: null,
      perfectWgsPct: null,
      perfectGenomicIslandPct: null,
      strictVariantPct: 3.2,
      strictVariantSource: 'NCBI Chromosome',
      strictVariantPlasmidPct: 0,
    })
  })

  it('supports pathogen counterparts, limits rows, and retains the total', async () => {
    const result = await getPrevalenceBreakdown(
      ECOLI,
      'Pathogen',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
      1,
    )

    expect(result.totalMatching).toBe(2)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      counterpartId: KPC_GENE,
      counterpartName: 'KPC-2',
      isPriority: true,
      strictVariantPct: 3.2,
      perfectPct: null,
    })
  })
})
