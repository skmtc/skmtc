/**
 * The names of one list that must differ: the properties of a struct, the
 * parameters of an initializer, the cases of an enum.
 *
 * Two names of the document can give one Swift name: `user-id` and
 * `user_id` both give `userId`. Swift refuses two members of one name, so
 * the second one gets a number: `userId2`.
 */
export class SwiftNameScope {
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
    // A name in backticks is a keyword, and a keyword with a number is not one.
    const plain = name.replaceAll('`', '')

    // One more candidate than the names that are taken: one of them is free.
    const candidates = Array.from(
      { length: this.#taken.size + 1 },
      (_, index) => `${plain}${index + 2}`
    )

    return candidates.find(candidate => !this.#taken.has(candidate)) ?? plain
  }
}
