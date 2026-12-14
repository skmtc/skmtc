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
