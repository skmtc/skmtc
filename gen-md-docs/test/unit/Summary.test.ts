import { assertEquals } from '@std/assert'
import { nothing } from '@skmtc/core'
import { Summary } from '../../src/snippets/Summary.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'

Deno.test('Summary - renders the summary as a heading above the description', () => {
  const snippet = Summary.from({
    context: toGenerateContext(),
    summary: 'Get pet by ID',
    description: 'Returns a single pet.'
  })

  assertEquals(snippet.toString(), '# Get pet by ID\n\nReturns a single pet.')
})

Deno.test('Summary - renders just the heading when there is no description', () => {
  const snippet = Summary.from({
    context: toGenerateContext(),
    summary: 'Get pet by ID',
    description: nothing
  })

  assertEquals(snippet.toString(), '# Get pet by ID')
})

Deno.test('Summary - renders just the description when there is no summary', () => {
  const snippet = Summary.from({
    context: toGenerateContext(),
    summary: nothing,
    description: 'Returns a single pet.'
  })

  assertEquals(snippet.toString(), 'Returns a single pet.')
})
