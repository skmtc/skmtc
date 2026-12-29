import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Constructor arguments for {@link BloodAttribute}. */
export type BloodAttributeArgs = {
  /** The name of the attribute: `derive`, `std.Json`, `http.get`. */
  name: string
  /** What is in its brackets. An item that is `nothing` is absent. */
  arguments: (Stringable | Maybe<Stringable>)[]
}

/**
 * An attribute, with a line break after it:
 * `@std.Json(rename: "recipeNotes", omit_empty)`.
 *
 * With no arguments it renders nothing, so a field that needs none has no
 * empty attribute above it.
 */
export class BloodAttribute {
  name: string
  arguments: List

  constructor({ name, arguments: items }: BloodAttributeArgs) {
    this.name = name
    this.arguments = new List(items)
  }

  toString(): string {
    return this.arguments.isNothing() ? '' : `@${this.name}(${this.arguments})\n`
  }
}

/** Constructor arguments for {@link BloodNamedArgument}. */
export type BloodNamedArgumentArgs = {
  name: string
  value: Stringable
}

/** An argument with its name: `rename: "recipeNotes"`, `status: 201`, `cake_id: str`. */
export class BloodNamedArgument {
  name: string
  value: Stringable

  constructor({ name, value }: BloodNamedArgumentArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name}: ${this.value}`
  }
}
