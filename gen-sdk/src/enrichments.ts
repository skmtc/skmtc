import type { Enrichments } from '@skmtc/core'
import * as v from 'valibot'

/** The settings for the whole SDK, under `_generator` in `skmtc.config.json`. */
export type GeneratorEnrichment = {
  /** `<PREFIX>` of every environment variable the SDK reads. Without it, `info.title` in upper snake case. */
  envPrefix?: string
} | undefined

export const generatorEnrichmentSchema: v.GenericSchema<GeneratorEnrichment> = v.optional(
  v.object({ envPrefix: v.optional(v.string()) }),
)

export type EnrichmentSchema = Enrichments<undefined, GeneratorEnrichment>

const enrichmentSchema: v.GenericSchema<EnrichmentSchema> = v.object({
  subject: v.undefined(),
  generator: generatorEnrichmentSchema,
  stack: v.undefined(),
})

export const toEnrichmentSchema = (): v.GenericSchema<EnrichmentSchema> => enrichmentSchema
