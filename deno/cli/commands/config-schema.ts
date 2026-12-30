import { printJsonResult } from '@/lib/project-config.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { Manager } from '@/lib/manager.ts'
import { failWithRecipe, resolveOutputFormat } from '@/lib/strict-mode.ts'
import { readDescribeSchema } from '@/lib/describe-headless.ts'
import { createReadOnlyBundle, type ReadOnlyBundle } from '@/lib/create-bundle.ts'
import {
  CONFIG_SCHEMA_REF,
  ensureConfigSchemaRef,
  syncConfigSchema,
  toConfigSchemaLine,
  type ConfigSchemaSync
} from '@/lib/config-schema.ts'
import type { Project } from '@/lib/project.ts'

type RenderConfigSchemaArgs = {
  projectName: string | undefined
  schemaSourceString?: string | undefined
  checkFlag?: boolean
  jsonFlag?: boolean
  // Optional dependencies for testing.
  skmtcRoot?: SkmtcRoot
  buildBundleFn?: (project: Project) => Promise<ReadOnlyBundle>
  syncFn?: typeof syncConfigSchema
}

/** The result of the command, for `--json`. */
export type ConfigSchemaResult = ConfigSchemaSync & {
  projectName: string
}

const failWithProjectRecipe = () =>
  failWithRecipe({
    command: 'config-schema',
    arg: '<project>',
    usage: 'skmtc config-schema <project>',
    example: 'skmtc config-schema my-api',
    discover: 'ls .skmtc/  (list existing projects)'
  })

/** Exit 1 when the schema could not be made, or `--check` found it out of date. */
const toExitCode = (sync: ConfigSchemaSync): number =>
  sync.type === 'unavailable' || sync.type === 'stale' ? 1 : 0

type PrintConfigSchemaResultOptions = {
  format: 'text' | 'json'
}

export const printConfigSchemaResult = (
  result: ConfigSchemaResult,
  { format }: PrintConfigSchemaResultOptions
): void => {
  switch (format) {
    case 'json': {
      printJsonResult(result)
      return
    }
    case 'text': {
      // `generate` says nothing about a schema that is up to date. This
      // command was run to know, so it says so.
      if (result.type === 'current') {
        console.log(`Config schema is up to date: ${result.path}`)
        return
      }

      console.log(toConfigSchemaLine(result))
      return
    }
    default: {
      const _exhaustive: never = format
      throw new Error(`Unhandled output format: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/**
 * `config-schema` writes the JSON Schema of a project's config:
 * `.settings/config.schema.json`, beside `skmtc.config.json`. The schema is
 * made from the project's bundle and its API document (see
 * `lib/config-schema.ts`), so an editor can complete and check the
 * enrichments of each generator.
 *
 * `generate` does the same step before each run. This command is for the
 * time between runs: after a change to a generator or to the API document,
 * and in CI with `--check`, which writes nothing and exits 1 when the file is
 * out of date.
 *
 * Like `describe` it has no Ink variant, and it builds the bundle outside
 * the project (see `createReadOnlyBundle`).
 */
export const renderConfigSchema = async ({
  projectName,
  schemaSourceString,
  checkFlag = false,
  jsonFlag,
  skmtcRoot: providedSkmtcRoot,
  buildBundleFn = project =>
    createReadOnlyBundle({ projectName: project.name, projectPath: project.toPath() }),
  syncFn = syncConfigSchema
}: RenderConfigSchemaArgs) => {
  if (projectName === undefined) {
    return failWithProjectRecipe()
  }

  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))

  const project = skmtcRoot.lookupProject(projectName)

  if (project === undefined) {
    return failWithProjectRecipe()
  }

  const source = schemaSourceString ?? project.clientJson.contents?.source

  if (typeof source !== 'string' || source.length === 0) {
    return failWithRecipe({
      command: 'config-schema',
      arg: '[schema]',
      usage: 'skmtc config-schema <project> [schema]',
      example: 'skmtc config-schema my-api ./openapi.json',
      discover: 'set skmtc.config.json#source, or pass the schema path/URL as the second arg'
    })
  }

  // A failure before the schema step is the same result as one in it:
  // `unavailable`, with a reason. With `--json` it is an object on stdout
  // too, because a script reads stdout before it reads the exit code.
  const failEarly = async (reason: string) => {
    console.error(`Error: ${reason}`)

    if (jsonFlag) {
      printConfigSchemaResult({ projectName, type: 'unavailable', reason }, { format: 'json' })
    }

    await skmtcRoot.manager.cleanup()

    return Deno.exit(1)
  }

  const schema = await readDescribeSchema({ project, schemaSourceString }).catch(error => {
    const message = error instanceof Error ? error.message : String(error)

    return failEarly(`could not read the schema for "${projectName}": ${message}`)
  })

  const bundle = await buildBundleFn(project).catch(error => {
    const message = error instanceof Error ? error.message : String(error)

    return failEarly(`could not build the bundle for "${projectName}": ${message}`)
  })

  const projectPath = project.toPath()

  const sync = await syncFn({
    projectPath,
    bundlePath: bundle.bundlePath,
    schemaContents: schema.contents,
    fileType: schema.fileType,
    clientSettings: project.clientJson.contents?.settings,
    check: checkFlag
  }).finally(() => bundle[Symbol.asyncDispose]())

  // The config points at the schema from the first time there is one. The
  // file is edited as JSON, so `ClientJson` must learn of the key too, or its
  // write at cleanup could put the old file back.
  if (sync.type === 'created' && (await ensureConfigSchemaRef(projectPath))) {
    project.clientJson.schemaRef = CONFIG_SCHEMA_REF
  }

  printConfigSchemaResult(
    { projectName, ...sync },
    { format: resolveOutputFormat({ jsonFlag }) }
  )

  await skmtcRoot.manager.cleanup()

  Deno.exit(toExitCode(sync))
}
