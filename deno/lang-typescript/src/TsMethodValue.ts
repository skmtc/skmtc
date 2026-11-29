import type { Stringable } from '@skmtc/core'
import { List, type ListParams } from '@/src/List.ts'

/** Constructor arguments for {@link TsMethodValue}. */
export type TsMethodValueArgs = {
  parameters?: Stringable[]
  returnType?: Stringable
  body?: Stringable
}

/**
 * What a method renders after its name: `(id: string): Promise<Pet> { … }`.
 *
 * The value half of a method definition in a class Index. The name is the
 * identifier's ({@link import('./createIdentifier.ts').createMethod}).
 */
export class TsMethodValue {
  parameters: ListParams<Stringable>
  returnType: Stringable | undefined
  body: Stringable | undefined

  constructor({ parameters = [], returnType, body }: TsMethodValueArgs) {
    this.parameters = List.toParams(parameters)
    this.returnType = returnType
    this.body = body
  }

  toString(): string {
    const returns = this.returnType === undefined ? '' : `: ${this.returnType}`

    return `${this.parameters}${returns} {${this.body ?? ''}}`
  }
}
