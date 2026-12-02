import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaEnum}. */
export type JavaEnumArgs = {
  /** The name of the enum: the name of its identifier. */
  name: string
  /** The doc comment above the enum: a `JavaDoc`. */
  javadoc?: Stringable
  annotations?: JavaListItem<Stringable>[]
  constants: JavaListItem<Stringable>[]
}

/**
 * The declaration of an enum.
 *
 * ```java
 * /**
 *  * The status of an order.
 *  *\/
 * public enum OrderStatus {
 *   @JsonProperty("pending") PENDING,
 *   @JsonProperty("shipped") SHIPPED
 * }
 * ```
 */
export class JavaEnum {
  name: string
  javadoc: Stringable
  annotations: JavaAnnotations
  body: JavaBlock

  constructor({ name, javadoc = '', annotations = [], constants }: JavaEnumArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.body = new JavaBlock([JavaList.toCommaLines(constants)])
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public enum ${this.name} ${this.body}`
  }
}

/** Arguments for {@link JavaEnumConstant}. */
export type JavaEnumConstantArgs = {
  /** The Java name: from `JavaName.toConstantName()`, and unique in its enum. */
  name: string
  annotations?: JavaListItem<Stringable>[]
}

/** One constant of an enum, with its annotations: `@JsonProperty("pending") PENDING`. */
export class JavaEnumConstant {
  name: string
  annotations: JavaAnnotations

  constructor({ name, annotations = [] }: JavaEnumConstantArgs) {
    this.name = name
    this.annotations = JavaAnnotations.toInline(annotations)
  }

  toString(): string {
    return `${this.annotations}${this.name}`
  }
}
