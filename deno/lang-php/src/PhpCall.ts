import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import { PhpCommaLines } from '@/src/PhpCommaLines.ts'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpIndented } from '@/src/PhpIndented.ts'

/** Constructor arguments for {@link PhpNamedArgument}. */
export type PhpNamedArgumentArgs = {
  /** The name of the parameter, with no `$`. */
  name: string
  /** The value, as PHP code. */
  value: Stringable
}

/**
 * An argument that names its parameter: `note: $attributes['note'] ?? null`.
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

/** Options that every call has. */
export type PhpArgumentsOptions = {
  /**
   * Whether each argument is on a line of its own, with a comma after
   * each. Defaults to `false`: the arguments are on one line.
   */
  lines?: boolean
}

/**
 * The arguments of a call, in their parentheses.
 *
 * ```php
 * ($petId, $toyId)        on one line
 *
 * (                       one on each line
 *     id: $attributes['id'],
 *     note: $attributes['note'] ?? null,
 * )
 * ```
 *
 * A call with no arguments renders `()`. A `Nothing` is an absent
 * argument.
 */
export class PhpArguments {
  items: List | PhpCommaLines
  lines: boolean

  constructor(items: (Stringable | Maybe<Stringable>)[], { lines = false }: PhpArgumentsOptions = {}) {
    this.items = lines ? new PhpCommaLines(items) : new List(items)
    this.lines = lines && !this.items.isNothing()
  }

  toString(): string {
    return this.lines
      ? `(
${new PhpIndented(this.items)}
)`
      : `(${this.items})`
  }
}

/** Constructor arguments for {@link PhpCall}. */
export type PhpCallArgs = PhpArgumentsOptions & {
  /** The function that is called: `array_filter`. */
  callee: Stringable
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A call of a function: `array_map($function, $items)`. */
export class PhpCall {
  callee: Stringable
  arguments: PhpArguments

  constructor({ callee, arguments: items, lines }: PhpCallArgs) {
    this.callee = callee
    this.arguments = new PhpArguments(items, { lines })
  }

  toString(): string {
    return `${this.callee}${this.arguments}`
  }
}

/** Constructor arguments for {@link PhpNew}. */
export type PhpNewArgs = PhpArgumentsOptions & {
  /** The class, as the file names it: `self`, `PetsService`. */
  className: Stringable
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A new object: `new PetsService($this->transport)`. */
export class PhpNew {
  className: Stringable
  arguments: PhpArguments

  constructor({ className, arguments: items, lines }: PhpNewArgs) {
    this.className = className
    this.arguments = new PhpArguments(items, { lines })
  }

  toString(): string {
    return `new ${this.className}${this.arguments}`
  }
}

/** Constructor arguments for {@link PhpStaticCall}. */
export type PhpStaticCallArgs = PhpArgumentsOptions & {
  /** The class, as the file names it: `Pet`. */
  className: Stringable
  /** The name of the static method: `from`. */
  method: string
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A call of a static method: `Pet::from($attributes['pet'])`. */
export class PhpStaticCall {
  className: Stringable
  method: string
  arguments: PhpArguments

  constructor({ className, method, arguments: items, lines }: PhpStaticCallArgs) {
    this.className = className
    this.method = method
    this.arguments = new PhpArguments(items, { lines })
  }

  toString(): string {
    return `${this.className}::${this.method}${this.arguments}`
  }
}

/** Constructor arguments for {@link PhpMethodCall}. */
export type PhpMethodCallArgs = PhpArgumentsOptions & {
  /** The object, as PHP code: `$this->transport`. */
  object: Stringable
  /** The name of the method: `request`. */
  method: string
  arguments: (Stringable | Maybe<Stringable>)[]
}

/** A call of a method of an object: `$this->transport->request(…)`. */
export class PhpMethodCall {
  object: Stringable
  method: string
  arguments: PhpArguments

  constructor({ object, method, arguments: items, lines }: PhpMethodCallArgs) {
    this.object = object
    this.method = method
    this.arguments = new PhpArguments(items, { lines })
  }

  toString(): string {
    return `${this.object}->${this.method}${this.arguments}`
  }
}
