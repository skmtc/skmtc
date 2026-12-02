import type { Stringable } from '@skmtc/core/dsl'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaDoc } from '@/src/JavaDoc.ts'
import { JavaList, type JavaListItem } from '@/src/JavaList.ts'

/** Arguments for {@link JavaEnum}. */
export type JavaEnumArgs = {
  constants: JavaListItem<Stringable>[]
  /** What the body declares after the constants: a field, a constructor, a method. */
  members?: JavaListItem<Stringable>[]
}

/**
 * An enum, as it is written after its head (`public enum OrderStatus `):
 * the constants, and the members of the body.
 *
 * ```java
 * {
 *   PENDING("pending"),
 *   SHIPPED("shipped");
 *
 *   private final String value;
 * }
 * ```
 */
export class JavaEnum {
  body: JavaBlock

  constructor({ constants, members = [] }: JavaEnumArgs) {
    this.body = new JavaBlock([new JavaEnumConstants(constants), ...members])
  }

  toString(): string {
    return `${this.body}`
  }
}

/**
 * The constants of an enum, one on each line, with the semicolon that
 * ends them.
 */
export class JavaEnumConstants {
  constants: JavaList

  constructor(constants: JavaListItem<Stringable>[]) {
    this.constants = JavaList.toCommaLines(constants)
  }

  toString(): string {
    return `${this.constants};`
  }
}

/** Arguments for {@link JavaEnumConstant}. */
export type JavaEnumConstantArgs = {
  /** The Java name: from `JavaName.toConstantName()`, and unique in its enum. */
  name: string
  /** What the constant gives to the constructor of the enum. With none, it has no parentheses. */
  arguments?: Stringable
  description?: string
}

/** One constant of an enum: `PENDING("pending")`, with its doc comment above. */
export class JavaEnumConstant {
  name: string
  arguments: Stringable | undefined
  javadoc: JavaDoc

  constructor({ name, arguments: constantArguments, description }: JavaEnumConstantArgs) {
    this.name = name
    this.arguments = constantArguments
    this.javadoc = new JavaDoc({ text: description })
  }

  toString(): string {
    return this.arguments === undefined || this.arguments === null
      ? `${this.javadoc}${this.name}`
      : `${this.javadoc}${this.name}(${this.arguments})`
  }
}
