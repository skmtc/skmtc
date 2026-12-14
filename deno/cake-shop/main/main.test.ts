import { assertEquals } from '@std/assert'
import { toMainDocuments } from './toMainDocuments.ts'

// A change to `main.3.1.json` or to `main.3.2.additions.json` with no build
// leaves the three forms saying different APIs.
Deno.test('main.3.0.json and main.3.2.json are built from the source', async () => {
  const stale = []

  for (const [name, text] of Object.entries(await toMainDocuments())) {
    const onDisk = await Deno.readTextFile(new URL(name, import.meta.url))

    if (onDisk !== text) {
      stale.push(name)
    }
  }

  assertEquals(stale, [], 'Run "deno task build-main" in deno/cake-shop.')
})
