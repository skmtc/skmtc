import { TsSnippet } from '@skmtc/lang-typescript'
import type {
  GenerateContextType,
  GeneratorKey,
  Modifiers,
  OasBoolean,
  OasInteger,
  OasNumber,
  OasRef,
  OasSchema,
  WorkspacePath,
} from '@skmtc/core'
import { applyModifiers } from './modifiers.ts'
import { LIB, LIB_MODULE } from './lib.ts'

type ScalarArgs<Schema> = {
  context: GenerateContextType
  schema: Schema
  modifiers: Modifiers
  destinationPath: WorkspacePath
  generatorKey: GeneratorKey
}

export class MyLibNumber extends TsSnippet {
  type = 'number' as const
  schema: OasNumber
  modifiers: Modifiers

  constructor(
    { context, schema, modifiers, destinationPath, generatorKey }: ScalarArgs<
      OasNumber
    >,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail })

    this.schema = schema
    this.modifiers = modifiers

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(number): minimum / maximum / multipleOf live on this.schema.
    return applyModifiers(`${LIB}.number()`, this.modifiers)
  }
}

export class MyLibInteger extends TsSnippet {
  type = 'integer' as const
  schema: OasInteger
  modifiers: Modifiers

  constructor(
    { context, schema, modifiers, destinationPath, generatorKey }: ScalarArgs<
      OasInteger
    >,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail })

    this.schema = schema
    this.modifiers = modifiers

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(integer): if the target has no integer kind, compose it
    // (e.g. number + integer constraint).
    return applyModifiers(`${LIB}.integer()`, this.modifiers)
  }
}

export class MyLibBoolean extends TsSnippet {
  type = 'boolean' as const
  schema: OasBoolean
  modifiers: Modifiers

  constructor(
    { context, schema, modifiers, destinationPath, generatorKey }: ScalarArgs<
      OasBoolean
    >,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail })

    this.schema = schema
    this.modifiers = modifiers

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(boolean)
    return applyModifiers(`${LIB}.boolean()`, this.modifiers)
  }
}

type MyLibUnknownArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  generatorKey: GeneratorKey
  /**
   * The originating schema node — for fine-grained attribution.
   * Optional: also built internally (e.g. a record's unknown value)
   * with no originating node, in which case the pointer is inherited.
   */
  schema?: OasSchema | OasRef<'schema'>
}

export class MyLibUnknown extends TsSnippet {
  type = 'unknown' as const

  constructor(
    { context, destinationPath, generatorKey, schema }: MyLibUnknownArgs,
  ) {
    super({ context, generatorKey, stackTrail: schema?.stackTrail })

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(unknown): the never-throw fallback — untyped schemas route
    // here rather than failing the subject.
    return `${LIB}.unknown()`
  }
}

// `OasVoid` is not part of the `OasSchema` union, so it can't flow
// through `SnippetBase.schema` — a void snippet inherits its ancestor /
// key-derived pointer.
type MyLibVoidArgs = {
  context: GenerateContextType
  generatorKey: GeneratorKey
  destinationPath: WorkspacePath
}

export class MyLibVoid extends TsSnippet {
  type = 'void' as const

  constructor({ context, generatorKey, destinationPath }: MyLibVoidArgs) {
    super({ context, generatorKey })

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    // SLOT(void)
    return `${LIB}.void()`
  }
}
