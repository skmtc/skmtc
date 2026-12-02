import { toQuoted } from '@/src/escape.ts'

/**
 * A string of the document as an Erlang string literal, in double quotes:
 * `"A \"pet\"."`.
 *
 * An Erlang string is a list of characters. For the text of a JSON key or
 * a JSON value, which `json:decode/1` gives as a binary, use
 * {@link import('@/src/toBinaryLiteral.ts').toBinaryLiteral}.
 */
export const toStringLiteral = (value: string): string => toQuoted({ text: value, quote: '"' })
