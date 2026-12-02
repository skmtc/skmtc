/** Constructor arguments for {@link ErlangRemoteType}. */
export type ErlangRemoteTypeArgs = {
  /** The module that has the type: `pet_model`. */
  module: string
  /** The name of the type in that module: `t`. */
  name: string
}

/**
 * A type of another module, read through the name of that module:
 * `pet_model:t()`, `api_client:client()`. A module needs no import to
 * name it.
 */
export class ErlangRemoteType {
  module: string
  name: string

  constructor({ module, name }: ErlangRemoteTypeArgs) {
    this.module = module
    this.name = name
  }

  toString(): string {
    return `${this.module}:${this.name}()`
  }
}
