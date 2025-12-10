/// <reference types="vite/client" />
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router"
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools"
import { useEffect, useState } from "react"
import { DurableStream } from "@durable-streams/writer"
import { DurableStreamsDevtoolsPanel } from "@durable-streams/react"
import appCss from "../styles.css?url"

interface Stream {
  path: string
  contentType?: string
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: `utf-8` },
      { name: `viewport`, content: `width=device-width, initial-scale=1` },
      { title: `Durable Streams Test UI` },
    ],
    links: [{ rel: `stylesheet`, href: appCss }],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <TanStackRouterDevtools position="bottom-right" />
        <DurableStreamsDrawer />
        <Scripts />
      </body>
    </html>
  )
}

function DurableStreamsDrawer() {
  const [isOpen, setIsOpen] = useState(true)

  return (
    <>
      <style>{`
        .ds-devtools-drawer {
          position: fixed;
          bottom: 0;
          left: 0;
          right: 0;
          background: #2a2f3a;
          border-top: 2px solid #181a1f;
          z-index: 9998;
          transition: transform 0.3s ease;
        }
        .ds-devtools-drawer.closed {
          transform: translateY(calc(100% - 36px));
        }
        .ds-devtools-toggle {
          position: absolute;
          top: 0;
          left: 16px;
          transform: translateY(-100%);
          background: #2a2f3a;
          border: 2px solid #181a1f;
          border-bottom: none;
          color: #a4a6a9;
          padding: 6px 12px;
          border-radius: 6px 6px 0 0;
          cursor: pointer;
          font-size: 11px;
          font-weight: 500;
          display: flex;
          align-items: center;
          gap: 6px;
          font-family: Monaco, Menlo, monospace;
        }
        .ds-devtools-toggle:hover {
          background: #363b44;
          color: #e8e8e8;
        }
        .ds-devtools-content {
          height: 350px;
          overflow: hidden;
        }
      `}</style>
      <div className={`ds-devtools-drawer ${isOpen ? `` : `closed`}`}>
        <button
          className="ds-devtools-toggle"
          onClick={() => setIsOpen(!isOpen)}
        >
          <span>Durable Streams</span>
          <span>{isOpen ? `v` : `^`}</span>
        </button>
        <div className="ds-devtools-content">
          <DurableStreamsDevtoolsPanel />
        </div>
      </div>
    </>
  )
}

function RootLayout() {
  const [streams, setStreams] = useState<Array<Stream>>([])
  const [newStreamPath, setNewStreamPath] = useState(``)
  const [newStreamContentType, setNewStreamContentType] = useState(`text/plain`)
  const [error, setError] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const SERVER_URL = `http://${typeof window !== `undefined` ? window.location.hostname : `localhost`}:8787`

  useEffect(() => {
    void loadStreamsFromRegistry()
  }, [])

  const loadStreamsFromRegistry = async () => {
    try {
      const registryStream = new DurableStream({
        url: `${SERVER_URL}/v1/stream/__registry__`,
      })

      // Check if registry exists, create it if it doesn't
      const exists = await registryStream.head().catch(() => null)
      if (!exists) {
        await DurableStream.create({
          url: `${SERVER_URL}/v1/stream/__registry__`,
          contentType: `application/json`,
        })
      }

      // Read all chunks from the registry
      const loadedStreams: Array<Stream> = []

      try {
        // Collect all chunks first
        // Use live: false to only read catch-up data, not wait for live updates
        let allText = ``
        for await (const chunk of registryStream.read({
          offset: `-1`,
          live: false,
        })) {
          console.log(`Registry chunk:`, chunk, `upToDate:`, chunk.upToDate)
          if (chunk.data.length > 0) {
            const text = new TextDecoder().decode(chunk.data)
            allText += text
          }
          // Stop reading once we're up to date
          if (chunk.upToDate) {
            break
          }
        }

        console.log(`Registry text (length: ${allText.length}):`, allText)
        const trimmedText = allText.trim()

        if (!trimmedText) {
          console.log(`No registry data found`)
          setStreams([])
          return
        }

        // Try to parse as JSON array first
        try {
          const events = JSON.parse(trimmedText)
          console.log(`Parsed events:`, events)
          if (Array.isArray(events)) {
            // Handle JSON array format
            for (const event of events) {
              console.log(`Registry event:`, event)
              if (event.type === `created`) {
                loadedStreams.push({
                  path: event.path,
                  contentType: event.contentType,
                })
              } else if (event.type === `deleted`) {
                const index = loadedStreams.findIndex(
                  (s) => s.path === event.path
                )
                if (index !== -1) {
                  loadedStreams.splice(index, 1)
                }
              }
            }
          } else {
            // Single object, treat as single event
            const event = events
            console.log(`Single event:`, event)
            if (event.type === `created`) {
              loadedStreams.push({
                path: event.path,
                contentType: event.contentType,
              })
            } else if (event.type === `deleted`) {
              const index = loadedStreams.findIndex(
                (s) => s.path === event.path
              )
              if (index !== -1) {
                loadedStreams.splice(index, 1)
              }
            }
          }
        } catch (arrayParseErr) {
          console.error(
            `Error parsing as JSON array:`,
            arrayParseErr,
            `Text:`,
            trimmedText
          )
          // Fall back to NDJSON format (line-by-line)
          const lines = trimmedText.split(`\n`).filter(Boolean)
          for (const line of lines) {
            try {
              const event = JSON.parse(line)
              console.log(`Registry event (NDJSON):`, event)
              if (event.type === `created`) {
                loadedStreams.push({
                  path: event.path,
                  contentType: event.contentType,
                })
              } else if (event.type === `deleted`) {
                const index = loadedStreams.findIndex(
                  (s) => s.path === event.path
                )
                if (index !== -1) {
                  loadedStreams.splice(index, 1)
                }
              }
            } catch (e) {
              console.error(`Error parsing registry line:`, line, e)
            }
          }
        }

        console.log(`Loaded streams:`, loadedStreams)
        setStreams(loadedStreams)
      } catch (readErr) {
        console.error(`Error reading registry stream:`, readErr)
      }
    } catch (err) {
      console.error(`Failed to load streams from registry:`, err)
    }
  }

  const createStream = async () => {
    if (!newStreamPath.trim()) {
      setError(`Stream path cannot be empty`)
      return
    }

    try {
      setError(null)
      await DurableStream.create({
        url: `${SERVER_URL}/v1/stream/${newStreamPath}`,
        contentType: newStreamContentType,
      })

      setStreams([
        ...streams,
        { path: newStreamPath, contentType: newStreamContentType },
      ])
      setNewStreamPath(``)
    } catch (err: any) {
      setError(`Failed to create stream: ${err.message}`)
    }
  }

  const deleteStream = async (path: string) => {
    if (
      !window.confirm(
        `Delete stream "${path}"?\n\nThis action cannot be undone.`
      )
    ) {
      return
    }

    try {
      setError(null)
      const stream = new DurableStream({
        url: `${SERVER_URL}/v1/stream/${path}`,
      })
      await stream.delete()

      setStreams(streams.filter((s) => s.path !== path))
    } catch (err: any) {
      setError(`Failed to delete stream: ${err.message}`)
    }
  }

  return (
    <div className="container">
      <button
        className="menu-toggle"
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        &#9776;
      </button>
      <div className={`sidebar ${sidebarOpen ? `open` : ``}`}>
        <div className="create-stream">
          <input
            type="text"
            placeholder="New stream path"
            value={newStreamPath}
            onChange={(e) => setNewStreamPath(e.target.value)}
            onKeyPress={(e) => e.key === `Enter` && void createStream()}
          />
          <select
            value={newStreamContentType}
            onChange={(e) => setNewStreamContentType(e.target.value)}
          >
            <option value="text/plain">text/plain</option>
            <option value="application/json">application/json</option>
            <option value="application/octet-stream">binary</option>
          </select>
          <button onClick={createStream}>Create</button>
        </div>
        <div className="stream-list">
          <Link
            to="/demo"
            className="stream-item demo-link"
            activeProps={{ className: `stream-item demo-link active` }}
            onClick={() => setSidebarOpen(false)}
          >
            <div>
              <div className="stream-path">React Hooks Demo</div>
              <div className="stream-type">
                useServerState, useServerReducer
              </div>
            </div>
          </Link>
          <hr
            style={{
              border: `none`,
              borderTop: `1px solid var(--border)`,
              margin: `8px 0`,
            }}
          />
          {streams.map((stream) => (
            <Link
              key={stream.path}
              to="/stream/$streamPath"
              params={{ streamPath: stream.path }}
              className="stream-item"
              activeProps={{ className: `stream-item active` }}
              onClick={() => setSidebarOpen(false)}
            >
              <div>
                <div className="stream-path">{stream.path}</div>
                <div className="stream-type">
                  {stream.contentType || `unknown`}
                </div>
              </div>
              <button
                className="delete-btn"
                title={`Delete stream: ${stream.path}`}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  void deleteStream(stream.path)
                }}
              >
                x
              </button>
            </Link>
          ))}
        </div>
      </div>
      <div className="main">
        {error && <div className="error">{error}</div>}
        <Outlet />
      </div>
    </div>
  )
}

// Export the component that will be used in the route
Route.options.component = RootLayout
