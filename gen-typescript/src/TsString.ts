import { TsSnippet } from '@skmtc/lang-typescript'
import { applyModifiers } from './applyModifiers.ts'
import { getCustomScalar } from './scalars.ts'
import type { Maybe, Modifiers, GeneratorKey, GenerateContextType, OasString } from '@skmtc/core'

type TsStringArgs = {
  context: GenerateContextType
  stringSchema: OasString
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

export class TsString extends TsSnippet {
  type = 'string' as const
  format: Maybe<string>
  enums: Maybe<string[] | (string | null)[]>
  modifiers: Modifiers
  constructor({ context, stringSchema, generatorKey, modifiers }: TsStringArgs) {
    super({ context, generatorKey, stackTrail: stringSchema.stackTrail.clone() })

    this.enums = stringSchema.enums
    this.format = stringSchema.format
    this.modifiers = modifiers
  }

  override toString(): string {
    // Enums always win over scalar format mapping — a string with an
    // explicit enum list has a more specific type than its format.
    const literals = this.enums.map(enums => enums.map(value => `'${value}'`).join(' | '))

    // Look up the scalar map for the given format. Built-in OpenAPI
    // formats default to `string`; unknown formats (custom GraphQL
    // scalars) default to `unknown` so the user notices and configures.
    const scalar = this.format.map(format => getCustomScalar(format) ?? 'string')

    return applyModifiers(literals.or(scalar).valueOr('string'), this.modifiers)
  }
}
