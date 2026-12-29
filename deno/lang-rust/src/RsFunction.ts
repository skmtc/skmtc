import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RsBlock } from '@/src/RsBlock.ts'

/** Constructor arguments for {@link RsFunctionValue}. */
export type RsFunctionValueArgs = {
  /** The parameters: `&self`, or a {@link RsParameter}. */
  parameters: (Stringable | Maybe<Stringable>)[]
  /** The type that the function returns. With none, the function returns `()`. */
  result?: Stringable
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a function renders after its name: the parameters, the result and
 * the body.
 *
 * ```rust
 * (&self, pet_id: i64) -> Result<Pet, ApiError> {
 *     …
 * }
 * ```
 *
 * It is the value of a `fn` or an `asyncFn` definition, whose identifier
 * renders `pub fn name` or `pub async fn name`.
 */
export class RsFunctionValue {
  parameters: List
  result: RsResult
  body: RsBlock

  constructor({ parameters, result, statements }: RsFunctionValueArgs) {
    this.parameters = new List(parameters)
    this.result = new RsResult(result)
    this.body = new RsBlock(statements)
  }

  toString(): string {
    return `(${this.parameters})${this.result} ${this.body}`
  }
}

/**
 * The result of a function, with the arrow before it: ` -> Pet`, or
 * nothing for a function that returns no value.
 */
export class RsResult {
  type: Stringable | undefined

  constructor(type: Stringable | undefined) {
    this.type = type
  }

  toString(): string {
    return this.type === undefined ? '' : ` -> ${this.type}`
  }
}

/** Constructor arguments for {@link RsParameter}. */
export type RsParameterArgs = {
  /** The Rust name, in snake case. */
  name: string
  type: Stringable
}

/** One parameter of a function: `pet_id: i64`. */
export class RsParameter {
  name: string
  type: Stringable

  constructor({ name, type }: RsParameterArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.name}: ${this.type}`
  }
}

/**
 * The first parameter of a method that reads its value: `&self`. A
 * function with this parameter is a method, and a caller writes it after
 * a dot.
 */
export class RsReceiver {
  toString(): string {
    return '&self'
  }
}
