// POSTs specs to a running Worker (`worker/`) and checks that the results,
// in order, equal the native build's. Exits 1 if any spec fails or differs.
//
// Reports the round-trip time, which includes the upload, and the peak wasm
// linear memory from the Worker's response header.
//
// usage: node harness/worker-check.mjs <worker url> <spec.json> [...]
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const [url, ...specs] = process.argv.slice(2)
if (specs.length === 0) {
  console.error('usage: node harness/worker-check.mjs <worker url> <spec.json> [...]')
  process.exit(2)
}
const rustBin = fileURLToPath(new URL('../target/release/skmtc-lint', import.meta.url))

// `lint` exits 1 when it finds errors; that is a normal result here.
const nativeLint = spec => {
  try {
    return execFileSync(rustBin, ['lint', spec], { encoding: 'utf8', maxBuffer: 1 << 30 })
  } catch (error) {
    if (typeof error.stdout === 'string' && error.stdout.trim().startsWith('[')) return error.stdout
    throw error
  }
}

// The Worker has no file name, so `source` is the one field that differs.
const withoutSource = ({ source: _, ...result }) => result

const check = async spec => {
  const body = readFileSync(spec)
  const started = performance.now()
  const response = await fetch(url, { method: 'POST', body })
  const text = await response.text()
  const roundTripMs = Math.round(performance.now() - started)
  const row = { spec: basename(spec), sourceMB: (body.length / 2 ** 20).toFixed(1), status: response.status, roundTripMs }
  if (!response.ok) return { ...row, same: false, body: text.slice(0, 200) }

  const results = JSON.parse(text).map(withoutSource)
  return {
    ...row,
    results: results.length,
    same: isDeepStrictEqual(results, JSON.parse(nativeLint(spec)).map(withoutSource)),
    peakLinearMemoryMB: (Number(response.headers.get('x-peak-linear-memory-bytes')) / 2 ** 20).toFixed(1),
  }
}

// One request at a time: concurrent requests can share an isolate, and then
// its memory.
const failures = []
for (const spec of specs) {
  const row = await check(spec)
  console.log(JSON.stringify(row))
  if (!row.same) failures.push(row.spec)
}
console.log(`${specs.length - failures.length} of ${specs.length} equal the native results`)
process.exit(failures.length === 0 ? 0 : 1)
