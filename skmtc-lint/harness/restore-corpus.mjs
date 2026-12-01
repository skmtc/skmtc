// Writes the sampled catalog specs listed in harness/corpus.txt (JSON) and
// harness/corpus-yaml.txt to harness/corpus, named by the first 16 hex digits
// of their blob name. That is the name harness/.cache knows them by, so
// compare.mjs needs no new Spectral runs.
//
// The lists are size-stratified random samples of hub catalog specs, and a few
// special cases: 855 in JSON and 552 in YAML. Each line is the SHA-256 of a
// spec, which is also the name of its gzipped blob.
//
// usage: node harness/restore-corpus.mjs [<blob directory>]
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const here = fileURLToPath(new URL('.', import.meta.url))
const hub = fileURLToPath(new URL('../../../skmtc-hub', import.meta.url))
const blobs = process.argv[2] ?? `${hub}/.staging-r2-tree/skmtc-catalog-schemas/schemas`

const listed = (list, extension) =>
  readFileSync(`${here}${list}`, 'utf8')
    .trim()
    .split('\n')
    .map(name => ({ name, extension }))
const specs = [...listed('corpus.txt', 'json'), ...listed('corpus-yaml.txt', 'yaml')]
mkdirSync(`${here}corpus`, { recursive: true })

for (const { name, extension } of specs) {
  const spec = gunzipSync(readFileSync(`${blobs}/${name}`))
  const hash = createHash('sha256').update(spec).digest('hex')
  if (hash !== name) throw new Error(`${name}: content hashes to ${hash}`)
  writeFileSync(`${here}corpus/${name.slice(0, 16)}.${extension}`, spec)
}
console.log(`${specs.length} specs in ${here}corpus`)
