import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftList } from '@/src/SwiftList.ts'

/**
 * The members that a type gets while the engine generates: the methods
 * of a service, with a blank line between them.
 *
 * ```swift
 * public func getApiPets(…) async throws -> [Pet] { … }
 *
 * public func createApiPets(…) async throws -> Pet { … }
 * ```
 *
 * It is one member of the {@link import('@/src/SwiftTypeBody.ts').SwiftTypeBody}
 * of an Index, after the members that the type always has. It reads
 * `members` when it renders, so give it the `definitions` array of the
 * Index itself: the members arrive after the constructor.
 */
export class SwiftMemberSet {
  members: Stringable[]

  constructor(members: Stringable[]) {
    this.members = members
  }

  toString(): string {
    return `${SwiftList.toParagraphs(this.members)}`
  }
}
