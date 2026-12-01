// A minimal Worker around the skmtc-lint wasm build: POST an OpenAPI JSON or
// YAML document, get Spectral-shaped results back. Each request gets a fresh
// instance, so linear memory starts empty and is freed with it.
import wasmModule from './skmtc_lint.wasm'

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response('POST an OpenAPI JSON or YAML document', { status: 405 })
    }
    const source = new Uint8Array(await request.arrayBuffer())
    const instance = await WebAssembly.instantiate(wasmModule)
    const { memory, alloc, lint, free } = instance.exports

    const input = alloc(source.length)
    new Uint8Array(memory.buffer, input, source.length).set(source)
    const output = lint(input, source.length)
    if (output === 0) {
      return new Response('Body is not UTF-8, or nests too deep or grows too large through aliases', { status: 400 })
    }
    const length = new DataView(memory.buffer).getUint32(output, true)
    const json = new TextDecoder().decode(new Uint8Array(memory.buffer, output + 4, length))
    free(output, length + 4)

    return new Response(json, {
      headers: {
        'content-type': 'application/json',
        'x-peak-linear-memory-bytes': String(memory.buffer.byteLength),
      },
    })
  },
}
