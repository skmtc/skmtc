# Checklist: Cake Shop

Plan: `notes/plan-2026-12-14-cake-shop.md`
Status: Phases 1, 2 and 3 on `main` (2026-12-14). Phase 0 has one item open. Phases 4 to 7 not started. Four decisions made, two open.

## Decisions (the owner's)

- [x] 1. Where the Cake Shop files and the list live: a package
      `@skmtc/cake-shop` in `skmtc/deno` (2026-12-14)
- [x] 2. The forms that are hard for a generator: a third document, and not
      entries of the list (2026-12-14)
- [x] 3. The versions of Main: 3.0, 3.1 and 3.2 (2026-12-14)
- [x] 4. Full is Main plus one tagged site for each edge case
      (2026-12-14)
- [x] 5. The Cake Shop documents replace `coverage.openapi.json`, in
      phase 6 (2026-12-14)
- [x] 6. The names: Cake Shop Full for the second document, which was
      "Enhanced" before, and Cake Shop Names for the third (2026-12-14)

- [x] 7. An entry of Cake Shop Names is a "pattern" (2026-12-14). The
      first word was "form", which reads as a UI form, and Skmtc has
      generators of UI forms. The package has the new word from 0.4.0:
      `names/patterns.ts` and `x-skmtc-pattern`. The notes below this
      line still say "form" for the work that was done under that word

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

## Phase 3: Cake Shop Full

- [x] A file of sites: `cake-shop/full/sites.ts`, one for each id.
      Core's record test takes the schema of each case from it
- [x] The script that builds `full.3.0.json`, `full.3.1.json` and
      `full.3.2.json` from Main and the sites
      (`deno task build-full`). 31, 28 and 29 sites
- [x] Test: the built files are those in the repository
- [x] Test: each result of `skmtc:edge-cases` is in a tagged site, and each
      site has the result of the rule of its case. A site can have the
      result of a second rule too
- [x] Test: core reports the issues of the list at each such site, and no
      issue at any other place
- [x] Test: the part of Full that is Main parses as Main does
- [x] skmtc#728 merged (2026-12-14)
- [x] The `skmtc-lint` crate has a test that runs the rules on Full
      (`tests/cake_shop_full.rs`). `skmtc-lint/fixtures/edge-cases/`
      stays: it has the forms that are near a case and are none, which
      Full does not have
- [x] The reference page has a table with the site of each case in
      Full, by rule. `verify-docs.ts` fails when a row does not have
      the sites of its rule

## Phase 4: generators on Main (skmtc-generators)

- [x] The package `cake-shop` exists in the `skmtc` scope on JSR
      (2026-12-14)
- [x] The GitHub repository `skmtc/skmtc` is linked in the package's
      settings on JSR (2026-12-14). The publish from CI fails without it
- [x] `@skmtc/cake-shop` is published: version 0.1.1 is on JSR (skmtc#730,
      2026-12-14)
- [x] skmtc-generators pins `@skmtc/cake-shop`, and `test-support` gives
      the document to the tests as `cakeShopMainDocument`
      (skmtc-generators#255)
- [x] The first model generator by hand, as the twin: golden output, compile
      check, README block (gen-typescript, skmtc-generators#255)
- [x] The first operation generator by hand, as the twin (gen-go-http,
      skmtc-generators#255)
- [x] `deno task golden` writes the `cake-shop/` folder and the README
      block of a generator. `test/cakeShop.test.ts` is in the `test` task,
      so CI fails on a stale block or a changed output
- [x] The subjects that each README shows: `Cake` and `Order` for a model
      generator, `listCakes` and `createOrder` for an operation generator.
      A generator that writes nothing for one operation shows the other
      one only
- [x] Each family, in this session and not as Orbital runs. Each generator
      has the golden output and the README block. The compile check is in
      the packages that have a `test/typecheck.test.ts`:
  - [x] TypeScript validators: zod, valibot, effect-schema
        (skmtc-generators#256). Not arktype: it fails the run for the
        recursive `Category`
  - [x] TypeScript clients and servers: hono, express, supabase-hono, msw,
        effect-http, both tanstack-query generators (skmtc-generators#257),
        fetch-example (skmtc-generators#269). No compile check
  - [x] TypeScript UI: shadcn-form, shadcn-select, shadcn-table
        (skmtc-generators#258). No compile check
  - [x] Python: pydantic, typeddict, httpx-pydantic (skmtc-generators#259)
  - [x] Go: go-json (skmtc-generators#260), go-http (skmtc-generators#255)
  - [x] Java: java-jackson, java-http (skmtc-generators#260). Not
        kotlin-jackson and kotlin-spring: they are private packages
  - [x] Rust: rust-serde, rust-reqwest (skmtc-generators#266)
  - [x] C#: csharp-stj, csharp-http (skmtc-generators#266). csharp-http
        shows `createOrder` only: `listCakes` has an array in the query
        with `explode: false`, which is one of its limits
  - [x] Swift: swift-codable, swift-urlsession (skmtc-generators#267)
  - [x] Scala: scala-circe, scala-sttp (skmtc-generators#267)
  - [x] Ruby: ruby-data, ruby-faraday (skmtc-generators#268)
  - [x] PHP: php-dto, php-guzzle (skmtc-generators#268)
  - [x] Erlang: erlang-json, erlang-httpc (skmtc-generators#268)
  - [x] Markdown: md-docs has the folder and the test
        (skmtc-generators#269). It has no README, so it has no block.
        md-types alone writes no file: its types are in the output of
        md-docs
- [ ] The README changes are on JSR. No version changed in these PRs, so
      each README ships with the next release of its generator

What the Cake Shop output showed. Each has a ticket:

- Both tanstack-query generators: a query hook does not send its query and
  header parameters (skmtc-generators#261)
- gen-msw: a handler answers `HttpResponse.json(undefined)` for a response
  model (skmtc-generators#262)
- gen-shadcn-form: a list input has the label "undefined", and a union
  property gets a text field (skmtc-generators#263)
- gen-shadcn-table: a table has no columns without enrichments, and writes
  a `console.log` (skmtc-generators#264)
- gen-shadcn-select: a select for an operation with a path parameter uses
  an undeclared name (skmtc-generators#265)

For phase 5: an SDK generator writes no method for an operation with a
body or a response that is not JSON, and the run reports nothing for it.
Main has three such operations (`getCakePhoto`, `uploadCakePhoto`,
`cancelOrder`). Each README states this as a limit.

## Phase 5: the table of generator by case (skmtc-generators)

- [x] Each stock generator runs over Full, one subject for each tagged
      site (skmtc-generators#270). It is a script of its own,
      `.scripts/edge-cases.ts`, and not a stage of the scorecard: the
      scorecard needs documents that CI does not have. It uses the
      functions of the coverage stage
- [x] The same run over the third document, one subject for each form:
      `deno task names` writes `NAMES.md` (skmtc-generators#273). A state
      says that the generator wrote code, and not that the code compiles
- [x] The record (`.scripts/edge-cases.json`) has a state for each
      generator and each id: rendered, fallback, no file, failed or
      skipped. `no file` is new: the run completed with no file for the
      schema, because core removed the schema or the generator has no
      declaration for it
- [x] `deno task edge-cases --update` writes the table as `EDGE_CASES.md`
      at the root of skmtc-generators, and CI fails when the page is stale
- [x] Each README links to its section of the page, and the check fails
      for a README with no link (skmtc-generators#271)
- [ ] The page is on the docs site. Today it is a file on GitHub, and the
      link of each case goes to the reference page on GitHub:
      `docs/reference/openapi-edge-cases.md` is not on docs.skmtc.dev

What the table showed:

- 13 of the 16 model generators fail the run for three cases, each with
  "is an allOf that keeps a $ref": `type-beside-kept-ref-to-nullable`,
  `additional-properties-false-beside-kept-ref-allof` and
  `type-beside-single-anyof-same-type`. gen-typescript, gen-zod and
  gen-valibot render them. Not filed yet
- Each model generator writes a fallback type for `type-list-3-0`,
  `string-keyword-without-type` and `required-without-type`
- gen-csharp-stj, gen-php-dto and gen-ruby-data write no file for a case
  whose schema is not an object
- The table has one case for the 22 operation generators (`callbacks`).
  `additional-operations` and `mutual-tls` have no subject: their site is
  no schema and no operation

## Phase 6: the third document, and the gathered fixtures go

- [x] A list of the forms in the `edge`, `names`, `clash`, `wire`,
      `enums` and `responses` files of `test-support/documents/`, with the
      generators that test each one:
      `notes/data-2026-12-14-cake-shop-forms.json`. 145 forms, 75 for
      models and 70 for operations. An agent made it from the files, and a
      script checked that it names each schema and each operation of them
- [x] The third document, Cake Shop Names, in `@skmtc/cake-shop` 0.3.0:
      147 forms, each with its id in `x-skmtc-form` (skmtc#735). 16 forms
      of the list are in Main (`formsInMain`), and 6 are not valid
      (`formsNotValid`). Names also has forms that the list does not have
- [x] Test: core parses it with no issue, and `skmtc:edge-cases` gives no
      result. `spectral:oas` has two results, each for a form that is
      valid: an operation with no tag, and one whose only response is
      `default`
- [x] The output of each generator for Names compiles, or the record says
      which patterns do not (skmtc-generators#274). `deno task
      names:compile` writes `.scripts/names-compile.json`, and `NAMES.md`
      has it as the section "Does the output compile". CI does not run
      the compilers: it checks the page against the record. Of 1,747
      outputs of 24 generators, 1,729 compile and 18 do not. Tickets for
      the 18: skmtc-generators#275 to #278
- [x] An entry of Names is a "pattern" (decision 7): `@skmtc/cake-shop`
      0.4.0 (skmtc#738), and skmtc-generators uses it (#274)
- [ ] For each file of `test-support/documents/`: its forms are in one of
      the three Cake Shop documents, or the index says why the file stays
- [ ] The tests of each generator run on the Cake Shop documents
- [ ] `coverage.openapi.json` is replaced (decision 5), and the scorecard
      record is written again
- [ ] The small documents of `test-support/mod.ts` have the same review

What phase 6 showed so far:

- `@skmtc/openapi-down-convert` reads a property key as a schema keyword,
  and the 3.0 document loses the property: `const`, `$id` and six more
  (skmtc#734). Names has no property with such a key until it is fixed
- A schema with a property named `$ref` and a second property gets the
  lint result `no-$ref-siblings` in the 3.0 document. Not looked into
- Core reports no issue for three forms that `spectral:oas` rejects: one
  parameter two times, a name in a path with no parameter, and one enum
  value two times. No ticket
- Two runs of `deno task check` failed in CLI tests under load: five
  files at their time limit, and then `PromoteView`. Each passed in the
  next run. No ticket
- `gen-go-json` fails the run for an empty property key, and for a key
  with a quote. `gen-arktype` fails 7 forms as recursive
- What does not compile has four causes: an array or map component of
  itself (four generators, #275), an enum value that is a keyword (two,
  #276), a model with the name of a standard type or of the library
  import (three TypeScript generators, #277), and an empty key in a
  `TypedDict` (#278)
- A property named as a keyword, and two keys that give one name, compile
  in each generator with a checker
- `gen-typeddict` writes the key `_` as `field_`, which is not the key of
  the JSON. It compiles. In #278, not checked further
- The checker of C# takes about 10 seconds for each pattern, and Scala
  about 20: each pattern is a new project. A full compile run took more
  than an hour

## Phase 7: what users see

- [x] The capabilities page in the docs, written from Main's coverage
      list: `docs/reference/openapi-support.md` (skmtc#737). `verify-docs`
      fails when its tables are not in step with the list. `llms.md` links
      to it
- [ ] Proposal, with a design: Cake Shop as a listed API on the hub
- [ ] Proposal: `skmtc generate` names the edge cases of the document
      before it runs
- [ ] `llms.md` and the `skmtc-debug` skill point to the reference page and
      the ruleset
