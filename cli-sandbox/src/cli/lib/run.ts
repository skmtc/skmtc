/**
 * Runs the action of a generated command (spec R35). The action is generated
 * code: it reads the values, builds the request, and sends it. Every error
 * it throws ends here in an exit code: 2 a usage error, 3 no response, 4 not
 * confirmed, 130 cancelled.
 *
 * The flow of an action follows the generated handlers of cloudflare/cf
 * (`packages/cli/src/commands/_generated/*`). Copyright (c) 2020 Cloudflare,
 * Inc. Licensed under MIT or Apache-2.0.
 */
import process from 'node:process'
import { NetworkError, RequestError } from '@/sdk/lib/errors.ts'
import { CancelledError, ConfirmationError, EXIT, UsageError } from './exit.ts'

/** The exit code of each error an action throws, with its message on stderr. Two are the SDK's. */
const EXIT_CODES = [
  [UsageError, EXIT.usage],
  [RequestError, EXIT.usage],
  [NetworkError, EXIT.network],
  [ConfirmationError, EXIT.confirmation],
  [CancelledError, EXIT.cancelled],
] as const

export const runAction = async (action: () => Promise<void>): Promise<void> => {
  try {
    await action()
  } catch (error) {
    const exit = EXIT_CODES.find(([kind]) => error instanceof kind)

    if (exit === undefined || !(error instanceof Error)) {
      throw error
    }

    process.stderr.write(`${error.message}\n`)
    process.exit(exit[1])
  }
}
