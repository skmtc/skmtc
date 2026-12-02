/**
 * The names of one list that must differ: the properties of a class, the
 * cases of an enum, the parameters of a function.
 *
 * Two names of the document can give one PHP name: `user-id` and `user_id`
 * both give `userId`. PHP refuses two properties, two cases or two
 * parameters of one name, so the second one gets a number: `userId2`.
 *
 * @example
 * ```typescript
 * const names = new PhpNameScope(['data'])
 *
 * names.claim('userId') // 'userId'
 * names.claim('userId') // 'userId2'
 * names.claim('data')   // 'data2'
 * ```
 */
export class PhpNameScope {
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
