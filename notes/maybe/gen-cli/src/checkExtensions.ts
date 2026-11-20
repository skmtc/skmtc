import * as v from 'valibot'

/** The extension values that passed their checks, and a sentence for each that did not. */
export type CheckedExtensions<T> = {
  values: T
  problems: string[]
}

/**
 * Read the keys `schema` lists from a document object's extension fields,
 * each on its own. A document is external data, so a value of the wrong
 * type is left out with a problem sentence, not an error: generation goes
 * on, and the caller logs the problem as a warning. Keys `schema` does not
 * list are not read.
 */
export const checkExtensions = <TEntries extends v.ObjectEntries>(
  schema: v.ObjectSchema<TEntries, undefined>,
  fields: Record<string, unknown> | undefined,
): CheckedExtensions<v.InferOutput<v.ObjectSchema<TEntries, undefined>>> => {
  const entries: v.ObjectEntries = schema.entries
  const problems: string[] = []

  const valid = Object.fromEntries(
    Object.entries(fields ?? {}).filter(([key, value]) => {
      const entry = Object.hasOwn(entries, key) ? entries[key] : undefined

      if (entry === undefined) {
        return false
      }

      const result = v.safeParse(entry, value)

      if (!result.success) {
        problems.push(`${key} is ignored: ${result.issues.map(({ message }) => message).join('; ')}`)
      }

      return result.success
    }),
  )

  return { values: v.parse(schema, valid), problems }
}
