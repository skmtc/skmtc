import { TsSnippet } from '@skmtc/lang-typescript'
import type {
  GenerateContextType,
  GeneratorKey,
  Maybe,
  Modifiers,
  OasString,
  WorkspacePath,
} from '@skmtc/core'
import { applyModifiers } from './modifiers.ts'
import { LIB, LIB_MODULE } from './lib.ts'

type MyLibStringArgs = {
  context: GenerateContextType
  stringSchema: OasString
  modifiers: Modifiers
  destinationPath: WorkspacePath
  generatorKey: GeneratorKey
}

export class MyLibString extends TsSnippet {
  type = 'string' as const
  stringSchema: OasString
  // format + enums are part of the TypeSystemString contract peers rely on.
  // Core gives each as a `Maybe`: `nothing` when the document has none.
  format: Maybe<string>
  enums: Maybe<string[] | (string | null)[]>
  modifiers: Modifiers

  constructor(
    { context, stringSchema, generatorKey, destinationPath, modifiers }:
      MyLibStringArgs,
  ) {
    super({
      context,
      generatorKey,
      stackTrail: stringSchema.stackTrail,
    })

    this.stringSchema = stringSchema
    this.format = stringSchema.format
    this.enums = stringSchema.enums
    this.modifiers = modifiers

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(string): the target syntax for strings, enums and literals.
    // A single-member enum is a literal; a null member comes from
    // OpenAPI 3.1-style nullable enums and must not be quoted.
    const content = this.enums
      .map((enums: (string | null)[]) =>
        enums.length === 1
          ? `${LIB}.literal(${literal(enums[0])})`
          : `${LIB}.enum([${enums.map(literal).join(', ')}])`
      )
      .valueOr(`${LIB}.string()`)

    // SLOT(string-constraints): minLength / maxLength / pattern /
    // format live on this.stringSchema — append target syntax here.
    return applyModifiers(content, this.modifiers)
  }
}

const literal = (
  value: string | null,
): string => (value === null ? 'null' : `'${value}'`)
