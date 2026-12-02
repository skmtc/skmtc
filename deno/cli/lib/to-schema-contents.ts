import { toSchemaSource } from '@/lib/schema-file.ts'
import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import { toAbsoluteRootPath } from '@/lib/to-root-path.ts'
import { SchemaFile } from '@/lib/schema-file.ts'
import type { FileType, SchemaSource } from '@/lib/types.ts'

type ToSchemaContentsOptions = {
  /**
   * The OpenAPI Overlay documents to apply to the schema, in order: the
   * `overlays` of the project config, or the `--overlay` flags. Each is a
   * path, relative to the Skmtc root, or an http(s) URL.
   */
  overlays?: string[]
}

type Schema = { contents: string; schemaSource: SchemaSource; fileType: FileType }

type ToRunOverlaysArgs = {
  /** The `--overlay` flags of the run. */
  flags: string[] | undefined
  /** `overlays` of the project config. */
  config: string[] | undefined
}

/**
 * The overlays of a run: the `--overlay` flags when there is one, and the
 * list of the project config when there is none.
 */
export const toRunOverlays = ({ flags, config }: ToRunOverlaysArgs): string[] =>
  flags !== undefined && flags.length > 0 ? flags : (config ?? [])

/**
 * The files of `overlays` for a watcher: each path, from the Skmtc root as
 * `withOverlays` reads it. An overlay from a URL is not watched, as a
 * schema from a URL is not.
 */
export const toOverlayWatchPaths = (overlays: string[] = []): string[] =>
  overlays
    .filter(overlay => toSchemaSource(overlay).type === 'local')
    .map(overlay => (isAbsolute(overlay) ? overlay : join(toAbsoluteRootPath(), overlay)))

/**
 * `schema` after the overlays: as JSON, or as YAML for a YAML schema with a
 * value that JSON has no text for. With no overlays, `schema` itself.
 * An overlay that cannot be read or applied throws: see `applyOverlaysStrict`.
 */
export const withOverlays = async (schema: Schema, overlays: string[] = []): Promise<Schema> => {
  if (overlays.length === 0) {
    return schema
  }

  // Loaded only here: a project with no overlays does not pay for the code
  // that applies them.
  const { applyOverlaysStrict } = await import('@/lib/overlay-headless.ts')

  // The overlays apply to the document as its author wrote it, before
  // `toDocumentInput` converts a Swagger 2 document: their targets are
  // JSONPaths into that document.
  const applied = await applyOverlaysStrict({
    document: schema.contents,
    sources: overlays,
    baseDir: toAbsoluteRootPath(),
    warn: line => console.error(line)
  })

  return { ...applied, schemaSource: schema.schemaSource }
}

/**
 * Reads the schema that `schemaSourceString` names. With `overlays`, the
 * contents are the schema after those overlays: see `withOverlays`.
 */
export const toSchemaContents = async (
  schemaSourceString: string,
  { overlays = [] }: ToSchemaContentsOptions = {}
): Promise<Schema> => {
  const schemaSource = toSchemaSource(schemaSourceString)

  if (schemaSource.type === 'local' && !isAbsolute(schemaSource.path)) {
    schemaSource.path = join(toAbsoluteRootPath(), schemaSource.path)
  }

  return await withOverlays(await SchemaFile.getFromSource(schemaSource), overlays)
}
