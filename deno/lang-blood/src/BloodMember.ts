import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { BloodAttribute } from '@/src/BloodAttribute.ts'
import { BloodDocComment } from '@/src/BloodDocComment.ts'

/** Constructor arguments for {@link BloodField}. */
export type BloodFieldArgs = {
  /** The Blood name, in snake case. */
  name: string
  type: Stringable
  attribute: Maybe<BloodAttribute>
  description: Maybe<Stringable>
  /** The value of the field where the code that builds the struct gives none. */
  defaultValue: Maybe<Stringable>
}

/**
 * One field of a struct:
 *
 * ```blood
 * /// Notes for the bakers.
 * @std.Json(rename: "recipeNotes", omit_empty)
 * pub recipe_notes: Option<str> = .None,
 * ```
 */
export class BloodField {
  name: string
  type: Stringable
  attribute: Maybe<BloodAttribute>
  comment: BloodDocComment
  defaultValue: Maybe<BloodDefaultValue>

  constructor({ name, type, attribute, description, defaultValue }: BloodFieldArgs) {
    this.name = name
    this.type = type
    this.attribute = attribute
    this.comment = new BloodDocComment(description)
    this.defaultValue = defaultValue.map(value => new BloodDefaultValue(value))
  }

  toString(): string {
    return `${this.comment}${this.attribute}pub ${this.name}: ${this.type}${this.defaultValue},`
  }
}

/** The default of a field, with the sign before it: ` = .None`. */
class BloodDefaultValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/** Constructor arguments for {@link BloodVariant}. */
export type BloodVariantArgs = {
  /** The Blood name, in upper camel case. */
  name: string
  attribute: Maybe<BloodAttribute>
  /** The type of the value that the variant holds. With `nothing`, the variant is only its name. */
  type: Maybe<Stringable>
}

/** One variant of an enum: `RedVelvet,`, or `Topper(Topper),` with a value. */
export class BloodVariant {
  name: string
  attribute: Maybe<BloodAttribute>
  type: Maybe<BloodVariantType>

  constructor({ name, attribute, type }: BloodVariantArgs) {
    this.name = name
    this.attribute = attribute
    this.type = type.map(held => new BloodVariantType(held))
  }

  toString(): string {
    return `${this.attribute}${this.name}${this.type},`
  }
}

/** The type of the value that a variant holds, in its brackets: `(Topper)`. */
class BloodVariantType {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `(${this.type})`
  }
}
