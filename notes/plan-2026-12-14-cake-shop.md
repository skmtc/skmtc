# Plan: Cake Shop, documents for what Skmtc does and for where it stops

Date: 2026-12-14
Status: in progress. Phases 1 and 2 are on `main` (2026-12-14). Phase 3 is in review (skmtc#728). Four decisions are made and two are open (see "Decisions").
Checklist: `notes/plan-2026-12-14-cake-shop-checklist.md`

## The problem

Two things are done case by case today.

1. **Showing what Skmtc can do.** Each generator has its own test documents
   and its own README text. Nobody can put the output of two generators
   side by side, because they did not start from the same document.
2. **Handling OpenAPI edge cases.** Each odd document is examined as a new
   problem. The decisions are in a core test file
   (`deno/core/parse/openapiEdgeCases.test.ts`). They have no ids, no public
   page, and no way to find them in a document before a run.

## The result we want

| Level | Question | Answer |
| --- | --- | --- |
| High | What does Skmtc support, and what does each generator write for it? | **Cake Shop Main**, and the output of each generator for it |
| Low | What does Skmtc do with this odd part of a document? | **The edge case list**, one id for each case, with the reason |
| Low | Does my document have such parts? | **`skmtc lint`** with the `skmtc:edge-cases` ruleset |
| Low | What does generator X do with each case? | **Cake Shop Full**, and a table of generator by case |
| Low | Which valid documents are hard for a generator? | **A third Cake Shop document**, with the forms that parse cleanly and need care |

## The parts, and how they hold together

```
                       edge case list (ids)
                      /        |         \
   core's record test    reference page    lint rules
   (what core does)      (why)             (find it in a document)
                      \        |         /
                       Cake Shop Full  = Main + one site for each id
                                |
   Cake Shop Main  ----------> generators ----> golden output, READMEs,
   (only what is supported)        ^            generator-by-case table
                                   |
   the third document  ------------+
   (valid, and hard to render)
```

One rule runs through the plan: **core's parser decides, and each other part
is checked against it by a test.** A part that can drift from core without a
failing test is not done.

### 1. The edge case list

One data file. Each entry has:

- `id`: the name of the case, such as `nullable-beside-ref-3-0`.
- `rule`: the lint rule that finds the case, such as `skmtc-nullable-beside-ref`,
  or `null`. A case and a rule are not one to one: four cases of a `type`
  beside one `$ref` have the rule `skmtc-type-beside-single-ref`.
- `title`, `versions`, `rules`, `practice`, `reading`, `ticket`, `documents`:
  as in core's record before the list.
- `issues`: the types of the parse issues that core reports.
- `test`: the test file of core that states what core does.

The list has no `severity`. The lint rule has it, and one rule can serve
cases that core treats in different ways.

Who reads it:

| Reader | What it does with the list |
| --- | --- |
| `openapiEdgeCases.test.ts` in core | Takes the text of each case from the list. Keeps its own input and expected result. Fails for an id with no case |
| `skmtc-lint` | A test fails when the rule codes are not the rules of the list |
| `docs/reference/openapi-edge-cases.md` | `verify-docs.ts` fails when the headings are not the rules of the list |
| Cake Shop Full | Each id has a site with `x-skmtc-edge-case: <id>` |

The list has only the cases that core decides. The forms that parse cleanly
and are hard for a generator are not in it: they have a document of their
own (part 4).

### 2. Cake Shop Main

One API for a cake shop: cakes, ingredients, orders, customers and
deliveries. It uses each thing that Skmtc supports, and nothing else.

It is three documents: OpenAPI 3.0, 3.1 and 3.2. They say the same API. One
source and a script write the three, so they cannot drift. The 3.2 document
also has what only 3.2 can say (`query`, `itemSchema`, the tag hierarchy),
and the 3.0 document leaves out what 3.0 cannot say (webhooks). A test
checks that the parts they share parse to the same result.

- **Tests that define it:** core parses each of the three with no issue. `skmtc lint` gives
  no result for it, with `spectral:oas` and with `skmtc:edge-cases`.
- **A coverage test:** a list of supported features, each with a check that
  the parsed document has it. A feature that Main loses fails the test. The
  list is also the source of the capabilities page (phase 7). As built:
  `coverage.test.ts` runs each check on the document, and
  `core/parse/cakeShopCoverage.test.ts` runs each check on the parse result.
  The second test writes the parse result back out as a document. 11 features
  have another form in the parse result (an `allOf` is one merged object, an
  inline object is a component), and each of those has its own check on the
  parsed classes. A feature that core drops with no issue fails that test.
- **Small enough to read.** A person must be able to read one generator's
  output for it. Target: 12 to 15 component schemas and 10 to 12 operations.
  As built: 18 component schemas, 13 operations and 1 webhook. Each schema
  is there for a feature (`cake-shop/main/README.md`).

Features that Main must have, from the inventory of core's parser:

| Area | Features |
| --- | --- |
| Schemas | each scalar type and the common formats, arrays, nested objects, enums of strings and integers, `const`, nullable, `default`, `readOnly` and `writeOnly`, `deprecated`, a map (`additionalProperties`), `allOf` that merges, `oneOf` with a `discriminator` and `mapping`, `anyOf`, a schema that refers to itself, examples |
| Operations | `get`, `post`, `put`, `patch`, `delete`; parameters in the path, the query, a header and a cookie; a parameter of the path item; `style` and `explode`; a JSON body; a multipart body with a file; a form body; a binary response; several responses with `default` and `2XX`; a `204`; response headers; links |
| Document | tags, servers with variables, `externalDocs`, security at the root and removed on one operation, schemes `apiKey`, `http`, `oauth2` and `openIdConnect`, webhooks |

### 3. Cake Shop Full

Main, plus one site for each edge case, with the cases that make core remove
a schema or an operation. A script builds it from Main and a file of sites,
so Main is never copied by hand. One file for each of 3.0, 3.1 and 3.2,
because many cases are in one version only.

- Each site carries `x-skmtc-edge-case: <id>`. The id is the link to the
  entry of the reference page.
- **Test, linter:** `skmtc:edge-cases` reports exactly the sites with a
  tag, each with the rule of its tag.
- **Test, core:** core reports the issue of the list at each such site, and
  no issue anywhere else. So Main's parts stay whole inside Full.
- The fixtures of `skmtc-lint/fixtures/edge-cases/` (skmtc#720) stay. The
  first plan was to replace them by Full. They have what Full does
  not: the forms that are near a case and are none (a flag
  `exclusiveMinimum` in 3.0, an enum with null on a nullable schema), and
  each keyword of a rule that reads many. Full has one site for each
  case. The crate has a test that runs the rules on Full
  (`skmtc-lint/tests/cake_shop_full.rs`).

### 4. The third document

A valid document that is hard to render. Core parses it with no issue, and
`skmtc:edge-cases` gives no result for it. Its forms are those that break
generators: a property named as a keyword of the language, two names that
clash after a change of case, a schema that refers to itself, an integer
enum, an object with both `properties` and `additionalProperties`, a value
whose text in a request is not its text in the language.

Today these forms are spread over the `edge`, `names`, `clash` and `wire`
fixtures that skmtc-generators#254 gathered. The third document is where
they go, and how those fixtures retire.

- Each form is a component or an operation with a name of its own, so the
  scorecard can name the subject that a generator fails on.
- Its name is Cake Shop Names (decision 6). This plan also calls it the
  third document.

### 5. Generators

For each stock generator:

- **Golden output.** The output for Main is checked in, in a folder of the
  generator. A test writes it again and fails on a difference. The existing
  compile checks (`checkGenerated`, `checkGo`, `checkPython` and the rest)
  run on it.
- **README.** A script puts a part of that output into a marked block of the
  README: the same subjects for each generator, so two READMEs compare. For
  a model generator, the `Cake` and `Order` models. For an operation
  generator, `listCakes` and `createOrder`. A link leads to the whole
  folder. CI fails when a block is stale. The hub's generator page renders
  the README, so the output shows on skmtc.dev with no hub change.
- **The table of generator by case.** The scorecard already records, for
  each subject, whether a generator rendered it, wrote a fallback type,
  failed or skipped it. It runs over Full, one subject for each site,
  and over the third document, one subject for each form. A script writes
  the table as a docs page.

### 6. What users see

- A capabilities page in the docs, written from Main's coverage list.
- The reference page of edge cases (skmtc#720).
- Later, and each needs a design first: Cake Shop as a listed API on the
  hub, and a note in `skmtc generate` that names the edge cases of the
  document.

## Phases

Each phase ends with a check that a person can run.

| Phase | What | Repo | Done when |
| --- | --- | --- | --- |
| 0 | Fixtures gathered; `skmtc:edge-cases` with 22 rules and the reference page | both | skmtc-generators#254 and skmtc#720 are merged |
| 1 | The edge case list, and the three tests that read it | skmtc | A new id with no rule, no page entry or no core case fails CI |
| 2 | Cake Shop Main in 3.0, 3.1 and 3.2, and its coverage test | skmtc | Core parses each with no issue; lint gives no result |
| 3 | Cake Shop Full for 3.0, 3.1 and 3.2 | skmtc | Lint results are the tagged sites; core's issues are those of the list |
| 4 | Golden output and README block, for each generator | skmtc-generators | CI fails on a stale block or a changed output |
| 5 | The table of generator by case | skmtc-generators | The docs page is written by a script, and CI fails when it is stale |
| 6 | The third document, from the forms of the gathered fixtures; the fixtures go | both | `test-support/documents/` has only what the three Cake Shop documents cannot hold, with a reason for each file |
| 7 | Capabilities page; hub and `generate` proposals | skmtc, skmtc-hub | The page is live; the two proposals have a design or a decision not to build |

Order: 1, 2 and 3 are in sequence. 4 needs 2. 5 and 6 need 3 and 4. 7 needs
2. Phase 4 is the largest: 40 generators in 14 families. It is one ticket
for each family, run in parallel.

Who builds: phases 1 to 3 in this session, because they are one design.
Phases 4 and 6 as tickets for Orbital runs, one for each family, after the
first generator of each kind (one model generator, one operation generator)
is done by hand as the twin.

## Decisions

### Made by the owner, 2026-12-14

1. **Where the Cake Shop files and the list live.** A small package
   `@skmtc/cake-shop` in `skmtc/deno`. It exports the documents and the
   list. It is beside core, so a parse decision and its Full site change
   in one PR, and generators pin it as they pin core.
2. **The forms that parse cleanly and are hard for a generator.** A third
   document, and not entries of the edge case list. I had recommended ids
   in the same list.
3. **The versions of Main.** 3.0, 3.1 and 3.2. I had recommended 3.1 alone.
4. **Full is Main plus one tagged site for each edge case.** As
   recommended. Then one run shows that a removed schema does not damage
   the rest.

5. **What happens to `test-support/coverage.openapi.json`** (2026-12-14).
   The Cake Shop documents replace it in phase 6, as recommended. It is
   the scorecard's "each schema form as a named component", which is what
   Full and the third document become.

6. **The names** (2026-12-14). The second document is Cake Shop Full: the
   first name in this plan was "Enhanced", and the branch
   `cake-shop-full` renames it in the package. The
   third document is Cake Shop Names. I had recommended "Stress" for the
   third. It also holds wire formats, enums and response forms, and not
   only names: its README must say so.

### Open

None.

## Not in this plan

- New decisions for the three undecided cases (skmtc#397, #398, #402). The
  plan records what core does today.
- Rules for the hub's own linter page. The hub takes the wasm build of the
  CLI, so it gets the ruleset with no work, but showing it is a hub design.
- Documents in Swagger 2.0. Core never parses them: `convert` makes 3.0
  first.

## Found on the way

- Core, 3.1: `type: ['string', 'integer']` parses correctly and logs
  `Unexpected property 'nullable' in 'schema:oneOf'`. The document has no
  `nullable`. Not filed yet.
- `settings.parse.responseContradictions` is in the settings schema and in
  the docs, and nothing in core reads it (found by a code search, not yet
  confirmed by a test).
