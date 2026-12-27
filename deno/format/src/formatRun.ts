import type { AnchorRow, Sidecar } from '@skmtc/core/Anchors/sidecar'
import type { FormatterConfig } from '@skmtc/core/FormatterConfig'
import type { ManifestContent } from '@skmtc/core/Manifest'
import { toFormattedSpan, toOffsetMap } from '@/src/offsetMap.ts'
import { toUnmatchedGlobs } from '@/src/toConfigOf.ts'
import type { FilesByPath, FormattedFiles, FormatWarning, Formatter } from '@/src/types.ts'

/** The parts of a run's result that hold, or describe, the text of its files. */
export type RunFiles = {
  artifacts: FilesByPath
  manifest: ManifestContent
  /** By artifact path, as the artifacts are. */
  sidecars?: Record<string, Sidecar> | undefined
}

export type FormatRunArgs = {
  formatter: Formatter
  run: RunFiles
  /** `settings.format` of the project. Without it, the host decides. */
  config?: FormatterConfig[] | undefined
}

export type FormattedRun = RunFiles & { warnings: FormatWarning[] }

/**
 * Formats the files of a run, and moves its attribution with them: the spans of
 * each sidecar and the sizes in the manifest describe the formatted text. The
 * three change together or not at all.
 *
 * It does not reject. What cannot be formatted stays as the run wrote it, with
 * a warning.
 */
export const formatRun = async (
  { formatter, run, config }: FormatRunArgs
): Promise<FormattedRun> => {
  // In a function, so that a formatter that throws is one that rejects.
  const format = async () => await formatter({ files: run.artifacts, config })
  const { files, warnings } = await format().catch(toFailure)

  const artifacts = { ...run.artifacts }
  const manifestFiles = { ...run.manifest.files }
  const sidecars = run.sidecars && { ...run.sidecars }

  for (const [path, formatted] of Object.entries(files)) {
    // A remote formatter could name a file that it was not sent.
    if (!Object.hasOwn(run.artifacts, path)) continue

    const raw = run.artifacts[path]
    artifacts[path] = formatted

    const entry = manifestFiles[path]
    if (entry) {
      manifestFiles[path] = {
        ...entry,
        lines: formatted.split('\n').length,
        characters: formatted.length
      }
    }

    const sidecar = sidecars?.[path]
    if (sidecars && sidecar) sidecars[path] = moveSidecar({ sidecar, raw, formatted })
  }

  return {
    artifacts,
    manifest: { ...run.manifest, files: manifestFiles },
    sidecars,
    warnings: [...toGlobWarnings(config ?? [], Object.keys(run.artifacts)), ...warnings]
  }
}

/** Here and not in a formatter: a remote one has only a part of the files at a time. */
const toGlobWarnings = (config: FormatterConfig[], paths: string[]): FormatWarning[] => {
  const [example] = paths
  if (example === undefined) return []

  return toUnmatchedGlobs(config, paths).map(({ formatter, glob }) => ({
    message: `"${glob}" in "include" of ${formatter} matches no file. ` +
      `A path starts at the folder that has .skmtc, such as "${example}"`
  }))
}

const toFailure = (error: unknown): FormattedFiles => ({
  files: {},
  warnings: [{
    message: `Could not format: ${error instanceof Error ? error.message : String(error)}`
  }]
})

type MoveSidecarArgs = { sidecar: Sidecar; raw: string; formatted: string }

/** The sidecar with the spans of the formatted text. A row whose text is gone goes too. */
const moveSidecar = ({ sidecar, raw, formatted }: MoveSidecarArgs): Sidecar => {
  if (sidecar.A.length === 0) return sidecar

  const offsetMap = toOffsetMap(raw, formatted)
  const A: AnchorRow[] = []
  // Parallel to `A`: a row that goes takes its producer with it.
  const An: number[] = []

  sidecar.A.forEach((row, index) => {
    const [landmark, path, generator, schema, variant, from, to] = row
    const span = toFormattedSpan(offsetMap, { from, to })
    if (!span) return

    A.push([landmark, path, generator, schema, variant, span.from, span.to])
    const producer = sidecar.An?.[index]
    if (producer !== undefined) An.push(producer)
  })

  return { ...sidecar, A, ...(sidecar.An ? { An } : {}) }
}
