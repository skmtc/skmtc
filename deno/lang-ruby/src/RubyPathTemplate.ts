import type { Stringable } from '@skmtc/core/Stringable'
import { RubyList } from '@/src/RubyList.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'

/** A `{name}` of a path. A string split by it has the names at the odd places. */
const PLACEHOLDER = /{([^}]*)}/

/** Constructor arguments for {@link RubyPathTemplate}. */
export type RubyPathTemplateArgs = {
  /** The path as the document writes it: `/pets/{petId}`. */
  path: string
  /**
   * The Ruby expression for each `{name}` of the path, by the name. A
   * name with no expression is written as it is.
   */
  values?: ReadonlyMap<string, Stringable>
}

/**
 * The path of an operation as a Ruby string that reads its parameters:
 * `/pets/{petId}` is `"pets/#{escape(pet_id)}"`.
 *
 * The path has no leading slash: Faraday and `URI` add a path with none
 * to the path of the base URL. The text between two parameters is written
 * as {@link toStringLiteral} writes it, so a `#` or a quote of the path
 * is not code.
 */
export class RubyPathTemplate {
  /** The names in the path, in order: `['petId']`. */
  placeholders: string[]
  parts: RubyList<RubyPathText | RubyInterpolation>

  constructor({ path, values = new Map() }: RubyPathTemplateArgs) {
    const segments = path.replace(/^\/+/, '').split(PLACEHOLDER)

    this.placeholders = segments.filter((_segment, index) => index % 2 === 1)

    this.parts = new RubyList(
      segments.map((segment, index) =>
        index % 2 === 1
          ? new RubyInterpolation(values.get(segment) ?? segment)
          : new RubyPathText(segment)
      ),
      { separator: '' }
    )
  }

  toString(): string {
    return `"${this.parts}"`
  }
}

/** The text of a path between two parameters, as the inside of a Ruby string. */
class RubyPathText {
  text: string

  constructor(text: string) {
    this.text = text
  }

  toString(): string {
    return toStringLiteral(this.text).slice(1, -1)
  }
}

/** An expression that a Ruby string reads: `#{escape(pet_id)}`. */
class RubyInterpolation {
  expression: Stringable

  constructor(expression: Stringable) {
    this.expression = expression
  }

  toString(): string {
    return `#{${this.expression}}`
  }
}
