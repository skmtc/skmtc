import { MarkdownFile } from '@skmtc/core/MarkdownFile'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { OasOperation } from '@skmtc/core/OasOperation'
import { OperationDoc } from './snippets/OperationDoc.ts'
import { mdTypesProjections } from '@skmtc/gen-md-types'
import { toDocumentPath } from './paths.ts'
import { Catalog, type Server } from './snippets/DocsContents.ts'
import { TopEntry, TagEntry } from './ContentsEntry.ts'
import { toContentsEntry, toTagFolder } from './toContentsEntry.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

const catalogPath = '@/docs/index.json'

/**
 * The gen-md-docs operation entry. Every operation is documentable (no
 * `isSupported` gate): the transform renders each operation as a self-contained
 * Markdown document and adds it to the contents pages — the top-level tag
 * directory (`docs/index.md`) and its tag's page (`docs/<tag>/index.md`) — and
 * to the machine catalog (`docs/index.json`).
 *
 * The contents pages are Indexes: each operation inserts its entry, and the
 * engine creates a page on its first entry.
 */
export const mdDocsEntry = toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  // Every projection the generator inserts. The contents entries find their
  // file through their page, so the plan knows which operations hold each
  // page. The document and its type sections take their path from an option
  // that `transform` passes on the insert; core cannot ask for it before the
  // run, so their files stay to the end. The type sections and the object
  // pages are projections of `@skmtc/gen-md-types`.
  projections: [OperationDoc, TopEntry, TagEntry, ...mdTypesProjections],
  transform: ({ context, operation, variant }) => {
    const document = context.insertOperation({
      projection: OperationDoc,
      operation,
      variant,
      options: { documentPath: toDocumentPath({ context, operation }) }
    })

    // The engine's path for the document, so the contents links follow the
    // project's `generatedSuffix`.
    const documentPath = document.toExportPath()

    context.insertOperation({ projection: TopEntry, operation, variant, options: { documentPath } })

    addToCatalog({ context, operation, documentPath })

    if (toTagFolder(operation) !== '') {
      context.insertOperation({ projection: TagEntry, operation, variant, options: { documentPath } })
    }
  }
})

export default mdDocsEntry

type AddToCatalogArgs = {
  context: GenerateContextType
  operation: OasOperation
  documentPath: string
}

/** Add the operation to the JSON catalog. A JSON file holds no Index, so the catalog stays an accumulator. */
const addToCatalog = ({ context, operation, documentPath }: AddToCatalogArgs): void => {
  const existing = context.getFile(catalogPath)

  if (existing instanceof MarkdownFile && existing.content instanceof Catalog) {
    existing.content.add(toContentsEntry(operation, documentPath))

    return
  }

  const document = context.document.type === 'oas' ? context.document.value : undefined
  const servers: Server[] = (document?.servers ?? []).map(server => ({
    url: server.url,
    description: server.description
  }))
  const catalog = new Catalog({ context, title: document?.info.title ?? 'API reference', servers })

  catalog.add(toContentsEntry(operation, documentPath))
  context.registerMarkdown({ destinationPath: catalogPath, markdown: catalog })
}
