import { assertEquals, assertThrows } from '@std/assert'
import { go } from '@/src/go.ts'
import { python } from '@/src/python.ts'
import { typescript } from '@/src/typescript.ts'

Deno.test('typescript - formats with oxfmt', async () => {
  const format = await typescript().load()

  assertEquals(format('a.ts', `export type A = {id: 'x'}`), `export type A = { id: "x" };\n`)
  assertEquals(format('a.tsx', `const a = <b>c</b>`), `const a = <b>c</b>;\n`)
})

Deno.test('typescript - takes the style of a project', async () => {
  const format = await typescript({ singleQuote: true }).load()

  assertEquals(format('a.ts', `const a = "x";`), `const a = 'x';\n`)
})

Deno.test('go - formats with gofmt', async () => {
  const format = await go().load()

  assertEquals(
    format('a.go', 'package a\ntype A struct {\nId string\nName int\n}'),
    'package a\n\ntype A struct {\n\tId   string\n\tName int\n}\n'
  )
})

Deno.test('python - formats with Ruff', async () => {
  const format = await python().load()

  assertEquals(format('a.py', `x={'a':1}`), `x = {"a": 1}\n`)
})

Deno.test('each language throws on text it cannot read', async () => {
  const formatTypescript = await typescript().load()
  const formatGo = await go().load()
  const formatPython = await python().load()

  assertThrows(() => formatTypescript('a.ts', 'const = = ('))
  assertThrows(() => formatGo('a.go', 'package a\nfunc {'))
  assertThrows(() => formatPython('a.py', 'def ('))
})
