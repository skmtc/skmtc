import { Present, nothing } from '@/dsl/Nothing.ts'
import { toTestWorkspacePath } from '@/test/toTestWorkspacePath.ts'
import { toOasOperationProjectionBase } from './toOasOperationProjectionBase.ts'
import { assertEquals } from '@std/assert/equals'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { TsSnippet, createVariable } from '@skmtc/lang-typescript'
import type {
  ToOasOperationIdentifierNameArgs,
  ToOasOperationExportPathArgs
} from '@/dsl/operation/oas/types.ts'
import { toEnrichmentsContext } from '@/test/toEnrichmentsContext.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import * as v from 'valibot'
import { fillers } from '@/testing/mod.ts'

/**
 * The all-undefined enrichment umbrella that core reads for a generator
 * with no enrichments (parsed through `emptyEnrichmentSchema`).
 * The pure `toIdentifierName` / `toExportPath` statics receive this when
 * the projection declares no enrichments.
 */
const emptyEnrichments: Enrichments = {
  subject: undefined,
  generator: undefined,
  stack: undefined
}

Deno.test('toOasOperationProjectionBase - returns a class constructor', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  assertEquals(typeof OperationClass, 'function')
  assertEquals(typeof OperationClass.prototype, 'object')
})

Deno.test('toOasOperationProjectionBase - sets static id from config', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'typescript-operations',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  assertEquals(OperationClass.id, 'typescript-operations')
})

Deno.test('toOasOperationProjectionBase - sets static type to operation', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  assertEquals(OperationClass.type, 'oasOperation')
})

Deno.test('toOasOperationProjectionBase - sets static toIdentifierName from config', () => {
  const identifierNameFn = ({ operation }: ToOasOperationIdentifierNameArgs<Enrichments>) =>
    operation.operationId.valueOr('operation')

  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: identifierNameFn,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'get',
    pathItem: nothing,
    operationId: new Present('getUsers'),
    responses: {}
  })

  const name = OperationClass.toIdentifierName({
    operation: mockOperation,
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(name, 'getUsers')
  assertEquals(
    OperationClass.toIdentifierType(mockOperation, {} as GenerateContextType).type,
    'variable'
  )
})

Deno.test('toOasOperationProjectionBase - sets static toExportPath from config', () => {
  const exportPathFn = ({ operation, toWorkspacePath }: ToOasOperationExportPathArgs<Enrichments>) =>
    toWorkspacePath(`./generated/${operation.operationId}.ts`)

  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: exportPathFn
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'post',
    pathItem: nothing,
    operationId: new Present('createUser'),
    responses: {}
  })

  const exportPath = OperationClass.toExportPath({
    toWorkspacePath: toTestWorkspacePath,
    operation: mockOperation,
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(exportPath, '@/generated/createUser.ts')
})

Deno.test('toOasOperationProjectionBase - toIdentifierName works with different operations', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => `${operation.method}${operation.operationId}`,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  const getUsersOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'get',
    pathItem: nothing,
    operationId: new Present('Users'),
    responses: {}
  })
  const getUsersName = OperationClass.toIdentifierName({
    operation: getUsersOperation,
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(getUsersName, 'getUsers')

  const createProductOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/products',
    method: 'post',
    pathItem: nothing,
    operationId: new Present('Product'),
    responses: {}
  })
  const createProductName = OperationClass.toIdentifierName({
    operation: createProductOperation,
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(createProductName, 'postProduct')
})

Deno.test('toOasOperationProjectionBase - toExportPath works with different operations', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./types/${operation.method}-${operation.operationId}.d.ts`)
  })

  const getUsersOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'get',
    pathItem: nothing,
    operationId: new Present('users'),
    responses: {}
  })
  assertEquals(
    OperationClass.toExportPath({
      toWorkspacePath: toTestWorkspacePath,
      operation: getUsersOperation,
      enrichments: emptyEnrichments,
      variant: 'main'
    }),
    '@/types/get-users.d.ts'
  )

  const createProductOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/products',
    method: 'post',
    pathItem: nothing,
    operationId: new Present('product'),
    responses: {}
  })
  assertEquals(
    OperationClass.toExportPath({
      toWorkspacePath: toTestWorkspacePath,
      operation: createProductOperation,
      enrichments: emptyEnrichments,
      variant: 'main'
    }),
    '@/types/post-product.d.ts'
  )
})

Deno.test('toOasOperationProjectionBase - constructor creates correct generatorKey', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'api-client',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'get',
    pathItem: nothing,
    operationId: new Present('getUsers'),
    responses: {}
  })

  const mockContext = {} as GenerateContextType

  const instance = new OperationClass({
    context: mockContext,
    operation: mockOperation,
    settings: {
      identifier: createVariable('getUsers'),
      exportPath: './operations/users.ts',
      enrichments: undefined,
      variant: 'main'
    } as any
  })

  // Verify generatorKey has expected format: id|path|method|variant
  assertEquals(instance.generatorKey, 'api-client|/users|get|main')
})

Deno.test('toOasOperationProjectionBase - instance is OasOperationProjectionBase', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/products',
    method: 'post',
    pathItem: nothing,
    operationId: new Present('createProduct'),
    responses: {}
  })

  const mockContext = {} as GenerateContextType

  const instance = new OperationClass({
    context: mockContext,
    operation: mockOperation,
    settings: {
      identifier: createVariable('createProduct'),
      exportPath: './operations/products.ts',
      enrichments: undefined
    } as any
  })

  assertEquals(instance instanceof TsSnippet, true)
  assertEquals(instance instanceof OperationClass, true)
})

Deno.test('toOasOperationProjectionBase - toEnrichmentDefaults returns undefined when not configured', () => {
  const OperationClass = toOasOperationProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-operation',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`)
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'get',
    pathItem: nothing,
    operationId: new Present('getUsers'),
    responses: {}
  })

  const defaults = OperationClass.toEnrichmentDefaults({
    operation: mockOperation,
    context: toEnrichmentsContext({}) as unknown as GenerateContextType,
    variant: 'main'
  })

  assertEquals(defaults, undefined)
})

Deno.test('toOasOperationProjectionBase - toEnrichmentDefaults returns the computed seed when configured', () => {
  const OperationClass = toOasOperationProjectionBase<{
    subject?: { title: string }
    generator?: unknown
    stack?: unknown
  }>(TsSnippet, {
    id: 'forms',
    toIdentifierName: ({ operation }) => operation.operationId.valueOr('operation'),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ operation, toWorkspacePath }) => toWorkspacePath(`./operations/${operation.operationId}.ts`),
    // Seeds the subject scope from the operation; run-constant scopes stay undefined.
    toEnrichmentDefaults: ({ operation }) => ({
      subject: { title: `${operation.method} ${operation.path}` },
      generator: undefined,
      stack: undefined
    })
  })

  const mockOperation = new OasOperation({
    ...fillers.OasOperation,
    path: '/users',
    method: 'post',
    pathItem: nothing,
    operationId: new Present('createUser'),
    responses: {}
  })

  const defaults = OperationClass.toEnrichmentDefaults({
    operation: mockOperation,
    context: toEnrichmentsContext({}) as unknown as GenerateContextType,
    variant: 'main'
  })

  assertEquals(defaults, {
    subject: { title: 'post /users' },
    generator: undefined,
    stack: undefined
  })
})
