import { assertEquals } from '@std/assert'
import { toFormattedSpan, toOffsetMap } from '@/src/offsetMap.ts'

type MoveTextArgs = { raw: string; formatted: string; text: string }

/** The formatted text at the place of `text` in `raw`. */
const moveText = ({ raw, formatted, text }: MoveTextArgs): string | undefined => {
  const from = raw.indexOf(text)
  const span = toFormattedSpan(toOffsetMap(raw, formatted), { from, to: from + text.length })
  return span && formatted.slice(span.from, span.to)
}

Deno.test('toOffsetMap - a span keeps its own brackets when the formatter wraps it', () => {
  const raw = `const a = z.object({id: z.string(), 'tags': z.array(z.string())})`
  const formatted = `const a = z.object({\n  id: z.string(),\n  tags: z.array(z.string()),\n});\n`

  assertEquals(
    moveText({ raw, formatted, text: `{id: z.string(), 'tags': z.array(z.string())}` }),
    `{\n  id: z.string(),\n  tags: z.array(z.string()),\n}`
  )
  assertEquals(moveText({ raw, formatted, text: `z.string()` }), `z.string()`)
})

Deno.test('toOffsetMap - punctuation that the formatter adds stays outside the span', () => {
  const raw = `const f = body => g(body)`
  const formatted = `const f = (body) => g(body);\n`

  assertEquals(moveText({ raw, formatted, text: 'body' }), 'body')
  assertEquals(moveText({ raw, formatted, text: 'g(body)' }), 'g(body)')
})

Deno.test('toOffsetMap - a string keeps its place when the quotes change', () => {
  assertEquals(
    moveText({ raw: `f('a', '')`, formatted: `f("a", "");\n`, text: `'a'` }),
    `"a"`
  )
  // Only punctuation: no character of the span is one that a formatter keeps.
  assertEquals(
    moveText({ raw: `f('a', '')`, formatted: `f("a", "");\n`, text: `''` }),
    `""`
  )
})

// The trap: offsets counted in bytes move every span after the first accent.
Deno.test('toOffsetMap - text that is not ASCII does not move the spans after it', () => {
  const raw = `/** Prénom 🎉 */ type A = {name: string}\ntype B = A`
  const formatted = `/** Prénom 🎉 */ type A = { name: string };\ntype B = A;\n`

  assertEquals(moveText({ raw, formatted, text: 'type B = A' }), 'type B = A')
})

Deno.test('toOffsetMap - imports that the formatter sorts do not move the code after them', () => {
  const raw = `import (\n"time"\n"encoding/json"\n)\ntype A struct {\nAt time.Time\n}\n`
  const formatted = `import (\n\t"encoding/json"\n\t"time"\n)\n\ntype A struct {\n\tAt time.Time\n}\n`

  assertEquals(
    moveText({ raw, formatted, text: `type A struct {\nAt time.Time\n}` }),
    `type A struct {\n\tAt time.Time\n}`
  )
})

Deno.test('toFormattedSpan - whitespace alone has no place', () => {
  const offsetMap = toOffsetMap('a   b', 'a b')

  assertEquals(toFormattedSpan(offsetMap, { from: 1, to: 4 }), undefined)
  assertEquals(toFormattedSpan(offsetMap, { from: 2, to: 2 }), undefined)
})

// Two texts with nothing in common search the longest way for each line.
Deno.test('toOffsetMap - unrelated texts cost bounded time', () => {
  const raw = 'abcdefgh\n'.repeat(20_000)
  const formatted = '12345678\n'.repeat(20_000)
  const startAt = performance.now()

  toOffsetMap(raw, formatted)

  assertEquals(performance.now() - startAt < 5_000, true)
})

Deno.test('toOffsetMap - a long part that the formatter rewrites does not move the code after it', () => {
  const numbers = Array.from({ length: 200 }, (_, index) => index)
  const raw = `const a = [${numbers.map(n => `${n}.50`).join(',')}]\nexport type B = {x: string}`
  const formatted = `const a = [${numbers.map(n => `${n}.5`).join(', ')}];\nexport type B = { x: string };\n`

  const from = raw.indexOf('export')
  const span = toFormattedSpan(toOffsetMap(raw, formatted), { from, to: raw.length })

  assertEquals(formatted.slice(span?.from, span?.to), 'export type B = { x: string }')
})
