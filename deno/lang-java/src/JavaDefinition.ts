import { DefinitionBase } from '@skmtc/core/dsl'
import type { GeneratedValue, Stringable } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import { JavaDoc } from '@/src/JavaDoc.ts'
import type { JavaIdentifier } from '@/src/JavaIdentifier.ts'

/** Constructor arguments for {@link JavaDefinition}. */
export type JavaDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: JavaIdentifier
  value: Value
  /** The doc comment above the declaration. With none, it is the `javadoc` of the value. */
  description?: string
}

/**
 * A value that has a doc comment above its declaration. Java writes the
 * comment above the head, where the value cannot render it. A value with
 * a `javadoc` field gives it to its definition: a
 * {@link import('@/src/JavaDoc.ts').JavaDoc}, which ends with a line
 * break.
 */
export type JavaDocumented = {
  javadoc: Stringable
}

/** Whether a definition's value carries a doc comment for its declaration. */
export const isJavaDocumented = (value: unknown): value is JavaDocumented =>
  typeof value === 'object' && value !== null && 'javadoc' in value &&
  value.javadoc !== undefined && value.javadoc !== null

/**
 * A value that has annotations above its declaration. A value with an
 * `annotations` field gives them to its definition: a
 * `JavaAnnotations.toLines(…)`, which ends with a line break.
 */
export type JavaAnnotated = {
  annotations: Stringable
}

/** Whether a definition's value carries annotations for its declaration. */
export const isJavaAnnotated = (value: unknown): value is JavaAnnotated =>
  typeof value === 'object' && value !== null && 'annotations' in value &&
  value.annotations !== undefined && value.annotations !== null

/**
 * Java's definition: the doc comment of the declaration, its annotations,
 * the head that the identifier renders, and the value.
 *
 * ```java
 * /**                                               the doc comment, from the value
 *  * An order.
 *  *\/
 * @JsonIgnoreProperties(ignoreUnknown = true)       the annotations, from the value
 * public record Order(                              the head, then the value
 *   @JsonProperty("id") String id
 * ) {}
 * ```
 *
 * The engine passes no description for a projection, so the value
 * carries it: see {@link JavaDocumented} and {@link JavaAnnotated}. A
 * `description` argument comes first.
 */
export class JavaDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: JavaIdentifier
  javadoc: Stringable
  annotations: Stringable

  constructor({ context, identifier, value, description }: JavaDefinitionArgs<Value>) {
    super({ context, identifier, value })

    const valueJavadoc = isJavaDocumented(value) ? value.javadoc : ''

    this.javadoc = description === undefined ? valueJavadoc : new JavaDoc({ text: description })
    this.annotations = isJavaAnnotated(value) ? value.annotations : ''
  }

  override toString(): string {
    return `${this.javadoc}${this.annotations}${this.identifier}${this.value}`
  }
}
