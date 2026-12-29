import { toJsonSchema } from '@/test/toJsonSchema.ts'
/**
 * In a run with `onArtifact`, pass 1 lets each parsed component schema go as
 * soon as it is parsed, and keeps a mark in its place. A component schema
 * that is a `$ref` stays an `OasRef`. These tests check the entries pass 1
 * leaves, that no generator gets the mark, and that each rule pass 1
 * decides on components gives the same files and issues with and without
 * `onArtifact`, in OpenAPI 3.0, 3.1 and 3.2.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assert, assertEquals, assertNotStrictEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { markPlannedParse } from '@/oas/document/documentSource.ts'
import { parsedSchemaMark } from '@/parse/toComponentSchemas.ts'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ModelProjectionConstructorArgs } from '@/dsl/model/types.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'

const openapis = ['3.0.3', '3.1.0', '3.2.0']

/** A JSON round trip: documents in the wild hold entries the parser's input type does not allow. */
const toDocument = (openapi: string, fields: Record<string, unknown>): OpenAPIV3.Document =>
  toDocumentObject(
    JSON.parse(JSON.stringify({ openapi, info: { title: 'Let go', version: '1' }, paths: {}, ...fields })),
    'test document'
  )

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({
  '200': { description: 'ok', content: { 'application/json': { schema } } }
})
const toGet = (schema: unknown) => ({ get: { responses: json(schema) } })

// --- The entries pass 1 leaves ---------------------------------------------

/** Parses `document` as pass 1 of a run with `onArtifact` (`planned`) or of any other run. */
const toParsedSchemas = (document: OpenAPIV3.Document, planned: boolean) => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  if (planned) {
    markPlannedParse(context)
  }

  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  const components = parsed.value.components

  return Object.fromEntries(
    (components?.toSchemasRefNames() ?? []).flatMap(name => {
      const schema = components?.schemas?.[name]

      return schema === undefined ? [] : [[name, schema]]
    })
  )
}

const toEntriesDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: { '/pet': toGet(schemaRef('Pet')) },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { owner: schemaRef('Owner') } },
        Owner: { type: 'object', properties: { name: { type: 'string' } } },
        Name: { type: 'string' },
        Alias: schemaRef('Pet'),
        Nullable: { allOf: [schemaRef('Owner')], nullable: true }
      }
    }
  })

for (const openapi of openapis) {
  Deno.test(`${openapi} in a planned run, after pass 1, every component schema that is not a $ref is the mark`, () => {
    const schemas = toParsedSchemas(toEntriesDocument(openapi), true)

    assertEquals(Object.keys(schemas), ['Pet', 'Owner', 'Name', 'Alias', 'Nullable'])
    assertStrictEquals(schemas.Pet, parsedSchemaMark)
    assertStrictEquals(schemas.Owner, parsedSchemaMark)
    assertStrictEquals(schemas.Name, parsedSchemaMark)
  })

  Deno.test(`${openapi} in a planned run, a component schema that is a $ref stays an OasRef`, () => {
    const schemas = toParsedSchemas(toEntriesDocument(openapi), true)

    for (const name of ['Alias', 'Nullable']) {
      const schema = schemas[name]

      assert(schema.isRef(), name)
      assertNotStrictEquals<unknown>(schema, parsedSchemaMark)
    }
    assert(schemas.Alias.isRef() && schemas.Alias.$ref === '#/components/schemas/Pet')
  })

  Deno.test(`${openapi} without a planned run, the entries are the parsed schemas`, () => {
    const schemas = toParsedSchemas(toEntriesDocument(openapi), false)

    for (const [name, schema] of Object.entries(schemas)) {
      assertNotStrictEquals<unknown>(schema, parsedSchemaMark, name)
    }
    assert(!schemas.Pet.isRef() && schemas.Pet.type === 'object')
    assertEquals(Object.keys(schemas.Pet.type === 'object' ? (schemas.Pet.properties ?? {}) : {}), ['owner'])
    assert(!schemas.Name.isRef() && schemas.Name.type === 'string')
    assert(schemas.Alias.isRef())
  })
}

// --- The generators of a run ------------------------------------------------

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

/** Each schema a generator of the current run read. */
const seen: unknown[] = []

/** What a schema resolves to, as text: its type, or the error resolving it throws. */
const toResolved = (schema: OasSchema | OasRef<'schema'>): string => {
  try {
    const resolved = schema.resolve()

    seen.push(resolved)

    return resolved.type
  } catch (error) {
    if (DanglingRefError.is(error)) {
      return 'DanglingRefError'
    }

    throw error
  }
}

/** A model as text: its trail, its JSON and what it and each property that is a `$ref` resolve to. */
const describeSchema = (schema: OasSchema | OasRef<'schema'>): string => {
  seen.push(schema)

  const properties =
    schema.isRef() || schema.type !== 'object'
      ? []
      : Object.entries(schema.properties ?? {}).flatMap(([name, property]) =>
          property.isRef() ? [`${name}: ${toResolved(property)}`] : []
        )

  return [
    schema.stackTrail.toString(),
    JSON.stringify(toJsonSchema(schema, { resolve: false })),
    `resolves to: ${toResolved(schema)}`,
    ...properties
  ].join('\n')
}

const ModelBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'models',
  toIdentifierName: ({ ref }) => `${ref.refName}Model`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.txt`)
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

/**
 * Resolves the schema of each parameter of `operation`, as a projection
 * static can while the file plan is built. A resolution is kept on the ref,
 * so one made then is what every later read gets.
 */
const readParameterSchemas = (operation: OasOperation): void => {
  operation.toEffectiveParameters().forEach(parameter => {
    try {
      const { schema } = parameter.resolve()

      if (schema !== undefined) {
        toResolved(schema)
      }
    } catch (error) {
      if (!DanglingRefError.is(error)) {
        throw error
      }
    }
  })
}

const OperationBase = toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'operations',
  toIdentifierName: ({ operation }) => `${operation.method}${operation.path.replaceAll('/', '_')}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ operation, toWorkspacePath }) => {
    readParameterSchemas(operation)

    return toWorkspacePath(`@/operations${operation.path}.${operation.method}.txt`)
  }
})

class OperationDump extends OperationBase {
  text: string

  constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
    super(args)

    const { operation } = args
    const response = operation.toSuccessResponse()?.resolve().toSchema()
    // The schema of each parameter, which a parameter component holds.
    const parameters = operation.toEffectiveParameters().map(parameter => {
      try {
        const { name, schema } = parameter.resolve()

        return schema === undefined ? name : `${name}: ${toResolved(schema)}`
      } catch (error) {
        if (DanglingRefError.is(error)) {
          return `${parameter.isRef() ? parameter.$ref : parameter.name} (unresolved)`
        }

        throw error
      }
    })

    this.text = [
      operation.stackTrail.toString(),
      `response: ${response === undefined ? 'none' : toResolved(response)}`,
      `parameters: ${parameters.join(', ')}`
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
}

const run = ({ document, settings, onArtifact, frames = ['TEST'] }: RunArgs) => {
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
    models: toModelEntry({
      id: 'models',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [ModelDump],
      transform: ({ context, ref }) => {
        context.insert({ projection: ModelDump, ref })
      }
    }),
    // @ts-expect-error see above
    operations: toOasOperationEntry({
      id: 'operations',
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      projections: [OperationDump],
      transform: ({ context, operation }) => {
        context.insert({ projection: OperationDump, operation })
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
    onArtifact
  })
}

type Issue = { level: string; type: string; location: string; message: string }

const toIssues = (result: ReturnType<typeof run>): Issue[] =>
  result.manifest.parseIssues.map(({ level, type, location, message }) => ({ level, type, location, message }))

/**
 * Runs `document` without `onArtifact` and with it, and checks that the two
 * runs give the same files with the same bytes, the same issues in the same
 * order, and that no generator got the mark. Returns the files and issues.
 */
const assertSameBothWays = (args: Omit<RunArgs, 'onArtifact'>) => {
  const plain = run(args)
  const given: Record<string, string> = {}

  seen.length = 0
  const released = run({ ...args, onArtifact: (path, content) => (given[path] = content) })

  assertEquals(seen.filter(schema => schema === parsedSchemaMark).length, 0, 'a generator got the mark')
  assertEquals(toIssues(plain).filter(({ type }) => type === 'RUN_FAILED'), [])
  assertEquals(given, plain.artifacts)
  assertEquals(toIssues(released), toIssues(plain))

  return { files: given, issues: toIssues(released) }
}

const modelFile = (name: string) => `models/${name}.generated.txt`
const operationFile = (path: string) => `operations${path}.get.generated.txt`

const toModelNames = (files: Record<string, string>): string[] =>
  Object.keys(files)
    .filter(path => path.startsWith('models/'))
    .map(path => path.slice('models/'.length, -'.generated.txt'.length))
    .sort()

const toOperationPaths = (files: Record<string, string>): string[] =>
  Object.keys(files)
    .filter(path => path.startsWith('operations/'))
    .map(path => path.slice('operations'.length, -'.get.generated.txt'.length))
    .sort()

const issuesOf = (issues: Issue[], type: string) => issues.filter(issue => issue.type === type)

// --- The mark never reaches a generator -------------------------------------

const toReadDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: {
      '/pets': {
        get: { parameters: [{ $ref: '#/components/parameters/Limit' }], responses: json(schemaRef('Pet')) }
      }
    },
    components: {
      parameters: { Limit: { name: 'limit', in: 'query', schema: schemaRef('LimitValue') } },
      schemas: {
        Pet: { type: 'object', properties: { owner: schemaRef('Owner'), alias: schemaRef('Alias') } },
        Owner: { type: 'object', properties: { name: { type: 'string' } } },
        Alias: schemaRef('Owner'),
        LimitValue: { type: 'integer' }
      }
    }
  })

for (const openapi of openapis) {
  Deno.test(`${openapi} in a run with onArtifact, every schema a generator reads is built, never the mark`, () => {
    const { files } = assertSameBothWays({ document: toReadDocument(openapi) })

    assertEquals(toModelNames(files), ['Alias', 'LimitValue', 'Owner', 'Pet'])
    assert(files[modelFile('Pet')].includes('owner: object\nalias: object'))
    assert(files[modelFile('Alias')].includes('resolves to: object'))
    assert(files[modelFile('LimitValue')].includes('"type":"integer"'))
    // The parameter component is kept from pass 1. Its schema is a `$ref`, which resolves to the built schema,
    // also when the projection's `toExportPath` resolved it first, while the file plan was built.
    assert(files[operationFile('/pets')].includes('parameters: limit: integer'))
    assert(files[operationFile('/pets')].includes('response: object'))
  })
}

// --- The rules pass 1 decides on components ---------------------------------

// X has an error in property `p`. B reaches X directly, A through B, and
// Loop and X reference each other.
const toPruningDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: {
      '/direct': toGet(schemaRef('X')),
      '/chain': toGet(schemaRef('A')),
      '/loop': toGet(schemaRef('Loop')),
      '/unrelated': toGet(schemaRef('Unrelated'))
    },
    components: {
      schemas: {
        X: { type: 'object', properties: { p: { oneOf: [] }, q: { type: 'string' }, loop: schemaRef('Loop') } },
        B: { type: 'object', properties: { x: schemaRef('X') } },
        A: { type: 'object', properties: { b: schemaRef('B') } },
        Loop: { type: 'object', properties: { x: schemaRef('X') } },
        Unrelated: { type: 'object', properties: { name: { type: 'string' } } }
      }
    }
  })

const missing = schemaRef('Missing')

const toDanglingDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: { '/owner': toGet(schemaRef('Owner')), '/pet': toGet(schemaRef('Pet')) },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { id: { type: 'string' } } },
        Owner: { type: 'object', properties: { pet: schemaRef('Pet'), ghost: missing } },
        UsesOwner: { type: 'object', properties: { owner: schemaRef('Owner') } },
        // Fails on its own (`parse.not` is strict), so the ref to it is not dangling.
        Broken: { not: { type: 'string' } },
        UsesBroken: { type: 'object', properties: { broken: schemaRef('Broken') } }
      }
    }
  })

const toWrongBucketDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: {
      '/a': { post: { requestBody: schemaRef('Pet'), responses: json(schemaRef('Pet')) } },
      '/b': toGet(schemaRef('Pet'))
    },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { id: { type: 'string' } } },
        Owner: { type: 'object', properties: { pet: schemaRef('Pet') } }
      }
    }
  })

// A and B are each a `$ref` to the other. Owner holds a `$ref` into the
// loop, and G an `allOf` member into it.
const toSchemaLoopDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: { '/owner': toGet(schemaRef('Owner')), '/pet': toGet(schemaRef('Pet')), '/g': toGet(schemaRef('G')) },
    components: {
      schemas: {
        Pet: { type: 'object', properties: { id: { type: 'string' } } },
        A: schemaRef('B'),
        B: schemaRef('A'),
        Owner: { type: 'object', properties: { a: schemaRef('A') } },
        G: { allOf: [schemaRef('A'), { type: 'object', properties: { id: { type: 'string' } } }] }
      }
    }
  })

// A broken request body is dropped, and the schema of the same name stays.
const toBucketDocument = (openapi: string) =>
  toDocument(openapi, {
    paths: {
      '/body': {
        post: { requestBody: { $ref: '#/components/requestBodies/Bad' }, responses: { '204': { description: 'ok' } } }
      },
      '/schema': toGet(schemaRef('Bad'))
    },
    components: {
      schemas: { Bad: { type: 'object', properties: { name: { type: 'string' } } } },
      requestBodies: { Bad: { content: { 'application/json': { schema: { oneOf: [] } } } } }
    }
  })

for (const openapi of openapis) {
  Deno.test(`${openapi} rule 1: an error in a component removes it, reported once, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({ document: toPruningDocument(openapi) })

    assertEquals(toModelNames(files), ['Unrelated'])
    assertEquals(toOperationPaths(files), ['/unrelated'])
    assertEquals(
      issuesOf(issues, 'INVALID_SCHEMA').map(({ location }) => location),
      ['TEST:parse:components:schemas:X:properties:p']
    )
  })

  Deno.test(`${openapi} rule 2: what reaches a removed component goes too, at any depth and through loops, original error first, with and without onArtifact`, () => {
    const { issues } = assertSameBothWays({ document: toPruningDocument(openapi) })
    const dependents = issuesOf(issues, 'INVALID_DEPENDENCY_REF')

    assertEquals(issues[0].type, 'INVALID_SCHEMA')
    for (const name of ['B', 'A', 'Loop']) {
      assert(
        dependents.some(({ location }) => location.startsWith(`TEST:parse:components:schemas:${name}:`)),
        `${name} is removed`
      )
    }
    assert(dependents.every(({ message }) => message.includes(issues[0].message)))
  })

  Deno.test(`${openapi} rule 3: a dangling ref in a schema, by default, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({ document: toDanglingDocument(openapi) })

    assertEquals(toModelNames(files), ['Pet'])
    assertEquals(toOperationPaths(files), ['/pet'])
    assertEquals(
      issuesOf(issues, 'DANGLING_REF').map(({ level, location }) => ({ level, location })),
      [{ level: 'error', location: 'TEST:parse:components:schemas:Owner:properties:ghost' }]
    )
    // A ref to a schema that failed is not dangling: it goes with what it uses.
    assert(
      issuesOf(issues, 'INVALID_DEPENDENCY_REF').some(({ location }) =>
        location === 'TEST:parse:components:schemas:UsesBroken:properties:broken'
      )
    )
  })

  Deno.test(`${openapi} rule 3: a dangling ref in a schema, with 'schema' in parse.danglingRefs, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({
      document: toDanglingDocument(openapi),
      settings: { parse: { danglingRefs: ['schema'] } }
    })

    assertEquals(toModelNames(files), ['Owner', 'Pet', 'UsesOwner'])
    assert(files[modelFile('Owner')].includes('pet: object\nghost: DanglingRefError'))
    assertEquals(
      issuesOf(issues, 'DANGLING_REF').map(({ level, location }) => ({ level, location })),
      [{ level: 'warning', location: 'TEST:parse:components:schemas:Owner:properties:ghost' }]
    )
  })

  Deno.test(`${openapi} rule 4: a ref into the wrong bucket, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({ document: toWrongBucketDocument(openapi) })

    assertEquals(toOperationPaths(files), ['/b'])
    assertEquals(toModelNames(files), ['Owner', 'Pet'])
    assertEquals(issuesOf(issues, 'REF_TYPE_MISMATCH').length, 1)
  })

  Deno.test(`${openapi} rule 5: a loop of component schemas that are each a $ref, by default, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({ document: toSchemaLoopDocument(openapi) })

    assertEquals(toModelNames(files), ['Pet'])
    assertEquals(toOperationPaths(files), ['/pet'])
    // Reported at the loop, not where Owner's `$ref` into it is written; G's `allOf` member at G.
    assertEquals(
      issuesOf(issues, 'DANGLING_REF').map(({ level, location }) => ({ level, location })),
      [
        { level: 'error', location: 'TEST:parse:components:schemas:G' },
        { level: 'error', location: 'TEST:parse:components:schemas:A' }
      ]
    )
    assert(issuesOf(issues, 'DANGLING_REF').every(({ message }) => message.includes('loop of $refs')))
  })

  Deno.test(`${openapi} rule 5: a loop of component schemas that are each a $ref, listed, with and without onArtifact`, () => {
    const { files, issues } = assertSameBothWays({
      document: toSchemaLoopDocument(openapi),
      settings: { parse: { danglingRefs: ['schema', 'allOfMember'] } }
    })

    assertEquals(toModelNames(files), ['A', 'B', 'G', 'Owner', 'Pet'])
    assert(files[modelFile('A')].includes('resolves to: DanglingRefError'))
    assert(files[modelFile('Owner')].includes('a: DanglingRefError'))
    assert(files[modelFile('G')].includes('"id"'))
    assertEquals(
      issuesOf(issues, 'DANGLING_REF').map(({ level, location }) => ({ level, location })),
      [
        { level: 'warning', location: 'TEST:parse:components:schemas:G' },
        { level: 'warning', location: 'TEST:parse:components:schemas:A' },
        { level: 'warning', location: 'TEST:parse:components:schemas:B' }
      ]
    )
  })

  Deno.test(`${openapi} rule 8: a request body component and a schema of the same name, with and without onArtifact`, () => {
    const { files } = assertSameBothWays({ document: toBucketDocument(openapi) })

    assertEquals(toOperationPaths(files), ['/schema'])
    assertEquals(toModelNames(files), ['Bad'])
  })

  Deno.test(`${openapi} rule 9: the locations with an empty trail and with a trail prefix, with and without onArtifact`, () => {
    const documents = [
      toPruningDocument(openapi),
      toDanglingDocument(openapi),
      toSchemaLoopDocument(openapi),
      toReadDocument(openapi)
    ]

    for (const document of documents) {
      const empty = assertSameBothWays({ document, frames: [] })
      const prefixed = assertSameBothWays({ document, frames: ['t', 's'] })

      assertEquals(
        Object.fromEntries(
          Object.entries(prefixed.files).map(([path, content]) => [path, content.replaceAll('t:s:parse:', 'parse:')])
        ),
        empty.files
      )
      assertEquals(
        prefixed.issues.map(({ location }) => location.replace(/^t:s:/, '')),
        empty.issues.map(({ location }) => location)
      )
    }
  })
}
