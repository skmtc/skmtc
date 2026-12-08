import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import { nothing } from '@skmtc/core/Nothing'
import { toMdOasOperationIndexBase } from '@skmtc/gen-md-types'
import type { EnrichmentSchema } from './enrichments.ts'
import { TagHeader } from './snippets/DocsContents.ts'
import { toTagFolder } from './toContentsEntry.ts'
import denoJson from '../deno.json' with { type: 'json' }

const TagContentsBase = toMdOasOperationIndexBase<EnrichmentSchema>({
  id: denoJson.name,
  // Named by the folder, as its file is, so two tags that share a folder
  // (`Pets` and `pets`) share one page.
  toIdentifierName: ({ operation }) => toTagFolder(operation),
  toIdentifierType: () => ({ type: 'document' }),
  toExportPath: ({ operation }) => `@/docs/${toTagFolder(operation)}/index.md`
})

/**
 * A tag's contents page (`docs/<tag>/index.md`) — its description and its
 * operations, linked within the folder.
 *
 * An Index: each operation of the tag adds a `TagEntry`, which renders its
 * link.
 */
export class TagContents extends TagContentsBase {
  header: TagHeader

  constructor(args: OasOperationIndexConstructorArgs<EnrichmentSchema>) {
    super(args)

    const { context } = this
    // The first tag to reach the folder names the page.
    const tagName = args.operation.tags?.[0] ?? this.settings.identifier.name
    const document = context.document.type === 'oas' ? context.document.value : undefined
    const tag = document?.tags?.find(candidate => candidate.name === tagName)

    this.header = new TagHeader({
      context,
      tag: tagName,
      description: tag?.description ?? nothing,
      externalDocs: tag?.externalDocs
    })
  }

  override toString(): string {
    return `${this.header}\n\n${this.definitions.join('\n')}`
  }
}
