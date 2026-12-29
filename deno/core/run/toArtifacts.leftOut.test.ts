import { assertEquals } from '@std/assert'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

// An error in an operation or a webhook that no generator in the stack takes
// has `leftOut: true` in `manifest.parseIssues`. Any other error has no field.

const ok = { responses: { '200': { description: 'ok' } } }

/** An operation that does not parse: `in` has a wrong value. */
const invalid = { ...ok, parameters: [{ name: 'id', in: 'nowhere', schema: { type: 'string' } }] }

const toModels = () =>
  toModelEntry({
    id: 'models',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  })

const toOperations = (id: string) =>
  toOasOperationEntry({
    id,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  })

const toHooks = () =>
  toWebhookEntry({
    id: 'hooks',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  })

type Entry = ReturnType<typeof toModels | typeof toOperations | typeof toHooks>

type RunArgs = {
  document: Record<string, unknown>
  entries?: Entry[]
  settings?: ClientSettings
}

type ErrorIssue = { location: string; leftOut: boolean }

const FRAMES = ['trace', 'span']
const PREFIX = 'trace:span:parse:'

/** The parse issues in the manifest of a run. */
const toIssues = ({ document, entries = [toOperations('ops')], settings }: RunArgs): ParseIssue[] =>
  toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: {
      type: 'oas',
      value: toDocumentObject(
        { openapi: '3.1.0', info: { title: 't', version: '0' }, ...document },
        'left out document'
      )
    },
    settings,
    toGeneratorConfigMap: <E = undefined>(): GeneratorsMapContainer<E> =>
      // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
      Object.fromEntries(entries.map(entry => [entry.id, entry])),
    startAt: Date.now(),
    silent: true,
    stackTrail: new StackTrail(FRAMES)
  }).manifest.parseIssues

/** Each error of a run: its location in the document, and whether the run marked it. */
const toErrors = (args: RunArgs): ErrorIssue[] =>
  toIssues(args).flatMap(issue => {
    if (issue.level !== 'error') {
      return []
    }

    assertEquals(issue.location.startsWith(PREFIX), true, issue.location)

    // Without the mark the key is absent, not `undefined`.
    assertEquals('leftOut' in issue, issue.leftOut === true)

    return [{ location: issue.location.slice(PREFIX.length), leftOut: issue.leftOut === true }]
  })

const document = { paths: { '/good': { get: ok }, '/bad/{id}': { get: invalid } } }

const isBadLeftOut = (args: Omit<RunArgs, 'document'>): boolean => {
  const errors = toErrors({ document, ...args })

  assertEquals(errors.map(({ location }) => location), ['paths:/bad/{id}:get'])

  return errors.every(({ leftOut }) => leftOut)
}

type FilterCase = { name: string; leftOut: boolean } & Omit<RunArgs, 'document'>

const filterCases: FilterCase[] = [
  { name: 'no filter', leftOut: false },
  {
    name: 'include does not name the operation',
    leftOut: true,
    settings: { include: [{ ops: { '/good': { get: [] } } }] }
  },
  {
    name: 'include names another method of the path',
    leftOut: true,
    settings: { include: [{ ops: { '/bad/{id}': { post: [] } } }] }
  },
  { name: 'include is an empty record', leftOut: true, settings: { include: [{ ops: {} }] } },
  {
    name: 'include names the operation',
    leftOut: false,
    settings: { include: [{ ops: { '/bad/{id}': { get: [] } } }] }
  },
  {
    name: 'include names some variants of the operation',
    leftOut: false,
    settings: { include: [{ ops: { '/bad/{id}': { get: ['admin'] } } }] }
  },
  {
    name: 'a second include entry of the generator names the operation',
    leftOut: false,
    settings: {
      include: [{ ops: { '/good': { get: [] } } }, { ops: { '/bad/{id}': { get: [] } } }]
    }
  },
  {
    name: 'skip names the operation with an empty list',
    leftOut: true,
    settings: { skip: [{ ops: { '/bad/{id}': { get: [] } } }] }
  },
  {
    name: 'skip names only some variants of the operation',
    leftOut: false,
    settings: { skip: [{ ops: { '/bad/{id}': { get: ['main'] } } }] }
  },
  {
    name: 'include and skip both name the operation',
    leftOut: true,
    settings: {
      include: [{ ops: { '/bad/{id}': { get: [] } } }],
      skip: [{ ops: { '/bad/{id}': { get: [] } } }]
    }
  },
  { name: 'skip names the whole generator', leftOut: true, settings: { skip: ['ops'] } },
  {
    name: 'one of two operation generators leaves the operation out',
    leftOut: false,
    entries: [toOperations('ops'), toOperations('other')],
    settings: { include: [{ ops: { '/good': { get: [] } } }] }
  },
  {
    name: 'the stack has only model and webhook generators',
    leftOut: true,
    entries: [toModels(), toHooks()]
  }
]

filterCases.forEach(({ name, leftOut, ...args }) => {
  Deno.test(`leftOut - an invalid operation, ${name}: ${leftOut ? 'marked' : 'no field'}`, () => {
    assertEquals(isBadLeftOut(args), leftOut)
  })
})

const onlyGood: ClientSettings = { include: [{ ops: { '/good': { get: [] } } }] }

Deno.test('leftOut - an invalid component schema has no field, and the operation that uses it is marked', () => {
  const usesBroken = {
    responses: {
      '200': {
        description: 'ok',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Broken' } } }
      }
    }
  }

  assertEquals(
    toErrors({
      document: {
        paths: { '/good': { get: ok }, '/uses': { get: usesBroken } },
        components: { schemas: { Broken: { type: 'string', minLength: 'oops' } } }
      },
      settings: onlyGood
    }),
    [
      { location: 'components:schemas:Broken', leftOut: false },
      { location: 'paths:/uses:get:responses:200:content:application/json:schema', leftOut: true }
    ]
  )
})

Deno.test('leftOut - an error on a path item has no field, also when its operations are left out', () => {
  assertEquals(
    toErrors({
      document: { paths: { '/good': { get: ok }, '/pets': { servers: 'nowhere', get: ok } } },
      settings: onlyGood
    }),
    [{ location: 'paths:/pets:servers', leftOut: false }]
  )
})

/** An operation with an error in its response: `minLength` must be a number. */
const invalidResponse = {
  responses: {
    '200': {
      description: 'ok',
      content: { 'application/json': { schema: { type: 'string', minLength: 'oops' } } }
    }
  }
}

Deno.test('leftOut - an error deeper in an operation that is left out is marked', () => {
  const deeper = { paths: { '/good': { get: ok }, '/deep': { get: invalidResponse } } }
  const location = 'paths:/deep:get:responses:200'

  assertEquals(toErrors({ document: deeper, settings: onlyGood }), [{ location, leftOut: true }])
  assertEquals(toErrors({ document: deeper }), [{ location, leftOut: false }])
})

Deno.test('leftOut - a warning in an operation that is left out has no field', () => {
  const schema = { type: 'object', notAKeyword: true }
  const warns = {
    responses: { '200': { description: 'ok', content: { 'application/json': { schema } } } }
  }

  assertEquals(
    toIssues({
      document: { paths: { '/good': { get: ok }, '/warn': { get: warns } } },
      settings: onlyGood
    }).map(issue => ({ level: issue.level, type: issue.type, marked: 'leftOut' in issue })),
    [{ level: 'warning', type: 'UNEXPECTED_PROPERTY', marked: false }]
  )
})

Deno.test('leftOut - a path with a colon, slashes and a parameter is matched to its filter', () => {
  const path = '/pets/{id}/toys:archive'
  const colonDocument = { paths: { '/good': { get: ok }, [path]: { post: invalid } } }
  const location = 'paths:/pets/{id}/toys%3Aarchive:post'

  assertEquals(toErrors({ document: colonDocument, settings: onlyGood }), [
    { location, leftOut: true }
  ])
  assertEquals(
    toErrors({
      document: colonDocument,
      settings: { include: [{ ops: { [path]: { post: [] } } }] }
    }),
    [{ location, leftOut: false }]
  )
  assertEquals(
    toErrors({ document: colonDocument, settings: { skip: [{ ops: { [path]: { post: [] } } }] } }),
    [{ location, leftOut: true }]
  )
})

Deno.test('leftOut - a webhook is marked when no webhook generator takes it', () => {
  const hookDocument = { paths: {}, webhooks: { goodPet: { post: ok }, badPet: { post: invalid } } }
  const location = 'webhooks:badPet:post'

  // An operation generator does not take a webhook.
  assertEquals(toErrors({ document: hookDocument }), [{ location, leftOut: true }])
  assertEquals(
    toErrors({
      document: hookDocument,
      entries: [toHooks()],
      settings: { include: [{ hooks: { goodPet: { post: [] } } }] }
    }),
    [{ location, leftOut: true }]
  )
  assertEquals(toErrors({ document: hookDocument, entries: [toHooks()] }), [
    { location, leftOut: false }
  ])
})

// The one error starts in an operation that is left out. The operation that
// is taken goes too, and its own issue keeps the run failed.
Deno.test('leftOut - an operation that is taken and refers into one that is left out has no field', () => {
  const errors = toErrors({
    document: {
      paths: {
        '/good': {
          get: { responses: { '200': { $ref: '#/paths/~1bad/get/responses/200' } } }
        },
        '/bad': { get: invalidResponse }
      }
    },
    settings: onlyGood
  })

  assertEquals(errors, [
    { location: 'paths:/bad:get:responses:200', leftOut: true },
    { location: 'paths:/good:get:responses:200', leftOut: false }
  ])
})
