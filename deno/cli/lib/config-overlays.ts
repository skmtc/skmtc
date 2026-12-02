import * as v from 'valibot'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'

/**
 * `overlays` of a project config: the OpenAPI Overlay documents to apply to
 * `source` before generation, in order. Each is a path, relative to the
 * Skmtc root, or an http(s) URL.
 *
 * The CLI reads the key here, and not through `skmtcClientConfig` of
 * `@skmtc/core`. Only the CLI uses it, and a new key in that schema is a
 * change to the public API of core. That schema drops the keys it does not
 * know, so `ClientJson` keeps `overlays` beside its contents and writes it
 * back with `withConfigOverlays`.
 */
const configWithOverlays = v.object({
  overlays: v.optional(v.array(v.string()))
})

/**
 * The `overlays` of the JSON of a config file. `undefined` when the config
 * has none. Throws a `ConfigValidationError` when it is not a list of
 * strings. `context` names the file in that error.
 */
export const toConfigOverlays = (config: unknown, context: string): string[] | undefined =>
  parseOrExplain(configWithOverlays, config, context).overlays

/**
 * `config` with its `overlays`, for the file: after `source`, where a
 * reader looks for it, or first when there is no `source`.
 */
export const withConfigOverlays = <Config extends Record<string, unknown>>(
  config: Config | null,
  overlays: string[] | undefined
): Config | Record<string, unknown> | null => {
  if (config === null || overlays === undefined) {
    return config
  }

  const entries = Object.entries(config)
  const sourceAt = entries.findIndex(([key]) => key === 'source')

  return Object.fromEntries([
    ...entries.slice(0, sourceAt + 1),
    ['overlays', overlays],
    ...entries.slice(sourceAt + 1)
  ])
}

/**
 * The warning of a command that sends a project to skmtc-hub (`push`,
 * `project create`), or `undefined` for a config with no overlays. The hub
 * gets `source` and `settings` only, and generates with no overlays.
 */
export const toHubOverlaysWarning = (overlays: string[] | undefined): string | undefined =>
  overlays === undefined || overlays.length === 0
    ? undefined
    : 'Warning: skmtc-hub does not apply overlays yet. `overlays` of skmtc.config.json is not ' +
      'sent, so the hub generates from the schema without them.'
