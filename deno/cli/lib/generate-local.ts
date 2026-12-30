import { join } from '@std/path'
import { GenerateArtifacts } from '@/lib/generate-artifacts.ts'
import { isFailedRun, writeGeneratedFiles } from '@/lib/write-generated-files.ts'
import type { ClientSettings } from '@skmtc/core/Settings'
import { upgradeSidecar } from '@skmtc/core/Anchors/upgradeSidecar'
import { writeSidecars } from '@skmtc/core/Anchors/writeSidecars'
import { isValidWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { toResolvedArtifactPath } from '@skmtc/core/toResolvedArtifactPath'
import { type GenerationStats, toGenerationStats } from '@/lib/generationStats.ts'
import type { FileType } from '@/lib/types.ts'
import type { EnrichmentWarning } from '@skmtc/core/EnrichmentWarning'
import type { ParseIssue } from '@skmtc/core/ParseIssue'
import { toAttributionPayload } from '@/lib/to-attribution-payload.ts'
import { writeLogLines } from '@/lib/write-log-lines.ts'
import { formatGenerated } from '@/lib/format-generated.ts'
import {
  ensureConfigSchemaRef,
  syncConfigSchema,
  type ConfigSchemaSync
} from '@/lib/config-schema.ts'

type GenerateLocalArgs = {
  /** URL of the bundle the caller just built. Unused with `stackUrl`. */
  bundlePath: string | undefined
  schemaContents: string
  /**
   * File type of the schema source: how the OpenAPI text is parsed.
   */
  fileType: FileType
  clientSettings: ClientSettings | undefined
  /**
   * When set (from `skmtc.config.json#serverUrl`), generate against this deployed
   * stack server over HTTP instead of the local `bundle.js`.
   */
  stackUrl?: string
  manifestPath: string
  /**
   * Filesystem path of the project — `.skmtc/<project>/`. Used to
   * resolve the `anchors.out` subdirectory for sidecar writes.
   */
  projectPath: string
  /**
   * Source identifier for the schema (URL or path). Lands on each
   * sidecar's `src` field. Optional — degrades to `''` when missing.
   */
  schemaSource: string | undefined
  /**
   * CLI flag override for the `anchors.enabled` config field.
   * - `true` from `--anchors` — force on regardless of config
   * - `false` from `--no-anchors` — force off regardless of config
   * - `undefined` (default) — use the config value
   */
  anchorsFlag?: boolean
  /** `true` from `--count-tokens`: count the GPT tokens of the output into `stats.tokens`. */
  countTokens?: boolean
  /**
   * Whether the document of the run is the one that the config names: its
   * `source`, with its `overlays`. `false` for a schema argument or an
   * `--overlay` flag. The schema of the config is for the config's document,
   * so a run on another document leaves it as it is.
   */
  isConfigDocument?: boolean
  /** Makes the JSON Schema of the config again. Tests pass their own. */
  syncConfigSchemaFn?: typeof syncConfigSchema
}

/**
 * Per-run summary of gen-maps output. Populated only when the
 * project's `skmtc.config.json#settings.anchors.enabled` is `true` (or
 * a future `--anchors` flag overrides it on).
 */
export type GenerateLocalAnchorsStats = {
  /** Absolute path of the `.maps` subtree on disk. */
  outDir: string
  /** Number of sidecars (and the rollup file) written. */
  filesWritten: number
  /** Total bytes written across all sidecars + the generation map. */
  totalBytes: number
  /** Number of Definition entries in the generation map. */
  generationMapEntries: number
}

export type GenerateLocalResult = {
  stats: GenerationStats
  /**
   * Parse-time issues for this run. Sourced from `manifest.parseIssues`
   * (the manifest is now the persistent record of every run-level
   * diagnostic); surfaced separately here for convenience so the CLI
   * summary doesn't have to re-dig into the manifest.
   */
  parseIssues: ParseIssue[]
  /**
   * Enrichment addressing / unknown-key warnings for this run. Sourced
   * from `manifest.enrichmentWarnings`; empty when the run was clean —
   * or when the worker's bundled core predates the field (it is
   * optional in the manifest schema for exactly that skew).
   */
  enrichmentWarnings: EnrichmentWarning[]
  /**
   * Paths of every file the run wrote, relative to the SKMTC root.
   * Surfaced so `--json` consumers (and agents) can see exactly where
   * the output landed without re-parsing the manifest — closes
   * friction #14 in structured form.
   */
  filePaths: string[]
  /**
   * Gen-maps summary. Present only when anchors were enabled and the
   * post-pass actually ran. Mirrored to the `--json` output.
   */
  anchors?: GenerateLocalAnchorsStats
  /** Artifact keys refused for resolving outside the app root (see `WriteGeneratedFilesResult`). */
  escaped: string[]
  /**
   * What the run did with the JSON Schema of the project's config. Absent
   * for a run on a deployed stack, which has no local bundle to describe, and
   * for a run on a document that the config does not name.
   */
  configSchema?: ConfigSchemaSync
}

export const generateLocal = async ({
  bundlePath,
  schemaContents,
  fileType,
  clientSettings,
  stackUrl,
  manifestPath,
  projectPath,
  schemaSource,
  anchorsFlag,
  countTokens,
  isConfigDocument = true,
  syncConfigSchemaFn = syncConfigSchema
}: GenerateLocalArgs): Promise<GenerateLocalResult> => {
  try {
    // Before the run, so the schema is current even when the run fails. It
    // is made from the bundle and the document only, never from the config.
    const configSchema =
      bundlePath !== undefined && isConfigDocument
        ? await syncConfigSchemaFn({
            projectPath,
            bundlePath,
            schemaContents,
            fileType,
            clientSettings
          })
        : undefined

    if (configSchema?.type === 'created') {
      await ensureConfigSchemaRef(projectPath)
    }

    const attribution = toAttributionPayload({
      anchors: clientSettings?.anchors,
      schemaSource,
      flagOverride: anchorsFlag
    })

    const generated = await GenerateArtifacts.generateWithWorker({
      bundlePath,
      schemaContents,
      fileType,
      clientSettings,
      attribution,
      stackUrl
    })

    // Before the write and the sidecar upgrade, so that the files, the manifest
    // and the sidecars all have the formatted text.
    const formatted = await formatGenerated({ generated, clientSettings })
    const { artifacts, manifest, logs, sidecars, generationMap } = formatted

    const { escaped } = writeGeneratedFiles({
      manifestPath,
      artifacts,
      manifest,
      clientSettings
    })

    writeLogLines({ manifestPath, logs })

    let anchorsStats: GenerateLocalAnchorsStats | undefined
    // `attribution` is set only when anchors are on. A stack server can give
    // sidecars when they are off, and those are not written.
    if (attribution !== undefined && sidecars && generationMap && !isFailedRun(manifest)) {
      // Host-side post-pass: the worker built sidecars without a parser
      // (empty AST paths); `upgradeSidecar` re-resolves landmarks + paths
      // against the render with the real oxc adapter.
      // Artifacts are keyed by resolved path; sidecar `f` is `@/`-aliased.
      //
      // `oxcAdapter` is imported dynamically, here, rather than at module
      // scope: it pulls in `npm:oxc-parser`'s native binding, which needs
      // `--allow-ffi` and is otherwise unused (and unwanted) on every
      // generate run that never asked for anchors/attribution — matching
      // the worker's own stance (it never imports oxc at all).
      const { oxcAdapter } = await import('@skmtc/core/Anchors/oxc')
      const upgradedSidecars = Object.fromEntries(
        Object.entries(sidecars).map(([filePath, sidecar]) => {
          // A sidecar from a bundle whose core predates the export-path rule
          // may carry a path the resolver now refuses; it names nothing that
          // was written, so it is left as is.
          if (!isValidWorkspacePath(sidecar.f)) return [filePath, sidecar]
          const artifactKey = toResolvedArtifactPath({
            basePath: clientSettings?.basePath,
            destinationPath: sidecar.f
          })
          const source = artifacts[artifactKey]
          if (typeof source !== 'string') return [filePath, sidecar]
          return [filePath, upgradeSidecar({ sidecar, source, parser: oxcAdapter })]
        })
      )
      const outDir = join(projectPath, clientSettings?.anchors?.out ?? '.maps')
      const { written, totalBytes } = await writeSidecars({
        sidecars: upgradedSidecars,
        generationMap,
        outDir
      })
      anchorsStats = {
        outDir,
        filesWritten: written.length,
        totalBytes,
        generationMapEntries: generationMap.length
      }
    }

    // Refused artifacts were neither written nor kept in the manifest, so
    // they are not generated files: not in `files`, not in the stats.
    const escapedSet = new Set(escaped)
    const writtenArtifacts = Object.fromEntries(
      Object.entries(artifacts).filter(([artifactPath]) => !escapedSet.has(artifactPath))
    )

    const stats = await toGenerationStats({
      manifest,
      artifacts: writtenArtifacts,
      countTokens
    })

    return {
      stats,
      parseIssues: manifest.parseIssues,
      enrichmentWarnings: manifest.enrichmentWarnings ?? [],
      filePaths: Object.keys(writtenArtifacts),
      anchors: anchorsStats,
      escaped,
      configSchema
    }
  } catch (error) {
    console.error(error instanceof Error ? error : 'Failed to generate artifacts')

    throw error
  }
}
