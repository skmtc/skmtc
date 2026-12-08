import type { Enrichments } from '@skmtc/core'
import * as v from 'valibot'

/**
 * The environment variables of one security scheme, where the default names
 * do not fit. Only the keys of the scheme's kind are read.
 */
export type AuthOverride = {
  /** A bearer token, OAuth 2, OpenID Connect or an API key. */
  env?: string
  /** HTTP basic. */
  usernameEnv?: string
  /** HTTP basic. */
  passwordEnv?: string
}

/** The settings for the whole SDK, under `_generator` in `skmtc.config.json`. */
export type GeneratorEnrichment = {
  /** `<PREFIX>` of every environment variable the SDK reads. Without it, `info.title` in upper snake case. */
  envPrefix?: string
  /** By scheme name under `components.securitySchemes`. */
  auth?: Record<string, AuthOverride>
  /**
   * Replaces the `security` of the document and of every operation:
   * alternatives, each a list of scheme names that are sent together.
   */
  security?: string[][]
} | undefined

export const generatorEnrichmentSchema: v.GenericSchema<GeneratorEnrichment> = v.optional(
  v.object({
    envPrefix: v.optional(v.string()),
    auth: v.optional(
      v.record(
        v.string(),
        v.object({
          env: v.optional(v.string()),
          usernameEnv: v.optional(v.string()),
          passwordEnv: v.optional(v.string()),
        }),
      ),
    ),
    security: v.optional(v.array(v.array(v.string()))),
  }),
)

export type EnrichmentSchema = Enrichments<undefined, GeneratorEnrichment>

const enrichmentSchema: v.GenericSchema<EnrichmentSchema> = v.object({
  subject: v.undefined(),
  generator: generatorEnrichmentSchema,
  stack: v.undefined(),
})

export const toEnrichmentSchema = (): v.GenericSchema<EnrichmentSchema> => enrichmentSchema
