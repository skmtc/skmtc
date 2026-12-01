// Compares how skmtc-lint and `@stoplight/yaml`, the parser Spectral uses,
// read files: the values in key order, the parser's diagnostics and the
// range of each path. Much faster than running Spectral.
//
// usage: node harness/yaml-compare.mjs [--ranges N] <file> [...]
// A file may be gzipped. `--ranges` caps the paths checked per file, spread
// over the file (default 2000), as each lookup walks the tree in JavaScript.
// Files are also read from stdin, one per line, when none are given.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const args = process.argv.slice(2)
const rangesFlag = args.indexOf('--ranges')
const maxRanges = rangesFlag === -1 ? 2000 : Number(args.splice(rangesFlag, 2)[1])
const files = args.length > 0 ? args : readFileSync(0, 'utf8').trim().split('\n')

const rustBin = fileURLToPath(new URL('../target/release/skmtc-lint', import.meta.url))
const parsers = createRequire(createRequire(import.meta.url).resolve('@stoplight/spectral-parsers'))
const core = createRequire(createRequire(import.meta.url).resolve('@stoplight/spectral-core'))
const { parseWithPointers, getLocationForJsonPath } = parsers('@stoplight/yaml')
const { formatParserDiagnostics } = core('./errorMessages')

// As spectral-parsers calls it.
const options = { ignoreDuplicateKeys: false, mergeKeys: true, preserveKeyOrder: true, attachComments: false }

// As skmtc-lint writes strings.
const escapes = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' }
const quote = text =>
  `"${text.toWellFormed().replace(/["\\\u0000-\u001f]/g, c => escapes[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`

const serialize = value => {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return quote(value)
  if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`
  if (typeof value === 'object') return `{${Object.keys(value).map(k => `${quote(k)}:${serialize(value[k])}`).join(',')}}`
  return String(value)
}

// As Spectral's `_filterParserErrors` sets severities.
const severity = d => (d.message.startsWith('Mapping key must be a string scalar rather than') || d.message.startsWith('Duplicate key') ? 0 : d.severity)
const nowhere = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }
const rangeOf = r => [r.start.line, r.start.character, r.end.line, r.end.character]
const diagnostic = d => JSON.stringify([d.path.map(String), d.message, d.severity, ...rangeOf(d.range)])

const firstDifference = (a, b) => {
  const i = [...a].findIndex((c, i) => c !== b[i])
  const at = Math.max(0, (i === -1 ? Math.min(a.length, b.length) : i) - 60)
  return `\n      want: …${a.slice(at, at + 140)}\n      got:  …${b.slice(at, at + 140)}`
}

const expected = text => {
  try {
    const parsed = parseWithPointers(text, options)
    const diagnostics = formatParserDiagnostics(parsed.diagnostics, null).map(d => diagnostic({ ...d, severity: severity(d) }))
    return { parsed, data: serialize(parsed.data), diagnostics: [...new Set(diagnostics)].sort() }
  } catch (error) {
    return { throws: error }
  }
}

const actual = file => {
  try {
    const out = execFileSync(rustBin, ['tree', file], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] })
    const [data, diagnostics, ranges] = out.split('\n')
    return { data, diagnostics: [...new Set(JSON.parse(diagnostics).map(diagnostic))].sort(), ranges: JSON.parse(ranges) }
  } catch (error) {
    return { throws: error.stderr?.trim() || error.message }
  }
}

const check = (text, file) => {
  const want = expected(text)
  const got = actual(file)
  // Spectral crashes on these, so there are no results to match.
  if (want.throws) return []
  if (got.throws) return [`throws: ${got.throws}`]
  const problems = []
  if (want.data !== got.data) problems.push(`data${firstDifference(want.data, got.data)}`)
  if (want.parsed.ast === undefined) return problems
  const missing = want.diagnostics.filter(d => !got.diagnostics.includes(d))
  const extra = got.diagnostics.filter(d => !want.diagnostics.includes(d))
  if (missing.length + extra.length > 0) problems.push(`diagnostics: missing ${missing.length} ${missing[0] ?? ''}, extra ${extra.length} ${extra[0] ?? ''}`)
  const step = Math.max(1, Math.floor(got.ranges.length / maxRanges))
  const wrong = got.ranges
    .filter((_, i) => i % step === 0)
    // spectral-parsers does not pass `closest` on, and Spectral falls back
    // to `Document.DEFAULT_RANGE`.
    .map(([path, ...range]) => ({ path, range, want: rangeOf(getLocationForJsonPath(want.parsed, path)?.range ?? nowhere) }))
    .filter(r => r.range.join() !== r.want.join())
  if (wrong.length > 0) problems.push(`${wrong.length} ranges, first at ${wrong[0].path.join('.')}: want ${wrong[0].want}, got ${wrong[0].range}`)
  return problems
}

const temporary = mkdtempSync(join(tmpdir(), 'yaml-compare-'))
let different = 0
for (const file of files) {
  const bytes = readFileSync(file)
  const text = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString('utf8')
  const copy = join(temporary, 'spec')
  writeFileSync(copy, text)
  const problems = check(text, copy)
  if (problems.length === 0) continue
  different++
  console.log(`${basename(file)}\n    ${problems.join('\n    ')}`)
}
rmSync(temporary, { recursive: true })
console.log(`${files.length - different} of ${files.length} files read the same`)
process.exit(different === 0 ? 0 : 1)
