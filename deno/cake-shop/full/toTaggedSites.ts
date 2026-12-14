import { isRecord } from '../merge.ts'
import { TAG } from './sites.ts'

/** A site of a document: the object with the tag `x-skmtc-edge-case`. */
export type TaggedSite = {
  /** The id of the edge case that the site is for. */
  id: string
  /** The keys from the root of the document to the object with the tag. */
  path: string[]
}

/**
 * Each object of a document that has the tag. The tag is `x-skmtc-edge-case`
 * for the sites of Full, and `x-skmtc-pattern` for the patterns of Names.
 */
export const toTaggedSites = (
  value: unknown,
  path: string[] = [],
  tagKey: string = TAG
): TaggedSite[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => toTaggedSites(item, [...path, String(index)], tagKey))
  }

  if (!isRecord(value)) {
    return []
  }

  const tag = value[tagKey]
  const below = Object.entries(value).flatMap(([key, child]) =>
    toTaggedSites(child, [...path, key], tagKey)
  )

  return typeof tag === 'string' ? [{ id: tag, path }, ...below] : below
}

/** Whether `path` is the path of the site, or of something in it. */
export const isInSite = ({ path: site }: TaggedSite, path: string[]): boolean =>
  site.every((key, index) => path[index] === key)
