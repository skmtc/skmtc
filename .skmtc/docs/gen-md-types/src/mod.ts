import { toModelEntry } from '@skmtc/core/toModelEntry'
import { TypeDefinition } from './snippets/TypeDefinition.ts'
import { ObjectPage } from './snippets/ObjectPage.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

/** Every projection the generator can insert. A generator that inserts one spreads this list into its own. */
export const mdTypesProjections = [TypeDefinition, ObjectPage]

/**
 * The gen-md-types model entry. A type is written into the document that
 * links to it, or on a page that a document links to, so each type is
 * inserted by the generator that writes the document, such as
 * `@skmtc/gen-md-docs`. The entry inserts nothing: a model has no document
 * until an operation links to it.
 */
export const mdTypesEntry = toModelEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  projections: mdTypesProjections,
  transform: () => {}
})

export default mdTypesEntry
