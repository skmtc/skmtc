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
