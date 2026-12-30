import type { Stringable } from '@skmtc/core'
import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import { TsTypeAnnotation } from './TsTypeAnnotation.ts'

/** Constructor arguments for {@link TsMethodValue}. */
export type TsMethodValueArgs = {
  parameters?: (Stringable | Maybe<Stringable>)[]
  /** The return type, or `nothing` for a method with no annotation. */
  returnType: Maybe<Stringable>
  /** The statements, or `nothing` for an empty body. */
  body: Maybe<Stringable>
}

/**
 * What a method renders after its name: `(id: string): Promise<Pet> { … }`.
 *
 * The value half of a method definition in a class Index. The name is the
 * identifier's ({@link import('./createIdentifier.ts').createMethod}).
 */
export class TsMethodValue {
  parameters: List
  returnType: Maybe<TsTypeAnnotation>
  body: Maybe<Stringable>

  constructor({ parameters = [], returnType, body }: TsMethodValueArgs) {
    this.parameters = new List(parameters)
    this.returnType = returnType.map(type => new TsTypeAnnotation({ type }))
    this.body = body
  }

  toString(): string {
    return `(${this.parameters})${this.returnType} {${this.body}}`
  }
}
