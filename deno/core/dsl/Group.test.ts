import { assertEquals } from '@std/assert'
import { Group } from '@/dsl/Group.ts'
import { List } from '@/dsl/List.ts'
import { Nothing, nothing } from '@/dsl/Nothing.ts'
import type { Stringable } from '@/dsl/Stringable.ts'

Deno.test('Group writes the bookends around the present items', () => {
  assertEquals(`${Group.from(new List(['a', nothing, 'b']), '(', ')')}`, '(a, b)')
})

Deno.test('Group.from gives nothing for a list with no present item', () => {
  // Empty bookends, such as `()`, are never written.
  assertEquals(Nothing.is(Group.from(new List([]), '(', ')')), true)
  assertEquals(Nothing.is(Group.from(new List([nothing, new List([nothing])]), '[', ']')), true)
})

Deno.test('a parent List drops an absent Group with its separator', () => {
  const empty = Group.from(new List([nothing]), '(', ')')

  assertEquals(`${new List<Stringable>(['string', empty, 'required'], ' ')}`, 'string required')
})

Deno.test('Group keeps the separator of its list', () => {
  assertEquals(`${Group.from(new List(['a', 'b'], ' | '), '<', '>')}`, '<a | b>')
})
