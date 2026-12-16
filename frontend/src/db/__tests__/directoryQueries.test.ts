import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import { getAtlasHubSummaries, type AtlasHubSummary } from '../directoryQueries'
import { getNodeDetails } from '../queries'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KLEBSIELLA = 'path_klebsiella_pneumoniae'
const ECOLI = 'path_escherichia_coli'
const CITROBACTER = 'path_citrobacter_freundii'

function filters(overrides: Partial<QueryFilters>): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, ...overrides }
}

function summaryById(summaries: AtlasHubSummary[], id: string): AtlasHubSummary {
  const summary = summaries.find((candidate) => candidate.id === id)
  if (summary === undefined) {
    throw new Error(`Missing directory summary for ${id}`)
  }
  return summary
}

beforeEach(async () => {
  resetRelateForTests()
  configureRelateInit(initRelateNode)
  await hydrateDatabase(fixture)
})

afterEach(() => {
  resetRelateForTests()
})

describe('getAtlasHubSummaries', () => {
  it('summarizes Pathogen hubs with distinct matching genes and plasmid shares', async () => {
    const result = await getAtlasHubSummaries('Pathogen', DEFAULT_QUERY_FILTERS)

    expect(result).toHaveLength(2)
    expect(summaryById(result, KLEBSIELLA)).toEqual({
      id: KLEBSIELLA,
      name: 'Klebsiella pneumoniae',
      label: 'Pathogen',
      isPriority: true,
      geneCount: 1,
      plasmidBorneCount: 1,
      plasmidSharePct: 100,
    })
    expect(summaryById(result, ECOLI)).toEqual({
      id: ECOLI,
      name: 'Escherichia coli',
      label: 'Pathogen',
      isPriority: true,
      geneCount: 0,
      plasmidBorneCount: 0,
      plasmidSharePct: 0,
    })
  })

  it('counts DrugClass genes only when a matching pathogen harbors them', async () => {
    const result = await getAtlasHubSummaries('DrugClass', filters({ priorityOnly: false }))

    expect(result).toHaveLength(3)
    expect(result).toEqual(
      expect.arrayContaining([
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
      ]),
    )
  })

  it('counts Mechanism genes only when a matching pathogen harbors them', async () => {
    const result = await getAtlasHubSummaries('Mechanism', filters({ priorityOnly: false }))

    expect(result).toHaveLength(2)
    expect(result).toEqual(
      expect.arrayContaining([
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
      ]),
    )
  })

  it('removes non-priority Pathogen hubs and their gene contributions by default', async () => {
    const pathogens = await getAtlasHubSummaries('Pathogen', DEFAULT_QUERY_FILTERS)
    const drugs = await getAtlasHubSummaries('DrugClass', DEFAULT_QUERY_FILTERS)
    const mechanisms = await getAtlasHubSummaries('Mechanism', DEFAULT_QUERY_FILTERS)

    expect(pathogens.map((pathogen) => pathogen.id)).not.toContain(CITROBACTER)
    expect(summaryById(drugs, 'drug_carbapenem')).toMatchObject({
      geneCount: 1,
      plasmidBorneCount: 1,
    })
    expect(summaryById(mechanisms, 'mech_antibiotic_efflux')).toMatchObject({
      geneCount: 0,
      plasmidBorneCount: 0,
    })
  })

  it('switches gene and plasmid counts to strict-variant prevalence', async () => {
    const result = await getAtlasHubSummaries(
      'Pathogen',
      filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true }),
    )

    expect(summaryById(result, ECOLI)).toMatchObject({
      geneCount: 2,
      plasmidBorneCount: 1,
      plasmidSharePct: 50,
    })
  })

  it('uses active-variant plasmid values for DrugClass shares', async () => {
    const result = await getAtlasHubSummaries(
      'DrugClass',
      filters({ priorityOnly: false, minPrevalence: 0 }),
    )

    expect(summaryById(result, 'drug_carbapenem')).toMatchObject({
      geneCount: 2,
      plasmidBorneCount: 2,
      plasmidSharePct: 100,
    })
  })

  it('agrees with Pathogen node details under identical filters', async () => {
    const strictAll = filters({
      priorityOnly: false,
      minPrevalence: 0,
      includeStrictVariants: true,
    })
    const directory = await getAtlasHubSummaries('Pathogen', strictAll)
    const details = await getNodeDetails(ECOLI, 'Pathogen', strictAll)
    const summary = summaryById(directory, ECOLI)

    expect(summary.geneCount).toBe(details.harbors.matching)
    expect(summary.plasmidBorneCount).toBe(details.harbors.plasmidBorne)
  })
})

describe('directory real-seed timing', () => {
  it('logs the Pathogen directory query elapsed_ms on the configured seed', async () => {
    const seed = JSON.parse(
      readFileSync(new URL('../../../public/data/amr_seed.json', import.meta.url), 'utf8'),
    ) as AmrSeed
    await hydrateDatabase(seed)

    const startedAt = performance.now()
    const result = await getAtlasHubSummaries('Pathogen', DEFAULT_QUERY_FILTERS)
    const elapsedMs = performance.now() - startedAt
    console.info(`Pathogen directory elapsed_ms: ${elapsedMs.toFixed(1)}`)

    expect(result).toHaveLength(seed.pathogens.filter((pathogen) => pathogen.isPriority).length)
    expect(result.length).toBeGreaterThan(0)
  }, 30_000)
})
