import { parse } from "@babel/parser"
import _traverse from "@babel/traverse"
import _generate from "@babel/generator"
import * as t from "@babel/types"
import { generateReducerId } from "./id-generator.js"
import type {
  ExtractedReducer,
  ExtractionResult,
  ReducerCallSite,
  StateCallSite,
} from "./types.js"

// Handle ESM/CJS interop for babel packages
const traverse =
  typeof _traverse === `function`
    ? _traverse
    : (_traverse as { default: typeof _traverse }).default
const generate =
  typeof _generate === `function`
    ? _generate
    : (_generate as { default: typeof _generate }).default

interface ReducerBinding {
  name: string
  node: t.Node
}

/**
 * Extract reducers and hook calls from a source file
 */
export function extractFromSource(
  source: string,
  filePath: string,
  projectRoot: string
): ExtractionResult {
  const reducers: Array<ExtractedReducer> = []
  const reducerCalls: Array<ReducerCallSite> = []
  const stateCalls: Array<StateCallSite> = []

  // Track reducer bindings in scope
  const reducerBindings = new Map<string, ReducerBinding>()

  let ast: t.File
  try {
    ast = parse(source, {
      sourceType: `module`,
      plugins: [`typescript`, `jsx`],
    })
  } catch {
    // Not a valid JS/TS file, skip
    return {
      reducers: [],
      stateCalls: [],
      reducerCalls: [],
      hasDurableStreamsHooks: false,
    }
  }

  // First pass: collect all function declarations that could be reducers
  traverse(ast, {
    FunctionDeclaration(path) {
      if (path.node.id) {
        reducerBindings.set(path.node.id.name, {
          name: path.node.id.name,
          node: path.node,
        })
      }
    },
    VariableDeclarator(path) {
      if (
        t.isIdentifier(path.node.id) &&
        (t.isFunctionExpression(path.node.init) ||
          t.isArrowFunctionExpression(path.node.init))
      ) {
        reducerBindings.set(path.node.id.name, {
          name: path.node.id.name,
          node: path.node.init,
        })
      }
    },
  })

  // Second pass: find hook calls
  traverse(ast, {
    CallExpression(path) {
      const callee = path.node.callee

      // Check for useServerReducer
      if (t.isIdentifier(callee) && callee.name === `useServerReducer`) {
        const args = path.node.arguments
        if (args.length < 2) return

        const reducerArg = args[0]
        const pathArg = args[2] // Optional stream path

        let reducerName: string
        let reducerSource: string

        // Handle different reducer argument patterns
        if (t.isIdentifier(reducerArg)) {
          // Pattern: useServerReducer(todoReducer, ...)
          reducerName = reducerArg.name
          const binding = reducerBindings.get(reducerName)
          if (binding) {
            reducerSource = generate(binding.node).code
          } else {
            // Imported reducer - we'll need to resolve this later
            reducerSource = reducerName
          }
        } else if (
          t.isFunctionExpression(reducerArg) ||
          t.isArrowFunctionExpression(reducerArg)
        ) {
          // Pattern: useServerReducer((s, a) => ..., ...)
          reducerName = `inlineReducer`
          reducerSource = generate(reducerArg).code
        } else {
          return // Unknown pattern, skip
        }

        // Generate stable ID
        const reducerId = generateReducerId(filePath, reducerName, projectRoot)

        // Extract stream path if it's a string literal
        let streamPath: string | undefined
        if (pathArg && t.isStringLiteral(pathArg)) {
          streamPath = pathArg.value
        }

        // Add to extracted reducers
        reducers.push({
          id: reducerId,
          source: reducerSource,
          name: reducerName,
          sourceFile: filePath,
          streamPath,
        })

        // Track call site for transformation
        reducerCalls.push({
          reducerId,
          start: path.node.start!,
          end: path.node.end!,
          pathArgStart: pathArg?.start ?? undefined,
          pathArgEnd: pathArg?.end ?? undefined,
        })
      }

      // Check for useServerState
      if (t.isIdentifier(callee) && callee.name === `useServerState`) {
        const args = path.node.arguments
        if (args.length < 2) return

        const pathArg = args[1] // Stream path is 2nd arg for useState

        let streamPath: string | undefined
        if (t.isStringLiteral(pathArg)) {
          streamPath = pathArg.value
        }

        if (streamPath) {
          stateCalls.push({
            streamPath,
            start: path.node.start!,
            end: path.node.end!,
          })
        }
      }
    },
  })

  return {
    reducers,
    stateCalls,
    reducerCalls,
    hasDurableStreamsHooks: reducerCalls.length > 0 || stateCalls.length > 0,
  }
}

/**
 * Transform source to inject reducer IDs into useServerReducer calls
 */
export function transformSource(
  source: string,
  reducerCalls: Array<ReducerCallSite>
): string {
  if (reducerCalls.length === 0) return source

  // Sort by position descending so we can replace from end to start
  const sortedCalls = [...reducerCalls].sort((a, b) => b.start - a.start)

  let result = source

  for (const call of sortedCalls) {
    // Find the closing paren of the call
    const callSource = source.slice(call.start, call.end)

    // Check if there's already a 4th argument (options)
    // We need to parse the call to check this properly
    const ast = parse(callSource, {
      sourceType: `module`,
      plugins: [`typescript`, `jsx`],
    })

    let argCount = 0
    traverse(ast, {
      CallExpression(path) {
        argCount = path.node.arguments.length
        path.stop()
      },
    })

    // Find position to insert
    const closeParenPos = call.end - 1 // Position of )

    if (argCount >= 4) {
      // Need to merge with existing options object
      // For now, skip - we can enhance this later
      continue
    }

    // Insert the reducerId option as 4th argument
    const insertion = `, { reducerId: "${call.reducerId}" }`
    result =
      result.slice(0, closeParenPos) + insertion + result.slice(closeParenPos)
  }

  return result
}
