import { useCallback, useEffect, useRef } from "react"
import { useStreamSubscription } from "./useStreamSubscription.js"
import { useHydrationData } from "./HydrationBoundary.js"
import type {
  Dispatch,
  Reducer,
  StreamEvent,
  UseServerReducerReturn,
} from "./types.js"

/**
 * Derive state from action events using reducer
 */
function deriveStateFromActions<TState, TAction>(
  reducer: Reducer<TState, TAction>,
  events: Array<StreamEvent>,
  initialState: TState
): TState {
  return events.reduce((state, event) => {
    // The event payload is the action
    return reducer(state, event.payload as TAction)
  }, initialState)
}

/**
 * Server-side reducer hook with useReducer-like API.
 *
 * Actions are persisted to the server stream and replayed through the reducer
 * to derive state. State is automatically synchronized across all clients
 * using the same path.
 *
 * @param reducer - A pure function that takes (state, action) and returns new state
 * @param initialState - The initial state value (used when stream is empty)
 * @param path - Optional shared path. Omit for per-component isolated state.
 * @returns Tuple of [state, dispatch] like React's useReducer
 *
 * @example
 * ```tsx
 * type Action = { type: 'increment' } | { type: 'decrement' } | { type: 'reset' }
 *
 * function counterReducer(state: number, action: Action): number {
 *   switch (action.type) {
 *     case 'increment': return state + 1
 *     case 'decrement': return state - 1
 *     case 'reset': return 0
 *   }
 * }
 *
 * function Counter() {
 *   const [count, dispatch] = useServerReducer(counterReducer, 0, 'counter')
 *
 *   return (
 *     <div>
 *       <span>{count}</span>
 *       <button onClick={() => dispatch({ type: 'increment' })}>+</button>
 *       <button onClick={() => dispatch({ type: 'decrement' })}>-</button>
 *       <button onClick={() => dispatch({ type: 'reset' })}>Reset</button>
 *     </div>
 *   )
 * }
 * ```
 */
export function useServerReducer<TState, TAction extends { type: string }>(
  reducer: Reducer<TState, TAction>,
  initialState: TState,
  path?: string,
  _options?: { reducerId?: string }
): UseServerReducerReturn<TState, TAction> {
  // Check for SSR hydration data
  const hydrationData = useHydrationData(path ?? ``)

  // Log hydration data for debugging (only once)
  const hasLoggedRef = useRef(false)
  useEffect(() => {
    if (hydrationData && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      console.log(
        `[useServerReducer] Hydrated data for path "${path ?? `(auto)`}":`,
        {
          state: hydrationData.state,
          offset: hydrationData.offset,
          reducerId: hydrationData.reducerId,
        }
      )
    }
  }, [hydrationData, path])

  // Memoize deriveState with the reducer
  const deriveState = useCallback(
    (events: Array<StreamEvent>, initial: TState) =>
      deriveStateFromActions(reducer, events, initial),
    [reducer]
  )

  // Use hydration data if available
  const effectiveInitialState = hydrationData
    ? (hydrationData.state as TState)
    : initialState

  const { state, append } = useStreamSubscription<TState>(path, {
    initialValue: effectiveInitialState,
    deriveState,
    initialOffset: hydrationData?.offset,
    hydratedState: hydrationData ? (hydrationData.state as TState) : undefined,
  })

  // Create dispatch function
  const dispatch: Dispatch<TAction> = useCallback(
    async (action: TAction) => {
      // Store the action as an event
      const event: StreamEvent<TAction> = {
        type: action.type,
        payload: action,
        ts: Date.now(),
      }
      await append(event)
    },
    [append]
  )

  return [state, dispatch]
}
