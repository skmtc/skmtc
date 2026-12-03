import { assertEquals, assertNotEquals } from '@std/assert'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasBase } from '@/types/OasBase.ts'

const at = (...frames: string[]): OasBase =>
  new OasBase({ currentStackTrail: new StackTrail(frames) })

Deno.test('StackTrail - fromEnd(toEnd()) gives a trail with the same frames', () => {
  const trail = new StackTrail(['components', 'schemas', 'Pet'])

  assertEquals(StackTrail.fromEnd(trail.toEnd()).stackTrail, ['components', 'schemas', 'Pet'])
  assertEquals(StackTrail.fromEnd(StackTrail.empty().toEnd()).isEmpty(), true)
})

Deno.test('StackTrail - fromEnd gives a new trail: changing it leaves the source as it was', () => {
  const trail = new StackTrail(['components', 'schemas'])
  const copy = StackTrail.fromEnd(trail.toEnd())

  copy.append('Pet')

  assertEquals(trail.stackTrail, ['components', 'schemas'])
  assertEquals(copy.stackTrail, ['components', 'schemas', 'Pet'])
})

Deno.test('StackTrail - fromEnd takes only what toEnd gives', () => {
  // @ts-expect-error A hand-built frame is not a TrailEnd: its depth is never checked.
  StackTrail.fromEnd({ frame: 'Pet', parent: undefined, depth: 5 })
})

Deno.test('OasBase - keeps the position of the trail it is made at', () => {
  assertEquals(at('components', 'schemas', 'Pet').stackTrail.stackTrail, [
    'components',
    'schemas',
    'Pet'
  ])
})

Deno.test('OasBase - a node made with no trail has the empty trail', () => {
  assertEquals(new OasBase().stackTrail.isEmpty(), true)
  assertEquals(new OasBase({ currentStackTrail: undefined }).stackTrail.isEmpty(), true)
})

Deno.test('OasBase - a later change to the trail it was made at does not move the node', () => {
  const trail = new StackTrail(['components', 'schemas', 'Pet'])
  const node = new OasBase({ currentStackTrail: trail })

  trail.append('properties')

  assertEquals(node.stackTrail.stackTrail, ['components', 'schemas', 'Pet'])
})

Deno.test('OasBase - a change to the trail a read gives does not move the node', () => {
  const node = at('components', 'schemas', 'Pet')

  node.stackTrail.append('properties')

  assertEquals(node.stackTrail.stackTrail, ['components', 'schemas', 'Pet'])
})

Deno.test(
  'OasBase - the setter copies a position, and a later change to its source does not move the node',
  () => {
    const node = at('components', 'schemas', 'Pet')
    const source = new StackTrail(['components', 'schemas', 'Owner'])

    node.stackTrail = source
    source.append('properties')

    assertEquals(node.stackTrail.stackTrail, ['components', 'schemas', 'Owner'])
  }
)

Deno.test('OasBase - assertEquals sees the position of a node', () => {
  assertEquals(at('components', 'schemas', 'Pet'), at('components', 'schemas', 'Pet'))
  assertNotEquals(at('components', 'schemas', 'Pet'), at('components', 'schemas', 'Owner'))
})

Deno.test('StackTrail - a trail end inspects as its trail on one line', () => {
  assertEquals(
    Deno.inspect(new StackTrail(['components', 'schemas', 'Pet']).toEnd()),
    'TrailFrame(components:schemas:Pet)'
  )
})
