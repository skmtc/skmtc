/**
 * A spinner with an elapsed timer while a request is in flight:
 *
 *   │ ⠋  GET /accounts/{account_id}/d1/database (0.8s)
 *
 * It draws on stderr, and only when stdin and stderr are terminals outside
 * CI, colors are on and `CLI_QUIET=1` is unset. So stdout stays clean for a
 * script that pipes it.
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/progress.ts`.
 * Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 * Not taken: cf's session banner, which names cf and its version.
 */
import { spinner as clackSpinner } from '@clack/prompts'
import process from 'node:process'
import { hasQuietFlag } from './args.ts'
import { isNonInteractiveOrCI } from './interactive.ts'
import { terminalProgress } from './osc-progress.ts'

/** Braille spinner frames. */
const BRAILLE_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

/** Whether to draw the spinner now. */
const canAnimate = (): boolean =>
  process.env.NO_COLOR === undefined &&
  process.env.TERM !== 'dumb' &&
  !isNonInteractiveOrCI() &&
  process.env.CLI_QUIET !== '1' &&
  !hasQuietFlag()

/**
 * Runs `task` with a live spinner and timer, and resolves with its value. On
 * an error it stops the spinner, clears the terminal progress and throws
 * again, so the caller reports the failure.
 */
export const withProgress = async <T>(message: string, task: () => Promise<T>): Promise<T> => {
  if (!canAnimate()) {
    return task()
  }

  const spinner = clackSpinner({ frames: BRAILLE_FRAMES, indicator: 'timer', delay: 80, output: process.stderr })

  terminalProgress.setIndeterminate()
  spinner.start(message)

  // The spinner takes SIGINT and SIGTERM, and reads Ctrl+C or Esc as a cancel
  // that exits 0. Exit as an interrupted process does, so a pipeline stops.
  const interrupted = (signal: string) => process.exit(signal === 'SIGTERM' ? 143 : 130)
  const exiting = (code: number) => {
    if (code === 0) {
      process.exitCode = 130
    }
  }

  process.on('SIGINT', interrupted)
  process.on('SIGTERM', interrupted)
  process.on('exit', exiting)

  try {
    const result = await task()

    terminalProgress.clear()
    spinner.stop(message)

    return result
  } catch (error) {
    terminalProgress.clear()
    spinner.error(message)

    throw error
  } finally {
    process.off('SIGINT', interrupted)
    process.off('SIGTERM', interrupted)
    process.off('exit', exiting)
  }
}
