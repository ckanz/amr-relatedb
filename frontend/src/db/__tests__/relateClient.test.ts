import { RelateDb } from '@relate/relate-wasm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initRelateNode } from '../../test/initRelateNode'
import {
  configureRelateInit,
  onEngineReset,
  resetDatabase,
  resetRelateForTests,
  runCypher,
} from '../relateClient'

describe('relateClient', () => {
  beforeEach(() => {
    resetRelateForTests()
    configureRelateInit(initRelateNode)
  })

  afterEach(() => {
    resetRelateForTests()
    vi.restoreAllMocks()
  })

  it('returns typed rows and timing for a valid parameterized query', async () => {
    const result = await runCypher<{ n: number }>('RETURN $n AS n', { n: 1 })

    expect(result.rows).toEqual([{ n: 1 }])
    expect(result.columns).toEqual(['n'])
    expect(result.error).toBeNull()
    expect(result.elapsed_ms).toEqual(expect.any(Number))
  })

  it('rejects invalid Cypher with the engine error', async () => {
    await expect(runCypher('MATCH (')).rejects.toThrow(/^Cypher Error:/)
  })

  it('completes simultaneous queries in submission order', async () => {
    const completionOrder: Array<number | undefined> = []
    const queries = Array.from({ length: 10 }, (_, n) =>
      runCypher<{ n: number }>('RETURN $n AS n', { n }).then((result) => {
        const value = result.rows[0]?.n
        completionOrder.push(value)
        return value
      }),
    )

    const results = await Promise.all(queries)
    const expectedOrder = Array.from({ length: 10 }, (_, n) => n)

    expect(results).toEqual(expectedOrder)
    expect(completionOrder).toEqual(expectedOrder)
  })

  it('runs a valid query after a failed query', async () => {
    await expect(runCypher('MATCH (')).rejects.toThrow(/^Cypher Error:/)

    const result = await runCypher<{ n: number }>('RETURN 2 AS n')
    expect(result.rows).toEqual([{ n: 2 }])
  })

  it('resets to a fresh database without re-initializing the module', async () => {
    const initializer = vi.fn(initRelateNode)
    configureRelateInit(initializer)
    await runCypher('CREATE (:Pathogen {id: $id})', { id: 'path_test' })

    await resetDatabase()

    const result = await runCypher<{ count: number }>('MATCH (n) RETURN count(n) AS count')
    expect(result.rows).toEqual([{ count: 0 }])
    expect(initializer).toHaveBeenCalledTimes(1)
  })

  it('discards a trapped database, notifies listeners, and re-initializes on next use', async () => {
    const initializer = vi.fn(initRelateNode)
    configureRelateInit(initializer)
    await runCypher('RETURN 1 AS n')
    const resetCallback = vi.fn()
    const unsubscribe = onEngineReset(resetCallback)
    const execute = vi
      .spyOn(RelateDb.prototype, 'execute')
      .mockImplementationOnce(() => {
        throw new WebAssembly.RuntimeError('unreachable')
      })

    await expect(runCypher('RETURN 1 AS n')).rejects.toThrow(
      /^Relate engine crashed: unreachable/,
    )
    expect(resetCallback).toHaveBeenCalledTimes(1)

    execute.mockRestore()
    const result = await runCypher<{ n: number }>('RETURN 3 AS n')
    expect(result.rows).toEqual([{ n: 3 }])
    expect(initializer).toHaveBeenCalledTimes(2)

    unsubscribe()
  })
})
