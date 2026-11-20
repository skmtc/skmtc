/**
 * Model names and files from the project's gen-zod and gen-typescript
 * clones (see their src/naming.ts). test/e2e/naming.e2e.ts type-checks the
 * same output.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { caseClashDocument, namedModels, namingDocument } from './namingFixtures.ts'
import { run } from './run.ts'
import { assertNoResultErrors, toResultTypes } from './support.ts'

const named = run({ document: namingDocument })

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('each refName gets a valid schema name, type name and file, and no two share one', () => {
  assertNoResultErrors(named.manifest)

  for (const { refName, file, schema, type } of namedModels) {
    const content = named.artifacts[`src/types/${file}.generated.ts`]

    assertEquals(content === undefined, false, `no file for ${refName}`)
    assertStringIncludes(content, `export const ${schema}: z.ZodType<${type}> = `)
    assertStringIncludes(content, `export type ${type} = `)
  }

  // The trap: one name for the two Cloudflare refNames failed both commands
  // with `Registered definition mismatch`.
  const schemas = namedModels.map(({ schema }) => schema)
  assertEquals(new Set(schemas).size, schemas.length)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('two files that differ only in case fail the command that would write the second', () => {
  const clash = run({ document: caseClashDocument })
  const messages = clash.logs
    .filter(({ level }) => level === 'ERROR')
    .map(({ error, message }) => error?.message ?? message)

  // The trap: on macOS's or Windows' default file system the second file
  // replaced the first, and the CLI imported a schema that was not there.
  assertEquals(toResultTypes(clash.manifest.results).filter((result) => result === 'error').length, 1)
  assertStringIncludes(
    messages.join('\n'),
    `File '@/types/foo.generated.ts' differs from '@/types/Foo.generated.ts' only in case`,
  )
  assertEquals(clash.artifacts['src/types/foo.generated.ts'], undefined)
})
