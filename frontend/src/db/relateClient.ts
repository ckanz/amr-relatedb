import { RelateDb } from '@relate/relate-wasm'
import { isWasmTrap } from '@relate/relate-wasm/trap.js'
import type { RelateEnvelope, RelateQueryResult } from '../types/amr'

/** Application-specific WASM initialization run before the first database is created. */
export type RelateInitializer = () => void | Promise<void>
/** Listener notified when a WASM trap invalidates the current engine and cached data. */
export type EngineResetCallback = () => void

const missingInitializer: RelateInitializer = () => {
  throw new Error('Relate is not configured. Call configureRelateInit() before running Cypher.')
}

let initializeRelate = missingInitializer
let databasePromise: Promise<RelateDb> | null = null
let queueTail: Promise<void> = Promise.resolve()
const engineResetCallbacks = new Set<EngineResetCallback>()

/** Installs initialization required before `runCypher` can lazily create the engine. */
export function configureRelateInit(initializer: RelateInitializer): void {
  initializeRelate = initializer
}

/** Registers a crash listener and returns its unsubscribe function. */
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

// Relate's WASM engine is not reentrant. Keep a resolved tail after failures so one
// rejected operation does not poison every later query or reset.
function enqueue<Result>(operation: () => Result | Promise<Result>): Promise<Result> {
  const result = queueTail.then(operation)
  queueTail = result.then(() => {}).catch(() => {})
  return result
}

/**
 * Serializes a Cypher call with all other engine operations and parses its envelope.
 * WASM traps clear the cached engine and notify reset listeners; Cypher errors reject
 * without discarding an otherwise healthy database.
 */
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

/** Replaces the engine in the same serialized queue used by queries. */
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

/** Clears cached database, queue, and listeners between tests; app code uses `resetDatabase`. */
export function resetRelateForTests(): void {
  databasePromise = null
  queueTail = Promise.resolve()
  engineResetCallbacks.clear()
}
