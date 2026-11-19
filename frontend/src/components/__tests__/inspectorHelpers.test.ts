import { describe, expect, it } from 'vitest'
import type { PrevalenceBreakdownRow } from '../../db/queries'
import {
  aroUrl,
  breakdownDistribution,
  formatPercent,
  formatPropertyLabel,
  getGeneModels,
  MISSING_VALUE,
  neighborCountSentences,
} from '../inspectorHelpers'

const breakdownRow: PrevalenceBreakdownRow = {
  counterpartId: 'path_klebsiella_pneumoniae',
  counterpartName: 'Klebsiella pneumoniae',
  isPriority: true,
  perfectPct: 12.38,
  perfectSource: 'NCBI WGS',
  perfectChromosomePct: 0.65,
  perfectPlasmidPct: 5.66,
  perfectWgsPct: 12.38,
  perfectGenomicIslandPct: 0,
  strictVariantPct: 12.41,
  strictVariantSource: 'NCBI WGS',
  strictVariantChromosomePct: 0.7,
  strictVariantPlasmidPct: 5.68,
  strictVariantWgsPct: 12.41,
  strictVariantGenomicIslandPct: 0.1,
}

describe('inspector helpers', () => {
  it('formats percentages without inventing values for missing data', () => {
    expect(formatPercent(null)).toBe(MISSING_VALUE)
    expect(formatPercent(undefined)).toBe(MISSING_VALUE)
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(12.38)).toBe('12.38%')
  })

  it('builds CARD ARO links only for numeric ARO accessions', () => {
    expect(aroUrl('ARO:3002312')).toBe('https://card.mcmaster.ca/aro/3002312')
    expect(aroUrl('aro:123')).toBe('https://card.mcmaster.ca/aro/123')
    expect(aroUrl('ARO:ABC')).toBeNull()
    expect(aroUrl('3002312')).toBeNull()
  })

  it('turns parallel model lists into one model per row', () => {
    expect(
      getGeneModels({
        modelIds: ['11', '12'],
        modelNames: ['protein homolog model', 'protein variant model'],
        modelTypes: ['protein homolog model', ''],
      }),
    ).toEqual([
      {
        modelId: '11',
        modelName: 'protein homolog model',
        modelType: 'protein homolog model',
      },
      { modelId: '12', modelName: 'protein variant model', modelType: null },
    ])
    expect(getGeneModels({})).toEqual([])
  })

  it('turns directional neighbor counts into readable sentences', () => {
    expect(
      neighborCountSentences({
        CONFERS_RESISTANCE_TO: 4,
        USES_MECHANISM: 1,
        HARBORS_in: 32,
      }),
    ).toEqual([
      'Confers resistance to 4 drug classes',
      'Uses 1 mechanism',
      'Found in 32 pathogens',
    ])
    expect(neighborCountSentences({ HARBORS: 2 })).toEqual(['Harbors 2 resistance genes'])
    expect(neighborCountSentences({ HARBORS: 1 })).toEqual(['Harbors 1 resistance gene'])
    expect(neighborCountSentences({})).toEqual([])
  })

  it('selects the distribution columns for the active prevalence mode', () => {
    expect(breakdownDistribution(breakdownRow, false)).toEqual({
      chromosome: 0.65,
      plasmid: 5.66,
      wgs: 12.38,
      genomicIsland: 0,
    })
    expect(breakdownDistribution(breakdownRow, true)).toEqual({
      chromosome: 0.7,
      plasmid: 5.68,
      wgs: 12.41,
      genomicIsland: 0.1,
    })
  })

  it('labels known and camel-case property keys', () => {
    expect(formatPropertyLabel('aroAccession')).toBe('ARO accession')
    expect(formatPropertyLabel('isPriority')).toBe('Priority pathogen')
    expect(formatPropertyLabel('someUnknownProperty')).toBe('Some Unknown Property')
  })
})
