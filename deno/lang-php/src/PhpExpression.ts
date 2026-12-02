import type { Stringable } from '@skmtc/core/Stringable'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

/**
 * A value, or `null` when it is not there: `$attributes['note'] ?? null`.
 * PHP does not warn about a key that the array does not have.
 */
export class PhpOrNull {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `${this.value} ?? null`
  }
}

/** Constructor arguments for {@link PhpWhenSet}. */
export type PhpWhenSetArgs = {
  /** The value that is tested: `$attributes['shipTo']`. */
  subject: Stringable
  /** The code that runs when the subject is there and is not `null`. */
  value: Stringable
}

/**
 * A value that is made only when its source is there:
 * `isset($attributes['shipTo']) ? Address::from($attributes['shipTo']) : null`.
 * `isset` is false for a key that is not there and for `null`.
 */
export class PhpWhenSet {
  subject: Stringable
  value: Stringable

  constructor({ subject, value }: PhpWhenSetArgs) {
    this.subject = subject
    this.value = value
  }

  toString(): string {
    return `isset(${this.subject}) ? ${this.value} : null`
  }
}

/** The test that a value is not `null`: `$value !== null`. */
export class PhpIsNotNull {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `${this.value} !== null`
  }
}

/** Constructor arguments for {@link PhpArrowFunction}. */
export type PhpArrowFunctionArgs = {
  parameters: PhpListItem<Stringable>[]
  returnType: Stringable
  /** The one expression of the function. */
  body: Stringable
}

/**
 * A function of one expression, which keeps no `$this`:
 * `static fn (mixed $item): Pet => Pet::from($item)`.
 */
export class PhpArrowFunction {
  parameters: PhpList
  returnType: Stringable
  body: Stringable

  constructor({ parameters, returnType, body }: PhpArrowFunctionArgs) {
    this.parameters = PhpList.toArguments(parameters)
    this.returnType = returnType
    this.body = body
  }

  toString(): string {
    return `static fn (${this.parameters}): ${this.returnType} => ${this.body}`
  }
}
