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
