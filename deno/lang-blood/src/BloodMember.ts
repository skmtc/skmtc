import type { Stringable } from '@skmtc/core/Stringable'
import type { BloodAttribute } from '@/src/BloodAttribute.ts'
import { BloodDocComment } from '@/src/BloodDocComment.ts'

/** Constructor arguments for {@link BloodField}. */
export type BloodFieldArgs = {
  /** The Blood name, in snake case. */
  name: string
  type: Stringable
  attribute?: BloodAttribute
  description?: string
  /** The value of the field where the code that builds the struct gives none. */
  defaultValue?: Stringable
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
  attribute: BloodAttribute | undefined
  comment: BloodDocComment
  defaultValue: Stringable | undefined

  constructor({ name, type, attribute, description, defaultValue }: BloodFieldArgs) {
    this.name = name
    this.type = type
    this.attribute = attribute
    this.comment = new BloodDocComment(description)
    this.defaultValue = defaultValue
  }

  toString(): string {
    const defaultValue = this.defaultValue === undefined ? '' : ` = ${this.defaultValue}`

    return `${this.comment}${this.attribute ?? ''}pub ${this.name}: ${this.type}${defaultValue},`
  }
}

/** Constructor arguments for {@link BloodVariant}. */
export type BloodVariantArgs = {
  /** The Blood name, in upper camel case. */
  name: string
  attribute?: BloodAttribute
  /** The type of the value that the variant holds. With none, the variant is only its name. */
  type?: Stringable
}

/** One variant of an enum: `RedVelvet,`, or `Topper(Topper),` with a value. */
export class BloodVariant {
  name: string
  attribute: BloodAttribute | undefined
  type: Stringable | undefined

  constructor({ name, attribute, type }: BloodVariantArgs) {
    this.name = name
    this.attribute = attribute
    this.type = type
  }

  toString(): string {
    return `${this.attribute ?? ''}${this.name}${this.type === undefined ? '' : `(${this.type})`},`
  }
}
