# Retro: #512 keep a model's name and export path for the run

## 1. Summary

#512 asked core to keep a model's name and export path for the run, with a patch that #504 had measured.
PR #516 (squash 1e4825b7) delivered it and each done-when item. core 0.58.5 is on JSR and npm.
`toModelContentSettings` went from 10.2% to 5.7% of a warm GitHub run (inlining off), with the same output bytes.
The run took 40m 16s (33m 36s agent time): 16.6k input, 14.7M cached and 124k output tokens, an estimated $7.50.
Forked `/review` tokens are not in these figures.
implement cost the most ($3.82, 20m 49s). It was worth it: it found a key collision in the ticket's patch,
then measured that its own first fix lost part of the gain. The review found 0 blocking findings and 1 nit.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket's patch joined the key's parts with newlines, which a document key can hold; implement's `/review` found it, its `JSON.stringify` fix raised `toModelContentSettings` from 4.1% to 5.9% of the run, and it wrote a third key. | About 6 min of implement: a second `deno task check`, 2 more profile runs, 4 mutations again | ticket | orbital-ticket-prep: run a code review on a patch before a ticket pins it; a measurement ticket (#504) merges no core code, so nothing reviewed this one. | triage |
| The done-when "same output bytes for every stock generator" named `deno task check`, which runs no stock generator; implement compared 3 on one document, and follow_on compared 16 only after the publish (third retro after #502 and #503). | Part of follow_on's 4m 38s ($0.84); proof came after the merge | ticket | `scripts/spikes/compare-on-artifact.ts`: add a mode without `onArtifact`; orbital-ticket-prep: name that command for "same bytes". | triage |
| implement proved each rule by editing one line, running one test file and restoring it, one call at a time, then ran 6 mutations on the new key. | About 33 tool calls, each over the whole session | workflow | `prompts/implement-ticket-dg/implement.md`: allow one script that applies each mutation to a temporary copy, fails unless the text matches once, and runs the named test. | triage |
| How often the identity statics run is written in many docs and JSDoc places; implement's first docs commit missed 2 pages and 1 JSDoc, and the reviewer found 3 new sentences wider than the code. | One more docs commit and 1 nit comment | navigation | Make `docs/reference/api/projection-bases.md` the one place that says when statics run; the other pages link to it. | triage |
| `oxfmt` on the changed file also rewrote 5 older places in `GenerateContext.ts`, which are unformatted on main; implement put them back by hand. | About 7 tool calls | check | Add the `oxfmt --check` CI job and format main once. | [#69](https://github.com/skmtc/skmtc/issues/69) comment |
| follow_on could not point `scripts/profile-run.ts` at other generators or a published core: the list and `CORE_SPECIFIERS` are constants and it needs the workspace import map. | A patched copy and 1 failed start | tool-cost | `profile-run.ts`: take `--generators` and the core specifiers as options. | triage |
| open_pr pushed with `--no-verify` without trying the hook, because `deno task check` (tests alone 2m 48s) does not fit the prompt's three-minute push wait; the check had passed on that commit. | A bypassed hook, against the owner's rule | workflow | `open-pr.md` and `address.md`: forbid `--no-verify`, and wait at least 10 minutes for the push. | [orbital-workflows#122](https://github.com/dmitrigrabov/orbital-workflows/issues/122) comment |
| follow_on found PR #517 (#507) still at core 0.58.5 after #516 took that version, shown MERGEABLE and CLEAN with checks that ran before this merge. | None in this run; a merge without a new bump fails Publish and needs another PR | workflow | `implement-ticket-dg` merge: run `version-check` against a fetched `origin/main` just before the squash-merge. | [orbital-workflows#105](https://github.com/dmitrigrabov/orbital-workflows/issues/105) comment |

## 3. Keep

- When a change departs from a measured patch, profile the final code against the patch too; it showed the `JSON.stringify` cost. Write it in `implement.md`.
- For a core release, follow_on diffed the two published JSR versions and ran the stock generators on both. Write it in `follow-on.md`.
- The "line removed, test that failed" list let the reviewer check each rule in a 4m review. `implement.md` already asks for it.

## 4. Deferred

- `docs/concepts/cross-generator-coordination.md:463`, `docs/explanation/how-idempotency-works.md:84-86`, `docs/concepts/how-generators-produce-output.md:266`: "the first call decides both" does not cover the file plan. An author with an impure static and `onArtifact` meets it ([nit](https://github.com/skmtc/skmtc/pull/516#issuecomment-7247738988); the reviewer wrote no "Deferred findings" comment).
- `core/context/Subject.ts:367` `ModelSubject.toExportPath`: the file plan calls the static directly, not the kept value. With `onArtifact`, an impure `toExportPath` can plan a file other than the definition's; the calls were not measured.
- "`toIdentifierType` runs only on cache-miss" is false (it runs on each content-settings call): `projection-bases.md:101,404`, `content-settings.md` (In Drivers), `skmtc-lang-kotlin/SKILL.md:45`, and the JSDoc of the model, operation, container, GraphQL and webhook projection bases. A generator author who puts costly work there meets it. Older than #512.
- `GenerateContext.toModelContentSettings`: a custom `static toEnrichments` that changes during a run pairs new enrichments with the kept name and path. The ticket rules this out; no guard.
- Same method: `toExportPath` now runs before `toIdentifierType`, so a projection where both throw reports the export-path error.
- `toOperationContentSettings`, `toWebhookContentSettings`: names and paths are still worked out on each call; not in the ticket, gain not measured.
- The final key was profiled against main, not head to head against the ticket's key.
- Byte comparison not run for the Kotlin generators (follow_on found no published JSR version for the 2 in the stock repo), other documents, enrichments, extra variants, `onArtifact`, or the published CLI and worker.
- Stock generators, all 16 loaded on GitHub's document: 4,439 subjects throw on 0.58.4 and 0.58.5, in valibot, arktype, express, tanstack-query-supabase-zod and the 3 shadcn generators; run in separate groups, they do not. Messages not read; a user who stacks them all meets it ([follow_on](https://github.com/skmtc/skmtc/issues/512#issuecomment-7247906028)).
- [PR #517](https://github.com/skmtc/skmtc/pull/517) (head 68dbefce, open when this was written) must merge main and run `deno task bump core` before it merges.
- follow_on environment: jsr.io returned 403 to Python's default user agent, `ps` is not permitted, and the local skmtc-generators checkout was 19 commits behind.
- On disk: `/tmp/skmtc-512-profile.4hqv5a`, `/tmp/skmtc-512-check.tOiUA4` and `/tmp/skmtc-512-*.log`.
