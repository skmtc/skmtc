import { assertEquals } from '@std/assert'
import { Summary } from '../../src/snippets/Summary.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'
import { Present, nothing } from '@skmtc/core/Nothing'

Deno.test('Summary - renders the summary as a heading above the description', () => {
  const snippet = new Summary({
    context: toGenerateContext(),
    summary: new Present('Get pet by ID'),
    description: new Present('Returns a single pet.')
  })

  assertEquals(snippet.toString(), '# Get pet by ID\n\nReturns a single pet.')
})

Deno.test('Summary - renders just the heading when there is no description', () => {
  const snippet = new Summary({
    context: toGenerateContext(),
    summary: new Present('Get pet by ID'),
    description: nothing
  })

  assertEquals(snippet.toString(), '# Get pet by ID')
})

Deno.test('Summary - renders just the description when there is no summary', () => {
  const snippet = new Summary({
    context: toGenerateContext(),
    summary: nothing,
    description: new Present('Returns a single pet.')
  })

  assertEquals(snippet.toString(), 'Returns a single pet.')
})
