# RESUME (2027-01-01)

Two handoffs of the same day, from two sessions. They touch the same
linter files, so read both before you start either.

1. [The edge case linter](#resume-the-edge-case-linter-2027-01-01)
2. [Request and response forms, and a binary string in a text position](#resume-request-and-response-forms-2027-01-01)

# RESUME: the edge case linter (2027-01-01)

Pickup notes for the next session. The previous RESUME (#387, the `ref`
model API, 2026-11-24) is in git history: `git show 1c9957c4a:RESUME.md`.

## State

- **Released:** `@skmtc/cli` 0.28.7 and `@skmtc/cake-shop` 0.5.6 are on
  JSR. No PR of this work is open in skmtc.
- **Ruleset:** `skmtc:edge-cases` in `skmtc-lint/src/rules/edge_cases.rs`.
  Each message starts with the case in the document, then says what Skmtc
  does and what to change (#827).
- **Worktree:** `skmtc-root/skmtc-worktrees/edge-case-merge-rules`. Start
  a new branch from `origin/main`.
- **Hub:** production runs the linter of 0.28.5 and the docs page of
  cake-shop 0.5.6.
- **Scope set by the owner:** linter work only. No change to core. A
  rule finds a form of the document and names its case. It does not work
  out what the parser does with one document.

## Next

1. **skmtc/skmtc#835.** Six more places that the parser does not read,
   where a rule still says that Skmtc removes a schema. The ticket has the
   steps. Check each place in 3.0, 3.1 and 3.2.
2. **Update the linter in skmtc-hub** (`packages/openapi-linter`) to the
   newest build. Wait until the branch `feat/lint-rules-page` of the
   `linter-view` session merges: it splits the edge case page into one page
   for each rule, and a hub PR that changes that page conflicts with it. Run
   `pnpm --filter docs edge-cases-page` in the same PR, because a docs test
   fails when the wasm has a rule with no page. A production deploy needs
   the owner's yes.
3. **skmtc/skmtc#817.** Older review findings on four rules.
4. **The `undecided` entries** of `deno/cake-shop/edge-cases.json`. Each
   needs the owner's decision on what Skmtc does. Do not ask about them
   one by one: bring them together.

## Parked by the owner

Core changes: skmtc/skmtc#815, #821 and #822.

## Not verified

- The hub with the linter of 0.28.7. Production has 0.28.5.
- The lines of the `skmtc-not` message in the hub's problems panel: the
  owner saw them and said that they work. No test in the hub holds them.

## Suggested skills

- `skmtc-debug`: to read what the parser builds for a document.
- `docs-writing` and `ste100`: the edge case page and the CLI reference
  (the STE hook checks `docs/`).

# RESUME: request and response forms (2027-01-01)

Pickup notes for skmtc/skmtc#806 (a `format: binary` string in a text
position) and skmtc/skmtc#807 (`readOnly` and `writeOnly` by position).
Two PRs are open. Neither is ready to merge.

## State

| PR | What | Head | State |
| --- | --- | --- | --- |
| skmtc/skmtc#830 | core 0.89.0: both tickets | `c24f76751`, pushed | CI green. First review (9 findings) answered. A second review was stopped before it ran a probe: it posted nothing, and it is not a pass |
| skmtc/skmtc#832 | lint: 13 rules, list entries, Cake Shop Full sites | `19b4c1c5a`, pushed | CI green. Second review (10 findings) posted. The fixes are in the local commit `2d94bb26b`, NOT pushed |

- **Already released:** skmtc/skmtc#828, six lint rules, in `@skmtc/cli`
  0.28.6 and `@skmtc/cake-shop` 0.5.7. Their messages say what Skmtc
  does, which core does not do yet. #832 rewrites them.
- **Worktrees**, all in `skmtc-root/skmtc-worktrees/`:
  - `schema-positions`, branch `core/schema-positions` (#830). Clean.
  - `lint-binary-readonly`, branch `lint/position-edge-cases-2` (#832).
    It has the local commit `2d94bb26b` ("WIP, not complete:") on top of
    the pushed `19b4c1c5a`. At that commit the crate compiles, clippy is
    clean and `cargo test --release` passes (152 + 3 + 1). Nothing on the
    Deno side was run.
- **A merge is a release.** #830 releases core 0.89.0 with the cascade.
  Both PRs bump `@skmtc/cake-shop` to 0.5.8 and edit
  `deno/core/parse/positionEdgeCases.test.ts` and
  `deno/cake-shop/edge-cases.json`: the one that merges second needs a
  rebase and the next version.

## The rules that #830 applies (decided with the owner)

`deno/core/extract/splitSchemaForms.ts` is a document step that
`ParseContext.parse` runs before the parse.

1. No `readOnly` or `writeOnly` on a component or below it: untouched.
2. A component changes in place, and keeps its name, only when every
   reference to it has the same side. A webhook, a callback and a
   component that no operation reaches have no side, and what they refer
   to stays as written.
3. A component that a request and a response both use, with forms that
   differ, becomes `<Name>Request` and `<Name>Response`. `<Name>` goes.
4. `required` does not name a property that a form leaves out.
5. A `$ref` to a place below a component is a use by the side that
   writes it.
6. Decided by me in the session, not yet confirmed by the owner one by
   one: a discriminator property is never left out, and a property that
   another member of the same `allOf` has again without the keyword is
   kept. The principle: when the document gives two signals about a
   property, keep it.
7. A `format: binary` string in a text position is a plain string with
   the warning `BINARY_IN_TEXT_POSITION`.

## The rule for a lint message (owner, 2027-01-01)

"linter rules should not prioritise describing skmtc handling. Rather
than they should catalog edge cases and describe them. Core will then
try to handle them as best as possible and we can update linter
descriptions later."

- A message says what the document has, why it is a case, and what the
  author can change. It does not say what Skmtc does.
- Detection and severity come from the document, never from the
  handling.
- The decision is in the list entry and on the docs page, under
  "Decision".
- Each "why" sentence is a claim about the specification. The second
  review of #832 found 8 false ones. Write only what the text of OpenAPI
  3.0.3, 3.1.1, 3.2.0 or JSON Schema 2020-12 says, in its strength.

## Next

1. **#832: finish the ten findings of the second review**
   (`gh pr view 832 -R skmtc/skmtc --comments`, ids 8292905408 to
   8292908205). The rules, messages, fixtures and unit tests of all ten
   are done in `2d94bb26b`. The redeclared rule is `info` there. Left:
   - the docs entries in `deno/docs/reference/openapi-edge-cases.md`
     (old "Why it is a case" texts, and `warn` for the redeclared rule)
     and the copy `deno/cake-shop/edge-cases.md`;
   - a "Limits" bullet for two schemas in each other's `allOf`;
   - the Cake Shop Full check (no pointer with two results that
     disagree), the cake-shop, core and CLI tests, `verify-docs`;
   - the counts on the 119 documents and on Cloudflare;
   - the wasm through `skmtc-lint/build-wasm.sh`, its size and sum in
     `deno/cli/lint/README.md`, `version-check`;
   - the pre-push hook, the push, the PR description (its message texts
     are out of date) and one reply for each finding;
   - then a short third review of the message texts only.
2. **#830: run the second review.** Nothing of its brief was run: the
   nine first findings again, regressions on valid documents, the
   inlined `$ref` member of an `allOf`, pointers in place of object
   identity (commit `43d2339d0`), escaped pointers, a second run of the
   step, and the cost. The stopped review read the code and left
   suspicions, none confirmed by a run. Run each on main and on the head
   before you believe it (`RO` is a `readOnly` string, `S` a plain one):
   - **Most likely real.** `components.requestBodies.B` holds a schema
     with an `RO` `id`, and `POST /a` and a webhook both use
     `$ref: '#/components/requestBodies/B'`: the webhook may lose `id`
     (`#toFrozen`, line 383). Same for `components.responses` and
     `components.mediaTypes`.
   - **Most likely real.** `{ required: [id], properties: { id: S },
     oneOf: [{ properties: { id: RO } }, { ... }] }` in a request: the
     outer plain `id` and its `required` may go (`#readGroup`, lines
     751 to 754).
   - A union inside a union with an `RO` discriminator in each inner
     member; a 3.1 `$ref` with siblings outside an `allOf`
     (`{ $ref: Base, discriminator }`, `{ $ref: Base, properties }`); an
     `allOf` member that refers to an ancestor and still requires `id`.
   - `#isFormRepeat` in `ParseContext.ts` ignores the message: two
     different faults of one component, one in each form, may be
     reported as one.
   - Component keys `a/b`, `a b`, `a%b` in a message; one object at two
     places of the document (`#walked` uses identity); `#read` starts
     again for each position that it keeps as written, which may be
     quadratic; a discriminator with no `mapping`, where the tag is the
     schema name and the form is `DogRequest`.
   - The first review's probes (`lib.ts`, `b.ts`, `fuzz2.ts`) are in
     `/private/tmp/claude-501/s/379218205751/scratchpad/review-830/`.
3. **Ask the owner before #830 merges** (open, see below).
4. **Merge** #832, then rebase and merge #830, each only on green and
   with its review answered.
5. **After core 0.89.0:** the generators repo. Cake Shop outputs change
   (`Cake` becomes `CakeRequest` and `CakeResponse`), generators can drop
   `isReadOnly()` and the variant handling for visibility, and test mock
   contexts need `toStringFormat`. Not started. The session that builds
   `gen-cli` docs (branch `feat/gen-cli-docs` in skmtc-generators) knows.
6. **After #832:** the hub's copy of the linter (see item 2 of the
   handoff above; same PR there).

## Open questions for the owner

- **`readOnly` and `required` in a PUT.** OpenAPI 3.1 and 3.2 name a
  required `readOnly` property that a client sends back in a PUT as a
  useful case. #830 leaves every `readOnly` property out of the request
  model. The owner was told and has not answered.
- **The "declared twice" rule keeps 22 properties on Cloudflare.** 8 are
  the batch `id`, which a request must send. 12 are another shape: the
  base has the property plain and a member adds `readOnly`. The rule
  keeps those too.

## Measured, #830 against main

- All 119 scorecard documents and the Cloudflare document parse. No
  `DANGLING_REF` that main does not have.
- Split into two forms: 228 components in 13 of the 119 documents, 213
  in Cloudflare.
- Memory is not a concern. A Worker has about 250 MB in practice, not
  the documented 128 (owner). The worst case measured, a 12 MiB document
  with every component split, needs 120 MB in workerd against 72 on
  main. That was measured at `a8a3a5219`, before the nine fixes.
- Time: a document with nothing to split is 9% to 15% slower. The
  Microsoft Graph slice (1,442 of 4,034 components split) was twice as
  slow. The nine fixes made the step itself slower: Cloudflare 27 MB
  145 to 242 ms. Not looked into further.
- Scripts and results:
  `/private/tmp/claude-501/s/379218205751/scratchpad/mem-830/` and
  `core-830/`. The scratchpad can be cleared by a reboot.

## Tickets

- skmtc/skmtc#806, #807: closed by #830.
- skmtc/skmtc#833: a union member that the `type` beside the union
  excludes. Core leaves it out with no parse issue. Undecided.
- skmtc/skmtc#829: one pass for the inline schema keys and the forms.
  Parked.
- skmtc/skmtc#825, #826, #814; skmtc-generators#338, #339;
  skmtc-hub#5630 (no control to start a run of a project).

## Not verified

- #830 against the generators: no generator was run on core 0.89.0.
- The heap and workerd figures on the head of #830 after the nine
  fixes.
- A run on the hub with the Cloudflare CLI project (waits on
  skmtc-hub#5630).

## Suggested skills

- `skmtc-architecture` and `skmtc-debug` for the parser.
- `skmtc-generator` for the generators repo work.
- `docs-writing` and `ste100` for `deno/docs/`.
