import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** Constructor arguments for {@link PyDictEntry}. */
export type PyDictEntryArgs = {
  /** The key as it is on the wire. It renders as a string literal. */
  key: string
  value: Stringable
}

/** One entry of a dict display: `"petId": pet_id`. */
export class PyDictEntry {
  key: string
  value: Stringable

  constructor({ key, value }: PyDictEntryArgs) {
    this.key = key
    this.value = value
  }

  toString(): string {
    return `${toStringLiteral(this.key)}: ${this.value}`
  }
}

/**
 * A dict display with string keys: `{"limit": limit, "status": status}`.
 * With no entries it renders `{}`.
 */
export class PyDict {
  entries: List<PyDictEntry>

  constructor(entries: (PyDictEntry | Maybe<PyDictEntry>)[]) {
    this.entries = new List(entries)
  }

  toString(): string {
    return `{${this.entries}}`
  }
}
