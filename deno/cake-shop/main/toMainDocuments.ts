import { Converter } from '@skmtc/openapi-down-convert'

const read = async (name: string): Promise<unknown> =>
  JSON.parse(await Deno.readTextFile(new URL(name, import.meta.url)))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `base` with each key of `additions` put in: objects merge, arrays get the new items, other values are replaced. */
const merge = (base: unknown, additions: unknown): unknown => {
  if (Array.isArray(base) && Array.isArray(additions)) {
    return [...base, ...additions]
  }

  if (!isRecord(base) || !isRecord(additions)) {
    return additions
  }

  const merged = Object.entries(additions).map(([key, value]) => [
    key,
    key in base ? merge(base[key], value) : value
  ])

  return { ...base, ...Object.fromEntries(merged) }
}

/**
 * The text of the two documents of Cake Shop Main that are built, by file
 * name. `main.3.1.json` is the source.
 *
 * - `main.3.0.json` is the source through `@skmtc/openapi-down-convert`. It
 *   has no webhooks, because 3.0 cannot say them.
 * - `main.3.2.json` is the source with `main.3.2.additions.json` merged into
 *   it: what only 3.2 can say.
 */
export const toMainDocuments = async (): Promise<Record<string, string>> => {
  const source = await read('main.3.1.json')

  if (!isRecord(source)) {
    throw new Error('main.3.1.json is not an object')
  }

  const documents = {
    'main.3.0.json': new Converter(source, { deleteExampleWithId: true }).convert(),
    'main.3.2.json': merge({ ...source, openapi: '3.2.0' }, await read('main.3.2.additions.json'))
  }

  return Object.fromEntries(
    Object.entries(documents).map(([name, document]) => [
      name,
      `${JSON.stringify(document, null, 2)}\n`
    ])
  )
}
