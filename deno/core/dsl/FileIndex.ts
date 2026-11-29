import type { DefinitionBase } from '@/dsl/Definition.ts'
import type { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Index } from '@/dsl/Index.ts'
import { type FindDefinitionsQuery, matchDefinitions } from '@/dsl/CodeFileBase.ts'

/** Constructor arguments for {@link FileIndex}. */
export type FileIndexArgs = {
  /**
   * The declaration type of an identifier, read through the language's own
   * identifier class — the one thing core cannot name.
   */
  typeOf: (identifier: IdentifierBase) => string | undefined
}

/**
 * The Index a code file holds as its content: every generator reaches it.
 *
 * Keyed by each identifier's declaration key, so a language whose
 * declarations may share a name (TypeScript's `class Foo` and its
 * `declare namespace Foo`) states that once, in its identifier. The first
 * definition for a key wins and a later one is a no-op, which is what lets
 * many subjects register the same definition without looking first.
 *
 * The map's order is the order definitions arrived in; the file renders them
 * in that order, or in its language's own.
 */
export class FileIndex<Definition extends DefinitionBase = DefinitionBase> implements Index {
  definitions: Map<string, Definition> = new Map()
  #typeOf: FileIndexArgs['typeOf']

  constructor({ typeOf }: FileIndexArgs) {
    this.#typeOf = typeOf
  }

  addDefinition(definition: Definition): void {
    const key = definition.identifier.declarationKey()

    if (!this.definitions.has(key)) {
      this.definitions.set(key, definition)
    }
  }

  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
    return matchDefinitions([...this.definitions.values()], query, this.#typeOf)
  }
}
