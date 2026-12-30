import { ImportBase } from '@skmtc/core'
import { List } from '@skmtc/core/List'
import { Maybe, nothing } from '@skmtc/core/Nothing'
import type { TsIdentifier } from './TsIdentifier.ts'
import { isTypeOnly, type TsEntityType } from './createIdentifier.ts'

/**
 * The concise import form a TypeScript generator passes to `register` —
 * `'z'`, `{ User: 'IUser' }` (aliased record), or
 * `{ name, alias?, type? }` (the `type: 'type'` tag drives type-only
 * imports under `verbatimModuleSyntax`). Owned by this package: the
 * concise vocabulary is language-specific, so each `lang-*` package
 * defines its own; the neutral engine never sees it.
 */
export type ImportNameArg =
  | string
  | { [name: string]: string }
  | { name: string; alias?: string; type?: TsEntityType }

/**
 * A single imported symbol on a {@link TsImport}.
 *
 * `typeOnly` drives TypeScript's `verbatimModuleSyntax` handling — a
 * per-name `type` keyword, or a statement-level `import type { … }` when
 * every specifier is type-only. `name === '*'` (with an `alias`) is a
 * namespace import (`import * as X from '…'`).
 */
export type TsImportSpecifier = {
  name: string
  alias?: string
  typeOnly: boolean
}

const renderSpecifier = (specifier: TsImportSpecifier): string => {
  const base = specifier.alias ? `${specifier.name} as ${specifier.alias}` : specifier.name
  return specifier.typeOnly ? `type ${base}` : base
}

/**
 * Convert one concise {@link ImportNameArg} (the ergonomic form a TS
 * generator passes — `'z'`, `{ User: 'IUser' }`, `{ name, type: 'type' }`)
 * into a structured {@link TsImportSpecifier}. The concise form lives only
 * at this conversion boundary; everything downstream is structured.
 */
const toSpecifier = (argument: ImportNameArg): TsImportSpecifier => {
  if (typeof argument === 'string') {
    return { name: argument, typeOnly: false }
  }

  if ('name' in argument && typeof argument.name === 'string') {
    return { name: argument.name, alias: argument.alias, typeOnly: argument.type === 'type' }
  }

  const entry = Object.entries(argument)[0]
  if (entry === undefined || typeof entry[1] !== 'string') {
    throw new Error(`Invalid import specifier: ${JSON.stringify(argument)}`)
  }
  return { name: entry[0], alias: entry[1], typeOnly: false }
}

/** Constructor arguments for {@link NamespaceImport}. */
type NamespaceImportArgs = {
  specifier: TsImportSpecifier
}

/** A whole module under one name: `* as v`. */
class NamespaceImport {
  specifier: TsImportSpecifier

  constructor({ specifier }: NamespaceImportArgs) {
    this.specifier = specifier
  }

  toString(): string {
    return `* as ${this.specifier.alias}`
  }
}

/** Constructor arguments for {@link NamedImports}. */
type NamedImportsArgs = {
  specifiers: TsImportSpecifier[]
  /** Every name is a type, so `type` is written once, before the braces. */
  typeOnly: boolean
}

/** The names imported from a module: `{z, type ZodType}`, or `type {User}`. */
class NamedImports {
  names: List<string>
  typeOnly: boolean

  constructor({ specifiers, typeOnly }: NamedImportsArgs) {
    this.names = new List(
      specifiers.map(specifier => renderSpecifier(typeOnly ? { ...specifier, typeOnly: false } : specifier))
    )
    this.typeOnly = typeOnly
  }

  toString(): string {
    return this.typeOnly ? `type {${this.names}}` : `{${this.names}}`
  }
}

/**
 * TypeScript's concrete {@link ImportBase}: one module's worth of imported
 * symbols. Owns the TS import rendering (per-name `type` tags, the
 * statement-level `import type { … }` shortcut, aliases, and namespace
 * imports) via the shared {@link List} helper, so its output is identical
 * to the engine's legacy `Import`.
 */
export class TsImport extends ImportBase {
  module: string
  specifiers: TsImportSpecifier[]
  /** What the statement imports: a namespace, names, or both. */
  clause: List<NamespaceImport | NamedImports>

  constructor(module: string, specifiers: TsImportSpecifier[]) {
    super()
    this.module = module
    this.specifiers = specifiers

    const namespace = Maybe.fromUndefined(specifiers.find(({ name }) => name === '*'))
    const named = specifiers.filter(({ name }) => name !== '*')

    this.clause = new List<NamespaceImport | NamedImports>([
      namespace.map(specifier => new NamespaceImport({ specifier })),
      named.length > 0 || namespace.isNothing()
        ? new NamedImports({
            specifiers: named,
            // Statement-level `import type { … }` when there's no namespace and
            // every named import is type-only. The per-name `type` form is
            // equally valid; this is purely the more readable output.
            typeOnly: named.length > 0 && namespace.isNothing() && named.every(({ typeOnly }) => typeOnly)
          })
        : nothing
    ])
  }

  /** Build from the concise `{ module: ImportNameArg[] }` form a generator passes. */
  static fromConcise(module: string, names: ImportNameArg[]): TsImport {
    return new TsImport(module, names.map(toSpecifier))
  }

  /**
   * Build the import of a single {@link TsIdentifier} from `module` — the
   * cross-file import a Driver registers when a generator references a
   * peer's Definition. The identifier's `type` drives `typeOnly` (so a type
   * identifier emits `import { type X }`).
   */
  static fromIdentifier(module: string, identifier: TsIdentifier): TsImport {
    return new TsImport(module, [{ name: identifier.name, typeOnly: isTypeOnly(identifier.type) }])
  }

  override mergeKey(): string {
    return this.module
  }

  override merge(other: ImportBase): TsImport {
    if (!(other instanceof TsImport)) {
      throw new Error(`Cannot merge a TsImport with a ${other.constructor.name}`)
    }

    // Dedup on the rendered specifier (the encoded form) — matching the
    // engine's legacy `Set<string>` dedup, where `type Foo` and `Foo` are
    // distinct entries.
    const byRendered = new Map<string, TsImportSpecifier>()
    for (const specifier of [...this.specifiers, ...other.specifiers]) {
      byRendered.set(renderSpecifier(specifier), specifier)
    }
    return new TsImport(this.module, [...byRendered.values()])
  }

  override toString(): string {
    return `import ${this.clause} from '${this.module}'`
  }
}
