// Runs Spectral and skmtc-lint on specs that are split into files and reports
// where their results differ, by file, rule, path, severity, message and range.
//
// usage: node harness/compare-files.mjs [--jobs N] [--twice] <folder or root file> [...]
// A folder has an openapi.yaml or openapi.json, see split.mjs. Spectral's
// results are cached in harness/.cache, by all files in the folder. `--twice` only runs Spectral, two more
// times, and reports whether it agrees with itself.
//
// Problems with `$ref`s in other files than the root are compared by message
// only: Spectral has their range, and often their file, wrong.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const here = fileURLToPath(new URL('.', import.meta.url))
const rustBin = fileURLToPath(new URL('../target/release/skmtc-lint', import.meta.url))
const cacheDir = `${here}.cache`
const args = process.argv.slice(2)
const twice = args.includes('--twice')
if (twice) args.splice(args.indexOf('--twice'), 1)
const jobsAt = args.indexOf('--jobs')
const jobs = jobsAt === -1 ? 2 : Number(args.splice(jobsAt, 2)[1])
mkdirSync(cacheDir, { recursive: true })

const output = async (bin, argv) => {
  try {
    return JSON.parse((await run(bin, argv, { maxBuffer: 1 << 30, timeout: 300_000 })).stdout)
  } catch (error) {
    if (typeof error.stdout === 'string' && error.stdout.trim().startsWith('[')) return JSON.parse(error.stdout)
    throw new Error(String(error.stderr || error).split('\n').filter(line => /Error/.test(line))[0] ?? String(error))
  }
}

const filesIn = folder => readdirSync(folder, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).sort()
const roots = new Map(args.filter(a => statSync(a).isFile()).map(a => [dirname(a), a]))
const rootOf = folder => roots.get(folder) ?? ['yaml', 'json'].map(e => join(folder, `openapi.${e}`)).find(existsSync)

// Paths in results, also those in messages, relative to the folder.
const local = (results, folder) => {
  const real = realpathSync(folder)
  return results.map(r => ({ ...r, message: r.message.replaceAll(`${real}/`, '').replaceAll(`${folder}/`, ''), source: relative(real, r.source?.startsWith(folder) ? r.source.replace(folder, real) : (r.source ?? '')) }))
}

const spectral = async folder =>
  local(await output('node', ['--max-old-space-size=4096', `${here}node_modules/.bin/spectral`, 'lint', rootOf(folder), '-r', `${here}oas.spectral.yaml`, '-f', 'json', '-q']), folder)

const cached = async folder => {
  const hash = createHash('sha256').update(readFileSync(`${here}oas.spectral.yaml`))
  for (const file of filesIn(folder)) hash.update(relative(folder, file)).update(readFileSync(file))
  const path = `${cacheDir}/files-${basename(folder)}.${hash.digest('hex').slice(0, 16)}.json`
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'))
  const results = await spectral(folder)
  writeFileSync(path, JSON.stringify(results))
  return results
}

const rangeOf = ({ range: { start, end } }) => `${start.line}:${start.character}-${end.line}:${end.character}`
const isNestedRef = (r, root) => r.code === 'invalid-ref' && r.source !== root
const exactKey = root => r => isNestedRef(r, root) || r.code === 'invalid-ref' ? `invalid-ref|${r.message}` : [r.source, r.code, r.path.join('/'), r.severity, r.message, rangeOf(r)].join('|')

const difference = (from, other, key) => {
  const left = new Map()
  for (const r of other) left.set(key(r), (left.get(key(r)) ?? 0) + 1)
  return from.filter(r => {
    const n = left.get(key(r)) ?? 0
    left.set(key(r), n - 1)
    return n <= 0
  })
}

const totals = { folders: 0, same: 0, expected: 0, actual: 0, missing: 0, extra: 0, failed: 0, otherFiles: 0 }
const report = []
const one = async folder => {
  const root = basename(rootOf(folder))
  const key = exactKey(root)
  try {
    const expected = await cached(folder)
    const actual = twice ? await spectral(folder) : local(await output(rustBin, ['lint', rootOf(folder)]), folder)
    const again = twice ? await spectral(folder) : actual
    const missing = difference(expected, actual, key)
    const extra = [...difference(actual, expected, key), ...(twice ? difference(again, actual, key) : [])]
    totals.folders++
    totals.expected += expected.length
    totals.actual += actual.length
    totals.missing += missing.length
    totals.extra += extra.length
    totals.otherFiles += expected.filter(r => r.source !== root).length
    if (missing.length + extra.length === 0) totals.same++
    else report.push({ folder, missing, extra })
  } catch (error) {
    totals.failed++
    console.log(`failed ${basename(folder)}: ${error.message.slice(0, 200)}`)
  }
}

const queue = args.map(a => (statSync(a).isFile() ? dirname(a) : a))
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length > 0) await one(queue.shift()) }))

for (const { folder, missing, extra } of report.sort((a, b) => a.folder.localeCompare(b.folder))) {
  console.log(`${basename(folder)}: missing ${missing.length}, extra ${extra.length}`)
  const show = (label, list) => list.slice(0, 3).forEach(r => console.log(`   ${label} ${r.source} ${r.code} ${r.path.join('.')} ${rangeOf(r)} | ${r.message.slice(0, 110)}`))
  show('missing', missing)
  show('extra  ', extra)
}
console.log(JSON.stringify(totals))
process.exit(report.length + totals.failed === 0 ? 0 : 1)
