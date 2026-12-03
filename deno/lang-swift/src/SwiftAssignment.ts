/**
 * The statement of an initializer that stores a parameter in the property
 * of the same name: `self.id = id`.
 */
export class SwiftAssignment {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `self.${this.name} = ${this.name}`
  }
}
