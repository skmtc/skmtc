import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { OasArray } from '@skmtc/core/OasArray'
import type { OasInteger } from '@skmtc/core/OasInteger'
import type { OasNumber } from '@skmtc/core/OasNumber'
import type { OasObject } from '@skmtc/core/OasObject'
import type { OasString } from '@skmtc/core/OasString'
import { List } from '@skmtc/core/List'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import { InlineCode } from './InlineCode.ts'

type ConstraintArgs = {
  context: GenerateContextType
  label: string
  value: number | InlineCode
}

/** One validation constraint and its value: `min length: 3`, ``pattern: `^[a-z]+$` ``. */
export class Constraint extends SnippetBase {
  label: string
  value: number | InlineCode

  constructor({ context, label, value }: ConstraintArgs) {
    super({ context })

    this.label = label
    this.value = value
  }

  override toString(): string {
    return `${this.label}: ${this.value}`
  }
}

type BoundArgs = {
  context: GenerateContextType
  label: 'minimum' | 'maximum'
  value: number
  /** `exclusiveMinimum` or `exclusiveMaximum` is set. */
  exclusive: boolean
}

/** A numeric bound: `minimum: 0`, or `maximum: 10 (exclusive)`. */
export class Bound extends SnippetBase {
  label: 'minimum' | 'maximum'
  value: number
  exclusive: boolean

  constructor({ context, label, value, exclusive }: BoundArgs) {
    super({ context })

    this.label = label
    this.value = value
    this.exclusive = exclusive
  }

  override toString(): string {
    return this.exclusive ? `${this.label}: ${this.value} (exclusive)` : `${this.label}: ${this.value}`
  }
}

type UniqueItemsArgs = {
  context: GenerateContextType
}

/** `unique items`: the array holds no value twice. */
export class UniqueItems extends SnippetBase {
  constructor({ context }: UniqueItemsArgs) {
    super({ context })
  }

  override toString(): string {
    return 'unique items'
  }
}

/** One entry of {@link Constraints}. */
export type ConstraintItem = Constraint | Bound | UniqueItems

type ConstraintsArgs = {
  context: GenerateContextType
  /** The constraints of the schema's type, in order: `nothing` for one it does not set. */
  values: Maybe<ConstraintItem>[]
  /** The schema's `default`. It is not written when it is `nothing` or `null`. */
  defaultValue: Maybe<unknown>
}

/**
 * The validation constraints a schema carries, then its default, which an
 * agent needs to build a valid value: ``min length: 3, default: `guest` ``.
 * `TypeFacets` writes them between `(` and `)`, and leaves them out when
 * there are none.
 */
export class Constraints extends List<ConstraintItem> {
  constructor({ context, values, defaultValue }: ConstraintsArgs) {
    super([
      ...values,
      defaultValue.map(value =>
        value === null
          ? nothing
          : new Constraint({ context, label: 'default', value: new InlineCode({ context, value: String(value) }) })
      )
    ])
  }
}

type StringConstraintsArgs = {
  context: GenerateContextType
  schema: OasString
}

/** A string's constraints: its length, its pattern and its default. */
export class StringConstraints extends Constraints {
  constructor({ context, schema }: StringConstraintsArgs) {
    super({
      context,
      values: [
        schema.minLength.map(value => new Constraint({ context, label: 'min length', value })),
        schema.maxLength.map(value => new Constraint({ context, label: 'max length', value })),
        schema.pattern.map(
          value => new Constraint({ context, label: 'pattern', value: new InlineCode({ context, value }) })
        )
      ],
      defaultValue: schema.default
    })
  }
}

type NumberConstraintsArgs = {
  context: GenerateContextType
  schema: OasNumber | OasInteger
}

/** A number's or integer's constraints: its bounds, its multiple and its default. */
export class NumberConstraints extends Constraints {
  constructor({ context, schema }: NumberConstraintsArgs) {
    super({
      context,
      values: [
        schema.minimum.map(
          value => new Bound({ context, label: 'minimum', value, exclusive: schema.exclusiveMinimum === true })
        ),
        schema.maximum.map(
          value => new Bound({ context, label: 'maximum', value, exclusive: schema.exclusiveMaximum === true })
        ),
        schema.multipleOf.map(value => new Constraint({ context, label: 'multiple of', value }))
      ],
      defaultValue: schema.default
    })
  }
}

type ArrayConstraintsArgs = {
  context: GenerateContextType
  schema: OasArray
}

/**
 * An array's constraints: its item counts and whether its items are unique.
 * Core keeps an array's default as `defaultValue`, which the docs do not show.
 */
export class ArrayConstraints extends Constraints {
  constructor({ context, schema }: ArrayConstraintsArgs) {
    super({
      context,
      values: [
        schema.minItems.map(value => new Constraint({ context, label: 'min items', value })),
        schema.maxItems.map(value => new Constraint({ context, label: 'max items', value })),
        schema.uniqueItems === true ? new UniqueItems({ context }) : nothing
      ],
      defaultValue: nothing
    })
  }
}

type ObjectConstraintsArgs = {
  context: GenerateContextType
  schema: OasObject
}

/** An object's constraints: its property counts and its default. */
export class ObjectConstraints extends Constraints {
  constructor({ context, schema }: ObjectConstraintsArgs) {
    super({
      context,
      values: [
        schema.minProperties.map(value => new Constraint({ context, label: 'min properties', value })),
        schema.maxProperties.map(value => new Constraint({ context, label: 'max properties', value }))
      ],
      defaultValue: schema.default
    })
  }
}
