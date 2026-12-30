/**
 * The run that is generating now. A step of a run is synchronous, so there is
 * one at most. A run that is paused between two steps is not it. The naming
 * static of a model or operation projection class reads it: the name a run
 * gave a definition, with its counter, is then the answer to a direct call of
 * the static too. Internal: `mod.ts` does not list this file.
 */

import type { Lang } from '@/dsl/Lang.ts'
import type { ToModelExportPathArgs, ToModelIdentifierNameArgs } from '@/dsl/model/types.ts'
import type {
  ToOasOperationExportPathArgs,
  ToOasOperationIdentifierNameArgs
} from '@/dsl/operation/oas/types.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { RefParts } from '@/helpers/refFns.ts'
import type { WorkspacePath } from '@/types/WorkspacePath.ts'

/**
 * A model projection class as the run names its models: the statics the run
 * reads, with the run's own enrichments.
 *
 * The statics are methods, not function properties. TypeScript compares a
 * method's parameters both ways, so a projection class with any enrichment
 * and option types fits.
 */
export type NamedModelProjection = {
  id: string
  lang: Lang
  toIdentifierName(args: ToModelIdentifierNameArgs<unknown, unknown>): string
  toExportPath(args: ToModelExportPathArgs<unknown, unknown>): WorkspacePath
}

/** Whether `value` is a class with the statics of {@link NamedModelProjection}: a naming static is called on its class, or away from it. */
export const isNamedModelProjection = (value: unknown): value is NamedModelProjection =>
  typeof value === 'function' &&
  'id' in value &&
  'lang' in value &&
  'toIdentifierName' in value &&
  'toExportPath' in value

/** Whether `value` is a class with the statics of {@link NamedOperationProjection}. */
export const isNamedOperationProjection = (value: unknown): value is NamedOperationProjection =>
  isNamedModelProjection(value) && 'type' in value && value.type === 'oasOperation'

/** The model a naming static asks the run about. */
export type ModelNameArgs = {
  /** The projection class the static was called on. The run keeps a model's name by it. */
  projection: NamedModelProjection
  ref: RefParts
  variant: string
  /** The caller's options. The run keeps no name with options. */
  options: unknown
}

/**
 * An operation projection class, or the class of an Index, as the run names
 * its operations. See {@link NamedModelProjection}.
 */
export type NamedOperationProjection = {
  id: string
  lang: Lang
  toIdentifierName(args: ToOasOperationIdentifierNameArgs<unknown, unknown>): string
  toExportPath(args: ToOasOperationExportPathArgs<unknown, unknown>): WorkspacePath
}

/** The operation a naming static asks the run about. */
export type OperationNameArgs = {
  /** The projection class the static was called on. The run keeps an operation's name by it. */
  projection: NamedOperationProjection
  operation: OasOperation
  variant: string
  /** The caller's options. The run keeps no name with options. */
  options: unknown
}

export type ActiveRun = {
  /** The name the run gave the model, or `undefined` when the run has not named it. */
  findModelName: (args: ModelNameArgs) => string | undefined
  /** The name the run gave the operation, or `undefined` when the run has not named it. */
  findOperationName: (args: OperationNameArgs) => string | undefined
}

type State = {
  run: ActiveRun | undefined
  /** How many callers now ask for names as the generator gives them. */
  baseNames: number
}

const state: State = { run: undefined, baseNames: 0 }

/**
 * Calls `fn` with `run` as the run that is generating. `fn` is one step of
 * the run at most, and does not pause: the run stays set until `fn` returns.
 */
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
