import { assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import type { FormatText } from '@/src/types.ts'
import { go } from '@/src/go.ts'
import { python, type PythonOptions } from '@/src/python.ts'
import { typescript, type TypescriptOptions } from '@/src/typescript.ts'

const toText = (format: FormatText, path: string, content: string): string =>
  format({ path, content })

Deno.test('typescript - formats with oxfmt', async () => {
  const format = await typescript().load()

  assertEquals(toText(format, 'a.ts', `export type A = {id: 'x'}`), `export type A = { id: "x" };\n`)
  assertEquals(toText(format, 'a.tsx', `const a = <b>c</b>`), `const a = <b>c</b>;\n`)
})

Deno.test('typescript - a byte order mark stays', async () => {
  const format = await typescript().load()

  assertEquals(toText(format, 'a.ts', '\ufeffa( )'), '\ufeffa();\n')
})

Deno.test('typescript - takes the style of a project', async () => {
  const format = await typescript({ singleQuote: true }).load()

  assertEquals(toText(format, 'a.ts', `const a = "x";`), `const a = 'x';\n`)
})

Deno.test('go - formats with gofmt', async () => {
  const format = await go().load()

  assertEquals(
    toText(format, 'a.go', 'package a\ntype A struct {\nId string\nName int\n}'),
    'package a\n\ntype A struct {\n\tId   string\n\tName int\n}\n'
  )
})

Deno.test('python - formats with Ruff', async () => {
  const format = await python().load()

  assertEquals(toText(format, 'a.py', `x={'a':1}`), `x = {"a": 1}\n`)
})

Deno.test('each language throws on text it cannot read', async () => {
  const formatTypescript = await typescript().load()
  const formatGo = await go().load()
  const formatPython = await python().load()

  assertThrows(() => toText(formatTypescript, 'a.ts', 'const = = ('))
  assertThrows(() => toText(formatGo, 'a.go', 'package a\nfunc {'))
  assertThrows(() => toText(formatPython, 'a.py', 'def ('))
})

// Each runs out of stack on these, and the instance is then dead.
Deno.test('each language - a file that nests too deep does not stop the files after it', async () => {
  const formatTypescript = await typescript().load()
  const formatGo = await go().load()
  const formatPython = await python().load()
  const goTerms = Array.from({ length: 50 }, (_, index) => `x == "${index}"`).join(' || ')

  assertThrows(() => toText(formatTypescript, 'deep.ts', `a = ${'['.repeat(50_000)}`))
  assertThrows(() => toText(formatGo, 'deep.go', `package a\nfunc f(x string) bool { return ${goTerms} }`))
  assertThrows(() => toText(formatPython, 'deep.py', `x = ${'['.repeat(1000)}${']'.repeat(1000)}`))

  assertEquals(toText(formatTypescript, 'a.ts', 'a( )'), 'a();\n')
  assertEquals(toText(formatGo, 'a.go', 'package a\nvar  x  int'), 'package a\n\nvar x int\n')
  assertEquals(toText(formatPython, 'a.py', 'x=1'), 'x = 1\n')
})

// The oxfmt of April 2026 took four times as long for each level.
Deno.test('typescript - calls that nest take no extra time', async () => {
  const format = await typescript({ printWidth: 320 }).load()
  const nested = `const a = ${'f('.repeat(40)}1${')'.repeat(40)};\n`

  assertEquals(toText(format, 'a.ts', nested), nested)
})

Deno.test('each language runs from a module that the host compiled', async () => {
  const compile = async (specifier: string): Promise<WebAssembly.Module> => {
    const bytes = await Deno.readFile(new URL(import.meta.resolve(specifier)))
    return new WebAssembly.Module(bytes)
  }
  const oxfmt = new WebAssembly.Module(
    await Deno.readFile(new URL('../oxfmt/skmtc_oxfmt.wasm', import.meta.url))
  )
  const gofmt = await compile('@wasm-fmt/gofmt/wasm')
  const ruff = await compile('@wasm-fmt/ruff_fmt/wasm')

  const formatTypescript = await typescript({ wasm: oxfmt }).load()
  const formatGo = await go({ wasm: gofmt }).load()
  const formatPython = await python({ wasm: ruff }).load()

  assertEquals(toText(formatTypescript, 'a.ts', 'const a=1'), 'const a = 1;\n')
  assertEquals(toText(formatGo, 'a.go', 'package a\nvar  x  int'), 'package a\n\nvar x int\n')
  assertEquals(toText(formatPython, 'a.py', 'x=1'), 'x = 1\n')
})

// The sources name each version, because an import map does not reach them.
Deno.test('each language loads the version that deno.json has', async () => {
  const { imports } = JSON.parse(await Deno.readTextFile(new URL('../deno.json', import.meta.url)))

  for (const [name, file] of [['gofmt', 'go'], ['ruff_fmt', 'python']]) {
    const source = await Deno.readTextFile(new URL(`./${file}.ts`, import.meta.url))
    assertStringIncludes(source, `'${imports[`@wasm-fmt/${name}`]}/wasm'`)
  }
})

// Each option goes to oxfmt by its name, so it is checked by its effect.
Deno.test('typescript - each option of settings.format has its effect', async () => {
  const format = await typescript().load()
  const toLine = (options: TypescriptOptions, content: string): string =>
    format({ path: 'a.tsx', content, config: { formatter: 'oxfmt', ...options } })

  assertEquals(toLine({ printWidth: 10 }, 'f(aaaa, bbbb)'), 'f(\n  aaaa,\n  bbbb,\n);\n')
  assertEquals(toLine({ tabWidth: 4 }, 'if (a) { b() }'), 'if (a) {\n    b();\n}\n')
  assertEquals(toLine({ useTabs: true }, 'if (a) { b() }'), 'if (a) {\n\tb();\n}\n')
  assertEquals(toLine({ endOfLine: 'crlf' }, 'a()'), 'a();\r\n')
  assertEquals(toLine({ semi: false }, 'a();'), 'a()\n')
  assertEquals(toLine({ singleQuote: true }, 'a("b")'), `a('b');\n`)
  assertEquals(toLine({ jsxSingleQuote: true }, 'a(<b c="d" />)'), `a(<b c='d' />);\n`)
  assertEquals(toLine({ quoteProps: 'consistent' }, `a({ 'b-c': 1, d: 2 })`), 'a({ "b-c": 1, "d": 2 });\n')
  assertEquals(toLine({ trailingComma: 'none' }, 'a({\nb: 1 })'), 'a({\n  b: 1\n});\n')
  assertEquals(toLine({ arrowParens: 'avoid' }, 'a((b) => b)'), 'a(b => b);\n')
  assertEquals(toLine({ bracketSpacing: false }, 'a({ b })'), 'a({b});\n')
  assertEquals(toLine({ objectWrap: 'collapse' }, 'a({\nb: 1 })'), 'a({ b: 1 });\n')
  assertStringIncludes(toLine({ singleAttributePerLine: true }, 'a(<b c="1" d="2" />)'), '\n    c="1"\n    d="2"\n')
  assertStringIncludes(
    toLine({ bracketSameLine: true, printWidth: 20 }, 'a(<b cccccccc="1" dddddddd="2">e</b>)'),
    'dddddddd="2">\n'
  )
})

Deno.test('python - each option of settings.format has its effect', async () => {
  const format = await python().load()
  const toLine = (options: PythonOptions, content: string): string =>
    format({ path: 'a.py', content, config: { formatter: 'ruff', ...options } })

  assertEquals(toLine({ lineLength: 10 }, 'f(aaaa, bbbb)'), 'f(\n    aaaa,\n    bbbb,\n)\n')
  assertEquals(toLine({ indentWidth: 2 }, 'if a:\n    b()'), 'if a:\n  b()\n')
  assertEquals(toLine({ indentStyle: 'tab' }, 'if a:\n    b()'), 'if a:\n\tb()\n')
  assertEquals(toLine({ quoteStyle: 'single' }, 'a = "b"'), `a = 'b'\n`)
  assertEquals(toLine({ skipMagicTrailingComma: true }, 'f(\n    a,\n)'), 'f(a)\n')
  assertEquals(toLine({ lineEnding: 'cr-lf' }, 'a = 1'), 'a = 1\r\n')
})

Deno.test('typescript - the options of a run go before those of the host', async () => {
  const format = await typescript({ singleQuote: true, semi: false }).load()

  const content = format({ path: 'a.ts', content: 'a("b")', config: { formatter: 'oxfmt', semi: true } })

  assertEquals(content, `a('b');\n`)
})
