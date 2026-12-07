import * as v from 'valibot'
import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import { applyOverlays, OverlayError, toOverlayNotes } from '@/lib/overlay-headless.ts'
import { SchemaFile, toSchemaSource } from '@/lib/schema-file.ts'
import { failWithInvalidArg, failWithRecipe } from '@/lib/strict-mode.ts'

const USAGE = 'skmtc overlay [document] --overlay <overlay>'
const EXAMPLE = 'skmtc overlay openapi.yaml --overlay fixes.yaml'

const OVERLAY_FORMATS = ['yaml', 'json'] as const

type OverlayFormat = (typeof OVERLAY_FORMATS)[number]

export type RenderOverlayArgs = {
  /** The OpenAPI document: a path or a URL. */
  document?: string
  /** `--openapi`: the document, under the name it has in openapi-overlays-js. */
  openapi?: string
  /** `--overlay`, once for each Overlay document. */
  overlays?: string[]
  projectName?: string
  format?: string
  output?: string
  strict?: boolean
  jsonFlag?: boolean
  quiet?: boolean
  // Optional dependencies for testing
  /** Writes the result. Stdout unless a test reads it. */
  write?: (text: string) => Promise<void>
}

const isOverlayFormat = (format: string): format is OverlayFormat =>
  OVERLAY_FORMATS.some(candidate => candidate === format)

const invalid = (message: string): never =>
  failWithInvalidArg({ message, usage: USAGE, example: EXAMPLE })

/** All of `text`: one `Deno.stdout.write` can stop before the end. */
const writeStdout = async (text: string): Promise<void> => {
  const writer = Deno.stdout.writable.getWriter()

  await writer.write(new TextEncoder().encode(text))

  writer.releaseLock()
}

type ProjectInputs = {
  /** The schema source that the project stores, with a relative path made absolute. */
  document: string | undefined
  /** The `overlays` of the project config. */
  overlays: string[]
  /** The folder that a relative path in the config starts from. */
  rootPath: string
}

const configSource = v.object({ source: v.optional(v.string()) })

/**
 * The schema source and the overlays that a project stores.
 *
 * It reads the config file of that one project, and not the workspace:
 * `SkmtcRoot.open` reads the config of every project and prints a line for
 * each deprecated name it finds, which `--quiet` and `--json` must not have.
 */
const toProjectInputs = async (projectName: string): Promise<ProjectInputs> => {
  // Only `--project` needs these, so only it loads this code.
  const { isProjectName, toProjectPath } = await import('@/lib/to-project-path.ts')
  const { toAbsoluteRootPath } = await import('@/lib/to-root-path.ts')
  const { toConfigLocation } = await import('@/lib/project-config.ts')
  const { toConfigOverlays } = await import('@/lib/config-overlays.ts')

  // Only a folder directly under the root is a project: `..` or a nested
  // path would read a config from outside the workspace.
  const path = isProjectName(projectName) ? toConfigLocation(toProjectPath(projectName)).path : undefined

  const config: unknown =
    path === undefined
      ? undefined
      : await Deno.readTextFile(path)
          .then(text => JSON.parse(text))
          .catch(() => undefined)

  if (path === undefined || config === undefined) {
    return failWithInvalidArg({
      message:
        path === undefined
          ? `there is no project "${projectName}"`
          : `there is no project "${projectName}" with a config that can be read (${path})`,
      usage: 'skmtc overlay --project <project>',
      example: 'skmtc overlay --project my-api',
      discover: 'ls .skmtc/  (list existing projects)'
    })
  }

  const rootPath = toAbsoluteRootPath()
  const parsed = v.safeParse(configSource, config)
  const source = parsed.success ? parsed.output.source?.trim() : undefined

  // A stored relative path is read from the folder that holds `.skmtc/`.
  const isLocalPath = source !== undefined && !/^https?:\/\//.test(source) && !isAbsolute(source)

  return {
    document: source === undefined || source === '' ? undefined : isLocalPath ? join(rootPath, source) : source,
    overlays: toConfigOverlays(config, path) ?? [],
    rootPath
  }
}

/**
 * `skmtc overlay` applies OpenAPI Overlay documents (1.0, 1.1, 1.2) to an OpenAPI
 * document and prints the result. It takes `--openapi` and `--overlay` as
 * openapi-overlays-js does, so a call of that tool runs with `skmtc overlay`
 * in its place. Like `lint` it has no Ink variant.
 *
 * Where it differs from openapi-overlays-js:
 * - `--overlay` can be given more than once. The overlays apply in order.
 * - The document can be the first argument, a URL, or the schema source of
 *   `--project`. With `--project` and no `--overlay`, it applies the
 *   `overlays` of the project config: the document that `generate` reads.
 * - The output is JSON for a JSON document. `--format` sets it.
 * - Notes for the reader go to stderr, so stdout holds only the document.
 *
 * Exit codes: 0, 1 with `--strict` when an overlay or an action failed, and
 * 2 for every other failure.
 */
export const renderOverlay = async (args: RenderOverlayArgs): Promise<void> => {
  const code = await runOverlay(args).catch(error => {
    // Exit 2, never 1: exit 1 means that the command ran and, with
    // `--strict`, an overlay or an action failed. So nothing here may reach
    // mod.ts, which exits 1 for an error: not a file of `--output` that
    // cannot be written, and not a closed stdout.
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)

    return 2
  })

  // One exit, outside the catch: a test that stubs `Deno.exit` gets the code.
  Deno.exit(code)
}

/** The exit code of the run: 0, or 1 when `--strict` finds a failed overlay or action. */
const runOverlay = async ({
  document,
  openapi,
  overlays = [],
  projectName,
  format,
  output,
  strict = false,
  jsonFlag = false,
  quiet = false,
  write = writeStdout
}: RenderOverlayArgs): Promise<number> => {
  if (document !== undefined && openapi !== undefined) {
    return invalid('give the document once: as the first argument or with --openapi')
  }

  if (format !== undefined && !isOverlayFormat(format)) {
    return invalid(`--format must be one of ${OVERLAY_FORMATS.join(', ')}`)
  }

  if (jsonFlag && (format !== undefined || output !== undefined)) {
    return invalid(
      '--json cannot be used with --format or --output. For the document as JSON, use --format json'
    )
  }

  const project = projectName === undefined ? undefined : await toProjectInputs(projectName)

  const documentSource = document ?? openapi ?? project?.document

  if (documentSource === undefined) {
    return projectName === undefined
      ? failWithRecipe({
          command: 'overlay',
          arg: '[document]',
          usage: USAGE,
          example: EXAMPLE,
          discover: 'skmtc overlay -h  (a path, a URL, --openapi <document>, or --project <project>)'
        })
      : failWithInvalidArg({
          message: `project "${projectName}" stores no schema source`,
          usage: USAGE,
          example: `skmtc generate ${projectName} openapi.yaml --save`,
          discover: 'skmtc guide pin-source'
        })
  }

  // The `--overlay` flags are read from the current folder. The overlays of
  // a project config are read from the Skmtc root, as `generate` reads them.
  const fromFlags = overlays.length > 0
  const sources = fromFlags ? overlays : (project?.overlays ?? [])
  const baseDir = fromFlags || project === undefined ? Deno.cwd() : project.rootPath

  if (sources.length === 0) {
    return projectName === undefined
      ? failWithRecipe({
          command: 'overlay',
          arg: '--overlay <overlay>',
          usage: USAGE,
          example: EXAMPLE,
          discover: 'skmtc guide overlays'
        })
      : failWithInvalidArg({
          message: `project "${projectName}" lists no overlays in its config`,
          usage: 'skmtc overlay --project <project> --overlay <overlay>',
          example: `skmtc overlay --project ${projectName} --overlay fixes.yaml`,
          discover: 'skmtc guide overlays'
        })
  }

  const schema = await SchemaFile.getFromSource(toSchemaSource(documentSource)).catch(error => {
    throw new OverlayError(error instanceof Error ? error.message : String(error))
  })

  const outputFormat = jsonFlag ? 'json' : (format ?? schema.fileType)

  const applied = await applyOverlays({
    document: schema.contents,
    sources,
    baseDir,
    indent: 2
  })

  const { errors, warnings } = toOverlayNotes(applied.overlays)
  const failed = strict && errors.length > 0

  if (!quiet) {
    errors.forEach(line => console.error(`Error applying overlay ${line}`))
    warnings.forEach(line => console.error(`Warning: overlay ${line}`))
  }

  if (jsonFlag) {
    // Lazily, like `--project`: this pulls in the config code.
    const { printJsonResult } = await import('@/lib/project-config.ts')

    printJsonResult({
      failed,
      overlays: applied.overlays,
      // With `--strict`, a document with a part of its overlays is not a result.
      document: failed ? null : JSON.parse(applied.json)
    })

    return failed ? 1 : 0
  }

  // With `--strict`, a document with a part of its overlays is not a result.
  if (failed) {
    return 1
  }

  const text =
    outputFormat === 'json'
      ? `${applied.json}\n`
      : await toYaml(applied.typed ?? JSON.parse(applied.json))

  if (output === undefined) {
    await write(text)
  } else {
    await Deno.writeTextFile(output, text)
  }

  return 0
}

/** The document as YAML. Only this output loads the YAML code. */
const toYaml = async (document: unknown): Promise<string> => {
  const { stringify } = await import('@std/yaml/stringify')

  return stringify(document)
}
