/**
 * The steps from a union to each of its members, as the document has them.
 *
 * The parser takes a `null` member out of a union, and reads a union in a
 * union as one union. The index of a member in the list that it parses is
 * then not its index in the document. A trail from that index can be the
 * pointer of another schema of the document. Each list that the parser makes
 * from the members of a union keeps the steps of its members here, and
 * `toUnion` gives each member the trail of its steps.
 *
 * A member that the merge changed is not the schema at those steps, so it
 * has one more step ({@link withMergedSteps}).
 */

import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'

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

type GroupType = 'oneOf' | 'anyOf'

/** Arguments for {@link toMemberAt}. */
type ToMemberAtArgs = {
  members: readonly unknown[]
  steps: readonly string[]
  groupType: GroupType
}

/** The member that `steps` lead to from the list `members`, also in a union in the union. No member when they lead to none. */
const toMemberAt = ({ members, steps, groupType }: ToMemberAtArgs): unknown => {
  const placed = toPlacedMembers(members).find(({ steps: own }) => own.every((step, index) => step === steps[index]))

  if (placed === undefined || placed.steps.length === steps.length) {
    return placed?.member
  }

  const inner = isPlainObject(placed.member) ? placed.member[groupType] : undefined

  return steps[placed.steps.length] === groupType && Array.isArray(inner)
    ? toMemberAt({ members: inner, steps: steps.slice(placed.steps.length + 1), groupType })
    : undefined
}

/** Arguments for {@link withMergedSteps}. */
type WithMergedStepsArgs<Member> = {
  /** The members of the union after the merge. */
  merged: readonly Member[]
  /** The members of the union before the merge. */
  written: readonly unknown[]
  groupType: GroupType
}

/**
 * The first step of a member that the merge changed. The trail of the union
 * leads to a list, and a list has no key `merged`. So no pointer of the
 * document starts with the trail of such a member, and neither does a trail
 * that the parser makes for a schema of the document.
 */
export const MERGED_STEP = 'merged'

/**
 * The list `merged`, with {@link MERGED_STEP} before the steps of each member
 * that the merge changed: `['merged', '1']`. The keywords next to a union are
 * merged into each member, and so is the `allOf` of a member. Such a member
 * is a new schema, and so are the schemas below it. With the trail of its
 * steps, they would have the pointers of the schemas that the document has
 * there. A member that is equal to the one at its steps in `written` keeps
 * its steps.
 */
export const withMergedSteps = <Member>({ merged, written, groupType }: WithMergedStepsArgs<Member>): Member[] =>
  toMemberList(
    toPlacedMembers(merged).map(({ member, steps }) => ({
      member,
      steps: isDeepEqual(member, toMemberAt({ members: written, steps, groupType })) ? steps : [MERGED_STEP, ...steps]
    }))
  )
