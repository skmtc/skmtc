import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import { SwiftRawValue } from '@/src/SwiftEnumCase.ts'
import { SwiftStringLiteral } from '@/src/SwiftStringLiteral.ts'

/** Constructor arguments for {@link SwiftStringCase}. */
export type SwiftStringCaseArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  /** The string of the case, as the document has it: `in_progress`. */
  value: string
}

/**
 * One case of an enum whose raw type is `String`: a value of an enum of
 * strings, or a key of `CodingKeys`.
 *
 * ```swift
 * case shipped
 * case inProgress = "in_progress"
 * ```
 *
 * Swift gives a case with no raw value its own name as the string. So a
 * case whose name is its string is written with the name only, as a
 * person writes it. The backticks of a keyword are not a part of the
 * name: ``case `class` `` has the string `class`.
 */
export class SwiftStringCase {
  name: string
  value: string
  /** The string, where Swift does not give it from the name. */
  rawValue: Maybe<SwiftRawValue>

  constructor({ name, value }: SwiftStringCaseArgs) {
    this.name = name
    this.value = value

    this.rawValue = name.replaceAll('`', '') === value
      ? nothing
      : new Present(new SwiftRawValue(new SwiftStringLiteral(value)))
  }

  toString(): string {
    return `case ${this.name}${this.rawValue}`
  }
}
