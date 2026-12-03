import * as v from 'valibot'
import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import {
  convertDocument,
  ConvertError,
  ExactNumber,
  OPENAPI_VERSIONS,
  parseExactJson,
  toOpenApiVersion
} from '@/lib/convert-headless.ts'
import type { ConvertNote, OpenApiVersion } from '@/lib/convert-headless.ts'
import { SchemaFile, toSchemaSource } from '@/lib/schema-file.ts'
import { failWithInvalidArg, failWithRecipe } from '@/lib/strict-mode.ts'

const USAGE = 'skmtc convert [document] --to <version>'
const EXAMPLE = 'skmtc convert swagger.yaml --to 3.1'

const CONVERT_FORMATS = ['yaml', 'json'] as const

type ConvertFormat = (typeof CONVERT_FORMATS)[number]

export type RenderConvertArgs = {
  /** The OpenAPI document: a path or a URL. */
  document?: string
  /** `--to`: the version to convert to. */
  to?: string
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

const isConvertFormat = (format: string): format is ConvertFormat =>
  CONVERT_FORMATS.some(candidate => candidate === format)

const invalid = (message: string): never =>
  failWithInvalidArg({ message, usage: USAGE, example: EXAMPLE })

/** All of `text`: one `Deno.stdout.write` can stop before the end. */
const writeStdout = async (text: string): Promise<void> => {
  const writer = Deno.stdout.writable.getWriter()

  await writer.write(new TextEncoder().encode(text))

  writer.releaseLock()
}

const configSource = v.object({ source: v.optional(v.string()) })

/**
 * The schema source that a project stores, with a relative path made
 * absolute. `undefined` when the config has none.
 *
 * It reads the config file of that one project, and not the workspace:
 * `SkmtcRoot.open` reads the config of every project and prints a line for
 * each deprecated name it finds, which `--quiet` and `--json` must not have.
 */
const toProjectDocument = async (projectName: string): Promise<string | undefined> => {
  // Only `--project` needs these, so only it loads this code.
  const { isProjectName, toProjectPath } = await import('@/lib/to-project-path.ts')
  const { toAbsoluteRootPath } = await import('@/lib/to-root-path.ts')
  const { toConfigLocation } = await import('@/lib/project-config.ts')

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
      usage: 'skmtc convert --project <project> --to <version>',
      example: 'skmtc convert --project my-api --to 3.1',
      discover: 'ls .skmtc/  (list existing projects)'
    })
  }

  const parsed = v.safeParse(configSource, config)
  const source = parsed.success ? parsed.output.source?.trim() : undefined

  if (source === undefined || source === '') {
    return undefined
  }

  // A stored relative path is read from the folder that holds `.skmtc/`.
  const isLocalPath = !/^https?:\/\//.test(source) && !isAbsolute(source)

  return isLocalPath ? join(toAbsoluteRootPath(), source) : source
}

/**
 * `skmtc convert` takes an OpenAPI document from one version of OpenAPI to
 * another (2.0, 3.0, 3.1 and 3.2, up and down) and prints the result. Like
 * `overlay` it has no Ink variant.
 *
 * - The document can be the first argument, a URL, or the schema source of
 *   `--project`. The overlays of a project config are not applied.
 * - The output has the format of the text of the document: JSON for text
 *   that starts with `{`, and YAML for other text. `--format` sets it.
 * - Notes for the reader go to stderr, so stdout holds only the document.
 *
 * Exit codes: 0, 1 with `--strict` when the conversion lost something, and
 * 2 for every other failure.
 */
export const renderConvert = async (args: RenderConvertArgs): Promise<void> => {
  const code = await runConvert(args).catch(error => {
    // Exit 2, never 1: exit 1 means that the command ran and, with
    // `--strict`, the conversion lost something. So nothing here may reach
    // mod.ts, which exits 1 for an error: not a file of `--output` that
    // cannot be written, and not a closed stdout.
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)

    return 2
  })

  // One exit, outside the catch: a test that stubs `Deno.exit` gets the code.
  Deno.exit(code)
}

/** The exit code of the conversion: 0, or 1 when `--strict` finds a warning. */
const runConvert = async ({
  document,
  to,
  projectName,
  format,
  output,
  strict = false,
  jsonFlag = false,
  quiet = false,
  write = writeStdout
}: RenderConvertArgs): Promise<number> => {
  if (to === undefined) {
    return failWithRecipe({
      command: 'convert',
      arg: '--to <version>',
      usage: USAGE,
      example: EXAMPLE,
      discover: `one of ${OPENAPI_VERSIONS.join(', ')}`
    })
  }

  const target = toOpenApiVersion(to)

  if (target === undefined) {
    return invalid(`--to must be one of ${OPENAPI_VERSIONS.join(', ')}`)
  }

  if (format !== undefined && !isConvertFormat(format)) {
    return invalid(`--format must be one of ${CONVERT_FORMATS.join(', ')}`)
  }

  if (jsonFlag && (format !== undefined || output !== undefined)) {
    return invalid(
      '--json cannot be used with --format or --output. For the document as JSON, use --format json'
    )
  }

  if (document !== undefined && projectName !== undefined) {
    return invalid('give the document once: as the first argument or with --project')
  }

  const documentSource =
    document ?? (projectName === undefined ? undefined : await toProjectDocument(projectName))

  if (documentSource === undefined) {
    return projectName === undefined
      ? failWithRecipe({
          command: 'convert',
          arg: '[document]',
          usage: USAGE,
          example: EXAMPLE,
          discover: 'skmtc convert -h  (a path, a URL, or --project <project>)'
        })
      : failWithInvalidArg({
          message: `project "${projectName}" stores no schema source`,
          usage: USAGE,
          example: `skmtc generate ${projectName} openapi.yaml --save`,
          discover: 'skmtc guide pin-source'
        })
  }

  const schema = await SchemaFile.getFromSource(toSchemaSource(documentSource)).catch(error => {
    throw new ConvertError(error instanceof Error ? error.message : String(error))
  })

  // The text sets the format, not the extension: a `.yaml` file can hold
  // JSON, and the module reads text that starts with `{` as JSON.
  const outputFormat = jsonFlag ? 'json' : (format ?? toTextFormat(schema.contents))

  const converted = await convertDocument({ document: schema.contents, to: target, indent: 2 })

  // A warning is for something that the target version cannot say.
  const failed = strict && converted.notes.some(({ level }) => level === 'warning')

  if (!quiet) {
    converted.notes.forEach(({ level, pointer, message }) =>
      console.error(`${level === 'warning' ? 'Warning' : 'Note'}: ${pointer}: ${message}`)
    )
  }

  if (jsonFlag) {
    // Not `printJsonResult`: this command reads no config through the code
    // that reports deprecated names, so there is nothing to add.
    await write(
      toJsonResult({
        from: converted.from,
        to: converted.to,
        notes: converted.notes,
        // With `--strict`, a document that lost something is not a result.
        document: failed ? null : converted.json
      })
    )

    return failed ? 1 : 0
  }

  // With `--strict`, a document that lost something is not a result.
  if (failed) {
    return 1
  }

  // A document that has the version already is written as it was read,
  // with its comments, its layout and each number as it was written, when
  // the output has the format of its text.
  const unchanged = converted.from === converted.to && outputFormat === toTextFormat(schema.contents)

  const text = unchanged
    ? schema.contents
    : outputFormat === 'json'
      ? `${converted.json}\n`
      : await toYaml(converted.typed ?? parseExactJson(converted.json))

  if (output === undefined) {
    await write(text)
  } else {
    await Deno.writeTextFile(output, text)
  }

  return 0
}

/** The format of a document's text: the module reads text that starts with `{` as JSON. */
const toTextFormat = (contents: string): ConvertFormat => (contents.trimStart().startsWith('{') ? 'json' : 'yaml')

type JsonResult = {
  from: OpenApiVersion
  to: OpenApiVersion
  notes: ConvertNote[]
  /** The converted document as the JSON text of the module, or `null`. */
  document: string | null
}

/**
 * The `--json` result, with `document` put in as the text that the module
 * wrote. `JSON.parse` and `JSON.stringify` would change a number that a
 * double cannot hold, such as `9223372036854775807`, and `1.0`.
 */
const toJsonResult = ({ from, to, notes, document }: JsonResult): string => {
  const head = JSON.stringify({ from, to, notes }, null, 2).slice(0, -'\n}'.length)
  // A JSON string has no line break in it, so each line break is a new line
  // of the document, one level in.
  const value = document === null ? 'null' : document.replaceAll('\n', '\n  ')

  return `${head},\n  "document": ${value}\n}\n`
}

/**
 * The document as YAML, with each `ExactNumber` as its text. The YAML
 * writer takes only JS numbers, so an `ExactNumber` goes in as a name that
 * no text of the document has, and its text then takes the place of that
 * name. Only this output loads the YAML code.
 */
const toYaml = async (document: unknown): Promise<string> => {
  const { stringify } = await import('@std/yaml/stringify')

  const prefix = `skmtc-exact-number-${crypto.randomUUID()}-`
  const texts: string[] = []

  const withNames = (value: unknown): unknown => {
    if (value instanceof ExactNumber) {
      texts.push(value.text)

      return `${prefix}${texts.length - 1}`
    }

    // The YAML writer writes a large number such as 1e21 as `1e+21`, with no
    // dot, which a YAML 1.1 reader loads as a string.
    if (typeof value === 'number' && Number.isFinite(value) && String(value).includes('e')) {
      texts.push(String(value))

      return `${prefix}${texts.length - 1}`
    }

    if (Array.isArray(value)) {
      return value.map(withNames)
    }

    if (typeof value === 'object' && value !== null && !(value instanceof Date)) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withNames(item)]))
    }

    return value
  }

  const yaml = stringify(withNames(document))

  return texts.length === 0
    ? yaml
    : yaml.replaceAll(new RegExp(`${prefix}(\\d+)`, 'g'), (_name, index: string) =>
        toYamlNumber(texts[Number(index)] ?? '')
      )
}

/** JSON number text, in its parts: sign and digits, fraction digits, exponent. */
const JSON_NUMBER_PARTS = /^(-?\d+)(?:\.(\d+))?(?:[eE]([-+]?)(\d+))?$/

/**
 * JSON number text in a form that YAML 1.1 and YAML 1.2 readers both load
 * as a number, with the same digits. YAML 1.1 reads a float only with a dot,
 * and an exponent only with a sign: `1E5` becomes `1.0E+5`. An integer and a
 * decimal stay as they are.
 */
export const toYamlNumber = (text: string): string => {
  const parts = JSON_NUMBER_PARTS.exec(text)

  if (parts === null) {
    return text
  }

  const [, whole = '', fraction, sign, exponent] = parts

  if (exponent === undefined) {
    return text
  }

  const letter = text.includes('E') ? 'E' : 'e'

  return `${whole}.${fraction ?? '0'}${letter}${sign === '' || sign === undefined ? '+' : sign}${exponent}`
}
