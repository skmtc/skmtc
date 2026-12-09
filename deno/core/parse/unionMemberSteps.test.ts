import { assertEquals } from '@std/assert'
import { toMemberList, toPlacedMembers } from '@/parse/unionMemberSteps.ts'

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
