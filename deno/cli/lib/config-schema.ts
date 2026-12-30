import { toConfigJsonSchema } from '@skmtc/core/ConfigJsonSchema'
import { isJsonSchemaNode, type JsonSchemaNode } from '@skmtc/core/EnrichmentJsonSchemas'
import type { ClientSettings } from '@skmtc/core/Settings'
import type { ParseIssue } from '@skmtc/core/ParseIssue'
import { dirname } from '@std/path/dirname'
import { join } from '@std/path/join'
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
 * from one machine to the next. The step compares the text instead.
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

/** Core 0.85.1 is the first whose `DESCRIBE` pass gives the enrichments as JSON Schemas. */
const OLD_CORE_REASON =
  "the project's @skmtc/core is before 0.85.1, which cannot describe enrichments as JSON Schema"

/**
 * The CLI keeps `overlays` in the config file itself (see
 * `config-overlays.ts`), so the settings schema of core does not have it.
 */
const withCliKeys = (schema: JsonSchemaNode): JsonSchemaNode => ({
  ...schema,
  properties: {
    ...(isJsonSchemaNode(schema.properties) ? schema.properties : {}),
    overlays: { type: 'array', items: { type: 'string' } }
  }
})

/**
 * This step asks each generator which subjects it supports, and it does not
 * send the enrichments of the config. A generator whose `isSupported` reads
 * its enrichments can then throw, although the config is right and a run
 * works. So the reason names the step and the generator's part, and does not
 * tell the user to change the config.
 */
const NO_SUBJECTS_REASON =
  'this step could not ask the generators which subjects they support. ' +
  'It runs each `isSupported` without the enrichments of the config, ' +
  'so an `isSupported` that reads enrichments fails here: that is a fault of the generator, not of the config'

/**
 * The instruction that the engine adds when enrichments do not match (see
 * `parseEnrichmentValue` in core). It is right for a run, and wrong here:
 * this step did not send the enrichments, so the config can be right.
 */
const FIX_CONFIG_INSTRUCTION = /\. Fix them in skmtc\.config\.json[^:\n]*:/

/**
 * Why the pass gave no subjects, with the failure that it reports, when it
 * reports one. The failure keeps the generator and the setting it could not
 * read, and loses the instruction to change the config.
 */
const toNoSubjectsReason = (parseIssues: ParseIssue[]): string => {
  const failure = parseIssues.find(issue => issue.type === 'RUN_FAILED')

  if (failure === undefined) return NO_SUBJECTS_REASON

  return `${NO_SUBJECTS_REASON}. The failure: ${failure.message.replace(FIX_CONFIG_INSTRUCTION, ':')}`
}

export const toConfigSchemaText = (schema: JsonSchemaNode): string =>
  `${JSON.stringify(schema, null, 2)}\n`

const readText = async (path: string): Promise<string | undefined> => {
  try {
    return await Deno.readTextFile(path)
  } catch {
    return undefined
  }
}

const parseSchema = (text: string): JsonSchemaNode => {
  try {
    const parsed: unknown = JSON.parse(text)

    return isJsonSchemaNode(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const enrichmentsOf = (schema: JsonSchemaNode): unknown => {
  const settings = isJsonSchemaNode(schema.properties) ? schema.properties.settings : undefined
  const properties = isJsonSchemaNode(settings) ? settings.properties : undefined

  return isJsonSchemaNode(properties) ? properties.enrichments : undefined
}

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
export const toConfigSchemaCauses = (
  previous: JsonSchemaNode,
  next: JsonSchemaNode
): ConfigSchemaCause[] => {
  const checks: CauseCheck[] = [
    { cause: 'stack', changed: !isSame(previous.definitions, next.definitions) },
    { cause: 'api', changed: !isSame(enrichmentsOf(previous), enrichmentsOf(next)) }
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
      bundlePath,
      // The result of this step says what failed. The engine's own error
      // line would tell the user to fix a config that can be right.
      quiet: true
    })

    const { enrichmentSchemas, subjects, parseIssues } = described

    if (enrichmentSchemas === undefined) {
      return { type: 'unavailable', reason: OLD_CORE_REASON }
    }

    // The pass fails open: when the document cannot be parsed, or an
    // `isSupported` throws, it gives no subjects at all. A schema made from
    // that would refuse every subject key of the config, so the file stays.
    if (enrichmentSchemas.length > 0 && Object.keys(subjects).length === 0) {
      return { type: 'unavailable', reason: toNoSubjectsReason(parseIssues) }
    }

    const schema = withCliKeys(toConfigJsonSchema({ enrichmentSchemas, subjects }))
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `syncConfigSchema`, and `$schema` in the config when the schema file is new. */
export const syncConfigSchemaAndRef = async (args: SyncConfigSchemaArgs): Promise<ConfigSchemaSync> => {
  const sync = await syncConfigSchema(args)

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
 * It edits the JSON of the file, as `--save` does: the settings schema of
 * core does not know the key and would drop it.
 */
export const ensureConfigSchemaRef = async (projectPath: string): Promise<boolean> => {
  const { path } = toConfigLocation(projectPath)
  const text = await readText(path)

  if (text === undefined) return false

  try {
    const config: unknown = JSON.parse(text)

    if (!isRecord(config) || '$schema' in config) return false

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
