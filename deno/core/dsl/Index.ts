import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { FindDefinitionsQuery } from '@/dsl/CodeFileBase.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { WorkspacePath } from '@/types/WorkspacePath.ts'

/**
 * A place that holds definitions, and the one way to write and read them.
 *
 * A code file is the root Index of its content: every generator can reach it.
 * A definition whose value is an Index is a place too — a Kotlin class body,
 * a TypeScript class — so Indexes nest, and a definition is found by the
 * path of identifiers that leads to it.
 *
 * Each language decides what its Indexes accept and how they render. The
 * engine speaks only these two operations, and
 * {@link import('./CodeFileBase.ts').CodeFileBase} already satisfies them.
 */
export type Index = {
  /**
   * Add a definition, applying this Index's rules: the entity types it
   * accepts, the generator that owns it, and its duplicate rule. A rule
   * break throws. Called by the engine's `register`.
   */
  addDefinition(definition: DefinitionBase): void
  /**
   * Matching definitions, or `undefined` when nothing matches. With no query,
   * every definition.
   */
  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined
  /**
   * Whether the file of the Index imports each member that has a file of its
   * own. `false` for an Index that reaches its members another way, such as
   * an import at run time. Left out, the file imports them.
   */
  importsMembers?: boolean
}

/** An Index with a file: what {@link toMemberImportPath} reads. */
type PlacedIndex = Index & { settings: { exportPath: WorkspacePath } }

/**
 * The file that imports a member with a file of its own: the file of the
 * Index. `undefined` for an Index that does not import its members.
 */
export const toMemberImportPath = (index: PlacedIndex): WorkspacePath | undefined => {
  return index.importsMembers === false ? undefined : index.settings.exportPath
}

/**
 * One step of an {@link IndexPath}. A name matches the first definition with
 * that name, which is what a language that allows two declarations of one
 * name (TypeScript's `type Pet` and `const Pet`) gives back for it. An
 * identifier matches exactly one: the definition with its declaration key.
 */
export type IndexStep = string | IdentifierBase

/** The steps that lead from a file's Index to a definition. */
export type IndexPath = IndexStep[]

/**
 * An {@link IndexPath} made only of identifiers: the exact path the engine
 * records for a definition it placed.
 */
export type IdentifierPath = IdentifierBase[]

/**
 * Whether a definition's value is an Index.
 *
 * Structural rather than nominal on purpose: `instanceof` fails across module
 * instances — two copies of a language package in one bundle is a real
 * situation — and the failure is silent.
 */
export const isIndex = (value: unknown): value is Index => {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  return 'addDefinition' in value && typeof value.addDefinition === 'function' &&
    'findDefinitions' in value && typeof value.findDefinitions === 'function'
}

/** The definition one step names in `index`, or `undefined`. */
export const findStep = (index: Index, step: IndexStep): DefinitionBase | undefined => {
  if (typeof step === 'string') {
    return index.findDefinitions({ name: step })?.[0]
  }

  const key = step.declarationKey()

  return index
    .findDefinitions({ name: step.name })
    ?.find(definition => definition.identifier.declarationKey() === key)
}

/** A path as text for messages: `PetsController.getPet`. */
export const toIndexPathText = (path: IndexPath): string => {
  return path.map(step => (typeof step === 'string' ? step : step.name)).join('.')
}
