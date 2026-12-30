import { assertEquals } from '@std/assert'
import * as v from 'valibot'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { EnrichmentSource } from '@/enrichments/toEnrichmentDescriptor.ts'
import { toEnrichmentJsonSchemas, type JsonSchemaNode } from '@/enrichments/toEnrichmentJsonSchemas.ts'
import { toConfigJsonSchema } from '@/enrichments/toConfigJsonSchema.ts'
import { isJsonValue, type JsonValue } from '@/types/JsonValue.ts'
import { setting } from '@/enrichments/setting.ts'

/**
 * These tests are the specification of the config schema: no outside
 * standard says which keys of a `skmtc.config.json` are right. They pin
 * what an editor will accept and refuse.
 */

const formEntry: EnrichmentSource = {
  id: '@acme/gen-form',
  type: 'oasOperation',
  supportsVariant: () => true,
  toEnrichmentSchema: () =>
    v.object({
      subject: v.optional(
        v.strictObject({
          title: v.optional(v.pipe(v.string(), v.description('The heading of the form.'))),
          columns: v.optional(v.number()),
          slug: v.optional(v.pipe(v.string(), v.regex(/^[a-z-]+$/)))
        })
      ),
      generator: v.optional(v.object({ locale: v.optional(v.picklist(['en', 'fr'])) })),
      stack: v.optional(v.object({ client: v.optional(v.string()) }))
    })
}

const modelEntry: EnrichmentSource = {
  id: '@acme/gen-model',
  type: 'model',
  supportsVariant: () => false,
  toEnrichmentSchema: () =>
    v.object({
      subject: v.optional(v.object({ name: v.optional(v.string()) })),
      generator: v.undefined(),
      stack: v.optional(v.object({ strict: v.optional(v.boolean()) }))
    })
}

const plainEntry: EnrichmentSource = {
  id: '@acme/gen-plain',
  type: 'model',
  supportsVariant: () => false,
  toEnrichmentSchema: () => emptyEnrichmentSchema
}

const schema = toConfigJsonSchema({
  enrichmentSchemas: [formEntry, modelEntry, plainEntry].map(toEnrichmentJsonSchemas),
  subjects: {
    '@acme/gen-form': {
      type: 'oasOperation',
      operations: [
        { path: '/pets', method: 'get' },
        { path: '/pets', method: 'post' },
        { path: '/pets/{id}', method: 'get' }
      ]
    },
    '@acme/gen-model': { type: 'model', models: ['Pet', 'Owner'] },
    '@acme/gen-plain': { type: 'model', models: ['Pet'] }
  }
})

const step = (current: JsonValue | undefined, key: string): JsonValue | undefined => {
  if (Array.isArray(current)) return current[Number(key)]

  return typeof current === 'object' && current !== null ? current[key] : undefined
}

/** The value at a path of keys and list positions, or `undefined` when one is absent. */
const at = (node: JsonValue | undefined, ...keys: string[]): JsonValue | undefined =>
  keys.reduce<JsonValue | undefined>(step, node)

const keysAt = (node: JsonSchemaNode, ...keys: string[]): string[] => {
  const value = at(node, ...keys)

  return typeof value === 'object' && value !== null ? Object.keys(value) : []
}

const enrichments = ['properties', 'settings', 'properties', 'enrichments']

Deno.test('the schema is plain JSON, so it can be written to a file as it is', () => {
  assertEquals(isJsonValue(schema), true)
  assertEquals(schema.$schema, 'http://json-schema.org/draft-07/schema#')
})

Deno.test('enrichments take the generators of the stack and `_stack`, and no other key', () => {
  assertEquals(keysAt(schema, ...enrichments, 'properties'), [
    '_stack',
    '@acme/gen-form',
    '@acme/gen-model',
    '@acme/gen-plain'
  ])
  // The trap: without this, a generator id with a typing error is accepted.
  assertEquals(at(schema, ...enrichments, 'additionalProperties'), false)
})

Deno.test('an operation generator takes the paths it supports, each with its own methods', () => {
  const slot = [...enrichments, 'properties', '@acme/gen-form']

  assertEquals(keysAt(schema, ...slot, 'properties'), ['_generator', '/pets', '/pets/{id}'])
  assertEquals(at(schema, ...slot, 'additionalProperties'), false)

  assertEquals(keysAt(schema, ...slot, 'properties', '/pets', 'properties'), ['get', 'post'])
  // `/pets/{id}` has no `post` in the document, so `post` is refused there.
  assertEquals(keysAt(schema, ...slot, 'properties', '/pets/{id}', 'properties'), ['get'])
  assertEquals(at(schema, ...slot, 'properties', '/pets/{id}', 'additionalProperties'), false)
})

Deno.test('a method points at the variants of its generator, and a variant name is open', () => {
  const method = [...enrichments, 'properties', '@acme/gen-form', 'properties', '/pets', 'properties', 'get']

  // The `/` of the generator id is escaped, or the reference names a different definition.
  assertEquals(at(schema, ...method), { $ref: '#/definitions/@acme~1gen-form.variants' })
  assertEquals(at(schema, 'definitions', '@acme/gen-form.variants'), {
    type: 'object',
    properties: { main: { $ref: '#/definitions/@acme~1gen-form.subject' } },
    additionalProperties: { $ref: '#/definitions/@acme~1gen-form.subject' },
    // No variants at all, or `main` among them: what a run accepts.
    anyOf: [{ maxProperties: 0 }, { properties: { main: true }, required: ['main'] }]
  })
})

Deno.test("the leaf of a subject is the generator's own schema, with its rules and descriptions", () => {
  assertEquals(at(schema, 'definitions', '@acme/gen-form.subject'), {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The heading of the form.' },
      columns: { type: 'number' },
      slug: { type: 'string', pattern: '^[a-z-]+$' }
    },
    required: [],
    additionalProperties: false
  })
  assertEquals(at(schema, 'definitions', '@acme/gen-form.generator', 'properties', 'locale'), {
    enum: ['en', 'fr'],
    type: 'string'
  })
})

Deno.test('a model generator takes its models, and a pointer for a schema that is not a component', () => {
  const slot = [...enrichments, 'properties', '@acme/gen-model']

  // No `_generator` key: the generator declares that scope as `v.undefined()`.
  assertEquals(keysAt(schema, ...slot, 'properties'), ['Pet', 'Owner'])
  assertEquals(at(schema, ...slot, 'additionalProperties'), false)
  assertEquals(at(schema, ...slot, 'patternProperties'), {
    '^#/': { $ref: '#/definitions/@acme~1gen-model.variants' }
  })
})

Deno.test('a generator with no enrichments keeps its key and takes nothing under it', () => {
  const slot = [...enrichments, 'properties', '@acme/gen-plain']

  assertEquals(at(schema, ...slot), { type: 'object', properties: {}, additionalProperties: false })
  assertEquals(at(schema, 'definitions', '@acme/gen-plain.subject'), undefined)
})

Deno.test('`_stack` must fit each generator that reads it', () => {
  assertEquals(at(schema, ...enrichments, 'properties', '_stack'), {
    allOf: [
      { $ref: '#/definitions/@acme~1gen-form.stack' },
      { $ref: '#/definitions/@acme~1gen-model.stack' }
    ]
  })
  assertEquals(keysAt(schema, 'definitions', '@acme/gen-form.stack', 'properties'), ['client'])
})

Deno.test('include and skip take a generator id, or the same subjects with a list of variants', () => {
  for (const key of ['include', 'skip']) {
    const item = ['properties', 'settings', 'properties', key, 'items', 'anyOf']

    assertEquals(at(schema, ...item, '0'), {
      type: 'string',
      enum: ['@acme/gen-form', '@acme/gen-model', '@acme/gen-plain']
    })
    assertEquals(
      at(schema, ...item, '1', 'properties', '@acme/gen-form', 'properties', '/pets', 'properties', 'post'),
      { $ref: '#/definitions/variantList' }
    )
    // A generator with no enrichments still has subjects to include or skip.
    assertEquals(keysAt(schema, ...item, '1', 'properties', '@acme/gen-plain', 'properties'), ['Pet'])
    assertEquals(at(schema, ...item, '1', 'additionalProperties'), false)
  }
})

Deno.test('the rest of the config comes from the schema that reads the file', () => {
  assertEquals(at(schema, 'properties', 'source'), { type: 'string' })
  assertEquals(at(schema, 'properties', '$schema'), { type: 'string' })
  assertEquals(at(schema, 'properties', 'settings', 'properties', 'basePath'), { type: 'string' })
})

Deno.test('a generator that the subjects do not name has no subject keys', () => {
  const lone = toConfigJsonSchema({
    enrichmentSchemas: [toEnrichmentJsonSchemas(formEntry)],
    subjects: {}
  })

  assertEquals(keysAt(lone, ...enrichments, 'properties', '@acme/gen-form', 'properties'), [
    '_generator'
  ])
  // One generator reads `_stack`, so its schema stands alone, with no `allOf`.
  assertEquals(at(lone, ...enrichments, 'properties', '_stack'), {
    $ref: '#/definitions/@acme~1gen-form.stack'
  })
})

Deno.test('a scope that cannot be converted takes any value and does not stop the others', () => {
  const broken: EnrichmentSource = {
    id: '@acme/gen-broken',
    type: 'model',
    supportsVariant: () => false,
    toEnrichmentSchema: () =>
      v.object({
        subject: v.optional(v.pipe(v.string(), v.check(value => value.length > 0))),
        generator: v.undefined(),
        stack: v.undefined()
      })
  }

  // `v.check` has no JSON Schema keyword: the rule is left out, the type stays.
  assertEquals(toEnrichmentJsonSchemas(broken).scopes, { subject: { type: 'string' } })
})

Deno.test('a `setting` reads as the plain value that a consumer writes, with its description and default', () => {
  const entry: EnrichmentSource = {
    id: '@acme/gen-setting',
    type: 'model',
    supportsVariant: () => false,
    toEnrichmentSchema: () =>
      v.object({
        subject: setting(
          v.object({
            name: setting(v.pipe(v.string(), v.description('The name of the model.'))),
            depth: v.optional(v.number(), 3)
          })
        ),
        generator: v.undefined(),
        stack: v.undefined()
      })
  }

  // The trap: a `setting` gives the generator a `Maybe`, through a transform.
  // The schema must describe what the consumer writes, not what the generator gets.
  assertEquals(toEnrichmentJsonSchemas(entry).scopes, {
    subject: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The name of the model.' },
        depth: { type: 'number', default: 3 }
      },
      required: []
    }
  })
})
