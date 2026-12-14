import { assertEquals } from '@std/assert'
import main30 from './main.3.0.json' with { type: 'json' }
import main31 from './main.3.1.json' with { type: 'json' }
import main32 from './main.3.2.json' with { type: 'json' }
import { features, toNodes } from './coverage.ts'

const documents = {
  '3.0': toNodes(main30),
  '3.1': toNodes(main31),
  '3.2': toNodes(main32)
}

Deno.test('each feature has an id of its own', () => {
  const ids = features.map(({ id }) => id)

  assertEquals(ids.length, new Set(ids).size)
})

for (const version of ['3.0', '3.1', '3.2'] as const) {
  Deno.test(`Cake Shop Main ${version} has each feature of its version`, () => {
    const missing = features
      .filter(({ versions }) => versions.includes(version))
      .filter(feature => !feature.has(documents[version]))
      .map(({ id }) => id)

    assertEquals(missing, [])
  })

  // A feature that a version cannot say must not be in the list of that
  // version by accident: the list is what the capabilities page shows.
  Deno.test(`Cake Shop Main ${version} has no feature of another version`, () => {
    const extra = features
      .filter(({ versions }) => !versions.includes(version))
      .filter(feature => feature.has(documents[version]))
      .map(({ id }) => id)

    assertEquals(extra, [])
  })
}

const hasFeature = (id: string, document: unknown) => {
  const feature = features.find(candidate => candidate.id === id)

  if (feature === undefined) {
    throw new Error(`No feature ${id}`)
  }

  return feature.has(toNodes(document))
}

// An `apiKey` security scheme has `in` and `name`, as a parameter has. Main
// has one in a header, so a check that took it for a parameter would pass
// after the header parameter of `listCakes` is gone.
Deno.test('a security scheme is not a parameter', () => {
  const toDocument = (place: string) => ({
    components: { securitySchemes: { Key: { type: 'apiKey', name: 'key', in: place } } }
  })

  assertEquals(hasFeature('header-parameter', toDocument('header')), false)
  assertEquals(hasFeature('query-parameter', toDocument('query')), false)
  assertEquals(hasFeature('cookie-parameter', toDocument('cookie')), false)
})

Deno.test('Main without its header parameter does not have the feature', () => {
  const { parameters, ...listCakes } = main31.paths['/cakes'].get
  const without = {
    ...main31,
    paths: {
      ...main31.paths,
      '/cakes': {
        ...main31.paths['/cakes'],
        get: { ...listCakes, parameters: parameters.filter(({ in: place }) => place !== 'header') }
      }
    }
  }

  assertEquals(hasFeature('header-parameter', main31), true)
  assertEquals(hasFeature('header-parameter', without), false)
})

Deno.test('a component parameter is a parameter', () => {
  const document = { components: { parameters: { Trace: { name: 'X-Trace', in: 'header' } } } }

  assertEquals(hasFeature('header-parameter', document), true)
})
