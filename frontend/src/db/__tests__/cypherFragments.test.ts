import { describe, expect, it } from 'vitest'
import {
  activePlasmidPctExpr,
  activePrevalenceExpr,
  harborsWhereClause,
  LABELED_NODE_MATCH,
} from '../cypherFragments'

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
