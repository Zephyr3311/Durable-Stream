import * as path from "node:path"
import { createFilter } from "vite"
import { extractFromSource, transformSource } from "./extractor.js"
import { generateRegistryDts, generateRegistryModule } from "./generator.js"
import type { Plugin, ViteDevServer } from "vite"
import type { DurableStreamsPluginOptions, ExtractedReducer } from "./types.js"

const VIRTUAL_MODULE_ID = `virtual:durable-streams/reducer-registry`
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`

/**
 * Vite plugin for durable-streams.
 *
 * Features:
 * - Extracts reducers from useServerReducer calls at build time
 * - Generates a virtual reducer registry for server-side use
 * - Injects reducerId into useServerReducer calls
 * - Tracks useServerState calls for SSR hydration
 */
export function durableStreamsPlugin(
  options: DurableStreamsPluginOptions = {}
): Plugin {
  const {
    include = [`src/**/*.{ts,tsx,js,jsx}`],
    exclude = [`**/node_modules/**`, `**/*.test.*`, `**/*.spec.*`],
    generateRegistry = true,
  } = options

  const filter = createFilter(include, exclude)

  // Collected reducers across all files
  const extractedReducers = new Map<string, Array<ExtractedReducer>>()

  // Track files with hooks for HMR
  const filesWithHooks = new Set<string>()

  let projectRoot: string
  let _server: ViteDevServer | null = null

  return {
    name: `durable-streams`,

    configResolved(config) {
      projectRoot = config.root
    },

    configureServer(server) {
      _server = server
    },

    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_MODULE_ID
      }
    },

    load(id) {
      if (id === RESOLVED_VIRTUAL_MODULE_ID) {
        // Collect all reducers from all processed files
        const allReducers: Array<ExtractedReducer> = []
        for (const reducers of extractedReducers.values()) {
          allReducers.push(...reducers)
        }
        return generateRegistryModule(allReducers)
      }
    },

    transform(code, id) {
      // Skip non-matching files
      if (!filter(id)) return null

      // Skip virtual modules
      if (id.startsWith(`\0`)) return null

      // Skip non-JS/TS files
      if (!/\.[jt]sx?$/.test(id)) return null

      // Quick check for hook usage before parsing
      if (
        !code.includes(`useServerReducer`) &&
        !code.includes(`useServerState`)
      ) {
        // Clean up if this file previously had hooks
        if (filesWithHooks.has(id)) {
          filesWithHooks.delete(id)
          extractedReducers.delete(id)
        }
        return null
      }

      const result = extractFromSource(code, id, projectRoot)

      if (!result.hasDurableStreamsHooks) {
        return null
      }

      // Track this file
      filesWithHooks.add(id)

      // Store extracted reducers
      if (result.reducers.length > 0) {
        extractedReducers.set(id, result.reducers)
      }

      // Transform to inject reducer IDs
      if (result.reducerCalls.length > 0) {
        const transformed = transformSource(code, result.reducerCalls)
        return {
          code: transformed,
          map: null, // TODO: generate source map
        }
      }

      return null
    },

    handleHotUpdate({ file, server }) {
      // If a file with hooks was updated, invalidate the virtual registry
      if (filesWithHooks.has(file)) {
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID)
        if (mod) {
          server.moduleGraph.invalidateModule(mod)
        }

        // Send HMR event to client
        server.ws.send({
          type: `custom`,
          event: `durable-streams:reducer-update`,
          data: { file: path.relative(projectRoot, file) },
        })
      }
    },

    // Generate registry file for production builds
    generateBundle() {
      if (!generateRegistry) return

      const allReducers: Array<ExtractedReducer> = []
      for (const reducers of extractedReducers.values()) {
        allReducers.push(...reducers)
      }

      // Emit the registry as a chunk for server-side use
      this.emitFile({
        type: `asset`,
        fileName: `reducer-registry.js`,
        source: generateRegistryModule(allReducers),
      })

      this.emitFile({
        type: `asset`,
        fileName: `reducer-registry.d.ts`,
        source: generateRegistryDts(allReducers),
      })
    },
  }
}
