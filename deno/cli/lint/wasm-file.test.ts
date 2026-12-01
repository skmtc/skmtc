import { assertEquals } from '@std/assert'
import { encodeHex } from '@std/encoding/hex'

// The wasm file is a build that nobody can read. `README.md` beside it says
// which build it is, and this test keeps the two together: a new file with
// the old description fails here.

const read = (path: string) => Deno.readFile(new URL(path, import.meta.url))

const readme = new TextDecoder().decode(await read('./README.md'))

const stated = (pattern: RegExp): string => readme.match(pattern)?.[1] ?? ''

Deno.test('skmtc_lint.wasm is the build that its README describes', async () => {
  const wasm = await read('./skmtc_lint.wasm')

  assertEquals(wasm.byteLength.toLocaleString('en-US'), stated(/Size: ([\d,]+) bytes/))
  assertEquals(
    encodeHex(await crypto.subtle.digest('SHA-256', wasm)),
    stated(/SHA-256: `([0-9a-f]{64})`/)
  )
})

Deno.test('the notices in the package are those of the crate', async () => {
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

  assertEquals(
    decode(await read('./THIRD_PARTY_NOTICES.md')),
    decode(await read('../../../skmtc-lint/THIRD_PARTY_NOTICES.md'))
  )
})
