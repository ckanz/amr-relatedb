import { RelateDb } from '@relate/relate-wasm'
import { isWasmTrap } from '@relate/relate-wasm/trap.js'
import type { RelateEnvelope, RelateQueryResult } from '../types/amr'

export type RelateInitializer = () => void | Promise<void>
export type EngineResetCallback = () => void

const missingInitializer: RelateInitializer = () => {
  throw new Error('Relate is not configured. Call configureRelateInit() before running Cypher.')
}

let initializeRelate = missingInitializer
let databasePromise: Promise<RelateDb> | null = null
let queueTail: Promise<void> = Promise.resolve()
const engineResetCallbacks = new Set<EngineResetCallback>()

export function configureRelateInit(initializer: RelateInitializer): void {
  initializeRelate = initializer
}

export function onEngineReset(callback: EngineResetCallback): () => void {
  engineResetCallbacks.add(callback)
  return () => {
    engineResetCallbacks.delete(callback)
  }
}

function crashError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  databasePromise = null
  for (const callback of engineResetCallbacks) {
    callback()
  }
  return new Error(`Relate engine crashed: ${message}`)
}

function getDatabase(): Promise<RelateDb> {
  if (databasePromise === null) {
    databasePromise = (async () => {
      try {
        await initializeRelate()
        return new RelateDb()
      } catch (error) {
        if (isWasmTrap(error)) {
          throw crashError(error)
        }
        throw error
      }
    })()
  }

  return databasePromise
}

function enqueue<Result>(operation: () => Result | Promise<Result>): Promise<Result> {
  const result = queueTail.then(operation)
  queueTail = result.then(() => {}).catch(() => {})
  return result
}

export function runCypher<Row>(
  cypher: string,
  params?: Record<string, unknown>,
): Promise<RelateQueryResult<Row>> {
  return enqueue(async () => {
    const database = await getDatabase()
    let envelope: RelateEnvelope<Row>

    try {
      const resultJson = database.execute(cypher, params === undefined ? null : JSON.stringify(params))
      envelope = JSON.parse(resultJson) as RelateEnvelope<Row>
    } catch (error) {
      if (isWasmTrap(error)) {
        throw crashError(error)
      }
      throw error
    }

    if (envelope.error !== null) {
      throw new Error(`Cypher Error: ${envelope.error}`)
    }

    return { ...envelope, error: null }
  })
}

export function resetDatabase(): Promise<void> {
  return enqueue(async () => {
    const database = await getDatabase()

    try {
      const freshDatabase = new RelateDb()
      database.free()
      databasePromise = Promise.resolve(freshDatabase)
    } catch (error) {
      if (isWasmTrap(error)) {
        throw crashError(error)
      }
      throw error
    }
  })
}

export function resetRelateForTests(): void {
  databasePromise = null
  queueTail = Promise.resolve()
  engineResetCallbacks.clear()
}
