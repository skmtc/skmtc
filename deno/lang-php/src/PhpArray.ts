import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** Constructor arguments for {@link PhpArrayEntry}. */
export type PhpArrayEntryArgs = {
  /** The key, as the document has it. It is written as a string literal. */
  key: string
  /** The value, as PHP code. */
  value: Stringable
}

/** One entry of an array with string keys: `'shipTo' => $this->shipTo`. */
export class PhpArrayEntry {
  key: string
  value: Stringable

  constructor({ key, value }: PhpArrayEntryArgs) {
    this.key = key
    this.value = value
  }

  toString(): string {
    return `${toStringLiteral(this.key)} => ${this.value}`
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
 * An array with no items renders `[]`. `undefined` and `null` are absent
 * items.
 */
export class PhpArray {
  items: PhpList

  constructor(items: PhpListItem<Stringable>[]) {
    this.items = PhpList.toCommaLines(items)
  }

  toString(): string {
    return this.items.values.length === 0
      ? '[]'
      : `[
${new PhpIndented(this.items)}
]`
  }
}
