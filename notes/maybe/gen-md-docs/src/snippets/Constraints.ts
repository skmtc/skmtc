import { List, Nothing, nothing, SnippetBase, type GenerateContextType, type Maybe } from '@skmtc/core'
import { InlineCode } from './InlineCode.ts'

type ConstraintArgs = {
  context: GenerateContextType
  label: string
  value: number | InlineCode
}

type ConstraintFromArgs = {
  context: GenerateContextType
  label: string
  /** The schema's value: `nothing` when the schema does not set it. `0` is a value. */
  value: Maybe<number | InlineCode>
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

  /** `nothing` when the schema does not set the value. */
  static from({ context, label, value }: ConstraintFromArgs): Constraint | Nothing {
    return Nothing.is(value) ? nothing : new Constraint({ context, label, value })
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

type BoundFromArgs = Omit<BoundArgs, 'value'> & {
  /** The schema's bound: `nothing` when the schema sets none. */
  value: Maybe<number>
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

  /** `nothing` when the schema sets no bound. */
  static from({ context, label, value, exclusive }: BoundFromArgs): Bound | Nothing {
    return Nothing.is(value) ? nothing : new Bound({ context, label, value, exclusive })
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
  /** At least one constraint is present. */
  items: List<ConstraintItem>
}

type ConstraintsFromArgs = {
  context: GenerateContextType
  /** The constraints of the schema's type, in order: `nothing` for one it does not set. */
  items: Maybe<ConstraintItem>[]
  /** The schema's `default`. It is not written when it is `nothing` or `null`. */
  defaultValue: Maybe<unknown>
}

/**
 * The validation constraints a schema carries, then its default, as one
 * group an agent needs to build a valid value: ``(min length: 3, default: `guest`)``.
 */
export class Constraints extends SnippetBase {
  items: List<ConstraintItem>

  constructor({ context, items }: ConstraintsArgs) {
    super({ context })

    this.items = items
  }

  /** `nothing` when the schema sets no constraint and no default. */
  static from({ context, items, defaultValue }: ConstraintsFromArgs): Constraints | Nothing {
    // `null` is a default the docs do not show.
    const shown = Nothing.is(defaultValue) || defaultValue === null ? nothing : String(defaultValue)
    const list = new List([
      ...items,
      Constraint.from({ context, label: 'default', value: InlineCode.from({ context, value: shown }) })
    ])

    return list.isNothing() ? nothing : new Constraints({ context, items: list })
  }

  override toString(): string {
    return `(${this.items})`
  }
}
