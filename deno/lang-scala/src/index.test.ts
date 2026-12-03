/**
 * The operation side of the language seam through the real engine
 * (`toArtifacts`): an Index class that gets a method for each operation.
 */
import type { OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import { StackTrail } from '@skmtc/core/StackTrail'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { OpenAPIV3 } from 'openapi-types'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { ScalaClass } from '@/src/ScalaClass.ts'
import type { OasOperation } from '@skmtc/core/OasOperation'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import { ScalaMethod } from '@/src/ScalaMethod.ts'
import { ScalaParameter } from '@/src/ScalaParameter.ts'
import { ScalaName } from '@/src/ScalaName.ts'
import { toScalaOasOperationIndexBase } from '@/src/toScalaOasOperationIndexBase.ts'
import { toScalaOasOperationProjectionBase } from '@/src/toScalaOasOperationProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

const ID = '@test/gen-scala-sdk'

const ServiceBase = toScalaOasOperationIndexBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: () => '@/PetsService.scala',
})

class PetsService extends ServiceBase {
  doc = new ScalaDoc({ description: 'The pets of the store.' })
  value: ScalaClass

  constructor(args: OasOperationIndexConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new ScalaClass({ parameters: ['client: Client'], members: this.definitions })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toScalaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new ScalaName(`${operation.method} pets`).toTerm(),
  toIdentifierType: () => ({ type: 'def' }),
  toIndex: () => PetsService,
})

/** The body of a method: a request of the operation's path. */
class RequestExpression {
  path: string

  constructor(path: string) {
    this.path = toStringLiteral(path)
  }

  toString(): string {
    return `client.send(${this.path}, at)`
  }
}

/** The method and the path of an operation: a producer that the comment renders. */
class Route {
  operation: OasOperation

  constructor(operation: OasOperation) {
    this.operation = operation
  }

  toString(): string {
    return `${this.operation.method} ${this.operation.path}`
  }
}

class ServiceMethod extends MethodBase {
  doc: ScalaDoc
  value: ScalaMethod

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.doc = new ScalaDoc({ description: new Route(this.operation) })

    this.value = new ScalaMethod({
      parameters: [new ScalaParameter({ name: 'at', type: 'Instant' })],
      result: 'Unit',
      body: new RequestExpression(this.operation.path),
    })

    this.register({ imports: { 'java.time': ['Instant'] } })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const NestedBase = toScalaOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: () => 'Nested',
  toIdentifierType: () => ({ type: 'type' }),
  toIndex: () => PetsService,
})

class NestedType extends NestedBase {
  override toString(): string {
    return 'String'
  }
}

const toEntry = (projection: typeof ServiceMethod | typeof NestedType) =>
  toOasOperationEntry<EmptyEnrichments>({
    id: ID,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    projections: [projection],
    transform({ context, operation, variant }) {
      context.insertOperation({ projection, operation, variant })
    },
  })

const document: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Index', version: '1.0.0' },
  paths: {
    '/pets': {
      get: { responses: { '204': { description: 'none' } } },
      post: { responses: { '204': { description: 'none' } } },
    },
  },
}

const generate = (projection: typeof ServiceMethod | typeof NestedType) =>
  toArtifacts({
    traceId: 'lang-scala-test',
    spanId: 'lang-scala-test',
    document: { type: 'oas', value: document },
    settings: { basePath: './petstore', generatedSuffix: '' },
    stackTrail: new StackTrail(['lang-scala', 'test']),
    // The config map takes the enrichment type that its caller chooses, so
    // the type of one entry is a claim here.
    toGeneratorConfigMap: (() => ({ [ID]: toEntry(projection) })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: 0,
    silent: true,
  })

Deno.test('each operation adds a method to the body of one class', () => {
  const { artifacts, manifest } = generate(ServiceMethod)

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(
    artifacts['petstore/PetsService.scala'],
    `// Generated by Skmtc. Do not edit.

package petstore

import java.time.Instant

/** The pets of the store. */
final class PetsService(client: Client):

  /** get /pets */
  def getPets(
    at: Instant
  ): Unit =
    client.send("/pets", at)

  /** post /pets */
  def postPets(
    at: Instant
  ): Unit =
    client.send("/pets", at)
`,
  )
})

Deno.test('a class Index holds no declaration that is not a method', () => {
  const { manifest } = generate(NestedType)

  assertStringIncludes(
    JSON.stringify(manifest.parseIssues),
    'this Index does not hold that kind of declaration',
  )
})
