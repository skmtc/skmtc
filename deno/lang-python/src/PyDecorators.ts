import type { Stringable } from '@skmtc/core'

/**
 * A value that has decorators: `decorators` holds each expression that
 * follows an `@`, in order from the top.
 *
 * The engine wraps the projection as the value of its definition, so a
 * projection of a decorated function has this field itself.
 *
 * @example
 * ```typescript
 * class ResourceAccessor extends AccessorBase {
 *   decorators = ['cached_property']
 * }
 * // renders: @cached_property
 * //          def pets(self) -> Pets: ...
 * ```
 */
export type PyDecorated = {
  decorators: Stringable[]
}

/** Whether a value has the `decorators` field of {@link PyDecorated}. */
export const isPyDecorated = (value: unknown): value is PyDecorated =>
  typeof value === 'object' && value !== null && 'decorators' in value &&
  Array.isArray(value.decorators)

/**
 * The decorators of a definition: one `@expression` line for each, above
 * the head. A value with none renders nothing.
 */
export class PyDecorators {
  expressions: Stringable[]

  constructor(value: unknown) {
    this.expressions = isPyDecorated(value) ? value.decorators : []
  }

  toString(): string {
    return this.expressions.map(expression => `@${expression}\n`).join('')
  }
}
