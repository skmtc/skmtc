import type { Maybe } from '@skmtc/core/Nothing'
import { PhpCommaLines } from '@/src/PhpCommaLines.ts'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'
import { PhpString } from '@/src/PhpString.ts'

/** Constructor arguments for {@link PhpArrayEntry}. */
export type PhpArrayEntryArgs = {
  /** The key, as the document has it. It is written as a string literal. */
  key: string
  /** The value, as PHP code. */
  value: Stringable
}

/** One entry of an array with string keys: `'shipTo' => $this->shipTo`. */
export class PhpArrayEntry {
  key: PhpString
  value: Stringable

  constructor({ key, value }: PhpArrayEntryArgs) {
    this.key = new PhpString(key)
    this.value = value
  }

  toString(): string {
    return `${this.key} => ${this.value}`
  }
}

/**
 * The entries of another array inside an array: `...$extra`. PHP 8.1 and
 * later spread an array with string keys.
 */
export class PhpSpread {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `...${this.value}`
  }
}

/**
 * An array, with one item on each line and a comma after each.
 *
 * ```php
 * [
 *     'id' => $this->id,
 *     'note' => $this->note,
 * ]
 * ```
 *
 * An array with no items renders `[]`. A `Nothing` is an absent
 * item.
 */
export class PhpArray {
  items: PhpCommaLines

  constructor(items: (Stringable | Maybe<Stringable>)[]) {
    this.items = new PhpCommaLines(items)
  }

  toString(): string {
    return this.items.isNothing() ? '[]' : `[
${new PhpIndented(this.items)}
]`
  }
}
