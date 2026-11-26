import { useEffect, useReducer, useRef, type DependencyList } from 'react'

/** Lifecycle status for a hook-managed asynchronous value. */
export type AsyncResourceStatus = 'idle' | 'loading' | 'success' | 'error'

/** Snapshot of an asynchronous value; only the latest dependency generation can update it. */
export interface AsyncResourceState<Value> {
  status: AsyncResourceStatus
  data: Value | null
  isLoading: boolean
  error: string | null
}

/** Execution controls for `useAsyncResource`. */
export interface AsyncResourceOptions {
  /** When true, do not start a query and discard the current resource state. */
  disabled?: boolean
}

type AsyncResourceAction<Value> =
  | { type: 'start' }
  | { type: 'success'; data: Value }
  | { type: 'failure'; message: string }
  | { type: 'reset' }

function asyncResourceReducer<Value>(
  _state: AsyncResourceState<Value>,
  action: AsyncResourceAction<Value>,
): AsyncResourceState<Value> {
  switch (action.type) {
    case 'start':
      return { status: 'loading', data: null, isLoading: true, error: null }
    case 'success':
      return { status: 'success', data: action.data, isLoading: false, error: null }
    case 'failure':
      return { status: 'error', data: null, isLoading: false, error: action.message }
    case 'reset':
      return { status: 'idle', data: null, isLoading: false, error: null }
  }
}

function initialAsyncResourceState<Value>(disabled: boolean): AsyncResourceState<Value> {
  return disabled
    ? { status: 'idle', data: null, isLoading: false, error: null }
    : { status: 'loading', data: null, isLoading: true, error: null }
}

/**
 * Loads one asynchronous resource and ignores responses belonging to an older
 * dependency set or to an unmounted component. The query is kept in a ref so
 * callers can use an inline closure while explicitly declaring its inputs.
 */
export function useAsyncResource<Value>(
  query: () => Promise<Value>,
  dependencies: DependencyList,
  options: AsyncResourceOptions = {},
): AsyncResourceState<Value> {
  const { disabled = false } = options
  const [state, dispatch] = useReducer(
    asyncResourceReducer<Value>,
    initialAsyncResourceState(disabled),
  )
  const generationRef = useRef(0)
  const queryRef = useRef(query)

  useEffect(() => {
    queryRef.current = query
  }, [query])

  useEffect(() => {
    const generation = ++generationRef.current

    if (disabled) {
      dispatch({ type: 'reset' })
    } else {
      dispatch({ type: 'start' })

      void (async () => {
        try {
          const data = await queryRef.current()
          if (generationRef.current === generation) {
            dispatch({ type: 'success', data })
          }
        } catch (queryError: unknown) {
          if (generationRef.current === generation) {
            dispatch({
              type: 'failure',
              message: queryError instanceof Error ? queryError.message : String(queryError),
            })
          }
        }
      })()
    }

    return () => {
      // Invalidate on dependency cleanup and unmount, not only when a newer query
      // starts, so a disabled or unmounted consumer cannot receive a late result.
      if (generationRef.current === generation) {
        generationRef.current += 1
      }
    }
    // The caller explicitly declares the values that invalidate this query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, ...dependencies])

  return state
}
