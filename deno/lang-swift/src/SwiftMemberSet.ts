import { List } from '@skmtc/core/List'
import type { Stringable } from '@skmtc/core/Stringable'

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
  /** The list holds the array itself, so it has each member that arrives later. */
  members: List

  constructor(members: Stringable[]) {
    this.members = new List(members, '\n\n')
  }

  toString(): string {
    return `${this.members}`
  }
}
