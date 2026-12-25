import { assert, assertEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { RefName } from '@/types/RefName.ts'
import { withProtoAccessor } from '@/test/withProtoAccessor.ts'

/**
 * A document with `__proto__` as a key of each record the parse builds from a
 * name: component schemas, parameters, responses, headers, examples, links
 * and security schemes, the headers, links and content of a response, the
 * examples of a media type, the properties of a schema and of an `allOf`
 * member. `JSON.parse` keeps `__proto__` as an own key, as a document read
 * from a file does.
 */
const toDocumentText = (openapi: string) => `{
  "openapi": "${openapi}",
  "info": { "title": "T", "version": "1" },
  "paths": {
    "/pets": { "get": {
      "parameters": [{ "name": "q", "in": "query", "schema": { "type": "string" } }],
      "responses": { "200": {
        "description": "ok",
        "headers": { "__proto__": { "schema": { "type": "string" } } },
        "links": { "__proto__": { "operationId": "a" } },
        "content": {
          "__proto__": { "schema": { "type": "string" } },
          "application/json": {
            "schema": { "$ref": "#/components/schemas/Pet" },
            "examples": { "__proto__": { "value": 1 } }
          }
        }
      } }
    } }
  },
  "components": {
    "schemas": {
      "__proto__": { "type": "object" },
      "Pet": { "type": "object", "properties": { "__proto__": { "type": "string" }, "name": { "type": "string" } } },
      "Merged": { "allOf": [
        { "type": "object", "properties": { "name": { "type": "string" } } },
        { "type": "object", "properties": { "__proto__": { "type": "string" }, "type": { "type": "integer" } } }
      ] }
    },
    "parameters": { "__proto__": { "name": "p", "in": "query", "schema": { "type": "string" } } },
    "responses": { "__proto__": { "description": "r" } },
    "headers": { "__proto__": { "schema": { "type": "string" } } },
    "examples": { "__proto__": { "value": 1 } },
    "links": { "__proto__": { "operationId": "a" } },
    "securitySchemes": { "__proto__": { "type": "http", "scheme": "bearer" } }
  }
}`

type NamedRecord = Readonly<Record<string, unknown>> | undefined

/** Each record of the parsed document that has a key `__proto__`, by a label. */
const toRecords = (openapi: string): Record<string, NamedRecord> => {
  const context = new ParseContext({
    input: { type: 'oas', value: JSON.parse(toDocumentText(openapi)) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas', 'not an OAS document')

  const { components, operations } = parsed.value
  const [operation] = operations
  const response = operation?.responses['200']
  const resolved = response?.resolve()
  const mediaType = resolved?.content?.['application/json']
  const pet = components?.schemas['Pet' as RefName]
  const merged = components?.schemas['Merged' as RefName]

  return {
    'components.schemas': components?.schemas,
    'components.parameters': components?.parameters,
    'components.responses': components?.responses,
    'components.headers': components?.headers,
    'components.examples': components?.examples,
    'components.links': components?.links,
    'components.securitySchemes': components?.securitySchemes,
    'response.headers': resolved?.headers,
    'response.links': resolved?.links,
    'response.content': resolved?.content,
    'mediaType.examples': mediaType?.examples,
    'Pet.properties': pet?.type === 'object' ? pet.properties : undefined,
    'Merged.properties': merged?.type === 'object' ? merged.properties : undefined
  }
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(
    `ParseContext - ${openapi} keeps __proto__ as an own key of each record where the runtime has the accessor`,
    async t => {
      const { result: records, added } = withProtoAccessor(() => toRecords(openapi))

      for (const [label, record] of Object.entries(records)) {
        await t.step(label, () => {
          assert(record !== undefined, `${label} did not parse`)
          assert(Object.hasOwn(record, '__proto__'), `${label} has no own __proto__`)
          assertStrictEquals(Object.getPrototypeOf(record), Object.prototype)
        })
      }

      await t.step('Object.prototype gains no key', () => {
        assertEquals(added, [])
      })
    }
  )
}
