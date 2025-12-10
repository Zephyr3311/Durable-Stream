import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import * as Diff from "diff"
import type { ReactNode } from "react"
import type { StreamEvent } from "./types.js"

// ============ Devtools Store ============

interface StreamState {
  path: string
  events: Array<StreamEvent>
  currentIndex: number // For time-travel: which event we're "at"
  isTimeTraveling: boolean
  skippedIndexes: Set<number> // For skip functionality
  // Computed states at each event index (populated by hooks)
  computedStates: Map<number, unknown>
  // The initial value for this stream
  initialValue: unknown
}

interface DevtoolsStore {
  streams: Map<string, StreamState>
  subscribers: Set<() => void>
}

const globalStore: DevtoolsStore = {
  streams: new Map(),
  subscribers: new Set(),
}

function notifySubscribers() {
  globalStore.subscribers.forEach((cb) => cb())
}

// ============ Devtools API ============

export interface DevtoolsAPI {
  /** Register a stream for tracking */
  registerStream: (path: string, initialValue?: unknown) => void
  /** Unregister a stream */
  unregisterStream: (path: string) => void
  /** Record an event for a stream */
  recordEvent: (path: string, event: StreamEvent) => void
  /** Set all events for a stream (on initial load) */
  setEvents: (path: string, events: Array<StreamEvent>) => void
  /** Set computed state at a specific index */
  setComputedState: (path: string, index: number, state: unknown) => void
  /** Time-travel to a specific event index */
  timeTravel: (path: string, index: number) => void
  /** Exit time-travel mode */
  exitTimeTravel: (path: string) => void
  /** Skip/unskip an action */
  toggleSkip: (path: string, index: number) => void
  /** Get current state for a stream */
  getStreamState: (path: string) => StreamState | undefined
  /** Subscribe to changes */
  subscribe: (callback: () => void) => () => void
  /** Get all tracked streams */
  getAllStreams: () => Map<string, StreamState>
  /** Get effective events (excluding skipped) */
  getEffectiveEvents: (path: string) => Array<StreamEvent>
}

export const devtoolsAPI: DevtoolsAPI = {
  registerStream(path: string, initialValue?: unknown) {
    if (!globalStore.streams.has(path)) {
      globalStore.streams.set(path, {
        path,
        events: [],
        currentIndex: -1,
        isTimeTraveling: false,
        skippedIndexes: new Set(),
        computedStates: new Map(),
        initialValue,
      })
      notifySubscribers()
    }
  },

  unregisterStream(path: string) {
    globalStore.streams.delete(path)
    notifySubscribers()
  },

  recordEvent(path: string, event: StreamEvent) {
    const state = globalStore.streams.get(path)
    if (state && !state.isTimeTraveling) {
      state.events.push(event)
      state.currentIndex = state.events.length - 1
      notifySubscribers()
    }
  },

  setEvents(path: string, events: Array<StreamEvent>) {
    const state = globalStore.streams.get(path)
    if (state) {
      state.events = events
      state.currentIndex = events.length - 1
      state.isTimeTraveling = false
      notifySubscribers()
    }
  },

  setComputedState(path: string, index: number, computedState: unknown) {
    const state = globalStore.streams.get(path)
    if (state) {
      state.computedStates.set(index, computedState)
      // Don't notify - this is called frequently during renders
    }
  },

  timeTravel(path: string, index: number) {
    const state = globalStore.streams.get(path)
    if (state) {
      // Allow -1 for initial state, or any valid index within events array
      if (index === -1 || (index >= 0 && index < state.events.length)) {
        state.currentIndex = index
        state.isTimeTraveling = true
        notifySubscribers()
      }
    }
  },

  exitTimeTravel(path: string) {
    const state = globalStore.streams.get(path)
    if (state) {
      state.currentIndex = state.events.length - 1
      state.isTimeTraveling = false
      notifySubscribers()
    }
  },

  toggleSkip(path: string, index: number) {
    const state = globalStore.streams.get(path)
    if (state) {
      if (state.skippedIndexes.has(index)) {
        state.skippedIndexes.delete(index)
      } else {
        state.skippedIndexes.add(index)
      }
      notifySubscribers()
    }
  },

  getStreamState(path: string) {
    return globalStore.streams.get(path)
  },

  subscribe(callback: () => void) {
    globalStore.subscribers.add(callback)
    return () => {
      globalStore.subscribers.delete(callback)
    }
  },

  getAllStreams() {
    return globalStore.streams
  },

  getEffectiveEvents(path: string) {
    const state = globalStore.streams.get(path)
    if (!state) return []
    return state.events.filter((_, i) => !state.skippedIndexes.has(i))
  },
}

// ============ Devtools Context ============

const DevtoolsContext = createContext<DevtoolsAPI | null>(null)

export function useDevtoolsAPI(): DevtoolsAPI | null {
  return useContext(DevtoolsContext)
}

// ============ Redux DevTools Style Panel ============

const styles = `
  .rdx-devtools {
    font-family: Monaco, Menlo, "Ubuntu Mono", Consolas, source-code-pro, monospace;
    font-size: 12px;
    background: #2a2f3a;
    color: #a4a6a9;
    height: 100%;
    display: flex;
    flex-direction: column;
    user-select: none;
  }

  /* Top toolbar */
  .rdx-toolbar {
    display: flex;
    align-items: center;
    padding: 0 8px;
    height: 30px;
    background: #1e2227;
    border-bottom: 1px solid #181a1f;
    gap: 4px;
  }
  .rdx-toolbar-title {
    font-weight: 600;
    color: #e8e8e8;
    margin-right: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .rdx-toolbar-btn {
    background: transparent;
    border: none;
    color: #8e9297;
    padding: 4px 8px;
    cursor: pointer;
    font-size: 11px;
    border-radius: 3px;
  }
  .rdx-toolbar-btn:hover {
    background: #363b44;
    color: #e8e8e8;
  }
  .rdx-toolbar-btn.active {
    background: #4f5b66;
    color: #e8e8e8;
  }
  .rdx-toolbar-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .rdx-toolbar-separator {
    width: 1px;
    height: 16px;
    background: #3a3f4b;
    margin: 0 4px;
  }

  /* Stream selector */
  .rdx-stream-select {
    background: #1e2227;
    border: 1px solid #3a3f4b;
    color: #e8e8e8;
    padding: 4px 8px;
    border-radius: 3px;
    font-size: 11px;
    font-family: inherit;
    min-width: 120px;
  }

  /* Main content */
  .rdx-main {
    display: flex;
    flex: 1;
    overflow: hidden;
  }

  /* Action list (left panel) */
  .rdx-actions {
    width: 280px;
    min-width: 200px;
    border-right: 1px solid #181a1f;
    display: flex;
    flex-direction: column;
    background: #252830;
  }
  .rdx-actions-header {
    padding: 8px 12px;
    font-size: 11px;
    color: #6e7681;
    border-bottom: 1px solid #181a1f;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .rdx-actions-list {
    flex: 1;
    overflow-y: auto;
  }
  .rdx-action-item {
    padding: 8px 12px;
    border-bottom: 1px solid #1e2227;
    cursor: pointer;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    position: relative;
  }
  .rdx-action-item:hover {
    background: #2d323c;
  }
  .rdx-action-item.selected {
    background: #3d4450;
  }
  .rdx-action-item.skipped {
    opacity: 0.4;
    text-decoration: line-through;
  }
  .rdx-action-item.future {
    opacity: 0.5;
  }
  .rdx-action-index {
    color: #6e7681;
    font-size: 10px;
    min-width: 24px;
  }
  .rdx-action-type {
    color: #79b8ff;
    font-weight: 500;
    flex: 1;
    word-break: break-word;
  }
  .rdx-action-time {
    color: #6e7681;
    font-size: 10px;
  }
  .rdx-action-stream {
    color: #6e7681;
    font-size: 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rdx-action-buttons {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    display: none;
    gap: 4px;
  }
  .rdx-action-item:hover .rdx-action-buttons {
    display: flex;
  }
  .rdx-action-btn {
    background: #4f5b66;
    border: none;
    color: #e8e8e8;
    padding: 2px 6px;
    font-size: 10px;
    border-radius: 2px;
    cursor: pointer;
  }
  .rdx-action-btn:hover {
    background: #5f6b76;
  }
  .rdx-action-btn.skip-active {
    background: #f97583;
    color: #1e2227;
  }

  /* Inspector (right panel) */
  .rdx-inspector {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .rdx-tabs {
    display: flex;
    background: #1e2227;
    border-bottom: 1px solid #181a1f;
  }
  .rdx-tab {
    padding: 8px 16px;
    font-size: 11px;
    color: #8e9297;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    background: transparent;
    border-top: none;
    border-left: none;
    border-right: none;
  }
  .rdx-tab:hover {
    color: #e8e8e8;
  }
  .rdx-tab.active {
    color: #79b8ff;
    border-bottom-color: #79b8ff;
  }
  .rdx-inspector-content {
    flex: 1;
    overflow: auto;
    padding: 12px;
    background: #2a2f3a;
  }

  /* JSON Tree */
  .rdx-tree {
    font-size: 12px;
    line-height: 1.6;
  }
  .rdx-tree-key {
    color: #79b8ff;
  }
  .rdx-tree-string {
    color: #9ecbff;
  }
  .rdx-tree-number {
    color: #79b8ff;
  }
  .rdx-tree-boolean {
    color: #f97583;
  }
  .rdx-tree-null {
    color: #6e7681;
  }
  .rdx-tree-bracket {
    color: #6e7681;
  }

  /* Diff view */
  .rdx-diff-container {
    font-family: Monaco, Menlo, "Ubuntu Mono", Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
    background: #1e2227;
    border-radius: 4px;
    overflow: auto;
  }
  .rdx-diff-line {
    display: flex;
    padding: 1px 0;
    white-space: pre;
  }
  .rdx-diff-gutter {
    width: 20px;
    min-width: 20px;
    text-align: center;
    user-select: none;
    color: #6e7681;
  }
  .rdx-diff-content {
    flex: 1;
    padding-right: 8px;
  }
  .rdx-diff-unchanged {
    background: transparent;
    color: #a4a6a9;
  }
  .rdx-diff-added {
    background: rgba(46, 160, 67, 0.25);
    color: #85e89d;
  }
  .rdx-diff-added .rdx-diff-gutter {
    background: rgba(46, 160, 67, 0.4);
    color: #85e89d;
  }
  .rdx-diff-removed {
    background: rgba(248, 81, 73, 0.25);
    color: #f97583;
  }
  .rdx-diff-removed .rdx-diff-gutter {
    background: rgba(248, 81, 73, 0.4);
    color: #f97583;
  }
  .rdx-diff-row {
    padding: 2px 8px;
    font-family: inherit;
  }

  /* Dispatch panel */
  .rdx-dispatch {
    padding: 12px;
  }
  .rdx-dispatch-input {
    width: 100%;
    min-height: 80px;
    background: #1e2227;
    border: 1px solid #3a3f4b;
    color: #e8e8e8;
    font-family: inherit;
    font-size: 12px;
    padding: 8px;
    border-radius: 4px;
    resize: vertical;
  }
  .rdx-dispatch-input:focus {
    outline: none;
    border-color: #79b8ff;
  }
  .rdx-dispatch-btn {
    margin-top: 8px;
    background: #238636;
    border: none;
    color: #fff;
    padding: 6px 16px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
  }
  .rdx-dispatch-btn:hover {
    background: #2ea043;
  }
  .rdx-dispatch-btn:disabled {
    background: #3a3f4b;
    cursor: default;
  }
  .rdx-dispatch-error {
    color: #f97583;
    font-size: 11px;
    margin-top: 8px;
  }

  /* Slider (time-travel) */
  .rdx-slider-container {
    padding: 8px 12px;
    background: #1e2227;
    border-top: 1px solid #181a1f;
  }
  .rdx-slider {
    width: 100%;
    height: 4px;
    -webkit-appearance: none;
    background: #3a3f4b;
    border-radius: 2px;
    cursor: pointer;
  }
  .rdx-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    background: #79b8ff;
    border-radius: 50%;
    cursor: grab;
  }
  .rdx-slider::-webkit-slider-thumb:active {
    cursor: grabbing;
  }
  .rdx-slider-label {
    text-align: center;
    font-size: 10px;
    color: #6e7681;
    margin-top: 4px;
  }

  /* Empty state */
  .rdx-empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: #6e7681;
    font-size: 13px;
    flex-direction: column;
    gap: 8px;
  }
  .rdx-empty-icon {
    font-size: 32px;
    opacity: 0.5;
  }

  /* Time travel indicator */
  .rdx-time-travel-bar {
    background: #d29922;
    color: #1e2227;
    padding: 4px 12px;
    font-size: 11px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .rdx-time-travel-bar button {
    background: #1e2227;
    color: #d29922;
    border: none;
    padding: 2px 8px;
    border-radius: 3px;
    cursor: pointer;
    font-size: 10px;
    font-weight: 600;
  }
  .rdx-time-travel-bar button:hover {
    background: #2a2f3a;
  }
`

interface JsonTreeProps {
  data: unknown
  level?: number
}

function JsonTree({ data, level = 0 }: JsonTreeProps): JSX.Element {
  const indent = level * 16

  if (data === null) {
    return <span className="rdx-tree-null">null</span>
  }

  if (data === undefined) {
    return <span className="rdx-tree-null">undefined</span>
  }

  if (typeof data === `string`) {
    return <span className="rdx-tree-string">"{data}"</span>
  }

  if (typeof data === `number`) {
    return <span className="rdx-tree-number">{data}</span>
  }

  if (typeof data === `boolean`) {
    return <span className="rdx-tree-boolean">{data.toString()}</span>
  }

  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <span className="rdx-tree-bracket">[]</span>
    }
    return (
      <div>
        <span className="rdx-tree-bracket">[</span>
        {data.map((item, i) => (
          <div key={i} style={{ marginLeft: indent + 16 }}>
            <JsonTree data={item} level={level + 1} />
            {i < data.length - 1 && <span>,</span>}
          </div>
        ))}
        <div style={{ marginLeft: indent }}>
          <span className="rdx-tree-bracket">]</span>
        </div>
      </div>
    )
  }

  if (typeof data === `object`) {
    const entries = Object.entries(data)
    if (entries.length === 0) {
      return <span className="rdx-tree-bracket">{`{}`}</span>
    }
    return (
      <div>
        <span className="rdx-tree-bracket">{`{`}</span>
        {entries.map(([key, value], i) => (
          <div key={key} style={{ marginLeft: indent + 16 }}>
            <span className="rdx-tree-key">"{key}"</span>
            <span>: </span>
            <JsonTree data={value} level={level + 1} />
            {i < entries.length - 1 && <span>,</span>}
          </div>
        ))}
        <div style={{ marginLeft: indent }}>
          <span className="rdx-tree-bracket">{`}`}</span>
        </div>
      </div>
    )
  }

  return <span>{String(data)}</span>
}

interface DiffViewProps {
  prev: unknown
  next: unknown
}

function DiffView({ prev, next }: DiffViewProps): JSX.Element {
  const prevStr = JSON.stringify(prev, null, 2)
  const nextStr = JSON.stringify(next, null, 2)

  if (prevStr === nextStr) {
    return (
      <div className="rdx-diff-row" style={{ color: `#6e7681` }}>
        No changes
      </div>
    )
  }

  // Use diff library for proper line-by-line diff
  const changes = Diff.diffLines(prevStr, nextStr)

  return (
    <div className="rdx-diff-container">
      {changes.map((change, idx) => {
        const lines = change.value.split(`\n`).filter((line, i, arr) => {
          // Filter out empty last line from split
          return !(i === arr.length - 1 && line === ``)
        })

        return lines.map((line, lineIdx) => {
          if (change.added) {
            return (
              <div
                key={`${idx}-${lineIdx}`}
                className="rdx-diff-line rdx-diff-added"
              >
                <span className="rdx-diff-gutter">+</span>
                <span className="rdx-diff-content">{line}</span>
              </div>
            )
          }
          if (change.removed) {
            return (
              <div
                key={`${idx}-${lineIdx}`}
                className="rdx-diff-line rdx-diff-removed"
              >
                <span className="rdx-diff-gutter">-</span>
                <span className="rdx-diff-content">{line}</span>
              </div>
            )
          }
          return (
            <div
              key={`${idx}-${lineIdx}`}
              className="rdx-diff-line rdx-diff-unchanged"
            >
              <span className="rdx-diff-gutter"> </span>
              <span className="rdx-diff-content">{line}</span>
            </div>
          )
        })
      })}
    </div>
  )
}

type TabType = `action` | `state` | `diff`

interface StreamInspectorProps {
  streamState: StreamState
  selectedIndex: number
}

function StreamInspector({
  streamState,
  selectedIndex,
}: StreamInspectorProps): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabType>(`state`)

  const selectedEvent =
    selectedIndex >= 0 ? streamState.events[selectedIndex] : null

  // Get pre-computed state at selected index
  const stateAtIndex = useMemo(() => {
    if (selectedIndex < 0) return streamState.initialValue
    return (
      streamState.computedStates.get(selectedIndex) ?? streamState.initialValue
    )
  }, [streamState.computedStates, streamState.initialValue, selectedIndex])

  // Get previous state for diff
  const prevState = useMemo(() => {
    if (selectedIndex <= 0) return streamState.initialValue
    return (
      streamState.computedStates.get(selectedIndex - 1) ??
      streamState.initialValue
    )
  }, [streamState.computedStates, streamState.initialValue, selectedIndex])

  return (
    <div className="rdx-inspector">
      <div className="rdx-tabs">
        <button
          className={`rdx-tab ${activeTab === `action` ? `active` : ``}`}
          onClick={() => setActiveTab(`action`)}
        >
          Action
        </button>
        <button
          className={`rdx-tab ${activeTab === `state` ? `active` : ``}`}
          onClick={() => setActiveTab(`state`)}
        >
          State
        </button>
        <button
          className={`rdx-tab ${activeTab === `diff` ? `active` : ``}`}
          onClick={() => setActiveTab(`diff`)}
        >
          Diff
        </button>
      </div>

      <div className="rdx-inspector-content">
        {activeTab === `action` && (
          <div className="rdx-tree">
            {selectedEvent ? (
              <JsonTree data={selectedEvent} />
            ) : (
              <div className="rdx-empty">
                <div>Select an action to inspect</div>
              </div>
            )}
          </div>
        )}

        {activeTab === `state` && (
          <div className="rdx-tree">
            <JsonTree data={stateAtIndex} />
          </div>
        )}

        {activeTab === `diff` && (
          <div>
            {selectedIndex >= 0 ? (
              <DiffView prev={prevState} next={stateAtIndex} />
            ) : (
              <div className="rdx-empty">
                <div>Select an action to see diff</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ============ Combined Action for "All" view ============

interface CombinedAction {
  streamPath: string
  event: StreamEvent
  originalIndex: number
  globalIndex: number
}

// ============ Main Devtools Panel ============

const ALL_STREAMS = `__all__`

export function DurableStreamsDevtoolsPanel(): JSX.Element {
  const [streams, setStreams] = useState<Map<string, StreamState>>(new Map())
  // Default to "All" view
  const [selectedStream, setSelectedStream] = useState<string>(ALL_STREAMS)
  const [selectedAction, setSelectedAction] = useState<{
    streamPath: string
    index: number
  } | null>(null)

  useEffect(() => {
    // Initial load
    setStreams(new Map(devtoolsAPI.getAllStreams()))

    // Subscribe to updates
    return devtoolsAPI.subscribe(() => {
      setStreams(new Map(devtoolsAPI.getAllStreams()))
    })
  }, [])

  // Build combined actions list for "All" view, sorted by timestamp
  const combinedActions = useMemo((): Array<CombinedAction> => {
    const actions: Array<CombinedAction> = []
    let globalIdx = 0

    streams.forEach((state, path) => {
      state.events.forEach((event, idx) => {
        actions.push({
          streamPath: path,
          event,
          originalIndex: idx,
          globalIndex: globalIdx++,
        })
      })
    })

    // Sort by timestamp
    actions.sort((a, b) => a.event.ts - b.event.ts)

    // Reassign global indexes after sort
    actions.forEach((action, idx) => {
      action.globalIndex = idx
    })

    return actions
  }, [streams])

  const isAllView = selectedStream === ALL_STREAMS
  const currentStreamState =
    !isAllView && selectedStream ? streams.get(selectedStream) : null

  // Check if any stream is time-traveling
  const anyTimeTraveling = useMemo(() => {
    for (const state of streams.values()) {
      if (state.isTimeTraveling) return true
    }
    return false
  }, [streams])

  const handleJump = useCallback((streamPath: string, index: number) => {
    devtoolsAPI.timeTravel(streamPath, index)
    setSelectedAction({ streamPath, index })
  }, [])

  const handleSkip = useCallback((streamPath: string, index: number) => {
    devtoolsAPI.toggleSkip(streamPath, index)
  }, [])

  const handleExitTimeTravel = useCallback(() => {
    // Exit time travel for all streams
    streams.forEach((_, path) => {
      devtoolsAPI.exitTimeTravel(path)
    })
  }, [streams])

  const handleSelectAction = useCallback(
    (streamPath: string, index: number) => {
      setSelectedAction({ streamPath, index })
    },
    []
  )

  // Compute current global index based on stream states
  // This finds the latest event timestamp across all streams that are time-traveling
  const currentGlobalIndex = useMemo(() => {
    if (combinedActions.length === 0) {
      return -1
    }

    if (!anyTimeTraveling) {
      // Not time-traveling, so we're at the latest state
      return combinedActions.length - 1
    }

    // Find the maximum timestamp among all streams' current positions
    let maxTimestamp = -1
    let allAtInitial = true

    streams.forEach((state) => {
      if (state.isTimeTraveling) {
        if (state.currentIndex >= 0) {
          allAtInitial = false
          const event = state.events[state.currentIndex]
          if (event && event.ts > maxTimestamp) {
            maxTimestamp = event.ts
          }
        }
      } else {
        // Stream is not time-traveling, so it's at the latest state
        // Find its latest event timestamp
        if (state.events.length > 0) {
          allAtInitial = false
          const latestEvent = state.events[state.events.length - 1]
          if (latestEvent.ts > maxTimestamp) {
            maxTimestamp = latestEvent.ts
          }
        }
      }
    })

    // If all streams are at initial state, return -1
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- allAtInitial can be false from forEach
    if (allAtInitial && maxTimestamp === -1) {
      return -1
    }

    // Find the global index of the last event with timestamp <= maxTimestamp
    for (let i = combinedActions.length - 1; i >= 0; i--) {
      if (combinedActions[i].event.ts <= maxTimestamp) {
        return i
      }
    }

    return -1
  }, [streams, anyTimeTraveling, combinedActions])

  // Handle scrubbing through all streams at once
  const handleGlobalTimeTravel = useCallback((globalIndex: number) => {
    // Get fresh streams and rebuild combined actions
    const currentStreams = devtoolsAPI.getAllStreams()

    // Rebuild combined actions with current streams
    const actions: Array<CombinedAction> = []
    currentStreams.forEach((state, path) => {
      state.events.forEach((event, idx) => {
        actions.push({
          streamPath: path,
          event,
          originalIndex: idx,
          globalIndex: 0, // Will be reassigned after sort
        })
      })
    })

    // Sort by timestamp
    actions.sort((a, b) => a.event.ts - b.event.ts)
    actions.forEach((action, idx) => {
      action.globalIndex = idx
    })

    if (
      globalIndex < -1 ||
      (actions.length > 0 && globalIndex >= actions.length)
    ) {
      return
    }

    // If at initial state (-1), set all streams to initial
    if (globalIndex === -1) {
      currentStreams.forEach((_, path) => {
        devtoolsAPI.timeTravel(path, -1)
      })
      return
    }

    // Get the timestamp of the event at this global index
    const targetTimestamp = actions[globalIndex].event.ts

    // For each stream, find the last event that occurred at or before targetTimestamp
    // This ensures all streams are synchronized to the same point in time
    currentStreams.forEach((state, path) => {
      let targetIndex = -1

      // Find the last event in this stream that occurred at or before targetTimestamp
      for (let i = state.events.length - 1; i >= 0; i--) {
        if (state.events[i].ts <= targetTimestamp) {
          targetIndex = i
          break
        }
      }

      // Always call timeTravel, even if targetIndex is -1 (initial state)
      // This ensures the stream enters time-travel mode
      devtoolsAPI.timeTravel(path, targetIndex)
    })
  }, [])

  // Get the stream state for the selected action (for inspector)
  const inspectorStreamState = selectedAction
    ? streams.get(selectedAction.streamPath)
    : null

  // Total action count
  const totalActions = isAllView
    ? combinedActions.length
    : currentStreamState?.events.length || 0

  return (
    <div className="rdx-devtools">
      <style>{styles}</style>

      {/* Toolbar */}
      <div className="rdx-toolbar">
        <div className="rdx-toolbar-title">
          <span>🌊</span>
          <span>Durable Streams</span>
        </div>

        <div className="rdx-toolbar-separator" />

        {streams.size > 0 && (
          <select
            className="rdx-stream-select"
            value={selectedStream}
            onChange={(e) => {
              setSelectedStream(e.target.value)
              setSelectedAction(null)
            }}
          >
            <option value={ALL_STREAMS}>All Streams</option>
            {Array.from(streams.keys()).map((path) => (
              <option key={path} value={path}>
                {path}
              </option>
            ))}
          </select>
        )}

        <div className="rdx-toolbar-separator" />

        <button
          className="rdx-toolbar-btn"
          onClick={handleExitTimeTravel}
          disabled={!anyTimeTraveling}
          title="Reset to latest state"
        >
          ⟲ Reset
        </button>
      </div>

      {/* Time travel indicator */}
      {anyTimeTraveling && (
        <div className="rdx-time-travel-bar">
          <span>⏱ Time traveling</span>
          <button onClick={handleExitTimeTravel}>Exit Time Travel</button>
        </div>
      )}

      {/* Main content */}
      {streams.size === 0 ? (
        <div className="rdx-empty">
          <div className="rdx-empty-icon">📭</div>
          <div>No streams being tracked</div>
          <div style={{ fontSize: 11, opacity: 0.7 }}>
            Use useServerState or useServerReducer to start tracking
          </div>
        </div>
      ) : (
        <>
          <div className="rdx-main">
            {/* Action list */}
            <div className="rdx-actions">
              <div className="rdx-actions-header">
                <span>Actions ({totalActions})</span>
              </div>
              <div className="rdx-actions-list">
                {totalActions === 0 ? (
                  <div
                    style={{
                      padding: 20,
                      textAlign: `center`,
                      color: `#6e7681`,
                    }}
                  >
                    No actions yet
                  </div>
                ) : isAllView ? (
                  // All streams view - combined chronological list
                  combinedActions.map((action) => {
                    const streamState = streams.get(action.streamPath)
                    const isSkipped = streamState?.skippedIndexes.has(
                      action.originalIndex
                    )
                    const isFuture =
                      streamState?.isTimeTraveling &&
                      action.originalIndex > streamState.currentIndex
                    const isSelected =
                      selectedAction?.streamPath === action.streamPath &&
                      selectedAction.index === action.originalIndex

                    return (
                      <div
                        key={`${action.streamPath}-${action.originalIndex}`}
                        className={`rdx-action-item ${isSelected ? `selected` : ``} ${isSkipped ? `skipped` : ``} ${isFuture ? `future` : ``}`}
                        onClick={() =>
                          handleSelectAction(
                            action.streamPath,
                            action.originalIndex
                          )
                        }
                      >
                        <span className="rdx-action-index">
                          #{action.globalIndex + 1}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="rdx-action-type">
                            {action.event.type}
                          </div>
                          <div className="rdx-action-stream">
                            {action.streamPath}
                          </div>
                        </div>
                        <span className="rdx-action-time">
                          {new Date(action.event.ts).toLocaleTimeString()}
                        </span>
                        <div className="rdx-action-buttons">
                          <button
                            className="rdx-action-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleJump(
                                action.streamPath,
                                action.originalIndex
                              )
                            }}
                            title="Jump to this state"
                          >
                            Jump
                          </button>
                          <button
                            className={`rdx-action-btn ${isSkipped ? `skip-active` : ``}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleSkip(
                                action.streamPath,
                                action.originalIndex
                              )
                            }}
                            title={isSkipped ? `Include action` : `Skip action`}
                          >
                            {isSkipped ? `Include` : `Skip`}
                          </button>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  // Single stream view
                  currentStreamState?.events.map((event, index) => {
                    const isSkipped =
                      currentStreamState.skippedIndexes.has(index)
                    const isFuture =
                      currentStreamState.isTimeTraveling &&
                      index > currentStreamState.currentIndex
                    const isSelected =
                      selectedAction?.streamPath === selectedStream &&
                      selectedAction.index === index

                    return (
                      <div
                        key={index}
                        className={`rdx-action-item ${isSelected ? `selected` : ``} ${isSkipped ? `skipped` : ``} ${isFuture ? `future` : ``}`}
                        onClick={() =>
                          handleSelectAction(selectedStream, index)
                        }
                      >
                        <span className="rdx-action-index">#{index + 1}</span>
                        <span className="rdx-action-type">{event.type}</span>
                        <span className="rdx-action-time">
                          {new Date(event.ts).toLocaleTimeString()}
                        </span>
                        <div className="rdx-action-buttons">
                          <button
                            className="rdx-action-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleJump(selectedStream, index)
                            }}
                            title="Jump to this state"
                          >
                            Jump
                          </button>
                          <button
                            className={`rdx-action-btn ${isSkipped ? `skip-active` : ``}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleSkip(selectedStream, index)
                            }}
                            title={isSkipped ? `Include action` : `Skip action`}
                          >
                            {isSkipped ? `Include` : `Skip`}
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Inspector */}
            {inspectorStreamState && selectedAction ? (
              <StreamInspector
                streamState={inspectorStreamState}
                selectedIndex={selectedAction.index}
              />
            ) : (
              <div className="rdx-inspector">
                <div className="rdx-tabs">
                  <button className="rdx-tab active">State</button>
                </div>
                <div className="rdx-inspector-content">
                  <div className="rdx-empty">
                    <div>Select an action to inspect</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Time travel slider */}
          {isAllView && combinedActions.length > 0 ? (
            <div className="rdx-slider-container">
              <input
                type="range"
                className="rdx-slider"
                min={-1}
                max={combinedActions.length - 1}
                value={currentGlobalIndex}
                onChange={(e) =>
                  handleGlobalTimeTravel(parseInt(e.target.value, 10))
                }
              />
              <div className="rdx-slider-label">
                {currentGlobalIndex === -1
                  ? `Initial state`
                  : `${currentGlobalIndex + 1} / ${combinedActions.length} (all streams)`}
              </div>
            </div>
          ) : (
            !isAllView &&
            currentStreamState && (
              <div className="rdx-slider-container">
                <input
                  type="range"
                  className="rdx-slider"
                  min={-1}
                  max={currentStreamState.events.length - 1}
                  value={currentStreamState.currentIndex}
                  onChange={(e) =>
                    handleJump(selectedStream, parseInt(e.target.value, 10))
                  }
                />
                <div className="rdx-slider-label">
                  {currentStreamState.currentIndex === -1
                    ? `Initial state`
                    : `${currentStreamState.currentIndex + 1} / ${currentStreamState.events.length}`}
                </div>
              </div>
            )
          )}
        </>
      )}
    </div>
  )
}

// ============ Provider with Devtools ============

export interface DevtoolsProviderProps {
  children: ReactNode
}

export function DevtoolsProvider({
  children,
}: DevtoolsProviderProps): JSX.Element {
  return (
    <DevtoolsContext.Provider value={devtoolsAPI}>
      {children}
    </DevtoolsContext.Provider>
  )
}
