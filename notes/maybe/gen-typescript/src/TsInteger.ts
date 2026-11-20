import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from './applyModifiers.ts'
import type { OasInteger, GeneratorKey, Modifiers, GenerateContextType, Maybe } from '@skmtc/core'
import { match, P } from 'ts-pattern'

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
    const { enums } = this

    const content = match({ enums })
      .with({ enums: P.array() }, ({ enums }) => enums.join(' | '))
      .otherwise(() => `number`)

    return applyModifiers(content, this.modifiers)
  }
}
