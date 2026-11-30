/**
 * The names of one Python scope: the fields of a class, or the parameters
 * of a function.
 *
 * Two names of a document can give one Python name: `user-id` and
 * `user_id` both give `user_id`, and `+1` and `-1` both give `_1`. Python
 * accepts two fields of one name and keeps the last, and refuses two
 * parameters of one name. A scope gives each name once: the second claim
 * of a name gets a number (`user_id_2`).
 *
 * Names that the scope has already, such as `self`, go in as reserved.
 *
 * @example
 * ```typescript
 * const names = new PyNameScope(['self'])
 *
 * names.claim('user_id') // 'user_id'
 * names.claim('user_id') // 'user_id_2'
 * names.claim('self')    // 'self_2'
 * ```
 */
export class PyNameScope {
  #taken: Set<string>

  constructor(reserved: Iterable<string> = []) {
    this.#taken = new Set(reserved)
  }

  /** The name when it is free, or else the name with the first number that is free. */
  claim(name: string): string {
    const free = this.#taken.has(name) ? this.#toNumbered(name) : name

    this.#taken.add(free)

    return free
  }

  #toNumbered(name: string): string {
    let number = 2

    while (this.#taken.has(`${name}_${number}`)) {
      number += 1
    }

    return `${name}_${number}`
  }
}
