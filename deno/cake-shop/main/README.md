# Cake Shop Main

The API of a cake shop, as an OpenAPI document. It uses each part of OpenAPI
that Skmtc supports, and nothing else. Use it to compare what the generators
write, and as the input of their tests.

## The three documents

| File | OpenAPI | How it is made |
| --- | --- | --- |
| `main.3.1.json` | 3.1 | The source. Change the API here |
| `main.3.0.json` | 3.0 | Built: the source through `@skmtc/openapi-down-convert` |
| `main.3.2.json` | 3.2 | Built: the source with `main.3.2.additions.json` merged in |

```ts
import main from '@skmtc/cake-shop/main/3.1' with { type: 'json' }
```

After a change to the source or to the additions, run this command in
`deno/cake-shop`:

```bash
deno task build-main
```

The three say the same API, with these differences:

- 3.0 has no webhook, because 3.0 cannot say one.
- 3.0 has `nullable: true`, an `enum` of one value and one `example`. The
  source has the type `null`, `const` and a list of `examples`.
- 3.2 has two operations more (`searchCakes` with the method `query`, and
  `streamOrderEvents` with an `itemSchema`), and a tag with a `parent`.

## The API

18 component schemas, 13 operations and 1 webhook.

| Resource | Schemas | Operations |
| --- | --- | --- |
| Cakes | `Cake`, `Flavor`, `Money`, `Decoration`, `Topper`, `Inscription`, `CakePage`, `Category` | `listCakes`, `createCake`, `getCake`, `replaceCake`, `updateCake`, `deleteCake`, `getCakePhoto`, `uploadCakePhoto`, `listCategories` |
| Orders | `Order`, `NewOrder`, `OrderItem`, `OrderStatus`, `Priority`, `Pickup`, `Shipping` | `createOrder`, `getOrder`, `cancelOrder`, and the webhook `orderStatusChanged` |
| Customers | `Customer`, `Contact` | `getCustomer` |
| Errors | `Problem` | |

## Why each part is there

Each schema and each operation is there for one feature or more. `coverage.ts`
has the full list of features, with a check for each one.

| Part | The features that it has |
| --- | --- |
| `Cake` | formats, limits, a pattern, a default, `readOnly`, `writeOnly`, a deprecated property, a map, a property that can be null, an example |
| `Flavor`, `OrderStatus` | an enum of strings |
| `Priority` | an enum of integers |
| `Money` | an integer with the format `int64` |
| `Decoration` | a `oneOf` with a discriminator and a mapping |
| `Topper`, `Inscription` | one fixed value (`const`) |
| `Category` | a schema that refers to itself |
| `Customer` | an `allOf` that merges `Contact` and an object |
| `NewOrder`, `Order` | an `anyOf` (`Pickup` or `Shipping`), an array with a minimum |
| `Shipping` | an object in a property of an object |
| `listCakes` | parameters in the query and in a header, an array parameter with a style, a header on the response, a `default` response |
| `createCake` | a JSON body, a link from the response, OAuth 2 with a scope |
| `replaceCake` | a deprecated operation |
| `deleteCake` | a response with no body |
| `getCakePhoto` | a response that is a file |
| `uploadCakePhoto` | a multipart body with a file, an object schema with no component |
| `listCategories` | an operation that removes the security |
| `createOrder` | a parameter in a cookie, a response for a range of statuses, OpenID Connect |
| `cancelOrder` | a form body |
| `getCustomer` | a bearer token |
| `/cakes/{cakeId}` | a parameter for each operation of a path |

## The tests that define it

| Test | What it says |
| --- | --- |
| `main.test.ts` | The built documents are those that the source gives |
| `coverage.test.ts` | Each version has each feature that it can say, and no feature of another version |
| `core/parse/cakeShopMain.test.ts` | Core parses each version with no issue, and the shared parts parse to the same result |
| `core/parse/cakeShopCoverage.test.ts` | The parse result of each version has each feature of `coverage.ts` |
| `cli/lib/lint-cake-shop.test.ts` | `skmtc lint` has no result for a version, with `spectral:oas` and `skmtc:edge-cases` |

## Add a feature

1. Add the feature to `main.3.1.json`. If only 3.2 can say it, add it to
   `main.3.2.additions.json`.
2. Run `deno task build-main`.
3. Add an entry to `coverage.ts`.
4. Run the five tests. An issue from core or a lint result means that Skmtc
   does not support the feature in full. Such a feature goes to Cake Shop
   Enhanced, not here.
5. If `cakeShopCoverage.test.ts` fails for the new feature, look at the parse
   result. If core holds the feature in another form than the document, add
   a check of that form to `OTHER_FORM` in that test. If core does not hold
   it, core lost the feature: the feature goes to Cake Shop Enhanced.
