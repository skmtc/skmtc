# Retro: #664 `--no-refetch` sends `originRefetch=false`

## 1. Summary

Ticket #664 asked that `skmtc api @x publish <url> --no-refetch` send `originRefetch=false` beside `originUrl`, so that the hub (skmtc-hub#4108) records the URL with refetch off. It also asked for help, guide and docs text and a CLI bump. All of it was delivered in PR #667, merged as 9aedb5a1, and `@skmtc/cli` 0.22.6 is on JSR. Run `2026-12-08-1uwkrp`: 16m 06s wall clock, 12m 30s agent time, 20,559 input, 7,421,885 cached and 43,330 output tokens, est. $4.85, plus the unrecorded forked `/code-review`. The costliest step was `implement` (5m 42s, $2.98). It was worth it: both "done when" tests were checked by breaking their guards, and the self-review found one real gap in the docs. The review found no issues in one round, and CI passed on the first run.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket asked for docs saying "the hub does not refetch it". It did not say that skmtc-hub#4108 case 3 turns refetch off on a URL the API already follows. `/code-review high` found that the docs were missing this, and it took a second commit (2775bab28). | ~1 min, 1 commit, forked-review tokens | ticket | orbital-ticket-prep: when a CLI ticket depends on a hub ticket, copy that ticket's per-case behavior into the CLI ticket's docs item. | triage |
| implement ran `/code-review high main...HEAD`. Local `main` held two unrelated WIP commits, so the diff would have had ~45 stray commits. The fork noticed and used `origin/main`. | Small; a wrong diff if missed | workflow | implement prompt: pass `origin/<default>...HEAD` to `/review` after `git fetch`. | [orbital-workflows#59 comment](https://github.com/dmitrigrabov/orbital-workflows/issues/59) |
| The worktree folder is named `deno/`, and the repository's own `deno/` package folder sits inside it. implement's first `cat deno/cli/...` and follow_on's first git commands ran from the wrong folder. | 1–2 extra calls per step | navigation | `implement-ticket-dg` worktree step: name the worktree folder after the run id, not `deno`, or state the repo-root path in the prompt. | triage |

## 3. Keep

- Breaking each guard and seeing the matching test fail, done by the author and again by the light check (eight breaks), proved the tests. It is already in the implement prompt.
- Waiting for the hub ticket to be deployed to production before the CLI run started meant the follow-on could read the deployed contract (`originRefetch` string `false` → boolean). Already in orbital-ticket-prep's "Depends on" practice.

## 4. Deferred

- `deno/cli/lib/api-publish-headless.ts` `toApiPublishUrl`: `publish <file> --origin-url <url>` sends no `originRefetch`. On an API with no live source, the hub makes the origin a refetched live source, which contradicts the help ("the hub never fetches it again"). CI users who pass `--origin-url` hit this on their first publish. Sources: implement self-review, follow_on, retros/2026-12-08-661-publish-public-private.md.
- `deno/cli/commands/api.ts` `runApiPublish`: `--no-refetch` on the URL an API already follows silently stops it following. Self-review proposed reading the live source first and warning or refusing. Not built (outside the ticket); the docs now state the behavior.
