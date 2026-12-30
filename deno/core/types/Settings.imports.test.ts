/**
 * Tests for the `imports` field of {@link ClientSettings}: how a generated
 * file writes an import of another file of its package.
 */

import { assertEquals, assertThrows } from '@std/assert'
import * as v from 'valibot'
import { clientSettings, importSettings } from './Settings.ts'

Deno.test('importSettings - each key is optional', () => {
  assertEquals(v.parse(importSettings, {}), {})
  assertEquals(v.parse(importSettings, { style: 'relative' }), {
    style: 'relative'
  })
})

Deno.test('importSettings - an extension is a dot and letters, or empty', () => {
  assertEquals(v.parse(importSettings, { extension: '.js' }).extension, '.js')
  assertEquals(v.parse(importSettings, { extension: '' }).extension, '')

  // No dot: the import would end with `Userjs`.
  assertThrows(() => v.parse(importSettings, { extension: 'js' }))
  // A path is not an extension.
  assertThrows(() => v.parse(importSettings, { extension: '/index.js' }))
})

Deno.test('importSettings - refuses a style it does not know', () => {
  assertThrows(() => v.parse(importSettings, { style: 'absolute' }))
})

Deno.test('clientSettings - keeps imports', () => {
  const parsed = v.parse(clientSettings, {
    basePath: 'src',
    imports: { style: 'relative', extension: '.js' }
  })

  assertEquals(parsed.imports, { style: 'relative', extension: '.js' })
})
