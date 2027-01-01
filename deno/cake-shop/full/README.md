# Cake Shop Full

Cake Shop Main with one site for each OpenAPI edge case that Skmtc decides.
Main shows what Skmtc supports. Full also shows where Skmtc reads a
document with a loss, or does not read a part of it.

Use it to see what core, `skmtc lint` and each generator do with each case.

## The three documents

| File | OpenAPI | Sites |
| --- | --- | --- |
| `full.3.0.json` | 3.0 | 52 |
| `full.3.1.json` | 3.1 | 49 |
| `full.3.2.json` | 3.2 | 50 |

```ts
import full from '@skmtc/cake-shop/full/3.1' with { type: 'json' }
```

Each document is built: the Main document of its version, and the sites of
`sites.ts`. A version has the sites of the cases that the edge case list
gives to that version. After a change to a site or to Main, run this command
in `deno/cake-shop`:

```bash
deno task build-full
```

## A site

A site is the smallest part of a document that has one case. It has the key
`x-skmtc-edge-case`, with the `id` of its case in `../edge-cases.json`:

```json
"EdgeCaseIntegerEnumOfStrings": {
  "x-skmtc-edge-case": "integer-enum-of-strings",
  "type": "integer",
  "enum": ["1", "2"]
}
```

| Case | Where its site is |
| --- | --- |
| A case of a schema | A component schema with the name `EdgeCase` and the id, such as `EdgeCaseIntegerEnumOfStrings` |
| `callbacks` | The operation `post /edge-cases/callbacks` |
| `additional-operations` | The path `/edge-cases/additional-operations` |
| `mutual-tls` | The security scheme `EdgeCaseMutualTls` |
| A case of the family `meaning-by-position` | The operation with the path `/edge-cases/` and the id, such as `post /edge-cases/read-only-in-request` |
| `request-and-response-forms` | The component schema `EdgeCaseRequestAndResponseForms`. The operation `post /edge-cases/request-and-response-forms` refers to it |
| `one-sided-component-used-without-side`, `required-of-one-sided-property-in-allof`, `one-sided-property-redeclared-in-allof`, `one-sided-discriminator` | A component schema with the name `EdgeCase` and the id. The operation with the path `/edge-cases/` and the id refers to it |

Some sites refer to a second schema. The schemas `EdgeCaseObj`,
`EdgeCaseOrNull` and `EdgeCaseNum` are for each site. A schema for one site
has the name of the site and then its own, such as
`EdgeCaseTypeBesideKeptRefToNullableLoop`.

No operation of Main refers to a site, so a site that core removes takes
nothing of Main with it.

## One source for the test and the document

`sites.ts` has each site once. Core's record test
(`core/parse/openapiEdgeCases.test.ts`) parses each site alone and states
the result. Full has the same sites in one document. So the test and the
document cannot say different things about a case.

## The tests that define it

| Test | What it says |
| --- | --- |
| `full.test.ts` | The documents are built from Main and the sites. Each case of the list has one site, and a version has a site for each of its cases. Each part of Main is in Full as Main has it |
| `core/parse/cakeShopFull.test.ts` | Core reports the issues of the list at each site, and no issue at another place. The part that is Main parses as Main does |
| `cli/lib/lint-cake-shop.test.ts` | Each result of `skmtc:edge-cases` is in a site. Each site has the result of its rule, and a case with no rule has none |

Two things that the tests allow:

- In 3.0, core reports each key beside a `$ref`. The tag of a site whose
  schema is a `$ref` is such a key, so core reports the tag too. The core
  test leaves that issue out.
- A site can have the result of a second rule. Example: a site with
  `nullable` has the result of `skmtc-nullable-in-3-1` in 3.1 and 3.2.

## Add a case

1. Add the entry to `../edge-cases.json`.
2. Add the site to `sites.ts`.
3. Add the case to the test file that the entry names. For a schema case
   that is `core/parse/openapiEdgeCases.test.ts`, with the result.
4. Run `deno task build-full`, and then the three tests.
