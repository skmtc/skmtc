/**
 * The documents of `run/toArtifacts.builtOnRead.test.ts` and
 * `run/toArtifacts.onArtifact.test.ts`, for a test that runs each of them
 * another way. Those two files say what each document is for.
 */
import type { OpenAPIV3 } from 'openapi-types'
import type { ClientSettings } from '@/types/Settings.ts'
import { toDocument } from '@/test/dumpRun.ts'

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

const securityFixtures: { label: string; fixture: SecurityFixture }[] = [
  {
    label: 'a broken scheme',
    fixture: { operations: { a: [{ broken: [] }], b: [{ apiKey: [] }], c: undefined } }
  },
  {
    label: 'a root requirement on a broken scheme',
    fixture: { root: [{ broken: [] }], operations: { inherits: undefined, own: [{ apiKey: [] }] } }
  },
  {
    label: 'an empty requirement {}',
    fixture: { operations: { open: [{}], keyed: [{ apiKey: [] }] } }
  },
  {
    label: 'a mutualTLS scheme',
    fixture: {
      operations: { mtls: [{ mtls: [] }], either: [{ mtls: [] }, { apiKey: [] }] },
      schemes: { mtls: { type: 'mutualTLS' }, apiKey: securitySchemes.apiKey }
    }
  }
]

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

// The models of `toArtifacts.onArtifact.test.ts`: a cycle, a model that stands alone, and a last one that names nothing.
const releaseSchemas = {
  Order: { type: 'object', properties: { customer: schemaRef('Customer') } },
  Customer: { type: 'object', properties: { address: schemaRef('Address'), last: schemaRef('Order') } },
  Address: { type: 'object' },
  Tag: { type: 'string' },
  Zed: { type: 'string' }
}

const inline = (properties: Record<string, unknown>) => ({ type: 'object', properties })

type DocumentParts = {
  paths: Record<string, unknown>
  components?: Record<string, unknown>
  webhooks?: Record<string, unknown>
}

const toRelease = (openapi: string, parts: DocumentParts) =>
  toDocument({ openapi, info: { title: 'Release', version: '1.0.0' }, ...parts })

const done = { '204': { description: 'ok' } }

export type ReleaseDocument = {
  label: string
  document: OpenAPIV3.Document
  settings?: ClientSettings
}

/** Each document, in the OpenAPI version `openapi`. */
export const toReleaseDocuments = (openapi: string): ReleaseDocument[] => [
  { label: 'the main document', document: toMainDocument(openapi) },
  { label: 'an error in a component', document: toPruningDocument(openapi) },
  { label: 'a path-level parameter', document: toPathParameterDocument(openapi) },
  { label: 'what reaches a removed component', document: toConsumersDocument(openapi) },
  { label: 'a dangling ref', document: toDanglingDocument(openapi) },
  {
    label: 'a listed dangling ref',
    document: toDanglingDocument(openapi),
    settings: { parse: { danglingRefs: ['schema'] } }
  },
  { label: 'a ref to the wrong kind of component', document: toWrongBucketDocument(openapi) },
  { label: 'a loop of $refs', document: toLoopDocument(openapi) },
  {
    label: 'a listed loop of $refs',
    document: toLoopDocument(openapi),
    settings: { parse: { danglingRefs: ['parameter', 'allOfMember'] } }
  },
  ...securityFixtures.map(({ label, fixture }) => ({
    label: `security, ${label}`,
    document: toSecurityDocument(openapi, fixture)
  })),
  { label: 'components of one name', document: toBucketDocument(openapi) },
  {
    label: 'a cycle and a late model',
    document: toRelease(openapi, {
      paths: {
        '/ping': { get: { responses: done } },
        '/tags': { get: { responses: json(schemaRef('Tag')) } },
        '/orders': { get: { responses: json(schemaRef('Order')) } }
      },
      components: { schemas: releaseSchemas }
    })
  },
  {
    label: 'an operation for the second model of a cycle',
    document: toRelease(openapi, {
      paths: { '/customers': { get: { responses: json(schemaRef('Customer')) } } },
      components: { schemas: releaseSchemas }
    })
  },
  {
    label: 'a webhook',
    document: toRelease(openapi, {
      paths: { '/ping': { get: { responses: done } } },
      webhooks: { pinged: { post: { responses: done } } }
    })
  },
  {
    label: 'a schema that the parser extracted',
    document: toRelease(openapi, {
      paths: {},
      components: {
        schemas: { Address: inline({ city: { type: 'string' } }) },
        responses: { R: json(inline({ address: schemaRef('Address') }))['200'] }
      }
    })
  },
  {
    label: 'an operation that the parser removes',
    document: toRelease(openapi, {
      paths: {
        '/users': { get: { responses: json(inline({ result: schemaRef('Strict') })) } },
        '/ping': { get: { responses: json(inline({ pong: { type: 'string' } })) } }
      },
      components: { schemas: { Strict: { type: 'object', not: { type: 'string' } } } }
    })
  },
  {
    label: 'a removed component with a `/` in its name',
    document: toRelease(openapi, {
      paths: {},
      components: {
        schemas: {
          'shared/Holder': inline({ inner: inline({ bad: schemaRef('Missing') }) }),
          Fine: inline({ a: { type: 'string' } })
        }
      }
    })
  }
]
