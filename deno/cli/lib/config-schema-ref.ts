/**
 * The `$schema` key of a project's config file: where an editor finds the
 * JSON Schema of the config (see `config-schema.ts`).
 *
 * The file is read through `skmtcClientConfig` of `@skmtc/core`, which
 * drops the keys it does not know. So `ClientJson` keeps `$schema` beside
 * its contents, as it keeps `overlays`, and writes it back with
 * `withConfigSchemaRef`.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The `$schema` of the JSON of a config file. `undefined` when it has none, or it is not text. */
export const toConfigSchemaRef = (config: unknown): string | undefined =>
  isRecord(config) && typeof config.$schema === 'string' ? config.$schema : undefined

/** `config` with its `$schema`, for the file: first, where editors and readers look for it. */
export const withConfigSchemaRef = <Config extends Record<string, unknown>>(
  config: Config | null,
  schemaRef: string | undefined
): Config | Record<string, unknown> | null => {
  if (config === null || schemaRef === undefined) {
    return config
  }

  return { $schema: schemaRef, ...config }
}
