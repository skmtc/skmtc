import { type Maybe, Nothing } from '@skmtc/core'

/** `undefined` for `nothing`, else the value itself: a `Maybe` field of core, read as this package's own optional values. */
export const omitNothing = <T>(value: Maybe<T> | undefined): T | undefined => {
  return Nothing.is(value) ? undefined : value
}
