/**
 * Cake Shop Main is the document that uses each part of OpenAPI that Skmtc
 * supports, and nothing else (`@skmtc/cake-shop`). It has one form for each
 * of 3.0, 3.1 and 3.2, built from one source.
 *
 * A failure here means one of two things. Core now reports an issue for
 * something that Main has: then core lost a part of what it supports, or Main
 * got something that core does not support. Or the three forms no longer
 * parse to the same result: then one parser tree reads a shared part in
 * another way than the others.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import main30 from '@skmtc/cake-shop/main/3.0' with { type: 'json' }
import main31 from '@skmtc/cake-shop/main/3.1' with { type: 'json' }
import main32 from '@skmtc/cake-shop/main/3.2' with { type: 'json' }
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A parsed value without the example list of each schema. 3.0 has one
 * `example`, and 3.1 and 3.2 have a list: each parser keeps the first as
 * `example`, and only 3.1 and 3.2 have the list. That is the one difference
 * between the forms that is meant.
 *
 * Only a schema loses its `examples`: a list, or no value, in an object with a
 * `type`. The `examples` map of a media type or of a parameter stays, and so
 * does a property with the name `examples`: both are objects, not lists.
 */
const withoutExampleList = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(withoutExampleList)
  }

  if (!isRecord(value)) {
    return value
  }

  const kept = Object.entries(value).filter(
    ([key, child]) => !(key === 'examples' && 'type' in value && !isRecord(child))
  )

  return Object.fromEntries(kept.map(([key, child]) => [key, withoutExampleList(child)]))
}

const parse = (document: unknown, name: string) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, name) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  if (parsed.type !== 'oas') {
    throw new Error('Expected an OpenAPI document')
  }

  return {
    issues: context.issues.map(({ level, type, message }) => `${level} ${type}: ${message}`),
    schemas: Object.fromEntries(
      Object.entries(parsed.value.components.schemas).map(([name, schema]) => [
        name,
        withoutExampleList(toJsonSchema(schema, { resolve: false }))
      ])
    ),
    operations: Object.fromEntries(
      parsed.value.operations.map(operation => [
        `${operation.method} ${operation.path}`,
        withoutExampleList(toJsonSchema(operation))
      ])
    )
  }
}

const documents = {
  '3.0': parse(main30, 'main.3.0.json'),
  '3.1': parse(main31, 'main.3.1.json'),
  '3.2': parse(main32, 'main.3.2.json')
}

for (const [version, { issues }] of Object.entries(documents)) {
  Deno.test(`Cake Shop Main ${version} parses with no issue`, () => {
    assertEquals(issues, [])
  })
}

// The parser makes a component of each inline schema, so a form with more
// operations has more schemas. 3.0 has no webhooks, and 3.2 has two operations
// more. Each form is compared on the schemas of the form with fewer.
Deno.test('the schemas that the three forms share parse to the same result', () => {
  for (const name of Object.keys(documents['3.0'].schemas)) {
    assertEquals(documents['3.0'].schemas[name], documents['3.1'].schemas[name], name)
  }

  for (const name of Object.keys(documents['3.1'].schemas)) {
    assertEquals(documents['3.2'].schemas[name], documents['3.1'].schemas[name], name)
  }
})

// A component that a request and a response share, with a `readOnly` or a
// `writeOnly` property, is there as its request form and its response form.
Deno.test('each component schema of the source is a schema of each form, or its two forms are', () => {
  const declared = Object.keys(main31.components.schemas)

  for (const { schemas } of Object.values(documents)) {
    const split = declared.filter(name => !(name in schemas))

    assertEquals(split, ['Cake'])
    assertEquals(
      split.filter(name => !(`${name}Request` in schemas && `${name}Response` in schemas)),
      []
    )
  }
})

Deno.test('the operations that the three forms share parse to the same result', () => {
  const shared = Object.keys(documents['3.1'].operations)

  for (const key of shared) {
    assertEquals(documents['3.0'].operations[key], documents['3.1'].operations[key], key)
    assertEquals(documents['3.2'].operations[key], documents['3.1'].operations[key], key)
  }
})

// The test above reads the operations of the 3.1 form. An operation that only
// the 3.0 form has, such as a path that the down-converter changed, is found
// here.
Deno.test('the 3.0 form has no operation that the 3.1 form does not have', () => {
  const only = Object.keys(documents['3.0'].operations).filter(
    key => !(key in documents['3.1'].operations)
  )

  assertEquals(only, [])
})

Deno.test('the 3.2 form has the operations that only 3.2 can say', () => {
  const only = Object.keys(documents['3.2'].operations).filter(
    key => !(key in documents['3.1'].operations)
  )

  assertEquals(only.sort(), ['get /orders/{orderId}/events', 'query /cakes/search'])
})
