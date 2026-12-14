# Checklist: Cake Shop

Plan: `notes/plan-2026-12-14-cake-shop.md`
Status: Phases 1, 2 and 3 on `main` (2026-12-14). Phase 0 has one item open. Phases 4 to 7 not started. Four decisions made, two open.

## Decisions (the owner's)

- [x] 1. Where the Cake Shop files and the list live: a package
      `@skmtc/cake-shop` in `skmtc/deno` (2026-12-14)
- [x] 2. The forms that are hard for a generator: a third document, and not
      entries of the list (2026-12-14)
- [x] 3. The versions of Main: 3.0, 3.1 and 3.2 (2026-12-14)
- [x] 4. Enhanced is Main plus one tagged site for each edge case
      (2026-12-14)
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
- [x] skmtc-generators#254 merged (2026-12-14)
- [x] skmtc#720 merged, and `@skmtc/cli` 0.23.19 on JSR (2026-12-14)
- [ ] The hub takes the new `skmtc_lint.wasm` from `deno/cli/lint/`

## Phase 1: the edge case list

On `main`: skmtc#722.

- [x] The package `@skmtc/cake-shop` in `skmtc/deno`, in the workspace.
      It was private until phase 4
- [x] The list as one data file, `cake-shop/edge-cases.json`, with `id`,
      `rule`, `title`, `versions`, `rules`, `practice`, `reading`,
      `issues`, `documents`, `ticket`, `test`. 35 cases, 22 rules
- [x] Each of the 26 cases of `openapiEdgeCases.test.ts` has an id. Cases
      that one rule covers have the same `rule`
- [x] The operation cases have entries: `callbacks`,
      `additional-operations`, `mutual-tls`
- [x] `openapiEdgeCases.test.ts` takes its text from the list, and fails for
      an id with no case. Six cases are new
- [x] A test in `skmtc-lint` fails when the rule codes are not the rules of
      the list. `cake-shop` has the same check
- [x] `verify-docs.ts` fails when the headings of the reference page are not
      the rules of the list
- [x] The three cases with no rule get one, or the list says why not: an
      `allOf` where one member allows null, a `type` beside a kept `$ref`
      to a nullable schema, and a `$ref` to another file. The list has the
      field `withoutRule` (skmtc#728). skmtc#727 asks for the rule for a
      `$ref` to another file
- [x] File the two core findings: the `nullable` warning on a 3.1 type
      list (skmtc#723), and `parse.responseContradictions` that nothing
      reads (skmtc#724)
- [x] skmtc#722 merged (2026-12-14)

## Phase 2: Cake Shop Main

On `main`: skmtc#725, merged into the branch of skmtc#722 and then to
`main` with it.

- [x] The domain on one page: `cake-shop/main/README.md`, with the feature
      that each schema and each operation is there for
- [x] The source of Main, `cake-shop/main/main.3.1.json`: 18 component
      schemas, 13 operations and 1 webhook. The target was 12 to 15
      schemas
- [x] The script that writes `main.3.0.json` and `main.3.2.json` from the
      source (`deno task build-main`), and a test that the built files are
      those in the repository
- [x] Test: core parses each of the three with no issue
- [x] Test: the parts that the three share parse to the same result
- [x] Test: `skmtc lint` gives no result, with `spectral:oas` and with
      `skmtc:edge-cases`
- [x] The coverage list: 61 supported features, each with a check that the
      document has it
- [x] Each check of the coverage list reads the parse result too
      (`core/parse/cakeShopCoverage.test.ts`). 11 features have another
      form in the parse result, and each has its own check
- [x] Each feature of the plan's table is in the coverage list. The range
      of statuses is `4XX`, not `2XX`
- [x] The pull request of phase 2 merged (skmtc#725, 2026-12-14)

## Phase 3: Cake Shop Enhanced

- [x] A file of sites: `cake-shop/enhanced/sites.ts`, one for each id.
      Core's record test takes the schema of each case from it
- [x] The script that builds `enhanced.3.0.json`, `enhanced.3.1.json` and
      `enhanced.3.2.json` from Main and the sites
      (`deno task build-enhanced`). 31, 28 and 29 sites
- [x] Test: the built files are those in the repository
- [x] Test: each result of `skmtc:edge-cases` is in a tagged site, and each
      site has the result of the rule of its case. A site can have the
      result of a second rule too
- [x] Test: core reports the issues of the list at each such site, and no
      issue at any other place
- [x] Test: the part of Enhanced that is Main parses as Main does
- [x] skmtc#728 merged (2026-12-14)
- [x] The `skmtc-lint` crate has a test that runs the rules on Enhanced
      (`tests/cake_shop_enhanced.rs`). `skmtc-lint/fixtures/edge-cases/`
      stays: it has the forms that are near a case and are none, which
      Enhanced does not have
- [x] The reference page has a table with the site of each case in
      Enhanced, by rule. `verify-docs.ts` fails when a row does not have
      the sites of its rule

## Phase 4: generators on Main (skmtc-generators)

- [x] The package `cake-shop` exists in the `skmtc` scope on JSR
      (2026-12-14)
- [x] The GitHub repository `skmtc/skmtc` is linked in the package's
      settings on JSR (2026-12-14). The publish from CI fails without it
- [ ] `@skmtc/cake-shop` is published: the flag `private` is gone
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
