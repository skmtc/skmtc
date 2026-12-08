/**
 * One run of gen-md-docs and gen-md-types over an OpenAPI document, as the
 * skmtc-md-docs stack runs them. Prints one JSON line: the time of the run,
 * the memory, and a hash of the output.
 *
 * Usage: deno run --allow-env --allow-sys --allow-read --allow-write
 *   --v8-flags=--expose-gc scripts/measure.ts <document.json> [output folder]
 */
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { mdTypesEntry } from '@skmtc/gen-md-types'
import { dirname, join } from '@std/path'
import { mdDocsEntry } from '../src/mod.ts'
import { docsSystem } from '../test/helpers/docsSystem.ts'

const [documentPath, out] = Deno.args
const value = JSON.parse(await Deno.readTextFile(documentPath))
const gc: () => void = Reflect.get(globalThis, 'gc')

gc()
gc()

const heapBefore = Deno.memoryUsage().heapUsed
const start = performance.now()
const { artifacts, manifest } = toArtifacts({
  traceId: 'gen-md-docs-measure',
  spanId: 'run',
  startAt: Date.now(),
  document: { type: 'oas', value },
  settings: { basePath: './src', generatedSuffix: '', parse: docsSystem },
  stackTrail: new StackTrail([]),
  silent: true,
  toGeneratorConfigMap: () => ({
    // @ts-expect-error - factory-emitted transform is monomorphic over Acc
    '@skmtc/gen-md-docs': mdDocsEntry,
    // @ts-expect-error - factory-emitted transform is monomorphic over Acc
    '@skmtc/gen-md-types': mdTypesEntry
  })
})
const generateMs = Math.round(performance.now() - start)
const rssMb = Math.round(Deno.memoryUsage().rss / 1024 / 1024)

gc()
gc()

const heapAfter = Deno.memoryUsage().heapUsed
const paths = Object.keys(artifacts).toSorted()
const bytes = Object.values(artifacts).reduce((total, content) => total + content.length, 0)
const digest = await crypto.subtle.digest(
  'SHA-256',
  new TextEncoder().encode(paths.map(path => `${path}\n${artifacts[path]}`).join('\n'))
)
const sha = [...new Uint8Array(digest)]
  .map(byte => byte.toString(16).padStart(2, '0'))
  .join('')
  .slice(0, 12)

if (out !== undefined) {
  for (const path of paths) {
    await Deno.mkdir(dirname(join(out, path)), { recursive: true })
    await Deno.writeTextFile(join(out, path), artifacts[path])
  }
}

console.log(
  JSON.stringify({
    generateMs,
    rssMb,
    retainedMb: Number(((heapAfter - heapBefore) / 1024 / 1024).toFixed(1)),
    files: paths.length,
    outputKb: Math.round(bytes / 1024),
    sha,
    parseErrors: manifest.parseIssues.filter(issue => issue.level === 'error').length,
    results: Object.keys(manifest.results).length
  })
)
// Keep the results of the run until the reading is printed.
Reflect.set(globalThis, 'kept', [artifacts, manifest])
