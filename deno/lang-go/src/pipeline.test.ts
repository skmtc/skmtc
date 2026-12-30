import type { GoIdentifierType } from '@/src/GoIdentifier.ts'
/**
 * The language seam through the real engine: a model projection that is a
 * struct with a comment, one that is an alias, and an Index type that
 * gets a method for each operation.
 */
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import { GenerateContext } from '@skmtc/core/GenerateContext'
import { OasDocument } from '@skmtc/core/OasDocument'
import { OasInfo } from '@skmtc/core/OasInfo'
import { OasOperation } from '@skmtc/core/OasOperation'
import { toSchemaComponentRef } from '@skmtc/core/refFns'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import type { EmptyEnrichments } from '@skmtc/core/Enrichments'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core/GeneratorType'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { RefName } from '@skmtc/core/RefName'
import { Logger } from '@std/log'
import { assertEquals, assertThrows } from '@std/assert'
import { GoField, GoStruct, GoTag } from '@/src/GoStruct.ts'
import { GoFunctionValue, GoParameter } from '@/src/GoFunctionValue.ts'
import { go } from '@/src/GoLang.ts'
import { GoMethodSet } from '@/src/GoMethodSet.ts'
import { GoName } from '@/src/GoName.ts'
import { toGoModelProjectionBase } from '@/src/toGoModelProjectionBase.ts'
import { toGoIndexBase } from '@/src/toGoIndexBase.ts'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { IndexConstructorArgs } from '@skmtc/core/toIndexBase'
import { toGoOasOperationProjectionBase } from '@/src/toGoOasOperationProjectionBase.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'
import { fillers } from '@skmtc/core/testing'

const ID = '@test/gen-go'
const MODELS_ID = '@test/gen-go-models'

/**
 * The stack of this test: an entry, which transforms nothing, for each
 * generator whose projections the test inserts.
 */
const toStack = () => {
  const stack: Record<string, GeneratorEntry<unknown>> = {
    [MODELS_ID]: toModelEntry({
      id: MODELS_ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    }),
    [ID]: toOasOperationEntry({
      id: ID,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      transform: () => {}
    })
  }

  // One test stack serves every enrichment type the run asks for, so the
  // type is a claim here.
  return <EnrichmentType = undefined>() => stack as GeneratorsMapContainer<EnrichmentType>
}

const toOperation = (method: 'get' | 'post', path: string) =>
  new OasOperation({ ...fillers.OasOperation, path, method, tags: ['Pets'], responses: {} })

const toContext = (operations: OasOperation[] = []) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations
      })
    },
    settings: { basePath: './petstore', generatedSuffix: '' },
    logger: new Logger('test', 'CRITICAL'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStack()
  })

const ModelBase = toGoModelProjectionBase<EmptyEnrichments>({
  id: MODELS_ID,
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: (): GoIdentifierType => ({ type: 'type' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/${new GoName(ref.refName).toFileName()}.go`)
})

class PetModel extends ModelBase {
  description = new Present('A pet.')
  value: GoStruct

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.value = new GoStruct([
      new GoField({ name: 'ID', type: 'int64', tags: [new GoTag({ key: 'json', name: 'id' })], description: nothing }),
      new GoField({ name: 'BornAt', type: 'Timestamp', description: nothing })
    ])

    // A file of the same folder: Go reads its names with no import.
    this.register({ imports: ['@/timestamp.go'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

class TimestampModel extends ModelBase {
  // The base states the usual kind. This class overrides it.
  static override toIdentifierType = (): GoIdentifierType => ({ type: 'alias' })

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.register({ imports: ['time'] })
  }

  override toString(): string {
    return 'time.Time'
  }
}

Deno.test('a struct model renders its comment, and no import of a file of its package', () => {
  const context = toContext()

  context.insert({ projection: PetModel, ref: toSchemaComponentRef('Pet' as RefName) })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/pet.go'))}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package petstore

// A pet.
type Pet struct {
	ID int64 \`json:"id"\`
	BornAt Timestamp
}
`
  )
})

Deno.test('a description argument comes before the description of the value', () => {
  const context = toContext()
  const identifier = go.toIdentifier({ name: 'Pet', type: 'type' })

  assertEquals(
    `${go.toDefinition({ context, identifier, value: 'struct{}', description: new Present('A pet.') })}`,
    '// A pet.\ntype Pet struct{}'
  )
  assertEquals(`${go.toDefinition({ context, identifier, value: 'struct{}', description: nothing })}`, 'type Pet struct{}')
})

Deno.test('an alias renders with its import', () => {
  const context = toContext()

  context.insert({ projection: TimestampModel, ref: toSchemaComponentRef('Timestamp' as RefName) })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/timestamp.go'))}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package petstore

import (
	"time"
)

type Timestamp = time.Time
`
  )
})

const ServiceBase = toGoIndexBase<GeneratedValue>({
  id: ID,
  toIdentifierName: () => 'PetsService',
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/pets_service.go')
})

class PetsService extends ServiceBase {
  description = new Present('The pets of the store.')
  value: GoMethodSet

  constructor(args: IndexConstructorArgs) {
    super(args)

    this.value = new GoMethodSet({ underlying: 'service', methods: this.definitions })
  }

  override toString(): string {
    return `${this.value}`
  }
}

const MethodBase = toGoOasOperationProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ operation }) => new GoName(`${operation.method} pets`).toExported(),
  toIdentifierType: () => ({ type: 'method', typeName: '*PetsService' }),
})

/** The method body: a request of the operation's path with its method. */
class RequestStatement {
  method: string
  path: string

  constructor({ method, path }: { method: string; path: string }) {
    this.method = method
    this.path = path
  }

  toString(): string {
    return `return s.client.Do(ctx, ${toStringLiteral(this.method)}, ${toStringLiteral(this.path)})`
  }
}

class ServiceMethod extends MethodBase {
  description: Maybe<string>
  value: GoFunctionValue

  constructor(args: OasOperationProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    this.description = new Present(`${this.operation.method} ${this.operation.path}`)

    this.value = new GoFunctionValue({
      parameters: [new GoParameter({ name: 'ctx', type: 'context.Context' })],
      results: ['error'],
      statements: [new RequestStatement(this.operation)]
    })

    this.register({ imports: ['context'] })
  }

  override toString(): string {
    return `${this.value}`
  }
}

Deno.test('each operation adds a method below one type', () => {
  const getPets = toOperation('get', '/pets')
  const postPets = toOperation('post', '/pets')
  const context = toContext([getPets, postPets])

  context.insert({ projection: PetsService }).toValue().insert({ projection: ServiceMethod, operation: getPets })
  context.insert({ projection: PetsService }).toValue().insert({ projection: ServiceMethod, operation: postPets })

  assertEquals(
    `${context.getFile(normalizeWorkspacePath('@/pets_service.go'))}`,
    `// Code generated by Skmtc. DO NOT EDIT.

package petstore

import (
	"context"
)

// The pets of the store.
type PetsService service

// get /pets
func (s *PetsService) GetPets(ctx context.Context) error {
	return s.client.Do(ctx, "get", "/pets")
}

// post /pets
func (s *PetsService) PostPets(ctx context.Context) error {
	return s.client.Do(ctx, "post", "/pets")
}
`
  )
})

