/**
 * The values of a command's arguments, before its request is built: the
 * context parameters (spec R8), the scope parameters (R8a), and the check of
 * every value with the gen-zod schema of the operation's parameters (R36).
 */
import process from 'node:process'
import { UsageError } from './exit.ts'
import { type CheckIssue, toProblem } from './problems.ts'

/** Arguments for {@link contextValue}. */
type ContextValueArgs = {
  /** The value of the program's global option, when it was given. */
  given: unknown
  /** The environment variable read when the option was not given. */
  env: string
  /** The global option's long name, for the message. */
  option: string
}

/** A context parameter's value (spec R8): its global option, then its environment variable. One that is not set is a usage error. */
export const contextValue = ({ given, env, option }: ContextValueArgs): unknown => {
  const value = given ?? process.env[env]

  if (value === undefined) {
    throw new UsageError(`Set --${option}, or ${env}.`)
  }

  return value
}

/** One scope of a scope parameter: the value its path parameter takes, and the context parameter that gives its id. */
export type ScopeChoice = ContextValueArgs & {
  /** What the scope's path parameter is sent as: `accounts`. */
  value: string
}

/** The scope a command uses, and its id. */
export type ChosenScope = {
  value: string
  id: unknown
}

/**
 * Spec R8a, as cf: the first scope, unless the option of another is on the
 * command line. Only the first one reads its environment variable, so only
 * it can be missing.
 */
export const chooseScope = (scopes: ScopeChoice[]): ChosenScope => {
  const [first] = scopes
  const chosen = scopes.find(({ given }, index) => index > 0 && given !== undefined) ?? first

  return {
    value: chosen.value,
    id: chosen === first ? contextValue(first) : chosen.given,
  }
}

/** What a gen-zod schema's `safeParse` returns: the parsed value, or the issues. */
export type CheckResult<Args = unknown> = { success: true; data: Args } | {
  success: false
  error: { issues: CheckIssue[] }
}

/** A gen-zod schema the CLI checks values with: only `safeParse` is used. */
export type CheckSchema<Args = unknown> = {
  safeParse(value: unknown): CheckResult<Args>
}

/** Arguments for {@link checkArgs}. */
type CheckArgsArgs<Args> = {
  /** The gen-zod schema of the operation's path, query and header parameters. */
  schema: CheckSchema<Args>
  /** Every value the command has, by wire name. */
  values: Record<string, unknown>
  /** The name of each value on the command line, for messages: `<database-id>`, `--page` or `--account`. */
  names: Record<string, string>
}

/**
 * The arguments of the command's request, checked (spec R36). Each problem
 * is reported by the value's name on the command line, in cf's words.
 */
export const checkArgs = <Args>({ schema, values, names }: CheckArgsArgs<Args>): Args => {
  const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
  const check = schema.safeParse(given)

  if (check.success) {
    return check.data
  }

  throw new UsageError(
    check.error.issues.map((issue) => {
      const wire = String(issue.path[0] ?? '')

      return toProblem({ name: names[wire] ?? wire, issue, value: given[wire] })
    }).join('\n'),
  )
}
