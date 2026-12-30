import type { Stringable } from '@skmtc/core'

/**
 * A type after its colon: the type of a value (`val timeout: Long`), or the
 * return type of a function after its parameters (`: User`).
 */
export class KtTypeAnnotation {
  type: Stringable

  constructor(type: Stringable) {
    this.type = type
  }

  toString(): string {
    return `: ${this.type}`
  }
}

/**
 * A value after its `=`: the default of a parameter (` = null`), or the
 * expression body of a function (` = service.getUsersId(id)`).
 */
export class KtAssignedValue {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}
