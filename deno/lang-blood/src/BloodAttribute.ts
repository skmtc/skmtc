import type { Stringable } from '@skmtc/core/Stringable'
import { BloodList, type BloodListItem } from '@/src/BloodList.ts'

/** Constructor arguments for {@link BloodAttribute}. */
export type BloodAttributeArgs = {
  /** The name of the attribute: `derive`, `std.Json`, `http.get`. */
  name: string
  /** What is in its brackets. `undefined` and `null` are absent items. */
  arguments: BloodListItem<Stringable>[]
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
  arguments: BloodList

  constructor({ name, arguments: items }: BloodAttributeArgs) {
    this.name = name
    this.arguments = BloodList.toArguments(items)
  }

  toString(): string {
    return this.arguments.values.length === 0 ? '' : `@${this.name}(${this.arguments})\n`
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
