import { toModelEntry } from '@skmtc/core'
import denoJson from '../deno.json' with { type: 'json' }
import { type EnrichmentSchema, toEnrichmentSchema } from './enrichments.ts'
import { MyLibProjection } from './MyLibProjection.ts'

export const myLibEntry = toModelEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  projections: [MyLibProjection],
  transform({ context, ref }) {
    context.insert({ projection: MyLibProjection, ref })
  },
})
