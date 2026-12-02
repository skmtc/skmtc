import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangList, type ErlangListItem } from '@/src/ErlangList.ts'

/** Constructor arguments for {@link ErlangRemoteType}. */
export type ErlangRemoteTypeArgs = {
  /** The module that has the type: `pet_model`. */
  module: string
  /** The name of the type in that module: `t`. */
  name: string
  /** The types that the type takes, in order: `api_client:error(error_model:t())`. Defaults to none. */
  parameters?: ErlangListItem<Stringable>[]
}

/**
 * A type of another module, read through the name of that module:
 * `pet_model:t()`, `api_client:client()`. A module needs no import to
 * name it.
 */
export class ErlangRemoteType {
  module: string
  name: string
  parameters: ErlangList

  constructor({ module, name, parameters = [] }: ErlangRemoteTypeArgs) {
    this.module = module
    this.name = name
    this.parameters = ErlangList.toArguments(parameters)
  }

  toString(): string {
    return `${this.module}:${this.name}(${this.parameters})`
  }
}
