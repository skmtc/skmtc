import { assertEquals, assertStrictEquals, assertThrows } from '@std/assert'
import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import { findUnknownKeys } from '@/enrichments/findUnknownKeys.ts'
import { setting } from '@/enrichments/setting.ts'
import { type EnrichmentSource, toEnrichmentFields } from '@/enrichments/toEnrichmentDescriptor.ts'
import { validateConfig } from '@/enrichments/validateConfig.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { lensInputModuleType, moduleSelect } from '@/types/ModuleSelect.ts'
import * as v from 'valibot'

const title = v.pipe(v.string(), v.title('Heading'))
const layout = v.picklist(['stacked', 'inline'])
const field = v.object({ input: moduleSelect(lensInputModuleType) })

const schema = v.object({
  subject: setting(
    v.object({ title: setting(title), layout: setting(layout), fields: setting(v.array(field)) })
  ),
  generator: setting(v.object({ strict: setting(v.boolean()), size: v.optional(v.number(), 3) })),
  stack: v.undefined()
})

/** The same schema, with each setting written as `v.optional`. */
const plain = v.object({
  subject: v.optional(
    v.object({ title: v.optional(title), layout: v.optional(layout), fields: v.optional(v.array(field)) })
  ),
  generator: v.optional(v.object({ strict: v.optional(v.boolean()), size: v.optional(v.number(), 3) })),
  stack: v.undefined()
})

/** `true` when the two types are the same. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

const nested = v.object({ subject: setting(v.object({ name: setting(v.string()) })) })

Deno.test('setting - the input type is the one of v.optional, the output is a Maybe at each level', () => {
  type Name = { name: Maybe<string> }

  const sameInput: Same<v.InferInput<typeof schema>, v.InferInput<typeof plain>> = true
  const sameOutput: Same<v.InferOutput<typeof nested>, { subject: Maybe<Name> }> = true

  assertEquals([sameInput, sameOutput], [true, true])
})

// The trap: `v.object` does not run the schema of an absent `v.optional` key,
// so a transform alone gives `undefined`.
Deno.test('setting - a key that is left out is nothing, at each level', () => {
  assertStrictEquals(v.parse(nested, {}).subject, nothing)
  assertStrictEquals(v.parse(nested, { subject: undefined }).subject, nothing)
  assertEquals(v.parse(nested, { subject: {} }), { subject: new Present({ name: nothing }) })
})

Deno.test('setting - a value is a Present, and false, 0 and an empty text are values', () => {
  assertEquals(v.parse(nested, { subject: { name: 'pet' } }), {
    subject: new Present({ name: new Present('pet') })
  })
  assertEquals(v.parse(setting(v.boolean()), false), new Present(false))
  assertEquals(v.parse(setting(v.number()), 0), new Present(0))
  assertEquals(v.parse(setting(v.string()), ''), new Present(''))
})

Deno.test('setting - a value of the wrong type is refused, and null is not an absent value', () => {
  assertThrows(() => v.parse(nested, { subject: { name: 1 } }))
  assertThrows(() => v.parse(nested, { subject: null }))
})

Deno.test('setting - the form descriptor is the one of v.optional', () => {
  assertEquals(toEnrichmentFields(schema), toEnrichmentFields(plain))
})

Deno.test('setting - an unknown key and a wrong value are found as with v.optional', () => {
  const value = { subject: { titel: 'A', fields: [{ inptu: 1 }] }, generator: { strct: true } }

  assertEquals(findUnknownKeys(schema, value), findUnknownKeys(plain, value))
  assertEquals(findUnknownKeys(schema, value).length, 3)

  const toSource = (toEnrichmentSchema: () => v.GenericSchema): EnrichmentSource => ({
    id: 'gen-form',
    type: 'model',
    supportsVariant: () => false,
    toEnrichmentSchema
  })
  const enrichments = { 'gen-form': { _generator: { strict: 'yes' }, Pet: { main: { title: 1 } } } }
  const issues = validateConfig(enrichments, [toSource(() => schema)])

  assertEquals(issues, validateConfig(enrichments, [toSource(() => plain)]))
  assertEquals(issues.length, 2)
})

Deno.test('setting - parsed values compare by content, and are written as the settings file has them', () => {
  const stack = undefined
  const value = { subject: { title: 'A' }, generator: {}, stack }
  const parsed = v.parse(schema, value)

  assertEquals(isDeepEqual(parsed, v.parse(schema, value)), true)
  assertEquals(isDeepEqual(parsed, v.parse(schema, { subject: { title: 'B' }, generator: {}, stack })), false)
  assertEquals(isDeepEqual(parsed, v.parse(schema, { subject: {}, generator: {}, stack })), false)
  assertEquals(JSON.parse(JSON.stringify(parsed)), { subject: { title: 'A' }, generator: { size: 3 } })
})
