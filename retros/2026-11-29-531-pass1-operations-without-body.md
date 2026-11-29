# Retro: #531, pass 1 keeps each operation without its body

## 1. Summary

#531 asked that a run with `onArtifact` keep each pass 1 operation without its parameters, request body, responses and path item. The ticket comment added a condition: the file plan reads operations through `toEnrichments`/`toExportPath`, so the plan must read operations built again. PR #534 delivered this as core 0.59.3 (squash 08891b05, published, CI green). The review found 0 blocking findings and 2 nits. The byte check found 30 of 30 pairs the same with `onArtifact`, and follow_on found 44 of 44 the same without it.

The heap figures follow, smallest heap, from base to branch, for Graph and for Cloudflare dedup:

| Measured by | Input | Graph | Cloudflare dedup |
| --- | --- | --- | --- |
| implement (`--max-old-space-size`) | parsed | 291 → 244 MB | 151 → 151 MB |
| implement (`--max-old-space-size`) | copies | 322 → 271 MB | 163 → 151 MB |
| follow_on (`--max-heap-size`) | off-heap | 313 → 223 MB | 156 → 149 MB |

The ticket's figures, 219 → 152 and 118 → 103, could not be reproduced.

Run `2026-11-29-vh3vpv`: 1h 22m, 18,444 input, 46.4M cached and 211,670 output tokens, about $19.27. implement cost the most ($9.21, 31 min); most of that was the 30-pair byte check and three heap bisections, which the done-when required, so it was worth it. review ($7.20) found no defect, but it traced every reader of the stripped operations, which is the evidence the change needed.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket's heap figures (219 → 152, 118 → 103) came from a harness that is not in the repository. implement ran the heap bisection twice (parsed, then `--input copies`) to guess its input, and follow_on wrote a third input kind (off-heap bytes) and still could not reproduce the figures. | ~25 min across implement and follow_on, 3 heap runs | ticket | orbital-ticket-prep: a ticket that states measured figures names the exact command, flags and input kind that produced them, or commits the harness. | triage |
| `compare-on-artifact.ts` has no run without `onArtifact` and a hard-coded `--max-old-space-size`, so implement left the done-when's "without onArtifact" half unproven, and follow_on patched a copy to run it and to use the ticket's `--max-heap-size`. The PR table and the ticket name different flags. | ~5 min in follow_on, and one done-when half proven only after the merge | tool-cost | `deno/scripts/spikes/compare-on-artifact.ts`: add `--without-artifact` and a `--heap-flag` option. | [#535](https://github.com/skmtc/skmtc/issues/535) |
| follow_on's turn ended while its background heap run was going; the run was killed and two input kinds were rerun in the foreground. implement avoided this only by arming a Monitor. | a few minutes, one lost heap run | workflow | implement-ticket-dg: give steps a sanctioned way to wait on a background job of 30+ minutes. | [orbital-workflows#92](https://github.com/dmitrigrabov/orbital-workflows/issues/92) |
| implement first timed Graph with `gen-typescript` alone, which has no operation projection, so the plan's extra rebuild did not show; it had to run a second timing with an operation stack. | ~3 min | navigation | `compare-on-artifact.ts` header: say that `time` for operation-side changes needs a set with an operation generator (the default stack). | triage |
| The self-review found that the reference page's cost figures (0.4 s plan, 3.0 s run) went stale when the plan began to build operations again; the ticket listed no docs passage. | one re-measure, ~5 min | review-rule | Reviewer rules: a change that adds work to a run greps `docs/` for "costs time" and "s, not" figures and asks for a re-measure. | triage |

## 3. Keep

- Testing the trap by recording what a static saw (`onResponsesExportPath`) plus the order the files are given in. Bytes alone cannot catch a plan that reads stripped operations, because unknown files are given at the end. Write this in `deno/core/context/CLAUDE.md` next to the leak-test pattern.
- Mutating the guarding line, seeing the named test fail, and restoring it, for each rule (plan reads stripped, stripping off, removed path parameters). This is already in the workflow prompt; keep it.

## 4. Deferred

- `deno/core/context/BuiltOnRead.ts` `OperationsOnRead.#list` ignores `#planned`. A projection static that lists `document.operations` while the plan is built gets a different object for the same subject, and every operation is kept for the rest of the run. Reviewer nit, https://github.com/skmtc/skmtc/pull/534#issuecomment-7257243422.
- `deno/core/context/Subject.ts`: no test checks the throw for a read outside a step after `planBuilt()`. It now depends on `planBuilt()` being called. Reviewer nit, same comment.
- Webhooks still keep their full body in pass 1 (`toWebhooksV3` in the three dialects). Large webhook-heavy documents keep this memory in runs with `onArtifact`.
- The plan builds each operation with an operation projection one extra time: Graph +7%, about +0.25 s, measured by implement.
- The 128 MB Worker-peak claim in the ticket was not measured; no step ran a Worker.
- On both `cloudflare.json` copies (`core/_schemas` and the public one), the stock stacks end in RUN_FAILED with no files, on base and merged. Cause: a case clash of names (`Registered definition mismatch`). Anyone who generates from Cloudflare meets it.
- Manifest key order differs between runs with and without `onArtifact` (seen by follow_on on GitHub with a probe generator, on base too). This shows up for a host that hashes manifests across modes.
