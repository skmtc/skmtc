/**
 * cf's words for a problem the parameter or body check finds (spec R36).
 *
 * A required option that is missing reads as in cf's generated commands
 * (`packages/cli/src/commands/_generated/*`): `--name is required (or pass
 * --body with this field set).`, or, inside a nested object, `--location-lat
 * is required when any --location-* flag is set`. A value that does not fit reads as in cf's
 * schema check (`packages/cli/src/lib/schema-flags.ts`): `--name must be at
 * least 3 characters`. A problem cf has no words for keeps zod's message.
 * Wording from cloudflare/cf, Copyright (c) 2020 Cloudflare, Inc. Licensed
 * under MIT or Apache-2.0.
 */
import type { CliPrompt } from './prompt.ts'

/**
 * One problem a schema found. `path` and `message` are always there; the
 * other fields are the ones zod 4 gives each kind of problem.
 */
export type CheckIssue = {
  path: PropertyKey[]
  message: string
  code?: string
  expected?: string
  origin?: string
  minimum?: number | bigint
  maximum?: number | bigint
  inclusive?: boolean
  values?: unknown[]
  format?: string
  pattern?: string
  divisor?: number | bigint
  /** `invalid_union`: the problems with each member, with paths from the union. */
  errors?: CheckIssue[][]
}

/**
 * Each union problem replaced by the problems of the member the value came
 * closest to: the one with the fewest, the first of equals. A union with no
 * member problems (zod's discriminated union with an unknown key) stays one
 * problem, `must match an allowed shape`. So a union body names an option,
 * as cf's `.implies` does: `--tls-settings-cert-verification-mode is required
 * when any --tls-settings-* option is set`.
 */
export const toClosestIssues = (issues: CheckIssue[]): CheckIssue[] =>
  issues.flatMap((issue) => {
    const members = issue.code === 'invalid_union' ? (issue.errors ?? []).filter((member) => member.length > 0) : []
    const closest = members.reduce<CheckIssue[] | undefined>(
      (best, member) => best === undefined || member.length < best.length ? member : best,
      undefined,
    )

    return closest === undefined
      ? [issue]
      : toClosestIssues(closest.map((inner) => ({ ...inner, path: [...issue.path, ...inner.path] })))
  })

type ToProblemArgs = {
  /** What the problem is named by: an option, a positional, or `--body at <path>`. */
  name: string
  issue: CheckIssue
  /** The value at the problem's path, `undefined` when it is missing. */
  value: unknown
}

/** One line for one problem, in cf's words where cf has them. A missing body option: {@link toMissingOption}. */
export const toProblem = ({ name, issue, value }: ToProblemArgs): string => {
  if (value === undefined && issue.code === 'invalid_type') {
    return `${name} is required`
  }

  const text = toValueProblem(issue)

  return text === undefined ? `${name}: ${issue.message}` : `${name} ${text}`
}

type ToMissingOptionArgs = {
  /** The option as typed: `--name`. */
  name: string
  /** How cf would have asked for it; `undefined` when cf does not ask. */
  prompt: CliPrompt | undefined
  /** Whether `--body` was given, so nothing was asked. */
  fromBody: boolean
}

/**
 * A required body option that is missing, as cf says it. One cf asks for, when
 * it was not asked (no terminal, or a dry run), as cf's prompts say it with no
 * terminal: `--name is required. Pass --name <value> or run interactively.`,
 * with stdin for a sensitive one and the choices for an enum. Any other, or
 * one `--body` leaves out: `--name is required (or pass --body with this field set).`
 */
export const toMissingOption = ({ name, prompt, fromBody }: ToMissingOptionArgs): string => {
  if (prompt === undefined || fromBody) {
    return `${name} is required (or pass --body with this field set).`
  }

  switch (prompt.kind) {
    case 'secret':
      return `${name} is required. Pipe the value via stdin, pass ${name} <value>, or run interactively.`
    case 'enum':
      return `${name} is required (one of: ${
        (prompt.choices ?? []).join(', ')
      }). Pass ${name} <value> or run interactively.`
    case 'text':
      return `${name} is required. Pass ${name} <value> or run interactively.`
  }
}

type ToGroupProblemArgs = {
  /** The missing options, as typed: `--location-lat`. */
  names: string[]
  /** The words of the nested object's options: `location`. */
  group: string
}

/**
 * The options a nested object requires that are missing, when another of its
 * options was given, in one line, as cf's generated commands say it:
 * `--location-lat, --location-long are required when any --location-* flag is set`.
 */
export const toGroupProblem = ({ names, group }: ToGroupProblemArgs): string =>
  `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} required when any --${group}-* flag is set`

/** What is wrong with a value that is there, as cf's schema check says it. */
const toValueProblem = (issue: CheckIssue): string | undefined => {
  switch (issue.code) {
    case 'invalid_type':
      return issue.expected === undefined ? undefined : `must be ${toTypeName(issue.expected)}`
    case 'too_small':
      return toBoundProblem({ issue, bound: issue.minimum, atMost: false })
    case 'too_big':
      return toBoundProblem({ issue, bound: issue.maximum, atMost: true })
    case 'invalid_value': {
      const [only, ...others] = issue.values ?? []

      return others.length === 0
        ? `must be ${JSON.stringify(only)}`
        : `must be one of: ${(issue.values ?? []).map(toText).join(', ')}`
    }
    case 'invalid_format':
      if (issue.format === 'regex' && issue.pattern !== undefined) {
        return `does not match the required format (${toPatternSource(issue.pattern)})`
      }

      return issue.format === undefined ? undefined : `must be a valid ${issue.format}`
    case 'not_multiple_of':
      return issue.divisor === undefined ? undefined : `must be a multiple of ${issue.divisor}`
    case 'invalid_union':
      return 'must match an allowed shape'
    default:
      return undefined
  }
}

type ToBoundProblemArgs = {
  issue: CheckIssue
  bound: number | bigint | undefined
  /** `too_big`: the value is over its bound. Else `too_small`: under it. */
  atMost: boolean
}

/** A length, a size or a number over or under its bound. */
const toBoundProblem = ({ issue, bound, atMost }: ToBoundProblemArgs): string | undefined => {
  if (bound === undefined) {
    return undefined
  }

  switch (issue.origin) {
    case 'string':
      return `must be at ${atMost ? 'most' : 'least'} ${bound} characters`
    case 'array':
    case 'set':
      return `must contain at ${atMost ? 'most' : 'least'} ${bound} items`
    case 'number':
    case 'int':
    case 'bigint':
      if (issue.inclusive === false) {
        return `must be ${atMost ? 'less' : 'greater'} than ${bound}`
      }

      return `must be at ${atMost ? 'most' : 'least'} ${bound}`
    default:
      return undefined
  }
}

/** A type as cf names it: `an integer`, `a string`, `an object`. */
const toTypeName = (expected: string): string => {
  if (expected === 'int') {
    return 'an integer'
  }

  return /^[aeiou]/.test(expected) ? `an ${expected}` : `a ${expected}`
}

/** A value as cf writes it in a message: a string as it is, anything else as JSON. */
const toText = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value) ?? 'undefined')

/** The pattern as written in the document: zod gives it as a regular expression literal, `/^[A-Z]+$/`. */
const toPatternSource = (pattern: string): string => /^\/(.*)\/[a-z]*$/s.exec(pattern)?.[1] ?? pattern
