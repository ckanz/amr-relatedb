import type { PrevalenceBreakdownRow } from '../db/queries'
import type { GeneModel } from '../types/amr'

export const MISSING_VALUE = '—'
export const DEFAULT_BREAKDOWN_LIMIT = 25

const PROPERTY_LABELS: Record<string, string> = {
  id: 'ID',
  name: 'Name',
  isPriority: 'Priority pathogen',
  geneCount: 'Gene count',
  aroAccession: 'ARO accession',
  geneFamily: 'Gene family',
  cvtermId: 'CVTerm ID',
  shortName: 'Short name',
}

export interface BreakdownDistribution {
  chromosome: number | null
  plasmid: number | null
  wgs: number | null
  genomicIsland: number | null
}

export function formatPropertyLabel(key: string): string {
  const knownLabel = PROPERTY_LABELS[key]
  if (knownLabel !== undefined) {
    return knownLabel
  }

  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (character) => character.toUpperCase())
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return MISSING_VALUE
  }

  return `${value}%`
}

export function aroUrl(accession: string): string | null {
  const match = /^ARO:(\d+)$/i.exec(accession.trim())
  return match === null ? null : `https://card.mcmaster.ca/aro/${match[1]}`
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }

  return value.map((item) => (typeof item === 'string' ? item : ''))
}

export function getGeneModels(properties: Record<string, unknown>): GeneModel[] {
  const modelIds = stringList(properties.modelIds)
  const modelNames = stringList(properties.modelNames)
  const modelTypes = stringList(properties.modelTypes)
  const modelCount = Math.max(modelIds.length, modelNames.length, modelTypes.length)

  return Array.from({ length: modelCount }, (_, index) => ({
    modelId: modelIds[index] ?? '',
    modelName: modelNames[index] ?? '',
    modelType: modelTypes[index] === undefined || modelTypes[index] === '' ? null : modelTypes[index],
  }))
}

function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural
}

const NEIGHBOR_SENTENCE_BUILDERS: Record<string, (count: number) => string> = {
  HARBORS: (count) => `Harbors ${count} resistance ${pluralize(count, 'gene', 'genes')}`,
  HARBORS_in: (count) => `Found in ${count} ${pluralize(count, 'pathogen', 'pathogens')}`,
  CONFERS_RESISTANCE_TO: (count) =>
    `Confers resistance to ${count} ${pluralize(count, 'drug class', 'drug classes')}`,
  CONFERS_RESISTANCE_TO_in: (count) =>
    `Conferred by ${count} resistance ${pluralize(count, 'gene', 'genes')}`,
  USES_MECHANISM: (count) => `Uses ${count} ${pluralize(count, 'mechanism', 'mechanisms')}`,
  USES_MECHANISM_in: (count) =>
    `Used by ${count} resistance ${pluralize(count, 'gene', 'genes')}`,
}

export function neighborCountSentences(counts: Record<string, number>): string[] {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => {
      const buildSentence = NEIGHBOR_SENTENCE_BUILDERS[key]
      if (buildSentence !== undefined) {
        return buildSentence(count)
      }

      const direction = key.endsWith('_in') ? ' (incoming)' : ''
      const type = key.endsWith('_in') ? key.slice(0, -3) : key
      return `${type}${direction}: ${count}`
    })
}

export function breakdownDistribution(
  row: PrevalenceBreakdownRow,
  includeStrictVariants: boolean,
): BreakdownDistribution {
  if (includeStrictVariants) {
    return {
      chromosome: row.strictVariantChromosomePct,
      plasmid: row.strictVariantPlasmidPct,
      wgs: row.strictVariantWgsPct,
      genomicIsland: row.strictVariantGenomicIslandPct,
    }
  }

  return {
    chromosome: row.perfectChromosomePct,
    plasmid: row.perfectPlasmidPct,
    wgs: row.perfectWgsPct,
    genomicIsland: row.perfectGenomicIslandPct,
  }
}
