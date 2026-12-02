import { assertEquals } from '@std/assert'
import { encodeHex } from '@std/encoding/hex'

// The wasm file is a build that nobody can read. `README.md` beside it says
// which build it is, and this test keeps the two together: a new file with
// the old description fails here.

const read = (path: string) => Deno.readFile(new URL(path, import.meta.url))

const readme = new TextDecoder().decode(await read('./README.md'))

const stated = (pattern: RegExp): string => readme.match(pattern)?.[1] ?? ''

Deno.test('skmtc_overlays.wasm is the build that its README describes', async () => {
  const wasm = await read('./skmtc_overlays.wasm')

  assertEquals(wasm.byteLength.toLocaleString('en-US'), stated(/Size: ([\d,]+) bytes/))
  assertEquals(
    encodeHex(await crypto.subtle.digest('SHA-256', wasm)),
    stated(/SHA-256: `([0-9a-f]{64})`/)
  )
})

Deno.test('the module has only the exports that the CLI calls', async () => {
  const module = await WebAssembly.compile(await read('./skmtc_overlays.wasm'))

  // Not the exports of the linter, whose crate reads the documents.
  assertEquals(
    WebAssembly.Module.exports(module).map(({ name }) => name).toSorted(),
    ['alloc', 'apply', 'finish', 'free', 'memory', 'start']
  )
})
