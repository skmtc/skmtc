import { ImportBase } from '@skmtc/core/ImportBase'

/** Constructor arguments for {@link ErlangImport}. */
export type ErlangImportArgs = {
  /** The module as registered: an export path (`@/order_model.erl`). */
  module: string
}

/**
 * Erlang's import: nothing.
 *
 * An Erlang module reads a type or a function of another module through
 * the name of that module (`order_model:t()`, `order_model:decode(Json)`),
 * with no declaration at the top of the file. The engine registers an
 * import for each definition that a file refers to in another file. This
 * class takes it and renders no text.
 *
 * The `-import` attribute of Erlang lets a module call a function with no
 * module name. Erlang style advises against it, and generated code does
 * not use it.
 */
export class ErlangImport extends ImportBase {
  module: string

  constructor({ module }: ErlangImportArgs) {
    super()
    this.module = module
  }

  override mergeKey(): string {
    return this.module
  }

  /** Two imports of one module are the same import. */
  override merge(_other: ImportBase): ErlangImport {
    return this
  }

  override toString(): string {
    return ''
  }
}
