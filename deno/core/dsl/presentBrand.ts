/**
 * Marks a value that is present: a `Present`, or a snippet, which is present
 * by itself. `Symbol.for` gives every copy of `@skmtc/core` in a bundle the
 * same symbol, so `Present.is` also knows a value that another copy made.
 * `instanceof` would not.
 */
export const presentBrand: unique symbol = Symbol.for('@skmtc/core/Present')
