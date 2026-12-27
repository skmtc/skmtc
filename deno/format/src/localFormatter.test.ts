import { assertEquals } from '@std/assert'
import { localFormatter } from '@/src/localFormatter.ts'
import { toRenewed } from '@/src/wasm.ts'

Deno.test('localFormatter - a formatter that does not start gives one warning, and the next run tries again', async () => {
  const state = { starts: 0 }
  const load = () =>
    Promise.resolve().then(() =>
      toRenewed(() => {
        state.starts++
        if (state.starts === 1) throw new Error('out of memory')
        return { formatText: ({ content }) => content.trim() }
      })
    )
  const format = localFormatter([{ name: 'gofmt', extensions: ['.go'], load }])
  const files = { 'a.go': ' a', 'b.go': ' b' }

  assertEquals(await format({ files }), {
    files: {},
    warnings: [{ message: 'Could not load the formatter: out of memory (2 .go files)' }]
  })
  assertEquals(await format({ files }), { files: { 'a.go': 'a', 'b.go': 'b' }, warnings: [] })
})
