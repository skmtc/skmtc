import { type Maybe, Nothing } from '@/dsl/Nothing.ts'

/**
 * `undefined` for `nothing`, else the value itself.
 *
 * When an OAS class is written back out as JSON (`toJSON`, and `toJsonSchema` in `core/test/`),
 * this leaves out a field that is `nothing`. `JSON.stringify` would otherwise
 * write `nothing` as `{}`.
 */
export const omitNothing = <T>(value: Maybe<T> | undefined): T | undefined => {
  return Nothing.is(value) ? undefined : value
}
