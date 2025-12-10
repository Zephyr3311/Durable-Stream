import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { DurableStream } from "@durable-streams/writer"
import { usePartyContext } from "./PartyProvider.js"
import { devtoolsAPI } from "./devtools.js"
import type { StreamEvent } from "./types.js"

/**
 * Options for useStreamSubscription
 */
interface UseStreamSubscriptionOptions<T> {
  /** Initial value before any events are loaded */
  initialValue: T
  /** Function to derive state from events */
  deriveState: (events: Array<StreamEvent>, initialValue: T) => T
  /**
   * Initial offset to start reading from (for SSR hydration).
   * If provided, the subscription will skip events before this offset.
   */
  initialOffset?: string | null
  /**
   * Pre-hydrated state from SSR.
   * If provided, this will be used as the initial state instead of computing from events.
   */
  hydratedState?: T
}

/**
 * Return type of useStreamSubscription
 */
interface UseStreamSubscriptionReturn<T> {
  /** Current computed state */
  state: T
  /** Append an event to the stream */
  append: (event: StreamEvent) => Promise<void>
  /** Whether initial load is in progress */
  isLoading: boolean
  /** Connection error if any */
  error: Error | null
  /** Whether connected and receiving live updates */
  isConnected: boolean
  /** The stream path being used */
  path: string
}

/**
 * Generate a unique path for per-component state
 */
function generateUniquePath(): string {
  return `__auto__${crypto.randomUUID()}`
}

/**
 * Internal hook for subscribing to a durable stream.
 * This is the foundation for useServerState, useServerReducer, and useServerAtom.
 *
 * @param path - Optional stream path. If not provided, generates a unique path.
 * @param options - Configuration including initialValue and deriveState function
 * @returns State, append function, and connection status
 */
export function useStreamSubscription<T>(
  path: string | undefined,
  options: UseStreamSubscriptionOptions<T>
): UseStreamSubscriptionReturn<T> {
  const { serverUrl, headers } = usePartyContext()
  const { initialValue, deriveState, initialOffset, hydratedState } = options

  // Track whether we've used the hydrated state (for future use)
  const _hasHydratedRef = useRef(hydratedState !== undefined)

  // Generate stable path if not provided
  const stablePathRef = useRef<string | null>(null)
  if (path) {
    stablePathRef.current = path
  } else if (!stablePathRef.current) {
    stablePathRef.current = generateUniquePath()
  }
  const streamPath = stablePathRef.current

  // Track events and state
  const [events, setEvents] = useState<Array<StreamEvent>>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const [devtoolsVersion, setDevtoolsVersion] = useState(0)

  // Refs for cleanup and stream instance
  const abortControllerRef = useRef<AbortController | null>(null)
  const streamRef = useRef<DurableStream | null>(null)

  // Register with devtools
  useEffect(() => {
    devtoolsAPI.registerStream(streamPath, initialValue)
    return () => devtoolsAPI.unregisterStream(streamPath)
  }, [streamPath, initialValue])

  // Sync events to devtools and compute states at each index
  useEffect(() => {
    devtoolsAPI.setEvents(streamPath, events)
    // Compute and store state at each event index
    for (let i = 0; i < events.length; i++) {
      const eventsUpToIndex = events.slice(0, i + 1)
      const stateAtIndex = deriveState(eventsUpToIndex, initialValue)
      devtoolsAPI.setComputedState(streamPath, i, stateAtIndex)
    }
  }, [streamPath, events, deriveState, initialValue])

  // Subscribe to devtools time-travel changes
  useEffect(() => {
    return devtoolsAPI.subscribe(() => setDevtoolsVersion((v) => v + 1))
  }, [])

  // Compute state from events (with time-travel and skip support)
  const state = useMemo(() => {
    // devtoolsVersion is used to trigger recalculation when devtools state changes
    // Read it explicitly to ensure React tracks it as a dependency
    const version = devtoolsVersion
    const streamState = devtoolsAPI.getStreamState(streamPath)

    if (streamState) {
      // Get events up to current index (for time-travel) and filter out skipped ones
      let effectiveEvents: Array<StreamEvent>

      if (streamState.isTimeTraveling) {
        // When time-traveling, only include events up to currentIndex
        if (streamState.currentIndex === -1) {
          // At initial state - no events
          effectiveEvents = []
        } else {
          // Ensure currentIndex is within bounds of the component's events array
          // (which may differ from devtools store if events are still streaming in)
          const maxIndex = Math.min(streamState.currentIndex, events.length - 1)
          if (maxIndex < 0) {
            // No events available yet
            effectiveEvents = []
          } else {
            // Include events from 0 to currentIndex (inclusive)
            const endIndex = maxIndex + 1
            effectiveEvents = events.slice(0, endIndex)
          }
        }
        // Filter out skipped events (using original indices)
        effectiveEvents = effectiveEvents.filter(
          (_, i) => !streamState.skippedIndexes.has(i)
        )
      } else {
        // Not time-traveling - use all events except skipped ones
        effectiveEvents = events.filter(
          (_, i) => !streamState.skippedIndexes.has(i)
        )
      }

      // Use version to ensure this memo recalculates when devtools change
      void version
      return deriveState(effectiveEvents, initialValue)
    }
    void version
    return deriveState(events, initialValue)
  }, [events, initialValue, deriveState, streamPath, devtoolsVersion])

  // Append function
  const append = useCallback(
    async (event: StreamEvent) => {
      if (!streamRef.current) {
        throw new Error(`Stream not connected`)
      }
      // Ensure stream is created with JSON content type
      try {
        await streamRef.current.head()
      } catch {
        // Stream doesn't exist, create it
        await DurableStream.create({
          url: `${serverUrl}/${streamPath}`,
          contentType: `application/json`,
          headers,
        })
      }
      // For JSON mode, pass the raw object - the writer handles serialization
      await streamRef.current.append(event)
    },
    [serverUrl, streamPath, headers]
  )

  // Subscribe to stream on mount
  useEffect(() => {
    const controller = new AbortController()
    abortControllerRef.current = controller

    const subscribe = async () => {
      setIsLoading(true)
      setError(null)
      setEvents([])

      try {
        // Create stream instance
        const stream = new DurableStream({
          url: `${serverUrl}/${streamPath}`,
          headers,
        })
        streamRef.current = stream

        // Check if stream exists, create if not
        try {
          await stream.head()
        } catch {
          // Stream doesn't exist, create it with JSON content type
          await DurableStream.create({
            url: `${serverUrl}/${streamPath}`,
            contentType: `application/json`,
            headers,
          })
        }

        // Determine start offset:
        // - If we have hydration data with an offset, start from there
        // - Otherwise start from the beginning (-1)
        const startOffset = initialOffset ?? `-1`

        // Start reading from the appropriate offset
        let isFirstChunk = true
        for await (const chunk of stream.read({
          offset: startOffset,
          live: `long-poll`,
          signal: controller.signal,
        })) {
          if (isFirstChunk) {
            setIsLoading(false)
            isFirstChunk = false
          }
          setIsConnected(true)

          // Parse the chunk data as JSON events
          // Server returns JSON array format: [event1, event2, ...]
          const text = new TextDecoder().decode(chunk.data)

          if (text.trim()) {
            try {
              const parsed = JSON.parse(text)
              const newEvents: Array<StreamEvent> = []

              // Helper to add event if valid
              const addIfValid = (item: unknown) => {
                if (item && typeof item === `object`) {
                  const obj = item as Record<string, unknown>
                  if (`type` in obj) {
                    newEvents.push(obj as StreamEvent)
                  }
                }
              }

              if (Array.isArray(parsed)) {
                // JSON array response from server
                for (const item of parsed) {
                  addIfValid(item)
                }
              } else {
                addIfValid(parsed)
              }

              if (newEvents.length > 0) {
                setEvents((prev) => [...prev, ...newEvents])
              }
            } catch (e) {
              console.warn(`Failed to parse JSON response:`, text, e)
            }
          }
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === `AbortError`) {
          // Normal cleanup, ignore
          return
        }
        setError(err instanceof Error ? err : new Error(String(err)))
        setIsConnected(false)
      } finally {
        setIsLoading(false)
      }
    }

    void subscribe()

    return () => {
      controller.abort()
      abortControllerRef.current = null
      streamRef.current = null
    }
  }, [serverUrl, streamPath, headers, initialOffset])

  return {
    state,
    append,
    isLoading,
    error,
    isConnected,
    path: streamPath,
  }
}
