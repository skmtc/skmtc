import type { Stringable } from '@skmtc/core'
import type { Maybe } from '@skmtc/core/Nothing'
import type { KtAnnotation } from './KtAnnotation.ts'
import { KtAssignedValue } from './KtClauses.ts'

/** A single primary-constructor parameter of a Kotlin class. */
export type KtParameterArgs = {
  /**
   * The FINAL property name — already sanitized by the generator
   * (`sanitizePropertyName(camelCase(wireName))`); may be backticked.
   */
  name: string
  type: Stringable
  /** Whether the type is nullable (`Type?`). */
  nullable?: boolean
  /** The default (` = …`), or `nothing`: `null` for optional properties. */
  defaultValue: Maybe<Stringable>
  /** Annotations rendered one per line above the parameter (e.g. `@SerialName("…")`). */
  annotations?: KtAnnotation[]
  /**
   * Visibility modifier rendered after the annotations, before `val`
   * (`@Anno private val service: …` — Kotlin's conventional order).
   * `nothing` = Kotlin's public default — keyword only to restrict.
   */
  visibility: Maybe<KtParameterVisibility>
}

/** The visibility that a constructor parameter can state. */
export type KtParameterVisibility = 'private' | 'protected' | 'internal'

/**
 * Renders a Kotlin primary-constructor parameter list, **parentheses
 * included** — `(\n    val id: String\n)`. The value owns its
 * delimiters: a data-class value interpolates this directly
 * (`${parameters}${supertypeClause}`), and the definition renders only
 * `${head}${value}`. Each parameter is a `val` property (public by
 * default).
 *
 * No trailing comma after the last parameter — a cosmetic non-decision:
 * trailing commas are the consumer's formatter's territory (ktfmt adds
 * them, ktlint can enforce either way) and SKMTC renders unformatted by
 * design.
 */
export class KtParameterList {
  parameters: KtParameter[]

  constructor(parameters: KtParameterArgs[]) {
    this.parameters = parameters.map(parameter => new KtParameter(parameter))
  }

  toString(): string {
    return `(\n${this.parameters.join(',\n')}\n)`
  }
}

/**
 * One parameter of a primary constructor, with its annotations above it:
 * `    private val service: UsersService`.
 */
class KtParameter {
  name: string
  type: Stringable
  nullable: boolean
  /** What follows the type: ` = null`. */
  defaultValue: Maybe<KtAssignedValue>
  annotations: KtAnnotation[]
  visibility: Maybe<KtVisibilityModifier>

  constructor({
    name,
    type,
    nullable = false,
    defaultValue,
    annotations = [],
    visibility
  }: KtParameterArgs) {
    this.name = name
    this.type = type
    this.nullable = nullable
    this.defaultValue = defaultValue.map(value => new KtAssignedValue(value))
    this.annotations = annotations
    this.visibility = visibility.map(keyword => new KtVisibilityModifier(keyword))
  }

  toString(): string {
    const annotations = this.annotations.map(annotation => `    ${annotation}\n`).join('')
    const nullable = this.nullable ? '?' : ''

    return `${annotations}    ${this.visibility}val ${this.name}: ${this.type}${nullable}${this.defaultValue}`
  }
}

/** A visibility keyword, with the space before `val`: `private `. */
class KtVisibilityModifier {
  keyword: KtParameterVisibility

  constructor(keyword: KtParameterVisibility) {
    this.keyword = keyword
  }

  toString(): string {
    return `${this.keyword} `
  }
}
