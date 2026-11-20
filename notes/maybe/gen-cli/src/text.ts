import { type Maybe, Nothing } from '@skmtc/core'

/**
 * Text as gen-cli renders it: the text, or `''` when there is none. Core gives
 * a `title`, `description` or `summary` as `Maybe<string>`; gen-cli's help
 * text is still a `string`, with `''` for none.
 */
export const toText = (value: Maybe<string> | undefined): string => {
  return value === undefined || Nothing.is(value) ? '' : value
}

/** The first value that has text, else `''`: `operation.description`, then `operation.summary`. */
export const firstText = (...values: (Maybe<string> | undefined)[]): string => {
  return toText(values.find((value) => toText(value) !== ''))
}
