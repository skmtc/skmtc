import { Maybe } from '@/dsl/Nothing.ts'

/**
 * Constructor arguments for {@link IdentifierBase}.
 */
export type IdentifierBaseArgs = {
  /** The identifier name */
  name: string
  /** Optional type annotation, opaque to the engine (lang-interpreted) */
  typeName?: string
  /** Whether the identifier is exported. Defaults to `true`. */
  exported?: boolean
}

/**
 * The language-neutral coordination surface of a named entity in generated
 * code — the minimal data the engine reads.
 *
 * `IdentifierBase` is engine machinery: it rides `ContentSettings`, the
 * `(name, exportPath)` cross-generator cache key, and `DefinitionBase`. The
 * engine reads ONLY `.name` (the cache-key source); `typeName` and
 * `exported` are language-neutral facts it threads but never interprets.
 * Crucially it carries NO `type` — the per-language declaration vocabulary
 * lives, typed, on the language subclasses.
 *
 * It completes the neutral `*Base` family
 * (`CodeFileBase` / `DefinitionBase` / `ImportBase`): the concrete,
 * type-carrying subclasses (`TsIdentifier`, `KtIdentifier`) live in the
 * `@skmtc/lang-*` packages and **extend** this base. Construction goes
 * through a language package's factories (`createVariable` / `createType`
 * for TypeScript; `createDataClass` / `createEnumClass` / … for Kotlin) or
 * the engine's assembly seam `lang.toIdentifier({ name, ...identifierType })`.
 * The engine holds the result as `IdentifierBase`; the language's `type` is
 * read only by the language renderers, which narrow back to the concrete
 * subclass via `instanceof` (e.g. `value instanceof TsIdentifier`).
 */
export class IdentifierBase {
  /** The identifier name — the only field the engine reads. */
  name: string

  /** The type annotation, or `nothing`. Opaque to the engine (lang-interpreted). */
  typeName: Maybe<string>

  /**
   * Whether this identifier is exported.
   *
   * A language-neutral fact the engine never interprets — each language's
   * renderer decides what it means syntactically: TypeScript emits/omits
   * `export`, Kotlin writes `private` when it is false, and Go renders
   * nothing: the case of a Go name is its visibility, and the generator
   * writes the case into the name. Defaults to `true`.
   */
  exported: boolean

  constructor({ name, typeName, exported }: IdentifierBaseArgs) {
    this.name = name
    this.typeName = Maybe.fromUndefined(typeName)
    this.exported = exported ?? true
  }

  /**
   * Returns the identifier name — the most common usage when the
   * identifier is interpolated into generated code.
   */
  toString(): string {
    return this.name
  }

  /**
   * The key under which a file stores and dedups this identifier's
   * definition: two definitions whose identifiers share a `declarationKey`
   * occupy the same declaration slot, so the later one collapses into the
   * first (the cross-generator cache then resolves a name to its
   * first-registered definition).
   *
   * The neutral default is the bare {@link name} — one definition per name,
   * which is what most languages want. A language whose declaration space is
   * richer overrides this: TypeScript folds in the declaration `type` so a
   * `class Foo` and a `declare namespace Foo` — distinct declarations the
   * compiler legitimately merges — get distinct keys instead of colliding.
   */
  declarationKey(): string {
    return this.name
  }
}
