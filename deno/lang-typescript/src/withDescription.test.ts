import { assertEquals } from '@std/assert'
import { nothing, Present } from '@skmtc/core'
import { withDescription } from './withDescription.ts'

Deno.test('withDescription - adds JSDoc comment', () => {
  const result = withDescription('const x = 1', { description: new Present('A constant') })
  assertEquals(result, '/**\n * A constant\n */\nconst x = 1')
})

Deno.test('withDescription - returns value without comment when no description', () => {
  const result = withDescription('const x = 1', { description: undefined })
  assertEquals(result, 'const x = 1')
})

Deno.test('withDescription - returns value without comment when the description is nothing', () => {
  // An OAS class gives `nothing` for a description the document leaves out. It
  // is an object, so a truthiness test would read it as text and crash.
  const result = withDescription('const x = 1', { description: nothing })
  assertEquals(result, 'const x = 1')
})

Deno.test('withDescription - handles empty description', () => {
  const result = withDescription('const x = 1', {})
  assertEquals(result, 'const x = 1')
})

// A description next to a `$ref` is the document's raw text. A schema's own is
// trimmed by the parser, so both must give the same comment.
Deno.test('withDescription - trims the text, and text of only whitespace gives no comment', () => {
  // A YAML block scalar (`description: |`) ends in a line break.
  assertEquals(
    withDescription('const x = 1', { description: new Present('A constant\n') }),
    '/**\n * A constant\n */\nconst x = 1'
  )
  assertEquals(withDescription('const x = 1', { description: new Present('  \n') }), 'const x = 1')
  assertEquals(withDescription('const x = 1', { description: new Present('') }), 'const x = 1')
})

Deno.test('withDescription - handles multiline code', () => {
  const code = 'function test() {\n  return true\n}'
  const result = withDescription(code, { description: new Present('A test function') })
  assertEquals(result, '/**\n * A test function\n */\nfunction test() {\n  return true\n}')
})

Deno.test('withDescription - preserves special characters in description', () => {
  const result = withDescription('const x = 1', { description: new Present('Value with <special> & chars') })
  assertEquals(result, '/**\n * Value with <special> & chars\n */\nconst x = 1')
})

Deno.test('withDescription - single line code', () => {
  const result = withDescription('export function test() {}', { description: new Present('A simple function') })
  assertEquals(result, '/**\n * A simple function\n */\nexport function test() {}')
})

Deno.test('withDescription - description with asterisks', () => {
  const result = withDescription('const x = 1', { description: new Present('This * has * asterisks') })
  assertEquals(result, '/**\n * This * has * asterisks\n */\nconst x = 1')
})

// The trap: a `*/` in an API document's description ends the comment early,
// and the rest of the text becomes code that does not compile.
Deno.test('withDescription - a */ in the text does not end the comment', () => {
  const result = withDescription('const x = 1', { description: new Present('Globs such as src/**/*.ts') })
  assertEquals(result, '/**\n * Globs such as src/**\\/*.ts\n */\nconst x = 1')
})

Deno.test('withDescription - a blank line has no trailing space', () => {
  const result = withDescription('const x = 1', { description: new Present('Summary\n\nDetails') })
  assertEquals(result, '/**\n * Summary\n *\n * Details\n */\nconst x = 1')
})

// The trap: split on `\n` alone, a Windows-written description keeps a `\r`
// on every line, and its blank line becomes ` * \r` with the trailing space.
Deno.test('withDescription - \\r\\n and \\r line breaks render as \\n', () => {
  const expected = '/**\n * Summary\n *\n * Details\n */\nconst x = 1'

  assertEquals(withDescription('const x = 1', { description: new Present('Summary\r\n\r\nDetails') }), expected)
  assertEquals(withDescription('const x = 1', { description: new Present('Summary\r\rDetails') }), expected)
})

Deno.test('withDescription - long description', () => {
  const desc = 'This is a very long description that explains many things'
  const result = withDescription('const x = 1', { description: new Present(desc) })
  assertEquals(result.includes(desc), true)
})

Deno.test('withDescription - empty string description', () => {
  const result = withDescription('const x = 1', { description: new Present('') })
  assertEquals(result, 'const x = 1')
})
