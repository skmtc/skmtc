import { assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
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

// gofmt and Ruff run out of stack on these, and the instance is then dead.
Deno.test('go and python - a file that nests too deep does not stop the files after it', async () => {
  const formatGo = await go().load()
  const formatPython = await python().load()
  const goTerms = Array.from({ length: 50 }, (_, index) => `x == "${index}"`).join(' || ')

  assertThrows(() => formatGo('deep.go', `package a\nfunc f(x string) bool { return ${goTerms} }`))
  assertThrows(() => formatPython('deep.py', `x = ${'['.repeat(1000)}${']'.repeat(1000)}`))

  assertEquals(formatGo('a.go', 'package a\nvar  x  int'), 'package a\n\nvar x int\n')
  assertEquals(formatPython('a.py', 'x=1'), 'x = 1\n')
})

Deno.test('each language runs from a module that the host compiled', async () => {
  const compile = async (specifier: string): Promise<WebAssembly.Module> => {
    const bytes = await Deno.readFile(new URL(import.meta.resolve(specifier)))
    return new WebAssembly.Module(bytes)
  }
  const oxfmt = await compile('@wasm-fmt/oxc_fmt/wasm')
  const gofmt = await compile('@wasm-fmt/gofmt/wasm')
  const ruff = await compile('@wasm-fmt/ruff_fmt/wasm')

  const formatTypescript = await typescript({ wasm: oxfmt }).load()
  const formatGo = await go({ wasm: gofmt }).load()
  const formatPython = await python({ wasm: ruff }).load()

  assertEquals(formatTypescript('a.ts', 'const a=1'), 'const a = 1;\n')
  assertEquals(formatGo('a.go', 'package a\nvar  x  int'), 'package a\n\nvar x int\n')
  assertEquals(formatPython('a.py', 'x=1'), 'x = 1\n')
})

// The sources name each version, because an import map does not reach them.
Deno.test('each language loads the version that deno.json has', async () => {
  const { imports } = JSON.parse(await Deno.readTextFile(new URL('../deno.json', import.meta.url)))

  for (const [name, file] of [['oxc_fmt', 'typescript'], ['gofmt', 'go'], ['ruff_fmt', 'python']]) {
    const source = await Deno.readTextFile(new URL(`./${file}.ts`, import.meta.url))
    assertStringIncludes(source, `'${imports[`@wasm-fmt/${name}`]}/wasm'`)
  }
})
