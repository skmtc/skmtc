import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import { nothing } from '@skmtc/core/Nothing'
import { toMdOasOperationIndexBase, Heading } from '@skmtc/gen-md-types'
import type { EnrichmentSchema } from './enrichments.ts'
import { OperationCount, ReferenceNote, TopHeader } from './snippets/DocsContents.ts'
import { TagGroup } from './TagGroup.ts'
import { TopEntry } from './ContentsEntry.ts'
import denoJson from '../deno.json' with { type: 'json' }

const TopContentsBase = toMdOasOperationIndexBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: () => 'contents',
  toIdentifierType: () => ({ type: 'document' }),
  toExportPath: () => '@/docs/index.md'
})

/**
 * The top-level contents page (`docs/index.md`) — the API's version and
 * description, its servers and authentication, and a tag directory an agent
 * reads first, then follows a tag to its contents page. Untagged operations
 * are listed directly, under `## Other`.
 *
 * An Index: it holds a {@link TagGroup} for each tag, and a
 * {@link TopEntry} for each untagged operation.
 */
export class TopContents extends TopContentsBase {
  header: TopHeader
  operations: OperationsSection
  other: OtherOperations

  constructor(args: OasOperationIndexConstructorArgs<EnrichmentSchema>) {
    super(args)

    const { context } = this
    const document = context.document.type === 'oas' ? context.document.value : undefined

    this.header = new TopHeader({
      context,
      title: document?.info.title ?? 'API reference',
      version: document?.info.version,
      description: document?.info.description ?? nothing,
      servers: (document?.servers ?? []).map(server => ({ url: server.url, description: server.description })),
      externalDocs: document?.externalDocs,
      securitySchemes: document?.components?.securitySchemes
    })
    this.operations = new OperationsSection({ context, definitions: this.definitions })
    this.other = new OtherOperations({ context, definitions: this.definitions })
  }

  override toString(): string {
    return `${this.header}\n\n${this.operations}${this.other}`
  }
}

type ContentsSectionArgs = {
  context: GenerateContextType
  /** The definitions of {@link TopContents}: the same array it grows. */
  definitions: readonly DefinitionBase[]
}

/** `## Operations`: how many there are, then one line for each tag, in alphabetical order. */
class OperationsSection extends SnippetBase {
  heading: Heading
  note: ReferenceNote
  definitions: readonly DefinitionBase[]

  constructor({ context, definitions }: ContentsSectionArgs) {
    super({ context })

    this.heading = new Heading({ context, level: 2, text: 'Operations' })
    this.note = new ReferenceNote({ context, count: new OperationCount({ context, definitions }) })
    this.definitions = definitions
  }

  override toString(): string {
    const groups = this.definitions
      .map(({ value }) => value)
      .filter(value => value instanceof TagGroup)
      .toSorted((a, b) => a.tag.localeCompare(b.tag))

    return groups.length > 0
      ? `${this.heading}\n\n${this.note}\n\n${groups.join('\n')}`
      : `${this.heading}\n\n${this.note}`
  }
}

/** `## Other`: the untagged operations, linked from the docs root. Nothing when there are none. */
class OtherOperations extends SnippetBase {
  heading: Heading
  definitions: readonly DefinitionBase[]

  constructor({ context, definitions }: ContentsSectionArgs) {
    super({ context })

    this.heading = new Heading({ context, level: 2, text: 'Other' })
    this.definitions = definitions
  }

  override toString(): string {
    const entries = this.definitions.map(({ value }) => value).filter(value => value instanceof TopEntry)

    return entries.length > 0 ? `\n\n${this.heading}\n\n${entries.join('\n')}` : ''
  }
}
