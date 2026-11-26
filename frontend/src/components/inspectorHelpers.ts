import type { PrevalenceBreakdownRow } from '../db/queries'
import type { GeneModel } from '../types/amr'

/** Placeholder for measurements absent from the seed data. */
export const MISSING_VALUE = '—'
/** Initial maximum number of prevalence rows loaded for each selected node. */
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

/** Percentage measurements by genomic context; null means unavailable, not zero. */
export interface BreakdownDistribution {
  chromosome: number | null
  plasmid: number | null
  wgs: number | null
  genomicIsland: number | null
}

/** Uses domain-specific property names, falling back to readable camel-case labels. */
export function formatPropertyLabel(key: string): string {
  const knownLabel = PROPERTY_LABELS[key]
  if (knownLabel !== undefined) {
    return knownLabel
  }

  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (character) => character.toUpperCase())
}

/** Formats a stored percentage without conflating missing values with zero. */
export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return MISSING_VALUE
  }

  return `${value}%`
}

/** Builds a CARD link for a numeric ARO accession, or null for other identifiers. */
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

/**
 * Reconstructs gene models from Relate's parallel property arrays. Index-based
 * alignment preserves later models when an array is partial; absent values stay empty/null.
 */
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

/** Converts relationship-count keys to sentences, retaining a generic fallback for new types. */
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

/** Selects all genomic-context percentages from the active perfect or strict variant mode. */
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
