import type * as v from 'valibot'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'

/**
 * The stack of a test that inserts projections by hand: one entry for each
 * generator id.
 *
 * A generator whose projection is inserted must be in the stack, because the
 * engine reads its enrichments with the schema of its entry. Each entry here
 * transforms nothing. Its schema is the one `schemas` gives for its id, or
 * the empty schema.
 *
 * ```ts
 * new GenerateContext({ ..., toGeneratorConfigMap: toStackOf(['@test/models']) })
 * ```
 */
export const toStackOf = (
  ids: readonly string[],
  schemas: Record<string, v.GenericSchema> = {}
) => {
  const stack: unknown = Object.fromEntries(
    ids.map(id => [
      id,
      toModelEntry({
        id,
        toEnrichmentSchema: () => schemas[id] ?? emptyEnrichmentSchema,
        transform: () => {}
      })
    ])
  )

  // The run asks for the map once for each enrichment type its caller
  // names. One test stack serves them all, so the type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}
