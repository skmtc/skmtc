/**
 * Type-only surface for {@link ParseContext}.
 *
 * Parser helpers (under `parse/...` and `oas/...`) consume
 * `ParseContextType` as the shape of the context they receive. By
 * importing from this module — rather than from `ParseContext.ts`
 * directly — they avoid pulling the runtime class into their import
 * graph and break the type-level cycle through `toDocumentFieldsV3`.
 *
 * Everything here is `import type`-friendly: zero runtime exports.
 *
 * Mirror-image: the runtime class and the input transforms live in
 * `ParseContext.ts`. Adding a new method to `ParseContext` doesn't
 * require touching this file unless that method is exposed to parser
 * helpers — `ParseContextType` is `ParseContext` (the whole class)
 * aliased here.
 */

import type { ParseContext } from '@/context/ParseContext.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasIssueType } from '@/context/generateTypes.ts'

/**
 * Public interface parsers write their function signatures against.
 * Aliased to the unified `ParseContext` class so type-only consumers
 * compile without depending on the runtime module.
 */
export type ParseContextType = ParseContext

/**
 * Input variants for `logIssue` / `logIssueNoKey`. Both variants carry a
 * synthesized `message: string`; the error variant additionally carries
 * an optional `cause: unknown` for the underlying thrown value (preserves
 * stack traces without forcing renderers to know about Error objects).
 * The context translates these into the stored {@link ParseIssue} shape.
 *
 * Replaces an earlier asymmetric design where the error variant
 * carried a raw `Error` instance; that shape didn't survive the worker
 * boundary cleanly (structured clone strips Error prototypes).
 */
export type ParseErrorInput = {
  level: 'error'
  message: string
  cause?: unknown
}

export type ParseWarningInput = {
  level: 'warning'
  message: string
}

/**
 * Informational diagnostic — the parser handled the input gracefully and
 * is recording what it assumed or dropped (a spec-legal-but-lossy or
 * dialect-benign case). Recorded on the manifest but filtered out of the
 * default view; never affects exit status.
 */
export type ParseDebugInput = {
  level: 'debug'
  message: string
}

export type ParseIssueInput = ParseErrorInput | ParseWarningInput | ParseDebugInput

/**
 * Arguments accepted by `ParseContext.logIssue` (StackTrail-based
 * location, computed via `stackTrail.trace(key, ...)`).
 *
 * `parent` is the surrounding object (e.g. the whole schema) that
 * contains the field at `key`. It is **not** stored on the persisted
 * `ParseIssue` — it's logged through the standard logger so log readers
 * see the broader context, not just the leaf address.
 */
export type LogIssueArgs = ParseIssueInput & {
  key: string
  stackTrail: StackTrail
  parent: unknown
  type: OasIssueType
}

/**
 * Arguments accepted by `ParseContext.logIssueNoKey` — same as
 * {@link LogIssueArgs} without the `key` field (no inner trace).
 */
export type LogIssueNoKeyArgs = ParseIssueInput & {
  stackTrail: StackTrail
  parent: unknown
  type: OasIssueType
}

/**
 * Arguments accepted by `ParseContext.logSkippedFields`. Callers thread
 * a `stackTrail` representing the parent (e.g. `[components, schemas,
 * User]`); each skipped key is traced as a child.
 *
 * `parent` follows the same role as on {@link LogIssueArgs}: passed
 * through to the logger so log readers see the surrounding object that
 * carried the unrecognized fields.
 */
export type LogSkippedValuesArgs = {
  stackTrail: StackTrail
  skipped: Record<string, unknown>
  parent: unknown
  parentType: string
  /** Issue type to record. Defaults to `UNEXPECTED_PROPERTY`. */
  type?: OasIssueType
}

/**
 * Arguments accepted by `ParseContext.log` — the thin convenience for
 * recording an issue at a pre-computed `location` string rather than
 * threading a {@link StackTrail}.
 *
 * Use this for issues whose natural address isn't a tree position, such
 * as catch-all error paths where the parsed entity doesn't exist yet
 * (the parse threw before producing one). For tree-position issues,
 * prefer `logIssueNoKey` so the stack trail composes naturally with the
 * surrounding traces.
 *
 * `location` is read with `StackTrail.fromString` to reconstruct a
 * `StackTrail` for the underlying call.
 */
export type LogAtArgs = ParseIssueInput & {
  location: string
  /**
   * Surrounding object for log context (optional — synthetic-location
   * issues often have none). Forwarded to the logger; not stored on
   * the persisted issue.
   */
  parent?: unknown
  type: OasIssueType
}

/**
 * Internal issue input — what `ParseContext.logIssueAt` accepts. The
 * surface methods funnel here after they compute the location and add
 * the `protocol` tag.
 */
export type LogIssueAtArgs =
  | {
      protocol: 'oas'
      level: 'error'
      type: OasIssueType
      location: string
      message: string
      cause?: unknown
    }
  | {
      protocol: 'oas'
      level: 'warning'
      type: OasIssueType
      location: string
      message: string
    }
  | {
      protocol: 'oas'
      level: 'debug'
      type: OasIssueType
      location: string
      message: string
    }
