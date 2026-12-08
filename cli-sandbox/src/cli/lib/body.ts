/**
 * Reads the body of a request from `--body` and the field options
 * (spec R16, R17), asks for what is missing, and checks it (R36). It returns
 * the body as a value: the SDK's request function encodes it.
 *
 * A JSON, form or multipart body is read with {@link readBody}: `--body` is
 * JSON, and a file part is a path, read into a `File` (R19). A raw body is
 * read with {@link readRawBody}: `--body` is a file or stdin, as bytes.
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

/**
 * One property of the body that the command line gives: a field option, or a
 * body positional. A generated action writes one with `bodyOption`, at the
 * property's place in the body (spec R17).
 */
export type BodyField = {
  kind: 'field'
  /** The option's long name, for questions and messages: `location-lat`. */
  cli: string
  /** What the command line gave, or `undefined`. */
  value: unknown
  /** Whether the API requires the value, its object and each object above it included. */
  required: boolean
  /** How to ask for it when it is required and missing, as cf does. `undefined` when cf would not ask. */
  prompt: CliPrompt | undefined
  /** For an option of a union member: the wire names of the options that member requires as well (cf's `implies`). */
  implies: string[]
  /** Whether the value is a file path (`format: binary`), read into a `File` before the body is checked. */
  file: boolean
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
  required: false,
  prompt: undefined,
  implies: [],
  file: false,
})

/** The field options of an object inside the body. `name` is the words they share: `location`. */
export const bodyGroup = (name: string, fields: BodyFields): BodyGroup => ({ kind: 'group', name, fields })

/** The same field, which the API requires. */
export const requiredField = (field: BodyField): BodyField => ({ ...field, required: true })

/** The same field, with how to ask for it when it is missing. */
export const askedField = (field: BodyField, prompt: CliPrompt): BodyField => ({ ...field, prompt })

/** The same field, which needs the fields with these wire names as well (cf's `implies`). */
export const implyingField = (field: BodyField, implies: string[]): BodyField => ({ ...field, implies })

/** The same field, whose value is the path of a file to send (spec R19). */
export const fileField = (field: BodyField): BodyField => ({ ...field, file: true })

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
type PlacedField = BodyField & {
  wire: string
  path: string[]
  /** For an option inside a nested object, the words of that object's options: `location` for `--location-lat`. */
  group: string | undefined
}

/** Every field of `fields`, each with its path in the body. */
const toFieldList = (fields: BodyFields, path: string[] = [], name?: string): PlacedField[] =>
  Object.entries(fields).flatMap(([property, field]) =>
    field.kind === 'group'
      ? toFieldList(field.fields, [...path, property], field.name)
      : [{ ...field, path: [...path, property], wire: [...path, property].join('.'), group: name }]
  )

/** Arguments for {@link readBody} and {@link readOptionalBody}. */
type ReadBodyArgs<Body> = {
  /** `--body`, when it was given. */
  source: string | undefined
  /** The field options and the body positionals, with their values, in the body's own shape. */
  fields: BodyFields
  /** The gen-zod schema of the body (spec R36). */
  schema: CheckSchema<Body>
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

/** Arguments for {@link toAnswers}. */
type ToAnswersArgs = {
  fields: PlacedField[]
  /** The field option values, by wire name. */
  values: Record<string, unknown>
}

/**
 * The required options cf would ask for that are missing, by wire name: asked
 * on the terminal one by one, or, with no terminal, a sensitive one read from
 * piped stdin (the first, as stdin is read once). One still missing is named
 * by the body check.
 */
const toAnswers = async ({ fields, values }: ToAnswersArgs): Promise<Record<string, string>> => {
  const missing = fields.flatMap((field) =>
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
  field: PlacedField | undefined
  /** The rest of the problem's path below the field, joined with `.`; empty when the problem is the field's own. */
  at: string
  /** The value at the problem's path, `undefined` when it is missing. */
  value: unknown
}

const toBodyIssue = (fields: PlacedField[], sent: unknown, issue: CheckIssue): BodyIssue => {
  const keys = issue.path.map((key) => String(key))
  const field = fields
    .filter((candidate) => candidate.path.every((key, index) => keys[index] === key))
    .toSorted((a, b) => b.path.length - a.path.length)[0]

  return { issue, field, at: keys.slice(field?.path.length ?? 0).join('.'), value: toValueAt(sent, keys) }
}

type ToBodyProblemsArgs = {
  fields: PlacedField[]
  /** The body as it is sent. */
  sent: unknown
  issues: CheckIssue[]
  /** The field options given. */
  given: PlacedField[]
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
const toBodyProblems = ({ fields, sent, issues, given, fromBody }: ToBodyProblemsArgs): string[] => {
  // A union body names the problems of the member it came closest to, not only `must match an allowed shape`.
  const located = toClosestIssues(issues).map((issue) => toBodyIssue(fields, sent, issue))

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
    const required = isMissing ? toRequiredInside(fields, issue.path) : []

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
  fields: PlacedField[]
  /** The field options given. */
  given: PlacedField[]
  /** The body as it is sent. */
  sent: unknown
}

/**
 * For each field option given, each option its union member requires as
 * well that the body leaves out, as yargs says it in cf's generated commands
 * (`.implies`): ` value-cf -> value-enabled`. yargs writes them on one line;
 * here each has its own.
 */
const toImplications = ({ fields, given, sent }: ToImplicationsArgs): string[] =>
  given.flatMap((field) =>
    field.implies.flatMap((wire) => {
      const implied = fields.find((candidate) => candidate.wire === wire)

      return implied === undefined || toValueAt(sent, implied.path) !== undefined
        ? []
        : [` ${field.cli} -> ${implied.cli}`]
    })
  )

/** The required field options below `path`: the options of a missing object that the API requires. */
const toRequiredInside = (fields: PlacedField[], path: PropertyKey[]): PlacedField[] =>
  fields.filter((field) =>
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

/** The file at `path`, with or without a leading `@`, as cf's dry run shows it. */
const toFile = async (path: string): Promise<File> => {
  const clean = path.replace(/^@/, '')

  return new File([await readSource(`@${clean}`)], basename(clean))
}

/** A file path, or a list of them, as files. Any other value stays as it is: the body check names it. */
const toFiles = (value: unknown): Promise<unknown> => {
  if (typeof value === 'string') {
    return toFile(value)
  }

  return Array.isArray(value)
    ? Promise.all(value.map((item) => typeof item === 'string' ? toFile(item) : item))
    : Promise.resolve(value)
}

/** The body, with the path at each file field read into a `File` (spec R19). */
const withFiles = async (sent: unknown, fields: PlacedField[]): Promise<unknown> => {
  const files = fields.filter(({ file, path }) => file && toValueAt(sent, path) !== undefined)

  if (!isObject(sent) || files.length === 0) {
    return sent
  }

  const read = await Promise.all(files.map(async ({ path }) => ({ path, value: await toFiles(toValueAt(sent, path)) })))

  return read.reduce((built, { path, value }) => setPath(built, path, value), sent)
}

/**
 * Whether the schema accepts `value`. The body is sent as it was given, with
 * any property the schema does not name, so it is the value that is typed,
 * not the schema's copy of it.
 */
const isAccepted = <Body>(schema: CheckSchema<Body>, value: unknown): value is Body => schema.safeParse(value).success

/** The schema's problems with `value`. */
const toIssues = (schema: CheckSchema, value: unknown): CheckIssue[] => {
  const check = schema.safeParse(value)

  return check.success ? [] : check.error.issues
}

/**
 * The body of an operation that requires one, as the command line gives it,
 * checked. No input at all is a usage error.
 *
 * `--body` is JSON, the whole body. As in cf, the field options are left out
 * when `--body` is given (spec R16); without it, the body is built from them
 * (R17).
 */
export const readBody = async <Body>({ source, fields, schema, dryRun }: ReadBodyArgs<Body>): Promise<Body> => {
  const placed = toFieldList(fields)
  // The field option values, by wire name (`location.lat` for a nested one).
  const values = Object.fromEntries(placed.map(({ wire, value }) => [wire, value]))
  // As in cf: with no --body, the required options it can ask for are asked for first.
  const answers = source === undefined && !dryRun ? await toAnswers({ fields: placed, values }) : {}
  const answered = { ...values, ...answers }
  // Spec R17: each given field option, where it goes in the body. As in cf, `--body` is the
  // whole body: the field options are left out when it is given ("bypasses individual flags").
  const given = source === undefined
    ? placed.map((field) => ({ field, value: answered[field.wire] })).filter(({ value }) => value !== undefined)
    : []

  // A required body with required options goes on: the check names each missing one, as cf does.
  if (source === undefined && given.length === 0 && !placed.some((field) => field.required)) {
    throw new UsageError('The body is required. Give --body, or the body options.')
  }

  // As cf: `--body` is sent as it is. Without it, the field options build the body.
  const built = source === undefined
    ? given.reduce<Record<string, unknown>>((body, { field, value }) => setPath(body, field.path, value), {})
    : parseJson(await readSource(source))
  const sent = await withFiles(built, placed)
  // As cf: an option of a union member needs the others that member requires, before the body check.
  const implications = toImplications({ fields: placed, given: given.map(({ field }) => field), sent })

  if (implications.length > 0) {
    throw new UsageError(['Implications failed:', ...implications].join('\n'))
  }

  // Spec R36: the body is checked as it is sent, and each problem is named by its option.
  if (isAccepted(schema, sent)) {
    return sent
  }

  throw new UsageError(
    toBodyProblems({
      fields: placed,
      sent,
      issues: toIssues(schema, sent),
      given: given.map(({ field }) => field),
      fromBody: source !== undefined,
    }).join('\n'),
  )
}

/**
 * The body of an operation that can go without one. With no `--body` and no
 * field option, there is no body to send, and none of its options are
 * required.
 */
export const readOptionalBody = <Body>(args: ReadBodyArgs<Body>): Promise<Body | undefined> => {
  const hasOptions = toFieldList(args.fields).some(({ value }) => value !== undefined)

  return args.source === undefined && !hasOptions ? Promise.resolve(undefined) : readBody(args)
}

/** Arguments for {@link readRawBody} and {@link readOptionalRawBody}. */
type ReadRawBodyArgs = {
  /** `--body`, when it was given. */
  source: string | undefined
  /** The media type of the body, for the message. */
  mediaType: string
}

/**
 * The raw body of an operation that requires one (spec R19): `--body @file`
 * or `--body -`, as bytes, sent as they are. A file keeps its name.
 */
export const readRawBody = async ({ source, mediaType }: ReadRawBodyArgs): Promise<Blob> => {
  if (source === undefined) {
    throw new UsageError('The body is required. Give --body, or the body options.')
  }

  if (source !== '-' && !source.startsWith('@')) {
    throw new UsageError(`A ${mediaType} body takes --body @file or --body -.`)
  }

  const bytes = await readSource(source)

  return source === '-' ? new Blob([bytes]) : new File([bytes], basename(source.slice(1)))
}

/** The raw body of an operation that can go without one. With no `--body`, there is no body to send. */
export const readOptionalRawBody = (args: ReadRawBodyArgs): Promise<Blob | undefined> =>
  args.source === undefined ? Promise.resolve(undefined) : readRawBody(args)
