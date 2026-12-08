import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import { toMdOasOperationIndexBase } from '@skmtc/gen-md-types'
import type { EnrichmentSchema } from './enrichments.ts'
import { OperationCount } from './snippets/DocsContents.ts'
import { toTagFolder } from './toContentsEntry.ts'
import { TopContents } from './TopContents.ts'
import { TagContents } from './TagContents.ts'
import denoJson from '../deno.json' with { type: 'json' }

const TagGroupBase = toMdOasOperationIndexBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: ({ operation }) => toTagFolder(operation),
  toIdentifierType: () => ({ type: 'section' }),
  toIndex: () => TopContents
})

/**
 * One tag's line in the top contents page:
 * `- [pets](pets/index.md) — 2 operations`.
 *
 * An Index inside {@link TopContents}: each operation of the tag adds an
 * entry, which the line counts and does not render.
 */
export class TagGroup extends TagGroupBase {
  tag: string
  href: string
  count: OperationCount

  constructor(args: OasOperationIndexConstructorArgs<EnrichmentSchema>) {
    super(args)

    const { context, settings } = this
    const { operation } = args

    this.tag = operation.tags?.[0] ?? settings.identifier.name
    // The tag's contents page as the engine places it, generated suffix included.
    this.href = context
      .toOperationContentSettings({ operation, projection: TagContents, variant: settings.variant })
      .exportPath.replace('@/docs/', '')
    this.count = new OperationCount({ context, definitions: this.definitions })
  }

  override toString(): string {
    return `- [${this.tag}](${this.href}) — ${this.count}`
  }
}
