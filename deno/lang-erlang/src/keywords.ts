/**
 * The reserved words of Erlang. None of them is an atom without quotes:
 * `'end'` is an atom, and `end` closes a block.
 *
 * `maybe` and `else` are reserved from OTP 27, where the `maybe`
 * expression is on by default.
 */
export const erlangReservedWords: ReadonlySet<string> = new Set([
  'after',
  'and',
  'andalso',
  'band',
  'begin',
  'bnot',
  'bor',
  'bsl',
  'bsr',
  'bxor',
  'case',
  'catch',
  'cond',
  'div',
  'else',
  'end',
  'fun',
  'if',
  'let',
  'maybe',
  'not',
  'of',
  'or',
  'orelse',
  'receive',
  'rem',
  'try',
  'when',
  'xor',
])

/** A name that Erlang reads as an atom with no quotes, when it is not a reserved word. */
const PLAIN_ATOM = /^[a-z][a-zA-Z0-9_@]*$/

/** Whether `text` is an atom as it is: `pet_id`, and not `PetId`, `pet-id` or `end`. */
export const isPlainAtom = (text: string): boolean =>
  PLAIN_ATOM.test(text) && !erlangReservedWords.has(text)
