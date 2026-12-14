import { type TaggedSite, toTaggedSites } from '../full/toTaggedSites.ts'
import { PATTERN_TAG } from './patterns.ts'

/**
 * Each object of a document that has the tag `x-skmtc-pattern`: the schema or
 * the operation of a pattern of Cake Shop Names, with the keys from the root of
 * the document to it.
 */
export const toTaggedPatterns = (document: unknown): TaggedSite[] =>
  toTaggedSites(document, [], PATTERN_TAG)
