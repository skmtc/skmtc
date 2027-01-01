// Runs core's parse and the rules of `skmtc:edge-cases` on each JSON document
// of the folders. Writes one JSON line for each document to `results.jsonl`, and
// skips a document that is there already.
//
// From this folder: deno run -A run.ts <folder>...
import { walk } from 'jsr:@std/fs@^1.0.0'
import { fromFileUrl } from 'jsr:@std/path@^1.0.0'

const folders = Deno.args

if (folders.length === 0) {
  console.error('Usage: deno run -A run.ts <folder>...')
  Deno.exit(2)
}

const here = fromFileUrl(new URL('.', import.meta.url))
const coreConfig = fromFileUrl(new URL('../../deno/core/deno.json', import.meta.url))
const ruleset = fromFileUrl(new URL('../fixtures/edge-cases/ruleset.yaml', import.meta.url))
const out = `${here}results.jsonl`
const JOBS = 6
const LIMIT_MS = 120_000

type Finding = { code: string; path: string[]; severity: number }

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const toDone = async () => {
  try {
    const lines = (await Deno.readTextFile(out)).split('\n').filter(line => line !== '')

    return new Set<string>(lines.map(line => JSON.parse(line).path))
  } catch (_) {
    return new Set<string>()
  }
}

const done = await toDone()
const found = (await Promise.all(folders.map(folder => Array.fromAsync(walk(folder, { exts: ['.json'], includeDirs: false }))))).flat()
const paths = found.map(({ path }) => path).filter(path => !done.has(path)).sort()

console.error(`${paths.length} documents to do, ${done.size} done`)

const parse = async (path: string) => {
  try {
    const { success, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ['run', '--no-check', '-A', '--config', coreConfig, '--v8-flags=--max-old-space-size=3072', `${here}parse-one.ts`, path],
      signal: AbortSignal.timeout(LIMIT_MS)
    }).output()

    return success ? JSON.parse(decode(stdout)) : { failed: decode(stderr).slice(-400) }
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

const file = await Deno.open(out, { append: true, create: true })
const encoder = new TextEncoder()
const queue = paths.entries()

const work = async () => {
  for (const [index, path] of queue) {
    const { size } = await Deno.stat(path)
    const [core, linted] = await Promise.all([parse(path), lint(path)])

    await file.write(encoder.encode(`${JSON.stringify({ path, size, core, lint: linted })}\n`))

    if ((index + 1) % 50 === 0) {
      console.error(`${index + 1}/${paths.length}`)
    }
  }
}

await Promise.all(Array.from({ length: JOBS }, work))
file.close()
console.error('done')
