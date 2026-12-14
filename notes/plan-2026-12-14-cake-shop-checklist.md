# Checklist: Cake Shop

Plan: `notes/plan-2026-12-14-cake-shop.md`
Status: Phase 0 in review. Phases 1 to 7 not started. Three decisions made, three open.

## Decisions (the owner's)

- [x] 1. Where the Cake Shop files and the list live: a package
      `@skmtc/cake-shop` in `skmtc/deno` (2026-12-14)
- [x] 2. The forms that are hard for a generator: a third document, and not
      entries of the list (2026-12-14)
- [x] 3. The versions of Main: 3.0, 3.1 and 3.2 (2026-12-14)
- [ ] 4. Enhanced is Main plus the cases (recommended), or the cases alone.
      Blocks phase 3.
- [ ] 5. The Cake Shop documents replace `coverage.openapi.json`
      (recommended: yes, in phase 6).
- [ ] 6. The names: Enhanced or Full for the second document, and a name
      for the third.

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

- [ ] The package `@skmtc/cake-shop` in `skmtc/deno`, in the workspace and
      in the release cascade
- [ ] The list as one data file, with `id`, `versions`, `rules`,
      `practice`, `reading`, `ticket`, `documents`, `issue`, `severity`
- [ ] Each of the 26 cases of `openapiEdgeCases.test.ts` has an id. Cases
      that one rule covers share it
- [ ] The operation cases have entries: `skmtc-callbacks`,
      `skmtc-additional-operations`, `skmtc-mutual-tls`
- [ ] `openapiEdgeCases.test.ts` takes its text from the list, and fails for
      an id with no case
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
- [ ] The source of Main, with 12 to 15 component schemas and 10 to 12
      operations
- [ ] The script that writes `main.3.0.json`, `main.3.1.json` and
      `main.3.2.json`, and a test that the built files are those in the
      repository
- [ ] Test: core parses each of the three with no issue
- [ ] Test: the parts that the three share parse to the same result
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
- [ ] Test: the results of `skmtc:edge-cases` are the tagged sites, each
      with the rule of its tag
- [ ] Test: core reports the issue of the list at each such site, and no
      issue at any other place
- [ ] `skmtc-lint/fixtures/edge-cases/` is replaced by Enhanced
- [ ] The reference page links each entry to its site in Enhanced

## Phase 4: generators on Main (skmtc-generators)

- [ ] skmtc-generators pins `@skmtc/cake-shop`, and `test-support` gives
      the documents to the tests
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
      each tagged site, and over the third document, one subject for each
      form
- [ ] The record has a state for each generator and each id: rendered,
      fallback, failed or skipped
- [ ] A script writes the table as a docs page, and CI fails when the page
      is stale
- [ ] Each README links to its row

## Phase 6: the third document, and the gathered fixtures go

- [ ] A list of the forms in the `edge`, `names`, `clash`, `wire`,
      `enums` and `responses` files of `test-support/documents/`, with the
      generators that test each one
- [ ] The third document in `@skmtc/cake-shop`: each form as a component or
      an operation with a name of its own
- [ ] Test: core parses it with no issue, and `skmtc:edge-cases` gives no
      result
- [ ] For each file of `test-support/documents/`: its forms are in one of
      the three Cake Shop documents, or the index says why the file stays
- [ ] The tests of each generator run on the Cake Shop documents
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
