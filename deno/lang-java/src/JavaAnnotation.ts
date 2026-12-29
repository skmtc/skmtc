import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Arguments for {@link JavaAnnotation}. */
export type JavaAnnotationArgs = {
  /** The name of the annotation type: a string, or a `JavaTypeName`, which imports it. */
  name: Stringable
  /**
   * What is between the parentheses: a `JavaStringLiteral`, a
   * {@link JavaElementValue}, a `JavaMember`, a {@link JavaElementArray},
   * or a `List` of arguments for several elements. With none, the
   * annotation has no parentheses.
   */
  arguments?: Stringable
}

/**
 * One annotation: `@JsonValue`, or `@JsonProperty("id")`.
 *
 * An argument that is a `Nothing` is absent. Every other value
 * renders, `0`, `false` and `''` too.
 *
 * A generator makes a class for each annotation it writes, on this one:
 * the constructor gives the name and the arguments, and this class
 * renders them.
 */
export class JavaAnnotation {
  name: Stringable
  arguments: Stringable | undefined

  constructor({ name, arguments: annotationArguments }: JavaAnnotationArgs) {
    this.name = name
    this.arguments = annotationArguments
  }

  toString(): string {
    return this.arguments === undefined || this.arguments === null
      ? `@${this.name}`
      : `@${this.name}(${this.arguments})`
  }
}

/** Arguments for {@link JavaElementValue}. */
export type JavaElementValueArgs = {
  /** The name of the element of the annotation: `ignoreUnknown`. */
  name: string
  value: Stringable
}

/** One named argument of an annotation: `ignoreUnknown = true`. */
export class JavaElementValue {
  name: string
  value: Stringable

  constructor({ name, value }: JavaElementValueArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name} = ${this.value}`
  }
}

/**
 * The values of one element of an annotation that takes several:
 * `{"a", "b"}`. It reads its values when it renders.
 */
export class JavaElementArray {
  values: (Stringable | Maybe<Stringable>)[]

  constructor(values: (Stringable | Maybe<Stringable>)[]) {
    this.values = values
  }

  toString(): string {
    return `{${new List(this.values)}}`
  }
}

/**
 * The annotations of one declaration, with the separator after each.
 *
 * ```java
 * @JsonIgnoreProperties(ignoreUnknown = true)     toLines: above a type or a method
 * public record Order(
 *   @JsonProperty("id") String id                 toInline: before a component
 * ) {}
 * ```
 *
 * With no annotation it renders nothing. It reads its items when it
 * renders.
 */
export class JavaAnnotations {
  items: (Stringable | Maybe<Stringable>)[]
  separator: string

  constructor(items: (Stringable | Maybe<Stringable>)[], { separator }: { separator: string }) {
    this.items = items
    this.separator = separator
  }

  /** Each annotation on a line of its own, above a declaration. */
  static toLines(items: (Stringable | Maybe<Stringable>)[]): JavaAnnotations {
    return new JavaAnnotations(items, { separator: '\n' })
  }

  /** Each annotation with a space after it, before a component or a parameter. */
  static toInline(items: (Stringable | Maybe<Stringable>)[]): JavaAnnotations {
    return new JavaAnnotations(items, { separator: ' ' })
  }

  toString(): string {
    const items = new List(this.items, this.separator)

    return items.isNothing() ? '' : `${items}${this.separator}`
  }
}
