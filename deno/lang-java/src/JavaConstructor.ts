import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'

/** Arguments for {@link JavaConstructor}. */
export type JavaConstructorArgs = {
  /** The name of the type that the constructor makes. */
  name: string
  annotations?: (Stringable | Maybe<Stringable>)[]
  parameters: (Stringable | Maybe<Stringable>)[]
  /** The statements, one on each line: a `JavaAssignment` for each field. */
  statements: JavaBlockItem[]
}

/**
 * A public constructor of a class.
 *
 * ```java
 * public PetsService(ApiClient client) {
 *   this.client = client;
 * }
 * ```
 */
export class JavaConstructor {
  name: string
  annotations: JavaAnnotations
  parameters: List
  body: JavaBlock

  constructor({ name, annotations = [], parameters, statements }: JavaConstructorArgs) {
    this.name = name
    this.annotations = JavaAnnotations.toLines(annotations)
    this.parameters = new List(parameters)
    this.body = JavaBlock.toLines(statements)
  }

  toString(): string {
    return `${this.annotations}public ${this.name}(${this.parameters}) ${this.body}`
  }
}

/** Arguments for {@link JavaCompactConstructor}. */
export type JavaCompactConstructorArgs = {
  /** The name of the record. */
  name: string
  annotations?: (Stringable | Maybe<Stringable>)[]
}

/**
 * The canonical constructor of a record in its compact form, which has no
 * parameters and no statements of its own. A record declares it to give
 * it an annotation.
 *
 * ```java
 * @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
 * public Tags {}
 * ```
 */
export class JavaCompactConstructor {
  name: string
  annotations: JavaAnnotations

  constructor({ name, annotations = [] }: JavaCompactConstructorArgs) {
    this.name = name
    this.annotations = JavaAnnotations.toLines(annotations)
  }

  toString(): string {
    return `${this.annotations}public ${this.name} {}`
  }
}
