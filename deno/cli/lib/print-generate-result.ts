/**
 * Formats a successful `generate` run for stdout. Two modes:
 *
 *   - `text`  — the human-readable summary the CLI has always emitted,
 *               via `toGenerateMessageString`. Closes friction #14
 *               (now includes `under <basePath>` if known).
 *   - `json`  — single structured object with the same data points
 *               plus the manifest path and the full file list.
 *
 * JSON shape is deliberately flat-ish and stable so agents can pin to
 * it. New fields can be added; existing fields shouldn't change shape.
 * `stats.tokens` is present only with `--count-tokens` (since cli 0.13).
 */

import { printJsonResult } from '@/lib/project-config.ts'
import type { GenerateLocalResult } from '@/lib/generate-local.ts'
import { type ConfigSchemaSync, toConfigSchemaLine } from '@/lib/config-schema.ts'
import { toGenerateMessageString } from '@/lib/to-generate-message-string.ts'
import type { TypecheckResult } from '@/lib/typecheck.ts'
import type { SaveReport } from '@/lib/save-source.ts'

type PrintGenerateResultArgs = {
  result: GenerateLocalResult
  projectName: string
  basePath: string | undefined
  manifestPath: string
  /**
   * Optional post-generate type-check result. Surfaced inline in the
   * generate result (both formats) so the operator gets one
   * structured output covering both phases.
   */
  typecheck?: TypecheckResult
  /** What `--save` did with the schema source. Absent without `--save`. */
  savedSource?: SaveReport
  /** What the run did with the JSON Schema of the config. Absent for a run that leaves it as it is. */
  configSchema?: ConfigSchemaSync
  format: 'text' | 'json'
}

export const printGenerateResult = ({
  result,
  projectName,
  basePath,
  manifestPath,
  typecheck,
  savedSource,
  configSchema,
  format
}: PrintGenerateResultArgs): void => {
  switch (format) {
    case 'json': {
      const payload = {
        type: 'generated' as const,
        projectName,
        basePath: basePath ?? null,
        manifestPath,
        stats: {
          // `undefined` without `--count-tokens`, which JSON leaves out: the key is absent, never `null`.
          tokens: result.stats.tokens,
          lines: result.stats.lines,
          files: result.stats.files,
          totalTimeMs: result.stats.totalTime
        },
        files: result.filePaths,
        // Artifact keys refused for resolving outside the app root. Always
        // present (empty when nothing was refused) so consumers can pin to it.
        escaped: result.escaped,
        errors: result.stats.errors,
        // Pass through ParseIssue verbatim — the shape is stable and
        // documented in `@skmtc/core` as part of the manifest schema.
        parseIssues: result.parseIssues,
        // Enrichment addressing / unknown-key warnings, verbatim from
        // the manifest. Always present (empty when clean) so consumers
        // can pin to it.
        enrichmentWarnings: result.enrichmentWarnings,
        // The JSON Schema of the project's config: what this run did with it.
        ...(configSchema ? { configSchema } : {}),
        ...(typecheck ? { typecheck } : {}),
        // `--save`: the stored source, and whether the file changed.
        ...(savedSource
          ? {
              savedSource: {
                source: savedSource.source,
                configPath: savedSource.configPath,
                changed: savedSource.type === 'saved',
                stored: savedSource.type !== 'skipped'
              }
            }
          : {}),
        // Gen-maps summary — present only when the post-pass ran
        // (anchors enabled via config + flag resolution). Omitted
        // entirely when off so the field's presence is the signal.
        ...(result.anchors
          ? {
              anchors: {
                enabled: true,
                outDir: result.anchors.outDir,
                filesWritten: result.anchors.filesWritten,
                totalBytes: result.anchors.totalBytes,
                generationMapEntries: result.anchors.generationMapEntries
              }
            }
          : {})
      }
      printJsonResult(payload)
      return
    }
    case 'text': {
      const configSchemaLine = configSchema && toConfigSchemaLine(configSchema)

      console.log(
        toGenerateMessageString({
          stats: result.stats,
          parseIssues: result.parseIssues,
          enrichmentWarnings: result.enrichmentWarnings,
          basePath
        })
      )
      if (configSchemaLine) {
        console.log(`\n${configSchemaLine}`)
      }
      if (typecheck) {
        printTypecheckText(typecheck)
      }
      if (savedSource) {
        console.log(`\n${toSavedSourceText(savedSource, projectName)}`)
      }
      return
    }
    default: {
      const _exhaustive: never = format
      throw new Error(`Unhandled output format: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/** The line that says what `--save` did with the schema source. */
const toSavedSourceText = (savedSource: SaveReport, projectName: string): string => {
  if (savedSource.type === 'skipped') {
    return (
      'Schema source not saved: the run had an error, so the source is not known to work. ' +
      `${savedSource.configPath} is as it was.`
    )
  }

  return (
    `Schema source ${savedSource.type === 'saved' ? 'saved to' : 'already in'} ` +
    `${savedSource.configPath}. Next time: skmtc generate ${projectName}`
  )
}

const printTypecheckText = (typecheck: TypecheckResult): void => {
  switch (typecheck.type) {
    case 'skipped':
      // Skipped is verbose-only — keep the default output quiet.
      return
    case 'no-tsconfig':
      console.log(`\nTypecheck skipped: ${typecheck.message}`)
      console.log(typecheck.hint)
      return
    case 'tsc-error':
      console.log(`\nTypecheck failed to run: ${typecheck.message}`)
      console.log(typecheck.hint)
      return
    case 'passed':
      console.log(
        `\nTypecheck passed (${typecheck.filesChecked} file(s) checked against ${typecheck.tsconfig}).`
      )
      return
    case 'failed':
      console.log(
        `\nTypecheck failed: ${typecheck.diagnostics.length} diagnostic(s) in ${typecheck.filesChecked} file(s).`
      )
      for (const d of typecheck.diagnostics) {
        console.log(`  ${d.file}(${d.line},${d.column}): ${d.category} TS${d.code}: ${d.message}`)
      }
      return
    default: {
      const _exhaustive: never = typecheck
      throw new Error(`Unhandled typecheck type: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
