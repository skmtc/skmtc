import { assertEquals } from '@std/assert'
import * as v from 'valibot'
import type { FormatterConfig } from './FormatterConfig.ts'
import { clientSettings } from './Settings.ts'

const isValid = (format: unknown): boolean => v.safeParse(clientSettings, { format }).success

Deno.test('settings.format - takes a list of formatters, each with its own options', () => {
  const format: FormatterConfig[] = [
    { formatter: 'oxfmt', singleQuote: true, semi: false },
    { formatter: 'gofmt' },
    { formatter: 'ruff', lineLength: 100 }
  ]

  assertEquals(v.parse(clientSettings, { format }), { format })
  assertEquals(isValid([]), true)
})

Deno.test('settings.format - refuses what would silently not apply', () => {
  assertEquals(isValid([{ formatter: 'prettier' }]), false)
  assertEquals(isValid([{ formatter: 'oxfmt', singleQuotes: true }]), false)
  assertEquals(isValid([{ formatter: 'ruff', singleQuote: true }]), false)
  assertEquals(isValid([{ formatter: 'oxfmt', printWidth: 0 }]), false)
})

Deno.test('settings.format - a formatter can be there twice, for different files', () => {
  const app = { formatter: 'oxfmt', include: ['packages/app/**'] }
  const rest = { formatter: 'oxfmt', singleQuote: true }

  assertEquals(isValid([app, rest]), true)
  assertEquals(isValid([rest, { formatter: 'gofmt' }]), true)

  // The first takes every file, so the second is never used.
  assertEquals(isValid([rest, app]), false)
  assertEquals(isValid([{ formatter: 'gofmt' }, { formatter: 'gofmt' }]), false)
})

Deno.test('settings.format - refuses a glob that can match no file', () => {
  for (const glob of ['', '/src/**', './src/**', '!src/**', '../src/**', 'src/../a.ts', 'src\\a.ts']) {
    assertEquals(isValid([{ formatter: 'oxfmt', include: [glob] }]), false, glob)
    assertEquals(isValid([{ formatter: 'oxfmt', exclude: [glob] }]), false, glob)
  }
  assertEquals(isValid([{ formatter: 'oxfmt', include: [] }]), false)
})
