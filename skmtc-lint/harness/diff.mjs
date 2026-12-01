// Lists the results that differ between Spectral (cached) and skmtc-lint
// for one spec, optionally for one rule.
//
// usage: node harness/diff.mjs <spec> [rule-code]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const [spec, code] = process.argv.slice(2)
const hash = createHash('sha256').update(readFileSync(spec)).update(readFileSync(`${here}oas.spectral.yaml`)).digest('hex').slice(0, 16)
const want = JSON.parse(readFileSync(`${here}.cache/${basename(spec)}.${hash}.json`, 'utf8'))
let out
try {
  out = execFileSync(`${here}../target/release/skmtc-lint`, ['lint', spec], { encoding: 'utf8', maxBuffer: 1 << 30 })
} catch (error) {
  out = error.stdout
}
const got = JSON.parse(out)
const pick = list => list.filter(r => code === undefined || r.code === code)
const key = r => `${r.code} ${r.path.join('.')} | ${r.message}`
const gotKeys = new Set(pick(got).map(key))
const wantKeys = new Set(pick(want).map(key))
for (const r of pick(want).filter(r => !gotKeys.has(key(r)))) console.log(`missing  ${key(r)}`)
for (const r of pick(got).filter(r => !wantKeys.has(key(r)))) console.log(`extra    ${key(r)}`)
