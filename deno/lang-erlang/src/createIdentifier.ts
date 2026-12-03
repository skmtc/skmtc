import { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'

/**
 * Single source of truth for the vocabulary: {@link ErlangEntityType}
 * derives from it, so the type and the {@link isErlangEntityType} guard
 * cannot differ.
 */
const erlangEntityTypes = ['module', 'type', 'function'] as const

/**
 * The kinds of declaration that Erlang output has:
 *
 * - `'module'`: the module itself: the attributes below its `-module`
 *   line, such as its `-moduledoc`. The name is the name of the module,
 *   and of its file. Other modules read its types and functions through
 *   that name: `order_model:t()`.
 * - `'type'`: `-type order_id() :: binary().`, one type in a module.
 * - `'function'`: `name(…) -> … .`, one function in a module. Its
 *   `typeName` is its arity: Erlang knows a function by its name and the
 *   number of its arguments (`decode/1`).
 */
export type ErlangEntityType = (typeof erlangEntityTypes)[number]

const erlangEntityTypeSet: ReadonlySet<string> = new Set(erlangEntityTypes)

/** Whether an opaque `type` string is one that Erlang output has. */
export const isErlangEntityType = (type: string): type is ErlangEntityType =>
  erlangEntityTypeSet.has(type)

/**
 * Narrows the engine's opaque `type: string` to {@link ErlangEntityType}.
 * Throws on any other type: an identifier that was made for another
 * language reached the Erlang renderer.
 */
export const toErlangEntityType = (type: string): ErlangEntityType => {
  if (!isErlangEntityType(type)) {
    throw new Error(`Unknown Erlang entity type: ${type}`)
  }

  return type
}

/** A module identifier: the forms below `-module(order_model).`. */
export const createModule = (name: string): ErlangIdentifier =>
  new ErlangIdentifier({ name, type: 'module' })

/** A type identifier: `-type order_id() :: `. */
export const createType = (name: string): ErlangIdentifier =>
  new ErlangIdentifier({ name, type: 'type' })

/** Arguments for {@link createFunction}. */
export type CreateFunctionArgs = {
  /** The number of arguments of the function. */
  arity: number
  /** Whether the module exports the function. Defaults to `true`. */
  exported?: boolean
}

/** A function identifier: the file or the module exports it as `decode/1`. */
export const createFunction = (
  name: string,
  { arity, exported }: CreateFunctionArgs,
): ErlangIdentifier =>
  new ErlangIdentifier({ name, typeName: `${arity}`, exported, type: 'function' })
