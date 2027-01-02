# @skmtc/cake-shop

The Cake Shop documents, and the list of OpenAPI edge cases that Skmtc
decides.

This package is on JSR, so that the generators in `skmtc/skmtc-generators`
can run on the Cake Shop documents. The plan is
`notes/plan-2026-12-14-cake-shop.md` in the `skmtc/skmtc` repository.

## The edge case list

`edge-cases.json` has one entry for each place where an OpenAPI document is
not plain and core's parser has an answer. `edgeCases.ts` exports the list
with its type.

```ts
import { edgeCases } from '@skmtc/cake-shop/edge-cases'
```

| Field | Contents |
| --- | --- |
| `id` | The name of the case |
| `family` | The question that the case asks, which other cases can ask in another form |
| `rule` | The rule of `skmtc:edge-cases` that finds the case, or `null` |
| `withoutRule` | Why no rule finds the case. `null` when the case has a rule |
| `title` | The case in a few words |
| `versions` | The OpenAPI versions that have the case |
| `rules` | What the OpenAPI specification says |
| `practice` | What the authors of documents mean |
| `reading` | Which of the two core follows: `rules`, `practice`, `neither` or `undecided` |
| `handling` | Where the case is handled, or `null` while the reading is `undecided` |
| `issues` | The types of the parse issues that core reports |
| `documents` | How many of 1,981 real documents have the case, or `null` |
| `ticket` | The ticket that can change the reading, or `null`. An entry of each reading can have one |
| `test` | The test file of core that states what core does |

Two cases can have one rule. Example: four cases of a `type` beside one
`$ref` have the rule `skmtc-type-beside-single-ref`.

### Where a case is handled

`handling.route` is one of these:

| Route | Meaning |
| --- | --- |
| `parser` | What core does by default is the answer. A user does nothing |
| `setting` | What core does by default loses a part of the document. The parse setting in `handling.setting` changes what core does, so that the part stays |
| `overlay` | The document is changed before the parse. `handling.overlay` is the path of an example overlay |
| `generator` | A generator or an enrichment decides |
| `none` | Decided to stay as it is. Core reports the case, or leaves the part out |

When an OpenAPI document gives a result that you did not expect:

1. Find the case in the list and in the rules of `skmtc lint`.
2. If it is not there, add the entry and the rule. A rule finds a form of
   the document and names its case. Its message describes the case: what
   the document has, why that is a case, and what the author can change.
   A message says what Skmtc does only when released core does it. A rule
   does not calculate what the parser does with one document.
3. Then decide what the parser does with the case. Until that decision,
   the entry has the reading `undecided` and a ticket.

To choose a route for a new case:

1. The parser gets a case where one reading is right for each document.
   That reading is the rules. It is practice only when the meaning is
   clear and the case is common in real documents.
2. A parse setting gets a case where the default loses a part of the
   document, and some users want to keep that part.
3. An overlay gets a case with a clear meaning and a poor form, in a small
   number of documents.
4. A generator gets a case whose answer depends on the output.
5. Each other case gets `none`.

A parse setting can give another result for a case of the parser.
Example: `intersections: all` for `allof-one-member-allows-null`. The route
of the case stays `parser`, because the default is the answer.

## Where to read the cases

- [OpenAPI edge cases](https://docs.skmtc.dev/docs/openapi-edge-cases) has
  an entry for each rule: what the document has, what Skmtc does, the
  reason, and how to change the result. Each message of `skmtc lint` for a
  rule of `skmtc:edge-cases` ends with the address of its entry.
- [Cake Shop Full](https://skmtc.dev/skmtc/apis/cake-shop-full) is the
  document with one site for each case, as an API on Skmtc. The page links
  each case to its schema there.
- `edge-cases.md` in this package is a copy of that page, from
  `docs/reference/openapi-edge-cases.md`. A site builds its page from the
  copy in a release of the package.

## What reads the list

Each of these fails when it is not in step with the list:

- `edgeCases.test.ts` fails when `edge-cases.md` is not a copy of the page
  in the docs.

- `core/parse/openapiEdgeCases.test.ts` takes the text and the issues of
  each case from the list, and its schema from `full/sites.ts`. It has
  the result. It fails for a case of the list that it does not have.
- `full/full.test.ts` fails when a case has no site in Cake Shop
  Full.
- `skmtc-lint/tests/edge_case_list.rs` and `edgeCases.test.ts` here fail
  when the rules of the linter are not the rules of the list.
- `docs/verify-docs.ts` fails when `docs/reference/openapi-edge-cases.md`
  does not have one entry for each rule.

## Add a case

Before you add a case, look for it in the list. Read the cases of its
family first. A case that is in the list has a decision. Do not make a
second decision for it. A new form of a case takes the decision of the
nearest case in its family, unless it has a reason of its own.

1. Add the entry to `edge-cases.json`.
2. Add the case to the test file that the entry names, with its `id`.
3. If a document can be checked for the case, add the rule to
   `skmtc-lint/src/rules/edge_cases.rs`, and its entry to the reference
   page. If not, set `rule` to `null` and give the reason in
   `withoutRule`.
4. Add the site of the case to `full/sites.ts`, and run
   `deno task build-full`.

## The documents

- **Cake Shop Main** is in `main/`, in OpenAPI 3.0, 3.1 and 3.2. It uses
  each part of OpenAPI that Skmtc supports, and nothing else. Read
  `main/README.md`.
- **Cake Shop Full** is in `full/`, in the same three versions. It
  is Main with one site for each edge case of the list. Read
  `full/README.md`.
- **Cake Shop Names** is in `names/`, in the same three versions. It is a
  valid document with the patterns that are hard to render, such as a
  property with the key `class`. Read `names/README.md`.
