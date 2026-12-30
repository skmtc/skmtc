import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import { assertEquals, assertThrows } from '@std/assert'
import type * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { FileBase } from '@/dsl/FileBase.ts'
import { JsonFile } from '@/dsl/JsonFile.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile } from '@/test/MockFile.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { fillers } from '@/testing/mod.ts'

const mockLogger: log.Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  critical: () => {}
} as unknown as log.Logger

const createContext = () =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: []
      })
    },
    settings: undefined,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: () => ({})
  })

// A language-style File the engine never constructs — stands in for a
// `lang-*` package's own `*File`. Proves the neutral primitives store and
// return a file the engine itself could not have built.
class LangFile extends FileBase {
  override toString(): string {
    return `lang-file ${this.path}`
  }
}

Deno.test('getFile returns undefined for an unregistered path', () => {
  const context = createContext()
  assertEquals(context.getFile(normalizeWorkspacePath('@/models/User.ts')), undefined)
})

Deno.test('addFile stores a non-core FileBase that getFile returns', () => {
  const context = createContext()
  const file = new LangFile({ path: normalizeWorkspacePath('@/models/User.ts') })

  context.addFile(file)

  assertEquals(context.getFile(normalizeWorkspacePath('@/models/User.ts')), file)
})

Deno.test('register sets `custom` to the last write, and `undefined` or `nothing` leaves it', () => {
  const context = createContext()
  const destinationPath = normalizeWorkspacePath('@/models/User.ts')
  const file = new LangFile({ path: destinationPath })
  context.addFile(file)

  assertEquals(file.custom, nothing)

  context.register({ destinationPath, custom: 'first' })
  context.register({ destinationPath, custom: 'second' })
  context.register({ destinationPath })
  context.register({ destinationPath, custom: nothing })

  assertEquals(file.custom, new Present('second'))
})

Deno.test('inspectedFiles enumerates every registered file', () => {
  const context = createContext()
  context.addFile(new LangFile({ path: normalizeWorkspacePath('@/models/User.ts') }))
  context.addFile(new LangFile({ path: normalizeWorkspacePath('@/models/Pet.ts') }))

  const files = context.inspectedFiles

  assertEquals(files.size, 2)
  assertEquals([...files.keys()].sort(), ['@/models/Pet.ts', '@/models/User.ts'])
  assertEquals(files.get('@/models/User.ts')?.toString(), 'lang-file @/models/User.ts')
})

Deno.test('addFile throws on a duplicate path', () => {
  const context = createContext()
  context.addFile(new LangFile({ path: normalizeWorkspacePath('@/models/User.ts') }))

  assertThrows(
    () => context.addFile(new LangFile({ path: normalizeWorkspacePath('@/models/User.ts') })),
    Error,
    'File already exists'
  )
})

Deno.test('addFile throws on a path that differs from another only in case', () => {
  // Models `Foo` and `foo` are two files here, and one file on macOS's or
  // Windows' default file system: written out, the second replaced the first
  // without a word.
  const context = createContext()
  context.addFile(new LangFile({ path: normalizeWorkspacePath('@/types/Foo.generated.ts') }))

  assertThrows(
    () => context.addFile(new LangFile({ path: normalizeWorkspacePath('@/types/foo.generated.ts') })),
    Error,
    `File '@/types/foo.generated.ts' differs from '@/types/Foo.generated.ts' only in case`
  )
  // The first file is kept, and no second one is stored.
  assertEquals([...context.inspectedFiles.keys()], ['@/types/Foo.generated.ts'])
})

Deno.test('JsonFile is a FileBase that round-trips through the neutral primitives', () => {
  const json = new JsonFile({ path: normalizeWorkspacePath('config.json'), content: { a: 1 } })

  assertEquals(json instanceof FileBase, true)

  // It round-trips through the neutral primitives like any FileBase.
  const context = createContext()
  context.addFile(json)
  assertEquals(context.getFile(normalizeWorkspacePath('config.json')), json)
})

/** A value that renders as its name: enough for a definition to be found. */
const toDefinition = (context: GenerateContext, name: string) =>
  new MockDefinition({
    context,
    identifier: new IdentifierBase({ name }),
    value: { generatorKey: undefined, toString: () => name }
  })

Deno.test('a file is found by its path, to read it, to register into it and to find a definition in it', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/types/a.ts')
  const file = context.addFile(new MockFile({ path }))

  assertEquals(context.getFile(path), file)

  context.register({ definitions: [toDefinition(context, 'A')], destinationPath: path })

  assertEquals([...file.index.definitions.keys()], ['A'])
  assertEquals(context.findDefinition({ name: 'A', exportPath: path })?.identifier.name, 'A')
  assertEquals([...context.inspectedFiles.keys()], ['@/types/a.ts'])
})

Deno.test('register into a path with no file names the path', () => {
  const context = createContext()

  assertThrows(
    () => context.register({ definitions: [], destinationPath: normalizeWorkspacePath('@/types/missing.ts') }),
    Error,
    "Cannot register into '@/types/missing.ts' — the file does not exist."
  )
})
