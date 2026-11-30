import type * as v from 'valibot'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { GeneratorConfig, GeneratorsMapContainer } from '@/types/GeneratorType.ts'

/**
 * The stack of a test: the map that a run takes, with each entry under its id.
 *
 * `ids` names the MODEL generators whose projections the test inserts by
 * hand. A generator whose projection is inserted must be in the stack, because
 * its entry reads its enrichments. Each of these gets a model entry that
 * transforms nothing. Its schema is the one `schemas`
 * gives for its id, or the empty schema.
 *
 * `entries` are the other entries of the test: the ones that run, and the ones
 * of operation and webhook generators. An entry has the type of the
 * projections of its generator.
 *
 * ```ts
 * new GenerateContext({ ..., toGeneratorConfigMap: toStackOf(['@test/models']) })
 * new GenerateContext({ ..., toGeneratorConfigMap: toStackOf(['@test/models'], {}, [handlersEntry]) })
 * ```
 */
export const toStackOf = (
  ids: readonly string[],
  schemas: Record<string, v.GenericSchema> = {},
  entries: readonly GeneratorConfig<unknown>[] = []
) => {
  const placeholders = ids.map(id =>
    toModelEntry({
      id,
      toEnrichmentSchema: () => schemas[id] ?? emptyEnrichmentSchema,
      transform: () => {}
    })
  )

  const stack: Record<string, GeneratorConfig<unknown>> = Object.fromEntries(
    [...placeholders, ...entries].map(entry => [entry.id, entry])
  )

  // The run asks for the map once for each enrichment type its caller
  // names. One test stack serves them all, so the type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}
