export const SEED_FETCH_START = 'amr:seed-fetch-start'
export const SEED_FETCH_END = 'amr:seed-fetch-end'
export const HYDRATION_START = 'amr:hydration-start'
export const HYDRATION_END = 'amr:hydration-end'

export const SEED_FETCH_MEASURE = 'amr:seed-fetch'
export const HYDRATION_MEASURE = 'amr:hydration'
export const TIME_TO_INTERACTIVE_MEASURE = 'amr:time-to-interactive'

export interface HydrationDurations {
  seedFetchMs: number
  hydrationMs: number
  timeToInteractiveMs: number
}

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

export function markSeedFetchStart(): void {
  performance.clearMarks(SEED_FETCH_START)
  performance.clearMarks(SEED_FETCH_END)
  performance.clearMeasures(SEED_FETCH_MEASURE)
  performance.mark(SEED_FETCH_START)
}

export function markSeedFetchEnd(): void {
  performance.clearMarks(SEED_FETCH_END)
  performance.mark(SEED_FETCH_END)
}

export function beginHydration(): void {
  clearHydrationMeasures()
  performance.clearMarks(HYDRATION_START)
  performance.clearMarks(HYDRATION_END)
  performance.mark(HYDRATION_START)
}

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
