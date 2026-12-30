import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { JavaAnnotations } from '@/src/JavaAnnotation.ts'
import { JavaBlock, type JavaBlockItem } from '@/src/JavaBlock.ts'
import { JavaClause } from '@/src/JavaClause.ts'

/** Arguments for {@link JavaParameter}. */
export type JavaParameterArgs = {
  /** The Java name: from `JavaName.toMemberName()`, and unique in its method. */
  name: string
  type: Stringable
}

/** One parameter of a method or a constructor: `Long petId`. */
export class JavaParameter {
  name: string
  type: Stringable

  constructor({ name, type }: JavaParameterArgs) {
    this.name = name
    this.type = type
  }

  toString(): string {
    return `${this.type} ${this.name}`
  }
}

/** Arguments for {@link JavaMethod}. */
export type JavaMethodArgs = {
  /** The name of the method: the name of its identifier. */
  name: string
  /** The doc comment above the method: a `JavaDoc`. */
  javadoc: Maybe<Stringable>
  annotations?: (Stringable | Maybe<Stringable>)[]
  /** The type that the method returns. With none, the method is `void`. */
  returnType: Maybe<Stringable>
  parameters?: (Stringable | Maybe<Stringable>)[]
  /** The checked exceptions that the method can throw: a string, or a `JavaTypeName`. */
  exceptions?: (Stringable | Maybe<Stringable>)[]
  statements: JavaBlockItem[]
}

/** The return type of a method that returns nothing. */
export const VOID = 'void'

/**
 * A public method of a class.
 *
 * ```java
 * /**
 *  * Find a pet by its id.
 *  *\/
 * public Pet getApiPetsPetId(Long petId) throws IOException {
 *   ApiRequest request = new ApiRequest("GET", "/pets/{petId}");
 *
 *   return client.send(request, new TypeReference<Pet>() {});
 * }
 * ```
 */
export class JavaMethod {
  name: string
  javadoc: Maybe<Stringable>
  annotations: JavaAnnotations
  returnType: Stringable
  parameters: List
  exceptions: JavaClause
  body: JavaBlock

  constructor({
    name,
    javadoc,
    annotations = [],
    returnType,
    parameters = [],
    exceptions = [],
    statements
  }: JavaMethodArgs) {
    this.name = name
    this.javadoc = javadoc
    this.annotations = JavaAnnotations.toLines(annotations)
    this.returnType = returnType.valueOr(VOID)
    this.parameters = new List(parameters)
    this.exceptions = new JavaClause({ keyword: 'throws', types: exceptions })
    this.body = new JavaBlock(statements)
  }

  toString(): string {
    return `${this.javadoc}${this.annotations}public ${this.returnType} ${this.name}(${this.parameters})${this.exceptions} ${this.body}`
  }
}
