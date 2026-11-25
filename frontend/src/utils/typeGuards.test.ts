import { describe, expect, it } from 'vitest'
import { isRecord } from './typeGuards'

describe('isRecord', () => {
  it('accepts non-array objects', () => {
    expect(isRecord({})).toBe(true)
    expect(isRecord({ value: 1 })).toBe(true)
    expect(isRecord(new Date())).toBe(true)
  })

  it('rejects arrays, null, and non-object values', () => {
    expect(isRecord([])).toBe(false)
    expect(isRecord(null)).toBe(false)
    expect(isRecord(undefined)).toBe(false)
    expect(isRecord('value')).toBe(false)
    expect(isRecord(1)).toBe(false)
    expect(isRecord(true)).toBe(false)
    expect(isRecord(() => ({}))).toBe(false)
  })
})
