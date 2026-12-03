/**
 * A variable, a parameter or a property where code reads it: `$petId`.
 *
 * Give it the name with no `$`, as
 * {@link import('@/src/PhpName.ts').PhpName.toVariableName} writes it.
 */
export class PhpVariable {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `$${this.name}`
  }
}
