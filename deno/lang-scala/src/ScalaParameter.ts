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
 * val value: String
 * ```
 */
export class ScalaParameter {
  member: Stringable
  name: string
  type: Stringable
  defaultValue: Stringable

  constructor({ name, type, required = true, member = false }: ScalaParameterArgs) {
    this.member = member ? new ScalaMemberModifier() : ''
    this.name = name
    this.type = type
    this.defaultValue = required ? '' : new ScalaAbsentDefault()
  }

  toString(): string {
    return `${this.member}${this.name}: ${this.type}${this.defaultValue}`
  }
}

/** What makes a parameter of a class a member of it. */
class ScalaMemberModifier {
  toString(): string {
    return 'val '
  }
}

/** The default of a parameter that a caller can leave out: the absent value. */
class ScalaAbsentDefault {
  toString(): string {
    return ' = None'
  }
}
