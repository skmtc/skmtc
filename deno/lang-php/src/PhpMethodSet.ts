import type { Stringable } from '@skmtc/core/Stringable'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

/** Constructor arguments for {@link PhpMethodSet}. */
export type PhpMethodSetArgs = {
  /** The members that the class always has: its constructor. */
  members: PhpListItem<Stringable>[]
  /** The methods of the class: the `definitions` of its Index. */
  methods: Stringable[]
}

/**
 * The members of a class that gets its methods from an Index: the members
 * that it always has, and then each method, with a blank line between
 * them.
 *
 * ```php
 * public function __construct(
 *     private Transport $transport,
 * ) {
 * }
 *
 * public function getApiPets(…): array
 * {
 *     …
 * }
 * ```
 *
 * It is the one member of the {@link import('@/src/PhpClassValue.ts').PhpClassValue}
 * of an Index. It reads `methods` when it renders, so give it the array of
 * the Index itself: the methods arrive after the constructor.
 */
export class PhpMethodSet {
  members: PhpListItem<Stringable>[]
  methods: Stringable[]

  constructor({ members, methods }: PhpMethodSetArgs) {
    this.members = members
    this.methods = methods
  }

  toString(): string {
    return `${PhpList.toParagraphs([...this.members, ...this.methods])}`
  }
}
