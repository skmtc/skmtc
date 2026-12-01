import type { ResultRange } from '@/protocol'

/** Ranges longer than this, or over several lines, are shortened. */
const MAX_LENGTH = 120

/** How far back a key is looked for: a minified document is one long line. */
const MAX_KEY_LENGTH = 300

/** A result's range and the text of the line it starts on. */
export type UnderlineArgs = {
  range: ResultRange
  lineText: string
}

/**
 * The part of a result's range to underline.
 *
 * Spectral's range for an object or an array is all of it, which starts right
 * after its key. An underline that long hides the problem, so it goes under
 * the key instead, or under the first line where there is no key.
 */
export const toUnderline = ({ range, lineText }: UnderlineArgs): ResultRange => {
  const { line } = range.start
  // Spectral has -1 for an empty item in a YAML flow collection.
  const character = Math.max(0, range.start.character)
  const isShort = range.end.line === line && range.end.character - character <= MAX_LENGTH
  if (isShort) return { start: { line, character }, end: range.end }

  const key = findKey(lineText.slice(Math.max(0, character - MAX_KEY_LENGTH), character))
  if (key) {
    const end = character - key.charactersAfter
    return { start: { line, character: end - key.length }, end: { line, character: end } }
  }

  const lineEnd = lineText.trimEnd().length
  const end = range.end.line === line ? range.end.character : lineEnd
  return {
    start: { line, character },
    end: { line, character: Math.max(character, Math.min(end, lineEnd, character + MAX_LENGTH)) }
  }
}

/** A key at the end of a piece of text. */
type Key = {
  length: number
  /** The colon and spaces after it. */
  charactersAfter: number
}

const QUOTED_KEY = /(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')$/

/**
 * A plain YAML key goes back to a list dash or to where a flow collection
 * starts an entry. A brace inside a key, as in `/pets/{id}`, has no space
 * after it.
 */
const BEFORE_PLAIN_KEY = /^.*(?:[{[,]\s+|(?:^|\s)[-?]\s+)|^\s+/

/** The key that `text` ends with, when it ends with one and its colon. */
const findKey = (text: string): Key | undefined => {
  const colon = text.trimEnd()
  if (!colon.endsWith(':')) return undefined

  const body = colon.slice(0, -1).trimEnd()
  const key = QUOTED_KEY.exec(body)?.[0] ?? body.replace(BEFORE_PLAIN_KEY, '')
  if (key.length === 0) return undefined
  return { length: key.length, charactersAfter: text.length - body.length }
}
