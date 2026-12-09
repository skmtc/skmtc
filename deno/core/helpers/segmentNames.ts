import { camelCase } from '@/helpers/strings.ts'

/** A 32-bit FNV-1a hash, in base 36. */
export const toShortHash = (value: string): string =>
  [...value]
    .reduce((hash, char) => Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0, 0x811c9dc5)
    .toString(36)

const ALPHANUMERIC = /^[a-zA-Z0-9]+$/

/**
 * The segments of a pointer as one name, joined by `_`:
 * `Pet_properties_tag`. A segment that is not alphanumeric gets a hash, so
 * `@type` and `type` differ. `toModelName` names a ref target with this, and
 * `toInlineSchemaKey` the steps below a schema.
 */
export const toSegmentsName = (segments: readonly string[]): string =>
  segments.map(segment => (ALPHANUMERIC.test(segment) ? segment : `${camelCase(segment)}${toShortHash(segment)}`)).join('_')
