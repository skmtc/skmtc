// Runs Spectral and skmtc-lint on the same specs and reports where their
// results differ. A result is matched by rule code, path and severity; for
// matched results, message and range are compared too.
//
// usage: node harness/compare.mjs [--ruleset <file>] <spec> [<spec> ...]
// Spectral results are cached in harness/.cache, keyed by spec content and
// ruleset, since Spectral takes ~30s on large specs.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = fileURLToPath(new URL('..', import.meta.url))
const spectralBin = `${here}node_modules/.bin/spectral`
const rustBin = `${root}target/release/skmtc-lint`
const cacheDir = `${here}.cache`

const args = process.argv.slice(2)
const rulesetFlag = args.indexOf('--ruleset')
const ruleset = rulesetFlag === -1 ? `${here}oas.spectral.yaml` : args[rulesetFlag + 1]
const specs = args.filter((_, i) => rulesetFlag === -1 || (i !== rulesetFlag && i !== rulesetFlag + 1))

if (specs.length === 0) {
  console.error('usage: node harness/compare.mjs [--ruleset <file>] <spec> [<spec> ...]')
  process.exit(2)
}

// Spectral exits 1 when it finds errors; that is a normal result here.
const run = (bin, argv) => {
  try {
    return execFileSync(bin, argv, { encoding: 'utf8', maxBuffer: 1 << 30 })
  } catch (error) {
    if (typeof error.stdout === 'string' && error.stdout.trim().startsWith('[')) return error.stdout
    throw error
  }
}

const spectralResults = spec => {
  const hash = createHash('sha256')
    .update(readFileSync(spec))
    .update(readFileSync(ruleset))
    .digest('hex')
    .slice(0, 16)
  const cached = `${cacheDir}/${basename(spec)}.${hash}.json`
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, 'utf8'))
  const out = run('node', [
    '--max-old-space-size=8192',
    spectralBin,
    'lint',
    spec,
    '-r',
    ruleset,
    '-f',
    'json',
    '-q',
  ])
  mkdirSync(cacheDir, { recursive: true })
  writeFileSync(cached, out)
  return JSON.parse(out)
}

const rustResults = spec => JSON.parse(run(rustBin, ['lint', spec, '--ruleset', ruleset]))

// Out of scope: skmtc-lint does not open URLs. The other problems with
// `$ref`s are about pointers, and about files that cannot be read.
const inScope = r => r.code !== 'invalid-ref' || /^('#|ENOENT|EISDIR)/.test(r.message)

// A file that cannot be read is named with the folder the spec was in when
// Spectral's results were cached.
const withoutFolder = r => ({ ...r, message: r.message.replace(/^(ENOENT.* open ').*\/([^/]*')$/, '$1$2') })

const keyOf = r => `${r.code}\u0000${r.path.join('\u0001')}\u0000${r.severity}`
const rangeOf = r =>
  `${r.range.start.line}:${r.range.start.character}-${r.range.end.line}:${r.range.end.character}`

// Several results can share a rule, path and severity (a oneOf reports one
// per failing branch), so results with the same key are paired by message
// first and only the leftovers count as message differences.
const compare = (expected, actual) => {
  const byKey = new Map()
  for (const a of actual) byKey.set(keyOf(a), [...(byKey.get(keyOf(a)) ?? []), a])
  const take = (key, predicate) => {
    const list = byKey.get(key) ?? []
    const i = list.findIndex(predicate)
    if (i === -1) return undefined
    const [found] = list.splice(i, 1)
    return found
  }
  const missing = []
  const messageDiffs = []
  const rangeDiffs = []
  const unpaired = []
  for (const e of expected) {
    const a = take(keyOf(e), a => a.message === e.message)
    if (!a) {
      unpaired.push(e)
      continue
    }
    if (rangeOf(a) !== rangeOf(e)) rangeDiffs.push({ expected: e, actual: a })
  }
  for (const e of unpaired) {
    const a = take(keyOf(e), () => true)
    if (!a) {
      missing.push(e)
      continue
    }
    messageDiffs.push({ expected: e, actual: a })
    if (rangeOf(a) !== rangeOf(e)) rangeDiffs.push({ expected: e, actual: a })
  }
  return { missing, extra: [...byKey.values()].flat(), messageDiffs, rangeDiffs }
}

const countBy = (results, f) => {
  const counts = new Map()
  for (const r of results) counts.set(f(r), (counts.get(f(r)) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])
}

let mismatches = 0
for (const spec of specs) {
  const expected = spectralResults(spec).filter(inScope).map(withoutFolder)
  const actual = rustResults(spec).map(withoutFolder)
  const { missing, extra, messageDiffs, rangeDiffs } = compare(expected, actual)
  const matched = expected.length - missing.length
  mismatches += missing.length + extra.length + messageDiffs.length + rangeDiffs.length

  console.log(`\n${spec}`)
  console.log(`  spectral ${expected.length}, skmtc-lint ${actual.length}, matched ${matched}`)
  console.log(`  missing ${missing.length}, extra ${extra.length}, message diffs ${messageDiffs.length}, range diffs ${rangeDiffs.length}`)
  for (const [code, n] of countBy(missing, r => r.code).slice(0, 10)) console.log(`    missing  ${String(n).padStart(5)}  ${code}`)
  for (const [code, n] of countBy(extra, r => r.code).slice(0, 10)) console.log(`    extra    ${String(n).padStart(5)}  ${code}`)
  for (const { expected: e, actual: a } of messageDiffs.slice(0, 3))
    console.log(`    message  ${e.code} at ${e.path.join('.')}\n      want: ${e.message}\n      got:  ${a.message}`)
  for (const { expected: e, actual: a } of rangeDiffs.slice(0, 3))
    console.log(`    range    ${e.code} at ${e.path.join('.')}: want ${rangeOf(e)}, got ${rangeOf(a)}`)
}

process.exit(mismatches === 0 ? 0 : 1)
