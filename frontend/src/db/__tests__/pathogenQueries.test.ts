import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed, GraphData, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'
import {
  DEFAULT_GENES_PER_PATHOGEN,
  getDefaultLandingPathogen,
  getPathogenFocusSubgraph,
  perPathogenGeneBudget,
} from '../pathogenQueries'
import { getSuperbugHubs, searchSubgraph } from '../queries'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KLEBSIELLA = 'path_klebsiella_pneumoniae'
const ECOLI = 'path_escherichia_coli'
const CITROBACTER = 'path_citrobacter_freundii'
const KPC_2 = 'gene_aro3002312'
const OXA_48 = 'gene_aro3000002'

function filters(overrides: Partial<QueryFilters>): QueryFilters {
  return { ...DEFAULT_QUERY_FILTERS, ...overrides }
}

const LENIENT = filters({ priorityOnly: false, minPrevalence: 0, includeStrictVariants: true })

function nodeIds(data: GraphData): string[] {
  return data.nodes.map((node) => node.id).sort()
}

function relIds(data: GraphData, type: string): string[] {
  return data.rels
    .filter((rel) => rel.type === type)
    .map((rel) => rel.id)
    .sort()
}

beforeEach(async () => {
  resetRelateForTests()
  configureRelateInit(initRelateNode)
  await hydrateDatabase(fixture)
})

afterEach(() => {
  resetRelateForTests()
})

describe('perPathogenGeneBudget', () => {
  it('gives one pathogen the default budget at the 100 tier and scales with the tier', () => {
    expect(DEFAULT_GENES_PER_PATHOGEN).toBe(20)
    expect(perPathogenGeneBudget(filters({ maxNodes: 100 }), 1)).toBe(20)
    expect(perPathogenGeneBudget(filters({ maxNodes: 500 }), 1)).toBe(100)
  })

  it('splits the tier budget with a floor of ten genes and honors overrides', () => {
    expect(perPathogenGeneBudget(filters({ maxNodes: 100 }), 6)).toBe(10)
    expect(perPathogenGeneBudget(filters({ maxNodes: 1000 }), 4)).toBe(50)
    expect(perPathogenGeneBudget(filters({ maxNodes: 'max' }), 2)).toBeGreaterThan(1_000_000)
    expect(perPathogenGeneBudget(DEFAULT_QUERY_FILTERS, 3, 2)).toBe(2)
  })
})

describe('getDefaultLandingPathogen', () => {
  it('prefers Klebsiella pneumoniae when it has matching genes', async () => {
    await expect(getDefaultLandingPathogen(DEFAULT_QUERY_FILTERS)).resolves.toEqual({
      id: KLEBSIELLA,
      name: 'Klebsiella pneumoniae',
    })
    await expect(getDefaultLandingPathogen(LENIENT)).resolves.toMatchObject({ id: KLEBSIELLA })
  })

  it('falls back to the alphabetically first pathogen when nothing matches', async () => {
    const result = await getDefaultLandingPathogen(
      filters({ minPrevalence: 99, priorityOnly: false }),
    )
    expect(result).toEqual({ id: CITROBACTER, name: 'Citrobacter freundii' })
  })
})

describe('getPathogenFocusSubgraph', () => {
  it('focuses one pathogen with its genes, drug classes, and mechanisms', async () => {
    const result = await getPathogenFocusSubgraph([KLEBSIELLA], DEFAULT_QUERY_FILTERS)

    expect(result.truncated).toBe(false)
    expect(nodeIds(result.data)).toEqual(
      [
        KLEBSIELLA,
        KPC_2,
        'drug_carbapenem',
        'drug_cephalosporin',
        'drug_monobactam',
        'mech_antibiotic_inactivation',
      ].sort(),
    )
    expect(relIds(result.data, 'HARBORS')).toEqual([`${KLEBSIELLA}|HARBORS|${KPC_2}`])
    expect(relIds(result.data, 'CONFERS_RESISTANCE_TO')).toHaveLength(3)
    expect(relIds(result.data, 'USES_MECHANISM')).toHaveLength(1)
  })

  it('keeps every bridge between compared pathogens even when a gene ranks low for one', async () => {
    const result = await getPathogenFocusSubgraph([KLEBSIELLA, ECOLI], LENIENT, 1)

    // With a budget of one gene, Klebsiella keeps KPC-2 (12.5%) and E. coli keeps KPC-2 (3.2%),
    // so OXA-48 is dropped from both, yet the E. coli -> KPC-2 bridge must still exist.
    expect(relIds(result.data, 'HARBORS')).toEqual(
      [`${ECOLI}|HARBORS|${KPC_2}`, `${KLEBSIELLA}|HARBORS|${KPC_2}`].sort(),
    )
    expect(result.truncated).toBe(true)
  })

  it('adds a cross-pathogen edge to a gene that ranked outside the other pathogen budget', async () => {
    const result = await getPathogenFocusSubgraph([ECOLI, CITROBACTER], LENIENT, 1)

    // E. coli ranks KPC-2 (3.2) above OXA-48 (0.12); Citrobacter only has OXA-48 (4.2). The
    // Citrobacter -> OXA-48 edge pulls OXA-48 in, and the E. coli -> OXA-48 bridge is added.
    expect(relIds(result.data, 'HARBORS')).toEqual(
      [
        `${ECOLI}|HARBORS|${KPC_2}`,
        `${ECOLI}|HARBORS|${OXA_48}`,
        `${CITROBACTER}|HARBORS|${OXA_48}`,
      ].sort(),
    )
  })

  it('retains a pathogen with no HARBORS matching the filters', async () => {
    const result = await getPathogenFocusSubgraph([ECOLI], DEFAULT_QUERY_FILTERS)

    expect(nodeIds(result.data)).toEqual([ECOLI])
    expect(result.data.rels).toEqual([])
    expect(result.truncated).toBe(false)
  })

  it('retains every selected pathogen in a comparison', async () => {
    const result = await getPathogenFocusSubgraph([KLEBSIELLA, ECOLI], DEFAULT_QUERY_FILTERS)

    expect(nodeIds(result.data)).toContain(ECOLI)
    expect(nodeIds(result.data)).toContain(KLEBSIELLA)
  })

  it('rejects empty and unknown selections, with no cap on how many are compared', async () => {
    await expect(getPathogenFocusSubgraph([], DEFAULT_QUERY_FILTERS)).rejects.toThrow(
      'Select at least 1 pathogen',
    )
    // Seven selectors pass the count check and only fail on being unknown names.
    await expect(
      getPathogenFocusSubgraph(['a', 'b', 'c', 'd', 'e', 'f', 'g'], DEFAULT_QUERY_FILTERS),
    ).rejects.toThrow('Pathogen not found: a, b, c, d, e, f, g')
    await expect(getPathogenFocusSubgraph(['path_missing'], DEFAULT_QUERY_FILTERS)).rejects.toThrow(
      'Pathogen not found: path_missing',
    )
  })
})

describe('mechanism attachment across query types', () => {
  it('loads mechanisms for search results after limiting', async () => {
    const result = await searchSubgraph('KPC-2', DEFAULT_QUERY_FILTERS)

    expect(nodeIds(result.data)).toContain('mech_antibiotic_inactivation')
    expect(relIds(result.data, 'USES_MECHANISM')).toHaveLength(1)
  })

  it('loads mechanisms for superbug hubs after limiting', async () => {
    const result = await getSuperbugHubs(DEFAULT_QUERY_FILTERS)

    expect(nodeIds(result.data)).toContain('mech_antibiotic_inactivation')
    expect(result.truncated).toBe(false)
  })
})
