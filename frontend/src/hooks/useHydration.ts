import { useCallback, useEffect, useRef, useState } from 'react'
import { onEngineReset } from '../db/relateClient'
import { hydrateDatabase, loadSeed } from '../db/seedLoader'
import {
  beginHydration,
  completeHydration,
  markSeedFetchEnd,
  markSeedFetchStart,
} from '../hydrationTiming'
import type { AmrSeed } from '../types/amr'

export type HydrationStatus = 'loading' | 'ready' | 'error'

export interface HydrationProgress {
  stage: string
  pct: number
}

const INITIAL_PROGRESS: HydrationProgress = {
  stage: 'Loading CARD data…',
  pct: 0,
}

export function useHydration() {
  const [status, setStatus] = useState<HydrationStatus>('loading')
  const [progress, setProgress] = useState<HydrationProgress>(INITIAL_PROGRESS)
  const [error, setError] = useState<Error | null>(null)

  const mountedRef = useRef(false)
  const seedPromiseRef = useRef<Promise<AmrSeed> | null>(null)
  const hydrationPromiseRef = useRef<Promise<void> | null>(null)
  const activeHydrationRef = useRef<object | null>(null)

  const getSeed = useCallback(() => {
    if (seedPromiseRef.current === null) {
      const seedPromise = (async () => {
        markSeedFetchStart()
        const seed = await loadSeed()
        markSeedFetchEnd()
        return seed
      })()
      seedPromiseRef.current = seedPromise
      void seedPromise.catch(() => {
        seedPromiseRef.current = null
      })
    }

    return seedPromiseRef.current
  }, [])

  const startHydration = useCallback(() => {
    if (hydrationPromiseRef.current !== null) {
      return
    }

    setStatus('loading')
    setProgress(INITIAL_PROGRESS)
    setError(null)

    const activeHydration: object = {}
    activeHydrationRef.current = activeHydration

    const operation = (async () => {
      const seed = await getSeed()
      beginHydration()
      await hydrateDatabase(seed, (stage, pct) => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          setProgress({ stage, pct })
        }
      })
    })()

    hydrationPromiseRef.current = operation

    void operation
      .then(() => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          completeHydration()
          setError(null)
          setStatus('ready')
        }
      })
      .catch((hydrationError: unknown) => {
        if (mountedRef.current && activeHydrationRef.current === activeHydration) {
          setError(
            hydrationError instanceof Error ? hydrationError : new Error(String(hydrationError)),
          )
          setStatus('error')
        }
      })
      .finally(() => {
        if (hydrationPromiseRef.current === operation) {
          hydrationPromiseRef.current = null
        }
      })
  }, [getSeed])

  const handleEngineReset = useCallback(() => {
    hydrationPromiseRef.current = null
    activeHydrationRef.current = null
    startHydration()
  }, [startHydration])

  useEffect(() => {
    mountedRef.current = true
    const unsubscribe = onEngineReset(handleEngineReset)
    startHydration()

    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [handleEngineReset, startHydration])

  return { status, progress, error, startHydration }
}
