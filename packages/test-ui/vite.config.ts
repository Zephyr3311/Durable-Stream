import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tsConfigPaths from "vite-tsconfig-paths"
import { durableStreamsPlugin } from "@durable-streams/vite"

export default defineConfig({
  server: {
    port: 3000,
    host: `0.0.0.0`,
  },
  plugins: [
    tsConfigPaths({
      projects: [`./tsconfig.json`],
    }),
    durableStreamsPlugin(),
    tanstackStart(),
    react(),
  ],
  // Fix for TanStack Start + AsyncLocalStorage issues
  // See: https://github.com/TanStack/router/issues/4729
  optimizeDeps: {
    exclude: [`@tanstack/start-storage-context`, `node:async_hooks`],
  },
  ssr: {
    noExternal: [`@tanstack/start`],
    external: [`node:async_hooks`],
  },
})
