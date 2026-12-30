import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link PhpMethodSet}. */
export type PhpMethodSetArgs = {
  /** The members that the class always has: its constructor. */
  members: (Stringable | Maybe<Stringable>)[]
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
  /** The members, then the methods. Each list holds the array itself, so it has what arrives later. */
  content: List<List>

  constructor({ members, methods }: PhpMethodSetArgs) {
    this.content = new List([new List(members, '\n\n'), new List(methods, '\n\n')], '\n\n')
  }

  toString(): string {
    return `${this.content}`
  }
}
