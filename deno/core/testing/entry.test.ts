import { assertEquals } from '@std/assert'
import { walk } from '@std/fs'
import { dirname, fromFileUrl, join, relative, SEPARATOR } from '@std/path'

const coreDir = join(dirname(fromFileUrl(import.meta.url)), '..')

/** A specifier that reaches the test entry: `@/testing/…`, `@skmtc/core/testing` or a relative `testing/…`. */
const TESTING_SPECIFIER = /['"](?:@\/testing\/|@skmtc\/core\/testing|(?:\.{1,2}\/)+testing\/)[^'"]*['"]/

const isTestCode = (path: string): boolean => {
  const parts = relative(coreDir, path).split(SEPARATOR)
  return path.endsWith('.test.ts') || parts[0] === 'test' || parts[0] === 'testing'
}

/** A doc comment that sends a reader to the test entry or its `fillers`. */
const TESTING_MENTION = /@skmtc\/core\/testing|\bfillers\b/

type ProductFile = { path: string; source: string }

const toProductFiles = async (): Promise<ProductFile[]> => {
  const files: ProductFile[] = []
  for await (const entry of walk(coreDir, { exts: ['.ts', '.tsx'], skip: [/node_modules/, /coverage/] })) {
    if (!entry.isFile || isTestCode(entry.path)) continue
    files.push({ path: relative(coreDir, entry.path), source: await Deno.readTextFile(entry.path) })
  }
  return files
}

Deno.test('no product file of core imports the test entry', async () => {
  const importers = (await toProductFiles())
    .filter(({ source }) => {
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      return TESTING_SPECIFIER.test(code)
    })
    .map(({ path }) => path)

  assertEquals(importers, [])
})

Deno.test('no doc comment of a product file of core mentions the test entry or its fillers', async () => {
  const mentions = (await toProductFiles())
    .filter(({ source }) => TESTING_MENTION.test(source))
    .map(({ path }) => path)

  assertEquals(mentions, [])
})

Deno.test('the test entry is its own export and mod.ts does not export it', async () => {
  const denoJson = JSON.parse(await Deno.readTextFile(join(coreDir, 'deno.json')))

  assertEquals(denoJson.exports['./testing'], './testing/mod.ts')
  assertEquals(
    Object.entries(denoJson.exports).filter(([name, path]) => name !== './testing' && String(path).startsWith('./testing/')),
    []
  )

  const mod = await Deno.readTextFile(join(coreDir, 'mod.ts'))
  assertEquals(TESTING_SPECIFIER.test(mod), false)
})
