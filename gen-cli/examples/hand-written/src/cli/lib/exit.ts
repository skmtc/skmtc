/**
 * Exit codes and the errors that map to them (spec R35).
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/cli-exit.ts`.
 * Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 */
import type { CommanderError } from 'commander'
import process from 'node:process'

export const EXIT = {
  ok: 0,
  /** The API answered with a status that is not 2xx. */
  api: 1,
  /** A usage or validation error. */
  usage: 2,
  /** No response: the network failed. */
  network: 3,
  /** Confirmation refused, or not possible. */
  confirmation: 4,
  /** A question for a missing value was cancelled (ctrl+c or esc), as in cf. */
  cancelled: 130,
} as const

/** A usage or validation error: exit code 2. The message names the option or positional. */
export class UsageError extends Error {
  override name = 'UsageError'
}

/** The request got no response: exit code 3. */
export class NetworkError extends Error {
  override name = 'NetworkError'
}

/** The request was not confirmed, so nothing was sent: exit code 4. */
export class ConfirmationError extends Error {
  override name = 'ConfirmationError'
}

/** A question for a missing value was cancelled, so nothing was sent: exit code 130, as in cf. */
export class CancelledError extends Error {
  override name = 'CancelledError'
}

/**
 * For commander's `exitOverride`. Commander has printed the error already.
 * Help and `--version` exit 0; every other commander error is a usage error
 * (exit 2), where commander would exit 1.
 */
export const exitOnCommanderError = (error: CommanderError): never =>
  process.exit(error.exitCode === 0 ? EXIT.ok : EXIT.usage)
