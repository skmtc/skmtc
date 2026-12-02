import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** A `{name}` of an OpenAPI path. */
const PLACEHOLDER = /\{([^{}]+)\}/g

/**
 * An OpenAPI path, as Java code holds it: a string literal that keeps
 * each `{name}`.
 *
 * ```ts
 * new JavaPathTemplate('/pets/{petId}')
 * ```
 *
 * renders `"/pets/{petId}"`. Java has no string with values in it, so the
 * code that sends the request puts a value in the place of each
 * `{name}`. `placeholders` has each name, in the order of the path.
 */
export class JavaPathTemplate {
  path: string
  placeholders: string[]

  constructor(path: string) {
    this.path = path
    this.placeholders = Array.from(path.matchAll(PLACEHOLDER), ([, name]) => name)
  }

  toString(): string {
    return toStringLiteral(this.path)
  }
}
