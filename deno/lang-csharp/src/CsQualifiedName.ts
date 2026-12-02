/** Constructor arguments for {@link CsQualifiedName}. */
export type CsQualifiedNameArgs = {
  /** The namespace of the type. A keyword (`string`) and a type of the global namespace have none. */
  namespace: string | undefined
  name: string
}

/**
 * The name of a type with its namespace: `System.DateTimeOffset`. A type
 * with no namespace is its name: `string`.
 *
 * Code in a namespace writes the short name, and the file has a `using`
 * for the namespace. The target of an alias has no `using` to read, and
 * writes this form.
 */
export class CsQualifiedName {
  namespace: string | undefined
  name: string

  constructor({ namespace, name }: CsQualifiedNameArgs) {
    this.namespace = namespace
    this.name = name
  }

  toString(): string {
    return this.namespace === undefined ? this.name : `${this.namespace}.${this.name}`
  }
}
