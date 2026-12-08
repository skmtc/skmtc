/**
 * Whether someone is at the keyboard, watching the output.
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/interactive.ts`.
 * Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 */
import ci from 'ci-info'
import process from 'node:process'

/** A stream that may be a terminal. */
type MaybeTerminal = {
  isTTY?: boolean
}

/**
 * True when the process must not prompt or decorate `output`: stdin or
 * `output` is not a terminal, or this is CI.
 */
export const isNonInteractiveOrCI = (output: MaybeTerminal = process.stderr): boolean => {
  try {
    return !(process.stdin.isTTY && output.isTTY) || ci.isCI
  } catch {
    // Reading `process.stdin` throws when the runtime cannot open its terminal.
    return true
  }
}
