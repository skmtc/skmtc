/**
 * In a run with `onArtifact`, the operations that pass 1 parsed are let go
 * once the file plan is built, and its component schemas as soon as each is
 * parsed. Each is built
 * again from the input document when a generator reads it. These tests run
 * each document with and without `onArtifact` and compare what the two runs
 * give, in OpenAPI 3.0, 3.1 and 3.2.
 *
 * The generators write what they read: each operation's JSON, trail,
 * parameters and path item parameters, and each model's JSON and trail. A
 * rebuilt object that differs from the pass 1 object changes the bytes.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assert, assertEquals, assertNotStrictEquals, assertStrictEquals } from '@std/assert'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

const openapis = ['3.0.3', '3.1.0', '3.2.0']

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

/** What a property that is a `$ref` resolves to: a type, or the error resolving it throws. */
const toResolved = (schema: OasSchema | OasRef<'schema'>): string => {
  try {
    return schema.resolve().type
  } catch (error) {
    if (DanglingRefError.is(error)) {
      return 'DanglingRefError'
    }

    throw error
  }
}

/** A model as text: its trail, its JSON and what each property that is a `$ref` resolves to. */
const describeSchema = (schema: OasSchema | OasRef<'schema'>): string => {
  const properties =
    schema.isRef() || schema.type !== 'object'
      ? []
      : Object.entries(schema.properties ?? {}).flatMap(([name, property]) =>
          property.isRef() ? [`${name}: ${toResolved(property)}`] : []
        )

  return [schema.stackTrail.toString(), JSON.stringify(schema.toJsonSchema({ resolve: false })), ...properties].join(
    '\n'
  )
}

const ModelBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'models',
  toIdentifierName: ({ ref }) => `${ref.refName}Model`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref }) => `@/models/${ref.refName}.txt`,
  toEnrichmentSchema: () => emptyEnrichmentSchema
})

class ModelDump extends ModelBase {
  text: string

  constructor(args: ModelProjectionConstructorArgs<Enrichments>) {
    super(args)

    this.text = describeSchema(args.context.resolveSchemaRefOnce(args.ref))
  }

  override toString(): string {
    return this.text
  }
}

/** The name of each effective parameter, or the `$ref` of one that names nothing. */
const toParameterNames = (operation: OasOperation): string[] =>
  operation.toEffectiveParameters().map(parameter => {
    try {
      return parameter.resolve().name
    } catch (error) {
      if (DanglingRefError.is(error)) {
        return `${parameter.isRef() ? parameter.$ref : parameter.name} (unresolved)`
      }

      throw error
    }
  })

const OperationBase = toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'operations',
  toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '_')}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ operation }) => `@/operations${operation.path}.${operation.method}.txt`,
  toEnrichmentSchema: () => emptyEnrichmentSchema
})

class OperationDump extends OperationBase {
  text: string

  constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
    super(args)

    const { operation, context } = args
    const response = operation.toSuccessResponse()?.resolve().toSchema()
    const pathParameters = (operation.pathItem?.parameters ?? []).map(parameter =>
      parameter.isRef() ? parameter.$ref : `${parameter.name} in ${parameter.location}`
    )

    // The operation inserts the model of its response, so the plan holds the model's file for it.
    const model = response?.isRef() === true ? context.insertModel(ModelDump, response).toName() : 'none'

    this.text = [
      operation.stackTrail.toString(),
      // `toJSON`, not `toJsonSchema`: that keys the parameters, which a loop of `$ref`s cannot.
      JSON.stringify(operation),
      `parameters: ${toParameterNames(operation).join(', ')}`,
      `path item parameters: ${pathParameters.join(', ')}`,
      `model: ${model}`
    ].join('\n')
  }

  override toString(): string {
    return this.text
  }
}

type RunArgs = {
  document: OpenAPIV3.Document
  settings?: ClientSettings
  onArtifact?: (path: string, content: string) => void
  /** Frames of the run's trail. */
  frames?: string[]
  /** Called by both operation generators, with the generator's id. */
  onOperation?: (args: { id: string; operation: OasOperation; context: GenerateContextType }) => void
  onModel?: (args: { ref: RefParts; context: GenerateContextType }) => void
  inspect?: boolean
}

const run = ({ document, settings, onArtifact, frames = ['TEST'], onOperation, onModel, inspect }: RunArgs) => {
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [ModelDump],
      transform: ({ context, ref }) => {
        onModel?.({ ref, context })
        context.insertModel(ModelDump, ref)
      }
    }),
    // @ts-expect-error see above
    operations: toOasOperationEntry({
      id: 'operations',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [OperationDump, ModelDump],
      transform: ({ context, operation }) => {
        onOperation?.({ id: 'operations', operation, context })
        context.insertOperation({ projection: OperationDump, operation })
      }
    }),
    // @ts-expect-error see above
    watch: toOasOperationEntry({
      id: 'watch',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [],
      transform: ({ context, operation }) => {
        onOperation?.({ id: 'watch', operation, context })
      }
    })
  })

  return toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: document },
    settings,
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(frames),
    inspect,
    onArtifact
  })
}

type Issue = { level: string; type: string; location: string; message: string }

const toIssues = (result: ReturnType<typeof run>): Issue[] =>
  result.manifest.parseIssues.map(({ level, type, location, message }) => ({ level, type, location, message }))

/**
 * Runs `document` without `onArtifact` and with it, and checks that the two
 * runs give the same files with the same bytes, and the same issues in the
 * same order. Returns the files.
 */
const assertSameBothWays = (args: Omit<RunArgs, 'onArtifact'>): Record<string, string> => {
  const plain = run(args)
  const given: Record<string, string> = {}
  const released = run({ ...args, onArtifact: (path, content) => (given[path] = content) })

  assertEquals(toIssues(plain).filter(({ type }) => type === 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(toIssues(released), toIssues(plain))

  return given
}

/** A JSON round trip: documents in the wild hold entries the parser's input type does not allow. */
const toDocument = (value: unknown): OpenAPIV3.Document =>
  toDocumentObject(JSON.parse(JSON.stringify(value)), 'test document')

const operationFile = (path: string, method = 'get') => `operations${path}.${method}.generated.txt`
const modelFile = (name: string) => `models/${name}.generated.txt`

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({
  '200': { description: 'ok', content: { 'application/json': { schema } } }
})

// Order -> Customer -> Address, and Customer -> Order back. Tag stands
// alone, and Zed is the last model and nothing reaches it. `/orders` has a
// path-level parameter, and `Priced` merges an `allOf`. `/tags` and
// `Address` each hold a property the parser warns about, once.
const toMainDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Built on read', version: '1.0.0' },
    paths: {
      '/ping': { get: { responses: { '204': { description: 'ok' } } } },
      '/tags': { get: { unexpected: true, responses: json(schemaRef('Tag')) } },
      '/orders': {
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }],
        get: { operationId: 'listOrders', responses: json(schemaRef('Order')) },
        post: {
          operationId: 'createOrder',
          requestBody: { content: { 'application/json': { schema: schemaRef('Order') } } },
          responses: json(schemaRef('Priced'))
        }
      }
    },
    components: {
      schemas: {
        Order: { type: 'object', properties: { customer: schemaRef('Customer') } },
        Customer: { type: 'object', properties: { address: schemaRef('Address'), last: schemaRef('Order') } },
        Address: { type: 'object', unexpected: true, properties: { line: { type: 'string' } } },
        Priced: { allOf: [schemaRef('Order'), { type: 'object', properties: { price: { type: 'number' } } }] },
        Tag: { type: 'string' },
        Zed: { type: 'string' }
      }
    }
  })

/** The parsed document a generator reads. */
const toOasDocument = (context: GenerateContextType): OasDocument => {
  assert(context.document.type === 'oas')

  return context.document.value
}

/** A read of `components.schemas[name]`, as a generator reads it. */
const toComponentSchema = (context: GenerateContextType, name: string) => {
  const components = toOasDocument(context).components
  const refName = components?.toSchemasRefNames().find(each => each === name)

  return refName === undefined ? undefined : components?.schemas?.[refName]
}

for (const openapi of openapis) {
  Deno.test(`${openapi} a run with onArtifact gives the same files, bytes and parse issues as one without`, () => {
    const files = assertSameBothWays({ document: toMainDocument(openapi) })

    assertEquals(Object.keys(files).sort(), [
      modelFile('Address'),
      modelFile('Customer'),
      modelFile('Order'),
      modelFile('Priced'),
      modelFile('Tag'),
      modelFile('Zed'),
      operationFile('/orders'),
      operationFile('/orders', 'post'),
      operationFile('/ping'),
      operationFile('/tags')
    ])
    assert(files[operationFile('/orders')].includes('path item parameters: limit in query'))

    // Pass 1 logged each warning once, and the rebuilds logged none.
    const issues = toIssues(run({ document: toMainDocument(openapi), onArtifact: () => {} }))

    assertEquals(
      issues.map(({ type, location }) => `${type} ${location}`),
      ['UNEXPECTED_PROPERTY TEST:parse:paths:/tags:get:unexpected', 'UNEXPECTED_PROPERTY TEST:parse:components:schemas:Address:unexpected']
    )
  })

  Deno.test(`${openapi} in one step, two operation generators get the same operation object`, () => {
    const seen = new Map<string, Map<string, OasOperation>>()

    run({
      document: toMainDocument(openapi),
      onArtifact: () => {},
      onOperation: ({ id, operation }) => {
        const key = `${operation.method} ${operation.path}`
        const byGenerator = seen.get(key) ?? new Map<string, OasOperation>()

        byGenerator.set(id, operation)
        seen.set(key, byGenerator)
      }
    })

    assertEquals([...seen.keys()].sort(), ['get /orders', 'get /ping', 'get /tags', 'post /orders'])

    seen.forEach(byGenerator => {
      assertStrictEquals(byGenerator.get('operations'), byGenerator.get('watch'))
    })
  })

  Deno.test(`${openapi} a generator that lists the operations in its transform finds the subject's own operation object`, () => {
    const found: string[] = []

    const files = run({
      document: toMainDocument(openapi),
      onArtifact: () => {},
      onOperation: ({ id, operation, context }) => {
        if (id === 'operations') {
          const listed = toOasDocument(context).operations

          assert(listed.includes(operation), `${operation.method} ${operation.path} is in the list`)
          found.push(`${operation.method} ${operation.path}`)
        }
      }
    })

    assertEquals(found.length, 4)
    assertEquals(toIssues(files).filter(({ type }) => type === 'RUN_FAILED'), [])
  })

  // The steps run: /ping, Order, Customer, Address, Priced, Tag, /tags,
  // GET /orders, POST /orders, Zed. After /tags no subject left reaches Tag.
  Deno.test(`${openapi} a schema read after its last subject has run is built again`, () => {
    const toReads = (onArtifact?: () => void, inspect?: boolean) => {
      const reads: Record<string, (OasSchema | OasRef<'schema'> | undefined)[]> = {}
      const read = (step: string, context: GenerateContextType) => {
        reads[step] = [toComponentSchema(context, 'Tag'), toComponentSchema(context, 'Tag')]
      }

      run({
        document: toMainDocument(openapi),
        onArtifact,
        inspect,
        onModel: ({ ref, context }) => {
          if (ref.refName === 'Tag' || ref.refName === 'Zed') {
            read(ref.refName, context)
          }
        },
        onOperation: ({ id, operation, context }) => {
          if (id === 'operations' && operation.path === '/orders') {
            read(operation.method, context)
          }
        }
      })

      return reads
    }

    const reads = toReads(() => {})
    const [first] = reads.Tag
    const later = [reads.get[0], reads.post[0], reads.Zed[0]]

    assert(first !== undefined)

    // One step that reads a schema twice gets one object, whether a subject left reaches it or not.
    Object.values(reads).forEach(([one, two]) => assertStrictEquals(two, one))

    // Each step after the last subject that reaches Tag builds it again.
    assertEquals(new Set([first, ...later]).size, 4)

    later.forEach(schema => {
      assert(schema !== undefined)
      assertNotStrictEquals(schema, first)
      assertEquals(schema.toJsonSchema({ resolve: false }), first.toJsonSchema({ resolve: false }))
      assertEquals(schema.stackTrail.toString(), first.stackTrail.toString())
    })

    // A run without onArtifact keeps the one parsed object, and so does one
    // with onArtifact that inspects its files: it gives no file early.
    assertEquals(new Set(Object.values(toReads()).flat()).size, 1)
    assertEquals(new Set(Object.values(toReads(() => {}, true)).flat()).size, 1)
  })

  Deno.test(`${openapi} an operation is let go after its step: a later listing builds it again`, () => {
    const loaded = new Map<string, OasOperation>()
    const listed = new Map<string, OasOperation>()

    run({
      document: toMainDocument(openapi),
      onArtifact: () => {},
      onOperation: ({ id, operation, context }) => {
        if (id !== 'operations') {
          return
        }

        loaded.set(`${operation.method} ${operation.path}`, operation)

        // The last operation step lists them all.
        if (operation.method === 'post') {
          toOasDocument(context).operations.forEach(each => listed.set(`${each.method} ${each.path}`, each))
        }
      }
    })

    assertStrictEquals(listed.get('post /orders'), loaded.get('post /orders'))

    for (const key of ['get /ping', 'get /tags', 'get /orders']) {
      const before = loaded.get(key)
      const after = listed.get(key)

      assert(before !== undefined && after !== undefined)
      assertNotStrictEquals(after, before)
      assertEquals(JSON.stringify(after), JSON.stringify(before))
      assertEquals(after.stackTrail.toString(), before.stackTrail.toString())
    }
  })
}

// Rule 1, as `run/toArtifacts.pruning.test.ts` pins it: an error in one
// property removes the component, and everything that reaches it.
// X has an error in property `p`. B reaches X directly, A through B, and
// Loop and X reference each other.
const toGet = (operationId: string, schema: unknown) => ({ get: { operationId, responses: json(schema) } })

const toPruningDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 't', version: '0' },
    paths: {
      '/direct': toGet('direct', schemaRef('X')),
      '/chain': toGet('chain', schemaRef('A')),
      '/loop': toGet('loop', schemaRef('Loop')),
      '/unrelated': toGet('unrelated', schemaRef('Unrelated'))
    },
    components: {
      schemas: {
        X: {
          type: 'object',
          properties: { p: { oneOf: [] }, q: { type: 'string' }, loop: schemaRef('Loop') }
        },
        B: { type: 'object', properties: { x: schemaRef('X') } },
        A: { type: 'object', properties: { b: schemaRef('B') } },
        Loop: { type: 'object', properties: { x: schemaRef('X') } },
        Unrelated: { type: 'object', properties: { name: { type: 'string' } } }
      }
    }
  })

// Rule 6, as `run/toArtifacts.pruning.test.ts` pins it: a path-level
// parameter applies to every operation on its path, except one that
// declares its own parameter with the same `name` and `in`.
const toPathParameterDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 't', version: '0' },
    paths: {
      '/shared': {
        parameters: [{ $ref: '#/components/parameters/Filter' }],
        get: { operationId: 'listShared', responses: { '204': { description: 'ok' } } },
        post: { operationId: 'createShared', responses: { '204': { description: 'ok' } } },
        put: {
          operationId: 'replaceShared',
          parameters: [{ name: 'filter', in: 'query', schema: { type: 'string' } }],
          responses: { '204': { description: 'ok' } }
        }
      },
      '/other': { get: { operationId: 'listOther', responses: { '204': { description: 'ok' } } } }
    },
    components: {
      parameters: {
        Filter: {
          name: 'filter',
          in: 'query',
          schema: { type: 'object', properties: { p: { oneOf: [] } } }
        }
      }
    }
  })

// Rule 2, as `context/ParseContext.errorHandling.test.ts` pins it: three
// paths use User, which here fails to parse.
const toConsumersDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Test', version: '1.0.0' },
    paths: {
      '/users': { get: { responses: json(schemaRef('User')) } },
      '/admin': { get: { responses: json(schemaRef('User')) } },
      '/profile': { get: { responses: json(schemaRef('User')) } },
      '/health': { get: { responses: { '204': { description: 'ok' } } } }
    },
    components: {
      schemas: {
        User: { type: 'object', properties: { id: { type: 'string' }, broken: { oneOf: [] } } }
      }
    }
  })

// Rules 3 and 4, as `parse/danglingRefSystem.test.ts` pins them.
const missing = { $ref: '#/components/schemas/Missing' }
const circle = { type: 'object', properties: { kind: { type: 'string', enum: ['circle'] } }, required: ['kind'] }
const square = { type: 'object', properties: { kind: { type: 'string', enum: ['square'] } }, required: ['kind'] }

const toDanglingDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Dangling', version: '1' },
    paths: {
      '/pets': {
        get: {
          parameters: [{ $ref: '#/components/parameters/Missing' }],
          responses: json(schemaRef('Pet'))
        }
      },
      '/pet': { get: { responses: json(schemaRef('Pet')) } }
    },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { id: { type: 'string', example: 'p1' } } },
        Owner: { type: 'object', properties: { pet: schemaRef('Pet'), ghost: missing } },
        UsesOwner: { type: 'object', properties: { owner: schemaRef('Owner') } },
        Circle: circle,
        Square: square,
        Shape: { oneOf: [schemaRef('Circle'), missing], discriminator: { propertyName: 'kind' } },
        KnownShape: { oneOf: [schemaRef('Circle'), schemaRef('Square')], discriminator: { propertyName: 'kind' } },
        TypedShape: { allOf: [schemaRef('Shape')], type: 'object' },
        Broken: { not: { type: 'string' } },
        UsesBroken: { type: 'object', properties: { broken: schemaRef('Broken') } }
      }
    }
  })

const pet = schemaRef('Pet')
const petSchema = { type: 'object', properties: { id: { type: 'string' } } }

const toWrongBucketDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Dangling', version: '1' },
    paths: {
      '/a': { post: { requestBody: pet, responses: json(pet) } },
      '/b': { get: { responses: json(pet) } }
    },
    components: { schemas: { Pet: petSchema, Owner: { type: 'object', properties: { pet } } } }
  })

// Rule 5, as `run/toArtifacts.ref-loops.test.ts` pins a loop of `$ref`s,
// and `parse/danglingRefSystem.test.ts` an `allOf` member that names nothing.
const toLoopDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 'Loop', version: '1' },
    paths: {
      '/a': { get: { parameters: [{ $ref: '#/components/parameters/P1' }], responses: { '200': { description: 'ok' } } } },
      '/b': { get: { responses: { '200': { description: 'ok' } } } },
      '/g': { get: { responses: json(schemaRef('G')) } }
    },
    components: {
      parameters: {
        P1: { $ref: '#/components/parameters/P2' },
        P2: { $ref: '#/components/parameters/P1' }
      },
      schemas: {
        G: { allOf: [missing, { type: 'object', properties: { id: { type: 'string' } } }] }
      }
    }
  })

// Rule 7, as `parse/securityRequirements.test.ts` pins it. `apiKey` parses;
// `broken` fails (an apiKey scheme needs `name` and `in`).
const securitySchemes = {
  apiKey: { type: 'apiKey', name: 'X-Key', in: 'header' },
  broken: { type: 'apiKey' }
}

type SecurityFixture = {
  root?: unknown
  operations: Record<string, unknown>
  schemes?: Record<string, unknown>
}

const toSecurityDocument = (openapi: string, { root, operations, schemes = securitySchemes }: SecurityFixture) =>
  toDocument({
    openapi,
    info: { title: 't', version: '0' },
    paths: Object.fromEntries(
      Object.entries(operations).map(([name, security]) => [
        `/${name}`,
        { get: { operationId: name, security, responses: { '204': { description: 'ok' } } } }
      ])
    ),
    components: { securitySchemes: schemes },
    security: root
  })

const securityFixtures: { label: string; fixture: SecurityFixture; kept: string[] }[] = [
  {
    label: 'a broken scheme',
    fixture: { operations: { a: [{ broken: [] }], b: [{ apiKey: [] }], c: undefined } },
    kept: ['/b', '/c']
  },
  {
    label: 'a root requirement on a broken scheme',
    fixture: { root: [{ broken: [] }], operations: { inherits: undefined, own: [{ apiKey: [] }] } },
    kept: ['/own']
  },
  {
    label: 'an empty requirement {}',
    fixture: { operations: { open: [{}], keyed: [{ apiKey: [] }] } },
    kept: ['/keyed', '/open']
  },
  {
    label: 'a mutualTLS scheme',
    fixture: {
      operations: { mtls: [{ mtls: [] }], either: [{ mtls: [] }, { apiKey: [] }] },
      schemes: { mtls: { type: 'mutualTLS' }, apiKey: securitySchemes.apiKey }
    },
    kept: ['/either', '/mtls']
  }
]

// Rule 8, as `parse/componentEntries.test.ts` pins it: a broken request body
// and a broken header are dropped, and the schema of the same name stays.
const toBucketDocument = (openapi: string) =>
  toDocument({
    openapi,
    info: { title: 't', version: '0' },
    paths: {
      '/pets': { get: { operationId: 'listPets', responses: { '200': { description: 'ok' } } } },
      '/body': {
        post: {
          operationId: 'withBody',
          requestBody: { $ref: '#/components/requestBodies/Bad' },
          responses: { '204': { description: 'ok' } }
        }
      },
      '/schema': toGet('withSchema', schemaRef('Bad'))
    },
    components: {
      schemas: { Bad: { type: 'object', properties: { name: { type: 'string' } } } },
      requestBodies: {
        Bad: { content: { 'application/json': { schema: { oneOf: [] } } } },
        Good: { content: { 'application/json': { schema: { type: 'object' } } } }
      },
      headers: { Bad: { schema: { anyOf: [] } }, Good: { schema: { type: 'string' } } }
    }
  })

/** The paths of the operations a run wrote a file for. */
const toOperationPaths = (files: Record<string, string>): string[] =>
  Object.keys(files)
    .filter(path => path.startsWith('operations/'))
    .map(path => path.slice('operations'.length).replace(/\.[a-z]+\.generated\.txt$/, ''))
    .sort()

for (const openapi of openapis) {
  Deno.test(`${openapi} rule 1: an error in a component removes the whole component, with and without onArtifact`, () => {
    const files = assertSameBothWays({ document: toPruningDocument(openapi) })

    assertEquals(toOperationPaths(files), ['/unrelated'])
    assertEquals(Object.keys(files).filter(path => path.startsWith('models/')), [modelFile('Unrelated')])
  })

  Deno.test(`${openapi} rule 2: what reaches a removed component goes too, with and without onArtifact`, () => {
    const document = toConsumersDocument(openapi)
    const files = assertSameBothWays({ document })
    const issues = toIssues(run({ document, onArtifact: () => {} }))

    assertEquals(toOperationPaths(files), ['/health'])
    assertEquals(issues[0].type, 'INVALID_SCHEMA')
    assertEquals(issues.filter(({ type }) => type === 'INVALID_DEPENDENCY_REF').length, 3)
  })

  Deno.test(`${openapi} rule 3: a listed dangling ref stays, and resolving it in generation throws DanglingRefError, with and without onArtifact`, () => {
    const files = assertSameBothWays({ document: toDanglingDocument(openapi), settings: { parse: { danglingRefs: ['schema'] } } })

    assert(files[modelFile('Owner')].includes('ghost: DanglingRefError'))
    assert(files[modelFile('Owner')].includes('pet: object'))
    assertEquals(toOperationPaths(files), ['/pet'])
  })

  Deno.test(`${openapi} rule 3: by default what holds a dangling ref goes, with and without onArtifact`, () => {
    const files = assertSameBothWays({ document: toDanglingDocument(openapi) })

    assertEquals(files[modelFile('Owner')], undefined)
    assertEquals(files[modelFile('UsesOwner')], undefined)
    assert(files[modelFile('KnownShape')] !== undefined)
  })

  Deno.test(`${openapi} rule 4: REF_TYPE_MISMATCH removes what holds the ref, with and without onArtifact`, () => {
    const files = assertSameBothWays({ document: toWrongBucketDocument(openapi) })

    assertEquals(toOperationPaths(files), ['/b'])
    assert(files[modelFile('Owner')] !== undefined && files[modelFile('Pet')] !== undefined)
  })

  for (const settings of [undefined, { parse: { danglingRefs: ['parameter' as const, 'allOfMember' as const] } }]) {
    Deno.test(`${openapi} rule 5: a loop of $refs and an allOf member that names nothing (${settings === undefined ? 'default' : 'listed'}), with and without onArtifact`, () => {
      const files = assertSameBothWays({ document: toLoopDocument(openapi), settings })

      if (settings === undefined) {
        assertEquals(toOperationPaths(files), ['/b'])
      } else {
        assertEquals(toOperationPaths(files), ['/a', '/b', '/g'])
        assert(files[operationFile('/a')].includes('parameters: #/components/parameters/P1 (unresolved)'))
        assert(files[modelFile('G')].includes('"id"'))
      }
    })
  }

  Deno.test(`${openapi} rule 6: a broken path-level parameter removes the operations it applies to, and the rebuilt path item has no such parameter`, () => {
    const files = assertSameBothWays({ document: toPathParameterDocument(openapi) })

    assertEquals(Object.keys(files).sort(), [operationFile('/other'), operationFile('/shared', 'put')])
    assert(files[operationFile('/shared', 'put')].includes('path item parameters: \n'))
    assert(files[operationFile('/shared', 'put')].includes('parameters: filter\n'))
  })

  for (const { label, fixture, kept } of securityFixtures) {
    Deno.test(`${openapi} rule 7: security, ${label}, with and without onArtifact`, () => {
      const files = assertSameBothWays({ document: toSecurityDocument(openapi, fixture) })

      assertEquals(toOperationPaths(files), kept)
    })
  }

  Deno.test(`${openapi} rule 8: buckets are separate, with and without onArtifact`, () => {
    const files = assertSameBothWays({ document: toBucketDocument(openapi) })

    assertEquals(toOperationPaths(files), ['/pets', '/schema'])
    assert(files[modelFile('Bad')] !== undefined)
  })

  Deno.test(`${openapi} rule 9: the same locations with an empty trail and with a trail prefix, with and without onArtifact`, () => {
    for (const document of [toPruningDocument(openapi), toPathParameterDocument(openapi), toMainDocument(openapi)]) {
      const empty = assertSameBothWays({ document, frames: [] })
      const prefixed = assertSameBothWays({ document, frames: ['t', 's'] })

      // The trails the files hold start with the run's frames, and are the same after them.
      assertEquals(
        Object.fromEntries(Object.entries(prefixed).map(([path, content]) => [path, content.replaceAll('t:s:parse:', 'parse:')])),
        empty
      )
    }
  })
}
