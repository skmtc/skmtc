import { IdentifierBase } from '@skmtc/core/dsl'
import type { IdentifierType } from '@skmtc/core/dsl'
import type { ErlangEntityType } from '@/src/createIdentifier.ts'

/**
 * What an Erlang projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to
 * {@link ErlangEntityType}.
 */
export type ErlangIdentifierType = IdentifierType & { type: ErlangEntityType }

/** Constructor arguments for {@link ErlangIdentifier}. */
export type ErlangIdentifierArgs = {
  name: string
  /** The arity of a `function`, as text: `'1'`. No other kind reads it. */
  typeName?: string
  exported?: boolean
  type: ErlangEntityType
}

/**
 * Erlang's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `module` | nothing: the file writes the `-module` line |
 * | `type` | `-type order_id() :: ` |
 * | `function` | nothing: the value writes the spec and the clauses, and the name is in both |
 *
 * {@link import('@/src/ErlangDefinition.ts').ErlangDefinition} puts the
 * value after it. To write the name into generated code, read `.name`.
 *
 * Erlang knows a function by its name and its arity. The engine has one
 * free field for an identifier, `typeName`, so the arity of a `function`
 * is there, as text. A `type` has no parameters, so its arity is 0.
 *
 * `exported` says whether the file lists the type or the function in its
 * `-export_type` or `-export` attribute. A module has no such list.
 */
export class ErlangIdentifier extends IdentifierBase {
  type: ErlangEntityType

  constructor({ name, typeName, exported, type }: ErlangIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type

    if (type === 'function' && !/^\d+$/.test(typeName ?? '')) {
      throw new Error(
        `The function '${name}' has no arity. Return the number of its arguments as 'typeName' ` +
          `from toIdentifierType: { type: 'function', typeName: '1' }.`
      )
    }
  }

  /** The number of arguments: of a function, what it is declared with, and 0 for a type. */
  get arity(): string {
    return this.type === 'function' ? `${this.typeName}` : '0'
  }

  /** The name with its arity, as an export list writes it: `decode/1`. */
  get signature(): string {
    return `${this.name}/${this.arity}`
  }

  /** A type and two functions of different arity can share a name, so the key has all three. */
  override declarationKey(): string {
    return `${this.type} ${this.signature}`
  }

  override toString(): string {
    switch (this.type) {
      case 'module':
      case 'function':
        return ''
      case 'type':
        return `-type ${this.name}() :: `
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to an {@link ErlangIdentifier}. */
export const isErlangIdentifier = (identifier: IdentifierBase): identifier is ErlangIdentifier =>
  identifier instanceof ErlangIdentifier
