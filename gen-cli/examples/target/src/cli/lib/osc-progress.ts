/**
 * OSC 9;4 terminal progress: terminals that support it show progress in the
 * tab title or the taskbar, outside the text. It is written to stderr only,
 * and only to a terminal known to support it, so stdout stays clean.
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/osc-progress.ts`.
 * Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 * The `CF_*` variables are `CLI_*` here.
 */
import process from 'node:process'
import { hasQuietFlag } from './args.ts'

export const OscProgressState = {
  Hidden: 0,
  Normal: 1,
  Error: 2,
  Indeterminate: 3,
  Warning: 4,
} as const

export type OscProgressState = (typeof OscProgressState)[keyof typeof OscProgressState]

class OscProgressController {
  private cleanupRegistered = false

  get isDisabled(): boolean {
    return process.env.CLI_NO_OSC_PROGRESS === '1' || process.env.CLI_QUIET === '1' || hasQuietFlag()
  }

  get isSupported(): boolean {
    if (this.isDisabled || !process.stderr.isTTY) {
      return false
    }

    if (process.env.CLI_FORCE_OSC_PROGRESS === '1') {
      return true
    }

    const termProgram = process.env.TERM_PROGRAM?.toLowerCase() ?? ''

    if (termProgram.includes('ghostty') || termProgram.includes('iterm') || termProgram.includes('wezterm')) {
      return true
    }

    return process.env.WT_SESSION !== undefined || process.env.ConEmuANSI === 'ON'
  }

  setIndeterminate(): void {
    if (!this.isSupported) {
      return
    }

    this.ensureCleanup()
    this.write(OscProgressState.Indeterminate)
  }

  clear(): void {
    if (!this.isSupported) {
      return
    }

    process.stderr.write(`\x1b]9;4;${OscProgressState.Hidden};0\x07`)
  }

  private ensureCleanup(): void {
    if (this.cleanupRegistered) {
      return
    }

    this.cleanupRegistered = true
    process.on('exit', () => this.clear())
  }

  private write(state: OscProgressState): void {
    process.stderr.write(`\x1b]9;4;${state};0\x07`)
  }
}

export const terminalProgress = new OscProgressController()
