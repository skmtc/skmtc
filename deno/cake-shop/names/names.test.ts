import { assertEquals } from '@std/assert'
import { type Form, forms, formsInMain } from './forms.ts'
import { toNamesDocuments } from './toNamesDocuments.ts'
import { toTaggedForms } from './toTaggedForms.ts'

const VERSIONS = ['3.0', '3.1', '3.2']

const read = async (name: string): Promise<unknown> =>
  JSON.parse(await Deno.readTextFile(new URL(name, import.meta.url)))

/** The values that are in a list more than one time. */
const toRepeated = (values: string[]): string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index))
]

const toSchemaNames = (form: Form): string[] => Object.keys(form.schemas ?? {})

// A change to a form with no build leaves the documents behind.
Deno.test('the three documents of Names are built from the forms', async () => {
  const stale = []

  for (const [name, text] of Object.entries(toNamesDocuments())) {
    const onDisk = await Deno.readTextFile(new URL(name, import.meta.url))

    if (onDisk !== text) {
      stale.push(name)
    }
  }

  assertEquals(stale, [], 'Run "deno task build-names" in deno/cake-shop.')
})

Deno.test('each form has an id of its own', () => {
  assertEquals(toRepeated(forms.map(({ id }) => id)), [])
})

// Two forms with one schema name would merge into one schema, and one of the
// two forms would be lost.
Deno.test('each component schema is in one form only', () => {
  assertEquals(toRepeated(forms.flatMap(toSchemaNames)), [])
})

Deno.test('each operation form has a path and a method of its own', () => {
  const operations = forms.flatMap(form =>
    form.kind === 'operation' ? [`${form.method} ${form.path}`] : []
  )

  assertEquals(toRepeated(operations), [])
})

Deno.test('the subject of a model form is one of its schemas', () => {
  const wrong = forms
    .filter(form => form.kind === 'model' && !(form.subject in form.schemas))
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

// A form is in Main or in Names, and not in both.
Deno.test('a form that Main has is not a form of Names', () => {
  const ids = forms.map(({ id }) => id)

  assertEquals(
    formsInMain.filter(({ id }) => ids.includes(id)).map(({ id }) => id),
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
  Deno.test(`Names ${version} has one tagged schema or operation for each form`, async () => {
    const tagged = toTaggedForms(await read(`names.${version}.json`))

    assertEquals(tagged.map(({ id }) => id).sort(), forms.map(({ id }) => id).sort())
  })

  Deno.test(
    `Names ${version}: a model form is a component schema, and an operation form is an operation`,
    async () => {
      const tagged = toTaggedForms(await read(`names.${version}.json`))
      const places = Object.fromEntries(tagged.map(({ id, path }) => [id, path]))

      const expected = Object.fromEntries(
        forms.map(form => [
          form.id,
          form.kind === 'model'
            ? ['components', 'schemas', form.subject]
            : ['paths', form.path, form.method]
        ])
      )

      assertEquals(places, expected)
    }
  )
}
