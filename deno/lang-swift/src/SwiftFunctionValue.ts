import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftBlock } from '@/src/SwiftBlock.ts'

/** Constructor arguments for {@link SwiftFunctionValue}. */
export type SwiftFunctionValueArgs = {
  /** The parameters: {@link import('@/src/SwiftInitializer.ts').SwiftParameter} values. */
  parameters: (Stringable | Maybe<Stringable>)[]
  /** Whether the function waits for a result: `async`. Defaults to `false`. */
  isAsync?: boolean
  /** Whether the function can throw an error: `throws`. Defaults to `false`. */
  throws?: boolean
  /** The type that the function returns. With none, it returns nothing. */
  result?: Stringable
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a function or a method renders after its name: the parameters,
 * the effects, the result and the body.
 *
 * ```swift
 * (petId: Int, limit: Int? = nil) async throws -> Pet {
 *     …
 * }
 * ```
 *
 * It is the value of a `func` definition, whose identifier renders
 * `public func getApiPetsPetId`.
 */
export class SwiftFunctionValue {
  parameters: List
  effects: SwiftEffects
  result: SwiftResult
  body: SwiftBlock

  constructor({ parameters, isAsync, throws, result, statements }: SwiftFunctionValueArgs) {
    this.parameters = new List(parameters)
    this.effects = new SwiftEffects({ isAsync, throws })
    this.result = new SwiftResult(result)
    this.body = new SwiftBlock(statements)
  }

  toString(): string {
    return `(${this.parameters})${this.effects}${this.result} ${this.body}`
  }
}

/** Constructor arguments for {@link SwiftEffects}. */
export type SwiftEffectsArgs = {
  isAsync?: boolean
  throws?: boolean
}

/**
 * The effects of a function, with the space before each: ` async`,
 * ` throws`, ` async throws`, or nothing.
 */
export class SwiftEffects {
  isAsync: boolean
  throws: boolean

  constructor({ isAsync = false, throws = false }: SwiftEffectsArgs = {}) {
    this.isAsync = isAsync
    this.throws = throws
  }

  toString(): string {
    return `${this.isAsync ? ' async' : ''}${this.throws ? ' throws' : ''}`
  }
}

/**
 * The result of a function, with the arrow before it: ` -> Pet`. A
 * function with no result renders nothing.
 */
export class SwiftResult {
  type: Stringable | undefined

  constructor(type: Stringable | undefined) {
    this.type = type
  }

  toString(): string {
    return this.type === undefined ? '' : ` -> ${this.type}`
  }
}
