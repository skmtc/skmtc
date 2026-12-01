// Loads the wasm build, parses a spec inside it, and reports the size of wasm
// linear memory afterwards. Linear memory never shrinks, so this is the peak
// the parse needed: the number to hold against Workers' 128 MB limit.
//
// usage: node harness/wasm-memory.mjs <spec.json>
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const specPath = process.argv[2]
if (!specPath) {
  console.error('usage: node harness/wasm-memory.mjs <spec.json>')
  process.exit(2)
}

const wasmPath = fileURLToPath(
  new URL('../target/wasm32-unknown-unknown/release/skmtc_lint.wasm', import.meta.url),
)
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath))
const { memory, alloc, parse } = instance.exports

const source = readFileSync(specPath)
const before = memory.buffer.byteLength
const ptr = alloc(source.length)
new Uint8Array(memory.buffer, ptr, source.length).set(source)

const started = performance.now()
const nodes = parse(ptr, source.length)
const ms = performance.now() - started

if (nodes < 0n) {
  console.error(nodes === -1n ? 'invalid UTF-8' : 'invalid JSON')
  process.exit(1)
}

const mb = bytes => (bytes / 1024 / 1024).toFixed(1)
console.log(
  JSON.stringify({
    sourceMB: mb(source.length),
    nodes: Number(nodes),
    linearMemoryBeforeMB: mb(before),
    linearMemoryPeakMB: mb(memory.buffer.byteLength),
    parseMs: Number(ms.toFixed(1)),
  }),
)
