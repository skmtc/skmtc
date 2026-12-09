/**
 * The same document gives the same files and the same parse issues whether
 * each read of an entry gives the same object or a new copy. These tests run
 * each document in three forms, as parsed JSON, deep-frozen, and as a
 * document that gives a new copy of each entry of `paths` and
 * `components.*` on every read. Each form runs with and without `onArtifact`:
 * a run with `onArtifact` builds operations and component schemas again from
 * the input document, so it reads each entry more than once.
 *
 * One test file for each of OpenAPI 3.0, 3.1 and 3.2 registers these tests
 * (`run/toArtifacts.documentIdentity.v3-*.test.ts`). `deno test --parallel`
 * runs files side by side and the tests of one file in turn, so one file for
 * all three versions took as long as the three together.
 *
 * Each test file also names the large fixtures it runs. A large fixture runs
 * under one version only, because its runs take most of the time of a file.
 * The other fixtures run under every version.
 */
import { assert, assertEquals } from '@std/assert'
import { parse as parseYaml } from '@std/yaml'
import type { OpenAPIV3 } from 'openapi-types'
import { run, runBothWays, toDocument, toIssues, type Issue } from '@/test/dumpRun.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

type Raw = Record<string, unknown>

/** Freezes `value` and every object in it. */
const toDeepFrozen = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(toDeepFrozen)
    Object.freeze(value)
  }

  return value
}

/** A view of `container` that gives a new copy of an entry each time one is read. */
const toFreshEntries = (container: Raw): Raw =>
  new Proxy(container, {
    get: (target, key) => {
      const value = Reflect.get(target, key)

      return typeof key === 'string' && isPlainObject(value) ? structuredClone(value) : value
    }
  })

/** `value` when it is not a plain object, or a view of it that gives a new copy of an entry on each read. */
const toFreshOrSame = (value: unknown): unknown => (isPlainObject(value) ? toFreshEntries(value) : value)

/**
 * A document read on demand: each entry of `paths`, `webhooks` and each
 * `components` bucket is a new copy on each read.
 */
const toFreshDocument = (document: OpenAPIV3.Document): OpenAPIV3.Document => {
  const { paths, components } = document
  const buckets = isPlainObject(components)
    ? Object.fromEntries(Object.entries(components).map(([key, bucket]) => [key, toFreshOrSame(bucket)]))
    : components
  const webhooks = 'webhooks' in document ? { webhooks: toFreshOrSame(document.webhooks) } : {}

  return toDocumentObject(
    { ...document, paths: toFreshOrSame(paths), ...webhooks, components: buckets },
    'document read on demand'
  )
}

type Form = { label: string; toForm: (document: OpenAPIV3.Document) => OpenAPIV3.Document }

const forms: Form[] = [
  { label: 'parsed JSON', toForm: document => document },
  { label: 'deep-frozen', toForm: document => toDeepFrozen(structuredClone(document)) },
  { label: 'a new copy on each read', toForm: toFreshDocument }
]

type Outcome = { files: Record<string, string>; issues: Issue[] }

/** Each form of `document`, run with and without `onArtifact`: the files and issues of each. */
const toOutcomes = (document: OpenAPIV3.Document): Outcome[] =>
  forms.map(({ toForm }) => runBothWays({ document: toForm(document) }))

/** Checks that every form of `document` gives the files and issues of the first. Returns those files. */
const assertSameInEachForm = (document: OpenAPIV3.Document): Record<string, string> => {
  const [first, ...rest] = toOutcomes(document)

  rest.forEach((outcome, index) => {
    assertEquals(outcome.files, first.files, `files of ${forms[index + 1].label}`)
    assertEquals(outcome.issues, first.issues, `issues of ${forms[index + 1].label}`)
  })

  return first.files
}

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const tagged = (type: string) => ({
  type: 'object',
  properties: { type: { type: 'string', enum: [type] } },
  required: ['type']
})

// Three schemas in an `allOf` cycle: FieldType -> StructField -> SourceField -> FieldType.
const toCycleDocument = (openapi: string, order: string[] = ['FieldType', 'StructField', 'SourceField']) => {
  const schemas: Raw = {
    FieldType: { oneOf: [tagged('int'), { allOf: [schemaRef('StructField'), tagged('struct')] }] },
    StructField: {
      type: 'object',
      properties: { fields: { type: 'array', items: schemaRef('SourceField') } },
      required: ['fields']
    },
    SourceField: {
      allOf: [schemaRef('FieldType'), { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }]
    }
  }

  return toDocument({
    openapi,
    info: { title: 'cycle', version: '1' },
    paths: {
      '/fields': {
        get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: schemaRef('SourceField') } } } } }
      }
    },
    components: { schemas: Object.fromEntries(order.map(name => [name, schemas[name]])) }
  })
}

const readFixture = (fileName: string): unknown => {
  const text = Deno.readTextFileSync(new URL(`../_schemas/${fileName}`, import.meta.url))

  return fileName.endsWith('.json') ? JSON.parse(text) : parseYaml(text)
}

/** A fixture of `_schemas`, labeled `openapi`, with its component schemas in `order` when one is given. */
const toFixtureDocument = (fixture: unknown, openapi: string, order?: (names: string[]) => string[]) => {
  assert(isPlainObject(fixture) && isPlainObject(fixture.components) && isPlainObject(fixture.components.schemas))

  const schemas = fixture.components.schemas
  const names = order ? order(Object.keys(schemas)) : Object.keys(schemas)

  return toDocument({
    ...fixture,
    openapi,
    components: { ...fixture.components, schemas: Object.fromEntries(names.map(name => [name, schemas[name]])) }
  })
}

const sourceFieldFile = 'models/SourceField.generated.txt'

// The same cycle under a top-level key that holds no entries the parse reads
// by name: a component reaches it by a deep `$ref`.
const toOutsideCycleDocument = (openapi: string) => {
  const modelRef = (name: string) => ({ $ref: `#/x-models/${name}` })

  return toDocument({
    openapi,
    info: { title: 'cycle outside components', version: '1' },
    paths: {},
    components: { schemas: { Root: modelRef('SourceField') } },
    'x-models': {
      FieldType: { oneOf: [tagged('int'), { allOf: [modelRef('StructField'), tagged('struct')] }] },
      StructField: {
        type: 'object',
        properties: { fields: { type: 'array', items: modelRef('SourceField') } },
        required: ['fields']
      },
      SourceField: {
        allOf: [modelRef('FieldType'), { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }]
      }
    }
  })
}

const registerCycleTests = (openapi: string) => {
  Deno.test(`${openapi} a ref in an allOf cycle is kept as a ref in each form of the document`, () => {
    const files = assertSameInEachForm(toCycleDocument(openapi))

    // SourceField is an intersection of its kept ref and its own member, not one merged object.
    assert(files[sourceFieldFile].includes('"allOf":[{"$ref":"#/components/schemas/FieldType"}'), files[sourceFieldFile])
  })

  Deno.test(`${openapi} a ref in a cycle outside paths, webhooks and components is kept as a ref in each form of the document`, () => {
    const files = assertSameInEachForm(toOutsideCycleDocument(openapi))
    const root = files['models/Root.generated.txt']

    assert(root.includes('"allOf":[{"$ref":"#/x-models/FieldType"}'), root)
  })
}

// A recursive YAML anchor gives an object that holds itself.
const toObjectCycleDocument = (openapi: string): OpenAPIV3.Document =>
  toDocumentObject(
    parseYaml(`
openapi: ${openapi}
info: {title: t, version: '1'}
paths:
  /a:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: {$ref: '#/components/schemas/B'}
components:
  schemas:
    A: &a
      type: object
      properties:
        self: *a
    B:
      type: object
    C:
      allOf: [{$ref: '#/components/schemas/B'}, {type: object}]
`),
    'object cycle document'
  )

const registerObjectCycleTests = (openapi: string) => {
  // The parser gives up on A deep inside it, at a depth the stack decides. The
  // walk that finds the refs in a cycle stops at the object it is already in,
  // so C, whose merge asks for those refs, still parses.
  Deno.test(`${openapi} an object that holds itself costs its own schema, not the run`, () => {
    const result = run({ document: toObjectCycleDocument(openapi) })
    const issues = toIssues(result)

    assertEquals(Object.keys(result.artifacts).sort(), [
      'models/B.generated.txt',
      'models/C.generated.txt',
      'operations/a.get.generated.txt'
    ])
    assert(issues.length > 0)
    assertEquals(
      new Set(issues.map(({ type, location }) => `${type} ${location.slice(0, 'TEST:parse:components:schemas:A:'.length)}`)),
      new Set(['INVALID_SCHEMA TEST:parse:components:schemas:A:'])
    )
  })
}

// Run under every version.
const fixtures = ['cf-cycle.json', 'deno.json', 'openrouter.yaml', 'petstore.json', 'remote-com.json']

/** A fixture that one run takes seconds to read. A test file names the ones it runs. */
export type LargeFixture = 'cloudflare.json' | 'stripe.json'

const registerFixtureTests = (openapi: string, largeFixtures: LargeFixture[]) => {
  for (const fileName of [...fixtures, ...largeFixtures]) {
    const fixture = readFixture(fileName)

    Deno.test(`${openapi} ${fileName} gives the same files and issues in each form of the document`, () => {
      assertSameInEachForm(toFixtureDocument(fixture, openapi))
    })
  }
}

/** A 32-bit FNV-1a hash of `value`. */
const toHash = (value: string): number =>
  [...value].reduce((hash, char) => Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0, 0x811c9dc5)

/** A permutation of `names` that a seed picks: sorted by a hash of the seed and the name, the same on each run. */
const toShuffled = (seed: number) => (names: string[]): string[] =>
  names
    .map(name => ({ name, key: toHash(`${seed}:${name}`) }))
    .sort((first, second) => first.key - second.key)
    .map(({ name }) => name)

const cyclePermutations = [
  ['FieldType', 'StructField', 'SourceField'],
  ['FieldType', 'SourceField', 'StructField'],
  ['StructField', 'FieldType', 'SourceField'],
  ['StructField', 'SourceField', 'FieldType'],
  ['SourceField', 'FieldType', 'StructField'],
  ['SourceField', 'StructField', 'FieldType']
]

const fixtureOrders: ((names: string[]) => string[])[] = [
  names => [...names].reverse(),
  toShuffled(1),
  toShuffled(7),
  toShuffled(42),
  toShuffled(1999)
]

/** Issues in an order that does not depend on the order of the document's entries. */
const toSortedIssues = (issues: Issue[]) =>
  issues.map(issue => JSON.stringify(issue)).sort()

/** Checks that every form of each document gives the files and the issues, in any order, of `expected`. */
const assertSameInAnyOrder = (expected: OpenAPIV3.Document, documents: OpenAPIV3.Document[]) => {
  const first = runBothWays({ document: expected })
  const files = first.files
  const issues = toSortedIssues(first.issues)

  documents.forEach(document => {
    toOutcomes(document).forEach((outcome, index) => {
      assertEquals(outcome.files, files, `files of ${forms[index].label}`)
      assertEquals(toSortedIssues(outcome.issues), issues, `issues of ${forms[index].label}`)
    })
  })
}

const registerOrderTests = (openapi: string) => {
  Deno.test(`${openapi} the order of components.schemas does not change which refs are kept`, () => {
    assertSameInAnyOrder(
      toCycleDocument(openapi),
      cyclePermutations.map(order => toCycleDocument(openapi, order))
    )

    const fixture = readFixture('cf-cycle.json')

    assertSameInAnyOrder(
      toFixtureDocument(fixture, openapi),
      fixtureOrders.map(order => toFixtureDocument(fixture, openapi, order))
    )
  })
}

/**
 * Registers the document identity tests for a document labeled `openapi`, such
 * as `3.1.0`, with the large fixtures that run under that version.
 */
export const registerDocumentIdentityTests = (openapi: string, largeFixtures: LargeFixture[] = []): void => {
  registerCycleTests(openapi)
  registerObjectCycleTests(openapi)
  registerFixtureTests(openapi, largeFixtures)
  registerOrderTests(openapi)
}
