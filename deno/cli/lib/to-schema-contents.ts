import { toSchemaSource } from '@/lib/schema-file.ts'
import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import { toAbsoluteRootPath } from '@/lib/to-root-path.ts'
import { SchemaFile } from '@/lib/schema-file.ts'
import type { FileType, SchemaSource } from '@/lib/types.ts'
import { DocumentError, isJsonText } from '@/lib/read-document.ts'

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
 * The files of `sources` for a watcher: each path, from the Skmtc root as
 * `toSchemaContents` and `withOverlays` read it. `sources` are schemas and
 * overlays. A source from a URL is not watched.
 */
export const toLocalWatchPaths = (sources: string[] = []): string[] =>
  sources
    .filter(source => toSchemaSource(source).type === 'local')
    .map(source => (isAbsolute(source) ? source : join(toAbsoluteRootPath(), source)))

/**
 * `schema` as generation gets it: after the overlays, and as JSON. A JSON
 * schema with no overlays is `schema` itself. An overlay that cannot be
 * read or applied throws: see `applyOverlaysStrict`. A YAML schema that
 * cannot be read throws a `DocumentError`.
 *
 * A YAML schema is read here, and not where generation runs. So a local
 * run and a run on a deployed stack get the same values: the stack reads
 * YAML with another parser (`stringToSchema` of `@skmtc/convert`). And a
 * schema that cannot be read stops the run before a worker starts.
 */
export const withOverlays = async (schema: Schema, overlays: string[] = []): Promise<Schema> => {
  if (overlays.length === 0) {
    if (isJsonText(schema.contents)) {
      return schema
    }

    const { toJsonText } = await import('@/lib/overlay-wasm.ts')
    const read = toJsonText(schema.contents)

    if ('error' in read) {
      throw new DocumentError(`could not read the schema: ${read.error}`)
    }

    return { contents: read.json, fileType: 'json', schemaSource: schema.schemaSource }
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
 * Reads the schema that `schemaSourceString` names, as its text is. A
 * relative path starts at the Skmtc root.
 */
export const readSchema = async (schemaSourceString: string): Promise<Schema> => {
  const schemaSource = toSchemaSource(schemaSourceString)

  if (schemaSource.type === 'local' && !isAbsolute(schemaSource.path)) {
    schemaSource.path = join(toAbsoluteRootPath(), schemaSource.path)
  }

  return await SchemaFile.getFromSource(schemaSource)
}

/**
 * The schema that `schemaSourceString` names, as generation gets it: after
 * `overlays`, and as JSON. See `withOverlays`.
 */
export const toSchemaContents = async (
  schemaSourceString: string,
  { overlays = [] }: ToSchemaContentsOptions = {}
): Promise<Schema> => await withOverlays(await readSchema(schemaSourceString), overlays)
