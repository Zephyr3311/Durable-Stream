/**
 * Client-side hydration utilities for SSR.
 * Extracts embedded state from HTML and provides it to hooks.
 */

/**
 * Hydrated stream data from SSR
 */
export interface HydratedStream {
  state: unknown
  offset: string | null
  reducerId?: string
}

/**
 * ID for the embedded script tag containing hydration data
 */
export const HYDRATION_SCRIPT_ID = `__DURABLE_STREAMS_DATA__`

/**
 * Parsed hydration data (cached after first read)
 */
let hydrationData: Map<string, HydratedStream> | null = null

/**
 * Get all hydration data from the embedded script tag.
 * Returns empty map if not in browser or no data found.
 */
export function getHydrationData(): Map<string, HydratedStream> {
  if (hydrationData) return hydrationData

  // Server-side: return empty map
  if (typeof document === `undefined`) {
    return new Map()
  }

  const script = document.getElementById(HYDRATION_SCRIPT_ID)
  if (!script) {
    hydrationData = new Map()
    return hydrationData
  }

  try {
    const data = JSON.parse(script.textContent || `{}`)
    hydrationData = new Map(Object.entries(data))
  } catch {
    hydrationData = new Map()
  }

  return hydrationData
}

/**
 * Consume hydration data for a specific path.
 * Once consumed, the data is removed (single-use).
 */
export function consumeHydrationData(path: string): HydratedStream | undefined {
  const data = getHydrationData()
  const entry = data.get(path)
  if (entry) {
    data.delete(path) // Consume once
  }
  return entry
}

/**
 * Check if hydration data exists for a path (without consuming).
 */
export function hasHydrationData(path: string): boolean {
  return getHydrationData().has(path)
}

/**
 * Reset hydration data (useful for testing).
 */
export function resetHydrationData(): void {
  hydrationData = null
}
