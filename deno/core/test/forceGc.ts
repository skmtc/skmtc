/**
 * A full garbage collection, for tests that check what a run lets go.
 * `deno test` gives no `gc` of its own, so V8's is exposed here.
 *
 * A `WeakRef` keeps its target until the job that made or read it ends, so
 * a test reads one only after an `await`.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

setFlagsFromString('--expose-gc')

const gc: unknown = runInNewContext('gc')

export const forceGc = (): void => {
  if (typeof gc !== 'function') {
    throw new Error('V8 did not expose gc')
  }

  gc()
}

/** Lets the current job end, so a `WeakRef` made in it no longer keeps its target. */
export const nextJob = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))
