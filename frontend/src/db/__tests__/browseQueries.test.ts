import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, GraphData, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import {
  getHubSubgraph,
  getResistancePathway,
  listBrowseEntities,
} from '../browseQueries'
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
const CARBAPENEM = 'drug_carbapenem'
const CEPHALOSPORIN = 'drug_cephalosporin'
const INACTIVATION = 'mech_antibiotic_inactivation'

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

describe('listBrowseEntities', () => {
  it('lists matching Pathogen genes, excludes zero-gene hubs, and orders deterministically', async () => {
    const priorityOnly = await listBrowseEntities('Pathogen', DEFAULT_QUERY_FILTERS)
    const all = await listBrowseEntities('Pathogen', filters({ priorityOnly: false }))

    expect(priorityOnly).toEqual([
      {
        id: KLEBSIELLA,
        name: 'Klebsiella pneumoniae',
        label: 'Pathogen',
        geneCount: 1,
        plasmidBorneCount: 1,
        isPriority: true,
      },
    ])
    expect(priorityOnly.map((entity) => entity.id)).not.toContain(ECOLI)
    expect(all.map((entity) => entity.id)).toEqual([CITROBACTER, KLEBSIELLA])
    expect(all.map((entity) => entity.id)).not.toContain(ECOLI)
    expect(all[0]).toMatchObject({ isPriority: false, plasmidBorneCount: 0 })
  })

  it('counts DrugClass genes only when a pathogen passing the filters harbors them', async () => {
    const priorityOnly = await listBrowseEntities('DrugClass', DEFAULT_QUERY_FILTERS)
    const all = await listBrowseEntities('DrugClass', filters({ priorityOnly: false }))

    expect(priorityOnly.map((entity) => entity.id)).toEqual([
      CARBAPENEM,
      CEPHALOSPORIN,
      'drug_monobactam',
    ])
    expect(priorityOnly.every((entity) => !entity.isPriority)).toBe(true)
    expect(all[0]).toEqual({
      id: CARBAPENEM,
      name: 'carbapenem',
      label: 'DrugClass',
      geneCount: 2,
      plasmidBorneCount: 1,
      isPriority: false,
    })
  })

  it('counts Mechanism genes and omits mechanisms with no matching genes', async () => {
    const priorityOnly = await listBrowseEntities('Mechanism', DEFAULT_QUERY_FILTERS)
    const all = await listBrowseEntities('Mechanism', filters({ priorityOnly: false }))

    expect(priorityOnly).toEqual([
      {
        id: INACTIVATION,
        name: 'antibiotic inactivation',
        label: 'Mechanism',
        geneCount: 1,
        plasmidBorneCount: 1,
        isPriority: false,
      },
    ])
    expect(all.map((entity) => entity.id)).toEqual(['mech_antibiotic_efflux', INACTIVATION])
    expect(all[0]).toMatchObject({ geneCount: 1, plasmidBorneCount: 0 })
  })

  it('switches directory and plasmid counts to strict-variant prevalence', async () => {
    const strictAll = filters({
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    const pathogens = await listBrowseEntities('Pathogen', strictAll)
    const drugs = await listBrowseEntities('DrugClass', strictAll)

    expect(pathogens.map((entity) => entity.id)).toEqual([ECOLI, CITROBACTER, KLEBSIELLA])
    expect(pathogens[0]).toMatchObject({ geneCount: 2, plasmidBorneCount: 1 })
    expect(drugs[0]).toMatchObject({
      id: CARBAPENEM,
      geneCount: 2,
      plasmidBorneCount: 2,
    })
  })

  it('agrees with Pathogen node details under identical filters', async () => {
    const strictAll = filters({
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    const directory = await listBrowseEntities('Pathogen', strictAll)
    const details = await getNodeDetails(ECOLI, 'Pathogen', strictAll)

    expect(directory.find((entity) => entity.id === ECOLI)?.geneCount).toBe(
      details.harbors.matching,
    )
  })
})

describe('getHubSubgraph', () => {
  it('retains the hub with one node query when no relationships match', async () => {
    const result = await getHubSubgraph(ECOLI, 'Pathogen', DEFAULT_QUERY_FILTERS)

    expect(nodeIds(result.data)).toEqual([ECOLI])
    expect(result.data.rels).toEqual([])
    expect(result.truncated).toBe(false)
  })

  it('honors an explicit expansion budget of 1', async () => {
    const result = await getHubSubgraph(
      KLEBSIELLA,
      'Pathogen',
      filters({ maxNodes: 1000 }),
      1,
    )

    expect(nodeIds(result.data).sort()).toEqual([KLEBSIELLA, KPC_GENE].sort())
    expect(relIds(result.data)).toEqual([`${KLEBSIELLA}|HARBORS|${KPC_GENE}`])
    expect(result.truncated).toBe(true)
    expectUniqueIds(result.data)
  })
})

describe('getResistancePathway', () => {
  it('returns the selected pathway and all attached mechanisms', async () => {
    const result = await getResistancePathway(KLEBSIELLA, CARBAPENEM, DEFAULT_QUERY_FILTERS)

    expect(result.pathwayFound).toBe(true)
    expect(result.truncated).toBe(false)
    expect(nodeIds(result.data).sort()).toEqual(
      [KLEBSIELLA, KPC_GENE, CARBAPENEM, INACTIVATION].sort(),
    )
    expect(relIds(result.data).sort()).toEqual(
      [
        `${KLEBSIELLA}|HARBORS|${KPC_GENE}`,
        `${KPC_GENE}|CONFERS_RESISTANCE_TO|${CARBAPENEM}`,
        `${KPC_GENE}|USES_MECHANISM|${INACTIVATION}`,
      ].sort(),
    )
    expectUniqueIds(result.data)
  })

  it('returns only the two endpoints when no pathway exists', async () => {
    const result = await getResistancePathway(
      CITROBACTER,
      CEPHALOSPORIN,
      filters({ priorityOnly: false }),
    )

    expect(result).toMatchObject({ pathwayFound: false, truncated: false })
    expect(nodeIds(result.data).sort()).toEqual([CITROBACTER, CEPHALOSPORIN].sort())
    expect(result.data.rels).toEqual([])
  })

  it('honors an explicit pathway limit of 1 and reports truncation', async () => {
    const result = await getResistancePathway(
      KLEBSIELLA,
      CARBAPENEM,
      filters({ maxNodes: 1000 }),
      1,
    )

    expect(result.pathwayFound).toBe(true)
    expect(result.truncated).toBe(true)
    expect(relIds(result.data)).toContain(`${KPC_GENE}|USES_MECHANISM|${INACTIVATION}`)
    expectUniqueIds(result.data)
  })
})

describe('Browse directory real-seed timing', () => {
  it('logs elapsed_ms once for each dimension on the configured seed', async () => {
    const seed = JSON.parse(
      readFileSync(new URL('../../../public/data/amr_seed.json', import.meta.url), 'utf8'),
    ) as AmrSeed
    await hydrateDatabase(seed)

    for (const dimension of ['Pathogen', 'DrugClass', 'Mechanism'] as const) {
      const startedAt = performance.now()
      const result = await listBrowseEntities(dimension, DEFAULT_QUERY_FILTERS)
      const elapsedMs = performance.now() - startedAt
      console.info(`Browse ${dimension} directory elapsed_ms: ${elapsedMs.toFixed(1)}`)
      expect(result.length).toBeGreaterThan(0)
    }
  }, 60_000)
})
