// Runs Spectral on many specs in parallel and stores the results in
// harness/.cache, so compare.mjs only has to run skmtc-lint.
//
// usage: node harness/warm-cache.mjs [--jobs N] [--ruleset <file>] <spec> [...]
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const here = fileURLToPath(new URL('.', import.meta.url))
const cacheDir = `${here}.cache`
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(name)
  if (i === -1) return fallback
  const [, value] = args.splice(i, 2)
  return value
}
// More jobs with larger heaps have used up a 32 GB machine's memory.
const jobs = Number(option('--jobs', '2'))
const ruleset = option('--ruleset', `${here}oas.spectral.yaml`)
const specs = args
mkdirSync(cacheDir, { recursive: true })

// Same cache key as compare.mjs.
const cachePath = spec => {
  const hash = createHash('sha256').update(readFileSync(spec)).update(readFileSync(ruleset)).digest('hex').slice(0, 16)
  return `${cacheDir}/${basename(spec)}.${hash}.json`
}

let done = 0
let failed = 0
const queue = specs.filter(spec => !existsSync(cachePath(spec)))
console.log(`${specs.length - queue.length} cached, ${queue.length} to run with ${jobs} jobs`)

const worker = async () => {
  for (let spec = queue.shift(); spec !== undefined; spec = queue.shift()) {
    const started = Date.now()
    let out
    try {
      out = (await run('node', ['--max-old-space-size=4096', `${here}node_modules/.bin/spectral`, 'lint', spec, '-r', ruleset, '-f', 'json', '-q'], { maxBuffer: 1 << 30, timeout: 600_000 })).stdout
    } catch (error) {
      // Spectral exits 1 when it finds errors; that is a normal result.
      out = typeof error.stdout === 'string' && error.stdout.trim().startsWith('[') ? error.stdout : undefined
    }
    done++
    if (out === undefined) {
      failed++
      console.log(`[${done}] FAILED ${basename(spec)}`)
      continue
    }
    writeFileSync(cachePath(spec), out)
    console.log(`[${done}] ${basename(spec)} ${((Date.now() - started) / 1000).toFixed(1)}s`)
  }
}

await Promise.all(Array.from({ length: jobs }, worker))
console.log(`finished: ${done} run, ${failed} failed`)
