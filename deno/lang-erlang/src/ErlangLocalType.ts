/**
 * A type of the module that reads it, by its name: `t()`,
 * `get_pets_params()`.
 */
export class ErlangLocalType {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `${this.name}()`
  }
}
