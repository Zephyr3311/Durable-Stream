import { createHash } from "node:crypto"
import * as path from "node:path"

/**
 * Generate a stable reducer ID from file path and reducer name.
 * Format: {reducerName}_{hash8}
 *
 * The hash ensures uniqueness even if the same reducer name is used in different files.
 */
export function generateReducerId(
  filePath: string,
  reducerName: string,
  projectRoot: string
): string {
  // Get relative path from project root
  const relativePath = path.relative(projectRoot, filePath)

  // Normalize path separators and remove extension
  const normalized = relativePath.replace(/\\/g, `/`).replace(/\.[^/.]+$/, ``)

  // Create hash from full identifier
  const hash = createHash(`md5`)
    .update(`${normalized}#${reducerName}`)
    .digest(`hex`)
    .slice(0, 8)

  return `${reducerName}_${hash}`
}

/**
 * Built-in reducer ID for useServerState hooks.
 * This is a well-known ID that the server recognizes.
 */
export const BUILTIN_SET_STATE_REDUCER_ID = `__setState__`
