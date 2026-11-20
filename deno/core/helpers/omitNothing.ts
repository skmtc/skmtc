import { type Maybe, Nothing } from '@/dsl/Nothing.ts'

/**
 * `undefined` for `nothing`, else the value itself.
 *
 * When an OAS class writes itself back out as JSON (`toJsonSchema`, `toJSON`),
 * this leaves out a field that is `nothing`. `JSON.stringify` would otherwise
 * write `nothing` as `{}`.
 */
export const omitNothing = <T>(value: Maybe<T> | undefined): T | undefined => {
  return Nothing.is(value) ? undefined : value
}
