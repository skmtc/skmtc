/**
 * Pass 1 keeps one ref for each `refType` and `$ref`, and the places that
 * write it. These tests write each `$ref` that fails at more than one place
 * and check the issues the ref checks log, in their order, and what they
 * remove, with and without a planned parse, in OpenAPI 3.0, 3.1 and 3.2.
 */
import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { markPlannedParse } from '@/oas/document/documentSource.ts'
import { assertSameBothWays, toDocument } from '@/test/dumpRun.ts'
import { forceGc, nextJob } from '@/test/forceGc.ts'
import type { OasDocument } from '@/oas/document/Document.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasRefData } from '@/oas/ref/ref-types.ts'
import type { SystemSettings } from '@/types/Settings.ts'

const openapis = ['3.0.3', '3.1.0', '3.2.0']

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({
  '200': { description: 'ok', content: { 'application/json': { schema } } }
})

type Fields = { paths?: Record<string, unknown>; components?: Record<string, unknown> }

const toFull = (openapi: string, fields: Fields) =>
  toDocument({ openapi, info: { title: 'Ref places', version: '1' }, paths: {}, ...fields })

/** The keys of each component the parse kept, read through the bucket getters. */
const toKeptComponents = (document: OasDocument): string[] => {
  const components = document.components
  const buckets = {
    schemas: components?.schemas,
    parameters: components?.parameters,
    responses: components?.responses,
    requestBodies: components?.requestBodies
  }

  return Object.entries(buckets).flatMap(([bucket, items]) => Object.keys(items ?? {}).map(name => `${bucket}/${name}`))
}

type ParseArgs = { openapi: string; fields: Fields; system?: SystemSettings; planned: boolean }

/** Parses the document, and gives the issues as `level type location`, the operations and the components kept. */
const parse = ({ openapi, fields, system, planned }: ParseArgs) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toFull(openapi, fields) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true,
    system
  })

  if (planned) {
    markPlannedParse(context)
  }

  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  return {
    issues: context.issues.map(({ level, type, location }) => `${level} ${type} ${location}`),
    messages: context.issues.map(({ message }) => message),
    operations: parsed.value.operations.map(({ path, method }) => `${method} ${path}`),
    components: toKeptComponents(parsed.value)
  }
}

/** Parses the document with and without a planned parse, checks the two are the same, and gives the one result. */
const parseBothWays = (args: Omit<ParseArgs, 'planned'>) => {
  const plain = parse({ ...args, planned: false })

  assertEquals(parse({ ...args, planned: true }), plain)

  return plain
}

// `Ghost` names nothing. It is written in two operations, twice in one
// component and in a ref target (`/target` refers to `/one`'s schema).
const dangling: Fields = {
  paths: {
    '/one': { get: { responses: json(schemaRef('Ghost')) } },
    '/two': { get: { responses: json(schemaRef('Ghost')) } },
    '/target': { get: { responses: json({ $ref: '#/paths/~1one/get/responses/200/content/application~1json/schema' }) } },
    '/fine': { get: { responses: json(schemaRef('Pet')) } }
  },
  components: {
    schemas: {
      Pet: { type: 'object', properties: { name: { type: 'string' } } },
      Owner: { type: 'object', properties: { first: schemaRef('Ghost'), second: schemaRef('Ghost') } },
      UsesOwner: { type: 'object', properties: { owner: schemaRef('Owner') } }
    }
  }
}

// A request body and a response are written as `$ref`s to a schema, each at two operations.
const mismatch: Fields = {
  paths: {
    '/one': { post: { requestBody: schemaRef('Pet'), responses: { '200': schemaRef('Pet') } } },
    '/two': { post: { requestBody: schemaRef('Pet'), responses: { '200': schemaRef('Pet') } } },
    '/fine': { get: { responses: json(schemaRef('Pet')) } }
  },
  components: {
    schemas: { Pet: { type: 'object', properties: { name: { type: 'string' } } } },
    requestBodies: { Body: schemaRef('Pet') }
  }
}

// `Self` is an `allOf` of itself. It is written in two operations and in a component.
const allOfLoop: Fields = {
  paths: {
    '/one': { get: { responses: json(schemaRef('Self')) } },
    '/two': { get: { responses: json(schemaRef('Self')) } },
    '/fine': { get: { responses: json(schemaRef('Pet')) } }
  },
  components: {
    schemas: {
      Pet: { type: 'object', properties: { name: { type: 'string' } } },
      Self: { allOf: [schemaRef('Self')] },
      UsesSelf: { type: 'object', properties: { first: schemaRef('Self'), second: schemaRef('Self') } }
    }
  }
}

// The ticket's document (skmtc/skmtc#540): two path parameters that are
// `$ref`s to each other, a response schema that a pointer elsewhere refers
// to, an `allOf` of itself and two schemas that are `$ref`s to each other.
// Each parameter's `$ref` is written twice at one place: by the document's
// walk, and by the parse of the other parameter's ref target.
const twoParameters: Fields = {
  paths: {
    '/a': { get: { parameters: [{ $ref: '#/paths/~1b/get/parameters/0' }], responses: { '200': { description: 'ok' } } } },
    '/b': { get: { parameters: [{ $ref: '#/paths/~1a/get/parameters/0' }], responses: { '200': { description: 'ok' } } } },
    '/c': { get: { responses: json(schemaRef('Self')) } },
    '/d': { get: { responses: json({ $ref: '#/paths/~1c/get/responses/200/content/application~1json/schema' }) } }
  },
  components: {
    schemas: {
      Self: { allOf: [schemaRef('Self')] },
      A: schemaRef('B'),
      B: schemaRef('A'),
      UsesA: { type: 'object', properties: { a: schemaRef('A') } }
    }
  }
}

for (const openapi of openapis) {
  Deno.test(`${openapi} a $ref that names nothing at many places: an error at each, and what holds each goes`, () => {
    const result = parseBothWays({ openapi, fields: dangling })

    assertEquals(result.issues, EXPECTED.danglingError.issues)
    assertEquals(result.operations, EXPECTED.danglingError.operations)
    assertEquals(result.components, EXPECTED.danglingError.components)
    assertSameBothWays({ document: toFull(openapi, dangling) })
  })

  Deno.test(`${openapi} parse.danglingRefs ['schema']: a $ref that names nothing at many places: a warning at each, and it stays`, () => {
    const result = parseBothWays({ openapi, fields: dangling, system: { danglingRefs: ['schema'] } })

    assertEquals(result.issues, EXPECTED.danglingWarning.issues)
    assertEquals(result.operations, EXPECTED.danglingWarning.operations)
    // No full run: the test generators throw on a kept ref that names nothing.
    assertEquals(result.components, EXPECTED.danglingWarning.components)
  })

  Deno.test(`${openapi} a $ref to the wrong kind at many places: REF_TYPE_MISMATCH at each, and what holds each goes`, () => {
    const result = parseBothWays({ openapi, fields: mismatch })

    assertEquals(result.issues, EXPECTED.mismatch.issues)
    assertEquals(result.operations, EXPECTED.mismatch.operations)
    assertEquals(result.components, EXPECTED.mismatch.components)
    assertSameBothWays({ document: toFull(openapi, mismatch) })
  })

  Deno.test(`${openapi} a loop through allOf, written at many places`, () => {
    const result = parseBothWays({ openapi, fields: allOfLoop })

    assertEquals(result.issues, EXPECTED.allOfLoop.issues)
    assertEquals(result.operations, EXPECTED.allOfLoop.operations)
    assertEquals(result.components, EXPECTED.allOfLoop.components)
    assertSameBothWays({ document: toFull(openapi, allOfLoop) })
  })

  Deno.test(`${openapi} two path parameters that are $refs to each other: a loop is found by its own refs, not by their places`, () => {
    const result = parseBothWays({ openapi, fields: twoParameters })

    assertEquals(result.issues, EXPECTED.twoParameters.issues)
    assertEquals(result.messages, EXPECTED.twoParameters.messages)
    assertEquals(result.operations, [])
    assertEquals(result.components, [])
  })

  Deno.test(`${openapi} pass 1 holds one ref for a $ref written at many places`, async () => {
    // Three operations write the same `$ref`. A planned parse keeps no
    // operation's body, so only the parse context can hold their refs.
    const fields = {
      paths: Object.fromEntries(['/one', '/two', '/three'].map(path => [path, { get: { responses: json(schemaRef('Pet')) } }])),
      components: { schemas: { Pet: { type: 'string' } } }
    }
    const context = new ParseContext({
      input: { type: 'oas', value: toFull(openapi, fields) },
      logger: new log.Logger('test', 'ERROR'),
      silent: true
    })
    const registerOasRef = context.registerOasRef.bind(context)
    const watched: WeakRef<object>[] = []

    markPlannedParse(context)

    // A plain patch, not `stub`: a stub keeps the arguments of each call, so it would hold the refs.
    context.registerOasRef = <T extends OasRefData['refType']>(consumer: StackTrail, ref: OasRef<T>) => {
      if (ref.$ref === '#/components/schemas/Pet') {
        watched.push(new WeakRef(ref))
      }

      registerOasRef(consumer, ref)
    }

    context.parse(new StackTrail(['TEST']))

    await nextJob()
    forceGc()

    assertEquals(watched.length, 3)
    assertEquals(watched.filter(weak => weak.deref() !== undefined).length, 1)
    // The reach still has every place.
    assertEquals(context.toReach().namedByOperation({ path: '/three', method: 'get' }), ['Pet'])
  })

  Deno.test(`${openapi} the reach has the places of each $ref in the order the parse read them`, () => {
    // `/first` writes `A` before `/second` writes `B`, and `/second` writes `B` before `A`.
    // `/second` writes them in two responses: the parser extracts an inline object that holds them.
    const fields = {
      paths: {
        '/first': { get: { responses: json(schemaRef('A')) } },
        '/second': { get: { responses: { '200': json(schemaRef('B'))['200'], '404': json(schemaRef('A'))['200'] } } }
      },
      components: { schemas: { A: { type: 'string' }, B: { type: 'string' } } }
    }
    const context = new ParseContext({
      input: { type: 'oas', value: toFull(openapi, fields) },
      logger: new log.Logger('test', 'ERROR'),
      silent: true
    })

    context.parse(new StackTrail(['TEST']))

    assertEquals(context.toReach().namedByOperation({ path: '/second', method: 'get' }), ['B', 'A'])
  })
}

// The issues, in order, and what each document keeps.
const EXPECTED = {
  danglingError: {
    // The ref target's copy of `/one`'s schema logs the same issue, so it is dropped.
    issues: [
      'error DANGLING_REF TEST:paths:/one:get:responses:200:content:application/json:schema',
      'error DANGLING_REF TEST:paths:/two:get:responses:200:content:application/json:schema',
      'error DANGLING_REF TEST:components:schemas:Owner:properties:first',
      'error DANGLING_REF TEST:components:schemas:Owner:properties:second',
      'error INVALID_DEPENDENCY_REF TEST:components:schemas:UsesOwner:properties:owner',
      'error INVALID_DEPENDENCY_REF TEST:paths:/target:get:responses:200:content:application/json:schema'
    ],
    operations: ['get /fine'],
    components: ['schemas/Pet']
  },
  danglingWarning: {
    issues: [
      'warning DANGLING_REF TEST:paths:/one:get:responses:200:content:application/json:schema',
      'warning DANGLING_REF TEST:paths:/two:get:responses:200:content:application/json:schema',
      'warning DANGLING_REF TEST:components:schemas:Owner:properties:first',
      'warning DANGLING_REF TEST:components:schemas:Owner:properties:second'
    ],
    operations: ['get /one', 'get /two', 'get /target', 'get /fine'],
    components: ['schemas/Pet', 'schemas/Owner', 'schemas/UsesOwner']
  },
  mismatch: {
    issues: [
      'error REF_TYPE_MISMATCH TEST:paths:/one:post:requestBody',
      'error REF_TYPE_MISMATCH TEST:paths:/one:post:responses:200',
      'error REF_TYPE_MISMATCH TEST:paths:/two:post:requestBody',
      'error REF_TYPE_MISMATCH TEST:paths:/two:post:responses:200',
      'error REF_TYPE_MISMATCH TEST:components:requestBodies:Body'
    ],
    operations: ['get /fine'],
    components: ['schemas/Pet']
  },
  allOfLoop: {
    // The loop is `Self`'s own member. The places that refer to `Self` go with it.
    issues: [
      'error DANGLING_REF TEST:components:schemas:Self:allOf',
      'error INVALID_DEPENDENCY_REF TEST:paths:/one:get:responses:200:content:application/json:schema',
      'error INVALID_DEPENDENCY_REF TEST:paths:/two:get:responses:200:content:application/json:schema',
      'error INVALID_DEPENDENCY_REF TEST:components:schemas:UsesSelf:properties:first'
    ],
    operations: ['get /fine'],
    components: ['schemas/Pet']
  },
  twoParameters: {
    // A loop of the parameters is logged once, at the ref target's ref at
    // `/b`. Matching by place logs it at `/a` and `/b` from the walk's refs.
    issues: [
      'error DANGLING_REF TEST:components:schemas:Self:allOf',
      'error DANGLING_REF TEST:components:schemas:A',
      'error DANGLING_REF TEST:paths:/b:get:parameters:0',
      'error INVALID_DEPENDENCY_REF TEST:paths:/c:get:responses:200:content:application/json:schema',
      'error INVALID_DEPENDENCY_REF TEST:components:schemas:B',
      'error INVALID_DEPENDENCY_REF TEST:components:schemas:UsesA:properties:a',
      'error INVALID_DEPENDENCY_REF TEST:paths:/a:get:parameters:0',
      'error INVALID_DEPENDENCY_REF TEST:paths:/d:get:responses:200:content:application/json:schema',
      'error INVALID_DEPENDENCY_REF TEST:paths:/b:get:parameters:0'
    ],
    messages: [
      `Ref "#/components/schemas/Self" leads into a loop of $refs (#/components/schemas/Self → #/components/schemas/Self) and never reaches a component, so what holds it is removed. To keep it, list 'schema' in parse.danglingRefs.`,
      `Ref "#/components/schemas/B" leads into a loop of $refs (#/components/schemas/B → #/components/schemas/A → #/components/schemas/B) and never reaches a component, so what holds it is removed. To keep it, list 'schema' in parse.danglingRefs.`,
      `Ref "#/paths/~1a/get/parameters/0" leads into a loop of $refs (#/paths/~1a/get/parameters/0 → #/paths/~1b/get/parameters/0 → #/paths/~1a/get/parameters/0) and never reaches a component, so what holds it is removed. To keep it, list 'parameter' in parse.danglingRefs.`,
      `Depends on '#/components/schemas/Self', removed because of the error at 'TEST:components:schemas:Self:allOf': Ref "#/components/schemas/Self" leads into a loop of $refs (#/components/schemas/Self → #/components/schemas/Self) and never reaches a component`,
      `Depends on '#/components/schemas/A', removed because of the error at 'TEST:components:schemas:A': Ref "#/components/schemas/B" leads into a loop of $refs (#/components/schemas/B → #/components/schemas/A → #/components/schemas/B) and never reaches a component`,
      `Depends on '#/components/schemas/A', removed because of the error at 'TEST:components:schemas:A': Ref "#/components/schemas/B" leads into a loop of $refs (#/components/schemas/B → #/components/schemas/A → #/components/schemas/B) and never reaches a component`,
      `Depends on '#/paths/~1b/get/parameters/0', removed because of the error at 'TEST:paths:/b:get:parameters:0': Ref "#/paths/~1a/get/parameters/0" leads into a loop of $refs (#/paths/~1a/get/parameters/0 → #/paths/~1b/get/parameters/0 → #/paths/~1a/get/parameters/0) and never reaches a component`,
      `Depends on '#/paths/~1c/get/responses/200/content/application~1json/schema', removed because of the error at 'TEST:components:schemas:Self:allOf': Ref "#/components/schemas/Self" leads into a loop of $refs (#/components/schemas/Self → #/components/schemas/Self) and never reaches a component`,
      `Depends on '#/paths/~1a/get/parameters/0', removed because of the error at 'TEST:paths:/b:get:parameters:0': Ref "#/paths/~1a/get/parameters/0" leads into a loop of $refs (#/paths/~1a/get/parameters/0 → #/paths/~1b/get/parameters/0 → #/paths/~1a/get/parameters/0) and never reaches a component`
    ]
  }
}
