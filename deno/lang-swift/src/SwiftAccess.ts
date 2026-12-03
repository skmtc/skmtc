/** Constructor arguments for {@link SwiftAccess}. */
export type SwiftAccessArgs = {
  /** Whether code outside the module can read the declaration. Defaults to `true`. */
  exported?: boolean
}

/**
 * The access level of a declaration, with the space after it: `public `,
 * or nothing for a declaration that only its own module reads.
 *
 * Swift gives a declaration with no access level to its module only. A
 * generated SDK is a module of its own, so its types and their members
 * are `public`.
 */
export class SwiftAccess {
  exported: boolean

  constructor({ exported = true }: SwiftAccessArgs = {}) {
    this.exported = exported
  }

  toString(): string {
    return this.exported ? 'public ' : ''
  }
}
