import * as v from 'valibot'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'

/**
 * `settings.ejected` of a project config, which CLI 0.17 wrote for
 * `skmtc eject`. Ejection is removed, and `skmtcClientConfig` of
 * `@skmtc/core` drops the key. A manifest that CLI 0.17 wrote still lists
 * each ejected file, so the prune of `generate` and `clean` would delete
 * files that the user owns. A config with a path in the list stops the
 * command first.
 */
const configWithNoEjectedFiles = v.object({
  settings: v.optional(
    v.object({
      ejected: v.optional(
        v.pipe(
          v.array(v.unknown()),
          v.maxLength(
            0,
            'file ejection is removed, and `skmtc generate` and `skmtc clean` now delete a file ' +
              'at a path in this list. Move each file to a path that no generator writes, ' +
              'then delete `settings.ejected`.'
          )
        )
      )
    })
  )
})

/**
 * Throws a `ConfigValidationError` when `settings.ejected` of the JSON of a
 * config file has a path in it. `context` names the file in that error.
 */
export const assertNoEjectedFiles = (config: unknown, context: string): void => {
  parseOrExplain(configWithNoEjectedFiles, config, context)
}
