/** Constructor arguments for {@link ErlangFunRef}. */
export type ErlangFunRefArgs = {
  /** The name of the function: `from_json`. */
  name: string
  /** The number of its arguments. */
  arity: number
}

/**
 * A function of the module itself, as a value: `fun from_json/1`. It is
 * the form for a function that is given to another function.
 */
export class ErlangFunRef {
  name: string
  arity: number

  constructor({ name, arity }: ErlangFunRefArgs) {
    this.name = name
    this.arity = arity
  }

  toString(): string {
    return `fun ${this.name}/${this.arity}`
  }
}

/** Constructor arguments for {@link ErlangRemoteFunRef}. */
export type ErlangRemoteFunRefArgs = ErlangFunRefArgs & {
  /** The module that has the function: `pet_model`. */
  module: string
}

/** A function of another module, as a value: `fun pet_model:from_json/1`. */
export class ErlangRemoteFunRef {
  module: string
  name: string
  arity: number

  constructor({ module, name, arity }: ErlangRemoteFunRefArgs) {
    this.module = module
    this.name = name
    this.arity = arity
  }

  toString(): string {
    return `fun ${this.module}:${this.name}/${this.arity}`
  }
}
