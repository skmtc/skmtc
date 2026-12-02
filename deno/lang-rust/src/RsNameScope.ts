/**
 * The names of one list that must differ: the fields of a struct, the
 * variants of an enum, the parameters of a function.
 *
 * Two names of the document can give one Rust name: `user-id` and
 * `user_id` both give `user_id`. Rust refuses two fields or two variants
 * of one name, so the second one gets a number: `user_id2`.
 */
export class RsNameScope {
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
    let number = 2

    while (this.#taken.has(`${name}${number}`)) {
      number += 1
    }

    return `${name}${number}`
  }
}
