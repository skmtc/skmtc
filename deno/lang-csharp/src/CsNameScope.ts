/**
 * The names of one list that must differ: the properties of a record, the
 * members of an enum, the parameters of a method.
 *
 * Two names of the document can give one C# name: `user-id` and `user_id`
 * both give `UserId`. C# refuses two members of one name, so the second
 * one gets a number: `UserId2`.
 */
export class CsNameScope {
  #taken: Set<string>

  /**
   * `reserved` holds the names that the list has before the first claim:
   * the name of the record itself, which no property can have, and
   * {@link import('@/src/keywords.ts').csRecordMembers}.
   */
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
    const number = Array.from({ length: this.#taken.size + 1 }, (_, index) => index + 2).find(
      candidate => !this.#taken.has(`${name}${candidate}`)
    )

    return `${name}${number}`
  }
}
