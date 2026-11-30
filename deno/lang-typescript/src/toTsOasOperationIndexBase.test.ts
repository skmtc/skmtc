import { GenerateContext, OasDocument, OasInfo, OasOperation, emptyEnrichmentSchema, toModelEntry } from '@skmtc/core'
import type { OasOperationProjectionConstructorArgs, EmptyEnrichments } from '@skmtc/core'
import { Logger } from '@std/log'
import { assertEquals, assertThrows } from '@std/assert'
import { toTsOasOperationIndexBase } from '@/src/toTsOasOperationIndexBase.ts'
import { toTsOasOperationProjectionBase } from '@/src/toTsOasOperationProjectionBase.ts'
import { TsMethodValue } from '@/src/TsMethodValue.ts'
import { toStringLiteral } from '@/src/identifiers.ts'

/** An entry that transforms nothing. It gives its generator a place in the stack. */
const toStackEntry = (id: string) =>
  toModelEntry({ id, toEnrichmentSchema: () => emptyEnrichmentSchema, transform: () => {} })

const toOperation = (method: 'get' | 'post', path: string) =>
  new OasOperation({ path, method, pathItem: undefined, tags: ['Pets'], responses: {} })

const toContext = (operations: OasOperation[]) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    settings: undefined,
    logger: new Logger('test', 'CRITICAL'),
    captureCurrentResult: () => {},
    // The generator of an inserted projection is in the stack: the engine
    // reads its enrichments with the schema of its entry.
    toGeneratorConfigMap: () =>
      // deno-lint-ignore no-explicit-any
      ({ '@test/gen-client': toStackEntry('@test/gen-client') }) as any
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
