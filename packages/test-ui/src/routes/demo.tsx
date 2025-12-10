import { createFileRoute } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import {
  HydrationBoundary,
  PartyProvider,
  loadMultipleStreamsWithReducers,
  serverAtom,
  setStateReducer,
  ssrStateCache,
  useServerAtom,
  useServerReducer,
  useServerState,
} from "@durable-streams/react"

// Server URL for SSR (runs on server) and client
const getServerUrl = () => {
  if (typeof window !== `undefined`) {
    return `http://${window.location.hostname}:8787/v1/stream`
  }
  // Server-side: use localhost
  return `http://localhost:8787/v1/stream`
}

// ============ Reducer definitions (shared between SSR and client) ============

type TodoAction =
  | { type: `add`; text: string }
  | { type: `toggle`; id: number }
  | { type: `remove`; id: number }
  | { type: `clear` }

interface Todo {
  id: number
  text: string
  done: boolean
}

interface TodoState {
  todos: Array<Todo>
  nextId: number
}

function todoReducer(state: TodoState, action: TodoAction): TodoState {
  switch (action.type) {
    case `add`:
      return {
        ...state,
        todos: [
          ...state.todos,
          { id: state.nextId, text: action.text, done: false },
        ],
        nextId: state.nextId + 1,
      }
    case `toggle`:
      return {
        ...state,
        todos: state.todos.map((t) =>
          t.id === action.id ? { ...t, done: !t.done } : t
        ),
      }
    case `remove`:
      return {
        ...state,
        todos: state.todos.filter((t) => t.id !== action.id),
      }
    case `clear`:
      return { todos: [], nextId: 1 }
  }
}

// ============ SSR Data Loading ============
// Reducers run locally on SSR server - no server-side reducer registration needed!

const loadDemoData = createServerFn({ method: `GET` }).handler(async () => {
  const serverUrl = `http://localhost:8787/v1/stream`

  // Log cache status before loading
  const cacheStats = ssrStateCache.stats()
  console.log(`[SSR] Cache status before load:`, cacheStats)

  // Fetch events and compute state locally with our reducers
  // With caching enabled (default), subsequent requests will only fetch new events!
  const data = await loadMultipleStreamsWithReducers(serverUrl, [
    {
      path: `demo/counter`,
      reducer: setStateReducer, // Built-in reducer for useServerState
      initialState: 0,
      // useServerState: event IS the action, so usePayloadAsAction = false (default)
    },
    {
      path: `demo/todos`,
      reducer: todoReducer, // Our custom reducer - runs locally!
      initialState: { todos: [], nextId: 1 },
      usePayloadAsAction: true, // useServerReducer: action is in event.payload
    },
    {
      path: `demo/atom-counter`,
      reducer: setStateReducer,
      initialState: 0,
    },
  ])

  // Log cache status after loading
  console.log(`[SSR] Cache status after load:`, ssrStateCache.stats())
  console.log(`[SSR] Loaded hydration data:`, data)

  return data
})

// ============ useServerState Demo ============

function CounterDemo() {
  const [count, setCount] = useServerState(0, `demo/counter`)

  return (
    <div className="demo-card">
      <h3>useServerState Demo</h3>
      <p className="demo-description">
        Simple useState-like API. Open in multiple tabs to see sync!
      </p>
      <div className="demo-content">
        <span className="count">{count}</span>
        <div className="buttons">
          <button onClick={() => setCount((c) => c - 1)}>-</button>
          <button onClick={() => setCount((c) => c + 1)}>+</button>
          <button onClick={() => setCount(0)}>Reset</button>
        </div>
      </div>
      <pre className="code-example">{`const [count, setCount] = useServerState(0, 'demo/counter')`}</pre>
    </div>
  )
}

// ============ useServerReducer Demo ============

function TodoDemo() {
  const [state, dispatch] = useServerReducer(
    todoReducer,
    { todos: [], nextId: 1 },
    `demo/todos`
  )

  const handleAdd = () => {
    const text = prompt(`New todo:`)
    if (text) {
      dispatch({ type: `add`, text })
    }
  }

  return (
    <div className="demo-card">
      <h3>useServerReducer Demo</h3>
      <p className="demo-description">
        useReducer-like API with actions. All clients share the same todo list.
      </p>
      <div className="demo-content">
        <div className="todo-list">
          {state.todos.length === 0 && (
            <p className="empty">No todos yet. Add one!</p>
          )}
          {state.todos.map((todo) => (
            <div
              key={todo.id}
              className={`todo-item ${todo.done ? `done` : ``}`}
            >
              <label>
                <input
                  type="checkbox"
                  checked={todo.done}
                  onChange={() => dispatch({ type: `toggle`, id: todo.id })}
                />
                <span>{todo.text}</span>
              </label>
              <button
                className="remove"
                onClick={() => dispatch({ type: `remove`, id: todo.id })}
              >
                x
              </button>
            </div>
          ))}
        </div>
        <div className="buttons">
          <button onClick={handleAdd}>Add Todo</button>
          <button onClick={() => dispatch({ type: `clear` })}>Clear All</button>
        </div>
      </div>
      <pre className="code-example">{`const [state, dispatch] = useServerReducer(todoReducer, initialState, 'demo/todos')`}</pre>
    </div>
  )
}

// ============ useServerAtom Demo ============

const countAtom = serverAtom({
  key: `demo/atom-counter`,
  default: 0,
})

function AtomCounter() {
  const [count, setCount] = useServerAtom(countAtom)

  return (
    <div className="atom-counter">
      <span>{count}</span>
      <button onClick={() => setCount((c) => c + 1)}>+</button>
    </div>
  )
}

function AtomDemo() {
  return (
    <div className="demo-card">
      <h3>useServerAtom Demo</h3>
      <p className="demo-description">
        Jotai-like atoms. Define once, use anywhere. All instances share state.
      </p>
      <div className="demo-content">
        <div className="atom-grid">
          <AtomCounter />
          <AtomCounter />
          <AtomCounter />
        </div>
        <p className="hint">Each button updates the same server atom!</p>
      </div>
      <pre className="code-example">{`const countAtom = serverAtom({ key: 'demo/atom-counter', default: 0 })
const [count, setCount] = useServerAtom(countAtom)`}</pre>
    </div>
  )
}

// ============ Main Demo Page ============

function DemoContent() {
  return (
    <div className="demo-page">
      <h1>@durable-streams/react Demo</h1>
      <p className="intro">
        Server-side state with automatic sync across all clients. Open this page
        in multiple browser tabs to see real-time synchronization!
      </p>

      <div className="demo-grid">
        <CounterDemo />
        <TodoDemo />
        <AtomDemo />
      </div>

      <style>{`
        .demo-page {
          padding: 20px;
          max-width: 1200px;
          margin: 0 auto;
          box-sizing: border-box;
        }
        .demo-page h1 {
          margin-bottom: 10px;
        }
        .intro {
          color: var(--text-dim);
          margin-bottom: 30px;
        }
        .demo-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(350px, 1fr));
          gap: 20px;
        }
        .demo-card {
          background: var(--bg-elevated);
          border-radius: 8px;
          padding: 20px;
          border: 1px solid var(--border-subtle);
        }
        .demo-card h3 {
          margin: 0 0 8px 0;
          color: var(--text-primary);
        }
        .demo-description {
          color: var(--text-dim);
          font-size: 14px;
          margin-bottom: 16px;
        }
        .demo-content {
          margin-bottom: 16px;
        }
        .code-example {
          background: var(--bg-main);
          padding: 10px;
          border-radius: 4px;
          font-size: 12px;
          overflow-x: auto;
          margin: 0;
        }

        /* Counter styles */
        .count {
          font-size: 48px;
          font-weight: bold;
          display: block;
          text-align: center;
          margin-bottom: 16px;
        }
        .buttons {
          display: flex;
          gap: 8px;
          justify-content: center;
        }
        .buttons button {
          padding: 8px 16px;
        }

        /* Todo styles */
        .todo-list {
          min-height: 100px;
          margin-bottom: 16px;
        }
        .todo-list .empty {
          color: var(--text-dim);
          text-align: center;
          padding: 20px;
        }
        .todo-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px;
          background: var(--bg-main);
          border-radius: 4px;
          margin-bottom: 4px;
        }
        .todo-item.done span {
          text-decoration: line-through;
          opacity: 0.5;
        }
        .todo-item label {
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
        }
        .todo-item .remove {
          background: transparent;
          border: none;
          color: var(--text-dim);
          cursor: pointer;
          font-size: 18px;
        }
        .todo-item .remove:hover {
          color: #ff4444;
        }

        /* Atom styles */
        .atom-grid {
          display: flex;
          gap: 16px;
          justify-content: center;
          margin-bottom: 12px;
        }
        .atom-counter {
          display: flex;
          align-items: center;
          gap: 8px;
          background: var(--bg-main);
          padding: 8px 12px;
          border-radius: 4px;
        }
        .atom-counter span {
          font-size: 24px;
          font-weight: bold;
          min-width: 40px;
          text-align: center;
        }
        .hint {
          text-align: center;
          font-size: 12px;
          color: var(--text-dim);
        }
      `}</style>
    </div>
  )
}

function DemoPage() {
  const data = Route.useLoaderData()
  const serverUrl = getServerUrl()

  return (
    <PartyProvider serverUrl={serverUrl}>
      <HydrationBoundary data={data}>
        <DemoContent />
      </HydrationBoundary>
    </PartyProvider>
  )
}

export const Route = createFileRoute(`/demo`)({
  loader: loadDemoData,
  component: DemoPage,
})
