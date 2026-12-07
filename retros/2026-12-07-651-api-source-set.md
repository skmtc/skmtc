# Retro: #651 `skmtc api source` and `skmtc api source set`

## 1. Summary

The ticket asked for two hub commands. `skmtc api source set <url>` sets the URL an API follows, and `skmtc api source` reads it, with docs and a CLI bump. Both were delivered in PR #652 (squash 91d6fc76), and `@skmtc/cli` 0.22.1 is published. The run took 31m 43s and used 25m 20s of agent time. Tokens: 20,914 input, 20.2M cached and 101,501 output, for about $10.57 (the forked `/review` runs are not counted). `implement` cost the most: 11m and $5.63, for the code, 35 stubbed-hub tests and five doc pages. That was worth it. `review_standard` ($2.77) caught one should-fix. The author's self-review had already found that defect and left it unbuilt. The behavior the ticket promised, "set replaces the earlier live source", still depends on skmtc/skmtc-hub#4093, which is open. Until #4093 ships, `set` on a published API exits 1 with `not-live`.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| Self-review found that `toSet` reported success without the live-source rule. I filed it under "Proposed, not built" as a new guard. The reviewer raised it as should-fix, because done-when says `set` "prints the live source from the response". | 1 review round: address 2m 52s + check 3m 58s, about $1.20 | workflow | In the implement prompt, say that a self-review finding which makes the command report success its own read would deny contradicts done-when, and must be fixed, not proposed. | https://github.com/dmitrigrabov/orbital-workflows/issues/80 |
| The ticket's CLI behavior depends on skmtc-hub#4093, which is open, and a merge publishes the CLI at once. The ticket never said what `set` must do against today's hub. Review and follow_on both had to work it out. | Reviewer finding + follow_on analysis, about 5 min | ticket | `orbital-ticket-prep`: when a ticket depends on an unmerged change in another repo and merge publishes, require a done-when item for the behavior against the current service. | triage |
| No format check runs in `deno task check` or CI. `cli/mod.ts` and `cli/lib/cli-schema.ts` are unformatted on main, and the worktree has no `node_modules`, so oxfmt came from `npx -y oxfmt@0.79.0`. | About 3 min, 4 calls | check | Add an `oxfmt --check` CI job (skmtc#69), and give it a bootstrap that installs root `node_modules` (skmtc#218). | https://github.com/skmtc/skmtc/issues/69 |
| The worktree folder is named `deno` and holds the repo's `deno/` folder. One `cd deno` landed in `deno/deno`, and the next relative `cd deno/cli` failed. follow_on lost about 1 minute to the same thing. | About 2 min across two steps | workflow | In Orbital `create_worktree`, name the folder after the repo (`skmtc`), not a path that clashes with a top-level folder. | triage |
| `/code-review high main...HEAD` would have diffed against a stale local `main`. The fork saw this and used `origin/main` instead. | Small, but a silent wrong diff if it had not seen it | workflow | In the implement prompt, pass `origin/<default>...HEAD` to `/review`. | triage |
| follow_on could not run the published `@skmtc/cli@0.22.1`: Deno's 24-hour minimum dependency age refused it. | About 2 min | information | Document in follow_on's prompt that it should run `jsr:@skmtc/cli@<v>` with `--minimum-dependency-age=0` (see `cli/lib/dependency-age.ts`). | triage |

## 3. Keep

- Mutation checks on each new guard: break the line, see a named test fail, restore it. They proved the tests can fail at a cost of about 30 s each. This is already in the implement prompt; keep it.
- A live read-only run (`api source --api @zocomputer/zo-api`) before review checked the valibot schema against real hub data. Add it to `orbital-ticket-prep` as a suggested check when a ticket names a public live example.

## 4. Deferred

- `deno/cli/lib/api-source-headless.ts` `apiSourceSetHeadless`: a timeout after 120 s reports `network` even when the hub has already stored the source. Then a retry gets a 422 "already a source". Users with a slow upstream document meet this. Source: the self-review, proposal (b).
- `deno/cli/commands/api.ts` `runApiSource`: when a stored login's refresh is rejected, `resolveHubAuth` throws (mod.ts prints a clean error), instead of reading a public API without a token. Users with a revoked login meet this. Source: the self-review, proposal (c); the reviewer dropped it as consistent with the other hub commands.
- skmtc/skmtc-hub#4093 is open. Until it ships, `api source set` on an API with a primary upload exits 1 `not-live`, and the docs and help describe the post-#4093 rule. The stale-listing case that motivated the ticket stays unfixed for users until then. Source: the follow_on summary.
- `cli/deno.json`: 0.22.1 is a patch bump for two new commands; a minor bump may fit the repository's versioning better. Source: the implement notes.
