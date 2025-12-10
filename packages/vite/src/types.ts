/**
 * Extracted reducer information from useServerReducer calls
 */
export interface ExtractedReducer {
  /** Stable ID for the reducer (e.g., "todoReducer_a1b2c3") */
  id: string
  /** The reducer function source code */
  source: string
  /** Original variable/function name */
  name: string
  /** Source file path (relative to project root) */
  sourceFile: string
  /** Stream path if statically known */
  streamPath?: string
}

/**
 * Extracted useServerState call information
 */
export interface ExtractedState {
  /** Stream path */
  streamPath: string
  /** Source file path */
  sourceFile: string
  /** Initial value as source code */
  initialValueSource?: string
}

/**
 * Information about a useServerReducer call site
 */
export interface ReducerCallSite {
  /** The reducer ID to inject */
  reducerId: string
  /** Start position in source */
  start: number
  /** End position in source */
  end: number
  /** Stream path argument position (to extract for SSR) */
  pathArgStart?: number
  pathArgEnd?: number
}

/**
 * Information about a useServerState call site
 */
export interface StateCallSite {
  /** Stream path */
  streamPath: string
  /** Start position */
  start: number
  /** End position */
  end: number
}

/**
 * Result of extracting from a file
 */
export interface ExtractionResult {
  /** Extracted reducers */
  reducers: Array<ExtractedReducer>
  /** useServerState call sites */
  stateCalls: Array<StateCallSite>
  /** useServerReducer call sites that need ID injection */
  reducerCalls: Array<ReducerCallSite>
  /** Whether this file has any durable-streams hooks */
  hasDurableStreamsHooks: boolean
}

/**
 * Plugin options
 */
export interface DurableStreamsPluginOptions {
  /** File patterns to include (default: src/**\/*.{ts,tsx,js,jsx}) */
  include?: string | Array<string>
  /** File patterns to exclude */
  exclude?: string | Array<string>
  /** Whether to generate the reducer registry (default: true) */
  generateRegistry?: boolean
}
