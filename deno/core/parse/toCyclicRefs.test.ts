import { assertEquals } from '@std/assert'
import { toCyclicRefPlaces, toCyclicRefs, toDocumentRefs } from '@/parse/toCyclicRefs.ts'

const toTree = () => ({ $ref: '#/components/schemas/Tree' })

const tree = '#/components/schemas/Tree'

// The pointer of each place a ref can be in a schema, so each can be asked
// for by itself.
const pointers = {
  inItems: `${tree}/properties/children/items`,
  inOneOf: `${tree}/properties/either/oneOf/0`,
  inPropertyNamedExample: `${tree}/properties/example`,
  inPropertyNamedProperties: '#/components/schemas/Branch/properties/properties',
  toLeaf: `${tree}/properties/leaf`,
  inExampleData: `${tree}/example`,
  inExtension: `${tree}/x-note`,
  inOperation: '#/paths/~1trees/get/responses/200/content/application~1json/schema'
}

const document = {
  openapi: '3.0.3',
  info: { title: 'Cyclic refs', version: '1.0.0' },
  paths: {
    '/trees': {
      get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: toTree() } } } } }
    }
  },
  components: {
    schemas: {
      Tree: {
        type: 'object',
        properties: {
          children: { type: 'array', items: toTree() },
          either: { oneOf: [{ $ref: '#/components/schemas/Branch' }, { type: 'string' }] },
          example: toTree(),
          leaf: { $ref: '#/components/schemas/Leaf' }
        },
        example: toTree(),
        'x-note': toTree()
      },
      Branch: { type: 'object', properties: { properties: toTree() } },
      Leaf: { type: 'string' }
    }
  }
}

Deno.test('toCyclicRefPlaces - a ref in items, in a oneOf list and in a property is in the cycle its target leads back to', () => {
  const { refs } = toCyclicRefPlaces(document)

  assertEquals(refs.has(pointers.inItems), true)
  assertEquals(refs.has(pointers.inOneOf), true)
})

// The trap: `example` and `properties` are keywords of a schema, and also
// names a property can have. Under `properties` each key is a name, so the
// schema under it is read like any other.
Deno.test('toCyclicRefPlaces - a property named like a keyword is a schema, not that keyword', () => {
  const { refs } = toCyclicRefPlaces(document)

  assertEquals(refs.has(pointers.inPropertyNamedExample), true)
  assertEquals(refs.has(pointers.inPropertyNamedProperties), true)
})

Deno.test('toCyclicRefPlaces - a ref whose target does not lead back is not in a cycle', () => {
  assertEquals(toCyclicRefPlaces(document).refs.has(pointers.toLeaf), false)
})

// `{ $ref }` in an example is data, and an extension is not read as a schema.
Deno.test('toCyclicRefPlaces - a $ref in example data or under an x- key is not a reference', () => {
  const { refs } = toCyclicRefPlaces(document)

  assertEquals(refs.has(pointers.inExampleData), false)
  assertEquals(refs.has(pointers.inExtension), false)
})

// An operation is not a schema that the cycle leads back to.
Deno.test('toCyclicRefPlaces - a ref from an operation into a cycle is not in the cycle', () => {
  assertEquals(toCyclicRefPlaces(document).refs.has(pointers.inOperation), false)
})

Deno.test('toCyclicRefPlaces - the steps lead from each pointer above a ref in a cycle down to it', () => {
  const { refs, steps } = toCyclicRefPlaces(document)

  assertEquals([...refs].sort(), [pointers.inPropertyNamedProperties, pointers.inItems, pointers.inOneOf, pointers.inPropertyNamedExample].sort())
  assertEquals(steps.get('#/components/schemas'), new Set(['Tree', 'Branch']))
  assertEquals(steps.get(`${tree}/properties`), new Set(['children', 'either', 'example']))
  assertEquals(steps.get(`${tree}/properties/either/oneOf`), new Set(['0']))
  assertEquals(steps.has('#/paths'), false)
})

Deno.test('toCyclicRefs - the $ref objects at the places in a cycle, in one read of the document', () => {
  const cyclic = toCyclicRefs(document)
  const { Tree, Branch } = document.components.schemas

  assertEquals(cyclic.has(Tree.properties.children.items), true)
  assertEquals(cyclic.has(Tree.properties.either.oneOf[0]), true)
  assertEquals(cyclic.has(Branch.properties.properties), true)
  assertEquals(cyclic.has(Tree.properties.leaf), false)
  assertEquals(cyclic.has(Tree.example), false)
})

// A recursive YAML anchor gives an object inside itself: the walk stops there.
Deno.test('toCyclicRefPlaces - an object that holds itself ends the walk, not the stack', () => {
  const looped: Record<string, unknown> = { type: 'object' }
  looped.properties = { next: toTree(), self: looped }
  const loopedList: unknown[] = [toTree()]
  loopedList.push(loopedList)

  const { refs } = toCyclicRefPlaces({
    openapi: '3.0.3',
    paths: { '/a': { get: { 'x-list': loopedList } } },
    components: { schemas: { Tree: looped } }
  })

  assertEquals([...refs], ['#/components/schemas/Tree/properties/next'])
})

// One object at three pointers, as a YAML alias gives it. Its ref is in a
// cycle only inside B, and at both of B's places, so the walk reads it at each.
Deno.test('toCyclicRefPlaces - an object shared by two places is walked at each', () => {
  const shared = { type: 'array', items: { $ref: '#/components/schemas/B' } }
  const { refs } = toCyclicRefPlaces({
    openapi: '3.0.3',
    paths: {},
    components: { schemas: { A: shared, B: { type: 'object', properties: { p: shared, q: shared } } } }
  })

  assertEquals([...refs], ['#/components/schemas/B/properties/p/items', '#/components/schemas/B/properties/q/items'])
})

Deno.test('toCyclicRefPlaces - a document with no components has no cyclic ref', () => {
  assertEquals(toCyclicRefPlaces({ openapi: '3.0.3', paths: { '/a': { get: { schema: toTree() } } } }).refs.size, 0)
  assertEquals(toCyclicRefPlaces(undefined).refs.size, 0)
})

// A deep target is read only if the walk of the document finds a ref to it,
// and here every such ref is inside a list. A key with `/` in it is escaped.
Deno.test('toCyclicRefPlaces - a ref to a deep target inside a list of the document is found', () => {
  const self = { $ref: '#/paths/~1a/get/parameters/0/schema' }
  const parameters = [{ name: 'q', in: 'query', schema: { type: 'array', items: self } }]
  const { refs, steps } = toCyclicRefPlaces({ openapi: '3.0.3', paths: { '/a': { get: { parameters } } } })

  assertEquals([...refs], ['#/paths/~1a/get/parameters/0/schema/items'])
  assertEquals(steps.get('#/paths'), new Set(['~1a']))
})

Deno.test('toCyclicRefPlaces - the refs of the document from a caller give the places that its own walk gives', () => {
  const given = toCyclicRefPlaces(document, toDocumentRefs(document))

  assertEquals(given, toCyclicRefPlaces(document))
  assertEquals(given.refs.size > 0, true)
})

Deno.test('toDocumentRefs - gives each ref of a document, also in data and in a list', () => {
  const self = { $ref: '#/paths/~1a/get/parameters/0/schema' }
  const parameters = [{ name: 'q', in: 'query', schema: { type: 'array', items: self, example: { $ref: 'data' } } }]

  assertEquals(toDocumentRefs({ openapi: '3.0.3', paths: { '/a': { get: { parameters } } } }), [self, { $ref: 'data' }])
})
