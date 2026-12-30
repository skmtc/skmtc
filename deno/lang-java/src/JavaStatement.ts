import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Arguments for {@link JavaAssignment}. */
export type JavaAssignmentArgs = {
  /** The name of the field. */
  field: string
  /** What the field gets: the name of a parameter, a {@link JavaNew}. */
  value: Stringable
}

/** The statement that sets a field of its object: `this.client = client;`. */
export class JavaAssignment {
  field: string
  value: Stringable

  constructor({ field, value }: JavaAssignmentArgs) {
    this.field = field
    this.value = value
  }

  toString(): string {
    return `this.${this.field} = ${this.value};`
  }
}

/** The statement that ends a method with a value: `return client;`. */
export class JavaReturn {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return `return ${this.value};`
  }
}

/** Arguments for {@link JavaNew}. */
export type JavaNewArgs = {
  type: Stringable
  arguments?: (Stringable | Maybe<Stringable>)[]
}

/** A new object of a class: `new PetsService(client)`. */
export class JavaNew {
  type: Stringable
  arguments: List

  constructor({ type, arguments: constructorArguments = [] }: JavaNewArgs) {
    this.type = type
    this.arguments = new List(constructorArguments)
  }

  toString(): string {
    return `new ${this.type}(${this.arguments})`
  }
}
