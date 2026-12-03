import { PhpString } from '@/src/PhpString.ts'

/** A `{name}` part of an OpenAPI path. */
const PLACEHOLDER = /{([^}]*)}/g

/**
 * An OpenAPI path as the format string of `sprintf`:
 * `/pets/{petId}/toys/{toyId}` is `'pets/%s/toys/%s'`.
 *
 * - Each `{name}` is `%s`. {@link placeholders} has the names in the
 *   order of the path, which is the order of the arguments.
 * - A `%` of the path is `%%`.
 * - The path has no leading slash: Guzzle then reads it below a base URI
 *   that ends in one, and keeps the path of the base URI.
 */
export class PhpPathFormat {
  path: string

  /** The names of the `{name}` parts, in the order of the path. */
  placeholders: string[]

  /** The path with no leading slash: `pets/{petId}`. */
  relative: string

  /** The format string: `'pets/%s'`. */
  format: PhpString

  constructor(path: string) {
    this.path = path
    this.relative = path.replace(/^\/+/, '')
    this.placeholders = Array.from(path.matchAll(PLACEHOLDER), ([, name]) => name)
    this.format = new PhpString(this.relative.replaceAll('%', '%%').replaceAll(PLACEHOLDER, '%s'))
  }

  toString(): string {
    return `${this.format}`
  }
}

/**
 * An OpenAPI path with no `{name}` part, as a string: `/pets` is `'pets'`.
 * It is not a format, so a `%` of the path stays one `%`.
 */
export class PhpPathLiteral {
  format: PhpPathFormat
  literal: PhpString

  constructor(format: PhpPathFormat) {
    this.format = format
    this.literal = new PhpString(format.relative)
  }

  toString(): string {
    return `${this.literal}`
  }
}
