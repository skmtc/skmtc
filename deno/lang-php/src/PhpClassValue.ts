import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpBlock } from '@/src/PhpBlock.ts'

/** The interfaces of a class, with the keyword before them: ` implements JsonSerializable`. */
class PhpImplements {
  interfaces: List<string>

  constructor(interfaces: string[]) {
    this.interfaces = new List(interfaces)
  }

  toString(): string {
    return this.interfaces.isNothing() ? '' : ` implements ${this.interfaces}`
  }
}

/** Constructor arguments for {@link PhpClassValue}. */
export type PhpClassValueArgs = {
  /** The interfaces that the class implements, as the file names them. */
  interfaces?: string[]
  /** The constructor and the methods. A `Nothing` is an absent member. */
  members: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a class renders after its name: its interfaces and its body.
 *
 * ```php
 *  implements JsonSerializable
 * {
 *     public function __construct(
 *         public string $id,
 *     ) {
 *     }
 * }
 * ```
 *
 * It is the value of a `class` definition, whose identifier renders
 * `final readonly class Order`. The members have a blank line between
 * them. It reads its members when it renders.
 */
export class PhpClassValue {
  interfaces: PhpImplements
  body: PhpBlock

  constructor({ interfaces = [], members }: PhpClassValueArgs) {
    this.interfaces = new PhpImplements(interfaces)
    this.body = new PhpBlock(members, { separator: '\n\n' })
  }

  toString(): string {
    return `${this.interfaces}
${this.body}`
  }
}
