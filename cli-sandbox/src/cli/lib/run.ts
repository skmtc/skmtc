/**
 * The action of every generated command: collect the values, check them,
 * then print the request (`--dry-run`) or send it and print the response.
 *
 * The flow follows the generated handlers of cloudflare/cf
 * (`packages/cli/src/commands/_generated/*`), with its spinner. Copyright
 * (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 */
import type { Command } from 'commander'
import process from 'node:process'
import { CancelledError, ConfirmationError, EXIT, NetworkError, UsageError } from './exit.ts'
import { printJson, printResponse } from './output.ts'
import { withProgress } from './progress.ts'
import { buildBody } from './body.ts'
import { confirmRequest } from './prompt.ts'
import {
  buildRequest,
  type CliApi,
  type CliContextParameter,
  type CliRequest,
  type CliScopeParameter,
  sendRequest,
  withBody,
} from './request.ts'
import { type CheckIssue, toProblem } from './problems.ts'

/** What a schema returns: the shape `safeParse` has in zod 3 and zod 4. */
type CheckResult = { success: true } | { success: false; error: { issues: CheckIssue[] } }

/** A gen-zod schema the CLI checks values with: only `safeParse` is used. */
export type CheckSchema = {
  safeParse(value: unknown): CheckResult
}

/** The gen-zod schemas of one command (spec R36). The command passes the ones it has. */
export type CommandSchemas = {
  /** Its path, query and header parameters, by wire name. */
  params?: CheckSchema
  /** Its body, as the CLI sends it. Not for a raw body. */
  body?: CheckSchema
}

/** Every value the command was given, by wire name. A context parameter falls back to its environment variable (spec R8). */
const toValues = (command: Command, api: CliApi, request: CliRequest): Record<string, unknown> => {
  const options = command.opts()
  const globals = command.optsWithGlobals()
  const values: Record<string, unknown> = {}

  request.positionals.forEach(({ wire }, index) => {
    values[wire] = command.processedArgs[index]
  })

  for (const { attribute, wire } of request.options) {
    values[wire] = options[attribute]
  }

  // Spec R8, as cf: a context parameter fills the path only. A query parameter of that name is an option.
  for (const { wire, attribute, env } of api.context) {
    if (request.path.includes(`{${wire}}`)) {
      values[wire] = globals[attribute] ?? process.env[env]
    }
  }

  // Spec R8a, as cf: the first scope, unless the option of another is on the command line.
  for (const { wire, id, scopes } of toScopes(api, request)) {
    const chosen = scopes.find(({ context }, index) =>
      index > 0 && globals[toContext(api, context).attribute] !== undefined
    ) ??
      scopes[0]

    const { attribute, env } = toContext(api, chosen.context)

    values[wire] = chosen.value
    // Another scope is chosen only by its option, so only the default one reads its variable.
    values[id] = globals[attribute] ?? (chosen === scopes[0] ? process.env[env] : undefined)
  }

  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
}

/** The scope parameters of the command's path (spec R8a): those whose two parameters are both in it. */
const toScopes = (api: CliApi, request: CliRequest): CliScopeParameter[] =>
  api.scopes.filter(({ wire, id }) => request.path.includes(`{${wire}}`) && request.path.includes(`{${id}}`))

/** The context parameter with this wire name. The generator checks that each scope names one. */
const toContext = (api: CliApi, wire: string): CliContextParameter => {
  const context = api.context.find((input) => input.wire === wire)

  if (context === undefined) {
    throw new Error(`No context parameter ${wire}.`)
  }

  return context
}

/** The name of a value on the command line, for messages: `<database-id>`, `--page` or `--account`. */
const toCliName = (api: CliApi, request: CliRequest, wire: string): string => {
  const positional = request.positionals.find((input) => input.wire === wire)
  const option = request.options.find((input) => input.wire === wire)
  // A scope's id is named by the option of its default scope.
  const scope = toScopes(api, request).find(({ id }) => id === wire)
  const context = api.context.find((input) => input.wire === (scope?.scopes[0].context ?? wire))

  if (positional !== undefined) {
    return `<${positional.cli}>`
  }

  if (option !== undefined) {
    return `--${option.cli}`
  }

  return context === undefined ? wire : `--${context.option}`
}

/**
 * Runs one command (spec R21 to R24, R26 to R36). Every outcome ends in an
 * exit code: 0 success or dry run, 1 an API error, 2 a usage error, 3 no
 * response, 4 not confirmed.
 */
export const run = async (
  command: Command,
  api: CliApi,
  request: CliRequest,
  schemas?: CommandSchemas,
): Promise<void> => {
  try {
    const values = toValues(command, api, request)

    for (const { wire, option, env } of api.context) {
      if (values[wire] === undefined && request.path.includes(`{${wire}}`)) {
        throw new UsageError(`Set --${option}, or ${env}.`)
      }
    }

    // Only the default scope can be missing: another is chosen by its option.
    for (const { id, scopes } of toScopes(api, request)) {
      if (values[id] === undefined) {
        const { option, env } = toContext(api, scopes[0].context)

        throw new UsageError(`Set --${option}, or ${env}.`)
      }
    }

    // Spec R36: each problem is reported by its name on the command line, in cf's words.
    const check = schemas?.params?.safeParse(values)

    if (check !== undefined && !check.success) {
      throw new UsageError(
        check.error.issues.map((issue) => {
          const wire = String(issue.path[0] ?? '')

          return toProblem({ name: toCliName(api, request, wire), issue, value: values[wire] })
        }).join('\n'),
      )
    }

    const options = command.opts()
    const body = request.body === null ? undefined : await buildBody({
      body: request.body,
      source: options.body,
      contentType: options.contentType,
      // Spec R17d: a body positional's value is the argument at its place.
      values: Object.fromEntries(
        request.body.fields.map(({ attribute, wire, positional }) => [
          wire,
          positional === undefined ? options[attribute] : command.processedArgs[positional],
        ]),
      ),
      sensitive: request.sensitive,
      schema: schemas?.body,
      // cf's dry run prints the request before it asks for anything.
      dryRun: options.dryRun === true,
    })
    const built = withBody(buildRequest({ api, request, values, baseUrl: command.optsWithGlobals().baseUrl }), body)

    // Spec R24: --dry-run sends nothing, so it does not ask.
    if (options.dryRun === true) {
      printJson(built.printable)
      process.exit(EXIT.ok)
    }

    if (request.confirm !== null) {
      await confirmRequest({
        sentence: request.confirm,
        requestLine: `${built.printable.method} ${built.printable.url}`,
        force: options.force === true,
      })
    }

    const response = await withProgress(`${request.method} ${request.path}`, () => sendRequest(built))

    // Only a command with binary output has `--text`: elsewhere, `text` can be a parameter.
    process.exitCode = await printResponse(response, { text: request.text && options.text === true })
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`)
      process.exit(EXIT.usage)
    }

    if (error instanceof NetworkError) {
      process.stderr.write(`${error.message}\n`)
      process.exit(EXIT.network)
    }

    if (error instanceof ConfirmationError) {
      process.stderr.write(`${error.message}\n`)
      process.exit(EXIT.confirmation)
    }

    if (error instanceof CancelledError) {
      process.stderr.write(`${error.message}\n`)
      process.exit(EXIT.cancelled)
    }

    throw error
  }
}
