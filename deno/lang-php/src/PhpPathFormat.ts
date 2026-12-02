import { toStringLiteral } from '@/src/toStringLiteral.ts'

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

  constructor(path: string) {
    this.path = path
    this.placeholders = Array.from(path.matchAll(PLACEHOLDER), ([, name]) => name)
  }

  toString(): string {
    return toStringLiteral(
      this.path.replace(/^\/+/, '').replaceAll('%', '%%').replaceAll(PLACEHOLDER, '%s')
    )
  }
}
