# Retro: #680, toRequestBody gives its callback a flat schema

## 1. Summary

Ticket #680 asked that `ToRequestBodyMapArgs.schema` be `OasFlatSchema | OasRef<'schema'>`, with a type test and a docs fix. PR #681 delivered it as core 0.72.2 (squash bb3949805). CI on main is green. Done-when 4, the two generators of skmtc-generators#242 moving back to `toRequestBody`, waits for the release.
Run `2026-12-09-4lex88`: 21m 21s wall clock, 16m 33s of agent time. Tokens: 21,340 input, 8.54M cached, 33,649 output. Estimated cost $5.36, which does not include the forked `/code-review high`.
The most costly step was `implement` (6m 52s, $3.01). It went from reproducing the type error, through the fix and the full `deno task check`, to a self-review that found two real gaps. That cost was worth it. `check` (4m 52s, $0.90) re-checked a head that had not changed, and that cost was not worth it.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket's "Decided" said a caller that compiled before compiles after. Self-review showed that a mapper testing `schema.type === 'object'` now fails with TS2367, which leaves the patch-versus-minor question open. | 1 review finding, ~3 min, a version decision moved to the operator | ticket | In the orbital-ticket-prep skill, when a ticket narrows a type, require a scratch `deno check` of a literal comparison on a removed member before the ticket claims "no caller loses anything". | triage |
| The `.scripts/api-surface.ts` header says a re-shaped export within one minor needs a minor bump. verify-docs check 19 passes once `record-api-surface` has run, so nothing enforced that rule, and the ticket told the author to re-record. | the rule went unenforced; caught only by self-review | check | In `deno/docs/verify-docs.ts` check 19, fail when a digest changed while the package minor equals the base branch's minor, unless an explicit patch override is recorded. | triage |
| `deno task bump core` changed `deno/deno.lock`, the first commit left it out, and only the self-review caught it. | 1 fix commit, ~1 min | check | In `.scripts/version-check` or the pre-push hook, fail when a deno.json `@skmtc/*` range differs from the matching entry in the committed deno.lock. | triage |
| `check` spent 4m 52s re-checking the same head a8411dc0b that `light_check` had just reviewed, with no threads and no new commits. | 4m 52s, $0.90 | workflow | In implement-ticket-dg, skip the `check` agent when the head equals `reviewed_sha`, there are no threads, and CI is green. | triage |
| The worktree root is named `deno` and the package tree is at `deno/deno`. The ticket's `deno/core/...` paths failed from the root, both for me and for `follow_on`. | ~1 min over 2 steps | navigation | In the orbital-ticket-prep skill, give paths relative to the worktree root and add the line "run from `<worktree>/deno`". | triage |
| The ticket named `toSchema (line 291)`, but the method is `traverse`. | <1 min | ticket | In the orbital-ticket-prep skill, check each named symbol with grep at the ticket-context commit. | triage |

## 3. Keep

- Write the test first and reproduce the type error (TS2322) before the fix. The reviewer's re-break confirmed it independently. This is already in the implement prompt.
- Verify a reviewer's claim with a throwaway scratch `deno check` rather than arguing it. It is already in the memory note "validate-architecture-with-scratch-experiments".

## 4. Deferred

- `deno/core/deno.json` version: core shipped 0.72.2 as a patch, while the api-surface rule asks for a minor for the TS2367 break. Generator authors whose mappers test object types will meet it on their next type check. Source: PR #681 description.
- `deno/core/oas/object/Object.ts` `addProperty`: it appends `name` to `required` even when the property already exists, so `required: ['body','body']` results when a parameter is named `body`. Generators that add a body to the parameters object will meet it.
- `deno/core/oas/object/Object.ts` JSDoc of `addProperty`/`empty`: the examples pass `new OasObject(...)`, which `AddPropertyArgs.schema` refuses. Readers who copy the example will meet it.
- `deno/docs/friction-log/2026-05-27-coerce-variants-and-hono-validator.md`: it quotes the old wide signature. This is a historical log, left as written.
- skmtc-generators `gen-tanstack-query-fetch-zod` / `gen-tanstack-query-supabase-zod` `src/MutationFn.ts`: done-when 4 of #680, the move back to `toRequestBody` after the 0.72.2 release. `follow_on` did not confirm that 0.72.2 is on jsr.io.
