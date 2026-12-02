import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link ScalaParameter}. */
export type ScalaParameterArgs = {
  /** The Scala name: {@link import('@/src/ScalaName.ts').ScalaName.toTerm}. */
  name: string
  /** The type, with its `Option` when the value can be absent. */
  type: Stringable
  /**
   * Whether the caller must give a value. Defaults to `true`. A parameter
   * that is not required has the default `None`, so its type is an
   * `Option`.
   */
  required?: boolean
  /**
   * The value that the parameter has when the caller gives none:
   * `kind: Kind = Kind.Cat`. With none, a parameter that is not required
   * has `None`, and a required one has no default.
   */
  defaultValue?: Stringable
  /**
   * Whether the parameter is a member that other code reads:
   * `val value: String`. A field of a case class is one with no `val`.
   */
  member?: boolean
}

/**
 * One parameter of a method, or one field of a class:
 *
 * ```scala
 * petId: Long
 * limit: Option[Long] = None
 * kind: Kind = Kind.Cat
 * val value: String
 * ```
 */
export class ScalaParameter {
  name: string
  type: Stringable
  defaultValue: Stringable | undefined
  /** The name with its type: `limit: Option[Long]`. */
  typedName: ScalaTypedName
  /** What follows the type: ` = None`, or nothing for a parameter with no default. */
  default: ScalaDefault | ScalaNoDefault

  constructor(
    { name, type, required = true, member = false, defaultValue = required ? undefined : ABSENT }:
      ScalaParameterArgs,
  ) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue
    this.typedName = new ScalaTypedName({ name, type, member })

    this.default = defaultValue === undefined
      ? new ScalaNoDefault()
      : new ScalaDefault(defaultValue)
  }

  toString(): string {
    return `${this.typedName}${this.default}`
  }
}

/** The default of a parameter, after its type: ` = None`. */
class ScalaDefault {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/** A parameter with no default: a caller must give a value. */
class ScalaNoDefault {
  toString(): string {
    return ''
  }
}

/** The absent value, which is the default of a parameter that a caller can leave out. */
const ABSENT = 'None'

type ScalaTypedNameArgs = {
  name: string
  type: Stringable
  member: boolean
}

/** A name with its type: `petId: Long`, or `val value: String` for a member. */
class ScalaTypedName {
  member: Stringable
  name: string
  type: Stringable

  constructor({ name, type, member }: ScalaTypedNameArgs) {
    this.member = member ? new ScalaMemberModifier() : ''
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.member}${this.name}: ${this.type}`
  }
}

/** What makes a parameter of a class a member of it. */
class ScalaMemberModifier {
  toString(): string {
    return 'val '
  }
}
