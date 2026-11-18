import { RelateDb } from '@relate/relate-wasm'
import { describe, expect, it } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'

interface SmokeEnvelope {
  rows: Array<{ n: number }>
  error: string | null
}

describe('Relate WASM', () => {
  it('executes Cypher against a real database', () => {
    initRelateNode()
    const db = new RelateDb()

    try {
      const envelope = JSON.parse(db.execute('RETURN 1 AS n')) as SmokeEnvelope

      expect(envelope.error).toBeNull()
      expect(envelope.rows[0]?.n).toBe(1)
    } finally {
      db.free()
    }
  })
})
