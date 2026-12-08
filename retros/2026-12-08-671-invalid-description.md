# Retro: #671 leave out a non-string summary or description (INVALID_DESCRIPTION)

## 1. Summary

#671 asked core to leave out a `summary` or `description` that is not a string, on every object that is not a schema, in the 3.0, 3.1 and 3.2 parsers, with one `INVALID_DESCRIPTION` warning at the field. PR #672 delivered it, merged as bd1597b0, and core 0.69.0 is on JSR. follow_on parsed the real GadgetHumans document: 7 warnings, all 224 operations kept.
The run took 22m 17s (17m 06s agent time): 16,662 input, 17.1M cached and 79,694 output tokens, about $9.18. implement cost the most ($5.08, 9m 48s). That was worth it: 48 call sites across 3 versions, a mutation-checked test that pins every site, and the version-bump cascade. review_standard ($3.07) found no blocking or should-fix issues.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| Adding an issue type made `deno/server/openapi.json` stale. Only the self-review caught it: `deno task check` and CI do not run `server`'s `openapi:check`, and the ticket's list of steps for a new issue type did not name `deno task openapi`. | One self-review fix commit, ~2 min; it would have shipped silently without the review | check | `deno/deno.json` `check` task (and so the pre-push hook): add `cd server && deno task openapi:check` | triage |
| Running Prettier with `.prettierrc.json` on the touched files restyled unrelated lines already on main (`toPassOneOperations` line, `ToSecuritySchemesArgs`). I wrote a script to put them back. The repo also has `.oxfmtrc.json`, and memory says oxfmt is the formatter: two formatter configs disagree. | ~3 min, one extra script | steering | Ticket template / `deno/CLAUDE.md`: name the one formatter and say to format only changed hunks, or add a format check to `deno task check` so main stays formatted | triage |
| Server variables were parsed at the server's trail, so their warnings landed at `servers:0:description`. The all-objects test exposed it, and I fixed it in scope. | ~2 min | check | Pattern now pinned by `descriptiveFields.test.ts`; no further change | none — fixed, test pins |
| The ticket said schemas were "already covered" by valibot. In fact a schema with a non-string `description` drops the whole model with INVALID_SCHEMA (the reviewer confirmed this). It also listed `info` without saying that core never parses `info.summary`, so my first doc text was wrong. | One doc fix; one deferred finding | ticket | orbital-ticket-prep: check every claim of the form "X is already covered" with a scratch parse before writing it into Context | triage |
| In open_pr, `git push … &` inside a background Bash call detached the push, so I had to find its PID and poll it. | ~1 min | workflow | open_pr prompt: say to run `git push` with `run_in_background` and no `&`, then wait on the task notification | triage |

## 3. Keep

- A count-checked edit script (exits when a pattern matches more or less often than expected) plus `git diff` for 39 identical call sites: fast and safe. Already in the user's CLAUDE.md.
- One "every object kind" test that asserts the sorted warning locations: removing any single call site fails it. Worth naming in `docs/skills/skmtc-debug` or the core parse test conventions.
- follow_on parsed the real document named in the ticket against the published JSR release: this turned "tests pass" into "fixed on the data". Keep it as the follow_on default.

## 4. Deferred

- `deno/core/oas/string/string-types.ts:162` and the other schema data types: a schema whose `description` or `title` is not a string fails valibot and drops the whole model and its dependents with INVALID_SCHEMA. Anyone with a hand-written document meets this. https://github.com/skmtc/skmtc/pull/672#issuecomment-7528707788
- `deno/core/parse/v3-*/serverVariable/toServerVariableV3.ts`: a `null` server variable entry throws and drops its whole server (pre-existing). Seen in the self-review of #672.
- `deno/core/parse/v3-1|v3-2/info/toInfoV3.ts`: `info.summary` is not parsed and is reported as UNEXPECTED_PROPERTY. Every 3.1+ document with an info summary meets this.
- 3.1 Reference Object `summary`/`description` are reported as unexpected properties (reviewer, dropped as out of scope).
- Security scheme with a bad `description` and an unknown `type` gets INVALID_DESCRIPTION before INVALID_SECURITY_SCHEME drops it (self-review, dismissed).
- `toDescriptiveText` logs the bad value as `parent`, not the holding object, the same as the tag helpers (self-review, dismissed).
- PR #670 also bumps core's minor version, so it must run `deno task bump core --minor` again after merging main.
- Hub: Sentry SKMTC-HUB-MAIN-3NP and the docs page are not checked until skmtc-hub#4114 moves the hub to core 0.69. It is also unknown whether stored revisions need to be parsed again.
