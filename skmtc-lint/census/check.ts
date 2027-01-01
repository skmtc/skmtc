// The two checks of the census for one document on disk: core's parse, from
// the source of this checkout, and the rules of `skmtc:edge-cases`, with the
// installed `skmtc lint`.
import { fromFileUrl } from 'jsr:@std/path@^1.0.0'

const parseOne = fromFileUrl(new URL('./parse-one.ts', import.meta.url))
const coreConfig = fromFileUrl(new URL('../../deno/core/deno.json', import.meta.url))
const ruleset = fromFileUrl(new URL('../fixtures/edge-cases/ruleset.yaml', import.meta.url))
const LIMIT_MS = 120_000
// deno-lint-ignore no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g

type Finding = { code: string; path: string[]; severity: number }

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const parse = async (path: string) => {
  try {
    const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ['run', '--no-check', '--no-lock', '-A', '--config', coreConfig, '--v8-flags=--max-old-space-size=3072', parseOne, path],
      signal: AbortSignal.timeout(LIMIT_MS)
    }).output()

    // The message of an error is at the start of what Deno prints, before the stack.
    return success ? JSON.parse(decode(stdout)) : { failed: decode(stderr).replace(ANSI, '').slice(0, 400) }
  } catch (error) {
    return { failed: String(error) }
  }
}

const lint = async (path: string) => {
  try {
    const { stdout, stderr, code } = await new Deno.Command('skmtc', {
      args: ['lint', '-q', '-f', 'json', '-r', ruleset, path],
      signal: AbortSignal.timeout(LIMIT_MS)
    }).output()

    if (code === 2) {
      return { failed: decode(stderr).slice(-400) }
    }

    const results: Finding[] = JSON.parse(decode(stdout) || '[]')

    return { findings: results.map(({ code, path, severity }) => ({ code, path, severity })) }
  } catch (error) {
    return { failed: String(error) }
  }
}

/** What core and the lint rules say about the document at `path`. */
export const checkDocument = async (path: string) => {
  const [core, linted] = await Promise.all([parse(path), lint(path)])

  return { core, lint: linted }
}

/** The names of the documents that a results file has already. */
export const toDone = async (out: string) => {
  try {
    const lines = (await Deno.readTextFile(out)).split('\n').filter(line => line !== '')

    return new Set<string>(lines.map(line => JSON.parse(line).path))
  } catch (_) {
    return new Set<string>()
  }
}
