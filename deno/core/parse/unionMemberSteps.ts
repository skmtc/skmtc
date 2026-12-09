/**
 * The steps from a union to each of its members, as the document has them.
 *
 * The parser takes a `null` member out of a union, and reads a union in a
 * union as one union. The index of a member in the list that it parses is
 * then not its index in the document. A trail from that index can be the
 * pointer of another schema of the document. Each list that the parser makes
 * from the members of a union keeps the steps of its members here, and
 * `toUnion` gives each member the trail of its steps.
 */

/**
 * A member of a union, and the steps from the union to it: `['1']`, or
 * `['1', 'anyOf', '0']` in a union in the union. A member that a merge makes
 * from a member of each of two unions has the steps of the two: `['2', '1']`.
 */
export type PlacedMember<Member> = {
  member: Member
  steps: string[]
}

/** The steps of each member of a list that the parser made, by that list. */
const madeSteps = new WeakMap<readonly unknown[], string[][]>()

/**
 * Each member of `members` with its steps. A list of the document has no
 * steps here: the step of a member is then its index.
 */
export const toPlacedMembers = <Member>(members: readonly Member[]): PlacedMember<Member>[] => {
  const steps = madeSteps.get(members)

  return members.map((member, index) => ({ member, steps: steps?.[index] ?? [`${index}`] }))
}

/** The members of `placed` as a list that keeps their steps. */
export const toMemberList = <Member>(placed: readonly PlacedMember<Member>[]): Member[] => {
  const members = placed.map(({ member }) => member)

  madeSteps.set(
    members,
    placed.map(({ steps }) => steps)
  )

  return members
}
