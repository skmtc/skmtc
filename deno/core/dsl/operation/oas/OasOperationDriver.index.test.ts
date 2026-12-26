/**
 * A projection declares its Index; the engine does the rest.
 *
 * The whole point is what the entry does NOT contain: no probe for the
 * Index, no accumulating `add`, no knowledge of which operation arrived
 * first. Every operation makes the same call and the cache decides.
 */
import { assertEquals, assertThrows } from '@std/assert'
import type * as log from '@std/log'
import { TsSnippet, createVariable, typescript } from '@skmtc/lang-typescript'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationIndexBase } from '@/dsl/operation/oas/toOasOperationIndexBase.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import type { Method } from '@/types/Method.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { OasOperationIndexConstructorArgs } from '@/dsl/operation/oas/toOasOperationIndexBase.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { EmptyEnrichments } from '@/types/Enrichments.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { fillers } from '@/testing/mod.ts'

const mockLogger: log.Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  critical: () => {}
} as unknown as log.Logger

const toEmptyEntry = (id: string) =>
  toOasOperationEntry({ id, toEnrichmentSchema: () => emptyEnrichmentSchema, transform: () => {} })

const serviceEntry = toEmptyEntry('@test/gen-service')
const otherEntry = toEmptyEntry('@test/gen-other')

const toOperation = (method: Method, path: string, tag: string) =>
  new OasOperation({ ...fillers.OasOperation, path, method, pathItem: undefined, tags: [tag], responses: {} })

const createContext = (operations: OasOperation[], settings?: ClientSettings) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    settings,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf([], {}, [serviceEntry, otherEntry])
  })

const toTag = (operation: OasOperation) => operation.tags?.[0] ?? 'Default'

const ServiceBase = toOasOperationIndexBase<EmptyEnrichments>(TsSnippet, {
  id: '@test/gen-service',
  toIdentifierName: ({ operation }) => `${toTag(operation)}Service`,
  toIdentifierType: () => ({ type: 'variable' }),
  toExportPath: ({ operation }) => `@/api/${toTag(operation)}Api.ts`
})

class ServiceIndex extends ServiceBase {
  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)
  }
  override toString(): string {
    return `{ ${this.definitions.map(definition => `${definition}`).join(', ')} }`
  }
}

const MethodBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
  id: '@test/gen-service',
  toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '')}`,
  toIdentifierType: () => ({ type: 'variable' }),
  toIndex: () => ServiceIndex
})

class ServiceMethod extends MethodBase {
  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)
  }
  override toString(): string {
    return `() => '${this.operation.method} ${this.operation.path}'`
  }
}

Deno.test('every definition makes the same call; the first one creates the Index', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const postUsers = toOperation('post', '/users', 'Users')
  const context = createContext([getUsers, postUsers])

  // What a transform does, twice, knowing nothing about ordering.
  context.insertOperation({ projection: ServiceMethod, operation: getUsers })
  context.insertOperation({ projection: ServiceMethod, operation: postUsers })

  const file = context.getFile('@/api/UsersApi.generated.ts')
  const index = context.findDefinition({
    name: 'UsersService',
    exportPath: '@/api/UsersApi.generated.ts'
  })

  assertEquals(index?.identifier.name, 'UsersService')
  assertEquals(
    context.findDefinition({
      name: 'getusers',
      exportPath: '@/api/UsersApi.generated.ts',
      into: ['UsersService']
    })?.identifier.name,
    'getusers'
  )
  // The definitions in the Index are NOT file-level declarations.
  assertEquals(
    context.findDefinition({ name: 'getusers', exportPath: '@/api/UsersApi.generated.ts' }),
    undefined
  )
  // One Index, both definitions, rendered inside it. How a definition in an
  // Index renders is the language's concern, not the engine's —
  // TsDefinition's `export const … ;` is wrong for a class member, and giving
  // each language a member form is the veneer's job.
  assertEquals(
    `${file}`,
    "export const UsersService = { export const getusers = () => 'get /users';\n, " +
      "export const postusers = () => 'post /users';\n };\n"
  )
  // The definition states no file: its file is its Index's.
  const enrichments = serviceEntry.toEnrichments({ context, operation: getUsers, variant: 'main' })

  assertEquals(
    ServiceMethod.toExportPath({ operation: getUsers, enrichments, variant: 'main' }),
    '@/api/UsersApi.ts'
  )
})

Deno.test('a definition is in its Index with a generated suffix that has a separator', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers], { generatedSuffix: './/gen' })

  const inserted = context.insertOperation({ projection: ServiceMethod, operation: getUsers })

  // The Index's export path, used as it is: the suffix goes in once.
  assertEquals(inserted.settings.exportPath, '@/api/UsersApi./gen.ts')
  assertEquals(
    context.findDefinition({
      name: 'getusers',
      exportPath: '@/api/UsersApi./gen.ts',
      into: ['UsersService']
    })?.identifier.name,
    'getusers'
  )
})

Deno.test('the Index carries a key of its file and path, so every subject computes the same one', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const postUsers = toOperation('post', '/users', 'Users')
  const context = createContext([getUsers, postUsers])

  context.insertOperation({ projection: ServiceMethod, operation: getUsers })
  context.insertOperation({ projection: ServiceMethod, operation: postUsers })

  const index = context.findDefinition({
    name: 'UsersService',
    exportPath: '@/api/UsersApi.generated.ts'
  })

  assertEquals(
    index?.generatorKey,
    '@test/gen-service|index|@/api/UsersApi.generated.ts|UsersService'
  )
})

Deno.test('operations of different tags get their own Index and file', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const getOrders = toOperation('get', '/orders', 'Orders')
  const context = createContext([getUsers, getOrders])

  context.insertOperation({ projection: ServiceMethod, operation: getUsers })
  context.insertOperation({ projection: ServiceMethod, operation: getOrders })

  assertEquals(
    context.findDefinition({ name: 'UsersService', exportPath: '@/api/UsersApi.generated.ts' })?.identifier
      .name,
    'UsersService'
  )
  assertEquals(
    context.findDefinition({ name: 'OrdersService', exportPath: '@/api/OrdersApi.generated.ts' })?.identifier
      .name,
    'OrdersService'
  )
})

Deno.test('two definitions deriving one name in an Index: the second gets a counter', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const postUsers = toOperation('post', '/users', 'Users')
  const context = createContext([getUsers, postUsers])

  const SameNameBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'handler',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => ServiceIndex
  })

  class SameName extends SameNameBase {
    override toString(): string {
      return '() => null'
    }
  }

  // The second operation of the document is inserted first: the names come from the document.
  const second = context.insertOperation({ projection: SameName, operation: postUsers })
  const first = context.insertOperation({ projection: SameName, operation: getUsers })

  assertEquals(first.settings.identifier.name, 'handler')
  assertEquals(second.settings.identifier.name, 'handler2')
  // The Index is one definition for both operations, and has no counter.
  assertEquals(first.settings.indexPath?.map(({ name }) => name), ['UsersService'])
  assertEquals(second.settings.indexPath?.map(({ name }) => name), ['UsersService'])
  assertEquals(context.issues.map(({ type, location }) => ({ type, location })), [
    { type: 'DUPLICATE_NAME', location: '@test/gen-service|/users|post|main' }
  ])
})

Deno.test('two definitions deriving one name collide loudly with deduplicate none', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const getUsersAgain = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers, getUsersAgain], {
    basePath: './src',
    generate: { deduplicate: 'none' }
  })

  const SameNameBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'handler',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => ServiceIndex
  })

  class SameName extends SameNameBase {
    override toString(): string {
      return '() => null'
    }
  }

  context.insertOperation({ projection: SameName, operation: getUsers })

  // A second subject claiming a name the first already owns is the same
  // failure a file-level name clash is — the definitions' keys differ.
  assertThrows(
    () =>
      context.insertOperation({
        projection: SameName,
        operation: toOperation('post', '/users', 'Users')
      }),
    Error,
    'Registered definition mismatch'
  )
})

Deno.test('a projection whose value holds no definitions is not an Index', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  const NotAnIndexBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: ({ operation }) => `${toTag(operation)}Service`,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation }) => `@/api/${toTag(operation)}Api.ts`
  })

  // No addDefinition / findDefinitions: nothing to insert into.
  class NotAnIndex extends NotAnIndexBase {
    override toString(): string {
      return '{}'
    }
  }

  const MemberBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'handler',
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: () => '@/unused.ts',
    // @ts-expect-error - its value holds no definitions, which is the point
    toIndex: () => NotAnIndex
  })

  class Member extends MemberBase {
    override toString(): string {
      return '() => null'
    }
  }

  // The rejection comes from resolving the place, which is where the engine
  // decides what a place is — the Driver no longer duplicates the check.
  assertThrows(
    () => context.insertOperation({ projection: Member, operation: getUsers }),
    Error,
    'that declaration is not an Index'
  )
})

Deno.test('typescript lang is carried through to the Index definition', () => {
  assertEquals(ServiceIndex.lang, typescript)
  assertEquals(createVariable('UsersService').name, 'UsersService')
})

Deno.test('adding a definition again with the same key does nothing', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  const inserted = context.insertOperation({ projection: ServiceMethod, operation: getUsers })
  const path = '@/api/UsersApi.generated.ts'
  const index = context.findDefinition({ name: 'UsersService', exportPath: path })

  context.register({
    definitions: [inserted.definition],
    destinationPath: path,
    into: ['UsersService']
  })

  const definitions = (index?.value as ServiceIndex).definitions

  assertEquals(definitions.map(definition => definition.identifier.name), ['getusers'])
})

Deno.test('an Index holds only the definitions of the generator that owns it', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  context.insertOperation({ projection: ServiceMethod, operation: getUsers })

  const OtherBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-other',
    toIdentifierName: () => 'intruder',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => ServiceIndex
  })

  class Other extends OtherBase {
    override toString(): string {
      return '() => null'
    }
  }

  assertThrows(
    () => context.insertOperation({ projection: Other, operation: getUsers }),
    Error,
    "the Index belongs to '@test/gen-service', not '@test/gen-other'"
  )
})

Deno.test('an Index rejects a declaration its language does not accept', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  const StrictBase = toOasOperationIndexBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'Strict',
    toIdentifierType: () => ({ type: 'class' }),
    toExportPath: () => '@/api/Strict.ts',
    accepts: () => false
  })

  class Strict extends StrictBase {
    override toString(): string {
      return '{}'
    }
  }

  const MemberBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'member',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => Strict
  })

  class Member extends MemberBase {
    override toString(): string {
      return '() => null'
    }
  }

  assertThrows(
    () => context.insertOperation({ projection: Member, operation: getUsers }),
    Error,
    'this Index does not hold that kind of declaration'
  )
})

Deno.test('an Index inside an Index is found and created the same way', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const postUsers = toOperation('post', '/users', 'Users')
  const context = createContext([getUsers, postUsers])

  const InnerBase = toOasOperationIndexBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'Handlers',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => ServiceIndex
  })

  class Inner extends InnerBase {
    override toString(): string {
      return `[ ${this.definitions.map(definition => `${definition}`).join(', ')} ]`
    }
  }

  const LeafBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '')}`,
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => Inner
  })

  class Leaf extends LeafBase {
    override toString(): string {
      return 'null'
    }
  }

  const inserted = context.insertOperation({ projection: Leaf, operation: getUsers })
  context.insertOperation({ projection: Leaf, operation: postUsers })

  const path = '@/api/UsersApi.generated.ts'

  assertEquals((inserted.settings.indexPath ?? []).map(identifier => identifier.name), [
    'UsersService',
    'Handlers'
  ])
  assertEquals(
    context.findDefinition({ name: 'postusers', exportPath: path, into: ['UsersService', 'Handlers'] })
      ?.identifier.name,
    'postusers'
  )
  assertEquals(
    context.findDefinition({ name: 'Handlers', exportPath: path, into: ['UsersService'] })
      ?.generatorKey,
    '@test/gen-service|index|@/api/UsersApi.generated.ts|UsersService.Handlers'
  )
})

Deno.test('a definition below the file cannot be imported into another file', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  // It has no module-level name, so there is nothing to import.
  assertThrows(
    () =>
      context.insertOperation({
        projection: ServiceMethod,
        operation: getUsers,
        destinationPath: '@/routes/router.ts'
      }),
    Error,
    'cannot be imported into'
  )
})

Deno.test('a definition inserted into its own Index\'s file needs no import', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  // The refusal above is about the import, not about the definition: a
  // caller already writing into the Index's file asks for nothing that has
  // to be named across a module boundary.
  const inserted = context.insertOperation({
    projection: ServiceMethod,
    operation: getUsers,
    destinationPath: '@/api/UsersApi.generated.ts'
  })

  assertEquals(inserted.definition.identifier.name, 'getusers')
  assertEquals(
    context.findDefinition({
      name: 'getusers',
      exportPath: '@/api/UsersApi.generated.ts',
      into: ['UsersService']
    })?.identifier.name,
    'getusers'
  )
})

Deno.test('a projection that states a file and an Index is placed in the Index file, and says so', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  const BothBase = toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, {
    id: '@test/gen-service',
    toIdentifierName: () => 'both',
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: () => '@/elsewhere.ts',
    toIndex: () => ServiceIndex
  })

  class Both extends BothBase {
    override toString(): string {
      return 'null'
    }
  }

  const inserted = context.insertOperation({ projection: Both, operation: getUsers })
  const enrichments = serviceEntry.toEnrichments({ context, operation: getUsers, variant: 'main' })

  // The file plan asks the static; it must name the file the definition is in.
  assertEquals(Both.toExportPath({ operation: getUsers, enrichments, variant: 'main' }), '@/api/UsersApi.ts')
  assertEquals(inserted.settings.exportPath, '@/api/UsersApi.generated.ts')
})

Deno.test('an operation whose path holds a | still adds to its Index', () => {
  // The operation key does not escape its path, so the owner is read from the
  // key's first segment only.
  const search = toOperation('get', '/search|legacy', 'Users')
  const context = createContext([search])

  const inserted = context.insertOperation({ projection: ServiceMethod, operation: search })

  assertEquals(inserted.settings.indexPath?.map(identifier => identifier.name), ['UsersService'])
})

Deno.test('the file plan asks toIndex bound to its config, as the Driver does', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  const config = {
    id: '@test/gen-service',
    indexClass: ServiceIndex,
    toIdentifierName: () => 'bound',
    toIdentifierType: () => ({ type: 'variable' }),
    // Reads `this`: it must be the config in both callers.
    toIndex(this: { indexClass: typeof ServiceIndex }) {
      return this.indexClass
    }
  }

  class Bound extends toOasOperationProjectionBase<EmptyEnrichments>(TsSnippet, config) {
    override toString(): string {
      return 'null'
    }
  }

  const enrichments = serviceEntry.toEnrichments({ context, operation: getUsers, variant: 'main' })

  assertEquals(Bound.toExportPath({ operation: getUsers, enrichments, variant: 'main' }), '@/api/UsersApi.ts')
  assertEquals(
    context.insertOperation({ projection: Bound, operation: getUsers }).settings.exportPath,
    '@/api/UsersApi.generated.ts'
  )
})

Deno.test('an Index key has no variant: whether variants share an Index is up to its name', () => {
  const getUsers = toOperation('get', '/users', 'Users')
  const context = createContext([getUsers])

  // Whether variants share an Index is the generator's choice, made through
  // the Index's name: this one does not fold the variant into it.
  context.insertOperation({ projection: ServiceMethod, operation: getUsers, variant: 'main' })

  assertEquals(
    context.findDefinition({ name: 'UsersService', exportPath: '@/api/UsersApi.generated.ts' })?.generatorKey,
    '@test/gen-service|index|@/api/UsersApi.generated.ts|UsersService'
  )
})
