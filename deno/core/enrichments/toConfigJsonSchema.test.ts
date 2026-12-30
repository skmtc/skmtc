import { assertEquals } from '@std/assert'
import { Ajv } from 'ajv'
import * as v from 'valibot'
import type { EnrichmentSource } from '@/enrichments/toEnrichmentDescriptor.ts'
import { toInputJsonSchema } from '@/enrichments/toInputJsonSchema.ts'
import { toConfigJsonSchema } from '@/enrichments/toConfigJsonSchema.ts'
import { setting } from '@/enrichments/setting.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { SupportedSubjects } from '@/types/SupportedSubjects.ts'

/**
 * The config schema, as a real JSON Schema validator reads it. In the settings
 * of a generator, the schema must not refuse a value that a run accepts. Each
 * "accepts" case here is such a value, which an earlier version of the schema
 * refused.
 */

/** A tree of sections: a schema that names itself, through `v.lazy`. */
type Section = {
  title: string
  children?: Section[]
}

const section: v.GenericSchema<Section> = v.object({
  title: v.string(),
  children: v.optional(v.array(v.lazy(() => section)))
})

const formEntry: EnrichmentSource = {
  id: '@acme/gen-form',
  type: 'oasOperation',
  supportsVariant: () => true,
  toEnrichmentSchema: () =>
    v.object({
      subject: setting(
        v.strictObject({
          title: setting(v.string()),
          // The flag has no JSON Schema keyword.
          code: v.optional(v.pipe(v.string(), v.regex(/^[a-z]+$/i))),
          // The rule is about the number that the transform gives, not the text.
          size: v.optional(
            v.pipe(
              v.string(),
              v.transform(text => text.length),
              v.minValue(3)
            )
          ),
          layout: v.optional(section)
        })
      ),
      generator: v.undefined(),
      stack: v.optional(v.object({ client: v.optional(v.string()) }))
    })
}

const modelEntry: EnrichmentSource = {
  id: '@acme/gen-model',
  type: 'model',
  supportsVariant: () => false,
  toEnrichmentSchema: () =>
    v.object({
      subject: setting(v.object({ name: setting(v.string()) })),
      generator: v.undefined(),
      stack: v.undefined()
    })
}

const subjects: SupportedSubjects = {
  '@acme/gen-form': {
    type: 'oasOperation',
    operations: [
      { path: '/pets', method: 'get' },
      { path: '/pets', method: 'post' }
    ]
  },
  '@acme/gen-model': { type: 'model', models: ['Pet'] }
}

const schema = toConfigJsonSchema({
  generators: [formEntry, modelEntry],
  subjects
})

// `strict` refuses a schema with a keyword or a shape that Ajv does not know,
// so a schema that compiles here is one that an editor can read.
const validate = new Ajv({ strict: true }).compile(schema)

const accepts = (enrichments: unknown): boolean => validate({ settings: { enrichments } }) === true

const formAt = (leaf: unknown): unknown => ({
  '@acme/gen-form': { '/pets': { post: { main: leaf } } }
})

Deno.test('a plain config of the stack is accepted', () => {
  assertEquals(
    validate({
      $schema: './config.schema.json',
      source: 'openapi.json',
      settings: {
        basePath: 'src',
        enrichments: {
          _stack: { client: 'fetch' },
          '@acme/gen-form': { '/pets': { post: { main: { title: 'New pet' } } } },
          '@acme/gen-model': { Pet: { main: { name: 'Animal' } } }
        },
        include: ['@acme/gen-model', { '@acme/gen-form': { '/pets': { post: [] } } }],
        skip: [{ '@acme/gen-model': { Pet: ['main'] } }]
      }
    }),
    true
  )
})

Deno.test('a generator, a path or a method that is not there is refused', () => {
  assertEquals(accepts({ '@acme/gen-from': {} }), false)
  assertEquals(accepts({ '@acme/gen-form': { '/pet': { post: { main: {} } } } }), false)
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { delete: { main: {} } } } }), false)
  assertEquals(accepts({ '@acme/gen-model': { Pets: { main: {} } } }), false)
})

Deno.test('a setting that the generator does not declare, or of a wrong type, is refused', () => {
  assertEquals(accepts(formAt({ titel: 'New pet' })), false)
  assertEquals(accepts(formAt({ title: 3 })), false)
})

Deno.test('variants with no `main` are refused, as a run refuses them', () => {
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { post: { customer: {} } } } }), false)
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { post: { main: {}, customer: {} } } } }), true)
})

Deno.test('a key that is not a variant name is refused, as a run refuses it', () => {
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { post: { main: {}, lineItems: {} } } } }), false)
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { post: { main: {}, 'line-items': {} } } } }), true)
})

Deno.test('a subject with no variants is accepted: a run reads it as `main` alone', () => {
  // The trap: `required: ['main']` alone refuses `{}`, which a run takes.
  assertEquals(accepts({ '@acme/gen-form': { '/pets': { post: {} } } }), true)
})

Deno.test('accepts a value that only a flag of the regex allows', () => {
  // The trap: `/^[a-z]+$/i` as a `pattern` loses the `i`, and refuses `ABC`.
  assertEquals(accepts(formAt({ code: 'ABC' })), true)
})

Deno.test('accepts a value whose rule is about what a transform gives', () => {
  // The trap: `minValue(3)` as `minimum` on the text refuses every text.
  assertEquals(accepts(formAt({ size: 'abcd' })), true)
})

Deno.test('a schema that names itself is followed at each depth', () => {
  const nested = { title: 'a', children: [{ title: 'b', children: [{ title: 'c' }] }] }

  // The trap: a reference that names no definition. The validator then cannot
  // read the file at all.
  assertEquals(accepts(formAt({ layout: nested })), true)
  assertEquals(
    accepts(formAt({ layout: { title: 'a', children: [{ title: 'b', children: [{ title: 3 }] }] } })),
    false
  )
})

Deno.test('a model generator accepts a pointer to a schema that is not a component', () => {
  assertEquals(
    accepts({ '@acme/gen-model': { '#/components/schemas/Pet/properties/tag': { main: {} } } }),
    true
  )
})

Deno.test('the schema of a stack with no generators is one that a validator can read', () => {
  // The trap: an `enum` with no values is not a valid schema.
  const empty = new Ajv({ strict: true }).compile(
    toConfigJsonSchema({ generators: [], subjects: {} })
  )

  assertEquals(empty({ settings: { include: ['anything'] } }), true)
  assertEquals(empty({ settings: { enrichments: { '@acme/gen-form': {} } } }), false)
})

/** The JSON Schema of one setting, without the `$schema` that names the dialect. */
const toPlainSchema = (setting: v.GenericSchema) => {
  const { $schema: _dialect, ...schema } = toInputJsonSchema(setting)

  return schema
}

/** Whether the JSON Schema of one setting accepts `value`, in a validator. */
const settingAccepts = (setting: v.GenericSchema, value: unknown): boolean =>
  new Ajv({ strict: true, strictTuples: false }).compile(toInputJsonSchema(setting))(value) === true

Deno.test('a rule after a transformation is about the changed value, so the schema leaves it out', async t => {
  // Each value passes the Valibot schema. The trap: the rule, applied to the
  // value as written, refuses it.
  const cases: [string, v.GenericSchema, unknown][] = [
    ['toLowerCase then regex', v.pipe(v.string(), v.toLowerCase(), v.regex(/^[a-z]+$/)), 'ABC'],
    ['trim then regex', v.pipe(v.string(), v.trim(), v.regex(/^[a-z]+$/)), ' abc '],
    ['trim then maxLength', v.pipe(v.string(), v.trim(), v.maxLength(3)), '  abc  '],
    ['toUpperCase then startsWith', v.pipe(v.string(), v.toUpperCase(), v.startsWith('X')), 'xy'],
    ['toMinValue then minValue', v.pipe(v.number(), v.toMinValue(1), v.minValue(1)), 0],
    [
      'filterItems then maxLength',
      v.pipe(
        v.array(v.string()),
        v.filterItems(item => item !== ''),
        v.maxLength(1)
      ),
      ['', 'a']
    ]
  ]

  for (const [name, setting, value] of cases) {
    await t.step(name, () => {
      assertEquals(v.safeParse(setting, value).success, true)
      assertEquals(settingAccepts(setting, value), true)
    })
  }
})

Deno.test('a rule before a transformation stays, and so does a description after it', () => {
  const setting = v.pipe(v.string(), v.minLength(2), v.trim(), v.maxLength(3), v.description('A code.'))

  // `maxLength` comes after `trim` and is left out. The rest is kept.
  assertEquals(toPlainSchema(setting), { type: 'string', minLength: 2, description: 'A code.' })
  // The type of the value still counts after a transformation.
  assertEquals(settingAccepts(setting, 3), false)
})

Deno.test('a regex that is not valid with the `u` flag does not stop the whole schema', () => {
  // The trap: a validator reads each `pattern` with `u`, which refuses `\@`.
  // One such pattern makes the schema of every generator unreadable.
  const setting = v.pipe(v.string(), v.regex(/^\@acme\/[\w-.]+$/))

  assertEquals(toPlainSchema(setting), { type: 'string' })
  assertEquals(settingAccepts(setting, '@acme/gen-form'), true)
})

Deno.test('the schema accepts what a run accepts, for a rule that JSON Schema makes stricter', () => {
  const overlapping = v.variant('type', [
    v.object({ type: v.literal('date'), format: v.optional(v.string()) }),
    v.object({ type: v.string() })
  ])
  const cases: [string, v.GenericSchema, unknown][] = [
    ['isoTime', v.pipe(v.string(), v.isoTime()), '10:30'],
    ['isoDate', v.pipe(v.string(), v.isoDate()), '2026-02-31'],
    ['isoTimestamp', v.pipe(v.string(), v.isoTimestamp()), '2026-02-01 10:00:00Z'],
    ['url', v.pipe(v.string(), v.url()), 'https://a.b/{id}'],
    ['rfcEmail', v.pipe(v.string(), v.rfcEmail()), 'root@localhost'],
    ['hexadecimal', v.pipe(v.string(), v.hexadecimal()), 'ABCDEF'],
    ['variant with two options that fit', overlapping, { type: 'date' }],
    ['optional last item of a tuple', v.tuple([v.string(), v.optional(v.string())]), ['a']],
    ['metadata with a key of JSON Schema', v.pipe(v.string(), v.metadata({ type: 'textarea' })), 'a'],
    ['maxEntries after a key is dropped', v.pipe(v.object({ a: v.string() }), v.maxEntries(1)), { a: 'a', b: 'b' }],
    [
      'maxLength after a transformation in an option',
      v.pipe(
        v.union([v.array(v.string()), v.pipe(v.string(), v.transform(text => text.split(',')))]),
        v.maxLength(3)
      ),
      'name,email'
    ],
    [
      'maxLength after a transformation in an optional',
      v.pipe(v.optional(v.pipe(v.string(), v.transform(text => text.split(','))), ''), v.maxLength(3)),
      'name,email'
    ],
    ['maxLength after a tuple drops an item', v.pipe(v.tuple([v.string()]), v.maxLength(1)), ['a', 'b']],
    ['fallback', v.object({ a: v.fallback(v.string(), 'x') }), {}],
    ['fallback of a pipe', v.object({ a: v.fallback(v.pipe(v.string(), v.minLength(2)), 'xy') }), {}]
  ]

  for (const [name, setting, value] of cases) {
    assertEquals(v.safeParse(setting, value).success, true, name)
    assertEquals(settingAccepts(setting, value), true, name)
    // Ajv refuses a `format` that it does not know, and an editor reads it
    // in its own way, so no schema has one.
    assertEquals('format' in toPlainSchema(setting), false, name)
  }
})

Deno.test('an umbrella that is not a plain object takes any settings: a run reads them', () => {
  const subject = v.optional(v.object({ title: v.optional(v.string()) }))
  const umbrellas: [string, v.GenericSchema][] = [
    [
      'v.intersect',
      v.intersect([
        v.object({ subject }),
        v.object({ generator: v.undefined(), stack: v.undefined() })
      ])
    ],
    ['v.objectWithRest', v.objectWithRest({ subject }, v.unknown())],
    ['v.lazy', v.lazy(() => v.object({ subject }))]
  ]

  for (const [name, umbrella] of umbrellas) {
    const entry: EnrichmentSource = {
      id: '@acme/gen-form',
      type: 'oasOperation',
      supportsVariant: () => false,
      toEnrichmentSchema: () => umbrella
    }
    const check = new Ajv({ strict: true }).compile(
      toConfigJsonSchema({ generators: [entry], subjects })
    )

    // The trap: "no scopes" read as "takes nothing" refuses `/pets` here.
    assertEquals(
      check({
        settings: { enrichments: { '@acme/gen-form': { '/pets': { post: { main: { title: 'a' } } } } } }
      }),
      true,
      name
    )
  }
})

Deno.test('`_stack` must fit each generator that reads it, and takes no key when none does', () => {
  const strictEntry: EnrichmentSource = {
    id: '@acme/gen-strict',
    type: 'model',
    supportsVariant: () => false,
    toEnrichmentSchema: () =>
      v.object({
        subject: v.undefined(),
        generator: v.undefined(),
        stack: v.optional(v.object({ strict: v.optional(v.boolean()) }))
      })
  }
  const both = new Ajv({ strict: true }).compile(
    toConfigJsonSchema({ generators: [formEntry, strictEntry], subjects })
  )
  const none = new Ajv({ strict: true }).compile(toConfigJsonSchema({ generators: [modelEntry], subjects }))
  const toConfig = (stack: unknown) => ({ settings: { enrichments: { _stack: stack } } })

  assertEquals(both(toConfig({ client: 'fetch', strict: true })), true)
  assertEquals(both(toConfig({ client: 3 })), false)
  assertEquals(both(toConfig({ strict: 'yes' })), false)
  assertEquals(none(toConfig({})), false)
})

Deno.test('include and skip refuse a generator or a subject that is not there', () => {
  const selects = (item: unknown): boolean =>
    [{ include: [item] }, { skip: [item] }].every(settings => validate({ settings }) === true)

  assertEquals(selects('@acme/gen-form'), true)
  assertEquals(selects('@acme/gen-from'), false)
  assertEquals(selects({ '@acme/gen-form': { '/pets': { post: ['main'] } } }), true)
  assertEquals(selects({ '@acme/gen-form': { '/pets': { delete: [] } } }), false)
  assertEquals(selects({ '@acme/gen-model': { Pets: [] } }), false)
})

Deno.test('a generator with no enrichments takes nothing, and can still be selected by subject', () => {
  const plainEntry: EnrichmentSource = {
    id: '@acme/gen-model',
    type: 'model',
    supportsVariant: () => false,
    toEnrichmentSchema: () => emptyEnrichmentSchema
  }
  const check = new Ajv({ strict: true }).compile(toConfigJsonSchema({ generators: [plainEntry], subjects }))

  assertEquals(check({ settings: { enrichments: { '@acme/gen-model': {} } } }), true)
  assertEquals(check({ settings: { enrichments: { '@acme/gen-model': { Pet: {} } } } }), false)
  assertEquals(check({ settings: { skip: [{ '@acme/gen-model': { Pet: [] } }] } }), true)
})

Deno.test('a scope that cannot be converted takes any value and does not stop the others', () => {
  const broken: EnrichmentSource = {
    ...modelEntry,
    toEnrichmentSchema: () =>
      v.object({
        subject: v.lazy((): v.GenericSchema => {
          throw new Error('no schema')
        })
      })
  }
  const check = new Ajv({ strict: true }).compile(
    toConfigJsonSchema({ generators: [broken, formEntry], subjects })
  )

  assertEquals(check({ settings: { enrichments: { '@acme/gen-model': { Pet: { main: { any: 1 } } } } } }), true)
  assertEquals(check({ settings: { enrichments: formAt({ title: 3 }) } }), false)
})

Deno.test('a `setting` keeps the description and the default that an editor shows', () => {
  // The trap: a `setting` gives the generator a `Maybe`, through a transform.
  // The schema must describe what the consumer writes, not what the generator gets.
  const settings = v.object({
    name: setting(v.pipe(v.string(), v.description('The name of the model.'))),
    depth: v.optional(v.number(), 3)
  })

  assertEquals(toPlainSchema(setting(settings)), {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The name of the model.' },
      depth: { type: 'number', default: 3 }
    },
    required: []
  })
})
