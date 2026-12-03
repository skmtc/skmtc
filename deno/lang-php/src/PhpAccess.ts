import type { Stringable } from '@skmtc/core/Stringable'
import { PhpString } from '@/src/PhpString.ts'

/** Constructor arguments for {@link PhpPropertyAccess}. */
export type PhpPropertyAccessArgs = {
  /** The object that has the property. Defaults to `$this`. */
  object?: Stringable
  /** The name of the property, with no `$`. */
  name: string
}

/** A property of an object where code reads it: `$this->shipTo`. */
export class PhpPropertyAccess {
  object: Stringable
  name: string

  constructor({ object = '$this', name }: PhpPropertyAccessArgs) {
    this.object = object
    this.name = name
  }

  toString(): string {
    return `${this.object}->${this.name}`
  }
}

/** Constructor arguments for {@link PhpArrayAccess}. */
export type PhpArrayAccessArgs = {
  /** The array, as PHP code: `$attributes`. */
  array: Stringable
  /** The key, as the document has it. It is written as a string literal. */
  key: string
}

/** The value of a string key of an array: `$attributes['ship_to']`. */
export class PhpArrayAccess {
  array: Stringable
  key: PhpString

  constructor({ array, key }: PhpArrayAccessArgs) {
    this.array = array
    this.key = new PhpString(key)
  }

  toString(): string {
    return `${this.array}[${this.key}]`
  }
}
