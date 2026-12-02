import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'
import { PhpList, type PhpListItem } from '@/src/PhpList.ts'

/** Constructor arguments for {@link PhpNamedArgument}. */
export type PhpNamedArgumentArgs = {
  /** The name of the parameter, with no `$`. */
  name: string
  /** The value, as PHP code. */
  value: Stringable
}

/**
 * An argument that names its parameter: `note: $data['note'] ?? null`.
 * The order of named arguments is free, so a call does not depend on the
 * order of the parameters.
 */
export class PhpNamedArgument {
  name: string
  value: Stringable

  constructor({ name, value }: PhpNamedArgumentArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name}: ${this.value}`
  }
}

/** Constructor arguments for {@link PhpCall}. */
export type PhpCallArgs = {
  /** What is called: `new self`, `array_filter`, `Pet::fromArray`. */
  callee: Stringable
  arguments: PhpListItem<Stringable>[]
}

/**
 * A call with one argument on each line and a comma after each.
 *
 * ```php
 * new self(
 *     id: $data['id'],
 *     note: $data['note'] ?? null,
 * )
 * ```
 *
 * A call with no arguments renders `new self()`. Write a short call on
 * one line in the template of the producer that makes it.
 */
export class PhpCall {
  callee: Stringable
  arguments: PhpList

  constructor({ callee, arguments: items }: PhpCallArgs) {
    this.callee = callee
    this.arguments = PhpList.toCommaLines(items)
  }

  toString(): string {
    return this.arguments.values.length === 0
      ? `${this.callee}()`
      : `${this.callee}(
${new PhpIndented(this.arguments)}
)`
  }
}
