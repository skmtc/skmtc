#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Write `cli/cli-reference.json` from the command descriptors and the guide:
 * `deno task build-cli-reference`.
 *
 * Run this in the pull request that changes a command descriptor, the guide,
 * or the CLI version. verify-docs fails until you do. `deno task bump` runs it
 * for you when it changes the CLI version.
 *
 * `--check` reports whether the file is current, and writes nothing.
 */
import { dirname, fromFileUrl, join } from '@std/path'
import { COMMAND_DESCRIPTORS } from '../cli/lib/cli-schema.ts'
import { readCliReference } from './cli-reference.ts'

const cliDir = join(dirname(fromFileUrl(import.meta.url)), '..', 'cli')
const referencePath = join(cliDir, 'cli-reference.json')

const rendered = await readCliReference(cliDir)
const current = await Deno.readTextFile(referencePath).catch(() => '')
const count = COMMAND_DESCRIPTORS.length

if (current === rendered) {
  console.log(`cli reference: cli-reference.json holds the ${count} commands`)
  Deno.exit(0)
}

if (Deno.args.includes('--check')) {
  console.error(
    'cli reference: cli/cli-reference.json is not what the code gives. ' +
      'Run `deno task build-cli-reference`.'
  )
  Deno.exit(1)
}

await Deno.writeTextFile(referencePath, rendered)
console.log(`cli reference: wrote ${count} commands to cli/cli-reference.json`)
