import { assertEquals } from '@std/assert'
import { isSameSchema } from '@/parse/sameSchema.ts'

Deno.test('isSameSchema - `required` and `enum` are sets: the order and a duplicate change nothing', () => {
  assertEquals(isSameSchema({ required: ['a', 'b'] }, { required: ['b', 'a', 'a'] }), true)
  assertEquals(isSameSchema({ enum: ['red', 1, null] }, { enum: [null, 'red', 1, 'red'] }), true)
  assertEquals(isSameSchema({ required: ['a'] }, { required: ['a', 'b'] }), false)
  assertEquals(isSameSchema({ enum: ['1'] }, { enum: [1] }), false)
})

Deno.test('isSameSchema - a set in a schema below is a set too', () => {
  const toSchema = (required: string[]) => ({
    type: 'object',
    properties: { owner: { type: 'object', required } },
    items: { required },
    additionalProperties: { required },
    oneOf: [{ required }],
    allOf: [{ anyOf: [{ required }] }]
  })

  assertEquals(isSameSchema(toSchema(['a', 'b']), toSchema(['b', 'a'])), true)
  assertEquals(isSameSchema(toSchema(['a', 'b']), toSchema(['a'])), false)
})

Deno.test('isSameSchema - a list that is not a set keeps its order', () => {
  assertEquals(isSameSchema({ oneOf: [{ type: 'string' }, { type: 'number' }] }, { oneOf: [{ type: 'number' }, { type: 'string' }] }), false)
  assertEquals(isSameSchema({ default: { required: ['a', 'b'] } }, { default: { required: ['b', 'a'] } }), false)
  assertEquals(isSameSchema({ default: ['a', 'b'] }, { default: ['b', 'a'] }), false)
})

Deno.test('isSameSchema - examples are left out at each level', () => {
  const toSchema = (example?: string) => {
    const text = example === undefined ? { type: 'string' } : { type: 'string', example, examples: [example] }

    return {
      type: 'object',
      properties: { owner: { type: 'object', properties: { name: text } } },
      items: text,
      additionalProperties: text,
      not: text,
      prefixItems: [text],
      patternProperties: { '^x-': text },
      oneOf: [text],
      allOf: [{ anyOf: [text] }]
    }
  }

  assertEquals(isSameSchema(toSchema(), toSchema('a')), true)
  assertEquals(isSameSchema({ type: 'string', example: 'a' }, { type: 'string' }), true)
  // A property named `example` is a schema, and is compared.
  assertEquals(isSameSchema({ properties: { example: { type: 'string' } } }, { properties: {} }), false)
})

Deno.test('isSameSchema - a property with the name of a set keyword is a schema', () => {
  const toSchema = (type: string) => ({ properties: { required: { type }, enum: { type } } })

  assertEquals(isSameSchema(toSchema('string'), toSchema('string')), true)
  assertEquals(isSameSchema(toSchema('string'), toSchema('number')), false)
})

Deno.test('isSameSchema - the keys of a schema in any order, and no schema on one side', () => {
  assertEquals(isSameSchema({ type: 'string', format: 'date' }, { format: 'date', type: 'string' }), true)
  assertEquals(isSameSchema({ type: 'string' }, undefined), false)
})
