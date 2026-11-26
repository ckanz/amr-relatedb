import type { HarborsEdge, Pathogen, QueryFilters } from '../types/amr'

/** HARBORS measurements without endpoint identity, suitable for filtering and display. */
export type HarborsPrevalence = Omit<HarborsEdge, 'from' | 'to'>

/** Selects the perfect-match or strict-variant prevalence required by the active filters. */
export function activePrevalence(
  rel: HarborsPrevalence,
  filters: QueryFilters,
): number | null {
  return filters.includeStrictVariants ? rel.strictVariantPct : rel.perfectPct
}

/** Reports whether the active prevalence mode has a positive plasmid measurement. */
export function isPlasmidBorne(
  rel: HarborsPrevalence,
  filters: QueryFilters,
): boolean {
  const plasmidPct = filters.includeStrictVariants
    ? rel.strictVariantPlasmidPct
    : rel.perfectPlasmidPct

  return plasmidPct !== null && plasmidPct > 0
}

/** Applies both the priority-pathogen gate and the active prevalence threshold. */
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
