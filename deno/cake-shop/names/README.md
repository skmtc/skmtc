# Cake Shop Names

A valid document with the forms that are hard to render. Main shows what
Skmtc supports, and Full shows the edge cases that core decides. Names shows
what a generator must do with care: core parses each form with no issue, and
the form is still hard to write as code.

Use it to see what a generator writes for each form.

The document has more than names. Its forms are of these kinds:

| Kind                                   | Examples                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A name that is no name in code         | A property with the key `+1`, a tag with a space, a component with the key `2fa-method`           |
| A name that the language keeps         | A property with the key `class`, a model with the name `String`, a parameter with the name `body` |
| Two names that give one name           | The keys `bakerId` and `baker_id`, the tags `gift_cards` and `GiftCards`                          |
| A schema with no declaration           | A component that is a string, an array of itself, a union of two scalars                          |
| A value with its own text in a request | A date-time in a path, an array in a header, an object in the query                               |
| A response or a body that is no model  | A response that is an integer, a `2XX` range, a body of `application/merge-patch+json`            |

| File             | OpenAPI | Forms |
| ---------------- | ------- | ----- |
| `names.3.0.json` | 3.0     | 147   |
| `names.3.1.json` | 3.1     | 147   |
| `names.3.2.json` | 3.2     | 147   |

```ts
import names from '@skmtc/cake-shop/names/3.1' with { type: 'json' }
import { forms } from '@skmtc/cake-shop/names/forms'
import { toTaggedForms } from '@skmtc/cake-shop/names/tagged-forms'
```

Each document is built from `forms.ts`. The 3.0 document is the 3.1
document through `@skmtc/openapi-down-convert`. The 3.2 document is the 3.1
document with the version `3.2.0`. After a change to a form, run this command
in `deno/cake-shop`:

```bash
deno task build-names
```

## A form

A form is one entry of `forms.ts`. It has an `id`, what is in the document
(`title`), and why it needs care (`why`). Its place in the document has the
key `x-skmtc-form` with the `id`:

```json
"LinkedCake": {
  "x-skmtc-form": "property-keys-that-differ-only-in-a-symbol",
  "type": "object",
  "properties": {
    "@id": { "type": "string" },
    "id": { "type": "string" },
    "_id": { "type": "string" }
  }
}
```

| Form                   | Where it is                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A model form (77)      | A component schema, the `subject` of the form. The form can have more schemas that the subject refers to, or that refer to it |
| An operation form (70) | An operation. Its `operationId` is the `id` in camel case                                                                     |

A name in Names is the form, so the schemas keep their own names: the model
with the name `String` cannot have a prefix. Thus two forms cannot have a
schema of one name, and a test fails when they do.

Some forms need words of a language, and each language has its own words.
Such a form has the words of many languages in one place: the schema
`Keywords` has a property for each of 72 keywords. The list is not
complete for each language. Add a word that a generator fails on.

## What is not in Names

`forms.ts` has two more lists. They say where a form of the test documents
of the generators is, when it is not here.

| List            | What it has                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `formsInMain`   | A form that Cake Shop Main has, such as a map property. A plain part of OpenAPI that Skmtc supports is in Main |
| `formsNotValid` | A form that makes a document not valid, such as one parameter two times. `spectral:oas` has a result for it    |

A property with the key `const` is not in `Keywords`, and no schema has a
property with the key `$id`. `@skmtc/openapi-down-convert` reads such a key
as a keyword, and the 3.0 document loses the property (skmtc#734).
`names.test.ts` fails when the 3.0 document does not have each property of
the 3.1 document.

## The tests that define it

| Test                               | What it says                                                                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `names.test.ts`                    | The documents are built from the forms. Each form has an id, a place and schema names of its own. Each form has one tagged place in each document                     |
| `core/parse/cakeShopNames.test.ts` | Core parses each document with no issue, and keeps each schema and each operation                                                                                     |
| `cli/lib/lint-cake-shop.test.ts`   | `skmtc:edge-cases` has no result. `spectral:oas` has only the results of the test's list: an operation with no tag, and an operation whose only response is `default` |

The lint test does not count `oas3-unused-component`. Names is a list of
components, and no operation refers to a model form.

## Add a form

1. Make sure that the form is valid, that core reports no issue for it, and
   that Main does not have it. An issue from core means that it is an edge
   case: it goes to the edge case list and to Cake Shop Full.
2. Add an entry to `forms.ts`. Give each schema a name that no other form
   has.
3. Run `deno task build-names`, and then the three tests.
4. Change the numbers of forms in this file.
