/**
 * HydrationBoundary component for SSR hydration.
 * Provides hydration data to child components via React context.
 */

import { createContext, useContext, useMemo } from "react"
import type { ReactNode } from "react"
import type { HydratedStream } from "./hydration.js"

/**
 * Context value type
 */
interface HydrationContextValue {
  data: Map<string, HydratedStream>
}

/**
 * React context for hydration data
 */
const HydrationContext = createContext<HydrationContextValue>({
  data: new Map(),
})

/**
 * Props for HydrationBoundary
 */
export interface HydrationBoundaryProps {
  /**
   * Hydration data keyed by stream path.
   * Each entry contains { state, offset, reducerId? }
   */
  data: Record<string, HydratedStream>
  /**
   * Child components that can consume hydration data
   */
  children: ReactNode
}

/**
 * Provides SSR hydration data to child components.
 *
 * Usage in SSR route:
 * ```tsx
 * function DemoPage() {
 *   const loaderData = Route.useLoaderData()
 *   return (
 *     <HydrationBoundary data={loaderData}>
 *       <CounterDemo />
 *       <TodoDemo />
 *     </HydrationBoundary>
 *   )
 * }
 * ```
 */
export function HydrationBoundary({
  data,
  children,
}: HydrationBoundaryProps): JSX.Element {
  const contextValue = useMemo(
    () => ({
      data: new Map(Object.entries(data)),
    }),
    [data]
  )

  return (
    <HydrationContext.Provider value={contextValue}>
      {children}
    </HydrationContext.Provider>
  )
}

/**
 * Hook to get hydration data for a specific stream path.
 * Returns undefined if no hydration data is available.
 */
export function useHydrationData(path: string): HydratedStream | undefined {
  const context = useContext(HydrationContext)
  return context.data.get(path)
}

/**
 * Hook to check if hydration data exists for a path.
 */
export function useHasHydrationData(path: string): boolean {
  const context = useContext(HydrationContext)
  return context.data.has(path)
}
