// The two checks of the census for one document on disk: core's parse, from
// the source of this checkout, and the rules of `skmtc:edge-cases`, with the
// installed `skmtc lint`.
import { fromFileUrl } from 'jsr:@std/path@^1.0.0'
import { TextLineStream } from 'jsr:@std/streams@^1.0.0'

const parseOne = fromFileUrl(new URL('./parse-one.ts', import.meta.url))
const coreConfig = fromFileUrl(new URL('../../deno/core/deno.json', import.meta.url))
const ruleset = fromFileUrl(new URL('../fixtures/edge-cases/ruleset.yaml', import.meta.url))
const LIMIT_MS = 120_000
// deno-lint-ignore no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g

type Finding = { code: string; path: string[]; severity: number }

/** What a check gives when its process ended with no message: the time limit stopped it, or it was killed. */
const NO_MESSAGE = 'the process ended with no message: the time limit stopped it, or it was killed'

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const parse = async (path: string) => {
  try {
    const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ['run', '--no-check', '--no-lock', '-A', '--config', coreConfig, '--v8-flags=--max-old-space-size=3072', parseOne, path],
      signal: AbortSignal.timeout(LIMIT_MS)
    }).output()

    // The message of an error is at the start of what Deno prints, before the stack.
    return success ? JSON.parse(decode(stdout)) : { failed: decode(stderr).replace(ANSI, '').slice(0, 400) || NO_MESSAGE }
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

    // `skmtc lint` ends with 0 or 1 when it ran. Each other code is a lint that gave no results.
    if (code !== 0 && code !== 1) {
      return { failed: decode(stderr).slice(-400) || NO_MESSAGE }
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

const toRow = (line: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(line)
  } catch (_) {
    // The last line of a run that was stopped can be a part of a row.
    return undefined
  }
}

/**
 * The names of the documents that a results file has a result for. A document
 * that the hub did not give has no result, so a later run reads it again. The
 * file is read a line at a time: it can be larger than one string.
 */
export const toDone = async (out: string) => {
  const done = new Set<string>()
  const file = await Deno.open(out).catch(() => undefined)

  if (file === undefined) {
    return done
  }

  const lines = file.readable.pipeThrough(new TextDecoderStream()).pipeThrough(new TextLineStream())

  for await (const line of lines) {
    const row = toRow(line)

    if (row !== undefined && typeof row.path === 'string' && !('notRead' in row)) {
      done.add(row.path)
    }
  }

  return done
}
