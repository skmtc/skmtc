import type { ConfigJsonSchema } from '@skmtc/core/ConfigJsonSchema'
import { type ClientSettings, skmtcClientConfig } from '@skmtc/core/Settings'
import type { ParseIssue } from '@skmtc/core/ParseIssue'
import { dirname } from '@std/path/dirname'
import { join } from '@std/path/join'
import * as v from 'valibot'
import { describeWithWorker } from '@/lib/describe-worker.ts'
import { toConfigLocation } from '@/lib/project-config.ts'
import type { FileType } from '@/lib/types.ts'

/**
 * The JSON Schema of a project's `skmtc.config.json`, kept beside it.
 *
 * The schema is for one stack and one API document: it names the generators
 * of the stack, the subjects that each supports, and the enrichments that
 * each takes. An editor reads it through the config's `$schema` key. No one
 * edits the file. Each command that has the bundle and the API document
 * makes it again (`syncConfigSchema`), and writes it only when it changed.
 *
 * The file holds no record of what it was made from. The only fingerprint
 * of a stack that the CLI has (`.settings/bundle-inputs.json`) includes the
 * versions of the CLI and of Deno, so in a committed file it would change
 * from one machine to the next. The step compares the content instead.
 */

export const CONFIG_SCHEMA_FILE = 'config.schema.json'

/** The value of `$schema` in a config: the file is beside it, in `.settings`. */
export const CONFIG_SCHEMA_REF = `./${CONFIG_SCHEMA_FILE}`

export const toConfigSchemaPath = (projectPath: string): string =>
  join(projectPath, '.settings', CONFIG_SCHEMA_FILE)

/** What changed between the schema on disk and the one just made. */
export type ConfigSchemaCause = 'stack' | 'api'

export type ConfigSchemaSync =
  /** The file did not exist, and was written. */
  | { type: 'created'; path: string }
  /** The file was out of date, and was written. `causes` is empty when only the CLI's part changed. */
  | { type: 'updated'; path: string; causes: ConfigSchemaCause[] }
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
 * Why the pass gave no subjects.
 *
 * This step asks each generator which subjects it supports, and it does not
 * send the enrichments of the config. A generator whose `isSupported` reads
 * its enrichments can then throw, although the config is right and a run
 * works. The message of that error tells the user to fix the config, so it is
 * not repeated: `location` names the generator.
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

export const toConfigSchemaText = (schema: ConfigJsonSchema): string =>
  `${JSON.stringify(schema, null, 2)}\n`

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

/** The two parts of a schema that say why it changed. */
const schemaParts = v.object({
  $defs: v.unknown(),
  properties: v.object({ settings: v.object({ properties: v.object({ enrichments: v.unknown() }) }) })
})

/** One possible cause of a change, and whether it happened. */
type CauseCheck = {
  cause: ConfigSchemaCause
  changed: boolean
}

const isSame = (first: unknown, second: unknown): boolean =>
  JSON.stringify(first) === JSON.stringify(second)

/**
 * Why the schema changed. The definitions are the generators' own schemas,
 * so they change with the stack. The keys of `enrichments` are the subjects,
 * so they change with the API document. A new generator changes both.
 */
export const toConfigSchemaCauses = (previous: unknown, next: unknown): ConfigSchemaCause[] => {
  const before = v.safeParse(schemaParts, previous)
  const after = v.safeParse(schemaParts, next)

  // The file is not a schema that this command wrote, so no cause is known.
  if (!before.success || !after.success) return []

  const toEnrichments = ({ properties }: v.InferOutput<typeof schemaParts>): unknown =>
    properties.settings.properties.enrichments

  const checks: CauseCheck[] = [
    { cause: 'stack', changed: !isSame(before.output.$defs, after.output.$defs) },
    { cause: 'api', changed: !isSame(toEnrichments(before.output), toEnrichments(after.output)) }
  ]

  return checks.filter(({ changed }) => changed).map(({ cause }) => cause)
}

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
    const text = toConfigSchemaText(schema)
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
    await Deno.writeTextFile(path, text)

    return previous === undefined
      ? { type: 'created', path }
      : { type: 'updated', path, causes: toConfigSchemaCauses(parseSchema(previous), schema) }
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

const causeText: Record<ConfigSchemaCause, string> = {
  stack: 'generator settings changed',
  api: 'API changed'
}

/** The one line that a command prints about the schema, or `undefined` when there is nothing to say. */
export const toConfigSchemaLine = (sync: ConfigSchemaSync): string | undefined => {
  switch (sync.type) {
    case 'created':
      return `Config schema written: ${sync.path}`
    case 'updated': {
      const causes = sync.causes.map(cause => causeText[cause]).join(' and ')

      return `Config schema updated${causes ? `: ${causes}` : ''}`
    }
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
