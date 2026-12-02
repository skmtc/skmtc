import type { Stringable } from '@skmtc/core/dsl'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaRecord}. */
export type JavaRecordArgs = {
  components: JavaListItem<Stringable>[]
  /** What the body of the record declares: a constructor, a method. */
  members?: JavaListItem<Stringable>[]
}

/**
 * A record, as it is written after its head (`public record Order`): the
 * components, and the body.
 *
 * ```java
 * (
 *   @JsonProperty("id") String id,
 *   @JsonProperty("status") OrderStatus status
 * ) {}
 * ```
 *
 * It reads its components and its members when it renders.
 */
export class JavaRecord {
  components: JavaComponents
  body: JavaBlock

  constructor({ components, members = [] }: JavaRecordArgs) {
    this.components = new JavaComponents(components)
    this.body = new JavaBlock(members)
  }

  toString(): string {
    return `${this.components} ${this.body}`
  }
}

/**
 * The components of a record in their parentheses, one on each line.
 * With no component it renders `()`.
 */
export class JavaComponents {
  items: JavaListItem<Stringable>[]

  constructor(items: JavaListItem<Stringable>[]) {
    this.items = items
  }

  toString(): string {
    const items = JavaList.toCommaLines(this.items)

    return items.values.length === 0
      ? '()'
      : `(
${new JavaIndented(items)}
)`
  }
}

/** Arguments for {@link JavaComponent}. */
export type JavaComponentArgs = {
  /** The Java name: from `JavaName.toMemberName()`, and unique in its record. */
  name: string
  type: Stringable
  annotations?: JavaListItem<Stringable>[]
}

/**
 * One component of a record: `@JsonProperty("id") String id`.
 *
 * A record has no comment on a component. Describe it with a
 * `JavaDocParam` in the doc comment of the record.
 */
export class JavaComponent {
  name: string
  type: Stringable
  annotations: JavaAnnotations

  constructor({ name, type, annotations = [] }: JavaComponentArgs) {
    this.name = name
    this.type = type
    this.annotations = JavaAnnotations.toInline(annotations)
  }

  toString(): string {
    return `${this.annotations}${this.type} ${this.name}`
  }
}
