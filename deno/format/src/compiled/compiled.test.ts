import { assertEquals } from '@std/assert'
import { go } from '@/src/compiled/go.ts'
import { python } from '@/src/compiled/python.ts'
import { typescript } from '@/src/compiled/typescript.ts'

// A Worker gets its WASM as a compiled module, not by import. This is a file of
// its own because a package holds one instance: a process uses one way or the other.
Deno.test('each language runs from a compiled module', async () => {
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
