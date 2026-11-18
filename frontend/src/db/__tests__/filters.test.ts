import { describe, expect, it } from 'vitest'
import { activePrevalence, isPlasmidBorne, passesFilters } from '../filters'
import type { HarborsEdge, QueryFilters } from '../../types/amr'
import { DEFAULT_QUERY_FILTERS } from '../../types/amr'

const edge: HarborsEdge = {
  from: 'path_klebsiella_pneumoniae',
  to: 'gene_aro3002312',
  perfectPct: 12.38,
  perfectSource: 'NCBI WGS',
  perfectChromosomePct: 0.65,
  perfectPlasmidPct: 5.66,
  perfectWgsPct: 12.38,
  perfectGenomicIslandPct: 0,
  strictVariantPct: 12.41,
  strictVariantSource: 'NCBI WGS',
  strictVariantChromosomePct: 0.65,
  strictVariantPlasmidPct: 0,
  strictVariantWgsPct: 12.41,
  strictVariantGenomicIslandPct: 0,
}

const filters = (overrides: Partial<QueryFilters> = {}): QueryFilters => ({
  ...DEFAULT_QUERY_FILTERS,
  ...overrides,
})

describe('activePrevalence', () => {
  it('selects the prevalence for the active mode', () => {
    expect(activePrevalence(edge, filters())).toBe(12.38)
    expect(activePrevalence(edge, filters({ includeStrictVariants: true }))).toBe(12.41)
  })

  it('returns null when the active mode has no prevalence', () => {
    const strictOnly = { ...edge, perfectPct: null }

    expect(activePrevalence(strictOnly, filters())).toBeNull()
    expect(activePrevalence(strictOnly, filters({ includeStrictVariants: true }))).toBe(12.41)
  })
})

describe('isPlasmidBorne', () => {
  it('checks only the active mode plasmid percentage', () => {
    expect(isPlasmidBorne(edge, filters())).toBe(true)
    expect(isPlasmidBorne(edge, filters({ includeStrictVariants: true }))).toBe(false)
  })

  it('returns false for missing, zero, and negative plasmid percentages', () => {
    expect(isPlasmidBorne({ ...edge, perfectPlasmidPct: null }, filters())).toBe(false)
    expect(isPlasmidBorne({ ...edge, perfectPlasmidPct: 0 }, filters())).toBe(false)
    expect(isPlasmidBorne({ ...edge, perfectPlasmidPct: -1 }, filters())).toBe(false)
  })
})

describe('passesFilters', () => {
  it('applies the priority pathogen filter', () => {
    expect(passesFilters(edge, { isPriority: true }, filters())).toBe(true)
    expect(passesFilters(edge, { isPriority: false }, filters())).toBe(false)
    expect(
      passesFilters(edge, { isPriority: false }, filters({ priorityOnly: false })),
    ).toBe(true)
  })

  it('includes values at the threshold and excludes values below it', () => {
    expect(passesFilters(edge, { isPriority: true }, filters({ minPrevalence: 12.38 }))).toBe(true)
    expect(passesFilters(edge, { isPriority: true }, filters({ minPrevalence: 12.39 }))).toBe(false)
  })

  it('never treats a missing active prevalence as zero', () => {
    const strictOnly = { ...edge, perfectPct: null }

    expect(passesFilters(strictOnly, { isPriority: true }, filters({ minPrevalence: 0 }))).toBe(false)
    expect(
      passesFilters(
        strictOnly,
        { isPriority: true },
        filters({ minPrevalence: 0, includeStrictVariants: true }),
      ),
    ).toBe(true)
  })
})
