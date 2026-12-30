import type { ConfigJsonSchema } from '@skmtc/core/ConfigJsonSchema'
import { type ClientSettings, skmtcClientConfig } from '@skmtc/core/Settings'
import type { ParseIssue } from '@skmtc/core/ParseIssue'
import { dirname } from '@std/path/dirname'
import { join } from '@std/path/join'
import * as v from 'valibot'
import { describeWithWorker } from '@/lib/describe-worker.ts'
import { toConfigLocation } from '@/lib/project-config.ts'
import type { FileType } from '@/lib/types.ts'
import type { Project } from '@/lib/project.ts'
import { readDescribeSchema } from '@/lib/describe-headless.ts'
import { createReadOnlyBundle } from '@/lib/create-bundle.ts'

/**
 * The JSON Schema of a project's `skmtc.config.json`, kept beside it.
 *
 * Core makes the schema (`toConfigJsonSchema`), and an editor reads it through
 * the config's `$schema` key. The file is committed, so it is written only
 * when its content changed.
 */

export const CONFIG_SCHEMA_FILE = 'config.schema.json'

/** The value of `$schema` in a config: the file is beside it, in `.settings`. */
export const CONFIG_SCHEMA_REF = `./${CONFIG_SCHEMA_FILE}`

export const toConfigSchemaPath = (projectPath: string): string =>
  join(projectPath, '.settings', CONFIG_SCHEMA_FILE)

export type ConfigSchemaSync =
  /** The file did not exist, and was written. */
  | { type: 'created'; path: string }
  /** The file was out of date, and was written. */
  | { type: 'updated'; path: string }
  /** The file is up to date. Nothing was written. */
  | { type: 'current'; path: string }
  /** With `check`: the file is missing or out of date. Nothing was written. */
  | { type: 'stale'; path: string }
  /** The schema could not be made. Nothing was written. */
  | { type: 'unavailable'; reason: string }

export type SyncConfigSchemaArgs = {
  /** `.skmtc/<project>`. */
  projectPath: string
  /** URL of the project's `bundle.js`. */
  bundlePath: string
  /** The text of the API document, after the overlays. */
  schemaContents: string
  fileType: FileType
  clientSettings: ClientSettings | undefined
  /** Compare only: report `stale` and write nothing. */
  check?: boolean
  /** Runs the `DESCRIBE` pass. Tests pass their own. */
  describeFn?: typeof describeWithWorker
}

/** Core 0.85.1 is the first whose `DESCRIBE` pass gives the schema of the config. */
const OLD_CORE_REASON =
  "the project's @skmtc/core is before 0.85.1, which cannot make the schema of the config"

/**
 * The CLI keeps `overlays` in the config file itself (see
 * `config-overlays.ts`), so the settings schema of core does not have it.
 */
const withCliKeys = (schema: ConfigJsonSchema): ConfigJsonSchema => ({
  ...schema,
  properties: {
    ...schema.properties,
    overlays: { type: 'array', items: { type: 'string' } }
  }
})

/**
 * Why the pass gave no subjects. It does not send the enrichments of the
 * config, so an `isSupported` that reads them throws here when the config is
 * right. That error tells the user to fix the config, so it is not repeated.
 */
const toNoSubjectsReason = (parseIssues: ParseIssue[]): string => {
  const failure = parseIssues.find(issue => issue.type === 'RUN_FAILED')

  if (failure === undefined) return 'the supported subjects could not be read'

  if ('cause' in failure && failure.cause?.name === 'EnrichmentMismatchError') {
    return (
      `a generator reads its enrichments in \`isSupported\` (${failure.location}). ` +
      'This step asks which subjects each generator supports, without the enrichments of the config. ' +
      'That is a fault of the generator, not of the config'
    )
  }

  return `the supported subjects could not be read: ${failure.message}`
}

const readText = async (path: string): Promise<string | undefined> => {
  try {
    return await Deno.readTextFile(path)
  } catch {
    return undefined
  }
}

/** The JSON of a schema file. `undefined` for a file that is not JSON, which is then written again. */
const parseSchema = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isSame = (first: unknown, second: unknown): boolean =>
  JSON.stringify(first) === JSON.stringify(second)

/**
 * Makes the schema of the project's config from its bundle and its API
 * document, and writes it when it is not the one on disk.
 *
 * It never throws: a schema that cannot be made must not stop the command
 * that called it. The run decides what is valid, not this file.
 */
export const syncConfigSchema = async ({
  projectPath,
  bundlePath,
  schemaContents,
  fileType,
  clientSettings,
  check = false,
  describeFn = describeWithWorker
}: SyncConfigSchemaArgs): Promise<ConfigSchemaSync> => {
  try {
    // Only the parse settings decide what the document holds. The schema
    // must not depend on the enrichments, `include` or `skip` it describes.
    const described = await describeFn({
      schemaContents,
      fileType,
      clientSettings: { parse: clientSettings?.parse, system: clientSettings?.system },
      bundlePath
    })

    const { configSchema, descriptors, subjects, parseIssues } = described

    if (configSchema === undefined) {
      return { type: 'unavailable', reason: OLD_CORE_REASON }
    }

    // The pass fails open: when the document cannot be parsed, or an
    // `isSupported` throws, it gives no subjects at all. A schema made from
    // that would refuse every subject key of the config, so the file stays.
    if (descriptors.length > 0 && Object.keys(subjects).length === 0) {
      return { type: 'unavailable', reason: toNoSubjectsReason(parseIssues) }
    }

    const schema = withCliKeys(configSchema)
    const path = toConfigSchemaPath(projectPath)
    const previous = await readText(path)

    // The parsed JSON, not the text: the file is committed, and a formatter
    // or a checkout with other line ends changes its text and not its content.
    if (previous !== undefined && isSame(parseSchema(previous), schema)) {
      return { type: 'current', path }
    }

    if (check) {
      return { type: 'stale', path }
    }

    await Deno.mkdir(dirname(path), { recursive: true })
    await Deno.writeTextFile(path, `${JSON.stringify(schema, null, 2)}\n`)

    return { type: previous === undefined ? 'created' : 'updated', path }
  } catch (error) {
    return { type: 'unavailable', reason: error instanceof Error ? error.message : String(error) }
  }
}

type SyncRunConfigSchemaArgs = Omit<SyncConfigSchemaArgs, 'bundlePath'> & {
  /** `undefined` for a run on a deployed stack, which has no local bundle to describe. */
  bundlePath: string | undefined
  /** Whether the document of the run is the one that the config names. */
  isConfigDocument: boolean
}

/**
 * The step of a `generate` run: the schema, and `$schema` in the config when
 * the schema file is new. `undefined` for a run that leaves the schema as it
 * is, because its document is not the config's or it has no local bundle.
 */
export const syncRunConfigSchema = async ({
  bundlePath,
  isConfigDocument,
  ...args
}: SyncRunConfigSchemaArgs): Promise<ConfigSchemaSync | undefined> => {
  if (bundlePath === undefined || !isConfigDocument) return undefined

  const sync = await syncConfigSchema({ ...args, bundlePath })

  if (sync.type === 'created') {
    await ensureConfigSchemaRef(args.projectPath)
  }

  return sync
}

type SyncProjectConfigSchemaArgs = {
  project: Project
  /** URL of the `bundle.js` that the command has just built. */
  bundlePath: string
  /** Makes the schema. Tests pass their own. */
  syncFn?: typeof syncConfigSchema
}

const toErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * The step of a command that changes the stack (`install`, `clone`,
 * `create`): the schema, and `$schema` in the config when the schema file is
 * new. The consumer then has the settings of the new generator in the editor
 * before the next `generate`.
 *
 * `undefined` when the config names no `source`: the schema needs the API
 * document, and the first `generate` with a document makes it. The step
 * never throws, because the command has done its own work by then.
 */
export const syncProjectConfigSchema = async ({
  project,
  bundlePath,
  syncFn = syncConfigSchema
}: SyncProjectConfigSchemaArgs): Promise<ConfigSchemaSync | undefined> => {
  const source = project.clientJson.contents?.source

  if (typeof source !== 'string' || source.length === 0) return undefined

  try {
    const schema = await readDescribeSchema({ project, schemaSourceString: undefined })
    const projectPath = project.toPath()

    const sync = await syncFn({
      projectPath,
      bundlePath,
      schemaContents: schema.contents,
      fileType: schema.fileType,
      clientSettings: project.clientJson.contents?.settings
    })

    if (sync.type === 'created') {
      await ensureConfigSchemaRef(projectPath)
    }

    return sync
  } catch (error) {
    return {
      type: 'unavailable',
      reason: `the API document could not be read: ${toErrorMessage(error)}`
    }
  }
}

type SyncAfterScaffoldArgs = {
  project: Project
  /** Builds a bundle that the step deletes after it. Tests pass their own. */
  buildBundleFn?: typeof createReadOnlyBundle
  syncFn?: typeof syncConfigSchema
}

/**
 * `syncProjectConfigSchema` for a command that builds no bundle of its own
 * (`create`). The build is only for the schema, so a stack that does not
 * build yet is a reason, not a failure of the command.
 */
export const syncConfigSchemaAfterScaffold = async ({
  project,
  buildBundleFn = createReadOnlyBundle,
  syncFn
}: SyncAfterScaffoldArgs): Promise<ConfigSchemaSync | undefined> => {
  const source = project.clientJson.contents?.source

  if (typeof source !== 'string' || source.length === 0) return undefined

  try {
    const bundle = await buildBundleFn({ projectName: project.name, projectPath: project.toPath() })

    return await syncProjectConfigSchema({
      project,
      bundlePath: bundle.bundlePath,
      syncFn
    }).finally(() => bundle[Symbol.asyncDispose]())
  } catch (error) {
    return {
      type: 'unavailable',
      reason: `the stack does not build yet: ${toErrorMessage(error)}`
    }
  }
}

/**
 * Puts `$schema` first in the project's config file, when the config has no
 * `$schema` yet. A config that names another schema (a hosted one) keeps it.
 * Returns whether the file was written.
 *
 * It edits the JSON of the file, as `--save` does. The parsed config has
 * no `overlays`, and reads some values in another form.
 */
export const ensureConfigSchemaRef = async (projectPath: string): Promise<boolean> => {
  const { path } = toConfigLocation(projectPath)
  const text = await readText(path)

  if (text === undefined) return false

  try {
    const config: unknown = JSON.parse(text)

    if (!v.is(skmtcClientConfig, config) || config.$schema !== undefined) return false

    const indent = text.match(/\n([ \t]+)\S/)?.[1] ?? 2
    const newline = text.endsWith('\n') ? '\n' : ''

    await Deno.writeTextFile(
      path,
      `${JSON.stringify({ $schema: CONFIG_SCHEMA_REF, ...config }, null, indent)}${newline}`
    )

    return true
  } catch {
    return false
  }
}

/** `toConfigSchemaLine` as a list, for a command that may have no schema step: empty when there is nothing to say. */
export const toConfigSchemaLines = (sync: ConfigSchemaSync | undefined): string[] => {
  if (sync === undefined) return []

  const line = toConfigSchemaLine(sync)

  return line === undefined ? [] : [line]
}

/** The one line that a command prints about the schema, or `undefined` when there is nothing to say. */
export const toConfigSchemaLine = (sync: ConfigSchemaSync): string | undefined => {
  switch (sync.type) {
    case 'created':
      return `Config schema written: ${sync.path}`
    case 'updated':
      return `Config schema updated: ${sync.path}`
    case 'current':
      return undefined
    case 'stale':
      return `Config schema is out of date: ${sync.path}`
    case 'unavailable':
      return `Config schema not updated: ${sync.reason}`
    default: {
      const _exhaustive: never = sync
      throw new Error(`Unhandled config schema result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
