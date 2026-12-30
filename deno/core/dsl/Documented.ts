import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import { type Maybe, Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import type { Stringable } from '@/dsl/Stringable.ts'

/**
 * A value that can carry the text of the comment above its declaration.
 *
 * A Driver gives a definition no description, so a projection carries it in
 * its `description` field. The definition of a language that writes the
 * comment above the name reads it with {@link toValueDescription}.
 *
 * The field is a `Maybe`: what a schema has, `new Present('…')` for a text
 * of the generator, or a producer that renders the text. A plain string does
 * not compile.
 */
export type Documented = {
  description?: Maybe<Stringable>
}

/**
 * The `description` of a value, or `nothing` when it has none.
 *
 * It throws when the field holds something that is not a `Maybe`. The types
 * refuse that, but a generator can run without a type check, and its comment
 * would be lost without a word.
 */
export const toValueDescription = (value: GeneratedValue): Maybe<Stringable> => {
  const { description } = value

  if (description === undefined) {
    return nothing
  }

  if (Nothing.is(description) || Present.is(description)) {
    return description
  }

  throw new Error(
    `The 'description' of '${value.constructor.name}' is not a Maybe. Use 'new Present(...)' for a text, or 'nothing' for none (from '@skmtc/core/Nothing').`
  )
}
