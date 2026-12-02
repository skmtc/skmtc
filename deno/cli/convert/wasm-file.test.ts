import { assertEquals } from '@std/assert'
import { encodeHex } from '@std/encoding/hex'

// The wasm file is a build that nobody can read. `README.md` beside it says
// which build it is, and this test keeps the two together: a new file with
// the old description fails here.

const read = (path: string) => Deno.readFile(new URL(path, import.meta.url))

const readme = new TextDecoder().decode(await read('./README.md'))

const stated = (pattern: RegExp): string => readme.match(pattern)?.[1] ?? ''

Deno.test('skmtc_convert.wasm is the build that its README describes', async () => {
  const wasm = await read('./skmtc_convert.wasm')

  assertEquals(wasm.byteLength.toLocaleString('en-US'), stated(/Size: ([\d,]+) bytes/))
  assertEquals(
    encodeHex(await crypto.subtle.digest('SHA-256', wasm)),
    stated(/SHA-256: `([0-9a-f]{64})`/)
  )
})

Deno.test('the module has only the exports that the CLI calls', async () => {
  const module = await WebAssembly.compile(await read('./skmtc_convert.wasm'))

  // Not the exports of the overlays and of the linter, whose crates give
  // this one its value and its readers.
  assertEquals(
    WebAssembly.Module.exports(module).map(({ name }) => name).toSorted(),
    ['alloc', 'convert', 'finish', 'free', 'memory', 'start']
  )
})
