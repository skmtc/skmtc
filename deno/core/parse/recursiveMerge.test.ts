/**
 * A schema that `allOf`s the schema it is in, where the merge follows each
 * `$ref` (`parse.intersections: 'merge'`): the parse ends, the recursive
 * position is a ref to the schema that it repeats, and a merge that needs its
 * own result is one short issue.
 */

import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import * as log from '@std/log'
import full30 from '@skmtc/cake-shop/full/3.0' with { type: 'json' }
import full31 from '@skmtc/cake-shop/full/3.1' with { type: 'json' }
import full32 from '@skmtc/cake-shop/full/3.2' with { type: 'json' }
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { SystemSettings } from '@/types/Settings.ts'
import { markPlannedParse, toDocumentSource } from '@/oas/document/documentSource.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })

/** A value without its `undefined` fields. */
const toWritten = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

type ParseArgs = {
  document: unknown
  system?: SystemSettings
  /** Parses as pass 1 of a run that gives files early, which builds each schema again when it is read. */
  planned?: boolean
}

const parse = ({ document, system, planned = false }: ParseArgs) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, 'the test document') },
    logger: new log.Logger('test', 'ERROR'),
    silent: true,
    system
  })

  if (planned) {
    markPlannedParse(context)
  }

  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  const { value } = parsed
  const source = toDocumentSource(value)

  const schemas: Record<string, unknown> = Object.fromEntries(
    value.components.toSchemasRefNames().flatMap(name => {
      const schema = source === undefined ? value.components.schemas[name] : source.toSchema(name)

      return schema === undefined ? [] : [[name, toWritten(toJsonSchema(schema, { resolve: false }))]]
    })
  )

  return {
    issues: context.issues,
    schemas,
    operations: value.operations.map(operation => toJsonSchema(operation, { resolve: false }))
  }
}

type ParseSchemasArgs = Omit<ParseArgs, 'document'> & {
  openapi: string
  schemas: Record<string, unknown>
  paths?: Record<string, unknown>
}

const parseSchemas = ({ openapi, schemas, paths = {}, ...rest }: ParseSchemasArgs) =>
  parse({ document: { openapi, info: { title: 't', version: '1' }, paths, components: { schemas } }, ...rest })

/** What `toJsonSchema` writes for an object with these properties. */
const parsedObject = (properties: Record<string, unknown>) => ({ ...toObject(properties), additionalProperties: false })

const merge: SystemSettings = { intersections: 'merge' }

const node = {
  Node: toObject({ self: { allOf: [ref('Node'), ref('Loop'), { type: 'object' }] } }),
  Loop: toObject({ x: ref('Node') })
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} merge: a property that allOfs its own schema is a model that refers to itself`, () => {
    const { schemas, issues } = parseSchemas({ openapi, schemas: node, system: merge })

    assertEquals(issues, [])
    assertEquals(schemas, {
      Node: parsedObject({ self: ref('Node_properties_self') }),
      Loop: parsedObject({ x: ref('Node') }),
      Node_properties_self: parsedObject({ self: ref('Node_properties_self'), x: ref('Node') })
    })
  })

  for (const intersections of ['cycles', 'all', undefined] as const) {
    Deno.test(`${openapi} ${intersections ?? 'the default'}: the same property keeps its refs in an intersection`, () => {
      const { schemas, issues } = parseSchemas({ openapi, schemas: node, system: { intersections } })

      assertEquals(issues, [])
      assertEquals(schemas.Node_properties_self, { allOf: [ref('Node'), ref('Loop'), { type: 'object', additionalProperties: false }] })
    })
  }

  Deno.test(`${openapi} merge: a schema built again is the schema that the parse gave`, () => {
    const schemas = { ...node, List: { type: 'array', items: { allOf: [ref('List'), { description: 'nested' }] } } }

    assertEquals(
      parseSchemas({ openapi, schemas, system: merge, planned: true }),
      parseSchemas({ openapi, schemas, system: merge })
    )
  })

  Deno.test(`${openapi} merge: an allOf that repeats a component's own refers to the component`, () => {
    const members = [ref('Base'), ref('Named')]
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: { Both: { allOf: members }, Base: toObject({ child: { allOf: members } }), Named: toObject({ name: text }) },
      system: merge
    })

    assertEquals(issues, [])
    assertEquals(schemas.Both, parsedObject({ child: ref('Both'), name: text }))
  })

  Deno.test(`${openapi} merge: a recursive array is a model, as nothing can hold it inline`, () => {
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: { List: { type: 'array', items: { allOf: [ref('List'), { description: 'nested' }] } } },
      system: merge
    })

    assertEquals(issues, [])
    assertEquals(schemas, {
      List: { type: 'array', items: ref('List_items') },
      List_items: { type: 'array', description: 'nested', items: ref('List_items') }
    })
  })

  Deno.test(`${openapi} merge: a union that takes in the keyword beside it is recursive too`, () => {
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: { Account: toObject({ parent: { type: 'object', nullable: true, anyOf: [ref('Account'), ref('Other')] } }), Other: toObject({ o: text }) },
      system: merge
    })

    assertEquals(issues, [])
    assertStringIncludes(JSON.stringify(schemas), '"parent":{"$ref":"#/components/schemas/Account_properties_parent"}')
  })

  Deno.test(`${openapi} merge: a property whose allOf merges to a recursive union is one model`, () => {
    // The union that the `allOf` of `p` merges to is found inside itself by the way of `q`, and `p` by its own way.
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: {
        A: toObject({
          r: toObject({
            p: { allOf: [ref('A'), ref('C'), { type: 'object' }] },
            q: { allOf: [ref('A'), ref('B'), ref('C')] }
          })
        }),
        B: { anyOf: [toObject({})], type: 'object' },
        C: ref('B')
      },
      system: merge
    })

    assertEquals(issues, [])
    assertEquals(Object.keys(schemas).filter(name => name.endsWith('_p')), ['A_properties_r_properties_p'])
  })

  Deno.test(`${openapi} merge: a recursive position that a $ref points at is known by that $ref`, () => {
    const $ref = '#/components/schemas/Node/properties/self'
    const { schemas, issues } = parseSchemas({ openapi, schemas: { ...node, Uses: toObject({ node: { $ref } }) }, system: merge })

    assertEquals(issues, [])
    assertEquals(schemas, {
      Node: parsedObject({ self: { $ref } }),
      Loop: parsedObject({ x: ref('Node') }),
      Uses: parsedObject({ node: { $ref } })
    })
  })

  Deno.test(`${openapi} merge: an operation's recursive allOf refers to one model`, () => {
    const schema = { allOf: [ref('Node'), { description: 'root' }] }
    const { schemas, operations, issues } = parseSchemas({
      openapi,
      schemas: { Node: toObject({ again: schema }) },
      paths: { '/node': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema } } } } } } },
      system: merge
    })

    assertEquals(issues, [])
    assertEquals(Object.keys(schemas).length, 3)
    assertEquals(operations.length, 1)
  })

  Deno.test(`${openapi} merge: many properties that allOf their own schema are one model each`, () => {
    // Parsed once for each order of the twelve, this would not return.
    const names = Array.from({ length: 12 }, (_, index) => `p${index}`)
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: { A: toObject(Object.fromEntries(names.map(name => [name, { allOf: [ref('A'), { description: name }] }]))) },
      system: merge
    })

    assertEquals(issues, [])
    assertEquals(Object.keys(schemas).length, 1 + names.length)
  })

  Deno.test(`${openapi} merge: a merge that needs its own result is one issue at the allOf, with its $ref`, () => {
    // `self` is Node with `self` narrowed, so the merge of `self` is part of the merge of `self`.
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: { Node: toObject({ self: { allOf: [ref('Node'), toObject({ self: { description: 'narrowed' } })] } }), Other: text },
      system: merge
    })

    assertEquals(
      issues.map(({ type, location }) => ({ type, location })),
      [{ type: 'INVALID_SCHEMA', location: 'TEST:components:schemas:Node:properties:self' }]
    )
    assertStringIncludes(issues[0]?.message ?? '', 'The allOf of "#/components/schemas/Node" is recursive')
    assertEquals(Object.keys(schemas), ['Other'])
  })

  Deno.test(`${openapi} merge: a union member whose merge needs its own result is reported, and not left out`, () => {
    const { issues } = parseSchemas({
      openapi,
      schemas: {
        Node: toObject({ self: { type: 'object', oneOf: [{ allOf: [ref('Node'), toObject({ self: { description: 'narrowed' } })] }, text] } })
      },
      system: merge
    })

    assertEquals(issues.length, 1)
    assertStringIncludes(issues[0]?.message ?? '', 'is recursive')
  })

  Deno.test(`${openapi} merge: a recursive schema that fails is one error, and no dangling ref`, () => {
    const { schemas, issues } = parseSchemas({
      openapi,
      schemas: {
        Node: { ...toObject({ self: { allOf: [ref('Node'), { description: 'self' }] } }), additionalProperties: { not: text } }
      },
      system: merge
    })

    assertEquals(new Set(issues.map(({ type }) => type)), new Set(['INVALID_SCHEMA']))
    assertEquals(schemas, {})
  })
}

for (const [version, document] of Object.entries({ '3.0': full30, '3.1': full31, '3.2': full32 })) {
  for (const intersections of ['merge', 'cycles', 'all'] as const) {
    Deno.test(`Cake Shop Full ${version} under ${intersections}: no part of the parse runs out of stack`, () => {
      const { schemas, issues } = parse({ document, system: { intersections } })

      assertEquals(issues.filter(({ message }) => message.includes('call stack')), [])
      assertEquals(issues.filter(({ location }) => location.length > 300), [])
      assert('EdgeCaseTypeBesideKeptRefToNullable' in schemas)
    })
  }
}
