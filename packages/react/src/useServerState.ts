import { useCallback, useEffect, useRef } from "react"
import { useStreamSubscription } from "./useStreamSubscription.js"
import { useHydrationData } from "./HydrationBoundary.js"
import type { SetState, StreamEvent, UseServerStateReturn } from "./types.js"

/**
 * Event type for useServerState - simple value sets
 */
interface SetEvent<T> {
  type: `set`
  payload: T
  ts: number
}

/**
 * Derive state from set events - just returns the last value
 */
function deriveStateFromSetEvents<T>(
  events: Array<StreamEvent>,
  initialValue: T
): T {
  if (events.length === 0) {
    return initialValue
  }
  // Return the payload from the last 'set' event
  const lastSetEvent = [...events].reverse().find((e) => e.type === `set`) as
    | SetEvent<T>
    | undefined
  return lastSetEvent ? lastSetEvent.payload : initialValue
}

/**
 * Server-side state hook with useState-like API.
 *
 * State is persisted on the server and automatically synchronized across all
 * clients using the same path. If no path is provided, a unique path is generated
 * for per-component isolated state.
 *
 * @param initialValue - The initial state value (used when stream is empty)
 * @param path - Optional shared path. Omit for per-component isolated state.
 * @returns Tuple of [state, setState] like React's useState
 *
 * @example
 * ```tsx
 * // Shared counter (all tabs/users see same count)
 * function SharedCounter() {
 *   const [count, setCount] = useServerState(0, 'global-counter')
 *   return <button onClick={() => setCount(c => c + 1)}>{count}</button>
 * }
 *
 * // Per-component counter (each instance has its own state)
 * function IsolatedCounter() {
 *   const [count, setCount] = useServerState(0)
 *   return <button onClick={() => setCount(c => c + 1)}>{count}</button>
 * }
 * ```
 */
export function useServerState<T>(
  initialValue: T,
  path?: string
): UseServerStateReturn<T> {
  // Check for SSR hydration data
  const hydrationData = useHydrationData(path ?? ``)

  // Log hydration data for debugging (only once)
  const hasLoggedRef = useRef(false)
  useEffect(() => {
    if (hydrationData && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      console.log(
        `[useServerState] Hydrated data for path "${path ?? `(auto)`}":`,
        {
          state: hydrationData.state,
          offset: hydrationData.offset,
          reducerId: hydrationData.reducerId,
        }
      )
    }
  }, [hydrationData, path])

  // Memoize deriveState to avoid recreating on every render
  const deriveState = useCallback(
    (events: Array<StreamEvent>, initial: T) =>
      deriveStateFromSetEvents(events, initial),
    []
  )

  // Use hydration data if available
  const effectiveInitialValue = hydrationData
    ? (hydrationData.state as T)
    : initialValue

  const { state, append } = useStreamSubscription<T>(path, {
    initialValue: effectiveInitialValue,
    deriveState,
    initialOffset: hydrationData?.offset,
    hydratedState: hydrationData ? (hydrationData.state as T) : undefined,
  })

  // Create setState function that matches React's useState signature
  const setState: SetState<T> = useCallback(
    async (value: T | ((prev: T) => T)) => {
      // Compute the new value
      const newValue =
        typeof value === `function` ? (value as (prev: T) => T)(state) : value

      // Create and append the set event
      const event: SetEvent<T> = {
        type: `set`,
        payload: newValue,
        ts: Date.now(),
      }
      await append(event)
    },
    [append, state]
  )

  return [state, setState]
}
