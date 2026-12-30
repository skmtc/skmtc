import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'
import { JavaClause } from '@/src/JavaClause.ts'
import { JavaIndented } from '@/src/JavaIndented.ts'

/** Arguments for {@link JavaRecord}. */
export type JavaRecordArgs = {
  /** The name of the record: the name of its identifier. */
  name: string
  /** The doc comment above the record: a `JavaDoc`. */
  javadoc: Maybe<Stringable>
  annotations?: (Stringable | Maybe<Stringable>)[]
  components: (Stringable | Maybe<Stringable>)[]
  /** The interfaces that the record implements: the sealed interface of a union. */
  interfaces?: (Stringable | Maybe<Stringable>)[]
  /** What the body of the record declares: a constructor, a type. */
  members?: JavaBlockItem[]
}

/**
 * The declaration of a record.
 *
 * ```java
 * /**
 *  * An order.
 *  *\/
 * @JsonIgnoreProperties(ignoreUnknown = true)
 * public record Order(
 *   @JsonProperty("id") String id,
 *   @JsonProperty("status") OrderStatus status
 * ) {}
 * ```
 *
 * It reads its components and its members when it renders.
 */
export class JavaRecord {
  name: string
  javadoc: Maybe<Stringable>
  annotations: JavaAnnotations
  components: JavaComponents
  interfaces: JavaClause
  body: JavaBlock

  constructor({
    name,
    javadoc,
    annotations = [],
    components,
    interfaces = [],
    members = []
  }: JavaRecordArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.components = new JavaComponents(components)
    this.interfaces = new JavaClause({ keyword: 'implements', types: interfaces })
    this.body = new JavaBlock(members)
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public record ${this.name}${this.components}${this.interfaces} ${this.body}`
  }
}

/**
 * The components of a record in their parentheses, one on each line.
 * With no component it renders `()`.
 */
export class JavaComponents {
  items: List
  /** The components, one level deeper. */
  lines: JavaIndented

  constructor(items: (Stringable | Maybe<Stringable>)[]) {
    this.items = new List(items, ',\n')
    this.lines = new JavaIndented(this.items)
  }

  toString(): string {
    return this.items.isNothing()
      ? '()'
      : `(
${this.lines}
)`
  }
}

/** Arguments for {@link JavaComponent}. */
export type JavaComponentArgs = {
  /** The Java name: from `JavaName.toMemberName()`, and unique in its record. */
  name: string
  type: Stringable
  annotations?: (Stringable | Maybe<Stringable>)[]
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
