import { Converter } from '@skmtc/openapi-down-convert'
import { isRecord, merge } from '../merge.ts'

const read = async (name: string): Promise<unknown> =>
  JSON.parse(await Deno.readTextFile(new URL(name, import.meta.url)))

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
