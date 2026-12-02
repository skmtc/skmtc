import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import type { SwiftListItem } from '@/src/SwiftList.ts'

/** Constructor arguments for {@link SwiftExtension}. */
export type SwiftExtensionArgs = {
  /** The type that gets the members: `APIClient`. */
  type: string
  /** The members, with a blank line between them. */
  members: SwiftListItem<Stringable>[]
}

/**
 * An extension: members that a type gets outside its own declaration.
 *
 * ```swift
 * extension APIClient {
 *     public var pets: PetsService { PetsService(client: self) }
 * }
 * ```
 */
export class SwiftExtension {
  type: string
  members: SwiftBlock

  constructor({ type, members }: SwiftExtensionArgs) {
    this.type = type
    this.members = new SwiftBlock(members, { separator: '\n\n' })
  }

  toString(): string {
    return `extension ${this.type} ${this.members}`
  }
}
