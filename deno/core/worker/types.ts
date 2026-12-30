import type { ClientSettings } from '@/types/Settings.ts'
import type {
  EnrichmentDefaults,
  EnrichmentDescriptor,
  ParseIssue,
  SkmtcDocumentInput,
  SupportedSubjects
} from '@/mod.ts'
import type { RegistryEntry, Sidecar, GenerationMapEntry } from '@/anchors/mod.ts'
import type { ManifestContent } from '@/types/Manifest.ts'
import type { LogLine } from '@/types/LogLine.ts'
import type { EnrichmentJsonSchemas } from '@/enrichments/toEnrichmentJsonSchemas.ts'
import type { DocumentSubjects } from '@/types/SupportedSubjects.ts'

/**
 * Wire-protocol types for `@skmtc/worker`.
 *
 * Lives in its own file (separate from `mod.ts`) so consumers — the
 * host (`@skmtc/cli`), tests, and any future caller — can import the
 * payload type without dragging in the worker runtime code that uses
 * `self.onmessage` / `self.postMessage`. Those references require the
 * `deno.worker` compilerOptions.lib, which non-worker callers don't
 * have configured.
 */

/**
 * Serialisable subset of `AttributionState` that can cross the worker
 * `postMessage` boundary.
 *
 * `AttributionState` itself holds a `parser` (`ParserAdapter` —
 * object with function methods) and a `generatorMeta` lookup
 * function. Neither survives structured clone. The wire shape
 * replaces both with plain data:
 *
 * - `parser` is reconstructed worker-side as the pinned `oxcAdapter`
 *   from `@skmtc/core/Anchors`. v1 only supports tsc; when oxc lands
 *   (plan §8) this shape grows a `parser: 'tsc' | 'oxc'` discriminator.
 * - `generatorMeta` is replaced by a flat `Record<genId, {version,
 *   registry}>` map. The worker rebuilds it into a lookup fn that
 *   falls back to the default when an unknown `genId` is queried.
 */
export type SerializableAttribution = {
  postPass?: {
    schemaSrc: string
    generatorMeta?: Record<string, { version: string; registry: RegistryEntry }>
  }
}

/**
 * Wire shape of the `GENERATE` message payload posted by the host.
 *
 * The `document` field is a {@link SkmtcDocumentInput} —
 * `{ type: 'oas', value }` carries the OpenAPI v3 document
 * (3.0, 3.1 or 3.2; Swagger 2 is converted to 3.0 host-side via
 * `@skmtc/convert`). The worker hands it straight to `toArtifacts`,
 * which runs the parser inside the pipeline.
 */
export type GeneratePayload = {
  clientSettings?: ClientSettings
  silent?: boolean
  document: SkmtcDocumentInput
  /**
   * Optional attribution (gen-maps) emission config. When a `postPass`
   * block is present, the worker runs the post-pass and includes
   * `sidecars` + `generationMap` in the RESULT message. (Location
   * capture is always on in core; with no `postPass` the run's snippets
   * are not instrumented and nothing is emitted.)
   */
  attribution?: SerializableAttribution
  /**
   * When `true`, the RESULT carries an `inspection` snapshot — a cycle-safe,
   * depth-bounded JSON serialization of the live `inspectedFiles` graph
   * (`toArtifacts({ inspect })`). For `skmtc inspect` + the VS Code debugger
   * views; off by default, generation is otherwise unaffected.
   */
  inspect?: boolean
}

/**
 * Wire shape of the `DESCRIBE` message payload posted by the host.
 *
 * Read-only capability introspection — the subset of `GeneratePayload`
 * the metadata pass needs. `document` is the same `SkmtcDocumentInput`
 * union built host-side; `clientSettings` scopes `isSupported` and the
 * default-derivation. No `attribution` (nothing is rendered) and no
 * `silent` (the worker forces silent for DESCRIBE).
 */
export type DescribePayload = {
  clientSettings?: ClientSettings
  document: SkmtcDocumentInput
}

/**
 * Top-level message shape posted to the worker — a discriminated union
 * over `type`. `GENERATE` runs the full pipeline; `DESCRIBE` runs the
 * read-only metadata pass (subjects + descriptors + defaults).
 */
export type WorkerMessage =
  | { type: 'GENERATE'; payload: GeneratePayload }
  | { type: 'DESCRIBE'; payload: DescribePayload }

/**
 * Wire shape of the worker's RESULT message back to the host. Mirrors
 * the relevant `ToArtifactsResult` fields. `sidecars` + `generationMap`
 * are present only when the payload's `attribution.postPass` was set.
 */
export type WorkerResult = {
  type: 'RESULT'
  artifacts: Record<string, string>
  manifest: ManifestContent
  /** The run's structured log lines, at `WARN` and above. Not part of the manifest. */
  logs: LogLine[]
  sidecars?: Record<string, Sidecar>
  generationMap?: GenerationMapEntry[]
  /**
   * Serialized `inspectedFiles` snapshot — present only when the payload's
   * `inspect` was set. Plain JSON (structured-clone-safe over `postMessage`).
   */
  inspection?: unknown
}

/**
 * Debug-only message posted at worker startup when `SKMTC_DEBUG_INSPECTOR` is
 * set: the worker has self-registered with `node:inspector` and this is the
 * debugger URL to attach to (so a debugger can breakpoint generator code inside
 * the sandboxed Worker). Never posted in normal runs.
 */
export type WorkerInspectorMessage = {
  type: 'INSPECTOR'
  url: string | undefined
}

/**
 * Wire shape of the worker's RESULT message for a `DESCRIBE` request.
 * Mirrors the three engine calls (`toSupportedSubjects`,
 * `toEnrichmentDescriptor`, `toEnrichmentDefaults`) the bundle's
 * `server.js` exposes at `/subjects`, `/descriptors`,
 * `/enrichment-defaults` — so a local `skmtc describe` produces the same
 * shapes the hub runner does. `parseIssues` are the union of the
 * subjects + defaults passes (descriptors are documentless).
 *
 * `enrichmentSchemas` are the enrichments of each generator as JSON Schemas,
 * for the schema of the project's `skmtc.config.json` (see
 * `toConfigJsonSchema`). Like the descriptors they need no document. A
 * bundle with a core before 0.85.1 does not send them.
 */
export type WorkerDescribeResult = {
  type: 'RESULT'
  subjects: SupportedSubjects
  /** Every subject of the document. Absent when the document could not be parsed, or from a core before 0.85.1. */
  documentSubjects?: DocumentSubjects
  descriptors: EnrichmentDescriptor[]
  enrichmentSchemas?: EnrichmentJsonSchemas[]
  enrichmentDefaults: EnrichmentDefaults
  parseIssues: ParseIssue[]
}
