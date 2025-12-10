import { createContext, useContext } from "react"
import type { ReactNode } from "react"
import type { PartyContextValue } from "./types.js"

/**
 * Context for Party configuration
 */
const PartyContext = createContext<PartyContextValue | null>(null)

/**
 * Props for PartyProvider
 */
export interface PartyProviderProps {
  /** Base URL of the durable streams server */
  serverUrl: string
  /** Optional headers to include in all requests */
  headers?: Record<string, string>
  /** Children to render */
  children: ReactNode
}

/**
 * Provider component that configures the server URL for all useServerState hooks.
 *
 * @example
 * ```tsx
 * import { PartyProvider } from '@durable-streams/react'
 *
 * function App() {
 *   return (
 *     <PartyProvider serverUrl="http://localhost:8787/v1/stream">
 *       <MyApp />
 *     </PartyProvider>
 *   )
 * }
 * ```
 */
export function PartyProvider({
  serverUrl,
  headers,
  children,
}: PartyProviderProps): JSX.Element {
  const value: PartyContextValue = { serverUrl, headers }

  return <PartyContext.Provider value={value}>{children}</PartyContext.Provider>
}

/**
 * Hook to access the Party context (server URL, headers).
 * Must be used within a PartyProvider.
 *
 * @throws Error if used outside of PartyProvider
 */
export function usePartyContext(): PartyContextValue {
  const context = useContext(PartyContext)
  if (!context) {
    throw new Error(
      `usePartyContext must be used within a PartyProvider. ` +
        `Wrap your component tree with <PartyProvider serverUrl="...">...</PartyProvider>`
    )
  }
  return context
}
