/**
 * The names of one list that must differ: the fields of a case class, the
 * cases of an enum, the values that a `for` binds.
 *
 * Two names of the document can give one Scala name: `user-id` and
 * `user_id` both give `userId`. Scala refuses two fields of one name, so
 * the second one gets a number: `userId2`.
 */
export class ScalaNameScope {
  #taken: Set<string>

  /** `reserved` holds the names that the list has before the first claim. */
  constructor(reserved: Iterable<string> = []) {
    this.#taken = new Set(reserved)
  }

  /** Returns `name`, or `name` with the first free number, and takes it. */
  claim(name: string): string {
    const free = this.#taken.has(name) ? this.#toNumbered(name) : name

    this.#taken.add(free)

    return free
  }

  #toNumbered(name: string): string {
    // A name in backticks keeps its number inside them: `type2`.
    const [, open, text, close] = name.match(/^(`?)(.*?)(`?)$/) ?? []
    let number = 2

    while (this.#taken.has(`${open}${text}${number}${close}`)) {
      number += 1
    }

    return `${open}${text}${number}${close}`
  }
}
