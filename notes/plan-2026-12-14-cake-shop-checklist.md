# Checklist: Cake Shop

Plan: `notes/plan-2026-12-14-cake-shop.md`
Status: Phase 0 in review. Phases 1 to 7 not started. Six decisions open.

## Decisions (the owner's)

- [ ] 1. Where the Cake Shop files and the list live (recommended: a
      package `@skmtc/cake-shop` in `skmtc/deno`). Blocks phase 1.
- [ ] 2. The version of Main (recommended: one document in 3.1). Blocks
      phase 2.
- [ ] 3. Enhanced is Main plus the cases (recommended), or the cases alone.
      Blocks phase 3.
- [ ] 4. `render` cases get ids in the same list (recommended: yes). Blocks
      phase 1.
- [ ] 5. Main and Enhanced replace `coverage.openapi.json` (recommended:
      yes, in phase 6).
- [ ] 6. The name of the second document: Enhanced or Full.

## Phase 0: foundations

- [x] The test documents of the generators are in one folder with an index
      (skmtc-generators#254, CI green)
- [x] `skmtc:edge-cases`: 22 rules, each checked against core's parser
      (skmtc#720, CI green)
- [x] The reference page `docs/reference/openapi-edge-cases.md` (skmtc#720)
- [ ] skmtc-generators#254 merged
- [ ] skmtc#720 merged, and `@skmtc/cli` 0.23.19 on JSR
- [ ] The hub takes the new `skmtc_lint.wasm` from `deno/cli/lint/`

## Phase 1: the edge case list

- [ ] The list as one data file, with `id`, `kind`, `versions`, `rules`,
      `practice`, `reading`, `ticket`, `documents`, `issue`, `severity`
- [ ] Each of the 26 cases of `openapiEdgeCases.test.ts` has an id. Cases
      that one rule covers share it
- [ ] The operation cases have entries: `skmtc-callbacks`,
      `skmtc-additional-operations`, `skmtc-mutual-tls`
- [ ] `openapiEdgeCases.test.ts` takes its text from the list, and fails for
      an id of kind `parse` with no case
- [ ] A test in `skmtc-lint` fails when the rule codes are not the ids that
      have a rule
- [ ] `verify-docs.ts` fails when the headings of the reference page are not
      the ids
- [ ] The two cases with no rule get one, or the list says why not: an
      `allOf` where one member allows null, and a `$ref` to another file
- [ ] File the two core findings: the `nullable` warning on a 3.1 type
      list, and `parse.responseContradictions` that nothing reads

## Phase 2: Cake Shop Main

- [ ] The domain on one page: the resources, their fields and their
      operations, with the feature that each one is there for
- [ ] `main.json`, with 12 to 15 component schemas and 10 to 12 operations
- [ ] Test: core parses it with no issue, in each version of decision 2
- [ ] Test: `skmtc lint` gives no result, with `spectral:oas` and with
      `skmtc:edge-cases`
- [ ] The coverage list: each supported feature, with a check that the
      parsed document has it
- [ ] Each feature of the plan's table is in the coverage list, or the plan
      says why not

## Phase 3: Cake Shop Enhanced

- [ ] A file of sites: one for each id, with its `x-skmtc-edge-case` tag
- [ ] The script that builds `enhanced.3.0.json`, `enhanced.3.1.json` and
      `enhanced.3.2.json` from Main and the sites
- [ ] Test: the built files are those in the repository
- [ ] Test: the results of `skmtc:edge-cases` are the tagged sites of kind
      `parse`, each with the rule of its tag
- [ ] Test: core reports the issue of the list at each such site, and no
      issue at any other place
- [ ] `skmtc-lint/fixtures/edge-cases/` is replaced by Enhanced
- [ ] The reference page links each entry to its site in Enhanced

## Phase 4: generators on Main (skmtc-generators)

- [ ] `test-support` has Main and Enhanced, from the place of decision 1
- [ ] The first model generator by hand, as the twin: golden output, compile
      check, README block (gen-typescript)
- [ ] The first operation generator by hand, as the twin (gen-go-http)
- [ ] The script that writes the README blocks, and the CI step that fails
      on a stale block
- [ ] The subjects that each README shows: `Cake` and `Order` for a model
      generator, `listCakes` and `createOrder` for an operation generator
- [ ] One ticket for each family, each with golden output, compile check
      and README block:
  - [ ] TypeScript validators: zod, valibot, arktype, effect-schema
  - [ ] TypeScript clients and servers: hono, express, supabase-hono, msw,
        effect-http, both tanstack-query generators, fetch-example
  - [ ] TypeScript UI: shadcn-form, shadcn-select, shadcn-table
  - [ ] Python: pydantic, typeddict, httpx-pydantic
  - [ ] Go: go-json, go-http
  - [ ] Java and Kotlin: java-jackson, java-http, kotlin-jackson,
        kotlin-spring
  - [ ] Rust: rust-serde, rust-reqwest
  - [ ] C#: csharp-stj, csharp-http
  - [ ] Swift: swift-codable, swift-urlsession
  - [ ] Scala: scala-circe, scala-sttp
  - [ ] Ruby: ruby-data, ruby-faraday
  - [ ] PHP: php-dto, php-guzzle
  - [ ] Erlang: erlang-json, erlang-httpc
  - [ ] Markdown: md-types, md-docs

## Phase 5: the table of generator by case (skmtc-generators)

- [ ] The scorecard's coverage stage runs over Enhanced, one subject for
      each tagged site
- [ ] The record has a state for each generator and each id: rendered,
      fallback, failed or skipped
- [ ] A script writes the table as a docs page, and CI fails when the page
      is stale
- [ ] Each README links to its row

## Phase 6: the gathered fixtures go (skmtc-generators)

- [ ] For each file of `test-support/documents/`: its cases are in Main, or
      are `render` cases of Enhanced with an id, or the index says why the
      file stays
- [ ] The tests of each generator run on Main and Enhanced
- [ ] `coverage.openapi.json` is replaced (decision 5), and the scorecard
      record is written again
- [ ] The small documents of `test-support/mod.ts` have the same review

## Phase 7: what users see

- [ ] The capabilities page in the docs, written from Main's coverage list
- [ ] Proposal, with a design: Cake Shop as a listed API on the hub
- [ ] Proposal: `skmtc generate` names the edge cases of the document
      before it runs
- [ ] `llms.md` and the `skmtc-debug` skill point to the reference page and
      the ruleset
