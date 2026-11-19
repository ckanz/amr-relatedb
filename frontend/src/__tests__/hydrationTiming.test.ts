import { describe, expect, it } from 'vitest'
import { formatHydrationSummary } from '../hydrationTiming'

describe('formatHydrationSummary', () => {
  it('formats the hydration measures as one console summary line', () => {
    expect(
      formatHydrationSummary({
        seedFetchMs: 84.9,
        hydrationMs: 640.24,
        timeToInteractiveMs: 910,
      }),
    ).toBe('[amr] seed fetch 85 ms, hydration 640 ms, interactive 910 ms')
  })

  it('rounds fractional durations independently', () => {
    expect(
      formatHydrationSummary({
        seedFetchMs: 0.5,
        hydrationMs: 2599.87,
        timeToInteractiveMs: 2999.4,
      }),
    ).toBe('[amr] seed fetch 1 ms, hydration 2600 ms, interactive 2999 ms')
  })
})
