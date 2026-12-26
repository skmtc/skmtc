import { GenerateContext, OasDocument, OasInfo, OasOperation, emptyEnrichmentSchema, toOasOperationEntry } from '@skmtc/core'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core'
import type { OasOperationProjectionConstructorArgs, EmptyEnrichments } from '@skmtc/core'
import { Logger } from '@std/log'
import { assertEquals, assertThrows } from '@std/assert'
import { toTsOasOperationIndexBase } from '@/src/toTsOasOperationIndexBase.ts'
import { toTsOasOperationProjectionBase } from '@/src/toTsOasOperationProjectionBase.ts'
import { TsMethodValue } from '@/src/TsMethodValue.ts'
import { toStringLiteral } from '@/src/identifiers.ts'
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
    logger: new Logger('test', 'CRITICAL'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf('@test/gen-client')
  })

const ClientBase = toTsOasOperationIndexBase<EmptyEnrichments>({
  id: '@test/gen-client',
  toIdentifierName: () => 'PetsClient',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: () => '@/client/PetsClient.ts'
})

class PetsClient extends ClientBase {
  override toString(): string {
    return `{\n${this.definitions.join('\n\n')}\n}`
  }
}

const MethodBase = toTsOasOperationProjectionBase<EmptyEnrichments>({
  id: '@test/gen-client',
  toIdentifierName: ({ operation }) => `${operation.method}Pets`,
  toIdentifierType: () => ({ type: 'method' }),
  toIndex: () => PetsClient
})

/** The method body: a fetch of the operation's path with its method. */
class FetchBody {
  path: string
  method: string

  constructor({ path, method }: { path: string; method: string }) {
    this.path = path
    this.method = method
  }

  toString(): string {
    return `return fetch(${toStringLiteral(this.path)}, { method: ${toStringLiteral(this.method)} })`
  }
}

class ClientMethod extends MethodBase {
  signature: TsMethodValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.signature = new TsMethodValue({
      returnType: 'Promise<Response>',
      body: new FetchBody({ path: this.operation.path, method: this.operation.method })
    })
  }

  override toString(): string {
    return `${this.signature}`
  }
}

Deno.test('each operation adds a method to one class; the first one creates the class', () => {
  const getPets = toOperation('get', '/pets')
  const postPets = toOperation('post', '/pets')
  const context = toContext([getPets, postPets])

  context.insertOperation({ projection: ClientMethod, operation: getPets })
  context.insertOperation({ projection: ClientMethod, operation: postPets })

  assertEquals(
    `${context.getFile('@/client/PetsClient.generated.ts')}`,
    'export class PetsClient {\n' +
      "getPets(): Promise<Response> {return fetch('/pets', { method: 'get' })}\n\n" +
      "postPets(): Promise<Response> {return fetch('/pets', { method: 'post' })}\n" +
      '}\n'
  )
  assertEquals(
    context
      .findDefinition({
        name: 'postPets',
        exportPath: '@/client/PetsClient.generated.ts',
        into: ['PetsClient']
      })
      ?.identifier.name,
    'postPets'
  )
})

Deno.test('a class Index holds no declaration that is not a member', () => {
  const getPets = toOperation('get', '/pets')
  const context = toContext([getPets])

  const ConstBase = toTsOasOperationProjectionBase<EmptyEnrichments>({
    id: '@test/gen-client',
    toIdentifierName: () => 'notAMember',
    toIdentifierType: () => ({ type: 'variable' }),
    toIndex: () => PetsClient
  })

  class NotAMember extends ConstBase {
    override toString(): string {
      return '1'
    }
  }

  assertThrows(
    () => context.insertOperation({ projection: NotAMember, operation: getPets }),
    Error,
    'this Index does not hold that kind of declaration'
  )
})
