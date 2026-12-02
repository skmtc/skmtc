/** Constructor arguments for {@link ErlangVariable}. */
export type ErlangVariableArgs = {
  /** The name at the outer level: `Value`. It starts with a capital letter. */
  name: string
  /** How many expressions that bind this name are around this one. */
  depth: number
}

/**
 * A variable of generated code, at a depth of nesting: `Value`, and
 * `Value1` inside an expression that already has a `Value`.
 *
 * A `fun` and a comprehension bind variables of their own. Erlang warns
 * about a variable of an inner one that has the name of an outer one
 * (`variable 'Value' shadowed`), so each level has its own names.
 */
export class ErlangVariable {
  name: string
  depth: number

  constructor({ name, depth }: ErlangVariableArgs) {
    this.name = name
    this.depth = depth
  }

  toString(): string {
    return `${this.name}${this.depth === 0 ? '' : this.depth}`
  }
}
