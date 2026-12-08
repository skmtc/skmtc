import { matchDefinitions, type FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { Index } from '@skmtc/core/Index'
import { MdIdentifier } from './MdIdentifier.ts'

type MdFileIndexArgs = {
  path: string
}

/**
 * The Index of a Markdown file: one document, and the sections it links to
 * — its referenced types — each keyed by its name. The first section written
 * wins.
 *
 * A file holds one document. Each operation's document has a path of its own
 * (`toDocumentPath`), so a second document here is an error, not a document
 * to drop.
 */
export class MdFileIndex implements Index {
  path: string
  /** The operation's document. */
  document: DefinitionBase | undefined
  /** The sections by name, in the order they arrived. */
  sections: Map<string, DefinitionBase>

  constructor({ path }: MdFileIndexArgs) {
    this.path = path
    this.document = undefined
    this.sections = new Map()
  }

  addDefinition(definition: DefinitionBase): void {
    const { name } = definition.identifier

    if (isDocument(definition.identifier)) {
      if (this.document !== undefined && this.document.identifier.name !== name) {
        throw new Error(
          `${this.path}: '${name}' has the same document path as '${this.document.identifier.name}'. A Markdown file holds one document.`
        )
      }

      this.document ??= definition

      return
    }

    if (!this.sections.has(name)) {
      this.sections.set(name, definition)
    }
  }

  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
    const candidates =
      query?.name !== undefined
        ? [this.document, this.sections.get(query.name)]
        : [this.document, ...this.sections.values()]
    const all = candidates.filter(definition => definition !== undefined)

    return matchDefinitions(all, query, identifier =>
      identifier instanceof MdIdentifier ? identifier.type : undefined
    )
  }
}

const isDocument = (identifier: IdentifierBase): boolean =>
  identifier instanceof MdIdentifier && identifier.type === 'document'
