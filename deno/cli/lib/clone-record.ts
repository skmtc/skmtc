/**
 * What a clone needs, kept in the clone's own `deno.json`:
 *
 * ```json
 * { "name": "@skmtc/gen-zod", "skmtc": { "imports": { "valibot": "npm:valibot@1.5.0" } } }
 * ```
 *
 * A clone keeps no package pins in `imports`: the project's `deno.json` has
 * the versions that run. So the pins that the clone was published with are
 * recorded here, where Deno does not read them. A later `clone` reads them
 * for each clone that stays, so it cannot move a package, or the core, to a
 * version that this clone was not written for. Edit an entry after you move
 * the clone's source to another version of the package.
 */

/** The key in a clone's `deno.json` that holds the record. */
export const CLONE_RECORD_KEY = 'skmtc'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The entries of `value` that are strings. `{}` when it is not an object. */
const toStrings = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).flatMap(([key, entry]) =>
      typeof entry === 'string' ? [[key, entry]] : []
    )
  )

/** The `imports` of a parsed `deno.json`: the pins that Deno reads for this package. */
export const toLiveImports = (denoJson: unknown): Record<string, string> =>
  toStrings(isRecord(denoJson) ? denoJson.imports : undefined)

/** The recorded pins of a parsed `deno.json`. `{}` when it has no record. */
export const toRecordedImports = (denoJson: unknown): Record<string, string> => {
  const record = isRecord(denoJson) ? denoJson[CLONE_RECORD_KEY] : undefined
  return toStrings(isRecord(record) ? record.imports : undefined)
}

/** The record to write into a clone's `deno.json`. */
export const toCloneRecord = (imports: Record<string, string>): { imports: Record<string, string> } => ({
  imports
})
