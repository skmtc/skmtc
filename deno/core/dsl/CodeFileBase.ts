import { FileBase } from '@/dsl/FileBase.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { Index } from '@/dsl/Index.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { ImportBase } from '@/dsl/ImportBase.ts'
import type { ReExportBase } from '@/dsl/ReExportBase.ts'

/**
 * Query for {@link CodeFileBase.findDefinitions}. `name` filters by identifier
 * name; `type` filters by the declaration type as the opaque-boundary
 * `string`. A lang's concrete file narrows the override to its own
 * `XxEntityType` (`'class'` / `'interface'` / … for TypeScript). Omit both to
 * return every definition.
 */
export type FindDefinitionsQuery = {
  type?: string
  name?: string
  /**
   * The declaration key of the identifier (`IdentifierBase.declarationKey`).
   * It is the name for most identifiers. It is more than the name where a
   * language declares one name more than once in a place, as an `impl` of
   * one trait for two types.
   */
  key?: string
}

/**
 * The neutral name/type filter every language's `findDefinitions` shares. The
 * language passes its definition list and a `typeOf` extractor — the one
 * lang-specific bit, which narrows to the language's Identifier subclass to
 * read the typed `type` (returned here as the opaque `string`).
 *
 * - no `name` and no `type` → returns `all` (the whole list; the former
 *   `listDefinitions`).
 * - otherwise → the matching subset, or `undefined` when nothing matches.
 */
export const matchDefinitions = (
  all: DefinitionBase[],
  query: FindDefinitionsQuery | undefined,
  typeOf: (identifier: IdentifierBase) => string | undefined
): DefinitionBase[] | undefined => {
  const name = query?.name
  const type = query?.type
  const key = query?.key

  if (name === undefined && type === undefined && key === undefined) {
    return all
  }

  const matches = all.filter(definition => {
    const nameMatches = name === undefined || definition.identifier.name === name
    const typeMatches = type === undefined || typeOf(definition.identifier) === type
    const keyMatches = key === undefined || definition.identifier.declarationKey() === key
    return nameMatches && typeMatches && keyMatches
  })

  return matches.length > 0 ? matches : undefined
}

/**
 * The base every language's *code* file extends — a {@link FileBase} that
 * holds definitions, imports, and re-exports. (`JsonFile`, with none of
 * these, extends {@link FileBase} directly.)
 *
 * Its definitions are its {@link index}, the root Index every generator
 * reaches; the file only passes writes and reads on to it. Imports and
 * re-exports, and their merge policy, are the language subclass's. The
 * engine speaks only these four neutral operations — three writers driven by
 * `register`, plus {@link findDefinitions}, the read seam the cross-generator
 * cache and file inspection use. The cache resolves a single primary by name
 * via `findDefinitions({ name })?.[0]`.
 */
export abstract class CodeFileBase extends FileBase {
  /**
   * The file's content: the root Index of its definitions. Most languages
   * use core's `FileIndex`; a language with rules of its own at the file
   * level (one document per Markdown file) gives its own Index.
   */
  abstract index: Index

  /**
   * Add a definition to the file's Index. Called by the engine's `register`.
   */
  addDefinition(definition: DefinitionBase): void {
    this.index.addDefinition(definition)
  }

  /**
   * Merge imports in, applying the language's collapse rule (typically
   * keyed by {@link ImportBase.mergeKey} and combined via
   * {@link ImportBase.merge}). Called by the engine's `register`.
   */
  abstract addImports(imports: ImportBase[]): void

  /**
   * Merge re-exports in, applying the language's collapse rule. Called by the
   * engine's `register`; a language without re-exports never receives any.
   */
  abstract addReExports(reExports: ReExportBase[]): void

  /**
   * Query the file's definitions. With no `name`/`type` → every definition (an
   * array; the neutral "list all" used to inspect a file, e.g. assert the
   * peer-dedup invariant). With `name` and/or `type` → the matching subset, or
   * `undefined` when nothing matches. `type` is the declaration type as the
   * opaque `string`.
   */
  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
    return this.index.findDefinitions(query)
  }
}
