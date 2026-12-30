import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyReceiver } from '@/src/RubyReceiver.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/**
 * A local variable, a parameter or a member that code reads by its name:
 * `item`, `body`, `ship_to`.
 */
export class RubyLocal {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return this.name
  }
}

/** An instance variable: `@client`. */
export class RubyInstanceVariable {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `@${this.name}`
  }
}

/** The value `nil`: the default of a parameter that the caller can leave out. */
export class RubyNil {
  toString(): string {
    return 'nil'
  }
}

/** Constructor arguments for {@link RubyHashRead}. */
export type RubyHashReadArgs = {
  /** The expression that holds the hash. */
  receiver: Stringable
  /** The key as the document has it. It is written as a string literal. */
  key: string
}

/** The value of one string key of a hash: `hash["shipTo"]`. */
export class RubyHashRead {
  receiver: Stringable
  key: string

  constructor({ receiver, key }: RubyHashReadArgs) {
    this.receiver = receiver
    this.key = key
  }

  toString(): string {
    return `${this.receiver}[${toStringLiteral(this.key)}]`
  }
}

/** The arguments of a call on one line: `(value)`, `(hash, key)`. */
export class RubyInlineArguments {
  values: List

  constructor(values: (Stringable | Maybe<Stringable>)[]) {
    this.values = new List(values)
  }

  toString(): string {
    return `(${this.values})`
  }
}

/** Constructor arguments for {@link RubySend}. */
export type RubySendArgs = {
  /** The expression that the method is called on. */
  subject: Stringable
  /** Whether the value of the expression can be `nil`. The call is then `&.`. */
  nilable?: boolean
  method: string
  /**
   * What follows the name of the method: a
   * {@link RubyInlineArguments}, or a
   * {@link import('@/src/RubyArguments.ts').RubyArguments} for one
   * argument on each line. With `nothing`, the call has no parentheses.
   */
  arguments: Maybe<Stringable>
}

/**
 * A method called on a receiver: `Pet.from_hash(item)`,
 * `placed_at&.iso8601`, `@client.request(…)`.
 */
export class RubySend {
  receiver: RubyReceiver
  method: string
  arguments: Maybe<Stringable>

  constructor({ subject, nilable = false, method, arguments: values }: RubySendArgs) {
    this.receiver = new RubyReceiver({ subject, nilable })
    this.method = method
    this.arguments = values
  }

  toString(): string {
    return `${this.receiver}${this.method}${this.arguments}`
  }
}

/** Constructor arguments for {@link RubyBlockCall}. */
export type RubyBlockCallArgs = {
  /** The expression that the method is called on. */
  subject: Stringable
  /** Whether the value of the expression can be `nil`. The call is then `&.`. */
  nilable?: boolean
  /** The method that gives each element to the block: `map`, `transform_values`. */
  method: string
  /** The name of one element in the block. */
  parameter: Stringable
  /** The expression that the block returns. */
  body: Stringable
}

/**
 * A method called with a block of one line:
 * `items.map { |item| Pet.from_hash(item) }`.
 */
export class RubyBlockCall {
  receiver: RubyReceiver
  method: string
  parameter: Stringable
  body: Stringable

  constructor({ subject, nilable = false, method, parameter, body }: RubyBlockCallArgs) {
    this.receiver = new RubyReceiver({ subject, nilable })
    this.method = method
    this.parameter = parameter
    this.body = body
  }

  toString(): string {
    return `${this.receiver}${this.method} { |${this.parameter}| ${this.body} }`
  }
}

/** Constructor arguments for {@link RubyGuarded}. */
export type RubyGuardedArgs = {
  /** The expression that can be `nil`. */
  subject: Stringable
  /** The expression that reads the subject. It runs only when the subject is there. */
  value: Stringable
  /** Whether the subject can be `nil`. A subject that cannot be has no guard. */
  nilable: boolean
}

/**
 * An expression that runs only when a value is there:
 * `hash["placedAt"] && ::Time.iso8601(hash["placedAt"])`. For `nil` it
 * gives `nil`. A subject that cannot be `nil` has the expression alone.
 */
export class RubyGuarded {
  subject: Stringable
  value: Stringable
  nilable: boolean

  constructor({ subject, value, nilable }: RubyGuardedArgs) {
    this.subject = subject
    this.value = value
    this.nilable = nilable
  }

  toString(): string {
    return this.nilable ? `${this.subject} && ${this.value}` : `${this.value}`
  }
}

/** Constructor arguments for {@link RubyAssignment}. */
export type RubyAssignmentArgs = {
  /** What gets the value: a local variable, an instance variable. */
  target: Stringable
  value: Stringable
}

/** An assignment: `response = @client.request(…)`. */
export class RubyAssignment {
  target: Stringable
  value: Stringable

  constructor({ target, value }: RubyAssignmentArgs) {
    this.target = target
    this.value = value
  }

  toString(): string {
    return `${this.target} = ${this.value}`
  }
}

/** Constructor arguments for {@link RubyMemoized}. */
export type RubyMemoizedArgs = {
  /** The name of the instance variable, with no `@`. */
  name: string
  /** The expression that makes the value, on the first read. */
  value: Stringable
}

/**
 * A value that an object makes once and keeps in an instance variable:
 * `@pets ||= PetsService.new(self)`.
 */
export class RubyMemoized {
  variable: RubyInstanceVariable
  value: Stringable

  constructor({ name, value }: RubyMemoizedArgs) {
    this.variable = new RubyInstanceVariable(name)
    this.value = value
  }

  toString(): string {
    return `${this.variable} ||= ${this.value}`
  }
}
