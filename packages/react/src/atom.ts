import { useServerState } from "./useServerState.js"
import type {
  DerivedAtomConfig,
  ServerAtomConfig,
  UseServerAtomReadOnlyReturn,
  UseServerAtomReturn,
} from "./types.js"

/**
 * Create a server atom configuration.
 *
 * Atoms provide a Jotai/Recoil-like API for server-side state.
 * The atom's key becomes the stream path, so all components using
 * the same atom share the same server state.
 *
 * @param config - Atom configuration with key and default value
 * @returns The atom config (passthrough, for type inference)
 *
 * @example
 * ```tsx
 * // Define atoms at module level
 * const countAtom = serverAtom({ key: 'global-counter', default: 0 })
 * const messagesAtom = serverAtom({ key: 'chat:lobby', default: [] as string[] })
 *
 * // Use in components
 * function Counter() {
 *   const [count, setCount] = useServerAtom(countAtom)
 *   return <button onClick={() => setCount(c => c + 1)}>{count}</button>
 * }
 * ```
 */
export function serverAtom<T>(config: ServerAtomConfig<T>): ServerAtomConfig<T>
export function serverAtom<T>(
  config: DerivedAtomConfig<T>
): DerivedAtomConfig<T>
export function serverAtom<T>(
  config: ServerAtomConfig<T> | DerivedAtomConfig<T>
): ServerAtomConfig<T> | DerivedAtomConfig<T> {
  // Just return the config - this is a factory for type safety
  return config
}

/**
 * Type guard to check if an atom is derived (has a get function)
 */
function isDerivedAtom<T>(
  atom: ServerAtomConfig<T> | DerivedAtomConfig<T>
): atom is DerivedAtomConfig<T> {
  return `get` in atom && typeof atom.get === `function`
}

/**
 * Hook to use a server atom.
 *
 * For basic atoms, returns [value, setValue] like useState.
 * For derived atoms, returns [value] (read-only).
 *
 * @param atom - The atom config created by serverAtom()
 * @returns Tuple of [value, setValue] or [value] for derived atoms
 *
 * @example
 * ```tsx
 * const countAtom = serverAtom({ key: 'counter', default: 0 })
 *
 * function Display() {
 *   const [count, setCount] = useServerAtom(countAtom)
 *   return (
 *     <div>
 *       <span>{count}</span>
 *       <button onClick={() => setCount(c => c + 1)}>+</button>
 *     </div>
 *   )
 * }
 * ```
 */
export function useServerAtom<T>(
  atom: ServerAtomConfig<T>
): UseServerAtomReturn<T>
export function useServerAtom<T>(
  atom: DerivedAtomConfig<T>
): UseServerAtomReadOnlyReturn<T>
export function useServerAtom<T>(
  atom: ServerAtomConfig<T> | DerivedAtomConfig<T>
): UseServerAtomReturn<T> | UseServerAtomReadOnlyReturn<T> {
  if (isDerivedAtom(atom)) {
    // Derived atoms are more complex - for now, throw a helpful error
    // A full implementation would need to subscribe to multiple streams
    throw new Error(
      `Derived atoms are not yet implemented. ` +
        `For now, use useServerState with manual composition.`
    )
  }

  // Basic atom - just use useServerState with the atom's key as path
  const [value, setValue] = useServerState<T>(atom.default, atom.key)
  return [value, setValue]
}
