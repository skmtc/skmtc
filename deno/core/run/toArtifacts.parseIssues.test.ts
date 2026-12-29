/**
 * Tests for the parseIssues plumbing in `toArtifacts`:
 *   - OAS run surfaces a `parseIssues` array on the manifest (empty
 *     for clean input, populated when the document is bad).
 *   - A document that is not OpenAPI fails the run with a clear
 *     `RUN_FAILED` issue, not a crash.
 *   - The manifest's `parseIssues` round-trips through the Valibot
 *     schema cleanly (the runtime schema matches the TS type).
 */
import { assertEquals } from '@std/assert'
import * as v from 'valibot'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { manifestContent } from '@/types/Manifest.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { SkmtcDocumentInput } from '@/types/SkmtcDocument.ts'

const emptyGenerators = <EnrichmentType = undefined>(): GeneratorsMapContainer<EnrichmentType> =>
  ({}) as GeneratorsMapContainer<EnrichmentType>

const oasDoc: OpenAPIV3.Document = {
  openapi: '3.0.0',
  info: { title: 'T', version: '1' },
  paths: {}
}

Deno.test('toArtifacts (oas) - returns parseIssues inside the manifest, empty for a clean doc', () => {
  const result = toArtifacts({
    traceId: 't',
    spanId: 's',
    document: { type: 'oas', value: oasDoc },
    settings: undefined,
    toGeneratorConfigMap: emptyGenerators,
    startAt: Date.now(),
    silent: true,
    stackTrail: new StackTrail(['test'])
  })

  // The manifest must always carry parseIssues (required field) — clean
  // docs produce an empty array, not a missing field.
  assertEquals(Array.isArray(result.manifest.parseIssues), true)
  assertEquals(result.manifest.parseIssues.length, 0)
})

const notOpenApi =
  'The document is not an OpenAPI document: Skmtc reads only OpenAPI 3.0, 3.1 and 3.2'
const missingVersion = 'Unsupported OpenAPI version: (missing) — expected 3.0.x, 3.1.x or 3.2.x'

for (const [name, value, reason] of [
  ['SDL text', 'type User { id: String } type Query { getUser: User }', notOpenApi],
  ['null', null, notOpenApi],
  ['an object with no openapi field', { swagger: '2.0' }, missingVersion]
]) {
  Deno.test(`toArtifacts - ${name} gives a RUN_FAILED issue that names OpenAPI`, () => {
    // A caller without types (the worker, a JSON body) can pass any value.
    const document: SkmtcDocumentInput = JSON.parse(JSON.stringify({ type: 'oas', value }))

    const result = toArtifacts({
      traceId: 't',
      spanId: 's',
      document,
      settings: undefined,
      toGeneratorConfigMap: emptyGenerators,
      startAt: Date.now(),
      silent: true,
      stackTrail: new StackTrail(['test'])
    })

    assertEquals(
      result.manifest.parseIssues.map(({ type, location, message }) => ({
        type,
        location,
        message
      })),
      [
        {
          type: 'RUN_FAILED',
          location: 'toArtifacts:parse',
          message: `parse phase failed: ${reason}`
        }
      ]
    )
  })
}

Deno.test('manifestContent schema - round-trips a manifest carrying mixed parseIssues', () => {
  const manifest = {
    deploymentId: 'd',
    traceId: 't',
    spanId: 's',
    files: {},
    previews: {},
    results: {},
    parseIssues: [
      {
        protocol: 'oas' as const,
        level: 'error' as const,
        type: 'INVALID_SCHEMA',
        location: 'components.schemas.User',
        message: 'bad',
        cause: new Error('detail')
      },
      {
        protocol: 'oas' as const,
        level: 'warning' as const,
        type: 'UNEXPECTED_PROPERTY',
        location: 'components.schemas.User.foo',
        message: 'Unexpected property'
      },
      {
        protocol: 'oas' as const,
        level: 'error' as const,
        type: 'INVALID_OPERATION',
        location: 'paths:/bad:get',
        message: 'bad',
        leftOut: true
      }
    ],
    startAt: 0,
    endAt: 1
  }

  const parsed = v.parse(manifestContent, manifest)
  assertEquals(
    parsed.parseIssues.map(({ level }) => level),
    ['error', 'warning', 'error']
  )

  // An error of a core without `leftOut` parses, and gets no such key.
  assertEquals(
    parsed.parseIssues.map(issue => ('leftOut' in issue ? issue.leftOut : 'no key')),
    ['no key', 'no key', true]
  )
})

Deno.test('toArtifacts (oas) - a parse error keeps its name, message and stack through JSON', () => {
  const result = toArtifacts({
    traceId: 't',
    spanId: 's',
    document: {
      type: 'oas',
      value: {
        ...oasDoc,
        components: {
          schemas: {
            // `minLength` must be a number, so the string schema throws.
            A: { type: 'object', properties: { x: { type: 'string', minLength: 'oops' } } }
          }
        }
      } as unknown as OpenAPIV3.Document
    },
    settings: undefined,
    toGeneratorConfigMap: emptyGenerators,
    startAt: Date.now(),
    silent: true,
    stackTrail: new StackTrail(['test'])
  })

  const written = v.parse(manifestContent, JSON.parse(JSON.stringify(result.manifest)))
  const issue = written.parseIssues.find(i => i.level === 'error')

  if (issue?.level !== 'error' || issue.cause === undefined) {
    throw new Error('expected an error issue with a cause')
  }
  assertEquals(issue.cause.name, 'ValiError')
  assertEquals(issue.cause.message, issue.message)
  assertEquals(issue.cause.stack?.startsWith('ValiError: '), true)
})

Deno.test('manifestContent schema - reads a legacy cause as a SerializedError', () => {
  const legacyIssue = (cause: unknown) => ({
    protocol: 'oas',
    level: 'error',
    type: 'INVALID_SCHEMA',
    location: 'components.schemas.User',
    message: 'bad',
    cause
  })
  const manifest = {
    deploymentId: 'd',
    traceId: 't',
    spanId: 's',
    files: {},
    previews: {},
    results: {},
    // An Error written by `JSON.stringify` before core serialized it, and a string.
    parseIssues: [legacyIssue({}), legacyIssue('text')],
    startAt: 0,
    endAt: 1
  }

  const parsed = v.parse(manifestContent, manifest)
  const causes = parsed.parseIssues.map(issue =>
    issue.level === 'error' ? issue.cause : undefined
  )

  assertEquals(causes, [
    { name: 'NonError', message: '{}' },
    { name: 'NonError', message: 'text' }
  ])
})

Deno.test('manifestContent schema - rejects a parseIssue with an unknown protocol', () => {
  const manifest = {
    deploymentId: 'd',
    traceId: 't',
    spanId: 's',
    files: {},
    previews: {},
    results: {},
    parseIssues: [
      {
        protocol: 'rest',
        level: 'error',
        type: 'INVALID_SCHEMA',
        location: 'foo',
        message: 'x'
      }
    ],
    startAt: 0,
    endAt: 1
  }

  let threw = false
  try {
    v.parse(manifestContent, manifest)
  } catch {
    threw = true
  }
  assertEquals(threw, true, 'expected unknown protocol to be rejected by the runtime schema')
})
