import type { Stringable } from '@skmtc/core/dsl'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaAnnotation}. */
export type JavaAnnotationArgs = {
  /** The name of the annotation type: a string, or a `JavaTypeName`, which imports it. */
  name: Stringable
  /** What is between the parentheses. With none, the annotation has no parentheses. */
  arguments?: Stringable
}

/**
 * One annotation: `@JsonValue`, or `@JsonProperty("id")`.
 *
 * An argument that is `undefined` or `null` is absent. Every other value
 * renders, `0`, `false` and `''` too.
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
  items: JavaListItem<Stringable>[]
  separator: string

  constructor(items: JavaListItem<Stringable>[], { separator }: { separator: string }) {
    this.items = items
    this.separator = separator
  }

  /** Each annotation on a line of its own, above a declaration. */
  static toLines(items: JavaListItem<Stringable>[]): JavaAnnotations {
    return new JavaAnnotations(items, { separator: '\n' })
  }

  /** Each annotation with a space after it, before a component or a parameter. */
  static toInline(items: JavaListItem<Stringable>[]): JavaAnnotations {
    return new JavaAnnotations(items, { separator: ' ' })
  }

  toString(): string {
    const items = new JavaList(this.items, { separator: this.separator })

    return items.values.length === 0 ? '' : `${items}${this.separator}`
  }
}
