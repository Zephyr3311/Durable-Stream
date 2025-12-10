/**
 * Types for @durable-streams/react
 *
 * Server-side state management hooks with automatic sync across clients.
 */

// ============ Common Types ============

/**
 * Context value provided by PartyProvider
 */
export interface PartyContextValue {
  /** Base URL of the durable streams server (e.g., "http://localhost:8787/v1/stream") */
  serverUrl: string
  /** Optional headers to include in all requests */
  headers?: Record<string, string>
}

/**
 * All events are wrapped with metadata when stored in the stream
 */
export interface StreamEvent<T = unknown> {
  /** Event type (e.g., "set" for useState, action.type for useReducer) */
  type: string
  /** Event payload */
  payload: T
  /** Timestamp when event was created */
  ts: number
}

// ============ useServerState ============

/**
 * Setter function for useServerState, mirrors React's useState setter
 */
export type SetState<T> = (value: T | ((prev: T) => T)) => Promise<void>

/**
 * Return type of useServerState hook
 */
export type UseServerStateReturn<T> = [T, SetState<T>]

// ============ useServerReducer ============

/**
 * Reducer function type, mirrors React's useReducer
 */
export type Reducer<TState, TAction> = (
  state: TState,
  action: TAction
) => TState

/**
 * Dispatch function for useServerReducer
 */
export type Dispatch<TAction> = (action: TAction) => Promise<void>

/**
 * Return type of useServerReducer hook
 */
export type UseServerReducerReturn<TState, TAction> = [
  TState,
  Dispatch<TAction>,
]

// ============ useServerAtom ============

/**
 * Configuration for a server atom (basic)
 */
export interface ServerAtomConfig<T> {
  /** Stream path for this atom (required) */
  key: string
  /** Default/initial value */
  default: T
}

/**
 * Configuration for a derived atom (computed from other atoms)
 */
export interface DerivedAtomConfig<T> {
  /** Unique key for the derived atom */
  key: string
  /** Getter function to compute value from other atoms */
  get: (helpers: { get: <U>(atom: ServerAtomConfig<U>) => U }) => T
}

/**
 * Return type of useServerAtom for writable atoms
 */
export type UseServerAtomReturn<T> = [T, SetState<T>]

/**
 * Return type of useServerAtom for read-only derived atoms
 */
export type UseServerAtomReadOnlyReturn<T> = readonly [T]

// ============ Internal Types ============

/**
 * Internal state for stream subscription
 */
export interface StreamSubscriptionState<T> {
  /** All events received from stream */
  events: Array<StreamEvent<T>>
  /** Current computed state */
  state: T
  /** Current stream offset */
  offset: string | null
  /** Whether initial load is complete */
  isLoading: boolean
  /** Connection error if any */
  error: Error | null
  /** Whether connected and receiving live updates */
  isConnected: boolean
}
