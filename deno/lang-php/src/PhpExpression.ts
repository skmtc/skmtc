import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import { PhpCommaLines } from '@/src/PhpCommaLines.ts'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'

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
  parameters: (Stringable | Maybe<Stringable>)[]
  returnType: Stringable
  /** The one expression of the function. */
  body: Stringable
}

/**
 * A function of one expression, which keeps no `$this`:
 * `static fn (mixed $item): Pet => Pet::from($item)`.
 */
export class PhpArrowFunction {
  parameters: List
  returnType: Stringable
  body: Stringable

  constructor({ parameters, returnType, body }: PhpArrowFunctionArgs) {
    this.parameters = new List(parameters)
    this.returnType = returnType
    this.body = body
  }

  toString(): string {
    return `static fn (${this.parameters}): ${this.returnType} => ${this.body}`
  }
}

/**
 * A JSON object from an array: `(object) $this->labels`. `json_encode`
 * writes an empty array as `[]`, and an empty object as `{}`.
 */
export class PhpObjectCast {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `(object) ${this.value}`
  }
}

/** An error where an expression stands: `throw new \UnexpectedValueException('…')`. */
export class PhpThrow {
  error: Stringable

  constructor(error: Stringable) {
    this.error = error
  }

  toString(): string {
    return `throw ${this.error}`
  }
}

/** Constructor arguments for {@link PhpMatchArm}. */
export type PhpMatchArmArgs = {
  /** The value that the subject is compared with, as PHP code. With none, the arm is `default`. */
  pattern?: Stringable
  /** The value of the `match` for this arm. */
  value: Stringable
}

/** One arm of a `match`: `'cat' => Cat::from($item)`, or `default => …`. */
export class PhpMatchArm {
  pattern: Stringable
  value: Stringable

  constructor({ pattern = 'default', value }: PhpMatchArmArgs) {
    this.pattern = pattern
    this.value = value
  }

  toString(): string {
    return `${this.pattern} => ${this.value}`
  }
}

/** Constructor arguments for {@link PhpMatch}. */
export type PhpMatchArgs = {
  /** The value that each arm is compared with. */
  subject: Stringable
  arms: (PhpMatchArm | Maybe<PhpMatchArm>)[]
}

/**
 * A `match`, with one arm on each line. PHP compares the subject with each
 * pattern by `===`, and a subject that no arm takes is an
 * `\UnhandledMatchError`, so give it a `default` arm.
 *
 * ```php
 * match ($item['kind'] ?? null) {
 *     'cat' => Cat::from($item),
 *     'dog' => Dog::from($item),
 *     default => throw new \UnexpectedValueException('…'),
 * }
 * ```
 */
export class PhpMatch {
  subject: Stringable
  arms: PhpIndented

  constructor({ subject, arms }: PhpMatchArgs) {
    this.subject = subject
    this.arms = new PhpIndented(new PhpCommaLines(arms))
  }

  toString(): string {
    return `match (${this.subject}) {
${this.arms}
}`
  }
}
