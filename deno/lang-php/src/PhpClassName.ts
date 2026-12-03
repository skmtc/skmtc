/** Constructor arguments for {@link PhpClassName}. */
export type PhpClassNameArgs = {
  /** The namespace of the class, with no leading backslash. `''` is the global namespace. */
  namespace: string
  /** The name of the class in its namespace: `Client`. */
  short: string
}

/**
 * The full name of a class, an interface, an enum or a trait:
 * `GuzzleHttp\Client`. A `use` line names a class by its full name, and
 * the code of the file then names it by `short`.
 */
export class PhpClassName {
  namespace: string
  short: string

  constructor({ namespace, short }: PhpClassNameArgs) {
    this.namespace = namespace
    this.short = short
  }

  /** Reads a full name: `GuzzleHttp\Exception\GuzzleException`, `JsonSerializable`. */
  static parse(qualified: string): PhpClassName {
    const end = qualified.lastIndexOf('\\')

    return new PhpClassName({
      namespace: qualified.slice(0, Math.max(end, 0)),
      short: qualified.slice(end + 1),
    })
  }

  toString(): string {
    return this.namespace === '' ? this.short : `${this.namespace}\\${this.short}`
  }
}
