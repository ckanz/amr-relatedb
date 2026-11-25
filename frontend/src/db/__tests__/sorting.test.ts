import { describe, expect, it } from 'vitest'
import { compareIds, compareNames } from '../sorting'

describe('compareNames', () => {
  it('compares names case-insensitively', () => {
    expect(compareNames('alpha', 'Beta')).toBeLessThan(0)
    expect(compareNames('Beta', 'alpha')).toBeGreaterThan(0)
    expect(compareNames('KPC-2', 'kpc-2')).toBe(0)
  })
})

describe('compareIds', () => {
  it('provides a deterministic lexicographic tie-break', () => {
    expect(['id-c', 'id-a', 'id-b'].sort(compareIds)).toEqual(['id-a', 'id-b', 'id-c'])
    expect(compareIds('id-a', 'id-a')).toBe(0)
  })
})
