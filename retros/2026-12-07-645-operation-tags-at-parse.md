# Retro: #645, check an operation's `tags` at parse

## 1. Summary

The ticket asked core to check the `tags` of every operation and webhook at parse. A string that is not empty is read as one tag. Any other value that is not an array is left out. An entry that is not a string is left out. Each case logs one `INVALID_TAG` warning.
It was delivered in PR #647 (squash `38586458`), and `@skmtc/core` 0.68.1 is published. The light check and the full review found nothing, and CI on main is green.
Run `2026-12-07-pz9phf`: 21m 17s wall clock, 16m 35s agent time, 22.0k input, 7.41M cached and 48.9k output tokens, about $4.96.
`implement` was the most costly step: 7m 13s and $2.96, 60% of the run. That was worth it. It reproduced the bug before the fix (27 tests red), ran 4 mutation checks, ran the full `deno task check` and ran a self-review. The reviewer then confirmed all of this with 18 breaks of its own and raised nothing.
`follow_on` checked the real `pixcall/sakura-api` document against 0.68.0 and 0.68.1. It could not check the two pages on skmtc.dev that return HTTP 500, because they wait for the hub to take core 0.68.1.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The run cannot show that the two pages on skmtc.dev that return HTTP 500 now work. They need the hub to take core 0.68.1, and no ticket or step tracks that. | They still return HTTP 500 after the merge, with no owner. | ticket | When the problem is seen on skmtc.dev, the ticket names the hub pin bump as a follow-up ticket, with the URLs to recheck. | triage |
| `oxfmt --check` on `deno/core/parse` flags 122 files that main already has. The author could not tell whether the new code was formatted and left it unchecked. | 2 calls, and the format of new code is not checked | check | CI format job (#69), or an `oxfmt --check` limited to changed files in `deno task check`. | https://github.com/skmtc/skmtc/issues/69 |
| The worktree root is a directory named `deno` that holds the repository's own `deno/`. A `cat core/...` in `implement` and git commands in `follow_on` ran one level too high. | 3 calls across 2 steps | workflow | Name Orbital's worktree for the run id, not the last segment of the repository path, so the root does not look like the `deno/` package folder. | triage |
| `sakura-api` is Swagger 2.0. `follow_on` converted it with `swagger2openapi`, which may not be the converter the hub uses. | The real-data check is not exact | information | `skmtc-catalog-seed` or the hub states which converter it uses. Note it in the ticket Context when the evidence is a Swagger 2.0 document. | triage |
| `deno task bump core` left `deno.lock` stale. The lockfile changed only when a later command resolved the new ranges, and it needed a third commit. | 2 calls, 1 extra commit | check | `.scripts/bump.ts` refreshes the workspace entries of `deno.lock` after it rewrites the ranges. | triage |
| The STE hook on `error-codes.md` refused two edits: sentences over 25 words and the passive voice. | 2 edits | steering | None. The hook worked as meant. Writing the docs paragraph in short sentences the first time would save the round. | none: worked as designed |

## 3. Keep

- The ticket's Context listed the six call sites with line numbers, the helper to reuse and the trap of an early `if (!tags)` return. It found nothing: the code changed in under a minute. Keep writing Context this way (`orbital-ticket-prep`).
- Reproduce by reverting only the call sites, then make one mutation per rule. This showed each "done when" test can fail, and the reviewer's 18 breaks agreed.
- `follow_on` compared the published package before and after the fix (0.68.0 and 0.68.1) on the real document. Write this down in the follow-on prompt as the default when the ticket names a public API.

## 4. Deferred

- `deno/core/parse/descriptiveFields.ts`, `toOperationTags`: empty or whitespace-only entries in a list, such as `['', 'pets']`, are kept with no warning, but `tags: ''` is left out. An author of a generator that groups by tag meets an empty group name. Source: self-review, PR #647.
- `deno/core/parse/descriptiveFields.ts` and its test, the file header comments: they say a string `tags` is read as one tag but do not say "not empty". A maintainer reading the header meets this. Source: the light check on PR #647.
- `deno/docs/reference/error-codes.md`, the `INVALID_TAG` remediation line ("Give each tag a string `name`"): it fits root tags only, not operation tag entries. A user who looks up an operation tag warning meets this. Source: the light check.
- `deno/core/parse`: `oxfmt --check` flags 122 files already on main. Each author who checks format meets this. Related to #69.
- skmtc.dev pages `/pixcall/apis/sakura-api/docs/api/v1/ai/embeddings/post.md` and `.../telemetry/events/post.md` still return HTTP 500 until the hub takes core 0.68.1. Someone must also recheck whether stored parse results need a rebuild. Source: the `follow_on` step.
- Merge order: PR #644 must merge main and run `deno task bump core` again, because this run already took core 0.68.1 and the cli patch.
