import { TextLineStream } from 'jsr:@std/streams@^1.0.0'

// Reads `results.jsonl`. Prints the groups of core's issues, with how many a
// lint finding at the same place covers, and the documents for each lint rule.
//
// From this folder: deno run -A analyze.ts [groups to print] [results file]

type Issue = { level: string; type: string; location: string; message: string }
type Finding = { code: string; path: string[]; severity: number }
type CoreResult = { version?: string; milliseconds?: number; issues?: Issue[]; failed?: string }
type LintResult = { findings?: Finding[]; failed?: string }
type Row = { path: string; size: number; core?: CoreResult; lint: LintResult }
type Rule = { sites: number; documents: Set<string> }

const file = await Deno.open(new URL(`./${Deno.args[1] ?? 'results.jsonl'}`, import.meta.url))
// A results file can be larger than one string, so it is read a line at a time.
const lines = file.readable.pipeThrough(new TextDecoderStream()).pipeThrough(new TextLineStream())
const counts = { documents: 0 }
const failures: string[] = []
const notRead = new Set<string>()
const read = new Set<string>()
// deno-lint-ignore no-control-regex
const ANSI = /\x1b?\[[0-9;]*m/g

/** The end of an error, with no colors and with a file by its name only, so that a report has no path of this machine. */
const toFailure = (failed: string) => failed.replace(ANSI, '').replace(/file:\/\/\S*\//g, '').replace(/\s+/g, ' ').slice(-160) || 'no message: the time limit stopped the parse, or it was killed'

/** A place of the lint as core writes one: core escapes `%` and `:` in each part. */
const toPlace = (path: string[]) => path.map(part => part.replace(/[%:]/g, character => (character === '%' ? '%25' : '%3A'))).join(':')

/** The message with its names and numbers taken out, so that one cause is one group. */
const toGroup = (message: string) =>
  /^(Unexpected property|Schema uses unsupported|Object has|Merging schemas|Cannot merge)/.test(message) ? message.replace(/(First|Second): .*$/s, '').replace(/, \{.*$/s, '').replace(/\d+/g, 'N').slice(0, 110) :
  message
    .replace(/https?:\S+/g, '<url>')
    .replace(/#\/[^\s"',)]+/g, '<ref>')
    .replace(/"[^"]*"/g, '"…"')
    .replace(/'[^']*'/g, "'…'")
    .replace(/`[^`]*`/g, '`…`')
    .replace(/\[[^\]]*\]/g, '[…]')
    .replace(/(First|Second|got|at|Depends on|of|for|named?|key|keys?): .*$/s, '$1: …')
    .replace(/\d+/g, 'N')
    .slice(0, 110)

type Group = { sites: number; documents: Set<string>; covered: number; rules: Map<string, number>; example: string }
const groups = new Map<string, Group>()
const rules = new Map<string, Rule>()
const versions = new Map<string, number>()
const failed = { core: 0, lint: 0 }
const clean = { noIssues: 0, noErrors: 0 }

for await (const line of lines) {
  if (line === '') continue
  const row: Row = JSON.parse(line)
  const { core } = row
  if (core === undefined) {
    notRead.add(row.path)
    continue
  }
  // A document has one result. A later run can read a document again after the hub did not give it.
  if (read.has(row.path)) continue
  read.add(row.path)
  counts.documents++
  const coreFailed = core.failed !== undefined
  if (core.failed !== undefined) {
    failed.core++
    if (failures.length < 12) failures.push(`${row.path.split('/').pop()} ${row.size} ${toFailure(core.failed)}`)
  }
  if (row.lint.failed !== undefined) failed.lint++
  const findings = row.lint.findings ?? []
  const issues = core.issues ?? []
  versions.set(core.version?.slice(0, 3) ?? 'failed', (versions.get(core.version?.slice(0, 3) ?? 'failed') ?? 0) + 1)
  if (!coreFailed && issues.length === 0) clean.noIssues++
  if (!coreFailed && !issues.some(({ level }) => level === 'error')) clean.noErrors++

  for (const { code, path: _path } of findings) {
    const rule = rules.get(code) ?? { sites: 0, documents: new Set() }
    rule.sites++
    rule.documents.add(row.path)
    rules.set(code, rule)
  }

  const places = findings.map(({ code, path }) => ({ code, place: toPlace(path) }))

  for (const { level, type, location, message } of issues) {
    const key = `${level} ${type} | ${toGroup(message)}`
    const group = groups.get(key) ?? { sites: 0, documents: new Set(), covered: 0, rules: new Map(), example: `${row.path.split('/').pop()} ${location}` }
    const place = location.replace(/^CENSUS:/, '')
    const match = places.find(({ place: found }) => place === found || place.startsWith(`${found}:`) || found.startsWith(`${place}:`))
    group.sites++
    group.documents.add(row.path)
    if (match) {
      group.covered++
      group.rules.set(match.code, (group.rules.get(match.code) ?? 0) + 1)
    }
    groups.set(key, group)
  }
}

console.log(`documents ${counts.documents}, not read ${[...notRead].filter(name => !read.has(name)).length}, core failed ${failed.core}, lint failed ${failed.lint}`)
console.log(`no issues ${clean.noIssues}, no errors ${clean.noErrors}`)
console.log('versions', Object.fromEntries(versions))
console.log('\n# Core issue groups: documents | sites | covered by a lint finding | group | rules')
const sorted = [...groups.entries()].sort((a, b) => b[1].documents.size - a[1].documents.size)
for (const [key, group] of sorted.slice(0, Number(Deno.args[0] ?? 80))) {
  const top = [...group.rules.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([code, count]) => `${code}:${count}`).join(' ')
  console.log(`${group.documents.size}\t${group.sites}\t${Math.round((100 * group.covered) / group.sites)}%\t${key}\t${top}`)
}
console.log(`(${groups.size} groups)`)
console.log('\n# Lint rules: documents | sites | rule')
for (const [code, rule] of [...rules.entries()].sort((a, b) => b[1].documents.size - a[1].documents.size)) {
  console.log(`${rule.documents.size}\t${rule.sites}\t${code}`)
}
console.log(`\n# Core failures: the first ${failures.length} of ${failed.core}`)
failures.forEach(failure => console.log(failure))
