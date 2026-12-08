import { toModelKey, toModelName } from '@skmtc/core/refFns'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { MdSnippet } from './lang/MdSnippet.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

/** The options a referenced type is inserted with. */
export type TypeDefinitionOptions = {
  /** The document that links to the type, where its definition is written. */
  documentPath: string
}

/**
 * The base of a referenced type's definition: a section for its `$ref`,
 * written into the document that links to it. Each document is
 * self-contained, so a type is written once per document that uses it: the
 * document's path is part of the type's identity.
 *
 * The section is named by the model's key (`toModelKey`): a component's
 * refName, or the whole pointer of any other target, whose refName can repeat. The name it is shown by (`SimpleUser`) can be the
 * same for two refNames (`pet` and `Pet`), so it is derived apart, with the
 * anchor, by `ComponentName`.
 */
export const TypeDefinitionBase = toModelProjectionBase<EnrichmentSchema, IdentifierType, TypeDefinitionOptions>(
  MdSnippet,
  {
    id: denoJson.name,
    toIdentifierName: ({ ref }) => toModelKey(ref),
    toIdentifierType: (): IdentifierType => ({ type: 'section' }),
    toExportPath: ({ options }) => options.documentPath
  }
)

/**
 * The base of an expandable object's page (see `isExpandable`):
 * `@/docs/_types/<name>.md`, where `name` is a component's refName, or a name
 * made from the whole pointer of any other target. The underscore keeps the folder apart from the
 * tag folders, whose names are kebab-case. The page is a document, named by
 * the model's key.
 */
export const ObjectPageBase = toModelProjectionBase<EnrichmentSchema, IdentifierType>(MdSnippet, {
  id: denoJson.name,
  toIdentifierName: ({ ref }) => toModelKey(ref),
  toIdentifierType: (): IdentifierType => ({ type: 'document' }),
  toExportPath: ({ ref }) => `@/docs/_types/${toModelName(ref)}.md`
})
