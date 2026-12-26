import { GenerateContext, OasDocument, OasInfo, OasOperation, emptyEnrichmentSchema, toOasOperationEntry } from '@skmtc/core'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core'
import type { EmptyEnrichments, OasOperationProjectionConstructorArgs } from '@skmtc/core'
import * as log from 'jsr:@std/log@0.224/logger'
import { assertEquals } from '@std/assert/equals'
import { assertThrows } from '@std/assert/throws'
import { toKtOasOperationIndexBase } from './toKtOasOperationIndexBase.ts'
import { toKtOasOperationProjectionBase } from './toKtOasOperationProjectionBase.ts'
import { KtFunctionValue } from './KtFunctionValue.ts'
import { fillers } from '@skmtc/core/testing'

/**
 * The stack of this test: one entry, which transforms nothing, for the
 * generator whose projections the test inserts. The engine reads a
 * generator's enrichments with the schema of its entry.
 */
const toStackOf = (id: string) => {
  const stack: Record<string, GeneratorEntry<unknown>> = {
    [id]: toOasOperationEntry({ id, toEnrichmentSchema: () => emptyEnrichmentSchema, transform: () => {} })
  }

  // The run asks for the map once for each enrichment type its caller
  // names. One test stack serves them all, so the type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}

const toOperation = (method: 'get' | 'post', path: string) =>
  new OasOperation({ ...fillers.OasOperation, path, method, pathItem: undefined, tags: ['Pets'], responses: {} })

const toContext = (operations: OasOperation[]) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    settings: undefined,
    logger: new log.Logger('test', 'ERROR'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf('@test/gen-kotlin')
  })

const ServiceBase = toKtOasOperationIndexBase<EmptyEnrichments>({
  id: '@test/gen-kotlin',
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'interface' }),
  toExportPath: () => '@/com/example/api/PetsApi.kt'
})

class PetsService extends ServiceBase {
  override toString(): string {
    return ` {\n${this.definitions.join('\n\n')}\n}`
  }
}

const MethodBase = toKtOasOperationProjectionBase<EmptyEnrichments>({
  id: '@test/gen-kotlin',
  toIdentifierName: ({ operation }) => `${operation.method}Pets`,
  toIdentifierType: () => ({ type: 'fun' }),
  toIndex: () => PetsService
})

class ServiceMethod extends MethodBase {
  signature: KtFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.signature = new KtFunctionValue({ parameters: [], returnType: 'String' })
  }

  override toString(): string {
    return `${this.signature}`
  }
}

Deno.test('each operation adds a fun to one interface; the first one creates it', () => {
  const getPets = toOperation('get', '/pets')
  const postPets = toOperation('post', '/pets')
  const context = toContext([getPets, postPets])

  context.insertOperation({ projection: ServiceMethod, operation: getPets })
  context.insertOperation({ projection: ServiceMethod, operation: postPets })

  assertEquals(
    `${context.getFile('@/com/example/api/PetsApi.generated.kt')}`,
    'package com.example.api\n\ninterface PetsService {\nfun getPets(): String\n\nfun postPets(): String\n}\n'
  )
  assertEquals(
    context.findDefinition({
      name: 'postPets',
      exportPath: '@/com/example/api/PetsApi.generated.kt',
      into: ['PetsService']
    })?.identifier.name,
    'postPets'
  )

  // The Kotlin Index filters its reads by declaration type.
  const service = context.findDefinition({
    name: 'PetsService',
    exportPath: '@/com/example/api/PetsApi.generated.kt'
  })?.value

  assertEquals(
    service instanceof PetsService
      ? service.findDefinitions({ type: 'fun' })?.map(definition => definition.identifier.name)
      : undefined,
    ['getPets', 'postPets']
  )
})

Deno.test('a Kotlin class body holds no declaration other than fun and val', () => {
  const getPets = toOperation('get', '/pets')
  const context = toContext([getPets])

  const AliasBase = toKtOasOperationProjectionBase<EmptyEnrichments>({
    id: '@test/gen-kotlin',
    toIdentifierName: () => 'PetId',
    toIdentifierType: () => ({ type: 'typealias' }),
    toIndex: () => PetsService
  })

  class Alias extends AliasBase {
    override toString(): string {
      return 'String'
    }
  }

  assertThrows(
    () => context.insertOperation({ projection: Alias, operation: getPets }),
    Error,
    'this Index does not hold that kind of declaration'
  )
})
