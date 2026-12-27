/** An offset that has no counterpart in the formatted text. */
const UNMAPPED = -1

/** How many tokens must agree before the two texts count as in step again. */
const RESYNC_MATCH = 5

/** How far apart the texts can be, in tokens, when they come back in step. */
const RESYNC_REACH = 100

/** After this many failed searches only anchors are used, so a file costs bounded time. */
const MAX_FAILED_RESYNCS = 200

/** Above this size a gap of punctuation is not compared. */
const MAX_GAP_CELLS = 10_000

const toCodes = (characters: string): Set<number> =>
  new Set([...characters].map(character => character.charCodeAt(0)))

const whitespace = toCodes(' \t\r\n')
const quotes = toCodes('\'"`')

/** Punctuation that a formatter adds, removes or replaces. */
const loosePunctuation = toCodes(',;()\'"`{}\\')

/** The tokens of a text: where each starts and ends. */
type Tokens = { starts: Int32Array; ends: Int32Array; count: number }

/**
 * Finds where each character of `raw` is in `formatted`: the result has the
 * formatted offset at each raw offset, or -1 for a character that has none
 * (whitespace, a removed comma).
 *
 * It needs no parser, so it works for every language. A formatter keeps the
 * names, keywords, operators and literals of a file, and changes whitespace and
 * some punctuation. The first pass matches the words and symbols that stay. The
 * second matches the punctuation between two of them. Offsets are UTF-16 code
 * units, as the spans of a sidecar are.
 */
export const toOffsetMap = (raw: string, formatted: string): Int32Array => {
  const map = new Int32Array(raw.length).fill(UNMAPPED)
  const rawTokens = toTokens(raw)
  const formattedTokens = toTokens(formatted)

  const agree = (rawIndex: number, formattedIndex: number): boolean => {
    const rawStart = rawTokens.starts[rawIndex]
    const formattedStart = formattedTokens.starts[formattedIndex]
    const length = rawTokens.ends[rawIndex] - rawStart
    if (length !== formattedTokens.ends[formattedIndex] - formattedStart) return false

    for (let step = 0; step < length; step++) {
      if (raw.charCodeAt(rawStart + step) !== formatted.charCodeAt(formattedStart + step)) {
        return false
      }
    }
    return true
  }

  const agreeAhead = (rawIndex: number, formattedIndex: number): boolean => {
    for (let step = 0; step < RESYNC_MATCH; step++) {
      const rawEnded = rawIndex + step >= rawTokens.count
      const formattedEnded = formattedIndex + step >= formattedTokens.count
      if (rawEnded || formattedEnded) return rawEnded && formattedEnded
      if (!agree(rawIndex + step, formattedIndex + step)) return false
    }
    return true
  }

  let rawIndex = 0
  let formattedIndex = 0
  let failedResyncs = 0
  let anchors: Anchors | undefined
  // Where the gap of punctuation before the next match starts, in each text.
  let rawGap = 0
  let formattedGap = 0

  while (rawIndex < rawTokens.count && formattedIndex < formattedTokens.count) {
    if (agree(rawIndex, formattedIndex)) {
      const rawStart = rawTokens.starts[rawIndex]
      const formattedStart = formattedTokens.starts[formattedIndex]
      mapGap({
        map,
        raw,
        formatted,
        rawGap,
        rawOffset: rawStart,
        formattedGap,
        formattedOffset: formattedStart
      })

      rawGap = rawTokens.ends[rawIndex]
      formattedGap = formattedTokens.ends[formattedIndex]
      for (let offset = rawStart; offset < rawGap; offset++) {
        map[offset] = formattedStart + offset - rawStart
      }
      rawIndex++
      formattedIndex++
      continue
    }

    const skip = failedResyncs < MAX_FAILED_RESYNCS
      ? findResync(rawIndex, formattedIndex, agreeAhead)
      : undefined
    if (skip) {
      rawIndex += skip.raw
      formattedIndex += skip.formatted
      continue
    }

    failedResyncs++
    // Text that moved or changed, such as sorted imports: go on from the next
    // place that is certain.
    anchors ??= toAnchors(toRuns(raw, rawTokens), toRuns(formatted, formattedTokens))
    while (
      anchors.next < anchors.raw.length &&
      (anchors.raw[anchors.next] < rawIndex || anchors.formatted[anchors.next] < formattedIndex)
    ) anchors.next++
    if (anchors.next === anchors.raw.length) return map

    rawIndex = anchors.raw[anchors.next]
    formattedIndex = anchors.formatted[anchors.next]
  }

  mapGap({
    map,
    raw,
    formatted,
    rawGap,
    rawOffset: raw.length,
    formattedGap,
    formattedOffset: formatted.length
  })

  return map
}

/** The words and symbols that a formatter keeps. A symbol is one character. */
const toTokens = (text: string): Tokens => {
  const starts = new Int32Array(text.length)
  const ends = new Int32Array(text.length)
  let count = 0
  let offset = 0

  while (offset < text.length) {
    const code = text.charCodeAt(offset)
    if (whitespace.has(code) || loosePunctuation.has(code)) {
      offset++
      continue
    }
    starts[count] = offset++
    if (isWordCode(code)) {
      while (offset < text.length && isWordCode(text.charCodeAt(offset))) offset++
    }
    ends[count++] = offset
  }

  return { starts, ends, count }
}

/** Letters, digits, `_`, and everything that is not ASCII. */
const isWordCode = (code: number): boolean =>
  (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) ||
  code === 95 || code > 127

type Skip = { raw: number; formatted: number }

/** The smallest skip in the two texts after which they agree again. */
const findResync = (
  rawIndex: number,
  formattedIndex: number,
  agreeAhead: (rawIndex: number, formattedIndex: number) => boolean
): Skip | undefined => {
  for (let distance = 1; distance < RESYNC_REACH; distance++) {
    for (let raw = 0; raw <= distance; raw++) {
      const formatted = distance - raw
      if (agreeAhead(rawIndex + raw, formattedIndex + formatted)) return { raw, formatted }
    }
  }
  return undefined
}

/** Where the two texts are certain to agree, by token index, in the order of both. */
type Anchors = { raw: number[]; formatted: number[]; next: number }

/** By run of `RESYNC_MATCH` tokens: the index where it starts, or `REPEATED`. */
type Runs = Map<string, number>

const REPEATED = -1

const toRuns = (text: string, { starts, ends, count }: Tokens): Runs => {
  const runs: Runs = new Map()
  for (let index = 0; index < count; index++) {
    const tokens: string[] = []
    // A run that the end of the text cuts short is shorter, so it is its own key.
    for (let step = index; step < Math.min(index + RESYNC_MATCH, count); step++) {
      tokens.push(text.slice(starts[step], ends[step]))
    }
    const key = tokens.join(' ')
    runs.set(key, runs.has(key) ? REPEATED : index)
  }
  return runs
}

/**
 * The runs of tokens that each text has one time, and of those the most that
 * come in the same order in both: the longest increasing subsequence, as in a
 * patience diff.
 */
const toAnchors = (rawRuns: Runs, formattedRuns: Runs): Anchors => {
  const raw: number[] = []
  const formatted: number[] = []
  // A Map keeps the order of the text, so `raw` increases.
  for (const [key, rawIndex] of rawRuns) {
    const formattedIndex = formattedRuns.get(key) ?? REPEATED
    if (rawIndex === REPEATED || formattedIndex === REPEATED) continue
    raw.push(rawIndex)
    formatted.push(formattedIndex)
  }

  // tails[length]: the pair that ends the best sequence of that length + 1.
  const tails: number[] = []
  const previous = new Int32Array(raw.length).fill(-1)
  for (let pair = 0; pair < raw.length; pair++) {
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (formatted[tails[middle]] < formatted[pair]) low = middle + 1
      else high = middle
    }
    if (low > 0) previous[pair] = tails[low - 1]
    tails[low] = pair
  }

  const kept: number[] = []
  for (let pair = tails.at(-1) ?? -1; pair !== -1; pair = previous[pair]) kept.push(pair)
  kept.reverse()

  return {
    raw: kept.map(pair => raw[pair]),
    formatted: kept.map(pair => formatted[pair]),
    next: 0
  }
}

type MapGapArgs = {
  map: Int32Array
  raw: string
  formatted: string
  rawGap: number
  rawOffset: number
  formattedGap: number
  formattedOffset: number
}

/** Maps the punctuation between two matches: the longest order that both texts share. */
const mapGap = (args: MapGapArgs): void => {
  const { map, raw, formatted } = args
  const from = toPunctuation(raw, args.rawGap, args.rawOffset)
  if (from.length === 0) return
  const to = toPunctuation(formatted, args.formattedGap, args.formattedOffset)
  if (to.length === 0 || from.length * to.length > MAX_GAP_CELLS) return

  const same = (i: number, j: number): boolean =>
    isSamePunctuation(raw.charCodeAt(from[i]), formatted.charCodeAt(to[j]))

  // lengths[i * width + j]: the length of the longest shared order from i and j on.
  const width = to.length + 1
  const lengths = new Uint16Array((from.length + 1) * width)
  for (let i = from.length - 1; i >= 0; i--) {
    for (let j = to.length - 1; j >= 0; j--) {
      lengths[i * width + j] = same(i, j)
        ? lengths[(i + 1) * width + j + 1] + 1
        : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1])
    }
  }

  let i = 0
  let j = 0
  while (i < from.length && j < to.length) {
    if (same(i, j)) map[from[i++]] = to[j++]
    else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i++
    else j++
  }
}

const toPunctuation = (text: string, start: number, end: number): number[] => {
  const offsets: number[] = []
  for (let offset = start; offset < end; offset++) {
    if (loosePunctuation.has(text.charCodeAt(offset))) offsets.push(offset)
  }
  return offsets
}

const isSamePunctuation = (first: number, second: number): boolean =>
  first === second || (quotes.has(first) && quotes.has(second))

/** A range of text: `to` is the offset after its last character. */
export type TextSpan = { from: number; to: number }

/** The formatted range of a raw range, or `undefined` when none of its text was found. */
export const toFormattedSpan = (
  offsetMap: Int32Array,
  { from, to }: TextSpan
): TextSpan | undefined => {
  let first = from
  while (first < to && offsetMap[first] === UNMAPPED) first++
  if (first >= to) return undefined

  let last = to - 1
  while (offsetMap[last] === UNMAPPED) last--
  return { from: offsetMap[first], to: offsetMap[last] + 1 }
}
