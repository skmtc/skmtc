/**
 * An Index as an insertion target.
 *
 * Files were the only place definitions could be inserted into, which forced
 * every generator grouping its output into a declaration — a Kotlin
 * interface, a C# class — to invent an accumulating `add` method on the
 * value. These tests cover the alternative: a definition whose value is an
 * Index is a place, addressed by an Index path with the same
 * `findDefinition` / `register` pair a file is, with the order independence
 * that gives.
 */
import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import type { WorkspacePath } from '@/types/WorkspacePath.ts'
import { assertEquals, assertThrows } from '@std/assert'
import type * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { CodeFileBase, matchDefinitions } from '@/dsl/CodeFileBase.ts'
import type { FindDefinitionsQuery } from '@/dsl/CodeFileBase.ts'
import { DefinitionBase } from '@/dsl/Definition.ts'
import { FileIndex } from '@/dsl/FileIndex.ts'
import { isIndex } from '@/dsl/Index.ts'
import type { ImportBase } from '@/dsl/ImportBase.ts'
import type { ReExportBase } from '@/dsl/ReExportBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import {
  fromGeneratorKey,
  isIndexGeneratorKey,
  isWebhookGeneratorKey,
  toIndexGeneratorKey,
  toGeneratorId
} from '@/dsl/GeneratorKeys.ts'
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

/** A lang-style code file — the engine never constructs one itself. */
class TestFile extends CodeFileBase {
  index = new FileIndex({ typeOf: () => undefined })

  override addImports(_imports: ImportBase[]): void {}
  override addReExports(_reExports: ReExportBase[]): void {}
  override toString(): string {
    return [...this.index.definitions.values()].join('\n')
  }
}

class TestDefinition extends DefinitionBase {
  override toString(): string {
    return `${this.identifier.name} = ${this.value}`
  }
}

/**
 * A value that is an Index — what makes its definition a place. A stub: the
 * Index rules belong to the real Index base, and are covered where that is
 * exercised.
 */
class TestIndexValue {
  members: DefinitionBase[] = []

  addDefinition(definition: DefinitionBase): void {
    this.members.push(definition)
  }
  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
    return matchDefinitions(this.members, query, () => undefined)
  }
  toString(): string {
    return `{ ${this.members.join(', ')} }`
  }
}

/** A value that does not. */
class TestPlainValue {
  toString(): string {
    return 'plain'
  }
}

type SeedArgs = {
  context: GenerateContextType
  path: WorkspacePath
  indexName?: string
}

const seed = ({ context, path, indexName = 'UsersService' }: SeedArgs) => {
  const file = new TestFile({ path })

  context.addFile(file)

  const index = new TestIndexValue()

  context.register({
    definitions: [
      new TestDefinition({
        context,
        identifier: new IdentifierBase({ name: indexName }),
        value: index
      })
    ],
    destinationPath: path
  })

  return { file, index }
}

const toMember = (context: GenerateContextType, name: string) =>
  new TestDefinition({
    context,
    identifier: new IdentifierBase({ name }),
    value: new TestPlainValue()
  })

Deno.test('a member registered with `into` lands in the Index, not the file', () => {
  const context = createContext()
  const { file, index } = seed({ context, path: normalizeWorkspacePath('@/api/UsersApi.kt') })

  context.register({
    definitions: [toMember(context, 'getUsersId')],
    destinationPath: normalizeWorkspacePath('@/api/UsersApi.kt'),
    into: ['UsersService']
  })

  assertEquals(index.members.map(member => member.identifier.name), ['getUsersId'])
  // The file still holds only the Index itself.
  assertEquals([...file.index.definitions.values()].map(definition => definition.identifier.name), ['UsersService'])
})

Deno.test('findDefinition looks inside the named Index, and only there', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')
  seed({ context, path })

  context.register({
    definitions: [toMember(context, 'getUsersId')],
    destinationPath: path,
    into: ['UsersService']
  })

  assertEquals(context.findDefinition({ name: 'getUsersId', exportPath: path, into: ['UsersService'] })
    ?.identifier.name, 'getUsersId')
  // Not visible at file level — a member and a top-level declaration may
  // share a name without colliding, so the place is part of the lookup.
  assertEquals(context.findDefinition({ name: 'getUsersId', exportPath: path }), undefined)
})

Deno.test('members arrive in any order — the second producer finds the first one', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')
  const { index } = seed({ context, path })

  const insert = (name: string) => {
    const existing = context.findDefinition({ name, exportPath: path, into: ['UsersService'] })

    if (existing) {
      return existing
    }

    const member = toMember(context, name)

    context.register({ definitions: [member], destinationPath: path, into: ['UsersService'] })

    return member
  }

  insert('getUsersId')
  insert('postUsers')
  const reused = insert('getUsersId')

  assertEquals(index.members.map(member => member.identifier.name), ['getUsersId', 'postUsers'])
  assertEquals(reused.identifier.name, 'getUsersId')
})

Deno.test('a missing index fails the register rather than falling back to the file', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')
  seed({ context, path })

  assertThrows(
    () =>
      context.register({
        definitions: [toMember(context, 'getUsersId')],
        destinationPath: path,
        into: ['NoSuchService']
      }),
    Error,
    "Cannot register into 'NoSuchService'"
  )
})

Deno.test('a declaration that does not hold members is not an insertion target', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')
  const file = new TestFile({ path })

  context.addFile(file)
  context.register({
    definitions: [
      new TestDefinition({
        context,
        identifier: new IdentifierBase({ name: 'ApiError' }),
        value: new TestPlainValue()
      })
    ],
    destinationPath: path
  })

  assertThrows(
    () =>
      context.register({
        definitions: [toMember(context, 'status')],
        destinationPath: path,
        into: ['ApiError']
      }),
    Error,
    'is not an Index'
  )
})

Deno.test('findDefinition returns undefined for a member of an Index that does not exist', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')
  seed({ context, path })

  assertEquals(
    context.findDefinition({ name: 'getUsersId', exportPath: path, into: ['NoSuchService'] }),
    undefined
  )
})

Deno.test('isIndex is structural, so a value from any module instance passes', () => {
  assertEquals(isIndex(new TestIndexValue()), true)
  assertEquals(isIndex(new TestPlainValue()), false)
  assertEquals(isIndex(undefined), false)
  assertEquals(isIndex({ addDefinition: () => {}, findDefinitions: () => undefined }), true)
})

Deno.test('an Index key round-trips and stays disjoint from the webhook key', () => {
  const key = toIndexGeneratorKey({
    generatorId: '@skmtc/gen-kotlin-spring',
    exportPath: '@/api/UsersApi.kt',
    path: ['UsersService']
  })

  assertEquals(key, '@skmtc/gen-kotlin-spring|index|@/api/UsersApi.kt|UsersService')
  assertEquals(isIndexGeneratorKey(key), true)
  assertEquals(isWebhookGeneratorKey(key), false)
  assertEquals(toGeneratorId(key), '@skmtc/gen-kotlin-spring')
  assertEquals(fromGeneratorKey(key), {
    type: 'index',
    generatorId: '@skmtc/gen-kotlin-spring',
    exportPath: '@/api/UsersApi.kt',
    path: ['UsersService']
  })
})

Deno.test('an Index key names its path, so a nested Index has its own key', () => {
  const toKey = (path: string[]) =>
    toIndexGeneratorKey({ generatorId: '@skmtc/gen-kotlin-spring', exportPath: '@/api/UsersApi.kt', path })

  assertEquals(toKey(['UsersService']), toKey(['UsersService']))
  assertEquals(toKey(['UsersService']) === toKey(['UsersService', 'Companion']), false)
  assertEquals(fromGeneratorKey(toKey(['UsersService', 'Companion'])), {
    type: 'index',
    generatorId: '@skmtc/gen-kotlin-spring',
    exportPath: '@/api/UsersApi.kt',
    path: ['UsersService', 'Companion']
  })
})

Deno.test('the tag-file shape: members create the Index on demand, no accumulating method', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')

  context.addFile(new TestFile({ path }))

  // What a generator's transform would do for one subject. Nothing here
  // knows whether it is the first subject of the group, and nothing calls a
  // method the Index had to invent.
  const contribute = (indexName: string, memberName: string) => {
    const index =
      context.findDefinition({ name: indexName, exportPath: path }) ??
      (() => {
        const definition = new TestDefinition({
          context,
          identifier: new IdentifierBase({ name: indexName }),
          value: new TestIndexValue()
        })

        context.register({ definitions: [definition], destinationPath: path })

        return definition
      })()

    if (!context.findDefinition({ name: memberName, exportPath: path, into: [indexName] })) {
      context.register({
        definitions: [toMember(context, memberName)],
        destinationPath: path,
        into: [indexName]
      })
    }

    return index
  }

  // Two Indexes in one file, subjects arriving interleaved.
  contribute('UsersService', 'getUsersId')
  contribute('UsersController', 'getUsersId')
  contribute('UsersService', 'postUsers')
  contribute('UsersController', 'postUsers')

  const file = context.getFile(path) as TestFile

  assertEquals([...file.index.definitions.values()].map(definition => definition.identifier.name), [
    'UsersService',
    'UsersController'
  ])
  assertEquals(
    `${file}`,
    'UsersService = { getUsersId = plain, postUsers = plain }\n' +
      'UsersController = { getUsersId = plain, postUsers = plain }'
  )
})

Deno.test('`into` alongside imports alone does not resolve an Index', () => {
  const context = createContext()
  const path = normalizeWorkspacePath('@/api/UsersApi.kt')

  context.addFile(new TestFile({ path }))

  // Nothing is being placed, so nothing needs a place — naming one that does
  // not exist must not throw.
  context.register({ destinationPath: path, into: ['NoSuchService'] })
  context.register({ definitions: [], destinationPath: path, into: ['NoSuchService'] })
  // `definitions` is `(DefinitionBase | undefined)[]`, so a caller passing a
  // lookup that missed sends a non-empty array that places nothing. Length is
  // not the test; the same presence check the placing loop makes is.
  context.register({ definitions: [undefined], destinationPath: path, into: ['NoSuchService'] })
})

Deno.test('an export path containing the key delimiter stays parseable', () => {
  const key = toIndexGeneratorKey({
    generatorId: '@skmtc/gen-kotlin-spring',
    exportPath: '@/api/Users|Admin.kt',
    path: ['UsersService']
  })

  assertEquals(isIndexGeneratorKey(key), true)
  assertEquals(toGeneratorId(key), '@skmtc/gen-kotlin-spring')
  assertEquals(fromGeneratorKey(key), {
    type: 'index',
    generatorId: '@skmtc/gen-kotlin-spring',
    exportPath: '@/api/Users|Admin.kt',
    path: ['UsersService']
  })
})

Deno.test('a dot in a path step does not join two steps into one key', () => {
  const toKey = (path: string[]) =>
    toIndexGeneratorKey({ generatorId: '@test/gen', exportPath: '@/a.kt', path })

  assertEquals(toKey(['A.B']) === toKey(['A', 'B']), false)
  assertEquals(fromGeneratorKey(toKey(['A.B'])), {
    type: 'index',
    generatorId: '@test/gen',
    exportPath: '@/a.kt',
    path: ['A.B']
  })
})
