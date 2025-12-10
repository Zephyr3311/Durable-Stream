/**
 * SSR utilities for TanStack Start integration.
 */

import type { HydratedStream } from "./hydration.js"

/**
 * Built-in reducer ID for useServerState hooks.
 * Matches the server-side constant.
 */
export const BUILTIN_SET_STATE_REDUCER_ID = `__setState__`

/**
 * Reducer function type for local state computation
 */
export type Reducer<TState = unknown, TAction = unknown> = (
  state: TState,
  action: TAction
) => TState

/**
 * Event from the stream
 */
export interface StreamEvent {
  type: string
  payload?: unknown
  ts?: number
  [key: string]: unknown
}

/**
 * Response from the /events endpoint
 */
export interface FetchEventsResponse {
  events: Array<StreamEvent>
  offset: string | null
  /** The offset we requested from (for incremental sync) */
  fromOffset?: string | null
}

// ============================================================================
// SSR State Cache - for incremental sync between SSR requests
// ============================================================================

/**
 * Cached state entry for a stream
 */
export interface CachedStreamState {
  state: unknown
  offset: string
  cachedAt: number
}

/**
 * In-memory cache for SSR state.
 * This cache lives in the SSR server process (TanStack Start).
 * On subsequent SSR requests, we can fetch only new events since the cached offset.
 */
export class SSRStateCache {
  private cache = new Map<string, CachedStreamState>()

  /**
   * Get cached state for a stream path
   */
  get(path: string): CachedStreamState | undefined {
    return this.cache.get(path)
  }

  /**
   * Set cached state for a stream path
   */
  set(path: string, state: unknown, offset: string): void {
    this.cache.set(path, {
      state,
      offset,
      cachedAt: Date.now(),
    })
  }

  /**
   * Clear cache for a specific path
   */
  delete(path: string): void {
    this.cache.delete(path)
  }

  /**
   * Clear all cached states
   */
  clear(): void {
    this.cache.clear()
  }

  /**
   * Get cache stats for debugging
   */
  stats(): { size: number; paths: Array<string> } {
    return {
      size: this.cache.size,
      paths: Array.from(this.cache.keys()),
    }
  }
}

/**
 * Global SSR state cache instance.
 * This is shared across all SSR requests in the same server process.
 */
export const ssrStateCache: SSRStateCache = new SSRStateCache()

/**
 * Options for creating a server state loader
 */
export interface CreateServerStateLoaderOptions {
  /**
   * Base URL for the durable streams server
   */
  serverUrl: string
  /**
   * Stream path
   */
  path: string
  /**
   * Reducer ID (use BUILTIN_SET_STATE_REDUCER_ID for useServerState)
   */
  reducerId: string
  /**
   * Initial state (used if stream doesn't exist)
   */
  initialState: unknown
  /**
   * Additional headers to include in the request
   */
  headers?: Record<string, string>
}

/**
 * Fetch hydration data for a stream from the server.
 * Use this in TanStack Start loaders to get pre-computed state for SSR.
 *
 * Example usage:
 * ```ts
 * const getTodoState = createServerFn({ method: 'GET' }).handler(async () => {
 *   return fetchStreamState({
 *     serverUrl: process.env.DURABLE_STREAMS_URL!,
 *     path: 'demo/todos',
 *     reducerId: 'todoReducer_a1b2c3',
 *     initialState: { todos: [], nextId: 1 },
 *   })
 * })
 * ```
 */
export async function fetchStreamState(
  options: CreateServerStateLoaderOptions
): Promise<HydratedStream> {
  const { serverUrl, path, reducerId, initialState, headers = {} } = options

  const url = new URL(`${serverUrl}/${path}/state`)
  url.searchParams.set(`reducerId`, reducerId)
  url.searchParams.set(`initialState`, JSON.stringify(initialState))

  try {
    const response = await fetch(url.toString(), {
      method: `GET`,
      headers: {
        Accept: `application/json`,
        ...headers,
      },
    })

    if (!response.ok) {
      // Return initial state if request fails
      return {
        state: initialState,
        offset: null,
        reducerId,
      }
    }

    const data = await response.json()
    return {
      state: data.state ?? initialState,
      offset: data.offset ?? null,
      reducerId,
    }
  } catch {
    // Return initial state on error
    return {
      state: initialState,
      offset: null,
      reducerId,
    }
  }
}

/**
 * Fetch multiple streams in parallel for SSR.
 *
 * Example usage:
 * ```ts
 * const loadDemoData = createServerFn({ method: 'GET' }).handler(async () => {
 *   return fetchMultipleStreamStates(process.env.DURABLE_STREAMS_URL!, [
 *     { path: 'demo/counter', reducerId: BUILTIN_SET_STATE_REDUCER_ID, initialState: 0 },
 *     { path: 'demo/todos', reducerId: 'todoReducer_a1b2c3', initialState: { todos: [], nextId: 1 } },
 *   ])
 * })
 * ```
 */
export async function fetchMultipleStreamStates(
  serverUrl: string,
  streams: Array<{
    path: string
    reducerId: string
    initialState: unknown
  }>,
  headers?: Record<string, string>
): Promise<Record<string, HydratedStream>> {
  const results = await Promise.all(
    streams.map((stream) =>
      fetchStreamState({
        serverUrl,
        path: stream.path,
        reducerId: stream.reducerId,
        initialState: stream.initialState,
        headers,
      }).then((result) => ({ path: stream.path, result }))
    )
  )

  const data: Record<string, HydratedStream> = {}
  for (const { path, result } of results) {
    data[path] = result
  }
  return data
}

/**
 * Generate the HTML script tag content for embedding hydration data.
 * Use this in your SSR template to embed the data.
 *
 * Example:
 * ```tsx
 * <script
 *   id="__DURABLE_STREAMS_DATA__"
 *   type="application/json"
 *   dangerouslySetInnerHTML={{
 *     __html: generateHydrationScript(data),
 *   }}
 * />
 * ```
 */
export function generateHydrationScript(
  data: Record<string, HydratedStream>
): string {
  // Escape for safe embedding in HTML
  return JSON.stringify(data)
    .replace(/</g, `\\u003c`)
    .replace(/>/g, `\\u003e`)
    .replace(/&/g, `\\u0026`)
}

// ============================================================================
// NEW: Local reducer computation (no server-side reducer knowledge needed)
// ============================================================================

/**
 * Options for fetching stream events
 */
export interface FetchStreamEventsOptions {
  /** Fetch events starting after this offset (for incremental sync) */
  fromOffset?: string
  /** Additional headers */
  headers?: Record<string, string>
}

/**
 * Fetch raw events from a stream.
 * The server just returns events, no reducer needed.
 * Supports incremental sync via fromOffset option.
 */
export async function fetchStreamEvents(
  serverUrl: string,
  path: string,
  options?: FetchStreamEventsOptions
): Promise<FetchEventsResponse> {
  const { fromOffset, headers } = options ?? {}
  const url = new URL(`${serverUrl}/${path}/events`)

  // Add fromOffset for incremental sync
  if (fromOffset) {
    url.searchParams.set(`fromOffset`, fromOffset)
  }

  try {
    const response = await fetch(url.toString(), {
      method: `GET`,
      headers: {
        Accept: `application/json`,
        ...headers,
      },
    })

    if (!response.ok) {
      return { events: [], offset: null }
    }

    return await response.json()
  } catch {
    return { events: [], offset: null }
  }
}

/**
 * Built-in reducer for useServerState.
 * Simply returns the payload from 'set' actions.
 */
export function setStateReducer<T>(
  state: T,
  action: { type: string; payload?: T }
): T {
  if (action.type === `set` && `payload` in action) {
    return action.payload as T
  }
  return state
}

/**
 * Compute state locally from events using a reducer.
 * This runs on the SSR server (TanStack Start), not the durable-streams server.
 *
 * Event structure differs by hook type:
 * - useServerState: event IS the action { type: 'set', payload: value }
 * - useServerReducer: event.payload contains the action { type: 'add', ... }
 */
export function computeStateFromEvents<TState, TAction>(
  events: Array<StreamEvent>,
  reducer: Reducer<TState, TAction>,
  initialState: TState,
  options?: { usePayloadAsAction?: boolean }
): TState {
  const usePayloadAsAction = options?.usePayloadAsAction ?? false

  return events.reduce((state, event) => {
    // For useServerReducer, the action is nested in event.payload
    // For useServerState, the event itself is the action
    const action = usePayloadAsAction
      ? (event.payload as TAction)
      : (event as unknown as TAction)
    return reducer(state, action)
  }, initialState)
}

/**
 * Options for loading stream state with local reducer computation
 */
export interface LoadStreamWithReducerOptions<TState, TAction> {
  serverUrl: string
  path: string
  reducer: Reducer<TState, TAction>
  initialState: TState
  headers?: Record<string, string>
  /**
   * For useServerReducer streams, set to true.
   * The action is nested inside event.payload.
   * For useServerState streams, leave as false (default).
   */
  usePayloadAsAction?: boolean
  /**
   * Enable incremental sync using SSR state cache.
   * When enabled, subsequent SSR requests will only fetch new events
   * since the last cached offset, improving SSR performance.
   * Default: true
   */
  useCache?: boolean
}

/**
 * Load stream state by fetching events and computing state locally.
 * Use this when you want to run the reducer on your SSR server
 * instead of requiring the durable-streams server to know about reducers.
 *
 * Supports incremental sync: on subsequent SSR requests, only fetches
 * new events since the last cached offset and applies them to the cached state.
 *
 * Example usage:
 * ```ts
 * import { reducerRegistry } from 'virtual:durable-streams/reducer-registry'
 *
 * const loadTodos = createServerFn({ method: 'GET' }).handler(async () => {
 *   return loadStreamWithReducer({
 *     serverUrl: process.env.DURABLE_STREAMS_URL!,
 *     path: 'demo/todos',
 *     reducer: reducerRegistry['todoReducer_abc123'].reducer,
 *     initialState: { todos: [], nextId: 1 },
 *   })
 * })
 * ```
 */
export async function loadStreamWithReducer<TState, TAction>(
  options: LoadStreamWithReducerOptions<TState, TAction>
): Promise<HydratedStream> {
  const {
    serverUrl,
    path,
    reducer,
    initialState,
    headers,
    usePayloadAsAction,
    useCache = true,
  } = options

  // Check for cached state
  const cached = useCache ? ssrStateCache.get(path) : undefined

  // Fetch events (from cache offset if available, otherwise all events)
  const { events, offset } = await fetchStreamEvents(serverUrl, path, {
    fromOffset: cached?.offset,
    headers,
  })

  let state: TState

  if (cached && events.length === 0 && offset === cached.offset) {
    // No new events since cached state - use cached state directly
    console.log(
      `[SSR Cache] ${path}: cache hit, no new events (offset: ${offset})`
    )
    state = cached.state as TState
  } else if (cached && events.length > 0) {
    // Have cached state and new events - apply new events to cached state
    console.log(
      `[SSR Cache] ${path}: incremental sync, ${events.length} new events (from offset: ${cached.offset} to: ${offset})`
    )
    state = computeStateFromEvents(events, reducer, cached.state as TState, {
      usePayloadAsAction,
    })
  } else {
    // No cache or cache miss - compute from scratch (events contains all events)
    console.log(
      `[SSR Cache] ${path}: full load, ${events.length} events (offset: ${offset})`
    )
    state = computeStateFromEvents(events, reducer, initialState, {
      usePayloadAsAction,
    })
  }

  // Update cache with new state and offset
  if (useCache && offset) {
    ssrStateCache.set(path, state, offset)
  }

  return {
    state,
    offset,
    reducerId: `__local__`, // Mark as locally computed
  }
}

/**
 * Stream config for loading multiple streams with local reducers
 */
export interface StreamWithReducerConfig<TState = unknown, TAction = unknown> {
  path: string
  reducer: Reducer<TState, TAction>
  initialState: TState
  /**
   * For useServerReducer streams, set to true.
   * For useServerState streams, leave as false (default).
   */
  usePayloadAsAction?: boolean
  /**
   * Enable incremental sync using SSR state cache.
   * Default: true
   */
  useCache?: boolean
}

/**
 * Load multiple streams with local reducer computation.
 *
 * Example usage:
 * ```ts
 * import { reducerRegistry } from 'virtual:durable-streams/reducer-registry'
 *
 * const loadDemoData = createServerFn({ method: 'GET' }).handler(async () => {
 *   return loadMultipleStreamsWithReducers(
 *     process.env.DURABLE_STREAMS_URL!,
 *     [
 *       {
 *         path: 'demo/counter',
 *         reducer: setStateReducer,
 *         initialState: 0,
 *       },
 *       {
 *         path: 'demo/todos',
 *         reducer: reducerRegistry['todoReducer_abc123'].reducer,
 *         initialState: { todos: [], nextId: 1 },
 *       },
 *     ]
 *   )
 * })
 * ```
 */
export async function loadMultipleStreamsWithReducers(
  serverUrl: string,
  streams: Array<StreamWithReducerConfig>,
  headers?: Record<string, string>
): Promise<Record<string, HydratedStream>> {
  const results = await Promise.all(
    streams.map(async (config) => {
      const result = await loadStreamWithReducer({
        serverUrl,
        path: config.path,
        reducer: config.reducer,
        initialState: config.initialState,
        headers,
        usePayloadAsAction: config.usePayloadAsAction,
        useCache: config.useCache,
      })
      return { path: config.path, result }
    })
  )

  const data: Record<string, HydratedStream> = {}
  for (const { path, result } of results) {
    data[path] = result
  }
  return data
}
