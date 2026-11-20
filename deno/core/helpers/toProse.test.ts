import { assertEquals } from '@std/assert'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { Nothing, nothing } from '@/dsl/Nothing.ts'

Deno.test('toProse gives nothing for text the document leaves out, leaves empty, or fills with whitespace', () => {
  for (const value of [undefined, nothing, '', '  ', '\n\t']) {
    assertEquals(Nothing.is(toProse(value)), true, JSON.stringify(value))
  }
})

Deno.test('toProse keeps text with content as written, whitespace around it included', () => {
  assertEquals(toProse('A user'), 'A user')
  assertEquals(toProse('  A user\n'), '  A user\n')
})

Deno.test('omitNothing gives undefined for nothing, and any other value unchanged', () => {
  // JSON.stringify writes `nothing` as `{}`: a serializer must leave it out.
  assertEquals(JSON.stringify({ description: nothing }), '{"description":{}}')

  assertEquals(omitNothing(nothing), undefined)
  assertEquals(omitNothing('A user'), 'A user')
  assertEquals(omitNothing(''), '')
  assertEquals(omitNothing(null), null)
})
