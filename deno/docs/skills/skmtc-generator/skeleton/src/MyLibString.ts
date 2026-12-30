import { SnippetBase } from '@skmtc/core'
import { toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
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
  /** The form that renders: the listed values, or any string. */
  content: MyLibEnum | MyLibPlainString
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

    // The form is chosen here, so `toString()` tests nothing.
    this.content = this.enums
      .map((values: (string | null)[]) => new MyLibEnum({ context, values }))
      .valueOrElse(() => new MyLibPlainString({ context }))

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    return applyModifiers(`${this.content}`, this.modifiers)
  }
}

type MyLibEnumArgs = {
  context: GenerateContextType
  values: (string | null)[]
}

/** The listed values: `m.enum(['a', 'b'])`, or `m.literal('a')` for one. */
class MyLibEnum extends SnippetBase {
  values: (string | null)[]

  constructor({ context, values }: MyLibEnumArgs) {
    super({ context })

    this.values = values
  }

  override toString(): string {
    // SLOT(string): the target syntax for enums and literals. A
    // single-member enum is a literal; a null member comes from
    // OpenAPI 3.1-style nullable enums and must not be quoted.
    return this.values.length === 1
      ? `${LIB}.literal(${literal(this.values[0])})`
      : `${LIB}.enum([${this.values.map(literal).join(', ')}])`
  }
}

type MyLibPlainStringArgs = {
  context: GenerateContextType
}

/** Any string: `m.string()`. */
class MyLibPlainString extends SnippetBase {
  constructor({ context }: MyLibPlainStringArgs) {
    super({ context })
  }

  override toString(): string {
    // SLOT(string): the target syntax for a string.
    //
    // SLOT(string-constraints): minLength / maxLength / pattern /
    // format live on the schema. Give this class a producer for each,
    // made with `map` in its constructor.
    return `${LIB}.string()`
  }
}

const literal = (
  value: string | null,
): string => (value === null ? 'null' : toStringLiteral(value))
