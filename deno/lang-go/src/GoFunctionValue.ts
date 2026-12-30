import { List } from '@skmtc/core/List'
import { isNothing, type Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { GoBlock } from '@/src/GoBlock.ts'

/** Constructor arguments for {@link GoFunctionValue}. */
export type GoFunctionValueArgs = {
  parameters: (Stringable | Maybe<Stringable>)[]
  results: (Stringable | Maybe<Stringable>)[]
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a function or a method renders after its name: the parameters, the
 * results and the body.
 *
 * ```go
 * (ctx context.Context, petID int64) (*Pet, *Response, error) {
 * 	…
 * }
 * ```
 *
 * It is the value of a `func` or a `method` definition, whose identifier
 * renders `func Name` or `func (s *PetsService) Name`.
 */
export class GoFunctionValue {
  parameters: List
  results: GoResults
  body: GoBlock

  constructor({ parameters, results, statements }: GoFunctionValueArgs) {
    this.parameters = new List(parameters)
    this.results = new GoResults(results)
    this.body = new GoBlock(statements)
  }

  toString(): string {
    return `(${this.parameters})${this.results} ${this.body}`
  }
}

/**
 * The results of a function, with the space before them: nothing, ` error`
 * or ` (*Pet, *Response, error)`. Go writes one result with no parentheses.
 */
export class GoResults {
  types: List
  /** True when one result is present: Go writes it with no parentheses. */
  isSingle: boolean

  constructor(types: (Stringable | Maybe<Stringable>)[]) {
    this.types = new List(types)
    this.isSingle = types.filter((type) => !isNothing(type)).length === 1
  }

  toString(): string {
    if (this.types.isNothing()) {
      return ''
    }

    return this.isSingle ? ` ${this.types}` : ` (${this.types})`
  }
}

/** Constructor arguments for {@link GoParameter}. */
export type GoParameterArgs = {
  name: string
  type: Stringable
}

/** One parameter of a function: `petID int64`. */
export class GoParameter {
  name: string
  type: Stringable

  constructor({ name, type }: GoParameterArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.name} ${this.type}`
  }
}
