import { assertEquals } from '@std/assert'
import { Enums } from '../../src/snippets/Enums.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'

Deno.test('Enums - renders string values as inline code', () => {
  const snippet = Enums.from({
    context: toGenerateContext(),
    enums: ['active', 'inactive']
  })

  assertEquals(snippet.toString(), '(`active`, `inactive`)')
})

Deno.test('Enums - renders non-string values via String()', () => {
  const snippet = Enums.from({
    context: toGenerateContext(),
    enums: [1, 2, true]
  })

  assertEquals(snippet.toString(), '(`1`, `2`, `true`)')
})

Deno.test('Enums - renders the empty string for an empty array', () => {
  const snippet = Enums.from({
    context: toGenerateContext(),
    enums: []
  })

  assertEquals(snippet.toString(), '')
})
