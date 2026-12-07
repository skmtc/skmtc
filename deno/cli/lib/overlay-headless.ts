import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
// Types only: the module with the wasm build is loaded in `applyOverlays`.
import type { OverlayReport } from '@/lib/overlay-wasm.ts'
import { fromModuleJson, toModuleDocument } from '@/lib/module-document.ts'
import type { ModuleDocument } from '@/lib/module-document.ts'
import type { FileType } from '@/lib/types.ts'

/**
 * Overlays without flags and printing: reads the Overlay documents and
 * applies them to an OpenAPI document. `skmtc overlay` uses it, and so does
 * each command that reads a schema for a project whose config lists
 * `overlays`.
 */

/** Why the overlays were not applied. */
export class OverlayError extends Error {}

/** An Overlay document that was applied, and what its actions did. */
export type AppliedOverlay = OverlayReport & {
  /** The path or the URL, as it was given. */
  source: string
}

export type AppliedOverlays = {
  /**
   * The document after the overlays, as JSON. A date of a YAML document is
   * its ISO text here, and `.inf` and `.nan` are `null`, as in
   * `JSON.stringify`.
   */
  json: string
  /**
   * The document as a value, with its dates as `Date` and with `Infinity`
   * and `NaN`, when it is a YAML document that has one of them. `undefined`
   * for every other document: `json` then says all of it.
   */
  typed: unknown
  overlays: AppliedOverlay[]
}

const isUrl = (source: string): boolean => /^https?:\/\//.test(source)

type ReadOverlayArgs = {
  /** A path or an http(s) URL. */
  source: string
  /** The folder that a relative path starts from. */
  baseDir: string
}

/** The text of an Overlay document, from a file or a URL. */
export const readOverlay = async ({ source, baseDir }: ReadOverlayArgs): Promise<string> => {
  if (isUrl(source)) {
    const response = await fetch(source).catch(error => {
      throw new OverlayError(
        `could not fetch the overlay from ${source}: ${error instanceof Error ? error.message : String(error)}`
      )
    })

    if (!response.ok) {
      await response.body?.cancel()

      throw new OverlayError(
        `could not fetch the overlay from ${source}: ${response.status} ${response.statusText}`.trimEnd()
      )
    }

    return await response.text()
  }

  const path = isAbsolute(source) ? source : join(baseDir, source)

  try {
    return await Deno.readTextFile(path)
  } catch (error) {
    throw new OverlayError(
      `could not read the overlay ${source}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/** One line for each thing in the reports that the user must know. */
export type OverlayNotes = {
  /** An overlay that is not an Overlay document, or an action that failed. */
  errors: string[]
  /**
   * A target that matched nothing: the overlay is older than the document.
   * Also an action that has nothing to do.
   */
  warnings: string[]
}

export const toOverlayNotes = (overlays: AppliedOverlay[]): OverlayNotes => ({
  errors: overlays.flatMap(({ source, error, actions }) => [
    ...(error === null ? [] : [`${source}: ${error}`]),
    ...actions.flatMap(action => (action.error === null ? [] : [`${source}: ${action.target}: ${action.error}`]))
  ]),
  warnings: overlays.flatMap(({ source, actions }) =>
    actions.flatMap(action => {
      if (action.error !== null) {
        return []
      }

      // An action with nothing to do says so, with or without a match.
      if (action.warning !== null) {
        return [`${source}: ${action.target}: ${action.warning}`]
      }

      return action.matches === 0 ? [`${source}: the target ${action.target} matched nothing`] : []
    })
  )
})

/** `toModuleDocument`, with an `OverlayError` for YAML that cannot be read. */
const toOverlayDocument = (document: string): ModuleDocument => {
  try {
    return toModuleDocument(document)
  } catch (error) {
    throw new OverlayError(
      `could not apply the overlays: the document cannot be read: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

type ApplyOverlaysArgs = {
  /** The OpenAPI document: JSON or YAML. */
  document: string
  /** The paths or URLs of the Overlay documents, in the order to apply them. */
  sources: string[]
  /** The folder that a relative path of an overlay starts from. */
  baseDir: string
  /** The spaces for each level of the JSON. 0, the default, for one line. */
  indent?: number
}

/**
 * Reads each overlay and applies it to the document, in order, each to the
 * result of the one before it. Throws an `OverlayError` for an overlay that
 * cannot be read, and for a document with a syntax error. An action
 * that fails is in the result: see `toOverlayNotes`.
 */
export const applyOverlays = async ({
  document,
  sources,
  baseDir,
  indent = 0
}: ApplyOverlaysArgs): Promise<AppliedOverlays> => {
  const texts = await Promise.all(sources.map(source => readOverlay({ source, baseDir })))

  // Here, not at the top of the file: a run with no overlays does not load
  // the wasm module.
  const { applyOverlayTexts } = await import('@/lib/overlay-wasm.ts')

  const { text, marked } = toOverlayDocument(document)

  const applied = applyOverlayTexts({ document: text, overlays: texts, indent })

  if ('error' in applied) {
    throw new OverlayError(`could not apply the overlays: the document cannot be read: ${applied.error}`)
  }

  const overlays = applied.reports.map((report, index) => ({ source: sources[index], ...report }))

  return { ...fromModuleJson({ json: applied.json, marked, indent }), overlays }
}

/** The schema after the overlays, as text for generation. */
export type AppliedSchema = {
  contents: string
  fileType: FileType
}

type ApplyOverlaysStrictArgs = Omit<ApplyOverlaysArgs, 'indent'> & {
  /** Gets each warning. A command prints it on stderr. */
  warn: (line: string) => void
}

/**
 * `applyOverlays` for generation: an overlay that is not an Overlay document
 * and an action that fails stop the run, so that generated code never comes
 * from a document with a part of its overlays. A target that matches nothing
 * is a warning.
 *
 * The text reads to the values that the document has in a run with no
 * overlays, but for what the overlays change.
 */
export const applyOverlaysStrict = async ({
  warn,
  ...args
}: ApplyOverlaysStrictArgs): Promise<AppliedSchema> => {
  const { json, typed, overlays } = await applyOverlays(args)
  const { errors, warnings } = toOverlayNotes(overlays)

  if (errors.length > 0) {
    throw new OverlayError(`could not apply the overlays:\n${errors.map(line => `  ${line}`).join('\n')}`)
  }

  warnings.forEach(line => warn(`Warning: overlay ${line}`))

  if (typed === undefined) {
    return { contents: json, fileType: 'json' }
  }

  // Generation reads the schema from text. Only YAML has text for a date,
  // `.inf` and `.nan`, so a document with one of them goes on as YAML.
  const { stringify } = await import('@std/yaml/stringify')

  return { contents: stringify(typed, { lineWidth: -1 }), fileType: 'yaml' }
}
