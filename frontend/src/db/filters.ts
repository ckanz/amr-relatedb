import type { HarborsEdge, Pathogen, QueryFilters } from '../types/amr'

export type HarborsPrevalence = Omit<HarborsEdge, 'from' | 'to'>

export function activePrevalence(
  rel: HarborsPrevalence,
  filters: QueryFilters,
): number | null {
  return filters.includeStrictVariants ? rel.strictVariantPct : rel.perfectPct
}

export function isPlasmidBorne(
  rel: HarborsPrevalence,
  filters: QueryFilters,
): boolean {
  const plasmidPct = filters.includeStrictVariants
    ? rel.strictVariantPlasmidPct
    : rel.perfectPlasmidPct

  return plasmidPct !== null && plasmidPct > 0
}

export function passesFilters(
  rel: HarborsPrevalence,
  pathogen: Pick<Pathogen, 'isPriority'>,
  filters: QueryFilters,
): boolean {
  if (filters.priorityOnly && !pathogen.isPriority) {
    return false
  }

  const prevalence = activePrevalence(rel, filters)
  return prevalence !== null && prevalence >= filters.minPrevalence
}
