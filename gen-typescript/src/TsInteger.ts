import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from './applyModifiers.ts'
import type { OasInteger, GeneratorKey, Maybe, Modifiers, GenerateContextType } from '@skmtc/core'

type TsIntegerArgs = {
  context: GenerateContextType
  integerSchema: OasInteger
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

export class TsInteger extends TsSnippet {
  type = 'integer' as const
  modifiers: Modifiers
  format: Maybe<'int32' | 'int64'>
  enums: Maybe<number[] | (number | null)[]>

  constructor({ context, integerSchema, generatorKey, modifiers }: TsIntegerArgs) {
    super({ context, generatorKey, stackTrail: integerSchema.stackTrail.clone() })

    this.format = integerSchema.format
    this.enums = integerSchema.enums
    this.modifiers = modifiers
  }

  override toString(): string {
    const literals = this.enums.map(enums => enums.join(' | '))

    return applyModifiers(literals.valueOr('number'), this.modifiers)
  }
}
