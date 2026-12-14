# Plan: Cake Shop, one document for what Skmtc does and one for where it stops

Date: 2026-12-14
Status: proposed. Phase 0 is done. Six decisions are open (see "Open decisions").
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
| Low | What does generator X do with each case? | **Cake Shop Enhanced**, and a table of generator by case |

## The parts, and how they hold together

```
                       edge case list (ids)
                      /        |         \
   core's record test    reference page    lint rules
   (what core does)      (why)             (find it in a document)
                      \        |         /
                       Cake Shop Enhanced  = Main + one site for each id
                                |
   Cake Shop Main  ----------> generators ----> golden output, READMEs,
   (only what is supported)                     generator-by-case table
```

One rule runs through the plan: **core's parser decides, and each other part
is checked against it by a test.** A part that can drift from core without a
failing test is not done.

### 1. The edge case list

One data file. Each entry has:

- `id`: the name of its lint rule, such as `skmtc-not`.
- `kind`: `parse` (core decides the result) or `render` (the document parses
  with no loss, and a generator must take care).
- `versions`, `rules`, `practice`, `reading`, `ticket`, `documents`: as in
  core's record today.
- `issue`: the parse issue that core reports, when there is one.
- `severity`: `error`, `warn` or `info`, as the lint rule has it.

Who reads it:

| Reader | What it does with the list |
| --- | --- |
| `openapiEdgeCases.test.ts` in core | Takes the text of each case from the list. Keeps its own input and expected result. Fails for an id with no case |
| `skmtc-lint` | A test fails when the rule codes are not the ids of kind `parse` that have a rule |
| `docs/reference/openapi-edge-cases.md` | `verify-docs.ts` fails when the headings are not the ids |
| Cake Shop Enhanced | Each id has a site with `x-skmtc-edge-case: <id>` |

`render` cases are new. They are the forms that parse cleanly and still
break generators: a property named as a keyword of the language, two names
that clash after a change of case, a schema that refers to itself, an
integer enum, an object with both `properties` and `additionalProperties`.
Today they are spread over the `edge`, `names`, `clash` and `wire` fixtures
that skmtc-generators#254 gathered.

### 2. Cake Shop Main

One OpenAPI document for a cake shop: cakes, ingredients, orders, customers
and deliveries. It uses each thing that Skmtc supports, and nothing else.

- **Tests that define it:** core parses it with no issue. `skmtc lint` gives
  no result for it, with `spectral:oas` and with `skmtc:edge-cases`.
- **A coverage test:** a list of supported features, each with a check that
  the parsed document has it. A feature that Main loses fails the test. The
  list is also the source of the capabilities page (phase 7).
- **Small enough to read.** A person must be able to read one generator's
  output for it. Target: 12 to 15 component schemas and 10 to 12 operations.

Features that Main must have, from the inventory of core's parser:

| Area | Features |
| --- | --- |
| Schemas | each scalar type and the common formats, arrays, nested objects, enums of strings and integers, `const`, nullable, `default`, `readOnly` and `writeOnly`, `deprecated`, a map (`additionalProperties`), `allOf` that merges, `oneOf` with a `discriminator` and `mapping`, `anyOf`, a schema that refers to itself, examples |
| Operations | `get`, `post`, `put`, `patch`, `delete`; parameters in the path, the query, a header and a cookie; a parameter of the path item; `style` and `explode`; a JSON body; a multipart body with a file; a form body; a binary response; several responses with `default` and `2XX`; a `204`; response headers; links |
| Document | tags, servers with variables, `externalDocs`, security at the root and removed on one operation, schemes `apiKey`, `http`, `oauth2` and `openIdConnect`, webhooks |

### 3. Cake Shop Enhanced

Main, plus one site for each edge case, with the cases that make core remove
a schema or an operation. A script builds it from Main and a file of sites,
so Main is never copied by hand. One file for each of 3.0, 3.1 and 3.2,
because many cases are in one version only.

- Each site carries `x-skmtc-edge-case: <id>`. The id is the link to the
  entry of the reference page.
- **Test, linter:** `skmtc:edge-cases` reports exactly the sites with a tag
  of kind `parse`, each with the rule of its tag.
- **Test, core:** core reports the issue of the list at each such site, and
  no issue anywhere else. So Main's parts stay whole inside Enhanced.
- The fixtures of `skmtc-lint/fixtures/edge-cases/` (skmtc#720) are then
  replaced by Enhanced.

### 4. Generators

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
  failed or skipped it. It runs over Enhanced, one subject for each site.
  A script writes the table as a docs page.

### 5. What users see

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
| 2 | Cake Shop Main and its coverage test | skmtc | Core parses Main with no issue; lint gives no result |
| 3 | Cake Shop Enhanced for 3.0, 3.1 and 3.2 | skmtc | Lint results are the tagged sites; core's issues are those of the list |
| 4 | Golden output and README block, for each generator | skmtc-generators | CI fails on a stale block or a changed output |
| 5 | The table of generator by case | skmtc-generators | The docs page is written by a script, and CI fails when it is stale |
| 6 | `render` cases move from the gathered fixtures into Enhanced; the fixtures go | skmtc-generators | `test-support/documents/` has only what Enhanced cannot hold, with a reason for each file |
| 7 | Capabilities page; hub and `generate` proposals | skmtc, skmtc-hub | The page is live; the two proposals have a design or a decision not to build |

Order: 1, 2 and 3 are in sequence. 4 needs 2. 5 and 6 need 3 and 4. 7 needs
2. Phase 4 is the largest: 40 generators in 14 families. It is one ticket
for each family, run in parallel.

Who builds: phases 1 to 3 in this session, because they are one design.
Phases 4 and 6 as tickets for Orbital runs, one for each family, after the
first generator of each kind (one model generator, one operation generator)
is done by hand as the twin.

## Open decisions

Each has my recommendation first. Phase 1 needs decisions 1 and 4. Phase 2
needs decision 2.

1. **Where the Cake Shop files and the list live.**
   Recommended: a small package `@skmtc/cake-shop` in `skmtc/deno`. It
   exports Main, Enhanced and the list. It is beside core, so a parse
   decision and its Enhanced site change in one PR, and generators pin it
   as they pin core. Other choices: inside `@skmtc/core` (core then ships
   test documents to each user), or in `test-support` of skmtc-generators
   (core and the linter then need a copy).
2. **The version of Main.**
   Recommended: one document in 3.1. `skmtc convert` writes the 3.0 form in
   a test, which checks that both parse to the same result. The 3.2
   features (`query`, `itemSchema`, the tag hierarchy) go into a second
   small document later, when each generator renders them.
3. **Is Enhanced "Main plus the cases", or the cases alone?**
   Recommended: Main plus the cases. Then one run shows that a removed
   schema does not damage the rest.
4. **Do `render` cases get ids in the same list?**
   Recommended: yes, with `kind: render` and no lint rule at first. Without
   them the table of phase 5 has only the cases that core already decided.
5. **What happens to `test-support/coverage.openapi.json`.**
   Recommended: Main and Enhanced replace it in phase 6. It is the
   scorecard's "each schema form as a named component", which is what
   Enhanced becomes.
6. **The name of the second document.** The request has "Enhanced" and
   "Full". This plan uses Enhanced.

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
