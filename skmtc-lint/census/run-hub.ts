// Runs the two checks of the census on the latest revision of each API of
// skmtc-hub that is public. Writes one JSON line for each API to `results-hub.jsonl`, and
// skips an API whose latest revision is there already. A document is on disk
// only while it is checked.
//
// Sign in first with `skmtc login`. From this folder:
// deno run -A run-hub.ts [the most APIs to check] [how many at a time]
import { fromFileUrl } from 'jsr:@std/path@^1.0.0'
import { checkDocument, toDone } from './check.ts'

const ORIGIN = 'https://api.skmtc.dev'
const PAGE = 500
const JOBS = Number(Deno.args[1] ?? 4)
const RETRIES = 3
const RETRY_MS = 30_000
/** The run stops after this many documents in a row that the hub did not give. */
const FAILURES_TO_STOP = 20

type Api = { url: string; visibility: string; latestVersionRef: string | null }
type Pagination = { hasMore: boolean; nextCursor?: string | null }
type Page = { items: Api[]; pagination: Pagination }

const out = fromFileUrl(new URL('./results-hub.jsonl', import.meta.url))
const home = Deno.env.get('HOME') ?? ''
const auth = await Deno.readTextFile(`${home}/.skmtc/auth.json`)
const { token } = JSON.parse(auth)
const headers = { Authorization: `Bearer ${token}` }

const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds))

/** The answer of the hub, with a wait and another try for a 429 or a 5xx. */
const read = async (url: string, tries = RETRIES): Promise<Response> => {
  const response = await fetch(url, { headers })

  if ((response.status === 429 || response.status >= 500) && tries > 0) {
    await response.body?.cancel()
    await wait(RETRY_MS)

    return read(url, tries - 1)
  }

  return response
}

const toApis = async (cursor?: string): Promise<Api[]> => {
  const response = await read(`${ORIGIN}/v1/apis?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)

  if (!response.ok) {
    throw new Error(`The list of APIs answered ${response.status}`)
  }

  const { items, pagination }: Page = await response.json()

  return pagination.hasMore && pagination.nextCursor ? [...items, ...(await toApis(pagination.nextCursor))] : items
}

const listed = await toApis()
const done = await toDone(out)
const names = new Map(
  listed
    .filter(({ visibility, latestVersionRef }) => visibility === 'public' && latestVersionRef !== null)
    .map(({ url, latestVersionRef }) => [`${url.replace(`${ORIGIN}/v1/apis/`, '')}@${latestVersionRef}`, `${url}/revisions/${latestVersionRef}/schema/raw`])
)
const most = Number(Deno.args[0] ?? Infinity)
const todo = [...names.entries()].filter(([name]) => !done.has(name)).slice(0, most)

console.error(`${listed.length} APIs listed, ${todo.length} to do, ${done.size} done`)

const folder = await Deno.makeTempDir({ prefix: 'skmtc-census-' })
const file = await Deno.open(out, { append: true, create: true })
const encoder = new TextEncoder()
const queue = todo.entries()
const state = { failuresInARow: 0 }

const write = (row: Record<string, unknown>) => file.write(encoder.encode(`${JSON.stringify(row)}\n`))

const work = async () => {
  for (const [index, [name, url]] of queue) {
    if (state.failuresInARow >= FAILURES_TO_STOP) {
      return
    }

    const response = await read(url).catch(() => undefined)

    if (response === undefined || !response.ok || response.body === null) {
      state.failuresInARow++
      await response?.body?.cancel()
      await write({ path: name, notRead: response?.status ?? 'no answer' })
      continue
    }

    state.failuresInARow = 0

    const isYaml = (response.headers.get('content-type') ?? '').includes('yaml')
    const path = `${folder}/${index}.${isYaml ? 'yaml' : 'json'}`

    // A connection can break while the document comes. That is one document not read, not the end of the run.
    const written = await Deno.writeFile(path, response.body).then(() => true, () => false)

    if (!written) {
      state.failuresInARow++
      await Deno.remove(path).catch(() => undefined)
      await write({ path: name, notRead: 'the connection broke' })
      continue
    }

    const { size } = await Deno.stat(path)
    const checked = await checkDocument(path)

    await write({ path: name, size, ...checked })
    await Deno.remove(path)

    if ((index + 1) % 100 === 0) {
      console.error(`${index + 1}/${todo.length}`)
    }
  }
}

try {
  await Promise.all(Array.from({ length: JOBS }, work))
} finally {
  file.close()
  await Deno.remove(folder, { recursive: true })
}
console.error(state.failuresInARow >= FAILURES_TO_STOP ? `stopped: ${FAILURES_TO_STOP} documents in a row were not read` : 'done')
