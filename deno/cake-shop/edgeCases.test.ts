import { assertEquals } from '@std/assert'
import { edgeCases } from './edgeCases.ts'

Deno.test('each id is there once, in lower case with hyphens', () => {
  const ids = edgeCases.map(({ id }) => id)

  assertEquals(
    ids.filter(id => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)),
    []
  )
  assertEquals(ids.length, new Set(ids).size)
})

// A case with no reading has nowhere to be handled yet, and a decided case
// without a place would be decided only in part.
Deno.test('a case has a handling when its reading is decided, and only then', () => {
  const wrong = edgeCases
    .filter(({ reading, handling }) => (reading === 'undecided') !== (handling === null))
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

// `neither` says that core follows neither reading, so core does not handle the case.
Deno.test('a case that core handles has the reading rules or practice', () => {
  const wrong = edgeCases
    .filter(({ reading, handling }) => reading === 'neither' && handling?.route === 'parser')
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

// The package has the page of the cases, so that a site can build its own
// page from a release of the package. The page is written in the docs.
Deno.test('edge-cases.md is a copy of docs/reference/openapi-edge-cases.md', async () => {
  const copy = await Deno.readTextFile(new URL('./edge-cases.md', import.meta.url))
  const page = await Deno.readTextFile(new URL('../docs/reference/openapi-edge-cases.md', import.meta.url))

  assertEquals(copy, page, 'Copy the page: cp docs/reference/openapi-edge-cases.md cake-shop/edge-cases.md')
})

Deno.test('each rule has the prefix of the ruleset', () => {
  const rules = edgeCases.flatMap(({ rule }) => (rule === null ? [] : [rule]))

  assertEquals(
    rules.filter(rule => !rule.startsWith('skmtc-')),
    []
  )
})

Deno.test('each case names a test file that exists', async () => {
  const files = [...new Set(edgeCases.map(({ test }) => test))]
  const missing = []

  for (const file of files) {
    const found = await Deno.stat(new URL(`../${file}`, import.meta.url)).then(
      () => true,
      () => false
    )

    if (!found) {
      missing.push(file)
    }
  }

  assertEquals(missing, [])
})

// The crate has the same check (`skmtc-lint/tests/edge_case_list.rs`), which
// runs when the crate changes. This one runs when the list changes.
// A case with no rule and no reason looks like a rule that someone forgot.
Deno.test('a case has a rule, or the reason why it has none', () => {
  const wrong = edgeCases
    .filter(({ rule, withoutRule }) => (rule === null) === (withoutRule === null))
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

Deno.test('the rules of the list are the rules of skmtc:edge-cases in the linter', async () => {
  const registry = await Deno.readTextFile(
    new URL('../../skmtc-lint/src/rules/mod.rs', import.meta.url)
  )
  const inLinter = [...registry.matchAll(/edge_case\("(skmtc-[a-z0-9-]+)"/g)]
    .map(match => match[1])
    .sort()
  const inList = [...new Set(edgeCases.flatMap(({ rule }) => (rule === null ? [] : [rule])))].sort()

  assertEquals(inList, inLinter)
})
