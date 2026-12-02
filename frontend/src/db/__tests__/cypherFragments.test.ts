import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import type { AmrSeed } from '../../types/amr'
import {
  activePlasmidPctExpr,
  activePrevalenceExpr,
  fetchHubNodeGraph,
  harborsWhereClause,
  LABELED_NODE_MATCH,
} from '../cypherFragments'
import { configureRelateInit, resetRelateForTests } from '../relateClient'
import { hydrateDatabase } from '../seedLoader'

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/seed.fixture.json', import.meta.url), 'utf8'),
) as AmrSeed

const KLEBSIELLA = 'path_klebsiella_pneumoniae'

describe('Cypher fragments', () => {
  it('maps every node label to a fixed, parameterized match clause', () => {
    expect(LABELED_NODE_MATCH).toEqual({
      Pathogen: 'MATCH (n:Pathogen {id: $id})',
      ResistanceGene: 'MATCH (n:ResistanceGene {id: $id})',
      DrugClass: 'MATCH (n:DrugClass {id: $id})',
      Mechanism: 'MATCH (n:Mechanism {id: $id})',
    })
  })

  it('selects active prevalence from the requested relationship alias', () => {
    expect(activePrevalenceExpr('r1')).toBe(
      'CASE WHEN $includeStrictVariants THEN r1.strictVariantPct ELSE r1.perfectPct END',
    )
  })

  it('selects active plasmid prevalence from the requested relationship alias', () => {
    expect(activePlasmidPctExpr('h')).toBe(
      'CASE WHEN $includeStrictVariants THEN h.strictVariantPlasmidPct ELSE h.perfectPlasmidPct END',
    )
  })

  it('builds the shared HARBORS priority and prevalence predicate', () => {
    const clause = harborsWhereClause('h', 'p')

    expect(clause).toContain('($priorityOnly = false OR p.isPriority = true)')
    expect(clause).toContain(
      'AND (CASE WHEN $includeStrictVariants THEN h.strictVariantPct ELSE h.perfectPct END) >= $minPrevalence',
    )
  })
})

describe('fetchHubNodeGraph', () => {
  beforeEach(async () => {
    resetRelateForTests()
    configureRelateInit(initRelateNode)
    await hydrateDatabase(fixture)
  })

  afterEach(() => {
    resetRelateForTests()
  })

  it('returns the hub node graph with its query elapsed time', async () => {
    const result = await fetchHubNodeGraph(KLEBSIELLA, 'Pathogen')

    expect(result.data.nodes.map((node) => node.id)).toEqual([KLEBSIELLA])
    expect(result.data.rels).toEqual([])
    expect(result.elapsedMs).toEqual(expect.any(Number))
  })

  it('rejects with a consistent message when the hub does not exist', async () => {
    await expect(fetchHubNodeGraph('missing-hub', 'DrugClass')).rejects.toThrow(
      'Hub not found: DrugClass missing-hub',
    )
  })
})
