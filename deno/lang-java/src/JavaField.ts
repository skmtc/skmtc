import type { Stringable } from '@skmtc/core/Stringable'

/** Arguments for {@link JavaField}. */
export type JavaFieldArgs = {
  /** The Java name: from `JavaName.toMemberName()`, and unique in its class. */
  name: string
  type: Stringable
}

/**
 * A field of a class that its constructor sets once:
 * `private final ApiClient client;`.
 */
export class JavaField {
  name: string
  type: Stringable

  constructor({ name, type }: JavaFieldArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `private final ${this.type} ${this.name};`
  }
}
