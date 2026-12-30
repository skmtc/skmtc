import { List, SnippetBase } from '@skmtc/core'
import { toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import type {
  GenerateContextType,
  GeneratorKey,
  Maybe,
  Modifiers,
  OasUnion,
  TypeSystemValue,
  WorkspacePath,
} from '@skmtc/core'
import { toMyLibValue } from './MyLib.ts'
import { applyModifiers } from './modifiers.ts'
import { LIB, LIB_MODULE } from './lib.ts'

type MyLibUnionArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  schema: OasUnion
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

export class MyLibUnion extends TsSnippet {
  type = 'union' as const
  members: TypeSystemValue[]
  // Part of the TypeSystemUnion contract peers rely on: `nothing` for a
  // union with no discriminator.
  discriminator: Maybe<string>
  /** The form that renders: with a discriminator, or without one. */
  content: MyLibDiscriminatedUnion | MyLibPlainUnion
  modifiers: Modifiers

  constructor(
    {
      context,
      generatorKey,
      destinationPath,
      modifiers,
      schema,
    }: MyLibUnionArgs,
  ) {
    super({ context, generatorKey, stackTrail: schema.stackTrail })

    this.members = schema.members.map((member) =>
      toMyLibValue({
        destinationPath,
        schema: member,
        required: true,
        context,
      })
    )

    this.discriminator = schema.discriminator.map(({ propertyName }) =>
      propertyName
    )

    const members = new List(this.members)

    // The form is chosen here, so `toString()` tests nothing.
    this.content = this.discriminator
      .map((key) => new MyLibDiscriminatedUnion({ context, key, members }))
      .valueOrElse(() => new MyLibPlainUnion({ context, members }))

    this.modifiers = modifiers

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    return applyModifiers(`${this.content}`, this.modifiers)
  }
}

type MyLibDiscriminatedUnionArgs = {
  context: GenerateContextType
  /** The property that says which member a value is. */
  key: string
  members: List<TypeSystemValue>
}

/** A union that reads the member from a key: `m.discriminatedUnion('type', [cat, dog])`. */
class MyLibDiscriminatedUnion extends SnippetBase {
  key: string
  members: List<TypeSystemValue>

  constructor({ context, key, members }: MyLibDiscriminatedUnionArgs) {
    super({ context })

    this.key = key
    this.members = members
  }

  override toString(): string {
    // SLOT(union): the target's dedicated discriminated-union form.
    return `${LIB}.discriminatedUnion(${
      toStringLiteral(this.key)
    }, [${this.members}])`
  }
}

type MyLibPlainUnionArgs = {
  context: GenerateContextType
  members: List<TypeSystemValue>
}

/** A union that tries each member: `m.union([m.string(), m.number()])`. */
class MyLibPlainUnion extends SnippetBase {
  members: List<TypeSystemValue>

  constructor({ context, members }: MyLibPlainUnionArgs) {
    super({ context })

    this.members = members
  }

  override toString(): string {
    // SLOT(union): oneOf/anyOf syntax with no discriminator.
    return `${LIB}.union([${this.members}])`
  }
}
