/**
 * The names of one list that must differ: the fields of a struct, the
 * parameters of a function, the constants of an enum.
 *
 * Two names of the document can give one Go name: `user-id` and `user_id`
 * both give `UserID`. Go refuses two fields or two parameters of one name,
 * so the second one gets a number: `UserID2`.
 */
export class GoNameScope {
  #taken: Set<string>;

  /** `reserved` holds the names that the list has before the first claim. */
  constructor(reserved: Iterable<string> = []) {
    this.#taken = new Set(reserved);
  }

  /** Returns `name`, or `name` with the first free number, and takes it. */
  claim(name: string): string {
    const free = this.#taken.has(name) ? this.#toNumbered(name) : name;

    this.#taken.add(free);

    return free;
  }

  #toNumbered(name: string): string {
    let number = 2;

    while (this.#taken.has(`${name}${number}`)) {
      number += 1;
    }

    return `${name}${number}`;
  }
}
