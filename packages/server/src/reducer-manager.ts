/**
 * Server-side reducer management for computing state from events.
 */

import type { StreamMessage } from "./types"

/**
 * Reducer function signature
 */
export type Reducer<TState = unknown, TAction = unknown> = (
  state: TState,
  action: TAction
) => TState

/**
 * Reducer entry in the registry
 */
export interface ReducerEntry {
  id: string
  reducer: Reducer
  sourceFile?: string
  name?: string
}

/**
 * Built-in reducer ID for useServerState hooks
 */
export const BUILTIN_SET_STATE_REDUCER_ID = `__setState__`

/**
 * Built-in reducer for useServerState.
 * Simply returns the new value from 'set' actions.
 */
function setStateReducer(
  state: unknown,
  action: { type: string; payload?: unknown }
): unknown {
  if (action.type === `set` && `payload` in action) {
    return action.payload
  }
  return state
}

/**
 * Manages reducers for server-side state computation.
 */
export class ReducerManager {
  private registry = new Map<string, ReducerEntry>()

  constructor() {
    // Register the built-in setState reducer
    this.register({
      id: BUILTIN_SET_STATE_REDUCER_ID,
      reducer: setStateReducer,
      sourceFile: `__builtin__`,
      name: `__setStateReducer__`,
    })
  }

  /**
   * Register a reducer.
   */
  register(entry: ReducerEntry): void {
    this.registry.set(entry.id, entry)
  }

  /**
   * Register multiple reducers from a registry object.
   */
  registerFromObject(
    registry: Record<string, { reducer: Reducer; [key: string]: unknown }>
  ): void {
    for (const [id, entry] of Object.entries(registry)) {
      this.register({
        id,
        reducer: entry.reducer,
        sourceFile: entry.sourceFile as string | undefined,
        name: entry.name as string | undefined,
      })
    }
  }

  /**
   * Get a reducer by ID.
   */
  get(id: string): Reducer | undefined {
    return this.registry.get(id)?.reducer
  }

  /**
   * Check if a reducer exists.
   */
  has(id: string): boolean {
    return this.registry.has(id)
  }

  /**
   * Execute a reducer on a sequence of events.
   * Returns the final computed state.
   */
  reduce<TState>(
    reducerId: string,
    events: Array<{ type: string; [key: string]: unknown }>,
    initialState: TState
  ): { state: TState; error?: Error } {
    const reducer = this.get(reducerId)
    if (!reducer) {
      return {
        state: initialState,
        error: new Error(`Unknown reducer: ${reducerId}`),
      }
    }

    let state: unknown = initialState
    try {
      for (const event of events) {
        // For useServerState, the event IS the action (with type: 'set')
        // For useServerReducer, the event payload contains the action
        const action =
          reducerId === BUILTIN_SET_STATE_REDUCER_ID
            ? event
            : (event.payload ?? event)
        state = reducer(state, action)
      }
      return { state: state as TState }
    } catch (error) {
      return {
        state: initialState,
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }

  /**
   * Parse events from stream messages (JSON mode).
   */
  parseEvents(
    messages: Array<StreamMessage>
  ): Array<{ type: string; [key: string]: unknown }> {
    const events: Array<{ type: string; [key: string]: unknown }> = []

    for (const msg of messages) {
      const text = new TextDecoder().decode(msg.data)

      // Messages are stored with trailing comma, need to handle that
      const trimmed = text.trim()
      if (!trimmed || trimmed === `,`) continue

      // Remove trailing comma if present
      const jsonText = trimmed.endsWith(`,`) ? trimmed.slice(0, -1) : trimmed

      try {
        const parsed = JSON.parse(jsonText)
        if (Array.isArray(parsed)) {
          events.push(...parsed)
        } else if (parsed && typeof parsed === `object` && `type` in parsed) {
          events.push(parsed)
        }
      } catch {
        // Skip invalid JSON
        continue
      }
    }

    return events
  }

  /**
   * Compute state for a stream from its messages.
   */
  computeState<TState>(
    reducerId: string,
    messages: Array<StreamMessage>,
    initialState: TState
  ): { state: TState; error?: Error } {
    const events = this.parseEvents(messages)
    return this.reduce(reducerId, events, initialState)
  }

  /**
   * Validate an action by running the reducer and checking if state changed.
   */
  validateAction<TState>(
    reducerId: string,
    currentState: TState,
    action: { type: string; [key: string]: unknown }
  ): { valid: boolean; newState: TState; error?: Error } {
    const reducer = this.get(reducerId)
    if (!reducer) {
      return {
        valid: false,
        newState: currentState,
        error: new Error(`Unknown reducer: ${reducerId}`),
      }
    }

    try {
      const newState = reducer(currentState, action) as TState

      // Check if state actually changed
      const changed = newState !== currentState

      return {
        valid: changed,
        newState,
      }
    } catch (error) {
      return {
        valid: false,
        newState: currentState,
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }

  /**
   * List all registered reducer IDs.
   */
  list(): Array<string> {
    return Array.from(this.registry.keys())
  }
}

/**
 * Cached state for a stream
 */
export interface CachedState {
  state: unknown
  offset: string
  computedAt: number
}

/**
 * Cache for computed states.
 */
export class StateCache {
  private cache = new Map<string, CachedState>()

  /**
   * Get cached state if still valid (offset matches).
   */
  get(streamPath: string, currentOffset: string): CachedState | undefined {
    const cached = this.cache.get(streamPath)
    if (cached && cached.offset === currentOffset) {
      return cached
    }
    return undefined
  }

  /**
   * Set cached state.
   */
  set(streamPath: string, state: unknown, offset: string): void {
    this.cache.set(streamPath, {
      state,
      offset,
      computedAt: Date.now(),
    })
  }

  /**
   * Clear cache for a stream.
   */
  delete(streamPath: string): void {
    this.cache.delete(streamPath)
  }

  /**
   * Clear all cached states.
   */
  clear(): void {
    this.cache.clear()
  }
}
