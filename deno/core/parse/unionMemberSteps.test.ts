import { assertEquals } from '@std/assert'
import { toMemberList, toPlacedMembers, withMergedSteps } from '@/parse/unionMemberSteps.ts'

Deno.test('a list of the document: the step of a member is its index', () => {
  assertEquals(toPlacedMembers(['a', 'b']), [
    { member: 'a', steps: ['0'] },
    { member: 'b', steps: ['1'] }
  ])
})

Deno.test('a list that the parser made keeps the steps of its members', () => {
  const [, second, third] = toPlacedMembers(['null', 'a', 'b'])
  const members = toMemberList([second, third].filter(placed => placed !== undefined))

  assertEquals(members, ['a', 'b'])
  assertEquals(toPlacedMembers(members), [
    { member: 'a', steps: ['1'] },
    { member: 'b', steps: ['2'] }
  ])
})

Deno.test('a member that the merge did not change keeps its steps, also in a union in the union', () => {
  const written = [{ oneOf: [{ title: 'a' }, { title: 'b' }] }, { title: 'c' }]
  const merged = toMemberList([
    { member: { title: 'a' }, steps: ['0', 'oneOf', '0'] },
    { member: { title: 'b' }, steps: ['0', 'oneOf', '1'] },
    { member: { title: 'c' }, steps: ['1'] }
  ])

  assertEquals(
    toPlacedMembers(withMergedSteps({ merged, written, groupType: 'oneOf' })).map(({ steps }) => steps),
    [['0', 'oneOf', '0'], ['0', 'oneOf', '1'], ['1']]
  )
})

Deno.test('a member that the merge changed has the first step `merged`', () => {
  const written = [{ oneOf: [{ title: 'a' }, { title: 'b' }] }, { title: 'c' }]
  const merged = toMemberList([
    { member: { title: 'a', type: 'object' }, steps: ['0', 'oneOf', '0'] },
    { member: { title: 'b' }, steps: ['0', 'oneOf', '1'] },
    { member: { title: 'c', type: 'object' }, steps: ['1'] }
  ])

  assertEquals(
    toPlacedMembers(withMergedSteps({ merged, written, groupType: 'oneOf' })).map(({ steps }) => steps),
    [['merged', '0', 'oneOf', '0'], ['0', 'oneOf', '1'], ['merged', '1']]
  )
})

Deno.test('a member with steps that lead to no member of the union is a merged member', () => {
  // The steps of a member that a merge made from a member of each of two unions.
  const merged = toMemberList([{ member: { title: 'a' }, steps: ['1', '0'] }])

  assertEquals(
    toPlacedMembers(withMergedSteps({ merged, written: [{ title: 'a' }, { title: 'a' }], groupType: 'anyOf' })).map(({ steps }) => steps),
    [['merged', '1', '0']]
  )
})
