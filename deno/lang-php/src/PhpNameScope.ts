import { PhpName } from '@/src/PhpName.ts'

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

/**
 * The names of the properties of one class, or of the parameters of one
 * function, from the keys of the document: `ship_to` is `shipTo`, and a
 * second key that gives `shipTo` is `shipTo2`.
 */
export class PhpVariableNames extends PhpNameScope {
  /** Returns the PHP name of `text`, with no `$`, and takes it. */
  override claim(text: string): string {
    return super.claim(new PhpName(text).toVariableName())
  }
}

/** The names of the cases of one enum, from its values: `in_transit` is `InTransit`. */
export class PhpCaseNames extends PhpNameScope {
  /** Returns the name of the case of the value `text`, and takes it. */
  override claim(text: string): string {
    return super.claim(new PhpName(text).toCaseName())
  }
}
