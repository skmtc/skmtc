# Retro: #326, skmtc promote

## 1. Summary

#326 asked for `skmtc promote <project> --version <semver>`: read the stack server, promote it only when it is `active`, and say exactly what happened. PR #573 delivered it as cli 0.17.2 (squash c7bebcb5). CI on main is green, and 0.17.2 is on JSR. follow_on compared the published files with the merged source. Nobody promoted anything on a real hub.

The review found no blocking problem in the headless path. The interactive view did not show its result, exited 0 on a failure, and still promoted after Ctrl-C. In all, there were 3 blocking and 3 should-fix findings, all fixed, and 7 nits (5 fixed). 6 findings are deferred.

Run `2026-12-01-fo61vh`: 1h 53m, 22,464 input, 41.5M cached and 336,314 output tokens, about $27.29 without the forked reviews. check cost the most ($7.70, 3 visits), and address took the longest (46m 42s). The reviewer's runs in a real terminal were worth it: all 6052 tests had passed with the broken view. Round 3 only added two tests.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The first view lost its result and exited 0 on a failure. Its tests used `mockExit` and read `Deno.exitCode` inside the test process, so they passed. The reviewer used a pseudo-terminal. | Both blocking findings of round 1. The 3 address visits took 46m 42s ($5.14), for all 6 findings | check | `deno/cli`: a test that rejects `Deno.exitCode` in code that loads Ink, and a shared child-process helper, made from `PromoteView.process.test.ts`, for views that exit. | triage |
| The ticket said to follow `deploy` in interactive mode. The #262 retro had already recorded that `DeployView` sets no exit code. I set one, but Ink resets it. I also copied its early `exit()`, which loses the result. | Part of the two findings above | ticket | `orbital-ticket-prep`: before a ticket names code to copy, search the "Deferred" sections of the retros for that file, and put each known defect under Traps. | triage |
| My self-review found that Ctrl-C could still promote. The prompt's rule made me list it as "Proposed, not built". The reviewer judged that the ticket needs it. The fix lost a result in a short gap, and had a timeout path with no test. | 1 of 3 findings in round 1, 1 of 2 in round 2, and the only one in round 3 | workflow | implement prompt, "Proposed, not built": for a new write to a shared system, stopping it after a cancel is in scope. | [orbital-workflows#80](https://github.com/dmitrigrabov/orbital-workflows/issues/80#issuecomment-7315688078) |
| The test of a missing `--version` failed on Windows, where Ink needs `osRelease`. The documented permissions do not have it. #351 already had the same error from a real install, but the ticket did not name it. | The blocking finding of round 2 | check | Use one permission list for the install text and the tests, with `osRelease`. Add a Windows CI test that loads `deploy` with that list. | [#351](https://github.com/skmtc/skmtc/issues/351#issuecomment-7315687347) |
| The first review ended while CI was pending. In round 1, I did not read the CI results of d4aa311f before I pushed. `tests-windows` had the same failure there. Round 2 found it on 7b527aa5. | The Windows fix waited for round 2. That round also had another finding | workflow | `read_threads`: wait for the CI of the reviewed commit, and give its failed jobs to address. | triage |
| I removed rules in batches, so some failures did not prove the rule they were next to. Some JSON tests failed only because the token was missing. No cancel test failed when I took the signal out of the requests, because the timeout gave the same message. The reviewer repeated the view changes one at a time. | Extra test runs in implement and address, and 4 more by the reviewer | workflow | implement and address prompts: batch only rules that have separate tests, and read the assertion that fails, not only the test name. | triage |
| In the worktree, the self-review fork ran `deno info` and `deno eval --no-lock`. It had to restore `deno.lock` and repair `node_modules`. The reviewer's first terminal run also re-linked `node_modules`. | 1 repair. The reviewer could not say which links had changed | steering | `deno/CLAUDE.md`: run Deno experiments in a scratch copy, because `nodeModulesDir: auto` changes the worktree also with `--no-lock`. | triage |
| `close_ticket` got a GraphQL error when it posted its comment. The merge had closed #326, but the ticket has no closing comment, and the summary says that the step did not close it. | No rework; the closing comment is missing | workflow | `close_ticket`: after an error, check if the comment is there, and retry if it is not. Report the ticket's state separately. | triage |

## 3. Keep

- Run each new Ink path in a pseudo-terminal, with a fake server on this computer and all other network access denied. The #429 retro asked for this, but neither CLAUDE.md file has it. Add it to the reviewer's instructions and to `deno/cli/CLAUDE.md`.
- Use the real `fetch` in child-process tests. With stubbed requests, each Ctrl-C test took 20 s, for a reason I did not find. With real `fetch`, each took about 1 s. Write this in `deno/cli/CLAUDE.md`.
- For a release, compare each published file with the merged source. follow_on did this for all 397 files, with no install and no flag for the age rule. Add it to the follow_on prompt.

## 4. Deferred

From the reviewer's [Deferred findings](https://github.com/skmtc/skmtc/pull/573#issuecomment-7313380913), which also has the fixes:

- `deno/cli/components/DeployView.tsx`: it exits before its result is rendered, and sets no exit code. The reviewer saw the lost result for a successful `--existing` deploy. A failed deploy and Ctrl-C were not run. Anyone who runs `deploy` in a terminal can meet it. Other views that exit right after a state change need the same check.
- `deno/cli/tasks/GenerateBundleTask.tsx:40`: it sets `Deno.exitCode`, which Ink's `signal-exit` resets. A script that uses the exit code of a failed interactive bundle build can get 0. This task was not run.
- `deno/cli/lib/deploy-headless.ts`: if the token contains a newline, `deploy` can print it. A CI job with a badly pasted token meets this. The reviewer reproduced it with a made-up token. By reading, upload errors are not redacted either.
- `deno/cli/lib/promote-headless.ts`, the reply to the promotion (also my "Proposed, not built" item): it does not check `isProduction`. If another promotion happens just before the hub reads the server for its reply, the CLI can wrongly say "it is now `production`". Found by reading.
- The documented scoped install permissions have no `osRelease`: `deno/.scripts/release.ts` (`SKMTC_PERMS`), `deno/cli/guide/tasks.md` and `deno/cli/CLAUDE.md`. `INSTALL_PERMISSIONS` in `deno/cli/lib/env-entry.test.ts` has the same gap. A Windows user with a scoped install meets this when a command loads Ink, also with `--json`. follow_on read that both installer scripts in the hub's source allow it. Nobody checked the scripts that skmtc.dev serves, or a real install. See [#351](https://github.com/skmtc/skmtc/issues/351).
- `deno/cli/components/PromoteView.tsx` and `toFreshStoredAuth` in `deno/cli/lib/hub-token.ts`: after Ctrl-C, a sign-in refresh can continue with no message. A second Ctrl-C might stop it before it stores the new token. A user with an expired sign-in can meet it when identity is slow or another command holds the lock. Found by reading. Other interactive commands that use `resolveHubAuth` need the same check.

From the reviewer's [last optional nits](https://github.com/skmtc/skmtc/pull/573#issuecomment-7314726967), found by reading. A user with a bad connection can meet them. "Promoted nothing" or "not confirmed" stays correct:

- `readServer` in `promote-headless.ts`: if the connection drops during a 2xx body, the message says "unexpected payload".
- `readReason` in the same file: if a timeout or Ctrl-C stops the read of an error body, the message does not name that cause.

From my self-review ([PR #573](https://github.com/skmtc/skmtc/pull/573)), dismissed because the ticket or the delivery check set the behavior:

- `deno/cli/commands/promote.tsx` and `failWithRecipe` in `deno/cli/lib/strict-mode.ts`: without `--version`, the error says "non-interactive mode" also in a terminal. Anyone who forgets `--version` there meets it. The text is shared.
- The 401 messages in `promote-headless.ts` name a scope and a role, and do not say to replace an expired or revoked token. A user with such a token meets them. The delivery check sets the scope text.

From follow_on (its summary, no link):

- `--json` in `promote`: a SIGINT during the POST ends the process with no result, and `production` may have moved. A canceled CI job can meet it. The ticket asks for "not confirmed" only after a timeout or a network error. `deploy` was not compared.
- `deno/cli/guide/tasks.md` (about lines 337-344) and `SKMTC_PERMS` in `deno/.scripts/release.ts`: they leave out `--allow-ffi`, and the guide says that the CLI uses no FFI. The installer source and `deno/cli/CLAUDE.md` include it, because anchors need it. A user with the guide's permissions who turns on anchors can meet it. This was not run.
- `skmtc --help` and `skmtc deploy --help`: they exit 1 when jsr.io cannot be reached, because of the registry check. `promote --help` works. A user with no network meets this.
- Not proven: real hub replies, scopes, roles, the alias move and the way back (the delivery lead's first use); a real Windows install; a run of 0.17.2 installed from JSR; and, on Windows, that the Ctrl-C test reaches the short gap before the result is rendered. These matter at the first real use, or when that view changes.
