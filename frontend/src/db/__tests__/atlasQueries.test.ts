import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, GraphData, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import {
  getAtlasCardGraph,
  getAtlasDimensionCounts,
  getAtlasDirectory,
  getFullHubSubgraph,
} from '../atlasQueries'
import { getNodeDetails } from '../queries'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KLEBSIELLA = 'path_klebsiella_pneumoniae'
const ECOLI = 'path_escherichia_coli'
const CITROBACTER = 'path_citrobacter_freundii'
const KPC_GENE = 'gene_aro3002312'
const OXA_GENE = 'gene_aro3000002'

function filters(overrides: Partial<QueryFilters>): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, ...overrides }
}

function hubIds(page: { items: Array<{ id: string }> }): string[] {
  return page.items.map((hub) => hub.id)
}

function expectUniqueIds(data: GraphData): void {
  expect(new Set(data.nodes.map((node) => node.id)).size).toBe(data.nodes.length)
  expect(new Set(data.rels.map((rel) => rel.id)).size).toBe(data.rels.length)
}

beforeEach(async () => {
  resetRelateForTests()
  configureRelateInit(initRelateNode)
  await hydrateDatabase(fixture)
})

afterEach(() => {
  resetRelateForTests()
})

describe('getAtlasDirectory', () => {
  it('summarizes Pathogen hubs with distinct matching genes and plasmid shares', async () => {
    const result = await getAtlasDirectory('Pathogen', DEFAULT_QUERY_FILTERS)

    expect(result).toEqual({
      items: [
        {
          id: KLEBSIELLA,
          name: 'Klebsiella pneumoniae',
          label: 'Pathogen',
          isPriority: true,
          geneCount: 1,
          plasmidBorneCount: 1,
          plasmidSharePct: 100,
        },
        {
          id: ECOLI,
          name: 'Escherichia coli',
          label: 'Pathogen',
          isPriority: true,
          geneCount: 0,
          plasmidBorneCount: 0,
          plasmidSharePct: 0,
        },
      ],
      totalCount: 2,
      page: 1,
      pageSize: 12,
      totalPages: 1,
    })
  })

  it('counts DrugClass genes only when a matching pathogen harbors them', async () => {
    const result = await getAtlasDirectory(
      'DrugClass',
      filters({ priorityOnly: false }),
      { sortBy: 'name' },
    )

    expect(result.items).toEqual([
      {
        id: 'drug_carbapenem',
        name: 'carbapenem',
        label: 'DrugClass',
        isPriority: false,
        geneCount: 2,
        plasmidBorneCount: 1,
        plasmidSharePct: 50,
      },
      {
        id: 'drug_cephalosporin',
        name: 'cephalosporin',
        label: 'DrugClass',
        isPriority: false,
        geneCount: 1,
        plasmidBorneCount: 1,
        plasmidSharePct: 100,
      },
      {
        id: 'drug_monobactam',
        name: 'monobactam',
        label: 'DrugClass',
        isPriority: false,
        geneCount: 1,
        plasmidBorneCount: 1,
        plasmidSharePct: 100,
      },
    ])
  })

  it('counts Mechanism genes only when a matching pathogen harbors them', async () => {
    const result = await getAtlasDirectory(
      'Mechanism',
      filters({ priorityOnly: false }),
      { sortBy: 'name' },
    )

    expect(result.items).toEqual([
      {
        id: 'mech_antibiotic_efflux',
        name: 'antibiotic efflux',
        label: 'Mechanism',
        isPriority: false,
        geneCount: 1,
        plasmidBorneCount: 0,
        plasmidSharePct: 0,
      },
      {
        id: 'mech_antibiotic_inactivation',
        name: 'antibiotic inactivation',
        label: 'Mechanism',
        isPriority: false,
        geneCount: 1,
        plasmidBorneCount: 1,
        plasmidSharePct: 100,
      },
    ])
  })

  it('removes non-priority Pathogen hubs and their gene contributions by default', async () => {
    const pathogens = await getAtlasDirectory('Pathogen', DEFAULT_QUERY_FILTERS)
    const drugs = await getAtlasDirectory('DrugClass', DEFAULT_QUERY_FILTERS, {
      filterText: 'carbapenem',
    })
    const mechanisms = await getAtlasDirectory('Mechanism', DEFAULT_QUERY_FILTERS, {
      filterText: 'efflux',
    })

    expect(hubIds(pathogens)).not.toContain(CITROBACTER)
    expect(drugs.items[0]).toMatchObject({ geneCount: 1, plasmidBorneCount: 1 })
    expect(mechanisms.items[0]).toMatchObject({ geneCount: 0, plasmidBorneCount: 0 })
  })

  it('switches gene and plasmid counts to strict-variant prevalence', async () => {
    const result = await getAtlasDirectory(
      'Pathogen',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
      { filterText: 'Escherichia' },
    )

    expect(result.items[0]).toMatchObject({
      id: ECOLI,
      geneCount: 2,
      plasmidBorneCount: 1,
      plasmidSharePct: 50,
    })
  })

  it('uses active-variant plasmid values for DrugClass shares', async () => {
    const result = await getAtlasDirectory(
      'DrugClass',
      filters({ priorityOnly: false, minPrevalence: 0 }),
      { filterText: 'carbapenem' },
    )

    expect(result.items[0]).toMatchObject({
      geneCount: 2,
      plasmidBorneCount: 2,
      plasmidSharePct: 100,
    })
  })

  it('sorts by gene count, plasmid count, and case-insensitive name deterministically', async () => {
    const strictAll = filters({
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    const byGenes = await getAtlasDirectory('Pathogen', strictAll, { sortBy: 'geneCount' })
    const byPlasmids = await getAtlasDirectory('Pathogen', strictAll, {
      sortBy: 'plasmidCount',
    })
    const byName = await getAtlasDirectory('Pathogen', strictAll, { sortBy: 'name' })

    expect(hubIds(byGenes)).toEqual([ECOLI, CITROBACTER, KLEBSIELLA])
    expect(hubIds(byPlasmids)).toEqual([ECOLI, KLEBSIELLA, CITROBACTER])
    expect(hubIds(byName)).toEqual([CITROBACTER, ECOLI, KLEBSIELLA])
  })

  it('trims filterText and applies it case-insensitively to counts and pages', async () => {
    const result = await getAtlasDirectory(
      'Pathogen',
      filters({ priorityOnly: false }),
      { filterText: '  COLI  ', pageSize: 2 },
    )

    expect(hubIds(result)).toEqual([ECOLI])
    expect(result.totalCount).toBe(1)
    expect(result.totalPages).toBe(1)
  })

  it('paginates with pageSize 2 and clamps low and high page numbers', async () => {
    const all = filters({ priorityOnly: false })
    const first = await getAtlasDirectory('Pathogen', all, {
      sortBy: 'name',
      page: 0,
      pageSize: 2,
    })
    const second = await getAtlasDirectory('Pathogen', all, {
      sortBy: 'name',
      page: 2,
      pageSize: 2,
    })
    const clamped = await getAtlasDirectory('Pathogen', all, {
      sortBy: 'name',
      page: 99,
      pageSize: 2,
    })

    expect(hubIds(first)).toEqual([CITROBACTER, ECOLI])
    expect(first).toMatchObject({ page: 1, pageSize: 2, totalCount: 3, totalPages: 2 })
    expect(hubIds(second)).toEqual([KLEBSIELLA])
    expect(second.page).toBe(2)
    expect(clamped).toEqual(second)
  })

  it('returns an empty page with zero totals when no hub matches', async () => {
    const result = await getAtlasDirectory('Mechanism', DEFAULT_QUERY_FILTERS, {
      filterText: 'does not exist',
      page: 8,
    })

    expect(result).toEqual({ items: [], totalCount: 0, page: 1, pageSize: 12, totalPages: 0 })
  })

  it('agrees with Pathogen node details under identical filters', async () => {
    const strictAll = filters({
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    const directory = await getAtlasDirectory('Pathogen', strictAll, {
      filterText: 'Escherichia',
    })
    const details = await getNodeDetails(ECOLI, 'Pathogen', strictAll)

    expect(directory.items[0]?.geneCount).toBe(details.harbors.matching)
    expect(directory.items[0]?.plasmidBorneCount).toBe(details.harbors.plasmidBorne)
  })
})

describe('getAtlasDimensionCounts', () => {
  it('returns all hub counts in one result and honors priorityOnly', async () => {
    await expect(getAtlasDimensionCounts(DEFAULT_QUERY_FILTERS)).resolves.toEqual({
      Pathogen: 2,
      DrugClass: 3,
      Mechanism: 2,
    })
    await expect(
      getAtlasDimensionCounts(filters({ priorityOnly: false, minPrevalence: 0 })),
    ).resolves.toEqual({ Pathogen: 3, DrugClass: 3, Mechanism: 2 })
  })
})

describe('Atlas hub graphs', () => {
  it('bounds and deduplicates card graph relationships while retaining the hub', async () => {
    const result = await getAtlasCardGraph(KLEBSIELLA, 'Pathogen', DEFAULT_QUERY_FILTERS, 1)

    expect(result.nodes.map((node) => node.id).sort()).toEqual([KLEBSIELLA, KPC_GENE].sort())
    expect(result.rels).toHaveLength(1)
    expect(result.rels[0]?.id).toBe(`${KLEBSIELLA}|HARBORS|${KPC_GENE}`)
    expect(result).not.toHaveProperty('relationships')
    expectUniqueIds(result)
  })

  it('bounds DrugClass card graphs to matching gene links', async () => {
    const result = await getAtlasCardGraph(
      'drug_carbapenem',
      'DrugClass',
      filters({ priorityOnly: false }),
      1,
    )

    expect(result.nodes.map((node) => node.id)).toContain('drug_carbapenem')
    expect(result.rels).toHaveLength(1)
    expect(result.rels[0]?.type).toBe('CONFERS_RESISTANCE_TO')
    expectUniqueIds(result)
  })

  it('returns a node-only card graph when filters match zero edges', async () => {
    const result = await getAtlasCardGraph(ECOLI, 'Pathogen', DEFAULT_QUERY_FILTERS)

    expect(result.nodes.map((node) => node.id)).toEqual([ECOLI])
    expect(result.rels).toEqual([])
  })

  it('returns the full filtered hub subgraph with deduplicated entities', async () => {
    const result = await getFullHubSubgraph(
      ECOLI,
      'Pathogen',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(result.nodes.map((node) => node.id).sort()).toEqual(
      [ECOLI, KPC_GENE, OXA_GENE].sort(),
    )
    expect(result.rels.map((rel) => rel.id).sort()).toEqual(
      [`${ECOLI}|HARBORS|${KPC_GENE}`, `${ECOLI}|HARBORS|${OXA_GENE}`].sort(),
    )
    expectUniqueIds(result)
  })

  it('returns a node-only full subgraph when filters match zero edges', async () => {
    const result = await getFullHubSubgraph(
      'mech_antibiotic_efflux',
      'Mechanism',
      DEFAULT_QUERY_FILTERS,
    )

    expect(result.nodes.map((node) => node.id)).toEqual(['mech_antibiotic_efflux'])
    expect(result.rels).toEqual([])
  })
})

describe('Atlas directory real-seed timing', () => {
  it('logs the Pathogen directory query elapsed_ms on the configured seed', async () => {
    const seed = JSON.parse(
      readFileSync(new URL('../../../public/data/amr_seed.json', import.meta.url), 'utf8'),
    ) as AmrSeed
    await hydrateDatabase(seed)

    const startedAt = performance.now()
    const result = await getAtlasDirectory('Pathogen', DEFAULT_QUERY_FILTERS)
    const elapsedMs = performance.now() - startedAt
    console.info(`Atlas Pathogen directory elapsed_ms: ${elapsedMs.toFixed(1)}`)

    expect(result.totalCount).toBe(seed.pathogens.filter((pathogen) => pathogen.isPriority).length)
    expect(result.items.length).toBeGreaterThan(0)
  }, 30_000)
})
