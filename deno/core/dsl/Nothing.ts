import type { Stringable } from '@/dsl/Stringable.ts'

/**
 * Marks a {@link Nothing}. `Symbol.for` gives every copy of `@skmtc/core` in a
 * bundle the same symbol, so {@link Nothing.is} also knows a `Nothing` that
 * another copy made. `instanceof` would not.
 */
const nothingBrand: unique symbol = Symbol.for('@skmtc/core/Nothing')

/**
 * A value that is absent. It renders `''`.
 *
 * Use the shared instance {@link nothing}, and test for it with
 * {@link Nothing.is}. A `List` drops a `Nothing` item, and its separator.
 *
 * @example A part that exists only when its input is present
 * ```ts
 * import { Nothing, nothing, type Maybe } from '@skmtc/core'
 *
 * class BodyOption {
 *   description: string
 *
 *   constructor({ description }: { description: string }) {
 *     this.description = description
 *   }
 *
 *   static from({ description }: { description: Maybe<string> }): BodyOption | Nothing {
 *     return Nothing.is(description) ? nothing : new BodyOption({ description })
 *   }
 *
 *   toString(): string {
 *     return `.option('--body <value>', ${JSON.stringify(this.description)})`
 *   }
 * }
 * ```
 */
export class Nothing implements Stringable {
  /** The mark that {@link Nothing.is} tests. */
  readonly [nothingBrand]: true = true

  /**
   * True when `value` is a `Nothing`, from this copy of `@skmtc/core` or from
   * another one. `null`, `undefined`, `''`, `0` and `false` are not.
   */
  static is(value: unknown): value is Nothing {
    return typeof value === 'object' && value !== null && nothingBrand in value
  }

  /** Always true: a `Nothing` renders nothing. */
  isNothing(): true {
    return true
  }

  /** Renders `''`. */
  toString(): string {
    return ''
  }
}

/** The shared {@link Nothing}. */
export const nothing: Nothing = new Nothing()

/** A value of type `T`, or {@link Nothing} when it is absent. */
export type Maybe<T> = T | Nothing

/**
 * `nothing` for `undefined`, else the value itself (Effect's
 * `Option.fromUndefinedOr`). `null`, `''`, `0` and `false` are values.
 */
export const fromUndefined = <T>(value: Maybe<T> | undefined): Maybe<T> => {
  return value === undefined ? nothing : value
}

/**
 * A value that can be absent at render: a {@link Nothing}, or a `List` with no
 * present item. Its `isNothing()` reads its own state. It never renders.
 */
export type CanBeNothing = Stringable & {
  isNothing(): boolean
}

/**
 * True when `value` renders nothing: a {@link Nothing}, or a value whose
 * `isNothing()` returns true (a `List` with no present item). A string, and
 * any other value, is present.
 */
export const isNothing = (value: Stringable): boolean => {
  return canBeNothing(value) && value.isNothing()
}

const canBeNothing = (value: Stringable): value is CanBeNothing => {
  return typeof value === 'object' && 'isNothing' in value && typeof value.isNothing === 'function'
}
