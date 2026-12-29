import { assertEquals } from '@std/assert'
import { type Pattern, patterns, patternsInMain } from './patterns.ts'
import { toNamesDocuments } from './toNamesDocuments.ts'
import { toTaggedPatterns } from './toTaggedPatterns.ts'

const VERSIONS = ['3.0', '3.1', '3.2']

const read = async (name: string): Promise<unknown> =>
  JSON.parse(await Deno.readTextFile(new URL(name, import.meta.url)))

/** The values that are in a list more than one time. */
const toRepeated = (values: string[]): string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index))
]

const toSchemaNames = (pattern: Pattern): string[] => Object.keys(pattern.schemas ?? {})

// A change to a pattern with no build leaves the documents behind.
Deno.test('the three documents of Names are built from the patterns', async () => {
  const stale = []

  for (const [name, text] of Object.entries(toNamesDocuments())) {
    const onDisk = await Deno.readTextFile(new URL(name, import.meta.url))

    if (onDisk !== text) {
      stale.push(name)
    }
  }

  assertEquals(stale, [], 'Run "deno task build-names" in deno/cake-shop.')
})

Deno.test('each pattern has an id of its own', () => {
  assertEquals(toRepeated(patterns.map(({ id }) => id)), [])
})

// Two patterns with one schema name would merge into one schema, and one of the
// two patterns would be lost.
Deno.test('each component schema is in one pattern only', () => {
  assertEquals(toRepeated(patterns.flatMap(toSchemaNames)), [])
})

Deno.test('each operation pattern has a path and a method of its own', () => {
  const operations = patterns.flatMap(pattern =>
    pattern.kind === 'operation' ? [`${pattern.method} ${pattern.path}`] : []
  )

  assertEquals(toRepeated(operations), [])
})

// The path template of OpenAPI 3.2: a literal part has only the signs of `pchar`
// (RFC 3986), so it has no `?`, `#` or space. `*` is one of the signs.
Deno.test('the literal parts of each path have only the signs that OpenAPI 3.2 permits', () => {
  const literal = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2})*$/

  const wrong = patterns.flatMap(pattern =>
    pattern.kind === 'operation' && !literal.test(pattern.path.replace(/\{[^{}]+\}/g, ''))
      ? [pattern.path]
      : []
  )

  assertEquals(wrong, [])
})

Deno.test('the subject of a model pattern is one of its schemas', () => {
  const wrong = patterns
    .filter(pattern => pattern.kind === 'model' && !(pattern.subject in pattern.schemas))
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

// A pattern is in Main or in Names, and not in both.
Deno.test('a pattern that Main has is not a pattern of Names', () => {
  const ids = patterns.map(({ id }) => id)

  assertEquals(
    patternsInMain.filter(({ id }) => ids.includes(id)).map(({ id }) => id),
    []
  )
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The keys of each `properties` map of a document, by the place of the map. */
const toPropertyKeys = (value: unknown, path: string[] = []): Record<string, string[]> => {
  if (Array.isArray(value)) {
    return Object.assign(
      {},
      ...value.map((item, index) => toPropertyKeys(item, [...path, `${index}`]))
    )
  }

  if (!isRecord(value)) {
    return {}
  }

  const own = isRecord(value.properties)
    ? { [path.join('/')]: Object.keys(value.properties).sort() }
    : {}

  return Object.assign(
    own,
    ...Object.entries(value).map(([key, child]) => toPropertyKeys(child, [...path, key]))
  )
}

// The 3.0 document is the 3.1 document through a converter. The converter
// read a property key as a keyword, and removed the property (skmtc#734).
Deno.test('the 3.0 document has each property of the 3.1 document', async () => {
  const schemas30 = toPropertyKeys(await read('names.3.0.json'))
  const schemas31 = toPropertyKeys(await read('names.3.1.json'))

  assertEquals(schemas30, schemas31)
})

for (const version of VERSIONS) {
  Deno.test(`Names ${version} has one tagged schema or operation for each pattern`, async () => {
    const tagged = toTaggedPatterns(await read(`names.${version}.json`))

    assertEquals(tagged.map(({ id }) => id).sort(), patterns.map(({ id }) => id).sort())
  })

  Deno.test(
    `Names ${version}: a model pattern is a component schema, and an operation pattern is an operation`,
    async () => {
      const tagged = toTaggedPatterns(await read(`names.${version}.json`))
      const places = Object.fromEntries(tagged.map(({ id, path }) => [id, path]))

      const expected = Object.fromEntries(
        patterns.map(pattern => [
          pattern.id,
          pattern.kind === 'model'
            ? ['components', 'schemas', pattern.subject]
            : ['paths', pattern.path, pattern.method]
        ])
      )

      assertEquals(places, expected)
    }
  )
}
