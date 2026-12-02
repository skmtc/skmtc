/** The names that a claim cannot have when the caller gives none. */
const NONE: ReadonlySet<string> = new Set()

/**
 * The names of one list that must differ: the components of a record,
 * the constants of an enum, the nested types of a file.
 *
 * Two names of the document can give one Java name: `user-id` and
 * `user_id` both give `userId`. Java refuses two components of one name,
 * so the second one gets a number: `userId2`.
 */
export class JavaNameScope {
  #taken: Set<string>

  /** `reserved` holds the names that the list has before the first claim. */
  constructor(reserved: Iterable<string> = []) {
    this.#taken = new Set(reserved)
  }

  /**
   * Returns `name`, or `name` with the first free number, and takes it.
   *
   * `hidden` holds names that are not in the list and that the claim
   * cannot have: the types that a nested type of the same name would
   * hide. The scope reads the set and does not copy it.
   */
  claim(name: string, hidden: ReadonlySet<string> = NONE): string {
    const free = this.#isFree(name, hidden) ? name : this.#toNumbered(name, hidden)

    this.#taken.add(free)

    return free
  }

  #isFree(name: string, hidden: ReadonlySet<string>): boolean {
    return !this.#taken.has(name) && !hidden.has(name)
  }

  #toNumbered(name: string, hidden: ReadonlySet<string>): string {
    let number = 2

    while (!this.#isFree(`${name}${number}`, hidden)) {
      number += 1
    }

    return `${name}${number}`
  }
}
