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
  assertEquals(isValid([{ formatter: 'gofmt' }, { formatter: 'gofmt' }]), false)
  assertEquals(isValid([{ formatter: 'oxfmt', printWidth: 0 }]), false)
})
