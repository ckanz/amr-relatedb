/**
 * Theme applied to the app shell through the `ndl-theme-*` CSS class.
 */
export type AppTheme = 'light' | 'dark'

/**
 * Picks the first defined theme from `sources` in priority order.
 *
 * `null` and `undefined` entries are skipped, so callers can pass optional
 * sources (a missing stored choice, an unavailable system preference, a host
 * theme that has not arrived yet) without normalizing them first. When every
 * source is undefined the fallback theme is returned, which defaults to dark.
 *
 * @param sources Candidate themes ordered from highest to lowest priority.
 * @param fallback Theme to use when every source is undefined; defaults to `'dark'`.
 * @returns The first defined source, or the fallback when none is defined.
 */
export function resolveTheme(
  sources: ReadonlyArray<AppTheme | null | undefined>,
  fallback: AppTheme = 'dark',
): AppTheme {
  for (const source of sources) {
    if (source !== null && source !== undefined) {
      return source
    }
  }

  return fallback
}
