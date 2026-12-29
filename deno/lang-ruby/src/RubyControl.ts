import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** A string of the document as a Ruby string in double quotes: `"shipTo"`. */
export class RubyString {
  text: string

  constructor(text: string) {
    this.text = text
  }

  toString(): string {
    return toStringLiteral(this.text)
  }
}

/** Constructor arguments for {@link RubyFallback}. */
export type RubyFallbackArgs = {
  /** The expression that can be `nil`. */
  subject: Stringable
  /** The value that stands in for `nil`: `[]`, `{}`. */
  fallback: Stringable
}

/**
 * A value, or another one when it is `nil`: `(hash["tags"] || [])`. Do
 * not use it for a boolean: `false` gives the other value too.
 */
export class RubyFallback {
  subject: Stringable
  fallback: Stringable

  constructor({ subject, fallback }: RubyFallbackArgs) {
    this.subject = subject
    this.fallback = fallback
  }

  toString(): string {
    return `(${this.subject} || ${this.fallback})`
  }
}

/** Constructor arguments for {@link RubyTernary}. */
export type RubyTernaryArgs = {
  condition: Stringable
  /** The value for a condition that is true. */
  whenTrue: Stringable
  /** The value for a condition that is false. */
  whenFalse: Stringable
}

/** One of two values: `(pet.respond_to?(:as_json) ? pet.as_json : pet)`. */
export class RubyTernary {
  condition: Stringable
  whenTrue: Stringable
  whenFalse: Stringable

  constructor({ condition, whenTrue, whenFalse }: RubyTernaryArgs) {
    this.condition = condition
    this.whenTrue = whenTrue
    this.whenFalse = whenFalse
  }

  toString(): string {
    return `(${this.condition} ? ${this.whenTrue} : ${this.whenFalse})`
  }
}

/** Constructor arguments for {@link RubyWhen}. */
export type RubyWhenArgs = {
  /** The value that the branch is for, as Ruby code: a {@link RubyString}. */
  value: Stringable
  result: Stringable
}

/** One branch of a {@link RubyCase}: `when "cat" then Cat.from_hash(pet)`. */
export class RubyWhen {
  value: Stringable
  result: Stringable

  constructor({ value, result }: RubyWhenArgs) {
    this.value = value
    this.result = result
  }

  toString(): string {
    return `when ${this.value} then ${this.result}`
  }
}

/** Constructor arguments for {@link RubyCase}. */
export type RubyCaseArgs = {
  /** The expression that each branch compares its value with. */
  subject: Stringable
  branches: (RubyWhen | Maybe<RubyWhen>)[]
  /** The value for a subject that no branch has. */
  fallback: Stringable
}

/**
 * A choice by the value of an expression, as one expression:
 *
 * ```ruby
 * (case pet["kind"] when "cat" then Cat.from_hash(pet) else pet end)
 * ```
 */
export class RubyCase {
  subject: Stringable
  branches: List<RubyWhen>
  fallback: Stringable

  constructor({ subject, branches, fallback }: RubyCaseArgs) {
    this.subject = subject
    this.branches = new List(branches, ' ')
    this.fallback = fallback
  }

  toString(): string {
    return `(case ${this.subject} ${this.branches} else ${this.fallback} end)`
  }
}
