import { assertEquals } from '@std/assert'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { Nothing, nothing } from '@/dsl/Nothing.ts'
import { Present } from '@/dsl/Nothing.ts'

Deno.test('toProse gives nothing for text the document leaves out, leaves empty, or fills with whitespace', () => {
  for (const value of [undefined, '', '  ', '\n\t']) {
    assertEquals(Nothing.is(toProse(value)), true, JSON.stringify(value))
  }
})

Deno.test('toProse removes the whitespace around a text, and keeps the whitespace inside it', () => {
  assertEquals(toProse('A user'), new Present('A user'))
  assertEquals(toProse('  A user\n'), new Present('A user'))
  assertEquals(toProse('First.\n\n  Second.\r\n'), new Present('First.\n\n  Second.'))
})

Deno.test('omitNothing gives undefined for nothing, and any other value unchanged', () => {
  // JSON.stringify leaves `nothing` out, and writes a `Present` as its value.
  assertEquals(JSON.stringify({ description: nothing, title: new Present('A') }), '{"title":"A"}')

  assertEquals(omitNothing(nothing), undefined)
  assertEquals(omitNothing(new Present('A user')), 'A user')
  assertEquals(omitNothing(new Present('')), '')
  assertEquals(omitNothing(new Present(null)), null)
})
