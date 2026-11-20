import { type Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'

/**
 * A `title`, `description` or `summary` as an OAS class holds it: the text, or
 * `nothing` when the document leaves it out, gives `''`, or gives only
 * whitespace. Text with content stays as written.
 *
 * A class calls it in its constructor, after the keywords next to a reference
 * are merged over the target's (`toSiblingAnnotations`). The merge reads the
 * raw value, so `{ allOf: [{ $ref }], description: '' }` still removes the
 * target's description.
 */
export const toProse = (value: Maybe<string> | undefined): Maybe<string> => {
  return value === undefined || Nothing.is(value) || value.trim() === '' ? nothing : value
}
