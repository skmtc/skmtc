/**
 * The operation bases through the real engine (`toArtifacts`): an Index
 * that is a class, and a member projection that is a method of it.
 */
import { assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
// No own-path export in core for OasOperationIndexConstructorArgs.
import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyMethodValue, RubyPositionalParameter } from '@/src/RubyMethod.ts'
import { RubyName } from '@/src/RubyName.ts'
import { RubyPathTemplate } from '@/src/RubyPathTemplate.ts'
import { RubySymbol } from '@/src/RubySymbol.ts'
import { RubyYardReturn } from '@/src/RubyYard.ts'
import { toRubyOasOperationIndexBase } from '@/src/toRubyOasOperationIndexBase.ts'
import { toRubyOasOperationProjectionBase } from '@/src/toRubyOasOperationProjectionBase.ts'

const ID = '@test/gen-ruby-operations'

const ServiceBase = toRubyOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'class', typeName: 'Service' }),
  toExportPath: () => '@/pets_service.rb'
})

class PetsService extends ServiceBase {
  description = 'The pets of the store.'
  body: RubyBody

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.body = new RubyBody(this.definitions)

    this.register({ imports: [{ path: '@/client.rb', name: 'Service' }] })
  }

  override toString(): string {
    return `${this.body}`
  }
}

/** The statement of a method: a request of the operation's path with its method. */
class RequestStatement {
  method: RubySymbol
  path: RubyPathTemplate

  constructor({ method, path }: { method: string; path: string }) {
    this.method = new RubySymbol(method)
    this.path = new RubyPathTemplate({ path, values: new Map([['petId', 'escape(pet_id)']]) })
  }

  toString(): string {
    return `@client.request(${this.method}, ${this.path})`
  }
}

/** The comment of a method: its route, and what it returns. */
class Documentation {
  route: string
  returns: RubyYardReturn

  constructor(route: string) {
    this.route = route
    this.returns = new RubyYardReturn({ type: 'Hash' })
  }

  toString(): string {
    return `${this.route}

${this.returns}`
  }
}

const MethodBase = toRubyOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) =>
    new RubyName(`${operation.method} ${operation.path}`).toSnake(),
  toIdentifierType: () => ({ type: 'method' }),
  toIndex: () => PetsService
})

class ServiceMethod extends MethodBase {
  // A producer, which the definition renders with the file.
  description: Documentation
  value: RubyMethodValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = new Documentation(`${this.operation.method} ${this.operation.path}`)

    this.value = new RubyMethodValue({
      parameters: this.operation
        .toParams(['path'])
        .map(({ name }) => new RubyPositionalParameter({ name: new RubyName(name).toSnake() })),
      statements: [new RequestStatement(this.operation)]
    })

    this.register({ imports: ['json'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

/** A projection that is a constant, which a class cannot hold. */
const NestedBase = toRubyOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'constant' }),
  toIndex: () => PetsService
})

class NestedConstant extends NestedBase {
  override toString(): string {
    return '1'
  }
}

const document: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Ruby operations', version: '0.0.1' },
  paths: {
    '/pets': {
      get: { responses: { '200': { description: 'ok' } } }
    },
    '/pets/{petId}': {
      delete: {
        parameters: [{ name: 'petId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '204': { description: 'gone' } }
      }
    }
  }
}

type Member = typeof ServiceMethod | typeof NestedConstant

const generate = (projection: Member) => {
  const entry = toOasOperationEntry<EmptyEnrichments>({
    id: ID,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform({ context, operation }) {
      context.insertOperation({ projection, operation })
    }
  })

  return toArtifacts({
    traceId: 'ruby-test',
    spanId: 'ruby-test',
    document: { type: 'oas', value: document },
    settings: { basePath: './pet_store', generatedSuffix: '' },
    stackTrail: new StackTrail(['ruby', 'test']),
    // The config map's type parameter is chosen by the caller. One test
    // stack serves each type the run asks for, so the type is a claim here.
    toGeneratorConfigMap: (() => ({ [ID]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true
  })
}

Deno.test('each operation adds a method to one class, with its comment above it', async () => {
  const { artifacts, manifest } = await generate(ServiceMethod)

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['pet_store/pets_service.rb'],
    `# frozen_string_literal: true

# Code generated by Skmtc. DO NOT EDIT.

require "json"

module PetStore
  autoload :Service, ::File.expand_path("client.rb", __dir__)

  # The pets of the store.
  class PetsService < Service
    # get /pets
    #
    # @return [Hash]
    def get_pets
      @client.request(:get, "pets")
    end

    # delete /pets/{petId}
    #
    # @return [Hash]
    def delete_pets_pet_id(pet_id)
      @client.request(:delete, "pets/#{escape(pet_id)}")
    end
  end
end
`
  )
})

Deno.test('a class Index holds no declaration that is not a method', async () => {
  const { artifacts, manifest } = await generate(NestedConstant)

  assertEquals(artifacts, {})
  assertEquals(JSON.stringify(manifest.results).includes('error'), true)
})
