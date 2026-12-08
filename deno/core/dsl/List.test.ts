import { assertEquals } from '@std/assert'
import { List } from '@/dsl/List.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'

Deno.test('List joins items with ", " by default', () => {
  assertEquals(`${new List(['a', 'b', 'c'])}`, 'a, b, c')
})

Deno.test('List joins items with the separator it is given', () => {
  assertEquals(`${new List(['a', 'b'], '\n')}`, 'a\nb')
})

Deno.test('List drops an absent item and its separator', () => {
  assertEquals(`${new List([nothing, 'a', nothing, 'b', nothing])}`, 'a, b')
})

Deno.test('List keeps an empty string with its separator', () => {
  // `''` is a value. Only `Nothing` says that an item is absent.
  assertEquals(`${new List(['a', '', 'b'])}`, 'a, , b')
})

Deno.test('List drops an inner List that has no present item, with its separator', () => {
  const inner = new List([nothing, nothing])

  assertEquals(`${new List(['a', inner, 'b'])}`, 'a, b')
})

Deno.test('List keeps an inner List that has a present item', () => {
  const inner = new List(['x', nothing, 'y'], ' | ')

  assertEquals(`${new List(['a', inner])}`, 'a, x | y')
})

Deno.test('List isNothing is true only when no item is present', () => {
  assertEquals(new List([]).isNothing(), true)
  assertEquals(new List([nothing, new List([nothing])]).isNothing(), true)
  assertEquals(new List([nothing, '']).isNothing(), false)
})

Deno.test('List decides presence without rendering an item', () => {
  // Presence comes from structure. An item that renders '' but is not
  // Nothing is present, and toString() is never called to find out.
  let renders = 0
  const counted = {
    toString: () => {
      renders++
      return ''
    }
  }
  const list = new List([counted])

  assertEquals(list.isNothing(), false)
  assertEquals(renders, 0)
})

Deno.test('a List with no present item renders an empty string', () => {
  assertEquals(`${new List([nothing, new List([])])}`, '')
})

Deno.test('List.from maps each value to an item', () => {
  assertEquals(`${List.from(new Present(['a', 'b']), value => `\`${value}\``)}`, '`a`, `b`')
})

Deno.test('List.from gives an empty list for absent values', () => {
  // An empty list is absent, so a parent List drops it.
  const absent = List.from(nothing, (value: string) => value)

  assertEquals([absent.isNothing(), `${new List(['a', absent, 'b'])}`], [true, 'a, b'])
})

Deno.test('List.from leaves out a value whose item is nothing, and keeps the separator', () => {
  const list = List.from(new Present([1, 2, 3]), value => (value === 2 ? nothing : `${value}`), ' | ')

  assertEquals(`${list}`, '1 | 3')
})
