/** Constructor arguments for {@link ErlangSignature}. */
export type ErlangSignatureArgs = {
  name: string
  /** The number of arguments: of a function, what it is declared with, and 0 for a type. */
  arity: string | number
}

/** A name with its arity, as an export attribute lists it: `decode/1`, `t/0`. */
export class ErlangSignature {
  name: string
  arity: string | number

  constructor({ name, arity }: ErlangSignatureArgs) {
    this.name = name
    this.arity = arity
  }

  toString(): string {
    return `${this.name}/${this.arity}`
  }
}
