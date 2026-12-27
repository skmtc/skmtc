import { assertEquals, assertThrows } from '@std/assert'
import { type FormatterInstance, toRenewed } from '@/src/wasm.ts'

/** Counts the instances. Each holds as many MB as its largest file has characters. */
const toCounted = () => {
  const counter = { instances: 0 }
  const toInstance = (): FormatterInstance => {
    counter.instances++
    const held = { megabytes: 0 }
    return {
      toMemory: () => held.megabytes * 1024 * 1024,
      formatText: ({ content }) => {
        if (content === 'fail') throw new Error('out of stack')
        held.megabytes = Math.max(held.megabytes, content.length)
        return content
      }
    }
  }
  return { counter, formatText: toRenewed(toInstance) }
}

Deno.test('toRenewed - keeps an instance, and leaves one that failed or that holds much memory', () => {
  const { counter, formatText } = toCounted()

  formatText({ path: 'a.ts', content: 'small' })
  formatText({ path: 'b.ts', content: 'small' })
  assertEquals(counter.instances, 1)

  assertThrows(() => formatText({ path: 'c.ts', content: 'fail' }))
  formatText({ path: 'd.ts', content: 'small' })
  assertEquals(counter.instances, 2)

  assertEquals(formatText({ path: 'e.ts', content: 'x'.repeat(17) }).length, 17)
  formatText({ path: 'f.ts', content: 'small' })
  assertEquals(counter.instances, 3)
})

Deno.test('toRenewed - leaves an instance that has formatted 500,000 characters', () => {
  const counter = { instances: 0 }
  const formatText = toRenewed(() => {
    counter.instances++
    return { formatText: ({ content }) => content }
  })
  const content = 'x'.repeat(200_000)

  for (const path of ['a.go', 'b.go']) formatText({ path, content })
  assertEquals(counter.instances, 1)

  for (const path of ['c.go', 'd.go']) formatText({ path, content })
  assertEquals(counter.instances, 2)

  formatText({ path: 'e.go', content })
  assertEquals(counter.instances, 3)
})

Deno.test('toRenewed - throws at once when the formatter does not start', () => {
  assertThrows(() =>
    toRenewed(() => {
      throw new Error('out of memory')
    })
  )
})
