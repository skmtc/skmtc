/**
 * The run that is generating now. A run is synchronous, so there is one at
 * most. The naming static of a projection class reads it: the name a run
 * gave a model, with its counter, is then the answer to a direct call of the
 * static too. Internal: `mod.ts` does not list this file.
 */

import type { Lang } from '@/dsl/Lang.ts'
import type { RefParts } from '@/helpers/refFns.ts'

/** What a run needs to name a model. */
export type ModelNameArgs = {
  /** The projection class. The run keeps a model's name by it. */
  projection: object
  lang: Lang
  generatorId: string
  ref: RefParts
  variant: string
  /** The caller's options. A name with options is not kept. */
  options: unknown
  /** The name and the export path as the generator gives them. */
  toBase: () => { name: string; exportPath: string }
}

export type ActiveRun = {
  /** The name the run gives the model. */
  toNameInRun: (args: ModelNameArgs) => string
}

type State = {
  run: ActiveRun | undefined
  /** How many callers now ask for names as the generator gives them. */
  baseNames: number
}

const state: State = { run: undefined, baseNames: 0 }

/** Calls `fn` with `run` as the run that is generating. */
export const whileGenerating = <Result>(run: ActiveRun, fn: () => Result): Result => {
  const previous = state.run

  state.run = run

  try {
    return fn()
  } finally {
    state.run = previous
  }
}

/** Calls `fn` with each naming static answering as its generator wrote it: the run asks this way for the name it then resolves. */
export const withBaseNames = <Result>(fn: () => Result): Result => {
  state.baseNames += 1

  try {
    return fn()
  } finally {
    state.baseNames -= 1
  }
}

/** The run a naming static asks, or `undefined` when it answers as its generator wrote it. */
export const findActiveRun = (): ActiveRun | undefined =>
  state.baseNames > 0 ? undefined : state.run
