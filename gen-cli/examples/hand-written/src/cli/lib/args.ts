/**
 * Reads `--quiet` / `-q` straight from argv, before commander parses.
 *
 * Adapted from cloudflare/cf `packages/cli/src/lib/args.ts`.
 * Copyright (c) 2020 Cloudflare, Inc. Licensed under MIT or Apache-2.0.
 */
import process from 'node:process'

export const hasQuietFlag = (argv: string[] = process.argv.slice(2)): boolean => {
  let isQuiet = false

  for (const [index, arg] of argv.entries()) {
    if (arg === '--') {
      break
    }

    if (arg === '--quiet=false' || arg === '-q=false' || arg === '--no-quiet') {
      isQuiet = false
      continue
    }

    if (arg === '--quiet=true' || arg === '-q=true') {
      isQuiet = true
      continue
    }

    if (arg === '--quiet' || arg === '-q') {
      isQuiet = argv[index + 1] !== 'false'
    }
  }

  return isQuiet
}
