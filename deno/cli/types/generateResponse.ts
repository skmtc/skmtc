import type { FormatWarning } from '@skmtc/format/types'
import type { ManifestContent } from '@skmtc/core/Manifest'
import type { GenerationMapEntry } from '@skmtc/core/Anchors/generationMap'
import type { Sidecar } from '@skmtc/core/Anchors/sidecar'
import type { LogLine } from '@skmtc/core/LogLine'

/**
 * Host-side wire shape posted back by `@skmtc/worker` after a generate
 * run. `parseIssues` now lives inside the manifest (see
 * `core/types/Manifest.ts`) — agents and CLI consumers read them from
 * `manifest.parseIssues` rather than as a sibling field.
 *
 * `sidecars` + `generationMap` are present only when the request
 * payload's `attribution.postPass` was set. Caller writes them to
 * disk via `writeSidecars` (`@skmtc/core/Anchors/writeSidecars`).
 */
export type GenerateResponse = {
  artifacts: Record<string, string>
  manifest: ManifestContent
  /**
   * The run's structured log lines. Absent when the project bundle pins a
   * core that does not return them.
   */
  logs?: LogLine[]
  sidecars?: Record<string, Sidecar>
  generationMap?: GenerationMapEntry[]
  /**
   * What a stack server's formatter could not format. Absent when the server
   * did not format, so the files are as the generators wrote them.
   */
  formatWarnings?: FormatWarning[]
}
