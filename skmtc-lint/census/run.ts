// Runs the two checks of the census on each JSON or YAML document of the
// folders. Writes one JSON line for each document to `results.jsonl`, and
// skips a document that is there already.
//
// From this folder: deno run -A run.ts <folder>...
import { walk } from 'jsr:@std/fs@^1.0.0'
import { fromFileUrl } from 'jsr:@std/path@^1.0.0'
import { checkDocument, toDone } from './check.ts'

const folders = Deno.args

if (folders.length === 0) {
  console.error('Usage: deno run -A run.ts <folder>...')
  Deno.exit(2)
}

const out = fromFileUrl(new URL('./results.jsonl', import.meta.url))
const JOBS = 6

const done = await toDone(out)
const found = (await Promise.all(folders.map(folder => Array.fromAsync(walk(folder, { exts: ['.json', '.yaml', '.yml'], includeDirs: false }))))).flat()
const paths = found.map(({ path }) => path).filter(path => !done.has(path)).sort()

console.error(`${paths.length} documents to do, ${done.size} done`)

const file = await Deno.open(out, { append: true, create: true })
const encoder = new TextEncoder()
const queue = paths.entries()

const work = async () => {
  for (const [index, path] of queue) {
    const { size } = await Deno.stat(path)
    const checked = await checkDocument(path)

    await file.write(encoder.encode(`${JSON.stringify({ path, size, ...checked })}\n`))

    if ((index + 1) % 50 === 0) {
      console.error(`${index + 1}/${paths.length}`)
    }
  }
}

await Promise.all(Array.from({ length: JOBS }, work))
file.close()
console.error('done')
