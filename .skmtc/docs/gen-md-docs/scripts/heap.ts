/**
 * One run of gen-md-docs and gen-md-types over an OpenAPI document, to find
 * the smallest heap the run completes in. With `stream`, the run gives each
 * file to a sink that keeps nothing (`onArtifact`), as the server does.
 * Prints one JSON line. Run it under `--v8-flags=--max-old-space-size=<MB>`.
 *
 * Usage: deno run --allow-env --allow-sys --allow-read
 *   --v8-flags=--expose-gc,--max-old-space-size=256 scripts/heap.ts <document.json> [stream]
 */
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { mdTypesEntry } from '@skmtc/gen-md-types'
import { mdDocsEntry } from '../src/mod.ts'
import { docsSystem } from '../test/helpers/docsSystem.ts'

const [documentPath, mode] = Deno.args
const gc: () => void = Reflect.get(globalThis, 'gc')
const heapMb = () => {
  gc()
  gc()

  return Math.round(Deno.memoryUsage().heapUsed / 1024 / 1024)
}
const startMb = heapMb()
// Read inside a function. A text that is read with `await` at module level
// stays for the whole run, and the smallest heap is then too large by the
// size of the text.
const toDocument = () => JSON.parse(Deno.readTextFileSync(documentPath))
const value = toDocument()
const documentMb = heapMb() - startMb
const sink = { files: 0, characters: 0 }
const start = performance.now()
const { artifacts } = toArtifacts({
  traceId: 'gen-md-docs-heap',
  spanId: 'run',
  startAt: Date.now(),
  document: { type: 'oas', value },
  settings: { basePath: './src', generatedSuffix: '', parse: docsSystem },
  stackTrail: new StackTrail([]),
  silent: true,
  onArtifact:
    mode === 'stream'
      ? (_path, content) => {
          sink.files += 1
          sink.characters += content.length
        }
      : undefined,
  toGeneratorConfigMap: () => ({
    // @ts-expect-error - factory-emitted transform is monomorphic over Acc
    '@skmtc/gen-md-docs': mdDocsEntry,
    // @ts-expect-error - factory-emitted transform is monomorphic over Acc
    '@skmtc/gen-md-types': mdTypesEntry
  })
})

console.log(
  JSON.stringify({
    ms: Math.round(performance.now() - start),
    startMb,
    documentMb,
    files: sink.files + Object.keys(artifacts).length,
    outputMb: Math.round((sink.characters + Object.values(artifacts).reduce((total, text) => total + text.length, 0)) / 1024 / 1024)
  })
)
