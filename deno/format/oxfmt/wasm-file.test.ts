import { assertEquals } from '@std/assert'
import { decodeBase64 } from '@std/encoding/base64'
import { encodeHex } from '@std/encoding/hex'
import { compileOxfmt } from '@/src/oxfmt.ts'

// The wasm file is a build that nobody can read. `README.md` beside it says
// which build it is, and this test keeps the two together: a new file with
// the old description fails here.

const read = (path: string) => Deno.readFile(new URL(path, import.meta.url))
const readText = (path: string) => Deno.readTextFile(new URL(path, import.meta.url))

Deno.test('skmtc_oxfmt.wasm is the build that its README describes', async () => {
  const wasm = await read('./skmtc_oxfmt.wasm')
  const readme = await readText('./README.md')
  const stated = (pattern: RegExp): string => readme.match(pattern)?.[1] ?? ''

  assertEquals(wasm.byteLength.toLocaleString('en-US'), stated(/Size: ([\d,]+) bytes/))
  assertEquals(
    encodeHex(await crypto.subtle.digest('SHA-256', wasm)),
    stated(/SHA-256: `([0-9a-f]{64})`/)
  )
})

Deno.test('embedded.ts has the same build as skmtc_oxfmt.wasm', async () => {
  const { gzipped } = await import('./embedded.ts')
  const stream = new Blob([decodeBase64(gzipped)]).stream()
    .pipeThrough(new DecompressionStream('gzip'))

  assertEquals(await new Response(stream).bytes(), await read('./skmtc_oxfmt.wasm'))
  assertEquals(WebAssembly.Module.imports(await compileOxfmt()), [])
})

Deno.test('the notices in the package are those of the crate', async () => {
  assertEquals(
    await readText('./THIRD_PARTY_NOTICES.md'),
    await readText('../../../skmtc-oxfmt/THIRD_PARTY_NOTICES.md')
  )
})
