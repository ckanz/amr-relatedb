import { useCallback, useEffect, useRef, useState } from 'react'
import { Banner, FilledButton } from '@neo4j-ndl/react'
import init from '@relate/relate-wasm'
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url'
import './App.css'
import GraphCanvas from './components/GraphCanvas'
import InspectorDrawer from './components/InspectorDrawer'
import LoadingOverlay from './components/LoadingOverlay'
import TopNavBar from './components/TopNavBar'
import { hydrateDatabase, loadSeed } from './db/seedLoader'
import { configureRelateInit, onEngineReset } from './db/relateClient'
import { useGraphState } from './hooks/useGraphState'
import { DEFAULT_QUERY_FILTERS, type AmrSeed, type QueryFilters } from './types/amr'

configureRelateInit(async () => {
  await init(wasmUrl)
})

type HydrationStatus = 'loading' | 'ready' | 'error'

interface HydrationProgress {
  stage: string
  pct: number
}

const INITIAL_PROGRESS: HydrationProgress = {
  stage: 'Loading CARD data…',
  pct: 0,
}

function App() {
  const [status, setStatus] = useState<HydrationStatus>('loading')
  const [progress, setProgress] = useState<HydrationProgress>(INITIAL_PROGRESS)
  const [error, setError] = useState<Error | null>(null)
  const [filters] = useState<QueryFilters>(DEFAULT_QUERY_FILTERS)
  const graphState = useGraphState()

  const mountedRef = useRef(false)
  const seedPromiseRef = useRef<Promise<AmrSeed> | null>(null)
  const hydrationPromiseRef = useRef<Promise<void> | null>(null)
  const activeHydrationRef = useRef<object | null>(null)

  const getSeed = useCallback(() => {
    if (seedPromiseRef.current === null) {
      const seedPromise = loadSeed()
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

  return (
    <div className="app-shell ndl-theme-light">
      <header className="app-top-bar">
        <TopNavBar filters={filters} disabled={status !== 'ready'} />
      </header>
      <section className="app-canvas-region">
        <GraphCanvas filters={filters} isReady={status === 'ready'} graphState={graphState} />
        <InspectorDrawer filters={filters} />
      </section>
      {status === 'loading' && <LoadingOverlay stage={progress.stage} pct={progress.pct} />}
      {status === 'error' && error !== null && (
        <div className="hydration-error-overlay" role="alert">
          <div className="hydration-error-panel">
            <Banner variant="danger" isAlert>
              Database hydration failed: {error.message}
            </Banner>
            <FilledButton onClick={() => startHydration()}>Retry</FilledButton>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
