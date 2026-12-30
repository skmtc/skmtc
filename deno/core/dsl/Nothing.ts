import type { Stringable } from '@/dsl/Stringable.ts'
import { presentBrand } from '@/dsl/presentBrand.ts'

/**
 * Marks a {@link Nothing}. `Symbol.for` gives every copy of `@skmtc/core` in a
 * bundle the same symbol, so {@link Nothing.is} also knows a `Nothing` that
 * another copy made. `instanceof` would not.
 */
const nothingBrand: unique symbol = Symbol.for('@skmtc/core/Nothing')

/**
 * What {@link Present.map} gives for what its function builds. A `Maybe` and a
 * snippet are the result as they are, so a `Maybe` never holds a `Maybe`. Any
 * other value is the result in a `Present`.
 */
export type Built<U> = U extends Nothing ? Nothing : U extends Present<unknown> ? U : Present<U>

/**
 * A value that is present. It renders the value, so a template literal needs
 * no extra step: `${description}`.
 *
 * Read the value as data with {@link Present.value}, after `Nothing.is` has
 * ruled out a `Nothing`. Most code does not read it: it uses `map`, `or` and
 * `valueOr`, which work on a `Present` and on a `Nothing`.
 *
 * @example Build a part, change a value, fall back
 * ```ts
 * import { type Maybe, Present } from '@skmtc/core'
 *
 * const description: Maybe<string> = new Present('A user\nMore text')
 *
 * const firstLine = description.map(text => text.split('\n')[0])
 * const shown = firstLine.valueOr('No description')
 * ```
 */
export class Present<T> implements Stringable {
  /** The value. */
  readonly inner: T

  constructor(inner: T) {
    this.inner = inner
  }

  /** The mark that {@link Present.is} tests. It is on the class, so an object does not hold it. */
  get [presentBrand](): true {
    return true
  }

  /** True when `value` is a `Present`, from this copy of `@skmtc/core` or from another one. */
  static is(value: unknown): value is Present<unknown> {
    return typeof value === 'object' && value !== null && presentBrand in value
  }

  /**
   * A `Maybe` of what `build` gives for the value. When `build` gives a
   * `Maybe`, that `Maybe` is the result.
   */
  map<U>(build: (value: T) => U): Built<U> | Nothing
  map(build: (value: T) => unknown): Maybe<unknown> {
    const built = build(this.inner)

    return Nothing.is(built) || Present.is(built) ? built : new Present(built)
  }

  /** This `Present`. The fallback is for a `Nothing`. */
  or<U>(_fallback: Maybe<U>): Maybe<T | U> {
    return this
  }

  /** The value. The fallback is for a `Nothing`. */
  valueOr<U>(_fallback: U): T | U {
    return this.inner
  }

  /** The value. `make` is for a `Nothing`, and does not run here. */
  valueOrElse<U>(_make: () => U): T | U {
    return this.inner
  }

  /** True when the value itself renders nothing: a `List` with no present item. */
  isNothing(): boolean {
    return isNothing(this.inner)
  }

  /** Renders the value. */
  toString(): string {
    return `${this.inner}`
  }

  /**
   * What `JSON.stringify` writes for the value, so it writes the value and not
   * a wrapper. `JSON.stringify` calls `toJSON` once, on the `Present`, so a
   * value with a `toJSON` of its own (an `OasRef`) is asked here.
   */
  toJSON(): unknown {
    return hasToJson(this.inner) ? this.inner.toJSON() : this.inner
  }
}

/** A value that says how `JSON.stringify` writes it. */
type HasToJson = {
  toJSON(): unknown
}

const hasToJson = (value: unknown): value is HasToJson =>
  typeof value === 'object' && value !== null && 'toJSON' in value && typeof value.toJSON === 'function'

/**
 * A value that is absent. It renders `''`.
 *
 * Use the shared instance {@link nothing}, and test for it with
 * {@link Nothing.is}. A `List` drops a `Nothing` item, and its separator.
 *
 * @example A part that exists only when its input is present
 * ```ts
 * import type { Maybe } from '@skmtc/core'
 *
 * class BodyOption {
 *   description: string
 *
 *   constructor({ description }: { description: string }) {
 *     this.description = description
 *   }
 *
 *   toString(): string {
 *     return `.option('--body <value>', ${JSON.stringify(this.description)})`
 *   }
 * }
 *
 * const toBodyOption = (about: Maybe<string>): Maybe<BodyOption> =>
 *   about.map(description => new BodyOption({ description }))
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

  /** This `Nothing`. There is no value to give to the function. */
  map(_build: (value: never) => unknown): Nothing {
    return this
  }

  /** The fallback. */
  or<U>(fallback: Maybe<U>): Maybe<U> {
    return fallback
  }

  /** The fallback. */
  valueOr<U>(fallback: U): U {
    return fallback
  }

  /**
   * What `make` gives. Use it in place of `valueOr` when the fallback does
   * work, such as a producer that registers an import: it runs only here.
   */
  valueOrElse<U>(make: () => U): U {
    return make()
  }

  /** Always true: a `Nothing` renders nothing. */
  isNothing(): true {
    return true
  }

  /** Renders `''`. */
  toString(): string {
    return ''
  }

  /** `undefined`, so `JSON.stringify` leaves the key out. */
  toJSON(): undefined {
    return undefined
  }
}

/** The shared {@link Nothing}. */
export const nothing: Nothing = new Nothing()

/** A {@link Present} value of type `T`, or {@link Nothing} when it is absent. */
export type Maybe<T> = Present<T> | Nothing

function fromUndefined<T extends Nothing | Present<unknown>>(value: T | undefined): T | Nothing
function fromUndefined<T>(value: T | undefined): Maybe<T>
function fromUndefined(value: unknown): Maybe<unknown> {
  if (value === undefined) {
    return nothing
  }

  return Nothing.is(value) || Present.is(value) ? value : new Present(value)
}

/** The functions that make a {@link Maybe} from a value that is not one. */
export const Maybe: {
  /**
   * `nothing` for `undefined`, else a {@link Present} of the value (Effect's
   * `Option.fromUndefinedOr`). `null`, `''`, `0` and `false` are values. A
   * value that is a `Maybe` already is the result as it is, so a `Maybe`
   * never holds a `Maybe`, as with {@link Present.map}.
   */
  fromUndefined: {
    <T extends Nothing | Present<unknown>>(value: T | undefined): T | Nothing
    <T>(value: T | undefined): Maybe<T>
  }
} = { fromUndefined }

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
export const isNothing = (value: unknown): boolean => {
  return canBeNothing(value) && value.isNothing()
}

const canBeNothing = (value: unknown): value is CanBeNothing => {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  // A property read, not `in`: V8 runs `in` slowly when it meets many classes
  // at one place, and a list reads this for each item it writes.
  const candidate: { isNothing?: unknown } = value

  return typeof candidate.isNothing === 'function'
}
