import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { RefName } from '@/types/RefName.ts'
import { collateExamples } from './collateExamples.ts'
import { OasComponents } from '../oas/components/Components.ts'
import { OasDocument } from '../oas/document/Document.ts'
import { OasInfo } from '../oas/info/Info.ts'
import { OasRef } from '../oas/ref/Ref.ts'
import { toOasParsedDocument } from '../types/SkmtcDocument.ts'
import { toRefParseContextStub } from '../test/mockParseContext.ts'
import { OasString } from '../oas/string/String.ts'
import { OasNumber } from '../oas/number/Number.ts'
import { OasInteger } from '../oas/integer/Integer.ts'
import { OasBoolean } from '../oas/boolean/Boolean.ts'
import { OasObject } from '../oas/object/Object.ts'
import { OasArray } from '../oas/array/Array.ts'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { OasUnion } from '../oas/union/Union.ts'
import { OasUnknown } from '../oas/unknown/Unknown.ts'
import type { OasSchema, OasFlatSchema } from '../oas/schema/Schema.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { withProtoAccessor } from '@/test/withProtoAccessor.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('collateExamples - gives nothing for an undefined schema', () => {
  const result = collateExamples({ objectSchema: undefined, depth: 0 })
  assertEquals(result, nothing)
})

Deno.test('collateExamples - the depth limit is 15, and a schema past it has no example', () => {
  const schema = new OasString({ ...fillers.OasString, example: new Present('test') })

  assertEquals(collateExamples({ objectSchema: schema, depth: 15 }), new Present('test'))
  assertEquals(collateExamples({ objectSchema: schema, depth: 16 }), nothing)
})

Deno.test('collateExamples - an object past the limit is left out, and its siblings stay', () => {
  const schema = new OasObject({
    ...fillers.OasObject,
    properties: {
      before: new OasInteger({ ...fillers.OasInteger, example: new Present(1) }),
      deep: toCyclicRef({ Deep: new OasObject({ ...fillers.OasObject, properties: { leaf: new OasString({ ...fillers.OasString, example: new Present('leaf') }) } }) }, 'Deep'),
      after: new OasInteger({ ...fillers.OasInteger, example: new Present(2) })
    }
  })

  assertEquals(collateExamples({ objectSchema: schema, depth: 14 }), new Present({ before: 1, after: 2 }))
  assertEquals(collateExamples({ objectSchema: schema, depth: 15 }), nothing)
})

Deno.test('collateExamples - array items and union members past the limit give no example', () => {
  const leaf = new OasString({ ...fillers.OasString, example: new Present('leaf') })

  assertEquals(
    collateExamples({ objectSchema: new OasArray({ ...fillers.OasArray, items: leaf }), depth: 15 }),
    nothing
  )
  assertEquals(
    collateExamples({ objectSchema: new OasUnion({ ...fillers.OasUnion, members: [leaf] }), depth: 15 }),
    nothing
  )
})

Deno.test('collateExamples - a union skips a member past the limit', () => {
  const leaf = new OasString({ ...fillers.OasString, example: new Present('leaf') })
  const deep = toCyclicRef({ Deep: new OasObject({ ...fillers.OasObject, properties: { leaf } }) }, 'Deep')
  const schema = new OasUnion({ ...fillers.OasUnion, members: [deep, leaf] })

  assertEquals(collateExamples({ objectSchema: schema, depth: 14 }), new Present('leaf'))
})

Deno.test('collateExamples - a ref whose target is past the limit gives no example', () => {
  const schemas: Record<string, OasSchema> = { Leaf: new OasString({ ...fillers.OasString, example: new Present('leaf') }) }

  assertEquals(collateExamples({ objectSchema: toCyclicRef(schemas, 'Leaf'), depth: 14 }), new Present('leaf'))
  assertEquals(
    collateExamples({ objectSchema: toCyclicRef(schemas, 'Leaf'), depth: 15 }),
    nothing
  )
})

Deno.test('collateExamples - an intersection keeps the members that are not past the limit', () => {
  const schema = new OasIntersection({
    ...fillers.OasIntersection,
    members: [
      new OasObject({ ...fillers.OasObject, properties: { leaf: new OasString({ ...fillers.OasString, example: new Present('leaf') }) } }),
      new OasObject({ ...fillers.OasObject, example: new Present({ kept: 'kept' }) })
    ]
  })

  assertEquals(collateExamples({ objectSchema: schema, depth: 15 }), new Present({ kept: 'kept' }))
  assertEquals(collateExamples({ objectSchema: schema, depth: 16 }), nothing)
})

/** Models `M1` to `M<length>`, each with an `id` and a ref to the next model in `next`. */
const toModelChain = (
  length: number,
  toNext: (ref: OasRef<'schema'>) => OasFlatSchema | OasRef<'schema'>
) => {
  const schemas: Record<string, OasSchema> = {}

  Array.from({ length }, (_, index) => index + 1).forEach(position => {
    const id = new OasString({ ...fillers.OasString, example: new Present(`${position}`) })

    schemas[`M${position}`] = new OasObject({
      ...fillers.OasObject,
      properties:
        position === length
          ? { id }
          : { id, next: toNext(toCyclicRef(schemas, `M${position + 1}`)) }
    })
  })

  return toCyclicRef(schemas, 'M1')
}

Deno.test('collateExamples - of 8 models nested directly, the last is left out', () => {
  const toExample = (position: number): unknown =>
    position === 7 ? { id: '7' } : { id: `${position}`, next: toExample(position + 1) }

  const result = collateExamples({ objectSchema: toModelChain(8, ref => ref), depth: 0 })

  assertEquals(result, new Present(toExample(1)))
})

Deno.test('collateExamples - of 6 models nested through arrays, the last is left out', () => {
  const toExample = (position: number): unknown =>
    position === 5 ? { id: '5' } : { id: `${position}`, next: [toExample(position + 1)] }

  const result = collateExamples({
    objectSchema: toModelChain(6, ref => new OasArray({ ...fillers.OasArray, items: ref })),
    depth: 0
  })

  assertEquals(result, new Present(toExample(1)))
})

Deno.test('collateExamples - returns string example', () => {
  const schema = new OasString({ ...fillers.OasString, example: new Present('john.doe@example.com') })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present('john.doe@example.com'))
})

Deno.test('collateExamples - returns number example', () => {
  const schema = new OasNumber({ ...fillers.OasNumber, example: new Present(42.5) })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present(42.5))
})

Deno.test('collateExamples - returns integer example', () => {
  const schema = new OasInteger({ ...fillers.OasInteger, example: new Present(123) })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present(123))
})

Deno.test('collateExamples - returns boolean example', () => {
  const schema = new OasBoolean({ ...fillers.OasBoolean, example: new Present(true) })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present(true))
})

Deno.test('collateExamples - returns unknown example', () => {
  const schema = new OasUnknown({ ...fillers.OasUnknown, example: new Present({ custom: 'data' }) })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present({ custom: 'data' }))
})

Deno.test('collateExamples - returns undefined when string has no example', () => {
  const schema = new OasString(fillers.OasString)
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, nothing)
})

Deno.test('collateExamples - collates object with properties', () => {
  const schema = new OasObject({
    ...fillers.OasObject,
    properties: {
      id: new OasInteger({ ...fillers.OasInteger, example: new Present(123) }),
      name: new OasString({ ...fillers.OasString, example: new Present('John Doe') }),
      email: new OasString({ ...fillers.OasString, example: new Present('john@example.com') })
    }
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present({
    id: 123,
    name: 'John Doe',
    email: 'john@example.com'
  }))
})

Deno.test('collateExamples - returns object example when provided', () => {
  const schema = new OasObject({
    ...fillers.OasObject,
    example: new Present({ preset: 'example' }),
    properties: {
      id: new OasInteger({ ...fillers.OasInteger, example: new Present(123) })
    }
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present({ preset: 'example' }))
})

Deno.test('collateExamples - returns undefined for empty object', () => {
  const schema = new OasObject({ ...fillers.OasObject, properties: {} })
  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, nothing)
})

Deno.test('collateExamples - returns undefined for object with no examples', () => {
  const schema = new OasObject({
    ...fillers.OasObject,
    properties: {
      name: new OasString(fillers.OasString),
      age: new OasInteger(fillers.OasInteger)
    }
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, nothing)
})

Deno.test('collateExamples - collates array example from items', () => {
  const schemas = {
    Item: new OasObject({
      ...fillers.OasObject,
      properties: {
        id: new OasInteger({ ...fillers.OasInteger, example: new Present(1) }),
        name: new OasString({ ...fillers.OasString, example: new Present('Item') })
      }
    })
  }
  const schema = new OasArray({ ...fillers.OasArray, items: toCyclicRef(schemas, 'Item') })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present([
    {
      id: 1,
      name: 'Item'
    }
  ]))
})

Deno.test('collateExamples - returns array example when provided', () => {
  const schema = new OasArray({
    ...fillers.OasArray,
    example: new Present(['preset', 'array']),
    items: new OasString({ ...fillers.OasString, example: new Present('item') })
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present(['preset', 'array']))
})

Deno.test('collateExamples - returns undefined for array with no item example', () => {
  const schema = new OasArray({
    ...fillers.OasArray,
    items: new OasString(fillers.OasString)
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, nothing)
})

Deno.test('collateExamples - returns first union member with example', () => {
  const schema = new OasUnion({
    ...fillers.OasUnion,
    members: [new OasString(fillers.OasString), new OasNumber({ ...fillers.OasNumber, example: new Present(99) }), new OasString({ ...fillers.OasString, example: new Present('text') })]
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present(99))
})

// The union that the parser makes from an `allOf` with a `oneOf` has the example written beside the `allOf`.
Deno.test('collateExamples - returns the own example of a union before those of its members', () => {
  const schema = new OasUnion({
    ...fillers.OasUnion,
    members: [new OasNumber({ ...fillers.OasNumber, example: new Present(99) }), new OasString(fillers.OasString)],
    example: new Present('own')
  })

  assertEquals(collateExamples({ objectSchema: schema, depth: 0 }), new Present('own'))
})

Deno.test('collateExamples - returns undefined for union with no examples', () => {
  const schema = new OasUnion({
    ...fillers.OasUnion,
    members: [new OasString(fillers.OasString), new OasNumber(fillers.OasNumber)]
  })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, nothing)
})

Deno.test('collateExamples - handles nested objects', () => {
  const schemas: Record<string, OasSchema> = {}

  schemas.Profile = new OasObject({ ...fillers.OasObject, properties: { name: new OasString({ ...fillers.OasString, example: new Present('John') }) } })
  schemas.User = new OasObject({ ...fillers.OasObject, properties: { profile: toCyclicRef(schemas, 'Profile') } })

  const schema = new OasObject({ ...fillers.OasObject, properties: { user: toCyclicRef(schemas, 'User') } })

  const result = collateExamples({ objectSchema: schema, depth: 0 })

  assertEquals(result, new Present({
    user: {
      profile: {
        name: 'John'
      }
    }
  }))
})

Deno.test('collateExamples - increments depth for nested structures', () => {
  const schemas = { Level1: new OasObject({ ...fillers.OasObject, properties: { level2: new OasString({ ...fillers.OasString, example: new Present('deep') }) } }) }
  const schema = new OasObject({ ...fillers.OasObject, properties: { level1: toCyclicRef(schemas, 'Level1') } })

  // The ref to `Level1` is one level, and `Level1` is the next: `level2` is three levels below `schema`.
  assertEquals(collateExamples({ objectSchema: schema, depth: 12 }), new Present({ level1: { level2: 'deep' } }))
  assertEquals(collateExamples({ objectSchema: schema, depth: 13 }), nothing)
})

/**
 * Reference cycles.
 *
 * Without the cycle guard, the example of a schema that reaches itself would
 * repeat the cycle until the depth limit, and a cycle of intersection members,
 * which add no depth, would not end. Cutting the cycle omits the recursive key.
 *
 * Found via skmtc-hub's docs viewer, where buddy-api's
 * `workspaces/:workspace_domain/variables/get` slice carries 52 component
 * schemas and 20 cycles, 18 of them variants pointing back at `TargetView`.
 */
const toCyclicRef = (schemas: Record<string, OasSchema>, name: string) => {
  const document = toOasParsedDocument(
    new OasDocument({
      openapi: '3.0.0',
      info: new OasInfo({ ...fillers.OasInfo, title: 'Cycles', version: '1.0.0' }),
      operations: [],
      components: new OasComponents({ schemas })
    })
  )

  return new OasRef<'schema'>(
    { $ref: `#/components/schemas/${name}`, refType: 'schema' },
    toRefParseContextStub(document)
  )
}

Deno.test('collateExamples - omits a directly self-referential property', () => {
  const schemas: Record<string, OasSchema> = {}
  schemas.Node = new OasObject({
    ...fillers.OasObject,
    properties: {
      label: new OasString({ ...fillers.OasString, example: new Present('root') }),
      get parent() {
        return toCyclicRef(schemas, 'Node')
      }
    }
  }) as OasSchema

  const result = collateExamples({
    objectSchema: toCyclicRef(schemas, 'Node'),
    depth: 0
  })

  assertEquals(result, new Present({ label: 'root' }))
})

Deno.test('collateExamples - omits a cycle that closes through a second schema', () => {
  const schemas: Record<string, OasSchema> = {}
  schemas.Hub = new OasObject({
    ...fillers.OasObject,
    properties: {
      name: new OasString({ ...fillers.OasString, example: new Present('hub') }),
      get variant() {
        return toCyclicRef(schemas, 'Variant')
      }
    }
  }) as OasSchema
  schemas.Variant = new OasObject({
    ...fillers.OasObject,
    properties: {
      kind: new OasString({ ...fillers.OasString, example: new Present('git') }),
      get hub() {
        return toCyclicRef(schemas, 'Hub')
      }
    }
  }) as OasSchema

  const result = collateExamples({
    objectSchema: toCyclicRef(schemas, 'Hub'),
    depth: 0
  })

  assertEquals(result, new Present({ name: 'hub', variant: { kind: 'git' } }))
})

Deno.test('collateExamples - omits a cycle that closes through an array', () => {
  const schemas: Record<string, OasSchema> = {}
  schemas.Tree = new OasObject({
    ...fillers.OasObject,
    properties: {
      label: new OasString({ ...fillers.OasString, example: new Present('branch') }),
      get children() {
        return new OasArray({ ...fillers.OasArray, items: toCyclicRef(schemas, 'Tree') })
      }
    }
  }) as OasSchema

  const result = collateExamples({
    objectSchema: toCyclicRef(schemas, 'Tree'),
    depth: 0
  })

  assertEquals(result, new Present({ label: 'branch' }))
})

/**
 * The guard is path-scoped, and this is what pins that. A global visited set
 * stops the cycles above just as well, and also drops the example for the
 * SECOND sibling use of a shared schema — quietly emptying samples on every
 * document that reuses a type.
 */
Deno.test('collateExamples - keeps the example at every sibling use of one schema', () => {
  const schemas: Record<string, OasSchema> = {
    Address: new OasObject({
      ...fillers.OasObject,
      properties: { street: new OasString({ ...fillers.OasString, example: new Present('1 High St') }) }
    }) as OasSchema
  }
  const order = new OasObject({
    ...fillers.OasObject,
    properties: {
      billing: toCyclicRef(schemas, 'Address'),
      shipping: toCyclicRef(schemas, 'Address')
    }
  })

  const result = collateExamples({
    objectSchema: order as OasSchema,
    depth: 0
  })

  assertEquals(result, new Present({
    billing: { street: '1 High St' },
    shipping: { street: '1 High St' }
  }))
})

/**
 * Falsy examples.
 *
 * `nothing` is the only value that means "no example". An example of `0`,
 * `false` or `''` is a value, and it stays wherever it sits.
 */
const falsyLeaves = (): Array<{ name: string; value: unknown; schema: OasFlatSchema }> => [
  { name: '0', value: 0, schema: new OasInteger({ ...fillers.OasInteger, example: new Present(0) }) },
  { name: 'false', value: false, schema: new OasBoolean({ ...fillers.OasBoolean, example: new Present(false) }) },
  { name: "''", value: '', schema: new OasString({ ...fillers.OasString, example: new Present('') }) }
]

Deno.test('collateExamples - a top-level schema with a falsy example gives it', () => {
  for (const { name, value, schema } of falsyLeaves()) {
    assertEquals(collateExamples({ objectSchema: schema, depth: 0 }), new Present(value), name)
  }
})

Deno.test('collateExamples - an object keeps a property whose example is falsy', () => {
  for (const { name, value, schema } of falsyLeaves()) {
    const objectSchema = new OasObject({ ...fillers.OasObject, properties: { count: schema } })

    assertEquals(collateExamples({ objectSchema, depth: 0 }), new Present({ count: value }), name)
  }
})

Deno.test('collateExamples - an array whose items have a falsy example gives it in an array', () => {
  for (const { name, value, schema } of falsyLeaves()) {
    const objectSchema = new OasArray({ ...fillers.OasArray, items: schema })

    assertEquals(collateExamples({ objectSchema, depth: 0 }), new Present([value]), name)
  }
})

Deno.test('collateExamples - a union gives the falsy example of its first member, not a later one', () => {
  for (const { name, value, schema } of falsyLeaves()) {
    const objectSchema = new OasUnion({
      ...fillers.OasUnion,
      members: [schema, new OasString({ ...fillers.OasString, example: new Present('later') })]
    })

    assertEquals(collateExamples({ objectSchema, depth: 0 }), new Present(value), name)
  }
})

Deno.test('collateExamples - a property or item with no example is still left out', () => {
  const objectSchema = new OasObject({
    ...fillers.OasObject,
    properties: {
      count: new OasInteger({ ...fillers.OasInteger, example: new Present(0) }),
      none: new OasString(fillers.OasString),
      list: new OasArray({ ...fillers.OasArray, items: new OasBoolean(fillers.OasBoolean) })
    }
  })
  const empty = new OasObject({
    ...fillers.OasObject,
    properties: { none: new OasString(fillers.OasString), other: new OasInteger(fillers.OasInteger) }
  })

  assertEquals(collateExamples({ objectSchema, depth: 0 }), new Present({ count: 0 }))
  assertEquals(collateExamples({ objectSchema: empty, depth: 0 }), nothing)
})

Deno.test('collateExamples - falsy examples in a nested object, behind a ref and in an array item', () => {
  const schemas: Record<string, OasSchema> = {
    Settings: new OasObject({
      ...fillers.OasObject,
      properties: {
        enabled: new OasBoolean({ ...fillers.OasBoolean, example: new Present(false) }),
        note: new OasString({ ...fillers.OasString, example: new Present('') })
      }
    })
  }
  schemas.Account = new OasObject({
    ...fillers.OasObject,
    properties: {
      count: new OasInteger({ ...fillers.OasInteger, example: new Present(0) }),
      settings: toCyclicRef(schemas, 'Settings')
    }
  })
  const objectSchema = new OasObject({
    ...fillers.OasObject,
    properties: {
      account: toCyclicRef(schemas, 'Account'),
      scores: new OasArray({ ...fillers.OasArray, items: new OasNumber({ ...fillers.OasNumber, example: new Present(0) }) }),
      items: new OasArray({ ...fillers.OasArray, items: toCyclicRef(schemas, 'Settings') })
    }
  })

  assertEquals(collateExamples({ objectSchema, depth: 0 }), new Present({
    account: { count: 0, settings: { enabled: false, note: '' } },
    scores: [0],
    items: [{ enabled: false, note: '' }]
  }))
})

/**
 * A `null` member example of an intersection.
 *
 * A value of an intersection matches every member, so the `null` of one
 * nullable member is no example of the whole when another member has one.
 */
const parseHolder = (openapi: string, cyc: Record<string, unknown>) => {
  const document: OpenAPIV3.Document = {
    openapi,
    info: { title: 'Intersection null', version: '1' },
    paths: {},
    components: {
      schemas: {
        Holder: {
          allOf: [
            { $ref: '#/components/schemas/Cyc' },
            { type: 'object', properties: { extra: { type: 'string', example: 'x' } } }
          ]
        },
        Cyc: { ...cyc, properties: { holder: { $ref: '#/components/schemas/Holder' } } }
      }
    }
  }
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))
  const holder = parsed.type === 'oas' ? parsed.value.components?.schemas?.['Holder' as RefName] : undefined

  assert(holder !== undefined, 'Holder did not parse')

  return holder
}

Deno.test('collateExamples - an intersection leaves out the null of a nullable member when another member has an example', () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ['3.0.3', { type: 'object', nullable: true, example: null }],
    ['3.1.0', { type: ['object', 'null'], examples: [null] }],
    ['3.2.0', { type: ['object', 'null'], examples: [null] }]
  ]

  for (const [openapi, cyc] of cases) {
    assertEquals(
      collateExamples({ objectSchema: parseHolder(openapi, cyc), depth: 0 }),
      // `Cyc` gives its own example, `null`, so it adds no `holder`.
      new Present({ extra: 'x' }),
      openapi
    )
  }
})

Deno.test('collateExamples - an intersection gives null only when no member has another example', () => {
  const nullObject = new OasObject({ ...fillers.OasObject, nullable: true, example: new Present(null) })
  const toExample = (members: OasSchema[]) =>
    collateExamples({ objectSchema: new OasIntersection({ ...fillers.OasIntersection, members }), depth: 0 })

  assertEquals(toExample([nullObject, new OasObject({ ...fillers.OasObject, example: new Present({ a: 1 }) })]), new Present({ a: 1 }))
  assertEquals(toExample([nullObject, new OasInteger({ ...fillers.OasInteger, example: new Present(0) })]), new Present(0))
  assertEquals(toExample([nullObject, new OasBoolean({ ...fillers.OasBoolean, example: new Present(false) })]), new Present(false))
  assertEquals(toExample([nullObject, new OasString({ ...fillers.OasString, example: new Present('') })]), new Present(''))
  assertEquals(toExample([nullObject, new OasString(fillers.OasString)]), new Present(null))
})

Deno.test('collateExamples - a merged intersection example keeps __proto__ as a key where the runtime has the accessor', () => {
  const { result, added } = withProtoAccessor(() => {
    const first = new OasObject({ ...fillers.OasObject, example: new Present(JSON.parse('{"__proto__":{"a":1},"name":"x"}')) })
    const second = new OasObject({ ...fillers.OasObject, example: new Present(JSON.parse('{"__proto__":{"a":2},"id":1}')) })

    return collateExamples({
      objectSchema: new OasIntersection({ ...fillers.OasIntersection, members: [first, second] }),
      depth: 0
    }).valueOr(undefined)
  })

  assert(isRecord(result), 'no merged example')
  // The keys of `Object.assign`, in order, and the last value wins.
  assertEquals(Object.keys(result), ['__proto__', 'name', 'id'])
  assertEquals(Object.getOwnPropertyDescriptor(result, '__proto__')?.value, { a: 2 })
  assertEquals(Object.getPrototypeOf(result), Object.prototype)
  assertEquals(added, [])
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
