import type { Stringable } from '@skmtc/core/dsl'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList, type ScalaListItem } from '@/src/ScalaList.ts'

/** Constructor arguments for {@link ScalaMethod}. */
export type ScalaMethodArgs = {
  parameters: ScalaListItem<Stringable>[]
  /** The type of the value that the method gives. */
  result: Stringable
  /** The expression that the method gives. */
  body: Stringable
}

/**
 * What a method renders after its name: the parameters, the type of the
 * result and the body.
 *
 * ```scala
 * (
 *   petId: Long
 * ): Request[Either[ApiError, Pet]] =
 *   client.request( … )
 * ```
 *
 * It is the value of a `def` definition, whose identifier renders
 * `def getApiPetsPetId`.
 */
export class ScalaMethod {
  parameters: ScalaParameters
  result: Stringable
  body: ScalaIndented

  constructor({ parameters, result, body }: ScalaMethodArgs) {
    this.parameters = new ScalaParameters(parameters)
    this.result = result
    this.body = new ScalaIndented(body)
  }

  toString(): string {
    return `${this.parameters}: ${this.result} =
${this.body}`
  }
}

/**
 * The parameters of a method, in their parentheses: one on each line, or
 * `()` for none.
 */
export class ScalaParameters {
  parameters: ScalaList

  constructor(parameters: ScalaListItem<Stringable>[]) {
    this.parameters = ScalaList.toParameters(parameters)
  }

  toString(): string {
    return this.parameters.values.length === 0
      ? '()'
      : `(
${new ScalaIndented(this.parameters)}
)`
  }
}

/** Constructor arguments for {@link ScalaParameter}. */
export type ScalaParameterArgs = {
  /** The Scala name: {@link import('@/src/ScalaName.ts').ScalaName.toTerm}. */
  name: string
  type: Stringable
  /** The value of the parameter when the caller gives none: `None`. */
  defaultValue?: Stringable
}

/** One parameter of a method: `petId: Long`, `limit: Option[Long] = None`. */
export class ScalaParameter {
  name: string
  type: Stringable
  defaultValue: ScalaDefaultValue | undefined

  constructor({ name, type, defaultValue }: ScalaParameterArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue === undefined ? undefined : new ScalaDefaultValue(defaultValue)
  }

  toString(): string {
    return `${this.name}: ${this.type}${this.defaultValue ?? ''}`
  }
}

/** The default value of a parameter, with the sign before it: ` = None`. */
class ScalaDefaultValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}
