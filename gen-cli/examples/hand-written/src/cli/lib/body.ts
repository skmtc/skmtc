/**
 * Builds the body of a request from `--body` and the field options
 * (spec R16 to R20), and keeps a copy with sensitive values masked for
 * `--dry-run`.
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/body-parser.ts` and
 * `input-validation.ts`. Copyright (c) 2020 Cloudflare, Inc. Licensed under
 * MIT or Apache-2.0. As in cf, `@path` reads a file, the way `curl -d @file`
 * does. Here `-` also reads stdin.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import process from 'node:process'
import { UsageError } from './exit.ts'
import type { CheckSchema } from './values.ts'
import { type CheckIssue, toClosestIssues, toGroupProblem, toMissingOption, toProblem } from './problems.ts'
import { askForValue, type CliPrompt, readPipedValue } from './prompt.ts'
import { isNonInteractiveOrCI } from './interactive.ts'

/** How the CLI builds a body of one media type (spec R19). */
export type CliBodyKind = 'json' | 'form' | 'multipart' | 'raw'

/** One media type the operation takes. */
export type CliBodyMedia = {
  mediaType: string
  kind: CliBodyKind
}

/**
 * One property of the body that the command line gives: a field option, or a
 * body positional. A generated action writes one with `bodyOption` or `bodyFile`,
 * at the property's place in the body (spec R17).
 */
export type BodyField = {
  kind: 'field'
  /** The option's long name, for questions and messages: `location-lat`. */
  cli: string
  /** What the command line gave, or `undefined`. */
  value: unknown
  /** Whether the value is the path of a file to send (`format: binary`). */
  file: boolean
  /** Whether the value prints as `***`. */
  sensitive: boolean
  /** Whether the API requires the value, its object and each object above it included. */
  required: boolean
  /** How to ask for it when it is required and missing, as cf does. `undefined` when cf would not ask. */
  prompt: CliPrompt | undefined
  /** For an option of a union member: the wire names of the options that member requires as well (cf's `implies`). */
  implies: string[]
}

/** An object in the body whose properties have field options: `location`, for `--location-lat`. */
export type BodyGroup = {
  kind: 'group'
  /** The words of the object's options, for cf's message when one is missing: `location`. */
  name: string
  fields: BodyFields
}

/** The field options of a body, in the body's own shape: each property is a field, or an object of them. */
export type BodyFields = {
  [property: string]: BodyField | BodyGroup
}

/** A field option, or a body positional, with the value the command line gave it. */
export const bodyOption = (cli: string, value: unknown): BodyField => ({
  kind: 'field',
  cli,
  value,
  file: false,
  sensitive: false,
  required: false,
  prompt: undefined,
  implies: [],
})

/** A field option whose value is the path of a file: a multipart body sends the file. */
export const bodyFile = (cli: string, value: unknown): BodyField => ({ ...bodyOption(cli, value), file: true })

/** The field options of an object inside the body. `name` is the words they share: `location`. */
export const bodyGroup = (name: string, fields: BodyFields): BodyGroup => ({ kind: 'group', name, fields })

/** The same field, with a value that prints as `***`. */
export const sensitiveField = (field: BodyField): BodyField => ({ ...field, sensitive: true })

/** The same field, which the API requires. */
export const requiredField = (field: BodyField): BodyField => ({ ...field, required: true })

/** The same field, with how to ask for it when it is missing. */
export const askedField = (field: BodyField, prompt: CliPrompt): BodyField => ({ ...field, prompt })

/** The same field, which needs the fields with these wire names as well (cf's `implies`). */
export const implyingField = (field: BodyField, implies: string[]): BodyField => ({ ...field, implies })

/** Asks for text, with the option's description as the question. */
export const askText = (question: string): CliPrompt => ({ kind: 'text', question })

/** Asks for text that the terminal does not show. */
export const askSecret = (question: string): CliPrompt => ({ kind: 'secret', question })

/** Asks for one of a list. */
export const askEnum = (question: string, choices: string[]): CliPrompt => ({ kind: 'enum', question, choices })

/**
 * One field with where it is in the body: its path (`['location', 'lat']`),
 * its wire name (`location.lat`), and the words of the object it is in.
 */
type CliBodyField = BodyField & {
  wire: string
  path: string[]
  /** For an option inside a nested object, the words of that object's options: `location` for `--location-lat`. */
  group: string | undefined
}

/** The body of a request, as `buildBody` reads it: its media types, and its fields as one list. */
type CliBody = {
  /** In declared order. */
  mediaTypes: CliBodyMedia[]
  defaultMediaType: string
  required: boolean
  fields: CliBodyField[]
  /** The wire names of the fields whose value is a file path. */
  files: string[]
  /** The part that `--body` is, when a raw body can also be sent as a multipart form (spec R19a). `undefined` when it cannot. */
  payload: string | undefined
}

/** Every field of `fields`, each with its path in the body. */
const toFieldList = (fields: BodyFields, path: string[] = [], name?: string): CliBodyField[] =>
  Object.entries(fields).flatMap(([property, field]) =>
    field.kind === 'group'
      ? toFieldList(field.fields, [...path, property], field.name)
      : [{ ...field, path: [...path, property], wire: [...path, property].join('.'), group: name }]
  )

/** A body ready to send, and the same body as `--dry-run` prints it. */
export type BuiltBody = {
  init: BodyInit
  /** `undefined` for multipart: `fetch` writes the boundary itself. */
  contentType: string | undefined
  printable: unknown
}

/** Arguments for {@link buildBody}. */
type BuildBodyArgs = {
  /** The media types the operation takes, in declared order. */
  mediaTypes: CliBodyMedia[]
  /** The media type sent when `--content-type` is not given. */
  defaultMediaType: string
  /** Whether the operation requires a body. */
  required: boolean
  /** `--body`, when it was given. */
  source: string | undefined
  /** `--content-type`, when it was given. A command whose body has one media type has no such option, and leaves this out. */
  contentType?: string
  /** The field options and the body positionals, with their values, in the body's own shape. */
  fields: BodyFields
  /** The part that `--body` is, when a raw body can also be sent as a multipart form (spec R19a). */
  payload?: string
  /** The gen-zod body schema (spec R36), when the command has one. */
  schema: CheckSchema | undefined
  /** `--dry-run`: as in cf, it asks for nothing. */
  dryRun: boolean
}

/** The bytes of `--body`: stdin for `-`, a file for `@path`, else the text itself. */
const readSource = async (source: string): Promise<Uint8Array<ArrayBuffer>> => {
  if (source === '-') {
    const chunks: Uint8Array[] = []

    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk))
    }

    return new Uint8Array(chunks.flatMap((chunk) => [...chunk]))
  }

  if (source.startsWith('@')) {
    const path = source.slice(1)

    if (path === '') {
      throw new UsageError(`--body: '@' must be followed by a file path.`)
    }

    try {
      return new Uint8Array(readFileSync(path))
    } catch (error) {
      throw new UsageError(`Cannot read '${path}': ${error instanceof Error ? error.message : `${error}`}`)
    }
  }

  return new TextEncoder().encode(source)
}

/** `--body` as JSON, the way cf's `parseBody` reads it. */
const parseJson = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new UsageError(`--body is not valid JSON: ${error instanceof Error ? error.message : `${error}`}`)
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A form or multipart value as text: objects as JSON, as cf's client writes them. */
const toText = (value: unknown): string =>
  typeof value === 'object' && value !== null ? JSON.stringify(value) : `${value}`

/** Arguments for {@link toAnswers}. */
type ToAnswersArgs = {
  body: CliBody
  /** The field option values, by wire name. */
  values: Record<string, unknown>
}

/**
 * The required options cf would ask for that are missing, by wire name: asked
 * on the terminal one by one, or, with no terminal, a sensitive one read from
 * piped stdin (the first, as stdin is read once). One still missing is named
 * by the body check.
 */
const toAnswers = async ({ body, values }: ToAnswersArgs): Promise<Record<string, string>> => {
  const missing = body.fields.flatMap((field) =>
    field.prompt === undefined || values[field.wire] !== undefined ? [] : [{ field, prompt: field.prompt }]
  )

  if (isNonInteractiveOrCI()) {
    const secret = missing.find(({ prompt }) => prompt.kind === 'secret')
    const piped = secret === undefined ? '' : await readPipedValue()

    return secret === undefined || piped === '' ? {} : { [secret.field.wire]: piped }
  }

  const answers: Record<string, string> = {}

  for (const { field, prompt } of missing) {
    answers[field.wire] = await askForValue({ cli: field.cli, prompt })
  }

  return answers
}

/** One problem with the body, and the field option it is named by. */
type BodyIssue = {
  issue: CheckIssue
  /** The field whose path is the longest start of the problem's: `--location-lat`, not `--body`. */
  field: CliBodyField | undefined
  /** The rest of the problem's path below the field, joined with `.`; empty when the problem is the field's own. */
  at: string
  /** The value at the problem's path, `undefined` when it is missing. */
  value: unknown
}

const toBodyIssue = (body: CliBody, sent: unknown, issue: CheckIssue): BodyIssue => {
  const keys = issue.path.map((key) => String(key))
  const field = body.fields
    .filter((candidate) => candidate.path.every((key, index) => keys[index] === key))
    .toSorted((a, b) => b.path.length - a.path.length)[0]

  return { issue, field, at: keys.slice(field?.path.length ?? 0).join('.'), value: toValueAt(sent, keys) }
}

type ToBodyProblemsArgs = {
  body: CliBody
  /** The body as it is sent. */
  sent: unknown
  issues: CheckIssue[]
  /** The field options given. */
  given: CliBodyField[]
  /** Whether `--body` was given. */
  fromBody: boolean
}

/**
 * The body's problems, one line each, in cf's words, named by the field
 * option when there is one, else by `--body`: `--name is required (or pass
 * --body with this field set).`, `--batch at 0.sql must be a string`.
 * Without `--body`, the options a nested object requires that are missing,
 * when another of its options was given, are one line for the object, as in
 * cf's generated commands: `--location-lat is required when any
 * --location-* flag is set`. It stands where the first of them would.
 */
const toBodyProblems = ({ body, sent, issues, given, fromBody }: ToBodyProblemsArgs): string[] => {
  // A union body names the problems of the member it came closest to, not only `must match an allowed shape`.
  const located = toClosestIssues(issues).map((issue) => toBodyIssue(body, sent, issue))

  const groupOf = ({ issue, field, at, value }: BodyIssue): string | undefined => {
    const group = field?.group
    const missing = at === '' && value === undefined && issue.code === 'invalid_type'

    return !fromBody && missing && group !== undefined && given.some((option) => option.group === group)
      ? group
      : undefined
  }

  const missing = located.flatMap((item) => {
    const group = groupOf(item)

    return group === undefined || item.field === undefined ? [] : [{ group, field: item.field }]
  })

  return located.flatMap((item) => {
    const { issue, field, at, value } = item
    const group = groupOf(item)

    const isMissing = value === undefined && issue.code === 'invalid_type'
    // A required object that is missing names the options it requires, as cf does: `--magic-mtu is required (…)`.
    const required = isMissing ? toRequiredInside(body, issue.path) : []

    if (required.length > 0) {
      return required.map(({ cli, prompt }) => toMissingOption({ name: `--${cli}`, prompt, fromBody }))
    }

    if (isMissing && field !== undefined && at === '' && group === undefined) {
      return [toMissingOption({ name: `--${field.cli}`, prompt: field.prompt, fromBody })]
    }

    if (group === undefined) {
      const option = field === undefined ? '--body' : `--${field.cli}`

      return [toProblem({ name: at === '' ? option : `${option} at ${at}`, issue, value })]
    }

    const members = missing.filter((entry) => entry.group === group).map((entry) => entry.field)

    return members[0] === field ? [toGroupProblem({ names: members.map(({ cli }) => `--${cli}`), group })] : []
  })
}

type ToImplicationsArgs = {
  body: CliBody
  /** The field options given. */
  given: CliBodyField[]
  /** The body as it is sent. */
  sent: unknown
}

/**
 * For each field option given, each option its union member requires as
 * well that the body leaves out, as yargs says it in cf's generated commands
 * (`.implies`): ` value-cf -> value-enabled`. yargs writes them on one line;
 * here each has its own.
 */
const toImplications = ({ body, given, sent }: ToImplicationsArgs): string[] =>
  given.flatMap((field) =>
    (field.implies ?? []).flatMap((wire) => {
      const implied = body.fields.find((candidate) => candidate.wire === wire)

      return implied === undefined || toValueAt(sent, implied.path) !== undefined
        ? []
        : [` ${field.cli} -> ${implied.cli}`]
    })
  )

/** The required field options below `path`: the options of a missing object that the API requires. */
const toRequiredInside = (body: CliBody, path: PropertyKey[]): CliBodyField[] =>
  body.fields.filter((field) =>
    field.required === true && field.path.length > path.length &&
    path.every((key, index) => field.path[index] === String(key))
  )

/** The value at `path` inside `value`, through objects and arrays; `undefined` when there is none. */
const toValueAt = (value: unknown, path: string[]): unknown =>
  path.reduce<unknown>((inner, key) => {
    if (Array.isArray(inner)) {
      return inner[Number(key)]
    }

    return isObject(inner) ? inner[key] : undefined
  }, value)

/**
 * `value` with `item` set at `path`, each object on the way copied or made.
 * Only field options build the body, and an object with options has no
 * option of its own, so each value on the way is an object or nothing.
 */
const setPath = (value: Record<string, unknown>, path: string[], item: unknown): Record<string, unknown> => {
  const [key, ...rest] = path

  if (key === undefined) {
    return value
  }

  if (rest.length === 0) {
    return { ...value, [key]: item }
  }

  const inner = value[key]

  return { ...value, [key]: setPath(isObject(inner) ? inner : {}, rest, item) }
}

/** The body, with each sensitive property masked, nested ones too (`location.secret`). */
const mask = (value: unknown, sensitive: string[], prefix: string[] = []): unknown => {
  if (!isObject(value)) {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      const wire = [...prefix, key].join('.')

      return [key, sensitive.includes(wire) ? '***' : mask(item, sensitive, [...prefix, key])]
    }),
  )
}

/**
 * Builds the body, or returns `undefined` when there is none to send. A
 * required body with no input at all is a usage error.
 *
 * - raw: `--body` as bytes, sent as they are.
 * - json, form and multipart: `--body` as JSON, the whole body. As in cf, the
 *   field options are left out when `--body` is given (spec R16); without
 *   it, the body is built from them (R17).
 */
export const buildBody = async (
  { mediaTypes, defaultMediaType, required, source, contentType, fields, payload, schema, dryRun }: BuildBodyArgs,
): Promise<BuiltBody | undefined> => {
  const listed = toFieldList(fields)
  const body: CliBody = {
    mediaTypes,
    defaultMediaType,
    required,
    fields: listed,
    files: listed.filter((field) => field.file).map(({ wire }) => wire),
    payload,
  }
  // The field option values, by wire name (`location.lat` for a nested one).
  const values = Object.fromEntries(listed.map(({ wire, value }) => [wire, value]))
  // The wire names whose values print as `***`.
  const sensitive = listed.filter((field) => field.sensitive).map(({ wire }) => wire)
  const media = body.mediaTypes.find(({ mediaType }) => mediaType === (contentType ?? body.defaultMediaType)) ??
    body.mediaTypes[0]
  const hasOptions = body.fields.some(({ wire }) => values[wire] !== undefined)
  // An optional body that is not given is not sent: none of its options are required then.
  const building = body.required || source !== undefined || hasOptions
  const fromFields = source === undefined && media.kind !== 'raw'
  // As in cf: with no --body, the required options it can ask for are asked for first.
  const answers = building && fromFields && !dryRun ? await toAnswers({ body, values }) : {}
  const answered = { ...values, ...answers }
  // Spec R17: each given field option, where it goes in the body. As in cf, `--body` is the
  // whole body: the field options are left out when it is given ("bypasses individual flags").
  // A raw body's `--body` is one part (R19a), so the part options still count.
  const answeredFields = body.fields
    .map((field) => ({ field, value: answered[field.wire] }))
    .filter(({ value }) => value !== undefined)
  const given = source !== undefined && media.kind !== 'raw' ? [] : answeredFields
  const hasFields = given.length > 0

  if (!building) {
    return undefined
  }

  // A required body with required options goes on: the check names each missing one, as cf does.
  if (source === undefined && !hasFields && !body.fields.some((field) => field.required)) {
    throw new UsageError('The body is required. Give --body, or the body options.')
  }

  if (media.kind === 'raw') {
    if (hasFields && body.payload === undefined) {
      throw new UsageError(`A ${media.mediaType} body takes --body only, not the body options.`)
    }

    if (source === undefined || (source !== '-' && !source.startsWith('@'))) {
      throw new UsageError(`A ${media.mediaType} body takes --body @file or --body -.`)
    }

    const bytes = await readSource(source)

    // Spec R19a, as cf's `kv keys put --metadata`: with a part option, the body is a multipart
    // form, and --body is its payload part.
    if (hasFields && body.payload !== undefined) {
      const { payload } = body
      const form = new FormData()

      form.append(payload, new Blob([bytes]), source === '-' ? payload : basename(source.slice(1)))

      for (const { field, value } of given) {
        form.append(field.wire, toText(value))
      }

      const printable = {
        [payload]: source === '-' ? `<${bytes.length} bytes>` : source,
        ...Object.fromEntries(given.map(({ field, value }) => [field.wire, value])),
      }

      return { init: form, contentType: undefined, printable: mask(printable, sensitive) }
    }

    return {
      init: bytes,
      contentType: media.mediaType,
      printable: media.mediaType.startsWith('text/') ? new TextDecoder().decode(bytes) : `<${bytes.length} bytes>`,
    }
  }

  // As cf: `--body` is sent as it is. Without it, the field options build the body.
  const sent = source === undefined
    ? given.reduce<Record<string, unknown>>((built, { field, value }) => setPath(built, field.path, value), {})
    : parseJson(await readSource(source))
  // As cf: an option of a union member needs the others that member requires, before the body check.
  const implications = toImplications({ body, given: given.map(({ field }) => field), sent })

  if (implications.length > 0) {
    throw new UsageError(['Implications failed:', ...implications].join('\n'))
  }

  const check = schema?.safeParse(sent)
  const issues = check === undefined || check.success ? [] : check.error.issues

  // Spec R36: the body is checked as it is sent, and each problem is named by its option.
  if (issues.length > 0) {
    throw new UsageError(
      toBodyProblems({
        body,
        sent,
        issues,
        given: given.map(({ field }) => field),
        fromBody: source !== undefined,
      }).join('\n'),
    )
  }

  return await encodeBody({ mediaType: media.mediaType, kind: media.kind, value: sent, files: body.files, sensitive })
}

/** Arguments for {@link encodeBody}. */
type EncodeBodyArgs = {
  mediaType: string
  /** Not raw: a raw body is bytes, with no value to build from. */
  kind: Exclude<CliBodyKind, 'raw'>
  /** The whole body. */
  value: unknown
  /** The properties whose value is a file path (`format: binary`): a multipart body sends the file. */
  files: string[]
  /** Property names whose values print as `***`. */
  sensitive: string[]
}

/**
 * A JSON, form or multipart body from its value, and the same body as
 * `--dry-run` prints it. A form or multipart value that is not an object is a
 * usage error.
 */
export const encodeBody = async ({ mediaType, kind, value, files, sensitive }: EncodeBodyArgs): Promise<BuiltBody> => {
  if (kind === 'json') {
    return { init: JSON.stringify(value), contentType: mediaType, printable: mask(value, sensitive) }
  }

  if (!isObject(value)) {
    throw new UsageError(`A ${mediaType} body must be a JSON object.`)
  }

  if (kind === 'form') {
    const form = new URLSearchParams()

    for (const [key, item] of Object.entries(value)) {
      for (const part of Array.isArray(item) ? item : [item]) {
        form.append(key, toText(part))
      }
    }

    return { init: form.toString(), contentType: mediaType, printable: mask(value, sensitive) }
  }

  const form = new FormData()

  for (const [key, item] of Object.entries(value)) {
    if (files.includes(key) && typeof item === 'string') {
      // A path from --body JSON can keep its `@`; the field option has already removed it.
      const path = item.replace(/^@/, '')

      form.append(key, new Blob([await readSource(`@${path}`)]), basename(path))
    } else {
      form.append(key, toText(item))
    }
  }

  // cf's dry run shows a file part as its path.
  const printable = Object.fromEntries(
    Object.entries(value).map((
      [key, item],
    ) => [key, files.includes(key) && typeof item === 'string' ? `@${item.replace(/^@/, '')}` : item]),
  )

  return { init: form, contentType: undefined, printable: mask(printable, sensitive) }
}
