/**
 * Compares names case-insensitively. Case-only ties intentionally return zero so
 * callers can apply `compareIds` as a deterministic, locale-independent tie-break.
 */
export function compareNames(a: string, b: string): number {
  const lowerA = a.toLowerCase()
  const lowerB = b.toLowerCase()
  if (lowerA < lowerB) return -1
  if (lowerA > lowerB) return 1
  return 0
}

/** Compares IDs lexicographically for deterministic ordering after equal names or ranks. */
export function compareIds(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}
