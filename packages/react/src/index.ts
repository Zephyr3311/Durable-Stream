/**
 * @durable-streams/react
 *
 * React hooks for server-side state with automatic synchronization.
 * Implements Sunil Pai's "React Party" vision of stateful server components.
 *
 * @packageDocumentation
 */

// Context provider
export { PartyProvider, usePartyContext } from "./PartyProvider.js"
export type { PartyProviderProps } from "./PartyProvider.js"

// Hooks
export { useServerState } from "./useServerState.js"
export { useServerReducer } from "./useServerReducer.js"
export { serverAtom, useServerAtom } from "./atom.js"

// SSR Hydration
export {
  HydrationBoundary,
  useHydrationData,
  useHasHydrationData,
} from "./HydrationBoundary.js"
export type { HydrationBoundaryProps } from "./HydrationBoundary.js"
export {
  fetchStreamState,
  fetchMultipleStreamStates,
  generateHydrationScript,
  BUILTIN_SET_STATE_REDUCER_ID,
  // New: local reducer computation
  fetchStreamEvents,
  setStateReducer,
  computeStateFromEvents,
  loadStreamWithReducer,
  loadMultipleStreamsWithReducers,
  // SSR state cache for incremental sync
  ssrStateCache,
} from "./ssr.js"
export type {
  CreateServerStateLoaderOptions,
  // New types
  Reducer as SSRReducer,
  StreamEvent as SSRStreamEvent,
  FetchEventsResponse,
  FetchStreamEventsOptions,
  LoadStreamWithReducerOptions,
  StreamWithReducerConfig,
} from "./ssr.js"
export {
  getHydrationData,
  consumeHydrationData,
  hasHydrationData,
  resetHydrationData,
  HYDRATION_SCRIPT_ID,
} from "./hydration.js"
export type { HydratedStream } from "./hydration.js"

// Devtools
export {
  DevtoolsProvider,
  DurableStreamsDevtoolsPanel,
  devtoolsAPI,
} from "./devtools.js"
export type { DevtoolsAPI, DevtoolsProviderProps } from "./devtools.js"

// Types
export type {
  // Common
  PartyContextValue,
  StreamEvent,
  // useServerState
  SetState,
  UseServerStateReturn,
  // useServerReducer
  Reducer,
  Dispatch,
  UseServerReducerReturn,
  // Atoms
  ServerAtomConfig,
  DerivedAtomConfig,
  UseServerAtomReturn,
  UseServerAtomReadOnlyReturn,
} from "./types.js"
