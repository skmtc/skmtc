# Retro: #520 remove GraphQL input (run 2026-11-29-ycposv)

## 1. Summary

#520 asked to remove GraphQL input from core, lang-typescript, the CLI, the server, the docs and the skills, and to release through the minor cascade. PR #521 delivered it (merged as 6f97098a: core 0.59.0, lang-typescript 0.16.0, cli 0.15.0, server 0.4.0). Follow-up PR #525 (1a0479c7) regenerated the skeleton's `deno.lock`, which still listed graphql. The run took 1h 55m: 47k input, 134.4M cached and 474k output tokens, about $50.69. `implement` cost the most ($29.26, 38 min). For a 235-file, −11.8k-line diff with two parallel sub-agents that was fair value. The review ($12.77) earned its cost: it found 7 should-fix defects the self-review missed.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The skeleton's `docs/skills/skmtc-generator/skeleton/deno.lock` still listed graphql after the merge, because it locks the *published* core and had been stale since 0.40. It took a separate fix_pr, review_fix and second follow_on and watch_ci round. This is the third run to meet it (412, 503). | about 30 min, $3.6, one extra PR | check | In CI, run the skeleton's tests with `--frozen` after each release, and give the Publish workflow a step that bumps the skeleton pins and the lock | https://github.com/skmtc/skmtc/issues/526 |
| The docs sub-agent deleted GraphQL lines together with the newline beside them in 7 places: merged table rows, hidden rows, merged list items, and a paragraph swallowed into a table. Only the reviewer caught it. | 1 review round (address 10 min, $3.12) | check | Add a `verify-docs.ts` check that fails on a line with `\|\| \`` (two rows joined), a second list marker mid-line (`\S- \[`), or a table row directly followed by prose | triage |
| The ticket said to delete `cli/tests/cli-graphql-smoke.test.ts`, but it held five OpenAPI end-to-end tests (`--json` stdout purity, the `debug` URL error). The sub-agent deleted them and the reviewer restored them. | part of the review round | ticket | orbital-ticket-prep: before naming a file for deletion, list the tests in it that do not cover the feature being removed | triage |
| The server request enum lost `"gql"` but `SERVER_API_VERSION` stayed 1.1.0. Its own comment says to bump it on a breaking change, and neither the author nor `openapi:check` noticed. | part of the review round | check | `server/src/openapi.test.ts`: fail when the regenerated `openapi.json` drops an enum value or a schema variant and `info.version`'s major is unchanged against the committed file | triage |
| Edits to docs prose left statements that are now false (a nonexistent `OasModelDriver`, "Four shapes", a content-sniffing step, "parsed host-side") because sentences were trimmed, not re-verified against code. | part of the review round | review-rule | Reviewer rule: for every edited docs sentence that names a class, a count or a step, check it against the code | triage |
| `deno install` at the repo root to update the root `deno.lock` rewrote 6,800 unrelated lines; I reverted it and removed the one entry by hand. | about 3 min | navigation | `deno/CLAUDE.md`: say how the root `deno.lock` is maintained, or that its `packages/core` entry is edited by hand | triage |
| The ticket's Traps said to run `deno fmt` per package. The repo's formatter is oxfmt (`.oxfmtrc.json`), and oxfmt was missing until `pnpm install` ran. | about 4 min | steering | orbital-ticket-prep template: name `node_modules/.bin/oxfmt --check <files>` as the format check, not `deno fmt` | https://github.com/skmtc/skmtc/issues/218 |
| The done-when grep `\bgql` misses identifiers such as `toGqlOperationEntry`, so a clean grep did not mean the code was clean. Both I and the docs agent had to grep wider. | a few calls | ticket | orbital-ticket-prep: write removal greps without `\b` (`-i gql`) and list the expected leftovers | triage |

## 3. Keep

- Splitting a large removal across disjoint-path sub-agents (core myself; cli+server; docs), each told not to touch the git index. Already in the workflow prompt.
- Mutation-checking each guard (break it, see its test fail, restore it). This caught that one key test could not fail. Keep it in the implement prompt.
- Reading untyped worker output through the valibot `manifestContent` schema instead of casting.

## 4. Deferred

- `deno/core/types/Preview.ts` `source` variant has no `webhookSource`. A webhook generator that gives a preview makes `manifestContent` validation fail when the CLI reads the manifest. This was already on main. [PR comment](https://github.com/skmtc/skmtc/pull/521#issuecomment-7254010403).
- `deno/core/context/GenerateContext.ts` switch defaults: a stack that still lists a `gqlOperation` entry built against an old core fails with "Invalid generator type: {...}", which does not name the removal. Users of old GraphQL generators would meet it, though none is published (self-review).
- `deno/cli/lib/schema-file.ts` `toFileTypeFromPathOrContentType`: a URL served as `text/plain` or `application/vnd.oai.openapi` is refused before the body is read. A content fallback through `isOpenApiDocument` was proposed and not built (review thread on source-resolution.md).
- `skmtc create <project> <name> model` writes an empty root `mod.ts`, and its projection imports a `./GenMine.ts` that is never written. Generate then fails with "Unexpected stack frame: undefined" or "Invalid generator type: undefined" (follow_on).
- Stock generators on JSR (skmtc-generators) still pin core 0.58.x, so their projects keep loading graphql. gen-typescript also has a stale "SKMTC GraphQL parser" comment and an unused `graphql` import in its `deno.json`; the ticket assigns this to that repo (follow_on).
- `deno/docs/reference/CLAUDE.md` has claude-mem rows naming `synthesizeArgsObject`, and the DISC-010 catalog title still counts GraphQL types; both were left as historic.
- `deno/cli/.scripts/build-node.ts`: `deno check` fails on the dnt `ShimOptions` `timers` option. This is already on main and only shows when the whole `cli/` folder is checked.
