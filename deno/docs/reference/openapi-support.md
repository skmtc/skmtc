<!--
  Keep this page true:
  - `deno task verify-docs` compares the three tables with the coverage list
    of Cake Shop Main (`cake-shop/main/coverage.ts`). A table has one row for
    each part of the list, with its versions, and no other row.
  - To add a part, add it to Cake Shop Main and to the coverage list first.
    `cake-shop/main/README.md` has the steps.
-->

# What Skmtc supports of OpenAPI

> The parts of OpenAPI 3.0, 3.1 and 3.2 that Skmtc reads with no loss, and
> where to see what each generator writes for them.

Skmtc reads an OpenAPI document into a model, and each generator writes
code from that model. This page lists the parts of OpenAPI that the model
keeps. For a part that is not plain, and that Skmtc reads with a loss or
does not read, see [OpenAPI edge cases](./openapi-edge-cases.md).

## What "supports" means

A part is on this page when these three things are true:

1. Skmtc parses it with no issue.
2. The model keeps it. A test writes the model back out as a document, and
   finds the part in that document.
3. `skmtc lint` has no result for it, with the rulesets `spectral:oas` and
   `skmtc:edge-cases`.

The tests run on Cake Shop Main, the example API of Skmtc. Main is one
document that has each part of this page, and nothing else. It is in the
package [`@skmtc/cake-shop`](https://jsr.io/@skmtc/cake-shop), in OpenAPI
3.0, 3.1 and 3.2:

```ts
import main from '@skmtc/cake-shop/main/3.1' with { type: 'json' }
```

This page says what the model keeps. It does not say what each generator
writes. A generator can leave a part out: for example, an SDK generator
can write no method for an operation whose body is not JSON. The README of
each generator states its limits. See
[What each generator writes](#what-each-generator-writes).

## Schemas

| Part of OpenAPI | Versions |
| --- | --- |
| A string with a format | 3.0, 3.1, 3.2 |
| A string with a length and a pattern | 3.0, 3.1, 3.2 |
| An integer, with a format | 3.0, 3.1, 3.2 |
| A number, with a format | 3.0, 3.1, 3.2 |
| A number with a minimum and a maximum | 3.0, 3.1, 3.2 |
| A boolean | 3.0, 3.1, 3.2 |
| An array, with limits | 3.0, 3.1, 3.2 |
| An array of unique items | 3.0, 3.1, 3.2 |
| An object in a property of an object | 3.0, 3.1, 3.2 |
| Required and optional properties | 3.0, 3.1, 3.2 |
| An enum of strings | 3.0, 3.1, 3.2 |
| An enum of integers | 3.0, 3.1, 3.2 |
| One fixed value | 3.1, 3.2 |
| An enum of one value | 3.0 |
| A value or null, with `nullable` | 3.0 |
| A value or null, with the type `null` | 3.1, 3.2 |
| A default | 3.0, 3.1, 3.2 |
| A property that only responses have | 3.0, 3.1, 3.2 |
| A property that only requests have | 3.0, 3.1, 3.2 |
| A deprecated property | 3.0, 3.1, 3.2 |
| A map from a string to a value | 3.0, 3.1, 3.2 |
| An `allOf` that merges a reference and an object | 3.0, 3.1, 3.2 |
| A `oneOf` with a discriminator and a mapping | 3.0, 3.1, 3.2 |
| An `anyOf` of references | 3.0, 3.1, 3.2 |
| A schema that refers to itself | 3.0, 3.1, 3.2 |
| An example on a schema | 3.0, 3.1, 3.2 |
| An object schema in a body, with no component | 3.0, 3.1, 3.2 |

## Operations

| Part of OpenAPI | Versions |
| --- | --- |
| A `get` operation | 3.0, 3.1, 3.2 |
| A `post` operation | 3.0, 3.1, 3.2 |
| A `put` operation | 3.0, 3.1, 3.2 |
| A `patch` operation | 3.0, 3.1, 3.2 |
| A `delete` operation | 3.0, 3.1, 3.2 |
| A `query` operation | 3.2 |
| A parameter in the path | 3.0, 3.1, 3.2 |
| A parameter in the query | 3.0, 3.1, 3.2 |
| A parameter in a header | 3.0, 3.1, 3.2 |
| A parameter in a cookie | 3.0, 3.1, 3.2 |
| A parameter for each operation of a path | 3.0, 3.1, 3.2 |
| An array parameter with a style | 3.0, 3.1, 3.2 |
| A JSON body | 3.0, 3.1, 3.2 |
| A multipart body with a file | 3.0, 3.1, 3.2 |
| A form body | 3.0, 3.1, 3.2 |
| A response that is a file | 3.0, 3.1, 3.2 |
| A response with no body | 3.0, 3.1, 3.2 |
| A `default` response | 3.0, 3.1, 3.2 |
| A response for a range of statuses | 3.0, 3.1, 3.2 |
| A header on a response | 3.0, 3.1, 3.2 |
| A link from a response to an operation | 3.0, 3.1, 3.2 |
| A deprecated operation | 3.0, 3.1, 3.2 |
| A stream of items | 3.2 |
| A webhook | 3.1, 3.2 |

## The document

| Part of OpenAPI | Versions |
| --- | --- |
| Tags with descriptions | 3.0, 3.1, 3.2 |
| A tag in another tag | 3.2 |
| A server with variables | 3.0, 3.1, 3.2 |
| A link to other documentation | 3.0, 3.1, 3.2 |
| Security for each operation | 3.0, 3.1, 3.2 |
| An operation that removes the security | 3.0, 3.1, 3.2 |
| An API key | 3.0, 3.1, 3.2 |
| A bearer token | 3.0, 3.1, 3.2 |
| OAuth 2 with scopes | 3.0, 3.1, 3.2 |
| OpenID Connect | 3.0, 3.1, 3.2 |

A part that is not in a table has no test here. This page does not say
that Skmtc supports it, and it does not say the opposite. Before you rely
on such a part, run
`skmtc lint` on your document with the ruleset `skmtc:edge-cases`, and
read the parse issues of a run.

## What each generator writes

The stock generators are in the repository
[skmtc-generators](https://github.com/skmtc/skmtc-generators). It has
three places that show the output of each generator:

| What you want to see | Where |
| --- | --- |
| The code for the parts of this page | The folder `cake-shop/` of the generator has its whole output for Cake Shop Main. Its README shows the code for two models, or for two operations |
| The code for each edge case | [`EDGE_CASES.md`](https://github.com/skmtc/skmtc-generators/blob/main/EDGE_CASES.md): a table of each generator by each edge case |
| The code for names and values that need care | [`NAMES.md`](https://github.com/skmtc/skmtc-generators/blob/main/NAMES.md): a table of each generator by each pattern of Cake Shop Names, such as a property with the key `class` |

## The three Cake Shop documents

| Document | What it has | Use it to |
| --- | --- | --- |
| Cake Shop Main | Each part of this page, and nothing else | See what Skmtc supports, and compare the generators |
| Cake Shop Full | Main, with one schema or operation more for each [edge case](./openapi-edge-cases.md) | See what Skmtc and each generator do with each edge case |
| Cake Shop Names | The valid patterns that are hard to write as code: names that are no names in code, names that clash, and values with their own text in a request | See what each generator does with each of those patterns |

Each is in `@skmtc/cake-shop`, in OpenAPI 3.0, 3.1 and 3.2.
