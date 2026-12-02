import type { Stringable } from '@skmtc/core/Stringable'
import { PhpBlock } from '@/src/PhpBlock.ts'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

/** The interfaces of a class, with the keyword before them: ` implements JsonSerializable`. */
class PhpImplements {
  interfaces: PhpList<string>

  constructor(interfaces: string[]) {
    this.interfaces = PhpList.toArguments(interfaces)
  }

  toString(): string {
    return this.interfaces.values.length === 0 ? '' : ` implements ${this.interfaces}`
  }
}

/** Constructor arguments for {@link PhpClassValue}. */
export type PhpClassValueArgs = {
  /** The interfaces that the class implements, as the file names them. */
  interfaces?: string[]
  /** The constructor and the methods. `undefined` and `null` are absent members. */
  members: PhpListItem<Stringable>[]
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
