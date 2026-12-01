// Lints a spec inside the wasm build and reports the time, the peak wasm
// linear memory (what Workers' 128 MB limit counts) and whether the results
// match the native build's.
//
// usage: node harness/wasm-lint.mjs <spec.json>
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const specPath = process.argv[2]
const root = fileURLToPath(new URL('..', import.meta.url))
const { instance } = await WebAssembly.instantiate(readFileSync(`${root}target/wasm32-unknown-unknown/release/skmtc_lint.wasm`))
const { memory, alloc, lint, free } = instance.exports

const source = readFileSync(specPath)
const ptr = alloc(source.length)
new Uint8Array(memory.buffer, ptr, source.length).set(source)

const started = performance.now()
const out = lint(ptr, source.length)
const ms = performance.now() - started
if (out === 0) {
  console.error('not UTF-8 JSON')
  process.exit(1)
}
const length = new DataView(memory.buffer).getUint32(out, true)
const json = new TextDecoder().decode(new Uint8Array(memory.buffer, out + 4, length))
free(out, length + 4)

const results = JSON.parse(json)
let native
try {
  native = execFileSync(`${root}target/release/skmtc-lint`, ['lint', specPath], { encoding: 'utf8', maxBuffer: 1 << 30 })
} catch (error) {
  native = error.stdout
}
const key = r => `${r.code}|${r.path.join('.')}|${r.message}|${JSON.stringify(r.range)}`
const nativeKeys = new Set(JSON.parse(native).map(key))
const same = results.length === nativeKeys.size && results.every(r => nativeKeys.has(key(r)))

console.log(
  JSON.stringify({
    sourceMB: (source.length / 2 ** 20).toFixed(1),
    results: results.length,
    sameAsNative: same,
    lintMs: Math.round(ms),
    peakLinearMemoryMB: (memory.buffer.byteLength / 2 ** 20).toFixed(1),
  }),
)
