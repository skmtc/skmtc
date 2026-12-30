/**
 * A flag that OpenAPI gives a default, so a document can leave it out. The
 * field of an OAS class holds the value that applies: the written one, or the
 * default.
 */
export type DefaultedFlag =
  | 'required'
  | 'explode'
  | 'allowEmptyValue'
  | 'allowReserved'
  | 'deprecated'
  | 'nullable'
  | 'readOnly'
  | 'writeOnly'

/**
 * Key of the flags that a node was given no value for. A symbol, so it stays
 * out of `Object.keys` and `JSON.stringify`.
 */
export const leftOutFlags: unique symbol = Symbol('leftOutFlags')

/** The flags that a node was given no value for: each of its fields holds the default. */
export type LeftOutFlags = readonly DefaultedFlag[]

/** The input of a node, as far as its flags go. */
type FlagFields = { readonly [Flag in DefaultedFlag]?: unknown }

/** A node that knows which of its flags were left out. */
type HasLeftOutFlags = { readonly [leftOutFlags]: LeftOutFlags }

/** Each list that {@link toLeftOutFlags} gave, by its flags. Most nodes leave out the same ones, so they share a list. */
const sharedLists = new Map<string, LeftOutFlags>()

/** The flags of `flags` that `fields` leaves out, for the constructor of an OAS class. */
export const toLeftOutFlags = (fields: FlagFields, flags: readonly DefaultedFlag[]): LeftOutFlags => {
  const leftOut = flags.filter(flag => fields[flag] === undefined)
  const key = leftOut.join()
  const shared = sharedLists.get(key) ?? Object.freeze(leftOut)

  sharedLists.set(key, shared)

  return shared
}

/**
 * The flag as it was given to the node, or `undefined` when it was left out
 * and the field holds the default. For code that writes a node out again or
 * copies it. All other code reads the field.
 */
export const toWrittenFlag = <Flag extends DefaultedFlag>(
  node: HasLeftOutFlags & { readonly [Name in Flag]: boolean },
  flag: Flag
): boolean | undefined => (node[leftOutFlags].includes(flag) ? undefined : node[flag])

/** The fields of a node for `JSON.stringify`, without the flags that were left out. */
export const toWrittenFields = (node: HasLeftOutFlags): object => {
  const leftOut: readonly string[] = node[leftOutFlags]

  return leftOut.length === 0
    ? node
    : Object.fromEntries(Object.entries(node).filter(([name]) => !leftOut.includes(name)))
}
