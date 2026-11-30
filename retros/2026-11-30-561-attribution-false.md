# Retro: #561, POST /artifacts takes attribution: false

## 1. Summary

#561 asked for an optional `attribution: false` on `POST /artifacts`. The server then runs core with `onArtifact`, and the reply has no sidecars and no generation map. A failed run returns no files. PR #562 delivered it as server 0.5.0 and cli 0.16.1 (squash f08aa3b8). CI is green and both versions are on JSR. The review had 1 should-fix finding and 5 nits, all fixed, and 1 deferred finding.

follow_on ran the published server on three large documents with three stock generators. The files had the same paths and bytes with `false` as by default. Peak memory was about 17 to 34 percent lower.

Run `2026-11-30-ddoizm`: 1h 04m, 20,706 input, 18.2M cached and 138,550 output tokens, about $13.64 without forked reviews. implement cost the most ($6.08, 19m 37s). It was worth it for the code, the docs and tests that I saw fail, but about 5 minutes were a wait that should have ended.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket named `deploy.md` for the docs, and I put the field under "Call a deployed stack". The hub route drops the field. My search of the hub code did not find this, and I handed it off as not checked. The reviewer read the route and found it. | The only should-fix finding. address (5m 58s) and check (8m 33s) cost $1.13, also for the nits | ticket | `orbital-ticket-prep`: for a new stack server field, read the hub route and its wrappers. Say in Context if they pass the field on, and which docs section applies. | triage |
| The first push in `open_pr` used `git -c url...insteadOf`, because the goal said to push over HTTPS. The step allows it only after a dropped connection. The hook got the setting, and `readOriginRemote` failed. The documented retry also fails. | One failed gate, about 6 of 11m 30s | check | `deno/cli/tests/mocks/link-repo.mock.ts`: add `GIT_CONFIG_PARAMETERS` to `UNSET_GIT_VARIABLES`. | [#566](https://github.com/skmtc/skmtc/issues/566) |
| In `implement`, I waited for `deno task check` with `tail -f` and `grep -m1`. The check ended at 21:44:32, but the command waited until its 10-minute limit. | About 5 of 19m 37s | workflow | implement prompt: name one way to wait, by PID with a time limit, as the push steps do. | [orbital-workflows#92](https://github.com/dmitrigrabov/orbital-workflows/issues/92#issuecomment-7294094083) |
| The ticket's Why compares core alone in a Worker (80 to 125 MiB) with the server in Node. The published server with `false`, on macOS, peaked at 712 to 743 MiB (Cloudflare) and 1,857 to 2,058 MiB (Graph). Only follow_on measured it. The ticket set no target, but skmtc-hub#3975 can rely on the lower figures. | No rework here; a risk for skmtc-hub#3975 | ticket | `orbital-ticket-prep`: when memory is the reason, measure before and after on the changed path, or say that the figures are for another path. | triage |
| The ticket's Goal said that the logs stay the same. Core changes the order of the generator lines and the count in the render line. I found this in the code while I wrote the docs. | Part of implement, and a limit in the PR | ticket | `orbital-ticket-prep`: before a ticket says that two runs give the same output, run both and compare each key in the reply. | triage |
| `deno task bump` changed `cli/deno.json` but not `deno.lock`. A later Deno command updated the lock, but my version commit left it out. The self-review found it. | 1 self-review finding, fixed in 7cbae828 | check | `deno/.scripts/bump.ts`: update the lock, or name it in the output. Add a frozen-lock check to CI. | triage |
| The implement step says to run `/review high`, but I ran `/code-review high`. The reviewer reports that `/review` was not in its skill list, and also used `/code-review`. | No retry; each agent chose the replacement | steering | The implement prompt and the reviewer's instructions: name `/code-review`, or make `/review` available. | triage |
| The worktree root is a directory named `deno`, and the workspace is a second `deno/` inside it. Several earlier retros say the same. | The first two repository commands in implement, and 1 call in follow_on | workflow | `create_worktree`: name the directory after the run only, not the repository. | triage |

## 3. Keep

- Test the failed run with a generator that works without the new option. With the failed-run check removed, the test showed the file that core had given. With `postPass` added, the run did not fail. Write this in the skmtc part of `orbital-ticket-prep`.
- Break rules in small groups, each with its own test, and read which assertion fails. Three groups were enough, but a loop over routes stops at its first failure. Add this to the implement prompt.
- follow_on compared the old and new published servers over HTTP on real documents, and measured memory. Write this in the follow_on prompt for server releases.

## 4. Deferred

From the reviewer's [Deferred findings](https://github.com/skmtc/skmtc/pull/562#issuecomment-7293422330) comment, also my "Proposed, not built" item:

- `deno/server/src/homePage.ts`, `agentPrompt` and the "Use" section: they say to fix the schema and not retry after any error. A generator can cause `RUN_FAILED`, and a retry without `attribution: false` can help. They also say that the same schema always gives the same output, but the request options count too. A direct caller with a failed run meets it. The comment has the fix.

From follow_on (its summary, no link):

- Log lines for parse issues, `issue` in `logs`: they hold large schema objects. For Graph, `logs` are about 110 MiB of the 156 MiB reply with `false`, and the default reply has the same logs. A caller with a large document and many issues meets it. The effect on memory was not measured.
- `toGeneratorConfigMap` in a local script with the `Object.fromEntries` form of the CLI's `server.ts` template: `deno check` fails with TS2322 on server 0.4.12 and 0.5.0. `deno run` works. A user who type-checks such a file can meet it. A project that the CLI made was not checked.
- The server path in a Worker: the server holds the request and all files, and then makes the whole JSON reply. skmtc-hub#3975 meets this if it uses that path. Measure it there first. A streamed reply is not in this ticket.
- Pull request #557: GitHub reported a conflict after this merge. Its author must merge main, run the bump again and check the versions.
- Not checked live: a Cloudflare Worker, a Node container, a deployed stack, the hub, and the failed-run and `attribution: "no"` cases over HTTP. Graph was not run on server 0.4.12.

From the author and the review ([PR #562](https://github.com/skmtc/skmtc/pull/562)):

- The hub's public `/artifacts` route drops `attribution` without an error. The reviewer read its code, but nobody sent a live request. A caller who sends the field there meets it. The reviewer says that skmtc-hub#4027 does not include this route.
- The `RUN_FAILED` check in `dispatchArtifacts` (`deno/server/src/createServer.ts`) repeats `isFailedRun` in `deno/cli/lib/write-generated-files.ts`. A shared helper must be in core, and that needs a core release. Anyone who changes what a failed run is must change both.
- `deno/docs/reference/api/to-artifacts.md`, `onArtifact`: it says that the files are the same as without it. A generator can keep an old object or share state, and its output could then change. The reviewing skill found this in the code, but nobody reproduced it. I added a link in `deploy.md` but did not change that claim. An author of such a generator could meet it.
- `deno/docs/reference/manifest-format.md`: the text about `attribution: false` does not say that the lines for skipped generators come first. A user who reads log order with `settings.skip` meets it.
- `SchemaInputRequest` in `deno/server/openapi.json`: it repeats the full `clientSettings` schema, about 400 lines. Clients get a new type name for the body of `/subjects` and `/enrichment-defaults`. People who generate or review a client meet this.
- `deno/server/src/createServer.attribution.test.ts`: I did not break the `manifest.files` key checks on their own. The loops over routes stopped before `/enrichment-defaults`. No test checks the new description text. Someone who changes these parts meets the gaps.
