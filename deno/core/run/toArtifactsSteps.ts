import { CoreContext } from '@/context/CoreContext.ts'
import type { ArtifactStep } from '@/context/generateTypes.ts'
import type { toArtifacts, TransformArgs } from '@/run/toArtifacts.ts'
import { toRunResult } from '@/run/toRunResult.ts'

/**
 * Runs what {@link toArtifacts} runs with `onArtifact`, in steps. Each
 * `next()` runs until a file is complete, and yields that file. The run then
 * stops, so the caller can write the file and wait for the write before it
 * asks for the next step. Nothing runs before the first `next()`.
 *
 * The generator returns the result of `toArtifacts` with `onArtifact`:
 * `artifacts` is `{}`, and `manifest` and `logs` are complete.
 *
 * - A run with `attribution.postPass` or `inspect` yields every file at the
 *   end.
 * - A run that fails yields no more files, and returns the failed result: a
 *   `RUN_FAILED` issue and no files. The caller must drop what it got before.
 * - To stop early, leave the `for...of` loop or call `return()`. The run
 *   closes what it opened and makes no more files. The caller must drop what
 *   it got.
 *
 * Do not change `document` or `settings` until the generator ends: each step
 * reads them again.
 *
 * Two runs can be open at one time in one process: a run that is paused does
 * not change the names of another.
 *
 * @example
 * ```typescript
 * // `using` stops the run also when a write throws.
 * using steps = toArtifactsSteps(args)
 * let step = steps.next()
 *
 * while (!step.done) {
 *   await Deno.writeTextFile(step.value.path, step.value.content)
 *   step = steps.next()
 * }
 *
 * const { manifest } = step.value
 * ```
 */
export function* toArtifactsSteps({
  traceId,
  spanId,
  startAt,
  logsPath,
  silent,
  logLevel,
  ...args
}: Omit<TransformArgs, 'onArtifact'>): Generator<
  ArtifactStep,
  ReturnType<typeof toArtifacts>,
  void
> {
  const context = new CoreContext({ spanId, logsPath, silent, logLevel })
  const result = yield* context.toArtifactsSteps({ ...args, silent })

  return toRunResult({ result, traceId, spanId, startAt })
}
