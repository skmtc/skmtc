/**
 * Asks before a command that needs confirmation sends its request (spec R21,
 * R22), and asks for a required body option that is missing (R36).
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/prompt.ts`
 * (`confirmDelete`, `promptForRequiredField`, `promptForRequiredEnumField`)
 * and `dialog.ts`. Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or
 * Apache-2.0. As in cf, only `--force` skips the confirmation: `--quiet` does
 * not, and the default answer is no. Here each outcome that is not a yes
 * exits with code 4, where cf exits with 1 or 130.
 */
import { confirm, isCancel, password, select, text } from '@clack/prompts'
import process from 'node:process'
import { text as readText } from 'node:stream/consumers'
import { CancelledError, ConfirmationError } from './exit.ts'
import { isNonInteractiveOrCI } from './interactive.ts'

/** Arguments for {@link confirmRequest}. */
type ConfirmRequestArgs = {
  /** The confirmation sentence. `''` when the command has none. */
  sentence: string
  /** The method and the URL, with secrets masked: `DELETE https://…/database/db1`. */
  requestLine: string
  /** `--force`. */
  force: boolean
}

/**
 * Returns when the request may go. Throws a `ConfirmationError` when the
 * answer is not yes, or when there is no terminal to ask on.
 */
export const confirmRequest = async ({ sentence, requestLine, force }: ConfirmRequestArgs): Promise<void> => {
  if (force) {
    return
  }

  // The URL shows which API the request goes to, so the base URL is part of the question.
  const question = [sentence, requestLine, 'Send this request?'].filter((line) => line !== '').join('\n')

  if (isNonInteractiveOrCI()) {
    throw new ConfirmationError(`${question}\nNot confirmed: there is no terminal to ask on. Give --force to send it.`)
  }

  const answer = await confirm({ message: question, initialValue: false, output: process.stderr })

  if (isCancel(answer) || answer !== true) {
    throw new ConfirmationError('Not confirmed. Nothing was sent.')
  }
}

/**
 * How the CLI asks for a required body option that is missing, as cf does:
 * text, masked text for a sensitive option, or one of a list. The generator
 * gives it to each required body option cf would ask for.
 */
export type CliPrompt = {
  kind: 'text' | 'secret' | 'enum'
  /** The option's description; empty when it has none. */
  question: string
  choices?: string[]
}

/** Arguments for {@link askForValue}. */
type AskForValueArgs = {
  /** The option as typed, without `--`: `name`. */
  cli: string
  prompt: CliPrompt
}

/**
 * Asks for a required body option that is missing, as cf's
 * `promptForRequiredField` and `promptForRequiredEnumField` do, on stderr.
 * An empty answer is refused. A cancel (ctrl+c, esc) exits 130, as in cf.
 * Only for someone at the terminal: see {@link isNonInteractiveOrCI}.
 */
export const askForValue = async ({ cli, prompt }: AskForValueArgs): Promise<string> => {
  const answer = await toAnswer({ cli, prompt })

  // As in cf: clack's cancel is a symbol.
  if (isCancel(answer) || typeof answer !== 'string') {
    throw new CancelledError('Cancelled. Nothing was sent.')
  }

  return answer
}

const toAnswer = ({ cli, prompt }: AskForValueArgs): Promise<string | symbol> => {
  const validate = (value: string | undefined): string | undefined =>
    value === undefined || value.length === 0 ? 'Value cannot be empty' : undefined

  switch (prompt.kind) {
    case 'enum':
      return select({
        message: prompt.question || `Select value for --${cli}`,
        options: (prompt.choices ?? []).map((choice) => ({ value: choice, label: choice })),
        output: process.stderr,
      })
    case 'secret':
      return password({
        message: prompt.question || `Enter value for --${cli}`,
        mask: '•',
        validate,
        output: process.stderr,
      })
    case 'text':
      return text({ message: prompt.question || `Enter value for --${cli}`, validate, output: process.stderr })
  }
}

/**
 * A sensitive value piped on stdin, as cf reads one when there is no terminal
 * to ask on (`echo "$TOKEN" | cf …`), without its last newline. Empty when
 * stdin is a terminal: cf would wait for the keyboard there.
 */
export const readPipedValue = async (): Promise<string> => {
  if (process.stdin.isTTY) {
    return ''
  }

  const piped = await readText(process.stdin)

  return piped.endsWith('\n') ? piped.slice(0, -1) : piped
}
