/** Performance mark created immediately before the seed request. */
export const SEED_FETCH_START = 'amr:seed-fetch-start'
/** Performance mark created after the seed response has been parsed. */
export const SEED_FETCH_END = 'amr:seed-fetch-end'
/** Performance mark created immediately before database hydration. */
export const HYDRATION_START = 'amr:hydration-start'
/** Performance mark created when database hydration completes successfully. */
export const HYDRATION_END = 'amr:hydration-end'

/** Duration from seed request start through seed parsing. */
export const SEED_FETCH_MEASURE = 'amr:seed-fetch'
/** Duration spent constructing and populating the in-browser database. */
export const HYDRATION_MEASURE = 'amr:hydration'
/** Duration from navigation start until hydration completes. */
export const TIME_TO_INTERACTIVE_MEASURE = 'amr:time-to-interactive'

/** Millisecond durations used in the hydration performance summary. */
export interface HydrationDurations {
  seedFetchMs: number
  hydrationMs: number
  timeToInteractiveMs: number
}

/** Formats rounded hydration durations for a concise diagnostic log line. */
export function formatHydrationSummary({
  seedFetchMs,
  hydrationMs,
  timeToInteractiveMs,
}: HydrationDurations): string {
  return `[amr] seed fetch ${Math.round(seedFetchMs)} ms, hydration ${Math.round(hydrationMs)} ms, interactive ${Math.round(timeToInteractiveMs)} ms`
}

function clearHydrationMeasures(): void {
  performance.clearMeasures(SEED_FETCH_MEASURE)
  performance.clearMeasures(HYDRATION_MEASURE)
  performance.clearMeasures(TIME_TO_INTERACTIVE_MEASURE)
}

/** Starts a fresh seed-fetch timing window, clearing marks left by an earlier retry. */
export function markSeedFetchStart(): void {
  performance.clearMarks(SEED_FETCH_START)
  performance.clearMarks(SEED_FETCH_END)
  performance.clearMeasures(SEED_FETCH_MEASURE)
  performance.mark(SEED_FETCH_START)
}

/** Marks seed parsing complete; the matching start mark must already exist. */
export function markSeedFetchEnd(): void {
  performance.clearMarks(SEED_FETCH_END)
  performance.mark(SEED_FETCH_END)
}

/** Starts a fresh hydration timing window and clears measures from earlier attempts. */
export function beginHydration(): void {
  clearHydrationMeasures()
  performance.clearMarks(HYDRATION_START)
  performance.clearMarks(HYDRATION_END)
  performance.mark(HYDRATION_START)
}

/**
 * Records seed, hydration, and navigation-to-interactive durations and logs their summary.
 * Call only after both fetch and hydration succeed so all required marks are present.
 */
export function completeHydration(): void {
  performance.mark(HYDRATION_END)

  const seedFetch = performance.measure(SEED_FETCH_MEASURE, SEED_FETCH_START, SEED_FETCH_END)
  const hydration = performance.measure(HYDRATION_MEASURE, HYDRATION_START, HYDRATION_END)
  const timeToInteractive = performance.measure(TIME_TO_INTERACTIVE_MEASURE, undefined, HYDRATION_END)

  console.info(
    formatHydrationSummary({
      seedFetchMs: seedFetch.duration,
      hydrationMs: hydration.duration,
      timeToInteractiveMs: timeToInteractive.duration,
    }),
  )
}
