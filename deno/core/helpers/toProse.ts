import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'

/**
 * A `title`, `description` or `summary` of the document as an OAS class holds
 * it: the text with no whitespace around it, or `nothing` when the document
 * leaves it out, gives `''`, or gives only whitespace. Whitespace inside the
 * text stays, line breaks included.
 *
 * The parsers call it where they read the text from the document. The OAS
 * classes store what they get and convert nothing. The merge of the keywords
 * next to a reference (`toSiblingAnnotations`) calls it for a keyword that
 * the reference gives, so `{ allOf: [{ $ref }], description: '' }` still
 * removes the target's description.
 */
export const toProse = (value: string | undefined): Maybe<string> => {
  const text = (value ?? '').trim()

  return text === '' ? nothing : new Present(text)
}
